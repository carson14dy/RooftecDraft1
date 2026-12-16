import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type World } from "./helpers";
import { executedAt, postSchedule, type ExecutedAt } from "./payment-api-helpers";
import { fingerprintsOf, key } from "./quote-helpers";
import { acceptChangeApi, approvedChange, changeWorld, preparedChange, signedChange, uploadChangeReturn, uploadedChangeReturn } from "./t15-api-helpers";

// gates2 change orders (Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"):
// accepting a change order with no signed copy on file, accepting one on a closed job and attaching a returned file to a draft change order
// warn and never stop. Without an acknowledgement the route answers 409 acknowledge_required and writes nothing; with it the action goes
// through, the press is recorded and shows in the job's History. The money after an acceptance is exactly what it was before (old + change).
// Synthetic data only.

const NEW_TOTAL = "11300.00";
const NEW_CENTS = 1_130_000n;

describe.skipIf(!hasDatabase)("gates2 change orders: warnings that never stop", () => {
  let w: World;
  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;
  const count = async (sql: string, params: unknown[]) => Number((await one<{ n: string }>(sql, params)).n);
  const acks = async (subjectId: string) => (await w.pool.query<{ warning_key: string; project_id: string }>("select warning_key, project_id from warning_ack where subject_id = $1 order by warning_key", [subjectId])).rows;
  const history = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`)).body.history as Array<{ record: string }>;
  const stateOf = async (id: string) => (await one<{ state: string }>("select state from estimate_version where id = $1", [id])).state;
  const evidenceOf = (id: string) => w.pool.query<{ detail: Record<string, unknown> }>("select detail from evidence where subject_id = $1", [id]).then((r) => r.rows);
  const contractTotal = async (e: ExecutedAt) =>
    BigInt((await one<{ t: string }>("select contract_total_cents(company_id, id)::text as t from agreement where id = $1", [e.agreementId])).t);
  const schedules = (e: ExecutedAt) => count("select count(*) as n from payment_schedule where agreement_id = $1", [e.agreementId]);
  /** An executed $10,000.00 job with its schedule and an approved change order to $11,300.00 (no returned file). */
  async function job(withSchedule = true) {
    const e = await executedAt(w, "10000.00");
    if (withSchedule) expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    const p = await preparedChange(w, w.ownerA, e.projectId, { total: NEW_TOTAL });
    await approvedChange(w, p.version.id);
    return { e, id: p.version.id as string };
  }
  /** Mark the job closed the way the closeout route would leave it (a test database of its own, so the guards on the record are skipped). */
  async function closeJob(e: ExecutedAt) {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query(
        `insert into completion_record (company_id, project_id, kind, idempotency_key, request_sha256, created_by, created_xact)
         values ($1, $2, 'closed', $3, repeat('a', 64), $4, 1)`,
        [w.companyA, e.projectId, key("closed"), w.ownerA.userId],
      );
      await c.query("commit");
    } catch (error) {
      await c.query("rollback");
      throw error;
    } finally {
      c.release();
    }
  }

  beforeAll(async () => {
    w = await changeWorld("gates2co");
  }, 120_000);
  afterAll(async () => w?.close());

  it("accept with no signed copy: 409 acknowledge_required and nothing written; acknowledged, it is accepted, the record says none was on file and the money is old + change", async () => {
    const { e, id } = await job();
    const before = await schedules(e);
    const first = await acceptChangeApi(w, id, null);
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["change_order.accept_without_signed_copy"]);
    expect(first.body.message).toContain("No signed copy");
    expect(await stateOf(id)).toBe("approved");
    expect(await evidenceOf(id)).toEqual([]);
    expect(await acks(id)).toEqual([]);
    expect(await schedules(e)).toBe(before);
    expect(await contractTotal(e)).toBe(e.totalCents);

    const k = key("chgaccept");
    const second = await acceptChangeApi(w, id, null, { idempotencyKey: k, acknowledge: fingerprintsOf(first) });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body.version.state).toBe("accepted");
    expect(second.body.schedule.number).toBe(2);
    expect(await stateOf(id)).toBe("accepted");
    const ev = await evidenceOf(id);
    expect(ev).toHaveLength(1);
    expect(ev[0]!.detail).toMatchObject({ method: "acknowledged_no_signed_copy", returnFileId: null });
    expect(await acks(id)).toEqual([{ warning_key: "change_order.accept_without_signed_copy", project_id: e.projectId }]);
    expect((await history(e.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    // Money unchanged by the warning: the contract is the old total plus the change, and schedule 2 holds it.
    expect(await contractTotal(e)).toBe(NEW_CENTS);
    expect(await count("select contract_cents::text as n from payment_schedule where id = $1", [second.body.schedule.id])).toBe(Number(NEW_CENTS));
    // The same request again is the same answer and writes nothing; the accepted version is never overwritten.
    const again = await acceptChangeApi(w, id, null, { idempotencyKey: k, acknowledge: fingerprintsOf(first) });
    expect([again.status, again.body.evidenceId]).toEqual([200, second.body.evidenceId]);
    expect((await evidenceOf(id)).length).toBe(1);
    const late = await acceptChangeApi(w, id, null);
    expect([late.status, late.body.error]).toEqual([409, "already_accepted"]);
  });

  it("another version's file or a junk id is the same warning; a wrong document hash is still document_mismatch and records no acknowledgement", async () => {
    const a = await job(false);
    const b = await job(false);
    const bFile = await uploadedChangeReturn(w, b.id);
    for (const sent of [bFile, "not-a-uuid"]) {
      const r = await acceptChangeApi(w, a.id, sent);
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "acknowledge_required"]);
      expect(r.body.warnings.map((x: { key: string }) => x.key)).toEqual(["change_order.accept_without_signed_copy"]);
    }
    const wrong = await acceptChangeApi(w, a.id, null, { documentSha256: "0".repeat(64), acknowledge: fingerprintsOf(await acceptChangeApi(w, a.id, null)) });
    expect([wrong.status, wrong.body.error]).toEqual([409, "document_mismatch"]);
    expect(await acks(a.id)).toEqual([]);
    const ok = await acceptChangeApi(w, a.id, bFile, { acknowledge: fingerprintsOf(await acceptChangeApi(w, a.id, bFile)) });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await evidenceOf(a.id))[0]!.detail).toMatchObject({ method: "acknowledged_no_signed_copy", returnFileId: null });
    expect(await contractTotal(a.e)).toBe(NEW_CENTS);
  });

  it("accept with the customer's signed copy needs no acknowledgement and writes no warning row (the money is as before)", async () => {
    const { e, id } = await job();
    const fileId = await uploadedChangeReturn(w, id);
    const r = await acceptChangeApi(w, id, fileId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await acks(id)).toEqual([]);
    expect((await evidenceOf(id))[0]!.detail).toMatchObject({ method: "change_order_returned", returnFileId: fileId });
    expect(await contractTotal(e)).toBe(NEW_CENTS);
    expect(r.body.schedule.number).toBe(2);
  });

  it("accept on a closed job: 409 acknowledge_required (with the signed copy it is the closed-job warning alone); acknowledged, the change is accepted and the contract is old + change", async () => {
    const { e, id } = await job();
    const fileId = await uploadedChangeReturn(w, id);
    await closeJob(e);
    const first = await acceptChangeApi(w, id, fileId);
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["change_order.accept_job_closed"]);
    expect(await stateOf(id)).toBe("approved");
    expect(await evidenceOf(id)).toEqual([]);
    expect(await acks(id)).toEqual([]);
    const second = await acceptChangeApi(w, id, fileId, { acknowledge: fingerprintsOf(first) });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(await stateOf(id)).toBe("accepted");
    expect(await acks(id)).toEqual([{ warning_key: "change_order.accept_job_closed", project_id: e.projectId }]);
    expect(await contractTotal(e)).toBe(NEW_CENTS);
  });

  it("a closed job and no signed copy: both warnings are asked together and one press of each lets it through", async () => {
    const { e, id } = await job();
    await closeJob(e);
    const first = await acceptChangeApi(w, id, null);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["change_order.accept_job_closed", "change_order.accept_without_signed_copy"]);
    // Only one of the two acknowledged: it still asks, and writes nothing.
    const half = await acceptChangeApi(w, id, null, { acknowledge: [first.body.warnings[0].fingerprint] });
    expect([half.status, half.body.error]).toEqual([409, "acknowledge_required"]);
    expect(await acks(id)).toEqual([]);
    const second = await acceptChangeApi(w, id, null, { acknowledge: fingerprintsOf(first) });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect((await acks(id)).map((x) => x.warning_key)).toEqual(["change_order.accept_job_closed", "change_order.accept_without_signed_copy"]);
    expect(await contractTotal(e)).toBe(NEW_CENTS);
  });

  it("a returned file on a draft change order: 409 acknowledge_required and nothing written; acknowledged, it is kept with no document hash and can never be the signed copy", async () => {
    const e = await executedAt(w, "10000.00");
    const draft = await preparedChange(w, w.ownerA, e.projectId, { total: NEW_TOTAL });
    const id = draft.version.id as string;
    const bytes = signedChange();
    const first = await uploadChangeReturn(w, id, bytes);
    expect([first.status, first.body.error], JSON.stringify(first.body)).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["change_order.returned_file_on_draft"]);
    expect(await count("select count(*) as n from change_order_return_file where version_id = $1", [id])).toBe(0);
    expect(await acks(id)).toEqual([]);
    const second = await uploadChangeReturn(w, id, bytes, { "x-rooftec-acknowledge": fingerprintsOf(first).join(",") });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(second.body.file.documentSha256).toBeNull();
    expect(await acks(id)).toEqual([{ warning_key: "change_order.returned_file_on_draft", project_id: e.projectId }]);
    expect((await history(e.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    // Approved later, the file names no document: accepting still asks about the missing signed copy.
    await approvedChange(w, id);
    const read = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/change-orders`);
    expect(read.body.changes.find((c: { versionId: string }) => c.versionId === id).returnFiles).toEqual([]);
    const r = await acceptChangeApi(w, id, second.body.file.id);
    expect([r.status, r.body.error]).toEqual([409, "acknowledge_required"]);
    expect(r.body.warnings.map((x: { key: string }) => x.key)).toEqual(["change_order.accept_without_signed_copy"]);
  });

  it("what stays a stop: an accepted change order and a plain quote take no returned file; an accepted one is never overwritten", async () => {
    const { e, id } = await job(false);
    const accepted = await acceptChangeApi(w, id, null, { acknowledge: fingerprintsOf(await acceptChangeApi(w, id, null)) });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    const late = await uploadChangeReturn(w, id);
    expect([late.status, late.body.error]).toEqual([409, "change_closed"]);
    const plain = await uploadChangeReturn(w, e.versionId);
    expect([plain.status, plain.body.error]).toEqual([409, "change_closed"]);
    // The database holds the same line: without a recorded warning it refuses the writes the route would have refused.
    const raw = await w.pool.connect();
    try {
      await raw.query("begin");
      await raw.query("set local role rooftec_app");
      await raw.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      const refused = await raw.query("update estimate_version set state = 'approved' where id = $1", [id]).then(() => null, (error: { message: string }) => error.message);
      expect(refused).not.toBeNull();
    } finally {
      await raw.query("rollback");
      raw.release();
    }
  });
});
