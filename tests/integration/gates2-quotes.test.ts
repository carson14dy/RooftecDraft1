import { createHash, randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, hasDatabase, type World } from "./helpers";
import { pdfText } from "../pdf-text";
import { approvedProject, erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms } from "./agreement-helpers";
import { paymentApiWorld, postSchedule } from "./payment-api-helpers";
import { CASH, accept, approve, approveAcknowledging, fingerprintsOf, key, newOption, oneSection, prepare, prepared } from "./quote-helpers";
import { prepareChange } from "./t15-api-helpers";

// gates2 quotes (Carson, 2026-12-16): four quote rules warn and never stop. Without an acknowledgement the route answers 409
// acknowledge_required and writes nothing; with it the action goes through, the press is recorded and shows in the job's History.
// Synthetic data only.

let address = 1500;
const nextAddress = () => `${(address += 2)} Gates Quote Ave`;

describe.skipIf(!hasDatabase)("gates2 quotes: warnings that never stop", () => {
  let w: World;
  const acks = async (subjectId: string) =>
    (await w.pool.query<{ warning_key: string; project_id: string }>("select warning_key, project_id from warning_ack where subject_id = $1 order by seq", [subjectId])).rows;
  const history = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`)).body.history as Array<{ record: string }>;
  const draftOnly = async (versionId: string) =>
    (await w.pool.query("select state, document_sha256, total_cents::text as total from estimate_version where id = $1", [versionId])).rows[0];

  beforeAll(async () => {
    w = await paymentApiWorld("gates2-quotes");
  }, 120_000);
  afterAll(async () => w?.close());

  it("approve with an unknown total: 409 acknowledge_required and nothing written; acknowledged, it is approved, the total stays unknown and the document says Total: not set", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("0", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const id = v.version.id as string;
    expect(v.version.total.known).toBe(false);

    const first = await approve(w, w.ownerA, id);
    expect([first.status, first.body.error]).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["quote.approve_total_unknown"]);
    expect(first.body.message).toContain("unknown total");
    expect(first.body.warnings[0].values).toMatchObject({ versionNumber: 1 });
    expect(await draftOnly(id)).toEqual({ state: "draft", document_sha256: null, total: null });
    expect((await w.pool.query("select count(*)::int as n from estimate_document where version_id = $1", [id])).rows[0].n).toBe(0);
    expect(await acks(id)).toEqual([]);

    const second = await approve(w, w.ownerA, id, { acknowledge: fingerprintsOf(first) });
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    const row = await draftOnly(id);
    expect(row).toMatchObject({ state: "approved", total: null });
    expect(row.document_sha256).toMatch(/^[0-9a-f]{64}$/);
    const doc = await w.fetchBytes(w.ownerA, `/api/quote-versions/${id}/document.pdf`);
    expect(pdfText(doc.bytes)).toContain("Total: not set");
    expect(pdfText(doc.bytes)).not.toContain("$0.00");
    expect(await acks(id)).toEqual([{ warning_key: "quote.approve_total_unknown", project_id: built.projectId }]);
    expect((await history(built.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);

    // The acknowledgement belongs to that version: another unknown-total version asks again, and the database holds the same line.
    const other = await buildRoof(w, w.ownerA, nextAddress(), oneSection("0", "6.00"));
    const v2 = await prepared(w, w.ownerA, other.projectId, { pricing: CASH });
    expect((await approve(w, w.ownerA, v2.version.id)).body.error).toBe("acknowledge_required");
    const raw = await w.pool.connect();
    try {
      await raw.query("begin");
      await raw.query("set local role rooftec_app");
      await raw.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      const refused = await raw.query("update estimate_version set state = 'approved' where id = $1", [v2.version.id]).then(() => null, (e: { message: string }) => e.message);
      expect(refused).not.toBeNull();
    } finally {
      await raw.query("rollback");
      raw.release();
    }
  });

  it("approve a known total needs no acknowledgement, writes no warning row and stores the document it printed", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const r = await approve(w, w.ownerA, v.version.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await acks(v.version.id)).toEqual([]);
    const row = (await w.pool.query("select v.total_cents::text as total, v.document_sha256, d.sha256 from estimate_version v join estimate_document d on d.version_id = v.id where v.id = $1", [v.version.id])).rows[0];
    expect(row.total).not.toBeNull();
    expect(row.total).not.toBe("0");
    expect(row.document_sha256).toBe(row.sha256);
  });

  it("approve a superseded version: warns, then approves; the newer version stays a draft", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    const v1 = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const v2 = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const first = await approve(w, w.ownerA, v1.version.id);
    expect([first.status, first.body.error, first.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["quote.approve_superseded"]]);
    expect((await draftOnly(v1.version.id)).state).toBe("draft");
    expect(await acks(v1.version.id)).toEqual([]);
    const done = await approveAcknowledging(w, w.ownerA, v1.version.id);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await draftOnly(v1.version.id)).state).toBe("approved");
    expect((await draftOnly(v2.version.id)).state).toBe("draft");
    expect(await acks(v1.version.id)).toEqual([{ warning_key: "quote.approve_superseded", project_id: built.projectId }]);
    expect((await history(built.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
  });

  it("a superseded version with an unknown total carries both warnings at once", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("0", "6.00"));
    const v1 = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const first = await approve(w, w.ownerA, v1.version.id);
    expect(first.body.warnings.map((x: { key: string }) => x.key)).toEqual(["quote.approve_superseded", "quote.approve_total_unknown"]);
    expect((await approve(w, w.ownerA, v1.version.id, { acknowledge: fingerprintsOf(first) })).status).toBe(200);
  });

  it("a 21st option warns (quote.option_limit), writes nothing until acknowledged, and the database keeps a ceiling of 200", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
    await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    for (let n = 2; n <= 20; n++) await newOption(w, w.ownerA, built.projectId, `Option ${n}`);
    const count = async () => (await w.pool.query("select count(*)::int as n from estimate_option where project_id = $1", [built.projectId])).rows[0].n;
    expect(await count()).toBe(20);
    const body = { name: "Option 21", idempotencyKey: key("option") };
    const first = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/estimate-options`, body);
    expect([first.status, first.body.error, first.body.warnings[0].key]).toEqual([409, "acknowledge_required", "quote.option_limit"]);
    expect(await count()).toBe(20);
    const second = await w.request(w.ownerA, "POST", `/api/projects/${built.projectId}/estimate-options`, { ...body, acknowledge: fingerprintsOf(first) });
    expect([second.status, second.body.option?.position], JSON.stringify(second.body)).toEqual([201, 21]);
    expect(await count()).toBe(21);
    expect((await history(built.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    const defs = (await w.pool.query("select pg_get_constraintdef(oid) as d from pg_constraint where conname in ('estimate_option_position_check', 'estimate_version_number_check') order by conname")).rows.map((r) => r.d as string);
    expect(defs[0]).toContain("200");
    expect(defs[1]).toContain("1000");
  });

  describe("a signed copy on a closed version", () => {
    const pdf = () => Buffer.from(`%PDF-1.4\n% synthetic signed quote ${randomBytes(6).toString("hex")}\n`, "latin1");
    const attach = (versionId: string, headers: Record<string, string> = {}, bytes: Buffer = pdf()) =>
      w.send(w.ownerA, "POST", `/api/quote-versions/${versionId}/signed-copy`, bytes, {
        "content-type": "application/pdf",
        "x-rooftec-sha256": createHash("sha256").update(bytes).digest("hex"),
        "x-rooftec-idempotency-key": key("sgncopy"),
        "x-rooftec-method": "paper_in_person",
        ...headers,
      });
    const copies = async (versionId: string) => (await w.pool.query("select count(*)::int as n from quote_signed_copy where version_id = $1", [versionId])).rows[0].n as number;

    it("a voided version warns, keeps nothing until acknowledged, then keeps the copy and records the press", async () => {
      const p = await approvedProject(w, false);
      const rev = (await w.request(w.ownerA, "GET", `/api/quote-versions/${p.versionId}`)).body.version.revision;
      expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/void`, { revision: rev, reason: "Synthetic void" })).status).toBe(200);
      const bytes = pdf();
      const first = await attach(p.versionId, {}, bytes);
      expect([first.status, first.body.error, first.body.warnings[0].key]).toEqual([409, "acknowledge_required", "quote.signed_copy_closed_version"]);
      expect(await copies(p.versionId)).toBe(0);
      const second = await attach(p.versionId, { "x-rooftec-acknowledge": fingerprintsOf(first).join(",") }, bytes);
      expect([second.status, second.body.file?.versionId], JSON.stringify(second.body)).toEqual([201, p.versionId]);
      expect(await copies(p.versionId)).toBe(1);
      expect(await acks(p.versionId)).toEqual([{ warning_key: "quote.signed_copy_closed_version", project_id: p.projectId }]);
      expect((await history(p.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    });

    it("a version with no customer document stays a stop that says what to do; an accepted version stays as it is", async () => {
      const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("2500", "6.00"));
      const draft = (await prepared(w, w.ownerA, built.projectId, { pricing: CASH })).version.id as string;
      const r = await attach(draft);
      expect([r.status, r.body.error]).toEqual([409, "version_closed"]);
      expect(r.body.message).toContain("approve it first");
      const accepted = (await approvedProject(w, false)).versionId;
      expect((await attach(accepted)).status).toBe(201);
      expect((await accept(w, w.ownerA, accepted)).status).toBe(200);
      const closed = await attach(accepted);
      expect([closed.status, closed.body.error]).toEqual([409, "version_closed"]);
    });
  });

  it("downstream: an unknown-total version carried to an executed agreement answers a plain 409 at the schedule, the ledger and a change order (no 500)", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("0", "6.00"), w.ownerA);
    const owner = await seedContact(w, w.companyA, built.projectId, "Pat Unknown", "owner");
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    expect((await approveAcknowledging(w, w.ownerA, v.version.id)).status).toBe(200);
    const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: owner.projectContactId }]);
    await erecordsConsent(w, owner, built.projectId, "sms");
    await sendAgreementSms(w, { versionId: v.version.id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, owner);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    const noticed = await oralNotice(w, agreement.id, sig.body.agreement.revision);
    const ran = await execute(w, noticed, owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);

    const schedule = await postSchedule(w, agreement.id, { deposit: "1.00", progress: "1.00", final: "1.00" });
    expect([schedule.status, schedule.body.error], JSON.stringify(schedule.body)).toEqual([409, "contract_total_unknown"]);
    expect(schedule.body.message).toContain("The contract total is unknown");
    const change = await prepareChange(w, w.ownerA, built.projectId, { total: "11200.00" });
    expect([change.status, change.body.error], JSON.stringify(change.body)).toEqual([409, "contract_total_unknown"]);
    const payments = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/payments`);
    expect(payments.status, JSON.stringify(payments.body)).toBeLessThan(500);

    // Reads never refuse: every page that reads the ledger answers 200 and shows the contract and balance as unknown, never 0.
    expect([payments.status, payments.body.agreement], JSON.stringify(payments.body)).toEqual([200, null]);
    expect(payments.body.reason).toContain("The contract total is unknown");
    const overview = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/overview`);
    expect(overview.status, JSON.stringify(overview.body)).toBe(200);
    expect(JSON.stringify(overview.body)).not.toContain('"$0.00"');
    const jobs = await w.request(w.ownerA, "GET", "/api/index/jobs");
    expect(jobs.status, JSON.stringify(jobs.body)).toBe(200);
    const row = (jobs.body.rows as Array<{ projectId: string; balance: string; contract: string | null }>).find((r) => r.projectId === built.projectId);
    expect(row, "the job is on the Projects list").toBeDefined();
    expect([row!.balance, row!.contract]).toEqual(["Unknown", null]);
    const closeout = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/closeout`);
    expect(closeout.status, JSON.stringify(closeout.body)).toBe(200);
    expect(closeout.body.flags.paid.known).toBe(false);
    const readiness = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/readiness`);
    expect(readiness.status, JSON.stringify(readiness.body)).toBe(200);
    const deposit = (readiness.body.facts as Array<{ line: string; status: string }>).find((f) => f.line === "pre_start_payment");
    expect(deposit?.status).toBe("unknown");
    const changes = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/change-orders`);
    expect(changes.status, JSON.stringify(changes.body)).toBe(200);
    expect([changes.body.contractTotal, changes.body.changes, changes.body.impact]).toEqual([null, [], []]);
    const balance = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/balance`);
    expect([balance.status, balance.body.balance?.word], JSON.stringify(balance.body)).toEqual([200, "Unknown"]);
    const agreementPage = await w.request(w.ownerA, "GET", `/api/projects/${built.projectId}/agreement`);
    expect(agreementPage.status, JSON.stringify(agreementPage.body)).toBe(200);
    expect(agreementPage.body.payments ?? null).toBeNull();
    // The refusals stay on the writes that need the arithmetic.
    const again = await postSchedule(w, agreement.id, { deposit: "1.00", progress: "1.00", final: "1.00" });
    expect([again.status, again.body.error]).toEqual([409, "contract_total_unknown"]);
  });

  it("an approve refused after the acknowledgement (unprintable text) rolls the acknowledgement back: no warning_ack row for an approval that did not happen", async () => {
    const built = await buildRoof(w, w.ownerA, nextAddress(), oneSection("0", "6.00", "A \u2192 main"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    const id = v.version.id as string;
    const first = await approve(w, w.ownerA, id);
    expect([first.status, first.body.error]).toEqual([409, "acknowledge_required"]);
    const refused = await approve(w, w.ownerA, id, { acknowledge: fingerprintsOf(first) });
    expect([refused.status, refused.body.error, refused.body.fields], JSON.stringify(refused.body)).toEqual([409, "unprintable_text", ["sections[0].name"]]);
    expect(refused.body.advice).toHaveLength(1);
    expect(await acks(id)).toEqual([]);
    expect((await draftOnly(id)).state).toBe("draft");
    expect((await history(built.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(false);
  });
});
