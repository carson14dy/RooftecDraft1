import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DeliveriesLog } from "../../app/components/agreement/DeliveriesLog";
import type { DeliveryView } from "../../app/components/agreement/view";
import { DocumentsCard } from "../../app/components/payments/DocumentsCard";
import { AGREEMENT_ID, documents, knownSchedule, OWNER_CONTACT_ID, unsetSchedule } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O5): invoices, receipts and credit memos, and the draft-approval label per purpose. Synthetic values only.

const payers = [
  { projectContactId: OWNER_CONTACT_ID, name: "Pat Example", role: "owner" },
  { projectContactId: "22222222-2222-4222-8222-222222222223", name: "Sam Payer", role: "payer" },
];
const render = (o: { canManage?: boolean; schedule?: ReturnType<typeof knownSchedule>; docs?: ReturnType<typeof documents> } = {}) =>
  renderToStaticMarkup(
    createElement(DocumentsCard, {
      agreementId: AGREEMENT_ID,
      agreementState: "executed",
      schedule: o.schedule ?? knownSchedule(),
      documents: o.docs ?? documents(),
      payers,
      canManage: o.canManage ?? true,
      onDone: () => {},
      onConflict: () => {},
    }),
  );
const rows = (html: string) => html.split('data-testid="document"').slice(1);

describe("DocumentsCard", () => {
  it("(a) shows each document with its figures, PDF link and number note", () => {
    const html = render({ canManage: false });
    const r = rows(html);
    expect(r).toHaveLength(2);
    const receipt = r.find((x) => x.includes('data-kind="receipt"')) as string;
    const invoice = r.find((x) => x.includes('data-kind="invoice"')) as string;
    expect(invoice).toContain("Due now $2,775.00");
    expect(invoice).toContain("Paid to date $925.00");
    expect(invoice).not.toContain("Credited");
    expect(receipt).toContain("Amount $925.00");
    for (const d of documents()) expect(html).toContain(`href="${d.pdfUrl}"`);
    expect(html.match(/Open PDF/g)).toHaveLength(2);
    expect(html).toContain("Number: not yet assigned");
    expect(html).toContain("NUM-1 format unset");
    expect(html).toContain("Invoices, receipts and credit memos");
  });
  it("shows the empty state, and a credit memo that names its invoice, skipping null figures", () => {
    expect(render({ docs: [] })).toContain('data-testid="documents-empty"');
    const [, inv] = documents();
    const memo = { ...(inv as ReturnType<typeof documents>[number]), id: "m1", kind: "credit_memo" as const, amount: "100.00", dueNow: null, paidToDate: null, credited: null, correctsDocumentId: inv?.id ?? null };
    const html = render({ canManage: false, docs: [inv as never, memo] });
    expect(html).toContain("Credit $100.00");
    expect(html).toContain("Corrects the progress invoice");
    expect(html).not.toContain("$0.00");
  });
  it("shows Credited when it is not zero", () => {
    const [, inv] = documents();
    expect(render({ canManage: false, docs: [{ ...(inv as never as ReturnType<typeof documents>[number]), credited: "50.00" }] })).toContain("Credited $50.00");
  });
  it("(b) Owner/Admin gets both forms on the invoice only", () => {
    const html = render();
    const r = rows(html);
    const receipt = r.find((x) => x.includes('data-kind="receipt"')) as string;
    const invoice = r.find((x) => x.includes('data-kind="invoice"')) as string;
    expect(invoice).toContain('aria-label="Credit memo for the progress invoice"');
    expect(invoice).toContain('aria-label="Hand over the progress invoice in person"');
    expect(receipt).not.toContain("<form");
    const hand = invoice.slice(invoice.indexOf('aria-label="Hand over'));
    expect(hand.match(/type="checkbox"/g)).toHaveLength(payers.length);
    expect(invoice).toContain('inputMode="decimal"');
    expect(invoice).toContain("Issue the credit memo");
    expect(invoice).toContain("Add to the delivery log");
  });
  it("(c) Create an invoice needs a known schedule", () => {
    const known = render();
    expect(known).toContain('aria-label="Create an invoice"');
    expect(known).toContain("Create the invoice");
    const unset = render({ schedule: unsetSchedule() });
    expect(unset).not.toContain('aria-label="Create an invoice"');
    expect(unset).toContain("Invoices need an installment schedule.");
  });
  it("(d) no forms without canManage", () => {
    const html = render({ canManage: false });
    expect(html).not.toContain("<form");
    expect(html).not.toContain("Create an invoice");
  });
  it("(e) never prints internals", () => {
    const html = render();
    for (const w of ["MNY-", "simulated", "reference"]) expect(html).not.toContain(w);
  });
});

const delivery = (purpose: DeliveryView["purpose"]): DeliveryView => ({
  id: "dl1", purpose, channel: "in_person", channelText: "In person", mode: "manual", simulated: false, projectContactId: OWNER_CONTACT_ID,
  contactName: "Pat Example", recipient: "Pat Example", versionId: "v1", agreementId: AGREEMENT_ID, paymentDocumentId: "d1", files: [],
  status: "draft", suppressedReason: null, failedReason: null, message: null, link: null, created: null, approved: null, handed: null,
  sentAt: null, outcome: null, revision: 1,
});
describe("DeliveriesLog draft approval label", () => {
  const log = (p: DeliveryView["purpose"]) =>
    renderToStaticMarkup(createElement(DeliveriesLog, { deliveries: [delivery(p)], versionNumber: () => null, canSend: true, timeZone: "America/Chicago", onDone: () => {}, onConflict: () => {} }));
  it("(f) names the approval by purpose", () => {
    expect(log("receipt")).toContain("Approve the hand-over");
    expect(log("invoice")).toContain('aria-label="Approve this hand-over"');
    expect(log("payment_reminder")).toContain("Approve the payment reminder");
    expect(log("reminder")).toContain("Approve the reminder");
    expect(log("reminder")).toContain('aria-label="Approve this reminder"');
  });
});
