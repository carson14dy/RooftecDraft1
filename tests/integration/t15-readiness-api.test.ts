import { createHash, randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, backdateExecution } from "./agreement-helpers";
import { hasDatabase, newProject, type Member, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { acceptChangeApi, approveChange, prepareChange, uploadedChangeReturn } from "./t15-api-helpers";

// T15 stage 3 (S3-06; CG8, CG13, C.6, C.7, FX11, FX09-e2r, MNY7, PERMIT-U, HOLD-1, invariant 10): production records, install
// readiness derived from them with the immutable sign-off, SQL and domain parity, and the project summary. The base world is
// built through the routes. Every value is synthetic. The rules are proposed: Carson confirms.

const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
const HEX64 = "a".repeat(64);
const START = "2027-03-01";
const END = "2027-03-02";

interface Job {
  e: ExecutedAt;
  paymentId: string | null;
  entryId: string;
  woId: string;
  reviewId: string;
  lines: { id: string; ordered: bigint }[];
}
interface Opts {
  schedule?: boolean;
  release?: boolean;
  permit?: "no" | "unknown" | null;
  /** Units short of delivery on the largest line (a partial delivery). */
  short?: bigint;
}

describe.skipIf(!hasDatabase)("T15: readiness, production records and the summary (API)", () => {
  let w: World;
  let crew1: string; // linked to w.crewA, insurance to 2099, 1099 flag false
  let crew2: string; // another member, valid insurance
  const url = (pid: string, tail: string) => `/api/projects/${pid}/${tail}`;
  const count = async (sql: string, p: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, p)).rows[0]!.n);
  const signCount = (pid: string) => count("select count(*) as n from readiness_signoff where project_id = $1", [pid]);

  const crewDoc = (id: string, kind: string, headers: Record<string, string> = {}) =>
    w.send(w.ownerA, "POST", `/api/crew-members/${id}/documents`, pdf(kind), { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": kind, ...headers });
  async function member(name: string, userId: string | null, over: Record<string, unknown> = {}): Promise<string> {
    const r = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: name, trades: ["shingle"], ...(userId ? { userId } : {}), form1099: false, ...over });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.crewMember.id as string;
    const ins = await crewDoc(id, "insurance_certificate", { "x-rooftec-expires-on": "2099-12-31" });
    expect(ins.status, JSON.stringify(ins.body)).toBe(201);
    return id;
  }

  const entry = (pid: string, over: Record<string, unknown> = {}, m: Member = w.ownerA) =>
    w.request(m, "POST", url(pid, "schedule-entries"), {
      idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: null, startsOn: START, endsOn: END, status: "confirmed", confirmationNote: "Customer confirmed by phone", crewMemberId: crew1, ...over,
    });
  const review = (pid: string, entryId: string, over: Record<string, unknown> = {}, m: Member = w.ownerA) =>
    w.request(m, "POST", url(pid, "site-reviews"), { idempotencyKey: key("review"), scheduleEntryId: entryId, weatherOk: true, siteOk: true, ...over });
  const permit = (pid: string, over: Record<string, unknown> = {}, m: Member = w.ownerA) => w.request(m, "POST", url(pid, "permits"), { idempotencyKey: key("permit"), permitRequired: "no", ...over });
  const workOrder = (pid: string, head: string | null) => w.request(w.ownerA, "POST", url(pid, "work-orders"), { idempotencyKey: key("wo"), expectedHeadWorkOrderId: head, notes: ["Tarp the porch before tear-off."] });
  const decide = (woId: string, over: Record<string, unknown> = {}, m: Member = w.crewA) =>
    w.request(m, "POST", `/api/work-orders/${woId}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One", ...over });
  const readiness = (pid: string, m: Member | null = w.ownerA) => w.request(m, "GET", url(pid, "readiness"));
  const summary = (pid: string, m: Member | null = w.ownerA) => w.request(m, "GET", url(pid, "summary"));
  async function sign(pid: string, m: Member = w.ownerA, over: Record<string, unknown> = {}) {
    const g = await readiness(pid, m);
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    return w.request(m, "POST", url(pid, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256, ...over });
  }

  /** The line:code pairs of the facts that are not ready, by the route and by readiness_blockers; they must be equal. */
  async function parity(pid: string, m: Member = w.ownerA) {
    const g = await readiness(pid, m);
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    const sql = await asMember(w, w.ownerA, (c) => c.query<{ line: string; code: string; status: string }>("select line, code, status from readiness_blockers(app_company_id(), $1)", [pid]));
    const a = sql.rows.map((r) => `${r.line}:${r.code}:${r.status}`).sort();
    const b = g.body.facts.filter((f: { status: string }) => f.status !== "ready").map((f: { line: string; code: string; status: string }) => `${f.line}:${f.code}:${f.status}`).sort();
    expect(b).toEqual(a);
    return g.body;
  }
  const notReady = (body: { facts: { line: string; code: string; status: string }[] }) => body.facts.filter((f) => f.status !== "ready").map((f) => `${f.line}:${f.code}`);
  const lines = (body: { changedSinceSignoff: { line: string }[] }) => body.changedSinceSignoff.map((x) => x.line);
  const codes = (body: { changedSinceSignoff: { line: string; code: string }[] }) => Object.fromEntries(body.changedSinceSignoff.map((x) => [x.line, x.code]));

  async function release(e: ExecutedAt) {
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, e.projectId);
    const rel = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended" } });
    expect(rel.status, JSON.stringify(rel.body)).toBe(200);
  }

  /** The FX11 base world, through the routes. */
  async function build(o: Opts = {}): Promise<Job> {
    const e = await executedAt(w, "10000.00");
    const pid = e.projectId;
    let paymentId: string | null = null;
    if (o.schedule !== false) {
      const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
      expect(s.status, JSON.stringify(s.body)).toBe(201);
      const p = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      paymentId = p.body.payment.id;
    }
    if (o.release !== false) await release(e);
    if (o.permit !== null) {
      const p = await permit(pid, { permitRequired: o.permit ?? "no" });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
    }
    const asg = await w.request(w.ownerA, "POST", url(pid, "crew"), { userId: w.crewA.userId });
    expect(asg.status, JSON.stringify(asg.body)).toBe(201);
    const en = await entry(pid);
    expect(en.status, JSON.stringify(en.body)).toBe(201);
    const rv = await review(pid, en.body.entry.id);
    expect(rv.status, JSON.stringify(rv.body)).toBe(201);
    const wo = await workOrder(pid, null);
    expect(wo.status, JSON.stringify(wo.body)).toBe(201);
    const acc = await decide(wo.body.workOrder.id);
    expect(acc.status, JSON.stringify(acc.body)).toBe(201);
    // every line of the draft order purchased and delivered in full
    const mats = await w.request(w.ownerA, "GET", url(pid, "materials"));
    expect(mats.status, JSON.stringify(mats.body)).toBe(200);
    const all = mats.body.orders.flatMap((x: { lines: { id: string; ordered: string | null }[] }) => x.lines);
    const known = all.filter((l: { ordered: string | null }) => l.ordered !== null) as { id: string; ordered: string }[];
    expect(known.length, "every take-off line has a quantity").toBe(all.length);
    const biggest = [...known].sort((a, b) => Number(BigInt(b.ordered) - BigInt(a.ordered)))[0]!;
    for (const l of known) {
      const units = l.id === biggest.id ? BigInt(l.ordered) - (o.short ?? 0n) : BigInt(l.ordered);
      if (units <= 0n) continue;
      if (o.release !== false) {
        const p = await w.request(w.ownerA, "POST", `/api/material-order-lines/${l.id}/events`, { idempotencyKey: key("ev"), kind: "purchase", units: units.toString(), occurredOn: await today(w) });
        expect(p.status, JSON.stringify(p.body)).toBe(201);
      }
      const d = await w.request(w.ownerA, "POST", `/api/material-order-lines/${l.id}/events`, { idempotencyKey: key("ev"), kind: "delivered", units: units.toString(), occurredOn: await today(w) });
      expect(d.status, JSON.stringify(d.body)).toBe(201);
    }
    return { e, paymentId, entryId: en.body.entry.id, woId: wo.body.workOrder.id, reviewId: rv.body.siteReview.id, lines: known.map((l) => ({ id: l.id, ordered: BigInt(l.ordered) })) };
  }

  /** A built world that is ready and signed. */
  async function signed(o: Opts = {}) {
    const j = await build(o);
    const g = await parity(j.e.projectId);
    expect(notReady(g)).toEqual([]);
    expect(g.allowed).toEqual({ ok: true });
    const s = await sign(j.e.projectId);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return { j, signoff: s.body.signoff };
  }

  beforeAll(async () => {
    w = await paymentApiWorld("t15rd");
    crew1 = await member("Synthetic Crew One", w.crewA.userId);
    crew2 = await member("Synthetic Crew Two", null);
  }, 180_000);
  afterAll(async () => w?.close());

  describe("the ready world", () => {
    it("is ready from records, signs once, and stamps the versions it was checked against", async () => {
      const j = await build();
      const pid = j.e.projectId;
      const g = await parity(pid);
      expect(notReady(g)).toEqual([]);
      expect(g.facts).toHaveLength(8);
      expect(g.facts.map((f: { line: string }) => f.line)).toEqual(["agreement", "pre_start_payment", "materials", "permits_holds", "crew", "crew_documents", "schedule", "site_weather_safety"]);
      for (const f of g.facts) expect(f.source).toMatchObject({ table: expect.any(String), id: expect.any(String), actorId: expect.any(String), at: expect.any(String), versionId: j.e.versionId });
      expect(g.facts.find((f: { line: string }) => f.line === "pre_start_payment").detail).toEqual({ requiredCents: "300000", paidCents: "300000" });
      expect(g.current).toMatchObject({ agreementId: j.e.agreementId, contractVersionId: j.e.versionId, workOrderVersionId: j.woId, scheduleEntryId: j.entryId });
      expect(g.signoffs).toEqual([]);
      expect(g.changedSinceSignoff).toEqual([]);
      expect(g.schedule.install.id).toBe(j.entryId);
      expect(g.schedule.delivery).toBeNull();
      expect(g.siteReviews).toHaveLength(1);
      expect(g.permits[0]).toMatchObject({ permitRequired: "no", status: null });

      const s = await sign(pid);
      expect(s.status, JSON.stringify(s.body)).toBe(201);
      expect(s.body.signoff).toMatchObject({ contractVersionId: j.e.versionId, contractVersionNumber: 1, workOrderVersionId: j.woId, workOrderNumber: 1, scheduleEntryId: j.entryId });
      const row = (await w.pool.query("select * from readiness_signoff where project_id = $1", [pid])).rows[0];
      expect(row).toMatchObject({ agreement_id: j.e.agreementId, contract_version_id: j.e.versionId, work_order_version_id: j.woId, schedule_entry_id: j.entryId, schema: "rooftec.readiness/1" });
      expect(row.facts_sha256).toBe(createHash("sha256").update(row.facts_json, "utf8").digest("hex"));
      expect(row.facts_json).not.toMatch(/detail|cents|\$/);
      const after = await readiness(pid);
      expect(after.body.signoffs).toHaveLength(1);
      expect(after.body.signoffs[0]).toMatchObject({ id: s.body.signoff.id, signedBy: w.ownerA.userId });
      expect(after.body.changedSinceSignoff).toEqual([]);
    });

    it("replays by key: no new row; another body is key_reused; a stale hash is facts_moved with the current facts", async () => {
      const { j } = await signed();
      const pid = j.e.projectId;
      const g = await readiness(pid);
      const k = key("sign");
      const body = { idempotencyKey: k, expectedFactsSha256: g.body.factsSha256 };
      const before = await signCount(pid);
      const first = await w.request(w.ownerA, "POST", url(pid, "readiness-signoffs"), body);
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const again = await w.request(w.ownerA, "POST", url(pid, "readiness-signoffs"), body);
      expect(again.status, JSON.stringify(again.body)).toBe(200);
      expect(again.body.signoff.id).toBe(first.body.signoff.id);
      expect(await signCount(pid)).toBe(before + 1);
      const other = await w.request(w.ownerA, "POST", url(pid, "readiness-signoffs"), { ...body, expectedFactsSha256: HEX64 });
      expect(other.status).toBe(409);
      expect(other.body.error).toBe("key_reused");
      const stale = await w.request(w.ownerA, "POST", url(pid, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: HEX64 });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("facts_moved");
      expect(stale.body.factsSha256).toBe(g.body.factsSha256);
      expect(stale.body.facts).toHaveLength(8);
      expect(await signCount(pid)).toBe(before + 1);
      expect((await w.request(w.ownerA, "POST", url(pid, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: "nope" })).status).toBe(400);
    });
  });

  describe("FX11: each change clears only the facts it affects, naming who and the next action", () => {
    it("FX11-1: a tentative reschedule clears schedule and the site review tied to the old entry", async () => {
      const { j } = await signed();
      const pid = j.e.projectId;
      const n = await signCount(pid);
      const r = await entry(pid, { expectedHeadEntryId: j.entryId, kind: "install", status: "tentative", confirmationNote: undefined, startsOn: "2027-03-08", endsOn: "2027-03-09", rescheduleReason: "weather" });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const g = await parity(pid);
      expect(lines(g)).toEqual(["schedule", "site_weather_safety"]);
      expect(codes(g)).toEqual({ schedule: "schedule_tentative", site_weather_safety: "site_review_missing" });
      for (const x of g.changedSinceSignoff) expect(x).toMatchObject({ who: "owner_admin", action: expect.any(String), changedBy: expect.any(String) });
      expect(g.changedSinceSignoff[0].action).toBe("Confirm the install date with the customer");
      expect(notReady(g)).toEqual(["schedule:schedule_tentative", "site_weather_safety:site_review_missing"]);
      expect(await signCount(pid)).toBe(n);
      const refused = await sign(pid);
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ error: "not_ready", line: "schedule", blocker: "schedule_tentative" });
    });

    it("FX11-2: WO v2 and the crew's rejection clear crew only", async () => {
      const { j } = await signed();
      const pid = j.e.projectId;
      const v2 = await workOrder(pid, j.woId);
      expect(v2.status, JSON.stringify(v2.body)).toBe(201);
      const mid = await parity(pid);
      expect(codes(mid)).toEqual({ crew: "work_order_not_accepted" });
      const no = await decide(v2.body.workOrder.id, { decision: "rejected", reason: "Synthetic: cannot start that week" });
      expect(no.status, JSON.stringify(no.body)).toBe(201);
      const g = await parity(pid);
      expect(lines(g)).toEqual(["crew"]);
      expect(codes(g)).toEqual({ crew: "work_order_declined" });
      expect(g.changedSinceSignoff[0]).toMatchObject({ who: "owner_admin", action: "Reassign or revise the work order", changedBy: w.crewA.userId });
      expect(g.current.workOrderVersionId).toBe(v2.body.workOrder.id);
    });

    it("FX11-3 (server mapping): a reassignment is a new confirmed install entry with reason crew; crew, crew documents, schedule and the site review move", async () => {
      const { j } = await signed();
      const pid = j.e.projectId;
      const r = await entry(pid, { expectedHeadEntryId: j.entryId, crewMemberId: crew2, rescheduleReason: "crew" });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const g = await parity(pid);
      expect(lines(g)).toEqual(["crew", "crew_documents", "schedule", "site_weather_safety"]);
      expect(codes(g)).toEqual({ crew: "work_order_not_accepted", crew_documents: "ok", schedule: "ok", site_weather_safety: "site_review_missing" });
      // crew2 accepting on behalf, and a review of the new entry, make it ready again: a new sign-off
      const acc = await w.request(w.ownerA, "POST", `/api/work-orders/${j.woId}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew Two", crewMemberId: crew2 });
      expect(acc.status, JSON.stringify(acc.body)).toBe(201);
      expect((await review(pid, r.body.entry.id)).status).toBe(201);
      const ready = await parity(pid);
      expect(notReady(ready)).toEqual([]);
      expect(lines(ready)).toEqual(["crew", "crew_documents", "schedule", "site_weather_safety"]);
      const s = await sign(pid);
      expect(s.status, JSON.stringify(s.body)).toBe(201);
      expect(s.body.signoff.scheduleEntryId).toBe(r.body.entry.id);
      expect((await readiness(pid)).body.signoffs).toHaveLength(2);
      expect((await readiness(pid)).body.changedSinceSignoff).toEqual([]);
    });

    it("FX11-4: a partial delivery clears materials only (70 of 84 modelled with the line's own numbers: 14 units short)", async () => {
      // a world whose largest line is 14 units short of delivery
      const j = await build({ short: 14n });
      const g0 = await parity(j.e.projectId);
      expect(notReady(g0)).toEqual(["materials:materials_outstanding"]);
      expect((await sign(j.e.projectId)).status).toBe(409);
      // a signed world, then 14 units come back (a return reopens them)
      const { j: s } = await signed();
      const up = await w.send(w.ownerA, "POST", url(s.e.projectId, "job-documents"), pdf("return"), { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "return_photo" });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      const big = [...s.lines].sort((a, b) => Number(b.ordered - a.ordered))[0]!;
      const ev = await w.request(w.ownerA, "POST", `/api/material-order-lines/${big.id}/events`, { idempotencyKey: key("ev"), kind: "returned", units: "14", occurredOn: await today(w), jobDocumentId: up.body.document.id });
      expect(ev.status, JSON.stringify(ev.body)).toBe(201);
      const g = await parity(s.e.projectId);
      expect(lines(g)).toEqual(["materials"]);
      expect(codes(g)).toEqual({ materials: "materials_outstanding" });
      expect(g.changedSinceSignoff[0]).toMatchObject({ who: "owner_admin", action: "Receive or reorder the outstanding units" });
    });

    it("FX11-5: an accepted change with added units clears materials and crew", async () => {
      const { j } = await signed();
      const pid = j.e.projectId;
      const made = await prepareChange(w, w.ownerA, pid, { total: "11200.00", expectedHeadVersionId: j.e.versionId });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const versionId = made.body.version.id as string;
      // test only: the draft change's frozen roof area grows before approval, so the change adds units (as t15-materials-api does)
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        await c.query(
          `update estimate_version set snapshot_json = replace(snapshot_json, '"2200"', '"3300"'),
                  snapshot_sha256 = encode(sha256(convert_to(replace(snapshot_json, '"2200"', '"3300"'), 'UTF8')), 'hex') where id = $1`,
          [versionId],
        );
        await c.query("commit");
      } finally {
        c.release();
      }
      const ap = await approveChange(w, versionId);
      expect(ap.status, JSON.stringify(ap.body)).toBe(200);
      const file = await uploadedChangeReturn(w, versionId);
      const acc = await acceptChangeApi(w, versionId, file);
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);
      const co = await w.request(w.ownerA, "POST", url(pid, "material-orders"), { idempotencyKey: key("co"), changeVersionId: versionId, fulfilment: "undecided" });
      expect(co.status, JSON.stringify(co.body)).toBe(201);
      const mid = await parity(pid);
      expect(codes(mid)).toMatchObject({ materials: "materials_outstanding", crew: "work_order_missing" });
      const v2 = await workOrder(pid, j.woId);
      expect(v2.status, JSON.stringify(v2.body)).toBe(201);
      const g = await parity(pid);
      expect(lines(g)).toEqual(["materials", "crew"]);
      expect(codes(g)).toEqual({ materials: "materials_outstanding", crew: "work_order_not_accepted" });
      expect(g.current.contractVersionId).toBe(versionId);
      expect(g.facts.find((f: { line: string }) => f.line === "crew").source.versionId).toBe(versionId);
      expect((await sign(pid)).status).toBe(409);
      // the signed record, its versions and the old work order are untouched
      const old = (await w.pool.query("select contract_version_id, work_order_version_id from readiness_signoff where project_id = $1", [pid])).rows;
      expect(old).toEqual([{ contract_version_id: j.e.versionId, work_order_version_id: j.woId }]);
    });

    it("FX11-6: a confirmed entry without a note is a 400; a tentative entry keeps the schedule not ready", async () => {
      const j = await build();
      const pid = j.e.projectId;
      const bad = await entry(pid, { expectedHeadEntryId: j.entryId, confirmationNote: undefined, rescheduleReason: "customer", startsOn: "2027-03-10", endsOn: "2027-03-11" });
      expect(bad.status).toBe(400);
      expect(bad.body.message).toBe("A confirmed date records how it was confirmed (evidence, not a colour).");
      const blank = await entry(pid, { expectedHeadEntryId: j.entryId, confirmationNote: "   ", rescheduleReason: "customer", startsOn: "2027-03-10", endsOn: "2027-03-11" });
      expect(blank.status).toBe(400);
      expect(await count("select count(*) as n from schedule_entry where project_id = $1", [pid])).toBe(1);
      const t = await entry(pid, { expectedHeadEntryId: j.entryId, status: "tentative", confirmationNote: undefined });
      expect(t.status, JSON.stringify(t.body)).toBe(201);
      const g = await parity(pid);
      expect(codes({ changedSinceSignoff: g.facts.filter((f: { status: string }) => f.status !== "ready") })).toMatchObject({ schedule: "schedule_tentative" });
      expect(g.allowed.ok).toBe(false);
    });

    it("FX09-e2r: a real 3000.00 reversal of the deposit clears pre_start_payment and adds no sign-off row", async () => {
      const { j } = await signed();
      const pid = j.e.projectId;
      const n = await signCount(pid);
      const rev = await pay(w, j.e.agreementId, { kind: "reversal", amount: "3000.00", relatesTo: j.paymentId, payerType: "homeowner", occurredOn: await today(w) });
      expect(rev.status, JSON.stringify(rev.body)).toBe(201);
      const g = await parity(pid);
      expect(lines(g)).toEqual(["pre_start_payment"]);
      expect(codes(g)).toEqual({ pre_start_payment: "deposit_not_paid" });
      expect(g.changedSinceSignoff[0]).toMatchObject({ who: "owner_admin", action: "Record the deposit payment", changedBy: w.ownerA.userId });
      expect(g.facts.find((f: { line: string }) => f.line === "pre_start_payment").source.table).toBe("payment_event");
      expect(await signCount(pid)).toBe(n);
    });
  });

  describe("blockers and invariants", () => {
    it("MNY7: with no payment schedule the payment line is unknown, names MNY-7, and blocks the sign-off", async () => {
      const j = await build({ schedule: false });
      const g = await parity(j.e.projectId);
      const f = g.facts.find((x: { line: string }) => x.line === "pre_start_payment");
      expect(f).toMatchObject({ status: "unknown", code: "payment_unknown", constantId: "MNY-7" });
      expect(f.nextAction.action).toContain("MNY-7");
      expect(notReady(g)).toEqual(["pre_start_payment:payment_unknown"]);
      const s = await sign(j.e.projectId);
      expect(s.status).toBe(409);
      expect(s.body).toMatchObject({ error: "not_ready", line: "pre_start_payment", blocker: "payment_unknown" });
      expect(await signCount(j.e.projectId)).toBe(0);
    });

    it("PERMIT-U: an unknown permit is not the same as no permit, and blocks the sign-off", async () => {
      const j = await build({ permit: "unknown" });
      const g = await parity(j.e.projectId);
      expect(g.facts.find((x: { line: string }) => x.line === "permits_holds")).toMatchObject({ status: "unknown", code: "permit_unknown" });
      expect((await sign(j.e.projectId)).status).toBe(409);
      // recording that none is required clears it
      expect((await permit(j.e.projectId, { permitRequired: "no" })).status).toBe(201);
      expect(notReady(await parity(j.e.projectId))).toEqual([]);
      // a permit that is required is ready only once pulled
      expect((await permit(j.e.projectId, { permitRequired: "yes", status: "applied", authority: "Synthetic City" })).status).toBe(201);
      expect(notReady(await parity(j.e.projectId))).toEqual(["permits_holds:permit_not_pulled"]);
      expect((await permit(j.e.projectId, { permitRequired: "yes", status: "pulled", authority: "Synthetic City", permitNumber: "SYN-1", fee: "125.00", appliedOn: "2027-02-01", issuedOn: "2027-02-10" })).status).toBe(201);
      expect(notReady(await parity(j.e.projectId))).toEqual([]);
    });

    it("HOLD-1: before the hold is released the permits line is order_hold", async () => {
      const j = await build({ release: false });
      const g = await parity(j.e.projectId);
      expect(g.facts.find((x: { line: string }) => x.line === "permits_holds")).toMatchObject({ status: "not_ready", code: "order_hold" });
      expect((await sign(j.e.projectId)).status).toBe(409);
      await release(j.e);
      const after = await parity(j.e.projectId);
      expect(after.facts.find((x: { line: string }) => x.line === "permits_holds").status).toBe("ready");
    });

    it("invariant 10: a stage move creates no readiness evidence, and readiness stays unsigned", async () => {
      const j = await build();
      const pid = j.e.projectId;
      const before = await readiness(pid);
      const stage = (await w.request(w.ownerA, "GET", `/api/projects/${pid}`)).body.stages.find((s: { key: string }) => s.key === "install");
      const mv = await w.request(w.ownerA, "POST", url(pid, "stages/install"), { state: "done", revision: stage.revision });
      expect(mv.status, JSON.stringify(mv.body)).toBe(200);
      const after = await readiness(pid);
      expect(after.body.facts).toEqual(before.body.facts);
      expect(after.body.factsSha256).toBe(before.body.factsSha256);
      expect(after.body.signoffs).toEqual([]);
      expect(await signCount(pid)).toBe(0);
      expect(JSON.stringify(after.body)).not.toContain("measurement");
    });

    it("there is no measurement line (C.7): the eight lines only", async () => {
      const j = await build({ schedule: false });
      const g = await readiness(j.e.projectId);
      expect(g.body.facts.map((f: { line: string }) => f.line)).not.toContain("measurement");
      expect(g.body.facts).toHaveLength(8);
    });
  });

  describe("production records", () => {
    it("schedule entries: the head check, the reschedule reason, an inactive crew member, replays and roles", async () => {
      const j = await build();
      const pid = j.e.projectId;
      const first = await w.pool.query("select * from schedule_entry where project_id = $1", [pid]);
      expect(first.rows).toHaveLength(1);
      // a first entry again, with no head named
      const moved = await entry(pid, { expectedHeadEntryId: null });
      expect(moved.status).toBe(409);
      expect(moved.body).toMatchObject({ error: "schedule_moved", headEntryId: j.entryId });
      // a move of the dates needs its reason (the guard)
      const noReason = await entry(pid, { expectedHeadEntryId: j.entryId, startsOn: "2027-03-15", endsOn: "2027-03-16" });
      expect(noReason.status).toBe(400);
      // the same dates and crew confirmed again name no reason
      const withReason = await entry(pid, { expectedHeadEntryId: j.entryId, rescheduleReason: "weather" });
      expect(withReason.status).toBe(400);
      expect(await count("select count(*) as n from schedule_entry where project_id = $1", [pid])).toBe(1);
      // an inactive crew member
      const gone = await member("Synthetic Crew Gone", null);
      expect((await w.request(w.ownerA, "PATCH", `/api/crew-members/${gone}`, { revision: 1, active: false })).status).toBe(200);
      const inactive = await entry(pid, { expectedHeadEntryId: j.entryId, crewMemberId: gone, rescheduleReason: "crew" });
      expect(inactive.status).toBe(409);
      expect(inactive.body.error).toBe("crew_inactive");
      // a delivery entry is its own chain
      const del = await entry(pid, { kind: "delivery", expectedHeadEntryId: null, crewMemberId: undefined, startsOn: "2027-02-26", endsOn: "2027-02-26" });
      expect(del.status, JSON.stringify(del.body)).toBe(201);
      expect(del.body.entry).toMatchObject({ kind: "delivery", status: "confirmed", supersedesId: null });
      expect((await readiness(pid)).body.schedule.delivery.id).toBe(del.body.entry.id);
      // the same key and body replay; another body is key_reused
      const k = key("entry");
      const body = { idempotencyKey: k, kind: "install", expectedHeadEntryId: j.entryId, startsOn: START, endsOn: "2027-03-03", status: "tentative", rescheduleReason: "weather", crewMemberId: crew1 };
      const a = await w.request(w.ownerA, "POST", url(pid, "schedule-entries"), body);
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      const b = await w.request(w.ownerA, "POST", url(pid, "schedule-entries"), body);
      expect(b.status).toBe(200);
      expect(b.body.entry.id).toBe(a.body.entry.id);
      const c = await w.request(w.ownerA, "POST", url(pid, "schedule-entries"), { ...body, endsOn: "2027-03-04" });
      expect(c.status).toBe(409);
      expect(c.body.error).toBe("key_reused");
      expect(await count("select count(*) as n from schedule_entry where project_id = $1", [pid])).toBe(3);
      // roles: only Owner/Admin keeps the schedule
      for (const m of [w.crewA, w.estimatorA]) expect((await entry(pid, { expectedHeadEntryId: a.body.entry.id }, m)).status).toBe(403);
      expect((await entry(pid, { expectedHeadEntryId: null }, w.ownerB)).status).toBe(404);
      // a bad body
      expect((await entry(pid, { kind: "pickup" })).status).toBe(400);
      expect((await entry(pid, { startsOn: "2027-03-05", endsOn: "2027-03-04" })).status).toBe(400);
      expect((await entry(pid, { expectedHeadEntryId: undefined })).status).toBe(400);
    });

    it("site reviews: of the current install entry only; an attestation; replays", async () => {
      const j = await build();
      const pid = j.e.projectId;
      const re = await entry(pid, { expectedHeadEntryId: j.entryId, startsOn: "2027-03-08", endsOn: "2027-03-09", rescheduleReason: "customer" });
      expect(re.status, JSON.stringify(re.body)).toBe(201);
      const old = await review(pid, j.entryId);
      expect(old.status).toBe(409);
      expect(old.body).toMatchObject({ error: "schedule_moved", headEntryId: re.body.entry.id });
      const bad = await review(pid, re.body.entry.id, { weatherOk: "yes" });
      expect(bad.status).toBe(400);
      const k = key("review");
      const body = { idempotencyKey: k, scheduleEntryId: re.body.entry.id, weatherOk: true, siteOk: false, safetyNote: "Synthetic: ladder access blocked" };
      const a = await w.request(w.ownerA, "POST", url(pid, "site-reviews"), body);
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      expect(a.body.siteReview).toMatchObject({ weatherOk: true, siteOk: false, safetyNote: "Synthetic: ladder access blocked" });
      const r = await w.request(w.ownerA, "POST", url(pid, "site-reviews"), body);
      expect(r.status).toBe(200);
      expect(r.body.siteReview.id).toBe(a.body.siteReview.id);
      expect((await w.request(w.ownerA, "POST", url(pid, "site-reviews"), { ...body, siteOk: true })).body.error).toBe("key_reused");
      expect(await count("select count(*) as n from site_review where schedule_entry_id = $1", [re.body.entry.id])).toBe(1);
      const g = await parity(pid);
      expect(g.facts.find((f: { line: string }) => f.line === "site_weather_safety")).toMatchObject({ status: "not_ready", code: "site_not_ok" });
      for (const m of [w.crewA, w.estimatorA]) expect((await review(pid, re.body.entry.id, {}, m)).status).toBe(403);
    });

    it("permits: no owner or contractor field; status only when required; the fee is dollars and stays out of a PM's view", async () => {
      const j = await build({ permit: null });
      const pid = j.e.projectId;
      expect((await readiness(pid)).body.facts.find((f: { line: string }) => f.line === "permits_holds").code).toBe("permit_missing");
      for (const field of ["ownerName", "contractor", "phone", "email"]) expect((await permit(pid, { [field]: "x" })).status).toBe(400);
      expect((await permit(pid, { permitRequired: "yes" })).status).toBe(400);
      expect((await permit(pid, { permitRequired: "no", status: "pulled" })).status).toBe(400);
      expect((await permit(pid, { permitRequired: "yes", status: "pulled", fee: "12.345" })).status).toBe(400);
      expect((await permit(pid, { permitRequired: "yes", status: "pulled", fee: "-1.00" })).status).toBe(400);
      expect((await permit(pid, { permitRequired: "yes", status: "pulled", appliedOn: "yesterday" })).status).toBe(400);
      expect(await count("select count(*) as n from permit where project_id = $1", [pid])).toBe(0);
      const k = key("permit");
      const body = { idempotencyKey: k, permitRequired: "yes", status: "pulled", authority: "Synthetic City", permitNumber: "SYN-9", fee: "125.50", appliedOn: "2027-02-01", issuedOn: "2027-02-10" };
      const a = await w.request(w.ownerA, "POST", url(pid, "permits"), body);
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      expect(a.body.permit).toMatchObject({ permitRequired: "yes", status: "pulled", feeCents: "12550", fee: "125.50", authority: "Synthetic City" });
      expect((await w.request(w.ownerA, "POST", url(pid, "permits"), body)).status).toBe(200);
      expect((await w.request(w.ownerA, "POST", url(pid, "permits"), { ...body, fee: "1.00" })).body.error).toBe("key_reused");
      expect(await count("select count(*) as n from permit where project_id = $1", [pid])).toBe(1);
      for (const m of [w.crewA, w.estimatorA]) expect((await permit(pid, {}, m)).status).toBe(403);
      expect((await readiness(pid)).body.permits[0].feeCents).toBe("12550");
    });
  });


  describe("concurrency", () => {
    it("the same key sent twice at once makes one row and the second replays it (sign-off and schedule entry)", async () => {
      const { j } = await signed();
      const pid = j.e.projectId;
      const g = await readiness(pid);
      const sk = { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 };
      const before = await signCount(pid);
      const both = await Promise.all([1, 2].map(() => w.request(w.ownerA, "POST", url(pid, "readiness-signoffs"), sk)));
      expect(both.map((r) => r.status).sort(), JSON.stringify(both.map((r) => r.body))).toEqual([200, 201]);
      expect(both[0]!.body.signoff.id).toBe(both[1]!.body.signoff.id);
      expect(await signCount(pid)).toBe(before + 1);

      const ek = { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: j.entryId, startsOn: START, endsOn: "2027-03-03", status: "tentative", rescheduleReason: "weather", crewMemberId: crew1 };
      const two = await Promise.all([1, 2].map(() => w.request(w.ownerA, "POST", url(pid, "schedule-entries"), ek)));
      expect(two.map((r) => r.status).sort(), JSON.stringify(two.map((r) => r.body))).toEqual([200, 201]);
      expect(await count("select count(*) as n from schedule_entry where project_id = $1", [pid])).toBe(2);
    });

    it("a sign-off racing a reversal of the deposit never stamps a deposit that is no longer paid", async () => {
      const j = await build();
      const pid = j.e.projectId;
      const g = await readiness(pid);
      const day = await today(w);
      const [s, rev] = await Promise.all([
        w.request(w.ownerA, "POST", url(pid, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 }),
        pay(w, j.e.agreementId, { kind: "reversal", amount: "3000.00", relatesTo: j.paymentId, payerType: "homeowner", occurredOn: day }),
      ]);
      expect(rev.status, JSON.stringify(rev.body)).toBe(201);
      expect([201, 409], JSON.stringify(s.body)).toContain(s.status);
      if (s.status === 409) expect(["facts_moved", "not_ready"]).toContain(s.body.error);
      const rows = (await w.pool.query<{ facts_json: string }>("select facts_json from readiness_signoff where project_id = $1", [pid])).rows;
      expect(rows).toHaveLength(s.status === 201 ? 1 : 0);
      // a stamp, if any, was taken before the reversal committed: the deposit is not paid now and the route says it changed
      const after = await parity(pid);
      expect(codes(after.changedSinceSignoff.length ? after : { changedSinceSignoff: [] })).toEqual(s.status === 201 ? { pre_start_payment: "deposit_not_paid" } : {});
      expect(notReady(after)).toEqual(["pre_start_payment:deposit_not_paid"]);
    });
  });

  describe("roles, money and the summary", () => {
    it("Crew and an Estimator without the grant get 403; a PM sees readiness with no amounts, never a permit fee, and can sign; the Owner's summary has money with sources", async () => {
      const j = await build();
      const pid = j.e.projectId;
      expect((await permit(pid, { permitRequired: "yes", status: "pulled", fee: "125.00" })).status).toBe(201);
      for (const m of [w.crewA, w.estimatorA]) {
        expect((await readiness(pid, m)).status).toBe(403);
        expect((await w.request(m, "POST", url(pid, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: HEX64 })).status).toBe(403);
      }
      expect((await readiness(pid, null)).status).toBe(401);
      expect((await readiness(pid, w.ownerB)).status).toBe(404);

      const members = await w.request(w.ownerA, "GET", "/api/members");
      const row = members.body.find((x: { user_id: string }) => x.user_id === w.estimatorA.userId);
      const patched = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", readinessGrant: true, revision: row.revision });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      try {
        const pm = await readiness(pid, w.estimatorA);
        expect(pm.status, JSON.stringify(pm.body)).toBe(200);
        const text = JSON.stringify(pm.body);
        expect(text).not.toContain('"detail"');
        expect(text).not.toContain("$");
        expect(text).not.toMatch(/cents/i);
        expect(pm.body.permits[0]).not.toHaveProperty("feeCents");
        expect(pm.body.permits[0]).not.toHaveProperty("fee");
        expect(pm.body.facts).toHaveLength(8);
        const owner = await readiness(pid);
        expect(owner.body.permits[0].feeCents).toBe("12500");
        expect(owner.body.facts.find((f: { line: string }) => f.line === "pre_start_payment").detail).toBeDefined();
        expect(pm.body.factsSha256).toBe(owner.body.factsSha256);
        // a PM's permit post never echoes the fee
        const pp = await permit(pid, { permitRequired: "no" }, w.estimatorA);
        expect(pp.status, JSON.stringify(pp.body)).toBe(201);
        expect(pp.body.permit).not.toHaveProperty("feeCents");
        // summary: readiness only for the PM, money with sources for the Owner
        const ps = await summary(pid, w.estimatorA);
        expect(ps.status, JSON.stringify(ps.body)).toBe(200);
        expect(ps.body.summary).not.toHaveProperty("money");
        expect(ps.body.summary.readiness).toMatchObject({ ready: true, blockers: 0, signedOff: false });
        expect(JSON.stringify(ps.body)).not.toContain("$");
        // the PM signs in a ready world
        const s = await sign(pid, w.estimatorA);
        expect(s.status, JSON.stringify(s.body)).toBe(201);
        expect(s.body.signoff.signedBy).toBe(w.estimatorA.userId);
        const os = await summary(pid);
        expect(os.status, JSON.stringify(os.body)).toBe(200);
        const sum = os.body.summary;
        expect(sum.scope).toMatchObject({ value: { number: 1, changeOrderNumbers: [] }, source: { table: "estimate_version", id: j.e.versionId } });
        expect(sum.scope.value.sections.length).toBeGreaterThan(0);
        expect(sum.money.contract).toEqual({ value: "1000000", source: { table: "agreement", id: j.e.agreementId } });
        expect(sum.money.collected.value).toBe("300000");
        expect(sum.money.collected.source.table).toBe("payment_event");
        expect(sum.money.receivable.source.table).toBe("payment_document");
        expect(sum.readiness).toMatchObject({ ready: true, blockers: 0, signedOff: true, changedSinceSignoff: [] });
        expect(sum.readiness.source).toMatchObject({ table: "readiness_signoff" });
        expect(sum.exceptions).toEqual([]);
      } finally {
        await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", readinessGrant: false, revision: patched.body.revision ?? row.revision + 1 });
      }
    });

    it("the summary names a person and a next action for every exception, and refuses a Project with no accepted version", async () => {
      const j = await build({ schedule: false, permit: "unknown" });
      const s = await summary(j.e.projectId);
      expect(s.status, JSON.stringify(s.body)).toBe(200);
      const ex = s.body.summary.exceptions as { what: string; code: string; owner: string; nextAction: string }[];
      expect(ex.map((x) => x.code).sort()).toEqual(expect.arrayContaining(["payment_unknown", "permit_unknown", "installments_unset"]));
      for (const x of ex) {
        expect(x.owner).toMatch(/^(owner_admin|estimator|crew)$/);
        expect(x.nextAction.length).toBeGreaterThan(0);
      }
      expect(s.body.summary.money.remainingNotInvoiced.value).toMatchObject({ known: false });
      const bare = await newProject(w, w.ownerA, "9 Synthetic No Contract Way");
      const none = await summary(bare.projectId);
      expect(none.status).toBe(409);
      expect(none.body).toMatchObject({ error: "no_contract", message: "This Project has no accepted version yet." });
      expect((await summary(j.e.projectId, w.crewA)).status).toBe(403);
      expect((await summary(j.e.projectId, w.estimatorA)).status).toBe(403);
      expect((await summary(j.e.projectId, w.ownerB)).status).toBe(404);
    });

    it("after a sign-off a change shows in the summary as changed since sign-off, with the owner and the next action", async () => {
      const { j } = await signed();
      const pid = j.e.projectId;
      const rev = await pay(w, j.e.agreementId, { kind: "reversal", amount: "3000.00", relatesTo: j.paymentId, payerType: "homeowner", occurredOn: await today(w) });
      expect(rev.status).toBe(201);
      const s = await summary(pid);
      const sum = s.body.summary;
      expect(sum.readiness).toMatchObject({ ready: false, blockers: 1, signedOff: true, changedSinceSignoff: ["pre_start_payment"] });
      expect(sum.exceptions.map((x: { code: string }) => x.code)).toEqual(expect.arrayContaining(["deposit_not_paid", "changed_since_signoff"]));
    });
  });
});
