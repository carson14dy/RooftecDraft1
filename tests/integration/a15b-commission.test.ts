import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { acceptChangeApi, approvedChange, preparedChange, uploadedChangeReturn } from "./t15-api-helpers";
import { type ExecutedAt, executedAt, invoice, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { closeoutCommissionSafely } from "../../server/commission";
import { key } from "./quote-helpers";

// A15b (plan 1.4h, rows W35 to W54; COM-1 to COM-7): the commission record over HTTP and in the database. Worked figures, all synthetic:
// a $10,000.00 job with $6,000.00 of direct costs has $4,000.00 of profit; a $3,000.00 deposit earns $3,000.00 x 40% x 12% = $144.00
// (company or assigned lead) or x 20% = $240.00 (a lead the rep found). Gabe and Eli are Sales, Allen is the Project manager, Jaran is the
// General contractor and the Crew member is the world's.

const LOSS_TEXT = "unknown: this job's costs are not complete";

describe.skipIf(!hasDatabase)("A15b: the commission record and the rule", () => {
  let w: World;
  let gabe: Member;
  let eli: Member;
  let allen: Member;
  let jaran: Member;
  let day: string;
  const owner = () => w.ownerA;
  const get = (m: Member | null, path: string) => w.request(m, "GET", `/api${path}`);
  const post = (m: Member | null, path: string, body: unknown = {}) => w.request(m, "POST", `/api${path}`, body);

  const noPermit = async (projectId: string) => {
    const r = await post(owner(), `/projects/${projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const cost = async (projectId: string, lineKey: string, state: string, amount: string) => {
    const r = await post(owner(), `/projects/${projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey, state, amount });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r;
  };
  /** A $10,000.00 job sold by `seller`, with the schedule 3,000 / 4,000 / 3,000, no permit, and (unless null) $6,000.00 of estimated labor. */
  async function job(seller: Member | null, labor: string | null = "6000.00", total = "10000.00"): Promise<ExecutedAt> {
    const e = await executedAt(w, total);
    await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, seller ? seller.userId : null]);
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    await noPermit(e.projectId);
    if (labor) await cost(e.projectId, "labor", "estimated", labor);
    return e;
  }
  const settle = async (e: ExecutedAt, installment: "deposit" | "progress" | "final", amount: string) => {
    const r = await pay(w, e.agreementId, settled(amount, installment, day));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r;
  };
  const lines = async (projectId: string, m: Member = owner()) => {
    const r = await get(m, `/projects/${projectId}/commission`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.commission.lines as any[];
  };
  const dbLines = async (projectId: string) =>
    (await w.pool.query<{ id: string; kind: string; amount: string | null; state: string; lead_type: string; rate_pct: string | null; profit_source: string }>(
      "select id, kind, amount_cents::text as amount, state, lead_type, rate_pct::text, profit_source from commission_line where project_id = $1 order by seq", [projectId])).rows;

  // The closed record: its own gates (photos, paperwork, certificate, paid) are t15-closeout-api's; here only the row matters, so the
  // table's guards are switched off for this one insert, as the sweeps do for the permission store.
  const close = async (projectId: string) => {
    await w.pool.query("alter table completion_record disable trigger user");
    try {
      await w.pool.query(
        "insert into completion_record (company_id, project_id, kind, completed_on, idempotency_key, request_sha256, created_by, created_xact) values ($1, $2, 'closed', null, $3, $4, $5, 0)",
        [w.companyA, projectId, key("close"), "0".repeat(64), owner().userId],
      );
    } finally {
      await w.pool.query("alter table completion_record enable trigger user");
    }
  };


  beforeAll(async () => {
    w = await paymentApiWorld("a15b");
    day = await today(w);
    gabe = await w.addMember(w.companyA, "estimator", "gabe-c@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli-c@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen-c@company-a.test");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran-c@company-a.test");
  }, 300_000);
  afterAll(async () => {
    await w?.close();
  });

  describe("the rates", () => {
    it("the constants page's pair (COM-3 12%, COM-4 20%) is in force until a later pair is entered", async () => {
      const e = await job(gabe);
      await settle(e, "deposit", "3000.00");
      const [line] = await lines(e.projectId);
      expect(line.amount).toEqual({ known: true, dollars: "144.00" });
      expect(line.rate).toBe("12");
      expect((await get(owner(), "/commission/rates")).body).toEqual({ base: { companyLead: "12", foundByRep: "20" }, rates: [] });
    });

    it("only the Owner or an Admin sets a pair; it starts after today; each is kept", async () => {
      for (const m of [gabe, allen, jaran, w.crewA]) {
        expect((await post(m, "/commission/rates", { companyLead: "12", foundByRep: "20", startDay: "2099-01-01" })).status, m.email).toBe(403);
        expect((await get(m, "/commission/rates")).status, m.email).toBe(403);
      }
      for (const bad of [{ companyLead: "12", foundByRep: "20" }, { companyLead: "twelve", foundByRep: "20", startDay: "2099-01-01" }, { companyLead: "101", foundByRep: "20", startDay: "2099-01-01" }, { companyLead: "12", foundByRep: "20", startDay: "2099-13-01" }]) {
        expect((await post(owner(), "/commission/rates", bad)).status, JSON.stringify(bad)).toBe(400);
      }
      // not today, not the past: an executed job never meets a new pair
      for (const startDay of [day, "2000-01-01"]) expect((await post(owner(), "/commission/rates", { companyLead: "10", foundByRep: "15", startDay })).status, startDay).toBe(409);
      const db = await asMember(w, owner(), (c) => attemptWithMessage(c, "insert into commission_rate (company_id, company_lead_pct, found_by_pct, start_day, set_by) values (app_company_id(), 1, 1, current_date - 1, app_user_id())"));
      expect(db).toMatch(/^23514.*starts after today/);
    });

    it("a rate change does not touch an executed job", async () => {
      const e = await job(gabe);
      const [tomorrow] = (await w.pool.query<{ d: string }>("select to_char((now() at time zone (select time_zone from company where id = $1))::date + 1, 'YYYY-MM-DD') as d", [w.companyA])).rows;
      const set = await post(owner(), "/commission/rates", { companyLead: "10", foundByRep: "15", startDay: tomorrow!.d });
      expect(set.status, JSON.stringify(set.body)).toBe(201);
      expect((await post(owner(), "/commission/rates", { companyLead: "9", foundByRep: "14", startDay: tomorrow!.d })).status).toBe(409); // not after the pair before it
      await settle(e, "deposit", "3000.00");
      const [line] = await lines(e.projectId);
      // the job was executed today, before the new pair's start day: it keeps 12%
      expect(line.amount).toEqual({ known: true, dollars: "144.00" });
      expect(line.rate).toBe("12");
      expect((await get(owner(), "/commission/rates")).body.rates).toEqual([{ startDay: tomorrow!.d, companyLead: "10", foundByRep: "15" }]);
    });
  });

  describe("the amount of a line", () => {
    it("12% of profit on a company lead: $3,000.00 x ($4,000.00 / $10,000.00) x 12% = $144.00, with its working", async () => {
      const e = await job(gabe);
      await settle(e, "deposit", "3000.00");
      const [line] = await lines(e.projectId);
      expect(line).toMatchObject({
        kind: "payment", installment: "deposit", leadType: "company", rate: "12", state: "earned",
        amount: { known: true, dollars: "144.00" },
        working: { payment: "3000.00", contract: "10000.00", profit: { known: true, dollars: "4000.00" }, profitSource: "estimate", clearedOn: day },
      });
    });

    it("20% on a lead the rep found: $240.00; a lead Sales enter themselves is found by them", async () => {
      const e = await job(gabe);
      expect((await post(owner(), `/projects/${e.projectId}/lead-type`, { leadType: "found", reason: "Gabe knocked the door himself" })).status).toBe(201);
      await settle(e, "deposit", "3000.00");
      expect((await lines(e.projectId))[0]).toMatchObject({ leadType: "found", rate: "20", amount: { known: true, dollars: "240.00" } });
      const made = await post(gabe, "/projects", { idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Call", nextActionDue: "2026-12-20", property: { lat: 43.62, lng: -96.72 } });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const t = await w.pool.query<{ lead_type: string; previous_lead_type: string | null }>("select lead_type, previous_lead_type from project_lead_type where project_id = $1", [made.body.project.id]);
      expect(t.rows).toEqual([{ lead_type: "found", previous_lead_type: null }]);
      const other = await post(owner(), "/projects", { idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Call", nextActionDue: "2026-12-20", property: { lat: 43.63, lng: -96.73 } });
      expect(other.status, JSON.stringify(other.body)).toBe(201);
      expect((await w.pool.query("select 1 from project_lead_type where project_id = $1", [other.body.project.id])).rowCount).toBe(0);
    });

    it("a lead-type change applies only to later lines and is kept in history", async () => {
      const e = await job(gabe);
      await settle(e, "deposit", "3000.00");
      expect((await post(owner(), `/projects/${e.projectId}/lead-type`, { leadType: "found", reason: "Corrected: the rep found it" })).status).toBe(201);
      await settle(e, "progress", "4000.00");
      const ls = await lines(e.projectId);
      expect(ls.map((l) => [l.installment, l.leadType, l.rate, l.amount.dollars])).toEqual([["deposit", "company", "12", "144.00"], ["progress", "found", "20", "320.00"]]);
      const view = (await get(owner(), `/projects/${e.projectId}/commission`)).body.commission;
      expect(view.leadType).toBe("found");
      expect(view.leadTypeHistory).toHaveLength(1);
      expect(view.leadTypeHistory[0]).toMatchObject({ previous: null, leadType: "found", reason: "Corrected: the rep found it", changedBy: { userId: owner().userId } });
      // the same value again changes nothing; a change needs its reason; only the Owner or an Admin changes it
      expect((await post(owner(), `/projects/${e.projectId}/lead-type`, { leadType: "found", reason: "again" })).body).toMatchObject({ changed: false });
      expect((await post(owner(), `/projects/${e.projectId}/lead-type`, { leadType: "company" })).status).toBe(400);
      for (const m of [gabe, allen, jaran, w.crewA]) expect((await post(m, `/projects/${e.projectId}/lead-type`, { leadType: "company", reason: "x" })).status, m.email).toBe(403);
      // a second change keeps the first in history
      expect((await post(owner(), `/projects/${e.projectId}/lead-type`, { leadType: "company", reason: "Reassigned to the company" })).status).toBe(201);
      expect((await get(owner(), `/projects/${e.projectId}/commission`)).body.commission.leadTypeHistory.map((h: any) => [h.previous, h.leadType])).toEqual([["found", "company"], [null, "found"]]);
    });

    it("an unknown profit gives an unknown line (never $0.00) whose approval warns in the route and is refused by the database until acknowledged", async () => {
      const e = await job(gabe, null);
      await settle(e, "deposit", "3000.00");
      const [line] = await lines(e.projectId);
      expect(line.amount).toMatchObject({ known: false, reason: "this job's costs are not complete", text: LOSS_TEXT });
      expect(line.working.profit).toMatchObject({ known: false, text: LOSS_TEXT });
      const refused = await post(owner(), `/commission-lines/${line.id}/approve`);
      // Gates 2 (Carson, 2026-12-16): approving an unknown amount warns (commission.approve_unknown_amount); the database holds the same rule until the press is on record.
      expect([refused.status, refused.body.error, refused.body.warnings[0].key]).toEqual([409, "acknowledge_required", "commission.approve_unknown_amount"]);
      const db = await asMember(w, owner(), (c) => attemptWithMessage(c, "update commission_line set state = 'approved' where id = $1", [line.id]));
      expect(db).toMatch(/^23514.*unknown amount/);
      expect((await dbLines(e.projectId))[0]).toMatchObject({ amount: null, state: "earned" });
    });

    it("a job with no profit or a loss earns $0.00 and the rep is never charged", async () => {
      const loss = await job(gabe, "12000.00");
      await settle(loss, "deposit", "3000.00");
      expect((await lines(loss.projectId))[0]).toMatchObject({ amount: { known: true, dollars: "0.00" }, working: { profit: { known: true, dollars: "-2000.00" } } });
      const even = await job(gabe, "10000.00");
      await settle(even, "deposit", "3000.00");
      expect((await lines(even.projectId))[0].amount).toEqual({ known: true, dollars: "0.00" });
      for (const e of [loss, even]) for (const l of await dbLines(e.projectId)) expect(BigInt(l.amount!)).toBeGreaterThanOrEqual(0n);
      // a $0.00 line is a known amount: it may be approved
      expect((await post(owner(), `/commission-lines/${(await lines(loss.projectId))[0].id}/approve`)).status).toBe(200);
    });

    it("commission is in no cost total and no cost line, and the reported profit is unchanged by it (COM-6, MNY-4)", async () => {
      const e = await job(gabe);
      const before = (await get(owner(), `/projects/${e.projectId}/materials`)).body.jobCosts;
      expect(before.direct).toEqual({ known: true, cents: "600000" });
      expect(before.profit).toEqual({ known: true, cents: "400000" });
      await settle(e, "deposit", "3000.00");
      await settle(e, "progress", "4000.00");
      expect((await lines(e.projectId))).toHaveLength(2);
      const after = (await get(owner(), `/projects/${e.projectId}/materials`)).body;
      expect(after.jobCosts).toEqual(before);
      expect(JSON.stringify(after.costViews)).not.toMatch(/commission/i);
      expect((await post(owner(), `/projects/${e.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "Sales commission", state: "estimated", amount: "144.00" })).status).toBe(400);
      // the excise tax does not come off before profit: the line was worked on $4,000.00, not on the excise-reduced figure
      expect((await lines(e.projectId))[0].working.profit).toEqual({ known: true, dollars: "4000.00" });
    });
  });

  describe("what makes a line", () => {
    it("a pending, held or failed payment makes none; a settled one makes one", async () => {
      const e = await job(gabe);
      const p = await pay(w, e.agreementId, { kind: "pending", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: day });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      const held = await pay(w, e.agreementId, { kind: "held_by_mortgagee", amount: "4000.00", installment: "final", payerType: "mortgagee", occurredOn: day });
      expect(held.status, JSON.stringify(held.body)).toBe(201);
      expect(await dbLines(e.projectId)).toEqual([]);
      const failed = await pay(w, e.agreementId, { kind: "failed", amount: "3000.00", relatesTo: p.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(failed.status, JSON.stringify(failed.body)).toBe(201);
      expect(await dbLines(e.projectId)).toEqual([]);
      const released = await pay(w, e.agreementId, { kind: "released_by_mortgagee", amount: "4000.00", relatesTo: held.body.payment.id, payerType: "mortgagee", occurredOn: day });
      expect(released.status).toBe(201);
      expect(await dbLines(e.projectId)).toEqual([]);
      const done = await pay(w, e.agreementId, { kind: "settled", amount: "4000.00", relatesTo: released.body.payment.id, payerType: "mortgagee", occurredOn: day, tender: "Lender check" });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect((await lines(e.projectId)).map((l) => [l.installment, l.amount.dollars])).toEqual([["final", "192.00"]]);
    });

    it("a refund makes a reversing line tied to the line it reverses and edits none; the same payment makes one line once", async () => {
      const e = await job(gabe);
      const first = await settle(e, "deposit", "3000.00");
      const before = (await dbLines(e.projectId))[0]!;
      const refund = await pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(refund.status, JSON.stringify(refund.body)).toBe(201);
      const ls = await lines(e.projectId);
      expect(ls.map((l) => [l.kind, l.amount.dollars])).toEqual([["payment", "144.00"], ["reversal", "-24.00"]]);
      expect(ls[1]).toMatchObject({ reversesLineId: before.id, leadType: "company", rate: "12", installment: "deposit" });
      expect((await dbLines(e.projectId))[0]).toEqual(before);
      // a refund of the rest reverses the rest, to the cent
      const rest = await pay(w, e.agreementId, { kind: "refund", amount: "2500.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(rest.status, JSON.stringify(rest.body)).toBe(201);
      expect((await lines(e.projectId)).map((l) => l.amount.dollars)).toEqual(["144.00", "-24.00", "-120.00"]);
    });

    it("a refresh makes the lines of payments cleared before a seller was named, from the figures of that day; later costs change later lines only", async () => {
      const e = await job(null);
      await settle(e, "deposit", "3000.00");
      expect(await dbLines(e.projectId)).toEqual([]); // nobody sold the job: no line
      await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, gabe.userId]);
      for (const m of [gabe, allen, jaran, w.crewA]) expect((await post(m, `/projects/${e.projectId}/commission/refresh`)).status, m.email).toBe(403);
      const r = await post(owner(), `/projects/${e.projectId}/commission/refresh`);
      expect([r.status, r.body.made]).toEqual([201, 1]);
      expect((await lines(e.projectId))[0].amount.dollars).toBe("144.00");
      // later costs change later lines only: the first line keeps the profit it was made on
      await cost(e.projectId, "dump", "estimated", "1000.00");
      await settle(e, "progress", "4000.00");
      const ls = await lines(e.projectId);
      expect(ls.map((l) => [l.working.profit.dollars, l.amount.dollars])).toEqual([["4000.00", "144.00"], ["3000.00", "144.00"]]);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).status).toBe(200); // nothing more to make
    });
  });

  describe("review round 1", () => {
    it("item 1: a seller whose role changes, or whose access ends, still earns: the payment is recorded and the line is made", async () => {
      const sam = await w.addMember(w.companyA, "estimator", "sam-c@company-a.test");
      const e = await job(sam);
      await settle(e, "deposit", "3000.00");
      await w.pool.query("update membership set role = 'project_manager' where id = $1", [sam.membershipId]);
      const r = await settle(e, "progress", "4000.00");
      expect(r.body.status).toBe("applied");
      await w.pool.query("update membership set revoked_at = now() where id = $1", [sam.membershipId]);
      await settle(e, "final", "3000.00");
      expect((await lines(e.projectId)).map((l) => [l.installment, l.person.userId === sam.userId, l.amount.dollars])).toEqual([["deposit", true, "144.00"], ["progress", true, "192.00"], ["final", true, "144.00"]]);
      // he is a Project manager now: he reads none, whatever his old lines say
      expect((await get(sam, "/commission")).status).toBeGreaterThanOrEqual(401);
    });

    it("item 1: a commission failure never blocks a payment or a close; refresh makes the line once the cause is gone", async () => {
      const e = await job(gabe);
      // a seller who is no member of this company: the line is refused by the database, the payment is not
      await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, w.ownerB.userId]);
      const r = await settle(e, "deposit", "3000.00");
      expect(r.body.status).toBe("applied");
      expect(await dbLines(e.projectId)).toEqual([]);
      expect((await get(owner(), `/projects/${e.projectId}/payments`)).status).toBe(200);
      await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, gabe.userId]);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body.made).toBe(1);
      expect((await lines(e.projectId))[0].amount.dollars).toBe("144.00");
    });

    it("item 2: the adjustment is held, never made unknown, while its amount is unknown; it is made once it is known", async () => {
      const e = await job(gabe, null);
      await settle(e, "deposit", "3000.00");
      await close(e.projectId);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body).toMatchObject({ made: 0, adjustment: null, held: LOSS_TEXT });
      expect((await dbLines(e.projectId)).map((l) => l.kind)).toEqual(["payment"]); // no unknown adjustment to block the real one
      await cost(e.projectId, "labor", "paid", "5000.00");
      const r = await post(owner(), `/projects/${e.projectId}/commission/refresh`);
      expect([r.status, r.body.made]).toEqual([201, 1]);
      expect((await lines(e.projectId)).at(-1)).toMatchObject({ kind: "closeout_adjustment", amount: { known: true, dollars: "180.00" } });
    });

    it("item 3: a refund after closeout reverses on the actual-cost basis and nets the job to $0.00 (no estimate; $3,000.00 cleared; paid labor $5,000.00; adjustment $180.00)", async () => {
      const e = await job(gabe, null);
      const first = await settle(e, "deposit", "3000.00");
      expect((await lines(e.projectId))[0].amount.known).toBe(false);
      await cost(e.projectId, "labor", "paid", "5000.00");
      await close(e.projectId);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body.made).toBe(1);
      const refund = await pay(w, e.agreementId, { kind: "refund", amount: "3000.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(refund.status, JSON.stringify(refund.body)).toBe(201);
      const ls = await lines(e.projectId);
      expect(ls.map((l) => [l.kind, l.amount.known ? l.amount.dollars : "unknown"])).toEqual([["payment", "unknown"], ["closeout_adjustment", "180.00"], ["reversal", "-180.00"]]);
      expect(ls[2].working.profitSource).toBe("actual_costs");
      expect((await dbLines(e.projectId)).reduce((sum, l) => sum + BigInt(l.amount ?? "0"), 0n)).toBe(0n);
    });

    it("round 2, item 1: a refund made before the adjustment is not counted again after it (no seller, no costs; $3,000.00; refund $1,000.00; close; seller named; refresh; paid labor $5,000.00; refresh; refund $1,000.00)", async () => {
      const e = await job(null, null);
      const first = await settle(e, "deposit", "3000.00");
      const r1 = await pay(w, e.agreementId, { kind: "refund", amount: "1000.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(r1.status, JSON.stringify(r1.body)).toBe(201);
      await close(e.projectId);
      await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, gabe.userId]);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body.held).toBe(LOSS_TEXT);
      await cost(e.projectId, "labor", "paid", "5000.00");
      const adj = await post(owner(), `/projects/${e.projectId}/commission/refresh`);
      expect(adj.body.made).toBe(1);
      expect((await lines(e.projectId)).at(-1)).toMatchObject({ kind: "closeout_adjustment", amount: { dollars: "120.00" } }); // $2,000.00 net x 50% x 12%
      const r2 = await pay(w, e.agreementId, { kind: "refund", amount: "1000.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(r2.status, JSON.stringify(r2.body)).toBe(201);
      const ls = await lines(e.projectId);
      expect(ls.at(-1)).toMatchObject({ kind: "reversal", amount: { dollars: "-60.00" } });
      expect((await dbLines(e.projectId)).reduce((sum, l) => sum + BigInt(l.amount ?? "0"), 0n)).toBe(6000n); // $60.00: $1,000.00 net x 50% x 12%
    });

    it("round 2, item 2 (deterministic): a refund that arrives while a close is open waits for it, and the job ends at the commission on the actual costs of the net cleared money", async () => {
      const e = await job(gabe, "6000.00");
      const first = await settle(e, "deposit", "3000.00");
      await settle(e, "progress", "4000.00");
      await cost(e.projectId, "labor", "paid", "5000.00"); // actual profit $5,000.00
      await w.pool.query("alter table completion_record disable trigger user");
      let refund!: Promise<{ status: number; body: any }>;
      try {
        // The close transaction inserts the closed record and makes its adjustment, and stays open. The refund starts on a second connection,
        // has 300 ms to get ahead of it, and only then does the close commit. Without the per-job lock the refund commits first and the close
        // never sees it ($372.00); with it the refund waits and is reversed on the actual-cost basis.
        const closed = await asMember(w, owner(), async (c) => {
          await c.query(
            "insert into completion_record (company_id, project_id, kind, completed_on, idempotency_key, request_sha256, created_by, created_xact) values (app_company_id(), $1, 'closed', null, $2, $3, app_user_id(), 0)",
            [e.projectId, key("race"), "0".repeat(64)],
          );
          const out = await closeoutCommissionSafely(c, e.projectId);
          refund = pay(w, e.agreementId, { kind: "refund", amount: "1000.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
          await new Promise((r) => setTimeout(r, 300));
          return out;
        });
        expect(closed.held).toBeNull();
        const r = await refund;
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      } finally {
        await w.pool.query("alter table completion_record enable trigger user");
      }
      await post(owner(), `/projects/${e.projectId}/commission/refresh`); // nothing left to make
      // net cleared $6,000.00 x ($5,000.00 / $10,000.00) x 12% = $360.00
      expect((await dbLines(e.projectId)).reduce((sum, l) => sum + BigInt(l.amount ?? "0"), 0n)).toBe(36000n);
    });

    it("round 3, item 1(a): a lead-type change after closeout does not change a reversal: a full refund nets the job to $0.00", async () => {
      const e = await job(gabe, "6000.00");
      const first = await settle(e, "deposit", "3000.00");
      await cost(e.projectId, "labor", "paid", "5000.00");
      await close(e.projectId);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body.made).toBe(1);
      expect((await lines(e.projectId)).map((l) => l.amount.dollars)).toEqual(["144.00", "36.00"]);
      expect((await post(owner(), `/projects/${e.projectId}/lead-type`, { leadType: "found", reason: "Corrected after closing" })).status).toBe(201);
      const r = await pay(w, e.agreementId, { kind: "refund", amount: "3000.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const ls = await lines(e.projectId);
      expect(ls.at(-1)).toMatchObject({ kind: "reversal", leadType: "company", rate: "12", amount: { dollars: "-180.00" } });
      expect((await dbLines(e.projectId)).reduce((sum, l) => sum + BigInt(l.amount!), 0n)).toBe(0n);
    });

    it("round 3, item 1(b): a cost added after the adjustment does not change a reversal either", async () => {
      const e = await job(gabe, "6000.00");
      const first = await settle(e, "deposit", "3000.00");
      await cost(e.projectId, "labor", "paid", "5000.00");
      await close(e.projectId);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body.made).toBe(1);
      await cost(e.projectId, "shingles", "paid", "3000.00"); // profit is $2,000.00 now
      const r = await pay(w, e.agreementId, { kind: "refund", amount: "3000.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect((await lines(e.projectId)).at(-1).amount.dollars).toBe("-180.00");
      expect((await dbLines(e.projectId)).reduce((sum, l) => sum + BigInt(l.amount!), 0n)).toBe(0n);
    });

    it("round 3, item 1: a payment cleared after the adjustment is reversed on its own line, never more than it credited", async () => {
      const e = await job(gabe, "6000.00");
      await settle(e, "deposit", "3000.00");
      await cost(e.projectId, "labor", "paid", "5000.00");
      await close(e.projectId);
      await post(owner(), `/projects/${e.projectId}/commission/refresh`);
      const late = await settle(e, "progress", "4000.00"); // after the adjustment: $4,000.00 x 50% x 12% = $240.00
      expect((await lines(e.projectId)).at(-1).amount.dollars).toBe("240.00");
      await pay(w, e.agreementId, { kind: "refund", amount: "4000.00", relatesTo: late.body.payment.id, payerType: "homeowner", occurredOn: day });
      expect((await lines(e.projectId)).at(-1).amount.dollars).toBe("-240.00");
      let credited = 0n;
      for (const l of await dbLines(e.projectId)) {
        credited += BigInt(l.amount!);
        expect(credited, "the rep is never charged beyond what was credited").toBeGreaterThanOrEqual(0n);
      }
    });

    it("item 4: two half refunds reverse the whole line and not a cent more ($143.99 on $3,000.00)", async () => {
      const e = await job(gabe, "6000.28"); // profit $3,999.72: $3,000.00 x 39.9972% x 12% = $143.99
      const first = await settle(e, "deposit", "3000.00");
      expect((await lines(e.projectId))[0].amount.dollars).toBe("143.99");
      for (const n of [1, 2]) {
        const r = await pay(w, e.agreementId, { kind: "refund", amount: "1500.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
        expect(r.status, `${n} ${JSON.stringify(r.body)}`).toBe(201);
      }
      expect((await lines(e.projectId)).map((l) => l.amount.dollars)).toEqual(["143.99", "-72.00", "-71.99"]);
      expect((await dbLines(e.projectId)).reduce((sum, l) => sum + BigInt(l.amount!), 0n)).toBe(0n);
    });

    it("item 6: a change order applied between two payments: the first line keeps the old contract, the second uses the new one", async () => {
      const e = await job(gabe);
      await settle(e, "deposit", "3000.00");
      const change = await preparedChange(w, owner(), e.projectId, { total: "13300.00" });
      await approvedChange(w, change.version.id);
      const file = await uploadedChangeReturn(w, change.version.id);
      const accepted = await acceptChangeApi(w, change.version.id, file);
      expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
      await settle(e, "progress", "4000.00");
      const ls = await lines(e.projectId);
      expect(ls.map((l) => [l.working.contract, l.working.profit.dollars, l.amount.dollars])).toEqual([
        ["10000.00", "4000.00", "144.00"],
        ["13300.00", "7300.00", "263.46"], // $4,000.00 x ($7,300.00 / $13,300.00) x 12%
      ]);
    });
  });

  describe("the closeout adjustment and the netting", () => {
    it("makes the job's total equal the commission from actual costs (profit $4,500.00: $540.00 in all)", async () => {
      const e = await job(gabe);
      await settle(e, "deposit", "3000.00");
      await settle(e, "progress", "4000.00");
      await settle(e, "final", "3000.00");
      expect((await lines(e.projectId)).map((l) => l.amount.dollars)).toEqual(["144.00", "192.00", "144.00"]);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body).toMatchObject({ made: 0, held: "The job is not closed." });
      await cost(e.projectId, "labor", "paid", "5500.00"); // the actual: furthest state counts
      await close(e.projectId);
      const r = await post(owner(), `/projects/${e.projectId}/commission/refresh`);
      expect([r.status, r.body.made]).toEqual([201, 1]);
      const ls = await lines(e.projectId);
      expect(ls.at(-1)).toMatchObject({ kind: "closeout_adjustment", installment: null, amount: { known: true, dollars: "60.00" }, working: { profitSource: "actual_costs", profit: { dollars: "4500.00" } } });
      const total = (await dbLines(e.projectId)).reduce((s, l) => s + BigInt(l.amount!), 0n);
      expect(total).toBe(54000n);
      // the first three lines are as they were made
      expect((await dbLines(e.projectId)).slice(0, 3).map((l) => [l.amount, l.profit_source])).toEqual([["14400", "estimate"], ["19200", "estimate"], ["14400", "estimate"]]);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body.made).toBe(0); // once
    });

    it("waits, with its reason, while the actual costs are not complete", async () => {
      const e = await job(gabe, null);
      await settle(e, "deposit", "3000.00");
      await close(e.projectId);
      const r = await post(owner(), `/projects/${e.projectId}/commission/refresh`);
      expect(r.body).toMatchObject({ made: 0, held: LOSS_TEXT });
      await cost(e.projectId, "labor", "paid", "5000.00");
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).body.made).toBe(1);
      // the first line stayed unknown; the adjustment brings the job to the commission on its actual costs: $3,000.00 x 50% x 12% ... = $600.00 x 0.12 on all cleared
      expect((await lines(e.projectId)).map((l) => [l.kind, l.amount.known ? l.amount.dollars : "unknown"])).toEqual([["payment", "unknown"], ["closeout_adjustment", "180.00"]]);
    });

    it("a negative adjustment is netted against the rep's next commission and no past line changes", async () => {
      const e = await job(eli);
      await settle(e, "deposit", "3000.00");
      await settle(e, "progress", "4000.00");
      await settle(e, "final", "3000.00");
      await cost(e.projectId, "labor", "paid", "7000.00"); // profit $3,000.00: 10,000 x 30% x 12% = $360.00, against $480.00 made
      await close(e.projectId);
      const past = await dbLines(e.projectId);
      expect((await post(owner(), `/projects/${e.projectId}/commission/refresh`)).status).toBe(201);
      const ls = await lines(e.projectId);
      expect(ls.at(-1)).toMatchObject({ kind: "closeout_adjustment", amount: { dollars: "-120.00" }, payable: { known: true, dollars: "0.00" } });
      expect((await dbLines(e.projectId)).slice(0, 3)).toEqual(past);
      // Eli's next job: its first line is netted against the $120.00 owed back; the rep is never charged
      const next = await job(eli);
      await settle(next, "deposit", "3000.00");
      const [line] = await lines(next.projectId);
      expect(line).toMatchObject({ amount: { dollars: "144.00" }, nettedAgainst: "120.00", payable: { known: true, dollars: "24.00" } });
      const mine = (await get(eli, "/commission")).body.commission;
      expect(mine.carry).toBe("0.00");
      expect((await dbLines(e.projectId)).slice(0, 3)).toEqual(past);
    });
  });

  describe("approve and pay out", () => {
    it("the Owner or an Admin approves, then marks paid out; each once, in order; the line's figures never change", async () => {
      const e = await job(gabe);
      await settle(e, "deposit", "3000.00");
      const [line] = await lines(e.projectId);
      // Gates 2 (Carson, 2026-12-16): paying out before approval warns (commission.pay_out_unapproved).
      expect((await post(owner(), `/commission-lines/${line.id}/pay-out`)).body.warnings[0].key).toBe("commission.pay_out_unapproved");
      for (const m of [gabe, allen, jaran, w.crewA]) {
        expect((await post(m, `/commission-lines/${line.id}/approve`)).status, m.email).toBe(403);
        expect((await post(m, `/commission-lines/${line.id}/pay-out`)).status, m.email).toBe(403);
      }
      const ok = await post(owner(), `/commission-lines/${line.id}/approve`);
      expect([ok.status, ok.body.line.state, ok.body.line.approvedBy.userId]).toEqual([200, "approved", owner().userId]);
      expect((await post(owner(), `/commission-lines/${line.id}/approve`)).status).toBe(409);
      const paid = await post(owner(), `/commission-lines/${line.id}/pay-out`);
      expect([paid.status, paid.body.line.state, paid.body.line.paidOutBy.userId]).toEqual([200, "paid_out", owner().userId]);
      expect((await post(owner(), `/commission-lines/${line.id}/pay-out`)).status).toBe(409);
      expect((await dbLines(e.projectId))[0]).toMatchObject({ amount: "14400", state: "paid_out", lead_type: "company", rate_pct: "120000" });
    });

    it("lines are append-only in the database: only the state moves; nothing is deleted; the rates and lead types are kept", async () => {
      const e = await job(gabe);
      await settle(e, "deposit", "3000.00");
      const line = (await dbLines(e.projectId))[0]!;
      const attempt = (sql: string, params: unknown[] = []) => asMember(w, owner(), (c) => attemptWithMessage(c, sql, params));
      expect(await attempt("update commission_line set amount_cents = 1 where id = $1", [line.id])).toMatch(/^42501.*only its state moves/);
      expect(await attempt("update commission_line set person_id = $2 where id = $1", [line.id, eli.userId])).toMatch(/^42501.*only its state moves/);
      expect(await attempt("update commission_line set state = 'paid_out' where id = $1", [line.id])).toMatch(/^23514/);
      expect(await attempt("delete from commission_line where id = $1", [line.id])).toMatch(/permission denied|append-only/);
      expect(await attempt("update commission_rate set start_day = start_day + 1")).toMatch(/permission denied|append-only/);
      expect(await attempt("delete from commission_rate")).toMatch(/permission denied|append-only/);
      expect(await attempt("update project_lead_type set reason = 'x'")).toMatch(/permission denied|append-only/);
      expect(await attempt("delete from project_lead_type")).toMatch(/permission denied|append-only/);
      // only the Owner or an Admin writes any of it
      for (const m of [gabe, allen, jaran, w.crewA]) {
        // an update by anyone else meets no row (row-level security) or the guard; either way the line does not move
        await asMember(w, m, (c) => attemptWithMessage(c, "update commission_line set state = 'approved' where id = $1", [line.id]));
        expect((await dbLines(e.projectId))[0]!.state, m.email).toBe("earned");
        expect(await asMember(w, m, (c) => attemptWithMessage(c, "insert into commission_rate (company_id, company_lead_pct, found_by_pct, start_day, set_by) values (app_company_id(), 1, 1, '2100-01-01', app_user_id())")), m.email).not.toBe("no error");
      }
    });
  });

  describe("who reads what (all five roles)", () => {
    let mine: ExecutedAt;
    let theirs: ExecutedAt;
    beforeAll(async () => {
      mine = await job(gabe);
      theirs = await job(eli);
      await settle(mine, "deposit", "3000.00");
      await settle(theirs, "deposit", "3000.00");
    });

    it("the Owner reads every line with its working; Sales read only their own lines on jobs they sold, with no profit, cost, received amount or clearing day", async () => {
      expect(await lines(theirs.projectId)).toHaveLength(1);
      const all = (await get(owner(), "/commission")).body.commission.people as Array<{ personId: string }>;
      expect(all.map((p) => p.personId)).toEqual(expect.arrayContaining([gabe.userId, eli.userId]));
      const own = await get(gabe, `/projects/${mine.projectId}/commission`);
      expect(own.status, JSON.stringify(own.body)).toBe(200);
      const l = own.body.commission.lines[0];
      expect(Object.keys(l).sort()).toEqual(["amount", "id", "installment", "kind", "leadType", "nettedAgainst", "payable", "projectId", "rate", "state"]);
      expect(l).toMatchObject({ installment: "deposit", leadType: "company", rate: "12", amount: { known: true, dollars: "144.00" }, state: "earned" });
      expect(JSON.stringify(own.body)).not.toMatch(/profit|working|contract|cost|received|clear|margin|4000/i);
      const notMine = await get(gabe, `/projects/${theirs.projectId}/commission`);
      expect([notMine.status, notMine.body.error]).toEqual([403, "not_your_job"]);
      const page = (await get(gabe, "/commission")).body.commission;
      expect(page.lines.every((x: any) => x.projectId !== theirs.projectId)).toBe(true);
      expect(page.lines.length).toBeGreaterThan(0);
      // The same exact key list on the page route as on the per-job route: nothing of profit, cost, working or clearing day leaves the server for Sales.
      const mineOnPage = page.lines.find((x: any) => x.projectId === mine.projectId);
      expect(Object.keys(mineOnPage).sort()).toEqual(["amount", "id", "installment", "kind", "leadType", "nettedAgainst", "payable", "projectId", "rate", "state"]);
    });

    it("the Project manager, the General contractor and Crew get no commission line, amount or rate, with or without added permissions", async () => {
      const probes = [`/projects/${mine.projectId}/commission`, "/commission", "/commission/rates"];
      for (const grant of [false, true]) {
        if (grant) {
          for (const [m, area] of [[jaran, "amounts"], [jaran, "margin"], [allen, "margin"], [allen, "amounts"]] as Array<[Member, string]>) {
            expect((await post(owner(), "/permissions/members", { membershipId: m.membershipId, area, level: "read" })).status).toBe(201);
          }
          // a stored change naming the commission area is refused: the area keeps its cells
          for (const role of ["general_contractor", "project_manager"]) expect((await post(owner(), "/permissions/roles", { role, area: "commission", level: "read" })).status).toBeGreaterThanOrEqual(400);
          expect((await post(owner(), "/permissions/members", { membershipId: jaran.membershipId, area: "commission", level: "full" })).status).toBeGreaterThanOrEqual(400);
        }
        for (const m of [allen, jaran, w.crewA]) {
          for (const p of probes) {
            const r = await get(m, p);
            expect(r.status, `${m.email} ${p}`).toBe(403);
            expect(JSON.stringify(r.body)).not.toMatch(/dollars|ratePct|payableCents/);
          }
        }
      }
      // their other answers on the job hold no commission key either
      for (const m of [allen, jaran]) {
        for (const p of [`/projects/${mine.projectId}`, `/projects/${mine.projectId}/materials`, `/projects/${mine.projectId}/balance`, `/projects/${mine.projectId}/closeout`]) {
          expect(JSON.stringify((await get(m, p)).body).replace('"commission":null', ''), `${m.email} ${p}`).not.toMatch(/commission|leadType/i);
        }
      }
    });

    it("no answer carries a company total of commission: a sum over several people obeys Show revenue totals (A16a), which is not built yet", async () => {
      for (const [m, p] of [[owner(), "/commission"], [owner(), `/projects/${mine.projectId}/commission`], [gabe, "/commission"]] as Array<[Member, string]>) {
        const r = await get(m, p);
        expect(Object.keys(JSON.parse(JSON.stringify(r.body, (_k, v) => v))).join(), p).not.toMatch(/total/i);
        expect(JSON.stringify(r.body), `${m.email} ${p}`).not.toMatch(/"(company|grand|revenue)\w*total/i);
      }
    });
  });

  describe("no customer document holds a commission", () => {
    it("none of the stored papers of any kind (estimate, agreement, change order, payment, invoice, receipt, closeout) does", async () => {
      const e = await job(gabe);
      await settle(e, "deposit", "3000.00");
      expect((await invoice(w, e.agreementId, "progress")).status).toBe(201);
      const checks: Array<[string, string]> = [
        ["estimate_document", "document_json"],
        ["agreement_document", "document_json"],
        ["payment_document", "document_json"],
        ["closeout_document", "canonical_json"],
        ["estimate_version", "customer_json"],
      ];
      for (const [table, col] of checks) {
        const { rows } = await w.pool.query<{ t: string }>(`select ${col} as t from ${table} where ${col} is not null`);
        if (table !== "closeout_document") expect(rows.length, table).toBeGreaterThan(0);
        for (const r of rows) expect(r.t, table).not.toMatch(/commission/i);
      }
      const kinds = await w.pool.query<{ kind: string }>("select distinct kind::text as kind from payment_document union select distinct kind::text from estimate_document union select distinct kind::text from agreement_document");
      expect(kinds.rows.map((k) => k.kind)).toEqual(expect.arrayContaining(["invoice", "receipt"]));
      // the stored PDFs too: the bytes are searched as text for the word
      for (const table of ["estimate_document", "agreement_document", "payment_document"]) {
        const { rows } = await w.pool.query<{ n: string }>(`select count(*)::text as n from ${table} where position('ommission'::bytea in pdf) > 0`);
        expect(rows[0]!.n, table).toBe("0");
      }
    });
  });

  describe("a member whose access ended", () => {
    it("keeps their lines; a later payment on their job still makes a line for them; they read nothing", async () => {
      const e = await job(eli);
      await settle(e, "deposit", "3000.00");
      const before = (await dbLines(e.projectId)).length;
      await w.pool.query("update membership set revoked_at = now() where id = $1", [eli.membershipId]);
      expect((await get(eli, "/commission")).status).toBeGreaterThanOrEqual(401);
      expect((await lines(e.projectId))).toHaveLength(before);
      expect(await asMember(w, owner(), async (c) => (await c.query("select 1 from commission_line where person_id = $1", [eli.userId])).rowCount)).toBeGreaterThan(0);
      await settle(e, "progress", "4000.00");
      expect((await lines(e.projectId))).toHaveLength(before + 1);
      expect((await get(owner(), "/commission")).body.commission.people.map((p: any) => p.personId)).toContain(eli.userId);
      await w.pool.query("update membership set revoked_at = null where id = $1", [eli.membershipId]);
    });
  });
});
