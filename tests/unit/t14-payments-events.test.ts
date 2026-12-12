import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EventsCard } from "../../app/components/payments/EventsCard";
import type { PayerContact } from "../../app/components/payments/payments-view";
import { AGREEMENT_ID, contacts, DOC_IDS, documents, EVENT_IDS, events } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O4). A34d2 ticket 2: only the GAP tests stay (receipt link on a ledger row, the refund form's optional tender, the payer contact select); the rest moved to a34d2-repointed.test.ts (docs/tasks/A34d2.md).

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
});

describe("EventsCard row actions", () => {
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
});

describe("Record a payment form", () => {
  const h = render();
  const form = h.split("<form").find((f) => f.includes('aria-label="Record a payment"')) as string;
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
