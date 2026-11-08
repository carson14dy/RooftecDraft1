import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EventsCard } from "../../app/components/payments/EventsCard";
import type { PayerContact } from "../../app/components/payments/payments-view";
import { AGREEMENT_ID, contacts, DOC_IDS, documents, EVENT_IDS, events } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O4): the append-only payment event list, the Record a payment form and the row actions.

const payers: PayerContact[] = [{ projectContactId: contacts[0]!.projectContactId, name: "Pat Example", role: "owner" }];
type Over = Partial<Parameters<typeof EventsCard>[0]>;
const render = (o: Over = {}) =>
  renderToStaticMarkup(
    createElement(EventsCard, {
      agreementId: AGREEMENT_ID,
      agreementState: "executed",
      events: events(),
      documents: documents(),
      payers,
      today: "2026-11-08",
      canManage: true,
      onDone: () => {},
      onConflict: () => {},
      ...o,
    }),
  );
const rows = (h: string) => h.split('<li class="event-row"').slice(1);
const rowOf = (h: string, id: string) => {
  const i = rows(h);
  const idx = events().findIndex((e) => e.id === id);
  return i[idx] as string;
};

describe("EventsCard list", () => {
  it("empty list gives events-empty", () => {
    const h = render({ events: [] });
    expect(h).toContain('data-testid="events-empty"');
    expect(h).toContain("No payments recorded");
    expect(h).not.toContain('data-testid="event"');
  });
  it("renders one row per event", () => {
    const h = render();
    expect(rows(h)).toHaveLength(4);
    expect(h).toContain("Payments recorded");
    expect(h).toContain("A correction is a new entry");
  });
  it("mode badges", () => {
    const h = render();
    expect(rowOf(h, EVENT_IDS.simulated)).toContain('class="pill warn" data-testid="mode-badge">Simulated - not money<');
    expect(rowOf(h, EVENT_IDS.deposit)).toContain('class="pill" data-testid="mode-badge">Manual<');
  });
  it("shows details and the receipt link", () => {
    const h = rowOf(render(), EVENT_IDS.deposit);
    expect(h).toContain("$925.00");
    expect(h).toContain("Paid by Homeowner");
    expect(h).toContain("Pat Example");
    expect(h).toContain("Tender: check");
    expect(h).toContain("Reference: 1234");
    expect(h).toContain("Recorded by Casey Admin");
    expect(h).toContain(`href="/api/payment-documents/${DOC_IDS.receipt}/pdf"`);
    expect(h).toContain("Receipt PDF");
    expect(rowOf(render(), EVENT_IDS.progress)).not.toContain("Receipt PDF");
  });
  it("related entry text and former member", () => {
    const evs = events();
    evs.push({ ...evs[0]!, id: "e0000005-0000-4000-8000-000000000005", kind: "refund", amount: "100.00", relatesTo: EVENT_IDS.deposit, occurredOn: "2026-11-07", recorded: { userId: "x", name: null, at: "2026-11-07T00:00:00Z" } });
    const h = render({ events: evs });
    expect(h).toContain("For the Settled of $925.00 on 2026-11-02");
    expect(h).toContain("Recorded by a former member");
  });
});

describe("EventsCard row actions", () => {
  it("folds per row", () => {
    const h = render();
    const has = (id: string, l: string) => rowOf(h, id).includes(`<span class="btn-like">${l}</span>`);
    expect(has(EVENT_IDS.progress, "Settled") && has(EVENT_IDS.progress, "Failed")).toBe(true);
    expect(has(EVENT_IDS.held, "Released")).toBe(true);
    expect(has(EVENT_IDS.deposit, "Refund") && has(EVENT_IDS.deposit, "Reverse")).toBe(true);
    expect(rowOf(h, EVENT_IDS.simulated)).not.toContain("row-actions");
  });
  it("reverse is read-only, refund has a max hint", () => {
    const h = rowOf(render(), EVENT_IDS.deposit);
    const forms = h.split("<form").slice(1);
    const refund = forms.find((f) => f.includes('aria-label="Refund: Settled of $925.00"')) as string;
    const reverse = forms.find((f) => f.includes('aria-label="Reverse: Settled of $925.00"')) as string;
    expect(reverse).toMatch(/<input[^>]*readOnly=""[^>]*value="925.00"|<input[^>]*value="925.00"[^>]*readOnly=""/);
    expect(refund).not.toContain("readOnly");
    expect(refund).toContain('value="925.00"');
    expect(refund).toContain("At most $925.00");
    expect(refund).toContain("Tender (optional)");
    expect(reverse).not.toContain("Tender (optional)");
    expect(refund).toContain("Record the refund");
  });
  it("canManage false: nothing to act with", () => {
    const h = render({ canManage: false });
    expect(h).not.toContain("<form");
    expect(h).not.toContain("row-actions");
    expect(h).not.toContain("Record a payment");
  });
  it("cancelled: no record form, row actions stay", () => {
    const h = render({ agreementState: "cancelled" });
    expect(h).not.toContain('aria-label="Record a payment"');
    expect(h).toContain("row-actions");
    expect(h).toContain("Refund");
  });
});

describe("Record a payment form", () => {
  const h = render();
  const form = h.split("<form").find((f) => f.includes('aria-label="Record a payment"')) as string;
  it("has the 8 labels and ids", () => {
    for (const l of ["What happened", "Installment", "Amount ($)", "Paid by", "Payer contact (optional)", "Date", "Tender (optional)", "Reference (optional)"]) expect(form).toContain(`>${l}</label>`);
    for (const id of ["pay-kind", "pay-installment", "pay-amount", "pay-payer", "pay-contact", "pay-date", "pay-tender", "pay-reference"]) expect(form).toContain(`id="${id}"`);
    expect(form).toContain("Held by mortgage company (not paid)");
    expect(form).toContain("Record it");
  });
  it("amount is a decimal text input", () => {
    expect(form).toMatch(/<input[^>]*id="pay-amount"[^>]*/);
    const tag = form.match(/<input[^>]*id="pay-amount"[^>]*>/)![0];
    expect(tag).toContain('inputMode="decimal"');
    expect(tag).toContain('type="text"');
    expect(tag).toContain('autoComplete="off"');
  });
  it("reference hint and payer options", () => {
    expect(form).toContain("Last four digits only");
    const sel = form.match(/<select[^>]*id="pay-contact"[\s\S]*?<\/select>/)![0];
    expect(sel.match(/<option/g)).toHaveLength(2);
    expect(sel).toContain("None");
    expect(sel).toContain("Pat Example");
    expect(sel).not.toContain("Terry");
    expect(h).toContain("Manual entries only: no card or bank provider is connected ($0).");
  });
});
