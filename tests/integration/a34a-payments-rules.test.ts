import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, ledger, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// A34a (docs/changes/2026-12-10-A34a.md): the payments rules in the engine. Synthetic figures: a $10,000.00 job, a $3,000.00 deposit.

const keysOf = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keysOf) : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]) : []);
const MONEY_KEY = /amount|cents|dollar|price|total|paid|balance|cost|profit|rate|\$/i;

describe.skipIf(!hasDatabase)("A34a: payments rules", () => {
  let w: World;
  let admin: Member;
  let sales: Member;
  let pm: Member;
  let gc: Member;
  let day: string;
  let e: Awaited<ReturnType<typeof executedAt>>;

  const bell = async (m: Member) => {
    const r = await w.request(m, "GET", "/api/notifications");
    expect(r.status).toBe(200);
    return r.body.items as Array<{ id: string | null; kind: string; text: string; href: string | null }>;
  };
  const PAY_KINDS = ["payment_recorded", "invoice_issued"];

  beforeAll(async () => {
    w = await paymentApiWorld("a34a");
    day = await today(w);
    admin = await w.addMember(w.companyA, "owner_admin", "admin-a34a@company-a.test");
    sales = await w.addMember(w.companyA, "estimator", "sales-a34a@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a34a@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a34a@company-a.test");
    e = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, sales.userId]);
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
  }, 300_000);
  afterAll(async () => w?.close());

  describe("notices", () => {
    it("a recorded payment and an issued invoice notify the other Owner/Admin, never the actor or another role, and hold no amount", async () => {
      await w.pool.query("delete from notification");
      expect((await pay(w, e.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
      expect((await invoice(w, e.agreementId, "progress")).status).toBe(201);
      const { rows } = await w.pool.query<{ user_id: string; kind: string; payload: Record<string, unknown> }>(
        "select m.user_id, n.kind, n.payload from notification n join membership m on m.id = n.membership_id where n.kind = any($1)", [PAY_KINDS]);
      expect(rows.map((r) => [r.kind, r.user_id]).sort()).toEqual([["invoice_issued", admin.userId], ["payment_recorded", admin.userId]]);
      for (const r of rows) {
        expect(r.payload).toMatchObject({ projectId: e.projectId });
        expect(Object.keys(r.payload).sort()).toEqual(["installment", "jobNumber", "projectId"]);
        expect(keysOf(r.payload).filter((k) => MONEY_KEY.test(k))).toEqual([]);
        // projectId is a random UUID (checked above) and can hold "000" by chance; look for amounts in the other keys only.
        const { projectId: _id, ...rest } = r.payload;
        expect(JSON.stringify(rest)).not.toMatch(/\$|\d{4}\.\d{2}|000/);
      }
    });

    it("no role's bell holds an amount or a dollar figure, and only Owner/Admin hold the payment kinds", async () => {
      for (const m of [w.ownerA, admin, sales, pm, gc, w.crewA]) {
        const items = await bell(m);
        for (const i of items) {
          expect(i.text, `${m.email} ${i.kind}`).not.toMatch(/\$|\d[\d,]*\.\d{2}|3,?000|4,?000/);
        }
        const mine = items.filter((i) => PAY_KINDS.includes(i.kind));
        if (m === admin) {
          expect(mine.map((i) => i.kind).sort()).toEqual([...PAY_KINDS].sort());
          expect(mine.find((i) => i.kind === "payment_recorded")!.text).toMatch(/^A payment was recorded on job P-\d+ \(deposit\)\.$/);
          expect(mine.find((i) => i.kind === "invoice_issued")!.text).toMatch(/^An invoice was issued on job P-\d+ \(progress payment\)\.$/);
        } else expect(mine, m.email).toEqual([]);
      }
      const choices = async (m: Member) => ((await w.request(m, "GET", "/api/notifications/choices")).body.choices as Array<{ kind: string }>).map((c) => c.kind);
      for (const m of [w.ownerA, admin]) for (const k of PAY_KINDS) expect(await choices(m), m.email).toContain(k);
      for (const m of [sales, pm, gc, w.crewA]) for (const k of PAY_KINDS) expect(await choices(m), m.email).not.toContain(k);
    });

    it("a replayed invoice raises no second notice", async () => {
      const k = key("inv");
      expect((await invoice(w, e.agreementId, "final", w.ownerA, k)).status).toBe(201);
      const before = (await w.pool.query("select 1 from notification where kind = 'invoice_issued'")).rowCount;
      expect((await invoice(w, e.agreementId, "final", w.ownerA, k)).status).toBe(200);
      expect((await w.pool.query("select 1 from notification where kind = 'invoice_issued'")).rowCount).toBe(before);
    });
  });

  describe("the payments read", () => {
    it("reports the next reminder day as not set, offers no draft and no send control, and is Owner/Admin only", async () => {
      const r = await ledger(w, e.projectId);
      expect(r.status).toBe(200);
      expect(r.body.reminder.nextDay).toMatchObject({ known: false });
      expect(r.body.reminder.nextDay.reason).toMatch(/not set/);
      expect(Object.keys(r.body.reminder)).toEqual(["nextDay"]);
      expect(keysOf(r.body).filter((k) => /^(send|mailto|sms|reminderDraft)|byEmail|byText/i.test(k))).toEqual([]);
      for (const m of [sales, pm, gc, w.crewA]) {
        const x = await ledger(w, e.projectId, m);
        expect(x.status, m.email).toBe(403);
        expect(JSON.stringify(x.body)).not.toMatch(/reminder/);
      }
    });
  });

  describe("role lines on the payments read (plan A34, sixth round; also covered in a15-job-scope and t14-permissions)", () => {
    const hasMoneyKey = (b: unknown) => keysOf(b).filter((k) => /paid|received|collected|receipt|invoice|outstanding|receivable|ledger|summary|documents/i.test(k));
    let r: Awaited<ReturnType<typeof executedAt>>;
    let sales2: Member;
    let admin2: Member;

    beforeAll(async () => {
      sales2 = await w.addMember(w.companyA, "estimator", "sales2-a34a@company-a.test");
      admin2 = await w.addMember(w.companyA, "owner_admin", "admin2-a34a@company-a.test");
      r = await executedAt(w, "10000.00");
      await w.pool.query("update project set sold_by = $2 where id = $1", [r.projectId, sales.userId]);
      expect((await postSchedule(w, r.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    }, 120_000);

    const balance = (m: Member, projectId = r.projectId) => w.request(m, "GET", `/api/projects/${projectId}/balance`);

    it("a non-owner gets the balance word and no ledger, receipt, invoice or outstanding amount; the ledger read is refused", async () => {
      for (const m of [sales, sales2, pm, gc]) {
        const b = await balance(m);
        expect(b.status, m.email).toBe(200);
        expect(typeof b.body.balance.word, m.email).toBe("string");
        expect(hasMoneyKey(b.body), m.email).toEqual([]);
        expect((await ledger(w, r.projectId, m)).status, m.email).toBe(403);
      }
      // Crew cannot read the balance at all.
      expect((await balance(w.crewA)).status).toBe(403);
      expect((await ledger(w, r.projectId, w.crewA)).status).toBe(403);
    });

    it("Sales get the schedule's amounts and the contract amount on a job they sold, and neither on another's job", async () => {
      const own = await balance(sales);
      expect(own.body.schedule.installments.map((i: { kind: string; amount: string }) => [i.kind, i.amount])).toEqual([["deposit", "3000.00"], ["progress", "4000.00"], ["final", "3000.00"]]);
      expect((await balance(sales2)).body).toEqual({ balance: { word: own.body.balance.word } });
      const mine = JSON.stringify((await w.request(sales, "GET", `/api/projects/${r.projectId}/quote`)).body);
      expect(mine).toMatch(/total/i);
      const other = await w.request(sales2, "GET", `/api/projects/${r.projectId}/quote`);
      expect(other.status).toBe(200);
      expect(JSON.stringify(other.body)).not.toMatch(/10000|1000000|total|"price|deposit|installment/i);
    });

    it("the Project manager gets the schedule's amounts on every job; the General contractor gets no amount at all", async () => {
      for (const id of [r.projectId, e.projectId]) {
        const p = await balance(pm, id);
        expect(p.body.schedule.installments, id).toHaveLength(3);
        expect(hasMoneyKey(p.body), id).toEqual([]);
      }
      const g = await balance(gc);
      expect(g.status).toBe(200);
      expect(g.body).toEqual({ balance: { word: "Not paid" } });
      expect(JSON.stringify(g.body)).not.toMatch(/\d/);
    });

    it("only the Owner or an Admin creates an invoice or records a payment; Sales, a Project manager, a General contractor and Crew are refused and nothing is written", async () => {
      const rows = async () => (await w.pool.query("select (select count(*) from payment_document) as d, (select count(*) from payment_event) as p")).rows[0];
      const before = await rows();
      for (const m of [sales, pm, gc, w.crewA]) {
        expect((await invoice(w, r.agreementId, "deposit", m)).status, `invoice ${m.email}`).toBe(403);
        expect((await pay(w, r.agreementId, settled("3000.00", "deposit", day), m)).status, `pay ${m.email}`).toBe(403);
      }
      expect(await rows()).toEqual(before);
      expect((await invoice(w, r.agreementId, "deposit", admin2)).status).toBe(201);
      expect((await pay(w, r.agreementId, settled("3000.00", "deposit", day), admin2)).status).toBe(201);
    });
  });

  describe("the commission answer and its lock", () => {
    // The installment, lead type and rate, the amount and the state, and the ids and flags the view needs (Carson, 2026-11-17, rows W51 to W55).
    const ALLOWED = new Set(["id", "projectId", "kind", "installment", "leadType", "rate", "amount", "known", "dollars", "reason", "text", "state", "nettedAgainst", "payable"]);

    it("the seller's answer holds only the allowed keys; an unknown amount reads the costs sentence and cannot be approved", async () => {
      const own = await w.request(sales, "GET", `/api/projects/${e.projectId}/commission`);
      expect(own.status, JSON.stringify(own.body)).toBe(200);
      const lines = own.body.commission.lines as Array<Record<string, any>>;
      expect(lines.length).toBeGreaterThan(0);
      const stray = [...new Set(keysOf(lines))].filter((k) => !ALLOWED.has(k));
      expect(stray).toEqual([]);
      expect(Object.keys(own.body.commission).sort()).toEqual(["carry", "leadType", "lines"]);
      expect(JSON.stringify(lines)).not.toMatch(/profit|working|received|cleared|cost\b|margin/i);
      // No cost entered on this job: the amount is unknown, in the words, and cannot be approved.
      expect(lines[0]!.amount).toMatchObject({ known: false, text: "unknown: this job's costs are not complete" });
      const refused = await w.request(w.ownerA, "POST", `/api/commission-lines/${lines[0]!.id}/approve`);
      expect([refused.status, refused.body.error]).toEqual([409, "amount_unknown"]);
      for (const m of [sales, pm, gc]) expect((await w.request(m, "POST", `/api/commission-lines/${lines[0]!.id}/approve`)).status, m.email).toBe(403);
    });

    it("a job with its costs complete gives a known amount, and the answer holds only the allowed keys", async () => {
      const k = await executedAt(w, "10000.00");
      await w.pool.query("update project set sold_by = $2 where id = $1", [k.projectId, sales.userId]);
      expect((await postSchedule(w, k.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
      const permit = await w.request(w.ownerA, "POST", `/api/projects/${k.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
      expect(permit.status, JSON.stringify(permit.body)).toBe(201);
      const labor = await w.request(w.ownerA, "POST", `/api/projects/${k.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "labor", state: "estimated", amount: "6000.00" });
      expect(labor.status, JSON.stringify(labor.body)).toBe(201);
      expect((await pay(w, k.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
      const own = await w.request(sales, "GET", `/api/projects/${k.projectId}/commission`);
      expect(own.status, JSON.stringify(own.body)).toBe(200);
      const lines = own.body.commission.lines as Array<Record<string, any>>;
      expect(lines.length).toBeGreaterThan(0);
      // $3,000.00 x ($4,000.00 / $10,000.00) x 12% = $144.00
      expect(lines[0]!.amount).toEqual({ known: true, dollars: "144.00" });
      expect([...new Set(keysOf(lines))].filter((x) => !ALLOWED.has(x))).toEqual([]);
      expect(Object.keys(own.body.commission).sort()).toEqual(["carry", "leadType", "lines"]);
      expect(JSON.stringify(lines)).not.toMatch(/profit|working|received|cleared|cost\b|margin/i);
    });

    it("the Project manager and the General contractor are refused whatever the permission store holds", async () => {
      for (const m of [pm, gc]) {
        for (const level of ["read", "full"]) {
          // The API refuses to store the grant, with the lock's own status and error.
          const stored = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: m.membershipId, area: "commission", level });
          expect([stored.status, stored.body.error], `${m.email} store ${level}: ${JSON.stringify(stored.body)}`).toEqual([403, "locked"]);
          // A row written past the guard (the database owner's own session) opens nothing: the lock answers first.
          await w.pool.query("insert into member_permission (company_id, membership_id, area, level, created_by) values ($1, $2, 'commission', $3, $4)", [w.companyA, m.membershipId, level, w.ownerA.userId]);
          for (const path of [`/api/projects/${e.projectId}/commission`, "/api/commission"]) {
            expect((await w.request(m, "GET", path)).status, `${m.email} ${level} ${path}`).toBe(403);
          }
        }
      }
    });
  });
});
