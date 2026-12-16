import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, backdateExecution } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { key } from "./quote-helpers";
import { acceptChangeApi, approvedChange, preparedChange, uploadedChangeReturn } from "./t15-api-helpers";

// A12b: the draft's cut-off independent check (T15 stage 3, t15-concurrency, rerun against the current code): five races over HTTP, each started together from separate requests
// (separate pooled connections). Each asserts the invariant, never the timing: exactly one winner, the loser gets the
// named 409, and the database afterwards is consistent. Synthetic values only.

const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");

describe.skipIf(!hasDatabase)("T15 concurrency over HTTP", () => {
  let w: World;
  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;
  const count = async (sql: string, params: unknown[] = []) => Number((await one<{ n: string }>(sql, params)).n);
  const detail = (rs: { status: number; body: any }[]) => JSON.stringify(rs.map((r) => [r.status, r.body.error ?? null]));

  beforeAll(async () => {
    w = await paymentApiWorld("a12bconc");
  }, 120_000);
  afterAll(async () => w?.close());

  /** An executed $10,000.00 agreement with schedule 3,000 / 4,000 / 3,000. */
  async function scheduled(): Promise<ExecutedAt> {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  }
  /** An approved final-entered change with its returned file, ready to accept. */
  async function changeReady(e: ExecutedAt, total = "11200.00") {
    const p = await preparedChange(w, w.ownerA, e.projectId, { total });
    await approvedChange(w, p.version.id);
    const fileId = await uploadedChangeReturn(w, p.version.id);
    return { versionId: p.version.id as string, fileId };
  }
  /** Both windows ended, the hold released (as t13-hold does). */
  async function release(e: ExecutedAt) {
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, e.projectId);
    const rel = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended" } });
    expect(rel.status, JSON.stringify(rel.body)).toBe(200);
  }
  /** The one crew member linked to Crew's login (a login has one member), with insurance to 2099; made once. */
  let memberId: string | null = null;
  async function crewMember(): Promise<string> {
    if (memberId !== null) return memberId;
    const r = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew One", trades: ["shingle"], userId: w.crewA.userId, form1099: false });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.crewMember.id as string;
    const ins = await w.send(w.ownerA, "POST", `/api/crew-members/${id}/documents`, pdf("insurance"), {
      "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "insurance_certificate", "x-rooftec-expires-on": "2099-12-31",
    });
    expect(ins.status, JSON.stringify(ins.body)).toBe(201);
    memberId = id;
    return id;
  }

  it("a. two acceptances of one change version, different keys: one 200, one 409; one evidence row, one schedule 2", async () => {
    const e = await scheduled();
    const c = await changeReady(e);
    const rs = await Promise.all([acceptChangeApi(w, c.versionId, c.fileId), acceptChangeApi(w, c.versionId, c.fileId)]);
    const text = detail(rs);
    expect(rs.map((r) => r.status).sort(), text).toEqual([200, 409]);
    const winner = rs.find((r) => r.status === 200)!;
    const loser = rs.find((r) => r.status === 409)!;
    expect(["already_accepted", "stale_revision"], text).toContain(loser.body.error);
    expect(winner.body.version.state).toBe("accepted");
    expect(winner.body.schedule.number).toBe(2);
    expect(await count("select count(*) as n from evidence where subject_id = $1 and kind = 'quote_acceptance'", [c.versionId])).toBe(1);
    expect((await one<{ n: string }>("select string_agg(schedule_number::text, ',' order by schedule_number) as n from payment_schedule where agreement_id = $1", [e.agreementId])).n).toBe("1,2");
    expect((await one<{ version_id: string }>("select version_id from payment_schedule where agreement_id = $1 and schedule_number = 2", [e.agreementId])).version_id).toBe(c.versionId);
    const v = await one<{ state: string; accepted_evidence_id: string }>("select state, accepted_evidence_id from estimate_version where id = $1", [c.versionId]);
    expect(v).toMatchObject({ state: "accepted", accepted_evidence_id: winner.body.evidenceId });
  });

  it("b. an acceptance against the final installment's invoice: either order leaves one consistent schedule", async () => {
    for (let round = 0; round < 3; round += 1) {
      const e = await scheduled();
      for (const k of ["deposit", "progress"]) expect((await invoice(w, e.agreementId, k)).status).toBe(201);
      const c = await changeReady(e);
      const [acc, inv] = await Promise.all([acceptChangeApi(w, c.versionId, c.fileId), invoice(w, e.agreementId, "final")]);
      const text = detail([acc, inv]);
      const schedules = (await w.pool.query<{ id: string; schedule_number: number; version_id: string }>("select id, schedule_number, version_id from payment_schedule where agreement_id = $1 order by schedule_number", [e.agreementId])).rows;
      const finalInvoices = (await w.pool.query<{ schedule_id: string }>("select schedule_id from payment_document where agreement_id = $1 and kind = 'invoice' and installment_kind = 'final'", [e.agreementId])).rows;
      const evidence = await count("select count(*) as n from evidence where subject_id = $1 and kind = 'quote_acceptance'", [c.versionId]);
      const state = (await one<{ state: string }>("select state from estimate_version where id = $1", [c.versionId])).state;
      expect([200, 409], text).toContain(acc.status);
      expect([201, 409], text).toContain(inv.status);
      if (acc.status === 200) {
        // The accept won: schedule 2 carries the change version, and no final invoice sits on schedule 1.
        expect(state, text).toBe("accepted");
        expect(schedules.map((s) => s.schedule_number), text).toEqual([1, 2]);
        expect(schedules[1]!.version_id, text).toBe(c.versionId);
        expect(evidence, text).toBe(1);
        if (inv.status === 201) expect(finalInvoices.map((d) => d.schedule_id), text).toEqual([schedules[1]!.id]);
        else expect(["already_invoiced", "nothing_due"], text).toContain(inv.body.error);
        expect(finalInvoices.some((d) => d.schedule_id === schedules[0]!.id), text).toBe(false);
      } else {
        // The invoice won: the accept is refused and nothing of the change exists.
        expect(acc.body.error, text).toBe("final_invoiced");
        expect(inv.status, text).toBe(201);
        expect(state, text).toBe("approved");
        expect(schedules.map((s) => s.schedule_number), text).toEqual([1]);
        expect(evidence, text).toBe(0);
        expect(finalInvoices.map((d) => d.schedule_id), text).toEqual([schedules[0]!.id]);
      }
    }
  });

  /** The FX11 base world through the routes, unsigned and ready (the sign-off is the race). */
  async function readyWorld() {
    const e = await scheduled();
    const pid = e.projectId;
    const dep = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    await release(e);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${pid}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" })).status).toBe(201);
    const member = await crewMember();
    expect((await w.request(w.ownerA, "POST", `/api/projects/${pid}/crew`, { userId: w.crewA.userId })).status).toBe(201);
    const entry = await w.request(w.ownerA, "POST", `/api/projects/${pid}/schedule-entries`, {
      idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: null, startsOn: "2027-03-01", endsOn: "2027-03-02", status: "confirmed", confirmationNote: "Customer confirmed by phone", crewMemberId: member,
    });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);
    const review = await w.request(w.ownerA, "POST", `/api/projects/${pid}/site-reviews`, { idempotencyKey: key("review"), scheduleEntryId: entry.body.entry.id, weatherOk: true, siteOk: true });
    expect(review.status, JSON.stringify(review.body)).toBe(201);
    const wo = await w.request(w.ownerA, "POST", `/api/projects/${pid}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Tarp the porch before tear-off."] });
    expect(wo.status, JSON.stringify(wo.body)).toBe(201);
    const acc = await w.request(w.crewA, "POST", `/api/work-orders/${wo.body.workOrder.id}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One" });
    expect(acc.status, JSON.stringify(acc.body)).toBe(201);
    const mats = await w.request(w.ownerA, "GET", `/api/projects/${pid}/materials`);
    expect(mats.status, JSON.stringify(mats.body)).toBe(200);
    const lines = (mats.body.orders.flatMap((o: { lines: { id: string; ordered: string | null }[] }) => o.lines) as { id: string; ordered: string | null }[]).filter((l) => l.ordered !== null);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      for (const kind of ["purchase", "delivered"]) {
        const r = await w.request(w.ownerA, "POST", `/api/material-order-lines/${l.id}/events`, { idempotencyKey: key("ev"), kind, units: l.ordered, occurredOn: await today(w) });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
    }
    const paymentId = dep.body.payment.id as string;
    return { e, paymentId, pid };
  }

  it("c. a readiness sign-off against a deposit reversal: the sign-off never claims a deposit already reversed", async () => {
    for (let round = 0; round < 2; round += 1) {
      const { e, paymentId, pid } = await readyWorld();
      const g = await w.request(w.ownerA, "GET", `/api/projects/${pid}/readiness`);
      expect(g.status, JSON.stringify(g.body)).toBe(200);
      expect(g.body.allowed, JSON.stringify(g.body.facts)).toEqual({ ok: true });
      const day = await today(w);
      // The second round starts the reversal first, so the other order is reached as well.
      const startSign = () => w.request(w.ownerA, "POST", `/api/projects/${pid}/readiness-signoffs`, { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 });
      const startRev = () => pay(w, e.agreementId, { kind: "reversal", amount: "3000.00", relatesTo: paymentId, payerType: "homeowner", occurredOn: day });
      const [sign, rev] = round === 0 ? await Promise.all([startSign(), startRev()]) : await Promise.all([startRev(), startSign()]).then(([r, s]) => [s, r] as const);
      const text = detail([sign, rev]);
      expect(rev.status, text).toBe(201);
      const signoffs = await count("select count(*) as n from readiness_signoff where project_id = $1", [pid]);
      const after = await w.request(w.ownerA, "GET", `/api/projects/${pid}/readiness`);
      expect(after.status).toBe(200);
      const deposit = after.body.facts.find((f: { line: string }) => f.line === "pre_start_payment");
      expect(deposit, text).toMatchObject({ status: "not_ready", code: "deposit_not_paid" });
      if (sign.status === 201) {
        // The sign-off committed first: it stays as it is, and the reversal shows as changed since sign-off.
        expect(signoffs, text).toBe(1);
        expect(after.body.signoffs, text).toHaveLength(1);
        expect(after.body.changedSinceSignoff.map((x: { line: string }) => x.line), text).toContain("pre_start_payment");
        const row = await one<{ facts_sha256: string }>("select facts_sha256 from readiness_signoff where project_id = $1", [pid]);
        expect(row.facts_sha256, text).toBe(g.body.factsSha256);
      } else {
        // The reversal committed first: the sign-off is refused and nothing was written.
        expect(sign.status, text).toBe(409);
        expect(["not_ready", "facts_moved"], text).toContain(sign.body.error);
        expect(signoffs, text).toBe(0);
        expect(after.body.signoffs, text).toEqual([]);
      }
    }
  });

  it("c2. the reversal committed first (deterministic): the sign-off on the earlier facts is 409 facts_moved and writes nothing", async () => {
    const { e, paymentId, pid } = await readyWorld();
    const g = await w.request(w.ownerA, "GET", `/api/projects/${pid}/readiness`);
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    const rev = await pay(w, e.agreementId, { kind: "reversal", amount: "3000.00", relatesTo: paymentId, payerType: "homeowner", occurredOn: await today(w) });
    expect(rev.status, JSON.stringify(rev.body)).toBe(201);
    const sign = await w.request(w.ownerA, "POST", `/api/projects/${pid}/readiness-signoffs`, { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 });
    expect([sign.status, sign.body.error], JSON.stringify(sign.body)).toEqual([409, "facts_moved"]);
    expect(await count("select count(*) as n from readiness_signoff where project_id = $1", [pid])).toBe(0);
  });

  it("d. two reorders of 3 on a line whose reorderable is 4: one 201, one 409 acknowledge_required (reorder_exceeds_unfulfilled warning); 3 units reordered", async () => {
    const e = await executedAt(w, "10000.00");
    await release(e);
    const mats = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/materials`);
    expect(mats.status, JSON.stringify(mats.body)).toBe(200);
    const known = (mats.body.orders[0].lines as { id: string; ordered: string | null }[]).filter((l) => l.ordered !== null && BigInt(l.ordered) >= 4n);
    const line = known[0]!;
    const shorted = await w.request(w.ownerA, "POST", `/api/material-order-lines/${line.id}/events`, { idempotencyKey: key("ev"), kind: "shorted", units: 4, occurredOn: await today(w) });
    expect(shorted.status, JSON.stringify(shorted.body)).toBe(201);
    const reorder = () => w.request(w.ownerA, "POST", `/api/material-order-lines/${line.id}/reorder`, { idempotencyKey: key("ro"), units: 3 });
    const rs = await Promise.all([reorder(), reorder()]);
    const text = detail(rs);
    expect(rs.map((r) => r.status).sort(), text).toEqual([201, 409]);
    expect(rs.find((r) => r.status === 409)!.body.error, text).toBe("acknowledge_required");
    expect(rs.find((r) => r.status === 409)!.body.warnings[0].key, text).toBe("materials.reorder_exceeds_unfulfilled");
    expect(Number((await one<{ n: string }>("select coalesce(sum(ordered_units), 0)::text as n from material_order_line where reorder_of_line_id = $1", [line.id])).n)).toBe(3);
    expect(await count("select count(*) as n from material_order where project_id = $1 and source = 'reorder'", [e.projectId])).toBe(1);
    const view = (await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/materials`)).body.orders.flatMap((o: { lines: { id: string; fulfilment: { value: { reorderable: string } } }[] }) => o.lines).find((l: { id: string }) => l.id === line.id);
    expect(view.fulfilment.value.reorderable).toBe("1");
  });

  it("e. two decisions on one work order version for one crew member (Crew accepts, Owner/Admin rejects on behalf): one 201, one 409", async () => {
    const e = await executedAt(w, "10000.00");
    const member = await crewMember();
    expect((await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/crew`, { userId: w.crewA.userId })).status).toBe(201);
    const wo = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Tarp the porch before tear-off."] });
    expect(wo.status, JSON.stringify(wo.body)).toBe(201);
    const id = wo.body.workOrder.id as string;
    const rs = await Promise.all([
      w.request(w.crewA, "POST", `/api/work-orders/${id}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One" }),
      w.request(w.ownerA, "POST", `/api/work-orders/${id}/decisions`, { idempotencyKey: key("dec"), decision: "rejected", typedName: "Synthetic Owner", reason: "Synthetic: cannot start that week", crewMemberId: member }),
    ]);
    const text = detail(rs);
    expect(rs.map((r) => r.status).sort(), text).toEqual([201, 409]);
    expect(rs.find((r) => r.status === 409)!.body.error, text).toBe("already_decided");
    const rows = (await w.pool.query<{ decision: string; on_behalf: boolean }>("select decision, on_behalf from work_order_acceptance where work_order_version_id = $1 and crew_member_id = $2", [id, member])).rows;
    expect(rows, text).toHaveLength(1);
    const winner = rs.find((r) => r.status === 201)!;
    expect(rows[0]!.decision, text).toBe(winner.body.decision.decision);
    expect(rows[0]!.on_behalf, text).toBe(winner.body.decision.onBehalf);
  });

  it("e2. the per-project work order lock is taken by both writes: while another transaction holds it, a new version and a decision wait, then complete", async () => {
    // Race e cannot show the lock (the unique key on work_order_acceptance would still allow one winner). This holds the lock
    // from a separate connection, widening the window to as long as it is held: a write that does not take it finishes at once.
    const e = await executedAt(w, "10000.00");
    const member = await crewMember();
    const wo = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Tarp the porch before tear-off."] });
    expect(wo.status, JSON.stringify(wo.body)).toBe(201);
    const id = wo.body.workOrder.id as string;
    const holder = await w.pool.connect();
    const probe = async (send: () => Promise<{ status: number; body: any }>) => {
      await holder.query("begin");
      await holder.query("select pg_advisory_xact_lock(hashtextextended('work_order:' || $1::text, 0))", [e.projectId]);
      let settled = false;
      const pending = send().then((r) => { settled = true; return r; });
      // wait until a request is blocked on an advisory lock in this database (not just for time to pass), then hold a little longer
      let blocked = false;
      for (let i = 0; i < 100 && !blocked; i++) {
        blocked = (await w.pool.query("select 1 from pg_locks where locktype = 'advisory' and not granted and database = (select oid from pg_database where datname = current_database())")).rows.length > 0;
        if (!blocked) await new Promise((r) => setTimeout(r, 50));
      }
      await new Promise((r) => setTimeout(r, 300));
      // checked at the moment of release, before the holder commits: a write that skipped the lock would already be settled
      expect(blocked, "a request is waiting on the advisory lock").toBe(true);
      expect(settled, "the request is still pending when the lock holder releases").toBe(false);
      await holder.query("commit");
      return pending;
    };
    try {
      const decision = await probe(() => w.request(w.ownerA, "POST", `/api/work-orders/${id}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Owner", crewMemberId: member }));
      expect(decision.status, JSON.stringify(decision.body)).toBe(201);
      const next = await probe(() => w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: id, notes: ["Tarp the porch and the garden."] }));
      expect(next.status, JSON.stringify(next.body)).toBe(201);
    } finally {
      await holder.query("rollback").catch(() => {});
      holder.release();
    }
  });
});
