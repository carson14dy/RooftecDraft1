import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DocumentsCard } from "../../app/components/payments/DocumentsCard";
import { AGREEMENT_ID, documents, knownSchedule, OWNER_CONTACT_ID } from "./t14-payments-fixtures";

// T14 review F20. A34d2 ticket 2: only the GAP stays (the new page draws its Hand over in person button on a cancelled agreement); F22 and the rest moved to a34d2-repointed.test.ts.

const payers = [{ projectContactId: OWNER_CONTACT_ID, name: "Pat Example", role: "owner" }];
const card = (agreementState: "executed" | "cancelled", canManage: boolean) =>
  renderToStaticMarkup(
    createElement(DocumentsCard, { agreementId: AGREEMENT_ID, agreementState, schedule: knownSchedule(), documents: documents(), payers, canManage, onDone: () => {}, onConflict: () => {} }),
  );

describe("F20 DocumentsCard credit memo on a cancelled agreement", () => {
  it("cancelled and managing: the credit memo fold only", () => {
    const h = card("cancelled", true);
    expect(h).toContain("Credit memo");
    expect(h).toContain("Issue the credit memo");
    expect(h).not.toContain("Create an invoice");
    expect(h).not.toContain("Hand over in person");
    expect(h).not.toContain("Add to the delivery log");
  });
});
