import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember, rawSchedule, splitThree } from "./payment-sql-helpers";
import { fixture, key } from "./quote-helpers";
import { acceptChange, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// T15 (CG10, C.4, FX10; D2 signed 2026-11-16): contract money at the database layer. An accepted change moves the contract; the
// schedule is bound to the contract version; the final installment absorbs the change in the same transaction (schedule
// n+1, deposit and progress unchanged); invoices are unique per agreement and credits are counted per agreement.
// Expected values are read from the golden fixtures (fx09-installments.json FX10-m1/m2, fx10-change-order.json); none
// is edited. Payments, invoices and credit memos go through the API as the T14 tests do; the change and its schedule are
// raw SQL as rooftec_app under the signed tenant context. Every value is synthetic.

interface Ledger {
  contract: string;
  installments: { deposit: string; progress: string; final: string };
}
interface Refusal {
  old: { deposit: string; progress: string; final: string };
  change: string;
  state: { finalInvoiced: boolean; credits: string; finalPaid: string };
  expect: string;
}
const fx09 = fixture<{ cases: Array<{ id: string; ledger: Ledger; expect?: Record<string, string> }> }>("fx09-installments.json").cases;
const m1 = fx09.find((c) => c.id === "FX10-m1")!;
const m2 = fx09.find((c) => c.id === "FX10-m2")!;
const fx10 = fixture<{ cases: Array<{ id: string; refusals?: Refusal[] }> }>("fx10-change-order.json").cases;
const refusal = (code: string): Refusal => fx10.find((c) => c.id === "FX10-c3")!.refusals!.find((r) => r.expect === code)!;

const big = (o: { deposit: string; progress: string; final: string }) => ({ deposit: BigInt(o.deposit), progress: BigInt(o.progress), final: BigInt(o.final) });
const text = (cents: bigint) => `${cents / 100n}.${(cents % 100n).toString().padStart(2, "0")}`;
const amountsText = (a: { deposit: bigint; progress: bigint; final: bigint }) => ({ deposit: text(a.deposit), progress: text(a.progress), final: text(a.final) });

describe.skipIf(!hasDatabase)("T15: contract money in SQL", () => {
  let w: World;
  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  /** The error a transaction's statements or its commit raise, as "code: message". */
  async function outcome(fn: (c: pg.PoolClient) => Promise<unknown>): Promise<string> {
    try {
      await asOwner(fn);
      return "no error";
    } catch (error) {
      const e = error as { code?: string; message?: string };
      return `${e.code}: ${e.message}`;
    }
  }
  const one = async <T = Record<string, string>>(sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows[0] as T;

  beforeAll(async () => {
    w = await paymentApiWorld("t15money");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  /** An executed $10,000.00 agreement with schedule 1 (the amounts' fixture values unless given). */
  async function scheduled(amounts: { deposit: bigint; progress: bigint; final: bigint } = { deposit: 300000n, progress: 400000n, final: 300000n }) {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, amountsText(amounts));
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const s1 = (await one<{ id: string }>("select id from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1", [e.agreementId])).id;
    return { e, s1 };
  }
  /** The change version (draft, approved) committed on its own; returns its id. */
  async function prepareChange(e: ExecutedAt, newTotal: bigint): Promise<string> {
    return asOwner(async (c) => {
      const v = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: newTotal });
      await rawApproveChange(c, v.versionId);
      return v.versionId;
    });
  }
  /** Accepts the change and writes schedule 2 in the caller's transaction. */
  async function acceptWithSchedule(c: pg.PoolClient, e: ExecutedAt, versionId: string, s1: string, amounts: { deposit: bigint; progress: bigint; final: bigint }, contract: bigint) {
    await acceptChange(c, versionId);
    return rawSchedule(c, { agreementId: e.agreementId, amounts, scheduleNumber: 2, supersedesId: s1, versionId, contractCents: contract });
  }
  const newTotalOf = BigInt(m1.ledger.contract);
  const ledgerAmounts = big(m1.ledger.installments);
  const changeOf = (e: ExecutedAt) => newTotalOf - e.totalCents;
  const stateOf = async (id: string) => (await one<{ state: string }>("select state from estimate_version where id = $1", [id])).state;
  const payDay = () => today(w);

  it("1: FX10-m1 end to end: 3,000 + 4,000 - 500 collected, change +1,200 accepted with schedule 2, ledger as the fixture", async () => {
    const e = await executedAt(w, "10000.00");
    const change = changeOf(e);
    const s1amounts = { ...ledgerAmounts, final: ledgerAmounts.final - change };
    expect(s1amounts).toEqual({ deposit: 300000n, progress: 400000n, final: 300000n });
    const sched = await postSchedule(w, e.agreementId, amountsText(s1amounts));
    expect(sched.status, JSON.stringify(sched.body)).toBe(201);
    const s1 = (await one<{ id: string }>("select id from payment_schedule where agreement_id = $1", [e.agreementId])).id;
    const day = await payDay();
    expect((await pay(w, e.agreementId, settled(text(ledgerAmounts.deposit), "deposit", day))).status).toBe(201);
    const prog = await pay(w, e.agreementId, settled(text(ledgerAmounts.progress), "progress", day));
    expect(prog.status, JSON.stringify(prog.body)).toBe(201);
    const refund = await pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: prog.body.payment.id, payerType: "homeowner", occurredOn: day });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201);

    const versionId = await prepareChange(e, newTotalOf);
    const s2 = await asOwner((c) => acceptWithSchedule(c, e, versionId, s1, ledgerAmounts, newTotalOf));
    expect(await stateOf(versionId)).toBe("accepted");

    const r = await one<{ contract: string; collected: string; credits: string; invoices: string; schedule: string; supersedes: string; n: string }>(
      `select contract_total_cents(a.company_id, a.id)::text as contract, money_collected(a.company_id, a.id)::text as collected,
              schedule_credit_cents(a.company_id, $2)::text as credits,
              (select count(*) from payment_document d where d.agreement_id = a.id and d.kind = 'invoice')::text as invoices,
              (select id from payment_schedule x where x.agreement_id = a.id order by schedule_number desc limit 1) as schedule,
              (select supersedes_id from payment_schedule x where x.id = $2) as supersedes,
              (select count(*) from payment_schedule x where x.agreement_id = a.id)::text as n
         from agreement a where a.id = $1`,
      [e.agreementId, s2],
    );
    expect(r.contract).toBe(m1.ledger.contract);
    expect(r.collected).toBe(m1.expect!.collected);
    expect(r.schedule).toBe(s2);
    expect(r.supersedes).toBe(s1);
    expect(r.n).toBe("2");
    const outstanding = BigInt(r.contract) - BigInt(r.credits) - BigInt(r.collected);
    expect(outstanding.toString()).toBe(m1.expect!.outstanding);
    // nothing invoiced yet: the receivable is 0 and the whole remainder is still not invoiced
    expect(r.invoices).toBe("0");
    expect(m1.expect!.receivable).toBe("0");
    expect(outstanding.toString()).toBe(m1.expect!.remainingNotInvoiced);
  });

  it("2: FX10-m2: the progress payment re-posted with its idempotency key adds no row after the change", async () => {
    const { e, s1 } = await scheduled();
    const day = await payDay();
    await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    const body = settled(text(ledgerAmounts.progress), "progress", day);
    const k = key("pay");
    const first = await pay(w, e.agreementId, { ...body, idempotencyKey: k });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    await pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
    const versionId = await prepareChange(e, newTotalOf);
    await asOwner((c) => acceptWithSchedule(c, e, versionId, s1, ledgerAmounts, newTotalOf));
    const rows = async () => (await one<{ n: string; c: string }>("select count(*)::text as n, money_collected((select company_id from agreement where id = $1), $1)::text as c from payment_event where agreement_id = $1", [e.agreementId]));
    const before = await rows();
    expect(before.c).toBe(m2.expect?.collected ?? m1.expect!.collected);
    const again = await pay(w, e.agreementId, { ...body, idempotencyKey: k });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(await rows()).toEqual(before);
  });

  it("3: the acceptance committed without schedule 2 fails at commit with contract_schedule_disagree; the version stays approved", async () => {
    const { e } = await scheduled();
    const versionId = await prepareChange(e, newTotalOf);
    const out = await outcome((c) => acceptChange(c, versionId));
    expect(out).toMatch(/^RT409: contract_schedule_disagree: an accepted change and its new installment schedule commit together$/);
    expect(await stateOf(versionId)).toBe("approved");
    // a schedule 2 for the new contract version alone, without the acceptance, is refused the same way
    expect(await outcome((c) => rawSchedule(c, { agreementId: e.agreementId, amounts: ledgerAmounts, scheduleNumber: 2, supersedesId: null, versionId, contractCents: newTotalOf }))).toMatch(/^(RT409|23514|42501): /);
  });

  it("4: schedule 2 with a changed deposit or progress, or a final that is not old final + change, fails at commit with change_schedule_shape", async () => {
    // each sums to the new contract, so only the shape rule can refuse it
    const bad: Array<[string, { deposit: bigint; progress: bigint; final: bigint }]> = [
      ["deposit", { deposit: 320000n, progress: 400000n, final: 400000n }],
      ["progress", { deposit: 300000n, progress: 380000n, final: 440000n }],
    ];
    for (const [name, amounts] of bad) {
      expect(amounts.deposit + amounts.progress + amounts.final, name).toBe(newTotalOf);
      const { e, s1 } = await scheduled();
      const versionId = await prepareChange(e, newTotalOf);
      const out = await outcome((c) => acceptWithSchedule(c, e, versionId, s1, amounts, newTotalOf));
      expect(out, name).toMatch(/^RT409: change_schedule_shape: /);
      expect(await stateOf(versionId), name).toBe("approved");
    }
  });

  it("5: final_invoiced: deposit, progress and final invoiced (and a credit memo present: the first refusal wins), then accepting is RT409", async () => {
    const r = refusal("final_invoiced");
    expect(r.state.finalInvoiced).toBe(true);
    const { e } = await scheduled(big(r.old));
    for (const k of ["deposit", "progress", "final"]) {
      const made = await invoice(w, e.agreementId, k);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      if (k === "deposit") {
        const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${made.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: text(BigInt(r.state.credits)), reason: "Goodwill adjustment" });
        expect(memo.status, JSON.stringify(memo.body)).toBe(201);
      }
    }
    const versionId = await prepareChange(e, e.totalCents + BigInt(r.change));
    const out = await outcome((c) => acceptChange(c, versionId));
    expect(out).toMatch(/^RT409: final_invoiced: /);
    expect(await stateOf(versionId)).toBe("approved");
  });

  it("6: schedule_has_credits: a deposit invoice and a credit memo, then the change is RT409", async () => {
    const r = refusal("schedule_has_credits");
    const { e } = await scheduled(big(r.old));
    const made = await invoice(w, e.agreementId, "deposit");
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${made.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: text(BigInt(r.state.credits)), reason: "Goodwill adjustment" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    const versionId = await prepareChange(e, e.totalCents + BigInt(r.change));
    expect(await outcome((c) => acceptChange(c, versionId))).toMatch(/^RT409: schedule_has_credits: /);
    expect(await stateOf(versionId)).toBe("approved");
  });

  it("7: final_not_positive: a change of -3,000 on a final of 3,000", async () => {
    const r = refusal("final_not_positive");
    const { e } = await scheduled(big(r.old));
    const versionId = await prepareChange(e, e.totalCents + BigInt(r.change));
    expect(await outcome((c) => acceptChange(c, versionId))).toMatch(/^RT409: final_not_positive: /);
    expect(await stateOf(versionId)).toBe("approved");
  });

  it("8: final_below_paid: final paid 2,000, change -1,500", async () => {
    const r = refusal("final_below_paid");
    const { e } = await scheduled(big(r.old));
    const paid = await pay(w, e.agreementId, settled(text(BigInt(r.state.finalPaid)), "final", await payDay()));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const versionId = await prepareChange(e, e.totalCents + BigInt(r.change));
    expect(await outcome((c) => acceptChange(c, versionId))).toMatch(/^RT409: final_below_paid: /);
    expect(await stateOf(versionId)).toBe("approved");
  });

  it("9: invoices are unique per agreement: already_invoiced on schedule 2, a progress invoice there is due 700,000 - 650,000", async () => {
    const { e, s1 } = await scheduled();
    const dep = await invoice(w, e.agreementId, "deposit");
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const day = await payDay();
    await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    const prog = await pay(w, e.agreementId, settled("4000.00", "progress", day));
    await pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: prog.body.payment.id, payerType: "homeowner", occurredOn: day });
    const versionId = await prepareChange(e, newTotalOf);
    const s2 = await asOwner((c) => acceptWithSchedule(c, e, versionId, s1, ledgerAmounts, newTotalOf));
    expect(await stateOf(versionId)).toBe("accepted");

    // Gates 2 (migration 353, Carson 2026-12-16): the per-agreement index is a plain index now; the guard still refuses the second invoice until the press is on record.
    const idx = await one<{ indexdef: string }>("select indexdef from pg_indexes where tablename = 'payment_document' and indexname = 'payment_document_invoice_per_agreement'");
    expect(idx.indexdef).toMatch(/INDEX payment_document_invoice_per_agreement .*\(company_id, agreement_id, installment_kind\) WHERE \(kind = 'invoice'/);
    expect(idx.indexdef).not.toMatch(/UNIQUE/);
    expect((await w.pool.query("select 1 from pg_indexes where indexname in ('payment_document_one_invoice', 'payment_document_one_invoice_per_agreement')")).rowCount).toBe(0);

    // a second deposit invoice, on schedule 2: the database refuses it as already invoiced (raw copy of the first invoice's row)
    const dupe = await outcome(async (c) => {
      await c.query(
        `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, payment_event_id, corrects_document_id, schema,
            contract_cents, paid_to_date_cents, due_now_cents, amount_cents, number, number_unknown_reason, document_json, document_json_sha256, pdf, byte_size,
            sha256, idempotency_key, request_sha256, created_by, created_xact)
         select company_id, project_id, agreement_id, $2, kind, installment_kind, null, null, schema, $3::bigint, paid_to_date_cents, due_now_cents, null,
                null, number_unknown_reason, document_json, document_json_sha256, pdf, byte_size, sha256, $4, $5, created_by, 0
           from payment_document where id = $1`,
        [dep.body.document.id, s2, newTotalOf.toString(), key("dupe"), "0".repeat(64)],
      );
    });
    expect(dupe).toMatch(/^RT409: already_invoiced: /);

    const progressInvoice = await invoice(w, e.agreementId, "progress");
    expect(progressInvoice.status, JSON.stringify(progressInvoice.body)).toBe(201);
    expect(progressInvoice.body.document.dueNow).toBe(text(700000n - 650000n));
    const row = await one<{ schedule_id: string; contract_cents: string; due_now_cents: string }>("select schedule_id, contract_cents::text, due_now_cents::text from payment_document where id = $1", [progressInvoice.body.document.id]);
    expect(row).toEqual({ schedule_id: s2, contract_cents: newTotalOf.toString(), due_now_cents: "50000" });
  });

  it("10: a same-version supersede of an invoiced schedule is still RT409 schedule_invoiced", async () => {
    const { e, s1 } = await scheduled();
    expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
    const out = await asOwner((c) => attemptWithMessage(c, () => rawSchedule(c, { agreementId: e.agreementId, amounts: splitThree(e.totalCents), scheduleNumber: 2, supersedesId: s1 })));
    expect(out).toBe("RT409: schedule_invoiced: the agreement has an invoice, so its schedule is not replaced");
  });

  it("11: credits across schedules: a memo on the schedule-1 deposit invoice counts for schedule 2", async () => {
    const { e, s1 } = await scheduled();
    const dep = await invoice(w, e.agreementId, "deposit");
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const versionId = await prepareChange(e, newTotalOf);
    const s2 = await asOwner((c) => acceptWithSchedule(c, e, versionId, s1, ledgerAmounts, newTotalOf));
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${dep.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: "500.00", reason: "Goodwill adjustment" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    const r = await one<{ s1: string; s2: string; d2: string; p2: string }>(
      `select schedule_credit_cents((select company_id from agreement where id = $3), $1)::text as s1, schedule_credit_cents((select company_id from agreement where id = $3), $2)::text as s2,
              installment_credit_cents((select company_id from agreement where id = $3), $2, 'deposit')::text as d2, installment_credit_cents((select company_id from agreement where id = $3), $2, 'progress')::text as p2`,
      [s1, s2, e.agreementId],
    );
    expect(r).toEqual({ s1: "50000", s2: "50000", d2: "50000", p2: "0" });
  });

  it("12: no schedule yet: the change commits alone, and the first schedule must name the new version and its contract", async () => {
    const e = await executedAt(w, "10000.00");
    const versionId = await prepareChange(e, newTotalOf);
    await asOwner((c) => acceptChange(c, versionId));
    expect(await stateOf(versionId)).toBe("accepted");
    const split = splitThree(newTotalOf);
    const asFirst = (over: { versionId?: string; contractCents?: bigint }) => outcome((c) => rawSchedule(c, { agreementId: e.agreementId, amounts: over.contractCents === e.totalCents ? splitThree(e.totalCents) : split, ...over }));
    expect(await asFirst({})).toMatch(/^(23514|42501): /); // defaults: v1 and its total
    expect(await asFirst({ versionId: e.versionId, contractCents: newTotalOf })).toMatch(/^23514: a schedule is for its agreement's project and contract version$/);
    expect(await asFirst({ versionId, contractCents: e.totalCents })).toMatch(/^42501: /);
    expect(await asFirst({ versionId, contractCents: newTotalOf })).toBe("no error");
    const s = await one<{ version_id: string; contract_cents: string }>("select version_id, contract_cents::text from payment_schedule where agreement_id = $1", [e.agreementId]);
    expect(s).toEqual({ version_id: versionId, contract_cents: m1.ledger.contract });
  });
  async function credited(e: ExecutedAt) {
    const made = await invoice(w, e.agreementId, "deposit");
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${made.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: "100.00", reason: "Goodwill adjustment" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
  }

  it("13 (A9 review): credits come before not-positive: a credit memo and a change of -3,000 on a final of 3,000 is schedule_has_credits", async () => {
    const { e } = await scheduled();
    await credited(e);
    const versionId = await prepareChange(e, e.totalCents - 300000n);
    expect(await outcome((c) => acceptChange(c, versionId))).toMatch(/^RT409: schedule_has_credits: /);
    expect(await stateOf(versionId)).toBe("approved");
  });

  it("14 (A9 review): not-positive comes before below-paid: a change of -3,000 with 2,000 paid on the final is final_not_positive", async () => {
    const { e } = await scheduled();
    expect((await pay(w, e.agreementId, settled("2000.00", "final", await payDay()))).status).toBe(201);
    const versionId = await prepareChange(e, e.totalCents - 300000n);
    expect(await outcome((c) => acceptChange(c, versionId))).toMatch(/^RT409: final_not_positive: /);
    expect(await stateOf(versionId)).toBe("approved");
  });

  it("15 (A9 review B1): after a change's schedule 2, a same-version schedule 3 over an invoiced installment is RT409 schedule_invoiced", async () => {
    const { e, s1 } = await scheduled();
    expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
    const versionId = await prepareChange(e, newTotalOf);
    const s2 = await asOwner((c) => acceptWithSchedule(c, e, versionId, s1, ledgerAmounts, newTotalOf));
    const out = await asOwner((c) =>
      attemptWithMessage(c, () =>
        rawSchedule(c, { agreementId: e.agreementId, amounts: { deposit: 500000n, progress: 300000n, final: 320000n }, scheduleNumber: 3, supersedesId: s2, versionId, contractCents: newTotalOf }),
      ),
    );
    expect(out).toBe("RT409: schedule_invoiced: the agreement has an invoice, so its schedule is not replaced");
    expect(Number((await one<{ n: string }>("select count(*) as n from payment_schedule where agreement_id = $1", [e.agreementId])).n)).toBe(2);
  });

  it("16 (A9 review): `set constraints payment_schedule_change_check immediate` does not skip the D2 shape check: an invoiced deposit re-split to 5,000 / 3,000 / 3,200 is refused", async () => {
    const { e, s1 } = await scheduled();
    expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
    const versionId = await prepareChange(e, newTotalOf);
    const out = await outcome(async (c) => {
      await acceptChange(c, versionId);
      await c.query("set constraints payment_schedule_change_check immediate");
      await rawSchedule(c, { agreementId: e.agreementId, amounts: { deposit: 500000n, progress: 300000n, final: 320000n }, scheduleNumber: 2, supersedesId: s1, versionId, contractCents: newTotalOf });
    });
    expect(out).toMatch(/^RT409: change_schedule_shape: /);
    expect(await stateOf(versionId)).toBe("approved");
    expect(Number((await one<{ n: string }>("select count(*) as n from payment_schedule where agreement_id = $1", [e.agreementId])).n)).toBe(1);
  });
});
