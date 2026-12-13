import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { erecordsConsent, execute, localDay, oralNotice, prepareAgreement, recordSignature, seedContact, sendAgreementSms, setS49 } from "./agreement-helpers";
import { buildRoof, hasDatabase, type World } from "./helpers";
import { executedAt, invoice, ledger, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { approved, key, oneSection, prepared } from "./quote-helpers";
import { assertDocumentFacts } from "../../server/payment-documents";
import { flat, pdfText } from "../pdf-text";

// T14 review (core-docserver): credits in the invoice and receipt (F2), an overpayment on the receipt (F7), owner text the
// document backstop would refuse (F3). Every value is synthetic.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };

describe.skipIf(!hasDatabase)("T14 review: payment documents, credits, overpayment, owner text", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14rcds");
  });
  afterAll(async () => w?.close());

  async function scheduled(total = "10000.00") {
    const e = await executedAt(w, total);
    const s = await postSchedule(w, e.agreementId, SPLIT);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  }
  async function textOf(url: string) {
    const r = await w.fetchBytes(w.ownerA, url);
    expect(r.status).toBe(200);
    return flat(pdfText(new Uint8Array(r.bytes)));
  }
  const memo = (invoiceId: string, amount: string) =>
    w.request(w.ownerA, "POST", `/api/payment-documents/${invoiceId}/credit-memos`, { idempotencyKey: key("memo"), amount, reason: "Goodwill adjustment" });
  const documents = async (agreementId: string, kind: string) =>
    (await w.pool.query<{ n: string }>("select count(*) as n from payment_document where agreement_id = $1 and kind = $2::payment_document_kind", [agreementId, kind])).rows[0]!.n;

  it("a. a credit memo lowers the next invoice and shows on it and on the receipt", async () => {
    const e = await scheduled();
    const day = await today(w);
    const dep = await invoice(w, e.agreementId, "deposit");
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    expect((await memo(dep.body.document.id, "500.00")).status).toBe(201);
    const paid = await pay(w, e.agreementId, settled("2500.00", "deposit", day));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
    const next = await invoice(w, e.agreementId, "progress");
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    expect(next.body.document).toMatchObject({ dueNow: "3000.00", paidToDate: "2500.00" });
    expect(await textOf(next.body.document.pdfUrl)).toContain("Paid to date: $2,500.00 Credits to date: $500.00 Amount due now: $3,000.00");
    const receipt = await textOf(paid.body.receipt.pdfUrl);
    expect(receipt).toContain("Balance remaining: $7,000.00");
    expect(receipt).toContain("Credits to date: $500.00");
  });

  it("b. a credit with no payment: the progress invoice asks for 5500.00", async () => {
    const e = await scheduled();
    const dep = await invoice(w, e.agreementId, "deposit");
    expect((await memo(dep.body.document.id, "500.00")).status).toBe(201);
    const next = await invoice(w, e.agreementId, "progress");
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    expect(next.body.document).toMatchObject({ dueNow: "5500.00", paidToDate: "0.00" });
  });

  it("c. an overpayment prints on the receipt (F7)", async () => {
    const e = await scheduled();
    const day = await today(w);
    const first = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const refund = await pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201);
    expect((await pay(w, e.agreementId, settled("500.00", "deposit", day))).status).toBe(201);
    const over = await pay(w, e.agreementId, settled("10000.00", "final", day));
    expect(over.status, JSON.stringify(over.body)).toBe(201);
    expect(await textOf(over.body.receipt.pdfUrl)).toContain("Paid to date, including this payment: $13,000.00 Balance remaining: $0.00 Paid over the contract price: $3,000.00");
  });

  async function company() {
    const r = await w.request(w.ownerA, "GET", "/api/company");
    return r.body as { name: string; revision: number };
  }
  async function badLegalName(name: string) {
    const co = await company();
    const r = await w.request(w.ownerA, "PATCH", "/api/company", { name: co.name, revision: co.revision, legalName: name, legalAddress: "200 Example St, Sioux Falls, SD 57104" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }

  it("d. owner text that would trip the backstop is a 409 naming the field, with nothing stored", async () => {
    const e = await scheduled();
    await badLegalName("Simulated Roofing LLC");
    const bad = await invoice(w, e.agreementId, "deposit");
    expect(bad.status, JSON.stringify(bad.body)).toBe(409);
    expect(bad.body.error).toBe("required_fields");
    expect(bad.body.message).toMatch(/legal name/i);
    expect(await documents(e.agreementId, "invoice")).toBe("0");
    await setS49(w);
    expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
  });

  async function executedWith(address: string, contactName: string) {
    const built = await buildRoof(w, w.ownerA, address, oneSection("2200", "6.00"), w.ownerA);
    const owner = await seedContact(w, w.companyA, built.projectId, contactName, "owner");
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "10000.00" } });
    await approved(w, w.ownerA, v.version.id);
    const agreement = await prepareAgreement(w, v.version.id, [{ projectContactId: owner.projectContactId }]);
    await erecordsConsent(w, owner, built.projectId, "sms");
    await sendAgreementSms(w, { versionId: v.version.id, agreementId: agreement.id, contact: owner, linkExpiresOn: await localDay(w, 7) });
    const sig = await recordSignature(w, agreement, owner);
    expect(sig.status, JSON.stringify(sig.body)).toBe(201);
    const ran = await execute(w, await oralNotice(w, agreement.id, sig.body.agreement.revision), owner);
    expect(ran.status, JSON.stringify(ran.body)).toBe(200);
    const s = await postSchedule(w, agreement.id, SPLIT);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return agreement.id as string;
  }

  it("d2. a property address with a constant ID is refused the same way", async () => {
    const id = await executedWith("12 Lot MAT-2 Lane", "Pat Payer Addr");
    const bad = await invoice(w, id, "deposit");
    expect(bad.status, JSON.stringify(bad.body)).toBe(409);
    expect(bad.body.error).toBe("required_fields");
    expect(bad.body.message).toMatch(/property address/i);
    expect(await documents(id, "invoice")).toBe("0");
  });

  it("d3. a signer named with the word simulated is refused the same way", async () => {
    const id = await executedWith("44 Synthetic Review Court", "Simulated Example");
    const bad = await invoice(w, id, "deposit");
    expect(bad.status, JSON.stringify(bad.body)).toBe(409);
    expect(bad.body.error).toBe("required_fields");
    expect(bad.body.message).toMatch(/signer 1/i);
    expect(await documents(id, "invoice")).toBe("0");
  });

  it("e. assertDocumentFacts throws the 409 for a bad legal name and resolves for a clean one", async () => {
    const e = await scheduled();
    await setS49(w);
    await expect(asMember(w, w.ownerA, (c) => assertDocumentFacts(c, e.agreementId))).resolves.toBeUndefined();
    await badLegalName("Example MNY-7 Roofing");
    await expect(asMember(w, w.ownerA, (c) => assertDocumentFacts(c, e.agreementId))).rejects.toMatchObject({ status: 409, code: "required_fields" });
    await setS49(w);
    await ledger(w, e.projectId);
  });
});
