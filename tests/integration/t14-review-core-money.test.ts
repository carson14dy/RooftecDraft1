import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getAgreement } from "../../server/agreements";
import { loadLedger } from "../../server/payment-ledger";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 review (core money): the ledger's figures through real invoices and credit memos. Synthetic values only.

describe.skipIf(!hasDatabase)("T14 review: ledger figures through the API", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("rvmoney");
  });
  afterAll(async () => w?.close());

  const facts = (agreementId: string) => asMember(w, w.ownerA, async (c) => loadLedger(c, await getAgreement(c, agreementId)));
  const fresh = async () => {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  };

  it("two unpaid invoices: invoiced is the cumulative installments, not a sum of running balances", async () => {
    const e = await fresh();
    expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
    expect((await invoice(w, e.agreementId, "progress")).status).toBe(201);
    const f = await facts(e.agreementId);
    expect(f.summary.invoiced).toBe(600000n);
    expect(f.summary.receivable).toBe(600000n);
    expect(f.summary.outstanding).toBe(1000000n);
  });

  it("a credit memo on the deposit, then the deposit paid net of the credit: the installment is paid", async () => {
    const e = await fresh();
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("memo"), amount: "500.00", reason: "Goodwill adjustment" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    const p = await pay(w, e.agreementId, settled("2500.00", "deposit", await today(w)));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const f = await facts(e.agreementId);
    expect(f.summary.credited).toBe(50000n);
    expect(f.summary.receivable).toBe(0n);
    expect(f.summary.perInstallment.deposit.isPaid).toEqual({ known: true, value: true });
    expect(f.summary.outstanding).toBe(700000n);
  });
  it("credits never pass the invoiced installments: a memo on a running-balance invoice cannot credit an earlier installment twice", async () => {
    const e = await fresh();
    const dep = await invoice(w, e.agreementId, "deposit");
    const prog = await invoice(w, e.agreementId, "progress");
    expect(prog.body.document.dueNow).toBe("6000.00");
    const memo = (id: string, amount: string) => w.request(w.ownerA, "POST", `/api/payment-documents/${id}/credit-memos`, { idempotencyKey: key("memo"), amount, reason: "Goodwill adjustment" });
    expect((await memo(dep.body.document.id, "3000.00")).status).toBe(201);
    const twice = await memo(prog.body.document.id, "6000.00");
    expect(twice.status, JSON.stringify(twice.body)).toBe(409);
    expect(twice.body.error).toBe("exceeds_due"); // still a stop: credits past the installments invoiced cannot be shown by the ledger
    expect((await memo(prog.body.document.id, "3000.00")).status).toBe(201);
    const page = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/payments`);
    expect(page.status, JSON.stringify(page.body)).toBe(200);
    expect(page.body.summary).toMatchObject({ invoiced: "6000.00", credited: "6000.00", receivable: "0.00", outstanding: "4000.00" });
  });
});
