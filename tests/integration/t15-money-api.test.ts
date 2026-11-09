import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { HttpError } from "../../server/authorize";
import { writeChangeSchedule } from "../../server/payment-ledger";
import { backdateExecution, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, ledger, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { fixture, key } from "./quote-helpers";
import { acceptChange, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// T15 (CG10, C.4, FX10; D2 proposed): the server's change-order money. writeChangeSchedule writes schedule n+1 in the
// change-acceptance transaction (the final installment absorbs the change); createSchedule and the ledger read the
// contract from the contract version; invoices are unique per agreement; the lien reads contractor work days only.
// Expected values are read from fx09-installments.json (FX10-m1) and fx10-change-order.json (FX10-c3); none is edited.
// The change versions are raw SQL under the signed tenant context. Every value is synthetic.

interface Triple {
  deposit: string;
  progress: string;
  final: string;
}
interface Refusal {
  old: Triple;
  change: string;
  state: { finalInvoiced: boolean; credits: string; finalPaid: string };
  expect: string;
}
const fx09 = fixture<{ cases: Array<{ id: string; ledger: { contract: string; installments: Triple }; expect?: Record<string, string> }> }>("fx09-installments.json").cases;
const m1 = fx09.find((c) => c.id === "FX10-m1")!;
const fx10 = fixture<{ cases: Array<{ id: string; refusals?: Refusal[] }> }>("fx10-change-order.json").cases;
const refusal = (code: string): Refusal => fx10.find((c) => c.id === "FX10-c3")!.refusals!.find((r) => r.expect === code)!;

const big = (o: Triple) => ({ deposit: BigInt(o.deposit), progress: BigInt(o.progress), final: BigInt(o.final) });
const text = (cents: bigint) => `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
const amountsText = (a: { deposit: bigint; progress: bigint; final: bigint }) => ({ deposit: text(a.deposit), progress: text(a.progress), final: text(a.final) });
const newTotal = BigInt(m1.ledger.contract);
const fxAmounts = big(m1.ledger.installments);
const HOLD_DAYS = 14; // synthetic: CLK-10 is unset in production

describe.skipIf(!hasDatabase)("T15: change-order money on the server", () => {
  let w: World;
  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;

  beforeAll(async () => {
    w = await paymentApiWorld("t15moneyapi");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  async function scheduled(amounts = { deposit: 300000n, progress: 400000n, final: 300000n }) {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, amountsText(amounts));
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  }
  /** The change version, prepared and approved, committed on its own (not accepted). */
  const prepareChange = (e: ExecutedAt, total: bigint) =>
    asOwner(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total, holdDays: HOLD_DAYS });
      await rawApproveChange(c, v.versionId);
      return v.versionId;
    });
  /** Prepare, accept and write schedule n+1 in one transaction, as the change-acceptance route does. */
  const acceptAndSchedule = (e: ExecutedAt, total: bigint) =>
    asOwner(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: total, holdDays: HOLD_DAYS });
      await rawApproveChange(c, v.versionId);
      await acceptChange(c, v.versionId);
      const s = await writeChangeSchedule(c, e.agreementId, v.versionId);
      return { versionId: v.versionId, schedule: s };
    });
  async function refusedBy(fn: (c: pg.PoolClient) => Promise<unknown>) {
    try {
      await asOwner(fn);
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      return error as HttpError;
    }
    throw new Error("expected a refusal");
  }

  it("1: FX10-m1 through writeChangeSchedule: schedule 2 is 3,000 / 4,000 / 4,200 and the ledger is the fixture's", async () => {
    const e = await scheduled();
    const day = await today(w);
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    const prog = await pay(w, e.agreementId, settled("4000.00", "progress", day));
    expect(prog.status, JSON.stringify(prog.body)).toBe(201);
    const refund = await pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: prog.body.payment.id, payerType: "homeowner", occurredOn: day });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201);

    const out = await acceptAndSchedule(e, newTotal);
    expect(out.schedule).not.toBeNull();
    const s2 = out.schedule!;
    expect(s2.number).toBe(2);
    expect(s2.versionId).toBe(out.versionId);
    expect(s2.contractCents).toBe(newTotal);
    expect({ d: s2.installments.deposit.amountCents, p: s2.installments.progress.amountCents, f: s2.installments.final.amountCents }).toEqual({ d: fxAmounts.deposit, p: fxAmounts.progress, f: fxAmounts.final });
    expect(s2.installments.final.dueUpon).toBe("At completion");

    const l = await ledger(w, e.projectId);
    expect(l.status, JSON.stringify(l.body)).toBe(200);
    const s = l.body.summary;
    expect(s.contract).toBe(text(newTotal));
    expect(s.collected).toBe(text(BigInt(m1.expect!.collected!)));
    expect(s.outstanding).toBe(text(BigInt(m1.expect!.outstanding!)));
    expect(s.receivable).toBe(text(BigInt(m1.expect!.receivable!)));
    expect(s.remainingNotInvoiced).toEqual({ known: true, value: text(BigInt(m1.expect!.remainingNotInvoiced!)) });
  });

  it("2: replay: writeChangeSchedule again returns the same schedule and adds no schedule 3", async () => {
    const e = await scheduled();
    const first = await acceptAndSchedule(e, newTotal);
    const again = await asOwner((c) => writeChangeSchedule(c, e.agreementId, first.versionId));
    expect(again!.id).toBe(first.schedule!.id);
    expect(again!.number).toBe(2);
    expect((await one<{ n: string }>("select count(*)::text as n from payment_schedule where agreement_id = $1", [e.agreementId])).n).toBe("2");
  });

  it("2b: with no schedule yet writeChangeSchedule returns null", async () => {
    const e = await executedAt(w, "10000.00");
    const out = await acceptAndSchedule(e, newTotal);
    expect(out.schedule).toBeNull();
  });

  const refusalCases: Array<[string, string]> = [
    ["final_invoiced", "The final installment is invoiced, so this change cannot be absorbed (adjustment invoices wait for Carson and the CPA)."],
    ["schedule_has_credits", "The agreement has a credit memo, so this change cannot be absorbed."],
    ["final_not_positive", "After this change the final installment would not be more than $0.00."],
    ["final_below_paid", "After this change the final installment would be below what is already paid on it."],
  ];
  for (const [code, message] of refusalCases) {
    it(`3: refusal ${code}: 409 with that code, nothing inserted`, async () => {
      const r = refusal(code);
      const e = await scheduled(big(r.old));
      if (code === "final_invoiced") {
        for (const k of ["deposit", "progress", "final"]) {
          const made = await invoice(w, e.agreementId, k);
          expect(made.status, JSON.stringify(made.body)).toBe(201);
        }
      }
      if (code === "schedule_has_credits") {
        const made = await invoice(w, e.agreementId, "deposit");
        const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${made.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: text(BigInt(r.state.credits)), reason: "Goodwill adjustment" });
        expect(memo.status, JSON.stringify(memo.body)).toBe(201);
      }
      if (code === "final_below_paid") {
        const paid = await pay(w, e.agreementId, settled(text(BigInt(r.state.finalPaid)), "final", await today(w)));
        expect(paid.status, JSON.stringify(paid.body)).toBe(201);
      }
      const versionId = await prepareChange(e, e.totalCents + BigInt(r.change));
      const err = await refusedBy(async (c) => {
        await writeChangeSchedule(c, e.agreementId, versionId);
      });
      expect([err.status, err.code, err.message]).toEqual([409, code, message]);
      expect((await one<{ n: string }>("select count(*)::text as n from payment_schedule where agreement_id = $1", [e.agreementId])).n).toBe("1");
    });
  }

  it("4: the first schedule after a change binds to the change version and its contract", async () => {
    const e = await executedAt(w, "10000.00");
    const versionId = await prepareChange(e, newTotal);
    await asOwner((c) => acceptChange(c, versionId));
    const ok = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "4200.00" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const row = await one<{ version_id: string; contract_cents: string }>("select version_id, contract_cents::text from payment_schedule where agreement_id = $1", [e.agreementId]);
    expect(row).toEqual({ version_id: versionId, contract_cents: m1.ledger.contract });
    const e2 = await executedAt(w, "10000.00");
    const v2 = await prepareChange(e2, newTotal);
    await asOwner((c) => acceptChange(c, v2));
    const bad = await postSchedule(w, e2.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe("sum_mismatch");
    expect(JSON.stringify(bad.body)).toContain("$11,200.00");
  });

  it("5: invoices are unique per agreement: the deposit invoiced before the change cannot be invoiced again on schedule 2", async () => {
    const e = await scheduled();
    const first = await invoice(w, e.agreementId, "deposit");
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const out = await acceptAndSchedule(e, newTotal);
    expect(out.schedule!.number).toBe(2);
    const again = await invoice(w, e.agreementId, "deposit");
    expect(again.status, JSON.stringify(again.body)).toBe(409);
    expect(again.body.error).toBe("already_invoiced");
    expect(again.body.documentId).toBe(first.body.document.id);
  });

  it("6: a crew work day never moves the contractor's last work day", async () => {
    const e = await executedAt(w, "10000.00");
    await backdateExecution(w, e.agreementId, 10);
    const earlier = await one<{ d: string }>("select to_char((now() at time zone a.time_zone)::date - 3, 'YYYY-MM-DD') as d from agreement a where a.id = $1", [e.agreementId]);
    const rec = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day: earlier.d });
    expect(rec.status, JSON.stringify(rec.body)).toBe(201);
    await asOwner(async (c) => {
      const k = key("crew");
      const m = await c.query<{ id: string }>(
        "insert into crew_member (company_id, display_name, idempotency_key, request_sha256, created_by) values (app_company_id(), 'Synthetic Crew Lead', $1, $2, app_user_id()) returning id",
        [k, sha256(k)],
      );
      const k2 = key("crewday");
      await c.query(
        `insert into work_day (company_id, agreement_id, party, crew_member_id, work_day, idempotency_key, request_sha256, entered_by, entered_xact)
         select app_company_id(), $1, 'crew', $2, (now() at time zone a.time_zone)::date, $3, $4, app_user_id(), 0 from agreement a where a.id = $1`,
        [e.agreementId, m.rows[0]!.id, k2, sha256(k2)],
      );
    });
    const l = await ledger(w, e.projectId);
    expect(l.status, JSON.stringify(l.body)).toBe(200);
    expect(l.body.lien.lastWorkDay).toEqual({ known: true, value: earlier.d });
    expect(l.body.lien.workDays).toHaveLength(1);
  });

  it("7: no schedule after a change: the ledger's contract is the changed total", async () => {
    const e = await executedAt(w, "10000.00");
    const versionId = await prepareChange(e, newTotal);
    await asOwner((c) => acceptChange(c, versionId));
    const l = await ledger(w, e.projectId);
    expect(l.status, JSON.stringify(l.body)).toBe(200);
    expect(l.body.summary.contract).toBe("11200.00");
  });
});
