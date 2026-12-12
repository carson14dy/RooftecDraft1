import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { fixture } from "./quote-helpers";
import { writeChangeSchedule } from "../../server/payment-ledger";
import { acceptChange, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// A48a R1: receivables by job and unpaid invoices by age, over HTTP. Synthetic. The amounts are the golden files': FX09-a1's
// 3,000 / 3,000 / 4,000 plan and FX10-m1's ledger (3,000 deposit, 4,000 progress less a 500 refund, then the 1,200 change that
// makes the final 4,200). Neither golden file holds a figure for an invoiced receivable (FX09/FX10 state "receivable 0 until
// invoiced"), so each expectation below is worked by hand from those amounts and the comment says how.

const fx09 = fixture<{ cases: Array<{ id: string; schedule?: { amounts: Record<string, string> }; ledger?: { contract: string; installments: Record<string, string> } }> }>("fx09-installments.json").cases;
const a1 = fx09.find((c) => c.id === "FX09-a1")!.schedule!.amounts as { deposit: string; progress: string; final: string };
const m1 = fx09.find((c) => c.id === "FX10-m1")!.ledger!;
const text = (cents: bigint) => `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
const asText = (o: Record<string, string>) => ({ deposit: text(BigInt(o.deposit!)), progress: text(BigInt(o.progress!)), final: text(BigInt(o.final!)) });
const HOLD_DAYS = 14;

describe.skipIf(!hasDatabase)("A48a: receivables by job", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let fx10Job: string;
  let fx09Job: string;
  let deletedJob: string;

  beforeAll(async () => {
    w = await paymentApiWorld("a48arec");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    const day = await today(w);

    // FX10: a 10,000 contract, 3,000 / 4,000 / 3,000; deposit and progress invoiced and paid, 500 of progress refunded, then the change.
    const e10 = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e10.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await invoice(w, e10.agreementId, "deposit")).status).toBe(201);
    expect((await pay(w, e10.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    expect((await invoice(w, e10.agreementId, "progress")).status).toBe(201);
    const prog = await pay(w, e10.agreementId, settled("4000.00", "progress", day));
    expect(prog.status, JSON.stringify(prog.body)).toBe(201);
    expect((await pay(w, e10.agreementId, { kind: "refund", amount: "500.00", relatesTo: prog.body.payment.id, payerType: "homeowner", occurredOn: day })).status).toBe(201);
    await asMember(w, w.ownerA, async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: e10.versionId, totalCents: BigInt(m1.contract), holdDays: HOLD_DAYS });
      await rawApproveChange(c, v.versionId);
      await acceptChange(c, v.versionId);
      await writeChangeSchedule(c, e10.agreementId, v.versionId);
    });
    fx10Job = e10.projectId;

    // FX09-a1's plan on a 10,000 contract: deposit invoiced and paid, progress invoiced and unpaid, final not invoiced.
    const e9 = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e9.agreementId, asText(a1))).status).toBe(201);
    expect((await invoice(w, e9.agreementId, "deposit")).status).toBe(201);
    expect((await pay(w, e9.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    expect((await invoice(w, e9.agreementId, "progress")).status).toBe(201);
    fx09Job = e9.projectId;

    // A job with an invoice that is then deleted: left out of both reports.
    const eDel = await executedAt(w, "10000.00");
    expect((await postSchedule(w, eDel.agreementId, asText(a1))).status).toBe(201);
    expect((await invoice(w, eDel.agreementId, "deposit")).status).toBe(201);
    // A job with an executed agreement cannot be retired (a database guard), so the deleted state is forced with the triggers off
    // for this one statement: it keeps the agreement executed, which is what makes the deleted_at filter itself the thing tested.
    const forced = await w.pool.connect();
    try {
      await forced.query("set session_replication_role = replica");
      await forced.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [eDel.projectId, w.ownerA.userId]);
    } finally {
      await forced.query("reset session_replication_role");
      forced.release();
    }
    deletedJob = eDel.projectId;

    // A job with a schedule and nothing invoiced: no receivable at all.
    const eNone = await executedAt(w, "10000.00");
    expect((await postSchedule(w, eNone.agreementId, asText(a1))).status).toBe(201);
  }, 240_000);
  afterAll(async () => w?.close());

  const byJob = (m: Member = w.ownerA) => w.request(m, "GET", "/api/receivables/by-job");
  const rowOf = (body: { jobs: Array<{ jobId: string }> }, id: string) => body.jobs.find((j) => j.jobId === id) as
    | { receivableCents: string | null; installments: Array<{ kind: string; receivable: { cents: string | null } }> }
    | undefined;

  it("FX10: the paid deposit owes 0 and the progress 4,000 - 500 refund owes 500; the uninvoiced final (4,200) is not a receivable", async () => {
    const r = await byJob();
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = rowOf(r.body, fx10Job)!;
    // By hand from FX10-m1: progress 4,000 settled less 500 refunded is 3,500 paid, so 4,000 - 3,500 = 500 (50000 cents).
    expect(row.installments.map((i) => [i.kind, i.receivable.cents])).toEqual([["deposit", "0"], ["progress", "50000"]]);
    expect(row.receivableCents).toBe("50000");
    // The ledger's remaining-not-invoiced is 4,700 and stays out of the receivable (the final 4,200 plus the 500).
    expect(BigInt(m1.installments.final!)).toBe(420000n);
  });

  it("FX09-a1: the unpaid progress invoice is the receivable (3,000); the final installment, not invoiced, is not", async () => {
    const row = rowOf((await byJob()).body, fx09Job)!;
    expect(row.installments.map((i) => [i.kind, i.receivable.cents])).toEqual([["deposit", "0"], ["progress", "300000"]]);
    expect(row.receivableCents).toBe("300000");
  });

  it("leaves out a deleted job and a job with nothing invoiced", async () => {
    const body = (await byJob()).body;
    expect(rowOf(body, deletedJob)).toBeUndefined();
    expect(body.jobs.map((j: { jobId: string }) => j.jobId).sort()).toEqual([fx10Job, fx09Job].sort());
  });

  it("refuses the Project manager, Sales, the General contractor and Crew on both routes (403)", async () => {
    for (const m of [pm, w.estimatorA, gc, w.crewA]) {
      for (const path of ["/api/receivables/by-job", "/api/receivables/unpaid-by-age"]) expect((await w.request(m, "GET", path)).status, `${m.email} ${path}`).toBe(403);
    }
  });

  it("leaves the company sum out while the revenue switch is off, and gives it once the Owner turns it on", async () => {
    const off = (await byJob()).body;
    expect(off).not.toHaveProperty("outstandingTotal");
    expect(JSON.stringify(off)).not.toMatch(/outstandingTotal/);
    const on = await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true });
    expect(on.status).toBe(200);
    const after = (await byJob()).body;
    expect(after.outstandingTotal).toEqual({ known: true, cents: "350000" }); // 500 + 3,000 by hand
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "owner_admin", on: false })).status).toBe(200);
    expect(await byJob().then((r) => r.body)).not.toHaveProperty("outstandingTotal");
  });

  it("counts unpaid invoices by age: the two unpaid ones (FX10 progress, FX09 progress), counts only", async () => {
    const r = await w.request(w.ownerA, "GET", "/api/receivables/unpaid-by-age");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({
      buckets: [
        { key: "0-30", label: "0 to 30 days", count: 2 },
        { key: "31-60", label: "31 to 60 days", count: 0 },
        { key: "61-90", label: "61 to 90 days", count: 0 },
        { key: "91+", label: "91 days or more", count: 0 },
      ],
    });
  });
});

// Review round 1: an invoice's age is whole days from the day it was created to today, both in the agreement's time zone. The invoices'
// created_at is back-dated (forced past the triggers, as the deleted job above is) to a local time of day that differs from its UTC date
// at one end of each boundary: ages 30 | 31 and 60 | 61 and 90 | 91.
describe.skipIf(!hasDatabase)("A48a: unpaid invoices by age, back-dated", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("a48aage");
    const backdate = async (agreementId: string, kind: string, days: number, localTime: string) => {
      const forced = await w.pool.connect();
      try {
        await forced.query("set session_replication_role = replica");
        const r = await forced.query(
          `update payment_document d set created_at = ((((now() at time zone a.time_zone)::date - $3::int)::text || ' ' || $4)::timestamp) at time zone a.time_zone
             from agreement a where a.id = d.agreement_id and d.agreement_id = $1 and d.kind = 'invoice' and d.installment_kind = $2`,
          [agreementId, kind, days, localTime],
        );
        expect(r.rowCount, `${kind} ${days}`).toBe(1);
      } finally {
        await forced.query("reset session_replication_role");
        forced.release();
      }
    };
    // Two agreements, three unpaid invoices each (nothing paid): ages 30, 31, 61 and 91, and 60 and 90 beside them.
    for (const ages of [[30, 31, 61], [91, 90, 60]] as const) {
      const e = await executedAt(w, "10000.00");
      expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
      for (const kind of ["deposit", "progress", "final"] as const) expect((await invoice(w, e.agreementId, kind)).status).toBe(201);
      await backdate(e.agreementId, "deposit", ages[0], "23:30");
      await backdate(e.agreementId, "progress", ages[1], "00:30");
      await backdate(e.agreementId, "final", ages[2], "12:00");
    }
  }, 240_000);
  afterAll(async () => w?.close());

  it("buckets the unpaid invoices exactly: 30 in 0-30; 31 and 60 in 31-60; 61 and 90 in 61-90; 91 in 91+", async () => {
    const r = await w.request(w.ownerA, "GET", "/api/receivables/unpaid-by-age");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({
      buckets: [
        { key: "0-30", label: "0 to 30 days", count: 1 },
        { key: "31-60", label: "31 to 60 days", count: 2 },
        { key: "61-90", label: "61 to 90 days", count: 2 },
        { key: "91+", label: "91 days or more", count: 1 },
      ],
    });
  });

  it("a paid invoice, however old, is not counted", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    const forced = await w.pool.connect();
    try {
      await forced.query("set session_replication_role = replica");
      await forced.query("update payment_document set created_at = created_at - interval '120 days' where agreement_id = $1 and kind = 'invoice'", [e.agreementId]);
    } finally {
      await forced.query("reset session_replication_role");
      forced.release();
    }
    const r = await w.request(w.ownerA, "GET", "/api/receivables/unpaid-by-age");
    expect(r.body.buckets.map((b: { count: number }) => b.count)).toEqual([1, 2, 2, 1]);
  });
});

// Review round 3: one agreement whose ledger cannot be read (a refund larger than what was settled, forced past the triggers) makes its own
// row unknown, not the whole report a 500. The other jobs keep their figures.
describe.skipIf(!hasDatabase)("A48a: one unreadable ledger", () => {
  let w: World;
  let good: string;
  let bad: string;
  beforeAll(async () => {
    w = await paymentApiWorld("a48abad");
    const day = await today(w);
    const split = { deposit: "3000.00", progress: "4000.00", final: "3000.00" };
    const g = await executedAt(w, "10000.00");
    expect((await postSchedule(w, g.agreementId, split)).status).toBe(201);
    expect((await invoice(w, g.agreementId, "deposit")).status).toBe(201);
    good = g.projectId;

    const b = await executedAt(w, "10000.00");
    expect((await postSchedule(w, b.agreementId, split)).status).toBe(201);
    expect((await invoice(w, b.agreementId, "deposit")).status).toBe(201);
    const paid = await pay(w, b.agreementId, settled("3000.00", "deposit", day));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    expect((await pay(w, b.agreementId, { kind: "refund", amount: "500.00", relatesTo: paid.body.payment.id, payerType: "homeowner", occurredOn: day })).status).toBe(201);
    // The settled payment is cut to 100.00 under the 500.00 refund: the ledger throws a RangeError for this agreement.
    const forced = await w.pool.connect();
    try {
      await forced.query("set session_replication_role = replica");
      const r = await forced.query("update payment_event set amount_cents = 10000 where id = $1", [paid.body.payment.id]);
      expect(r.rowCount).toBe(1);
    } finally {
      await forced.query("reset session_replication_role");
      forced.release();
    }
    bad = b.projectId;
  }, 240_000);
  afterAll(async () => w?.close());

  it("by-job answers 200 with the bad job's row unknown, the company sum unknown, and the other job intact", async () => {
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true })).status).toBe(200);
    const r = await w.request(w.ownerA, "GET", "/api/receivables/by-job");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const row = (id: string) => r.body.jobs.find((j: { jobId: string }) => j.jobId === id);
    expect(row(good).receivable).toEqual({ known: true, cents: "300000" });
    expect(row(bad).receivableCents).toBeNull();
    expect(row(bad).receivable).toEqual({ known: false, cents: null, reason: "ledger cannot be read" });
    expect(row(bad).installments).toEqual([{ kind: "deposit", receivable: { known: false, cents: null, reason: "ledger cannot be read" } }]);
    expect(r.body.outstandingTotal).toEqual({ known: false, cents: null, reason: "ledger cannot be read" });
  });

  it("unpaid-by-age answers 200 and counts the bad job's invoice as unpaid", async () => {
    const r = await w.request(w.ownerA, "GET", "/api/receivables/unpaid-by-age");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.buckets.map((b: { count: number }) => b.count)).toEqual([2, 0, 0, 0]);
  });
});
