import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { EventsCard } from "../../app/components/payments/EventsCard";
import type { PayerContact } from "../../app/components/payments/payments-view";
import { AGREEMENT_ID, contacts, documents, events } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O4). A34d2 ticket 2b: only GAP-4 stays (the payer contact select and the "Manual entries only" note are design open items, docs/plan/open-items.md; the page sends payerContactId null). Ticket 3 cannot delete EventsCard until the design has the key or Carson drops the rule. The rest moved to a34d2-repointed.test.ts.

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
