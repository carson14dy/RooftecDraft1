import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DocumentsCard } from "../../app/components/payments/DocumentsCard";
import { WaitingCard } from "../../app/components/payments/WaitingCard";
import { AGREEMENT_ID, documents, knownSchedule, OWNER_CONTACT_ID, waiting } from "./t14-payments-fixtures";

// T14 review F20 (credit memo on a cancelled agreement) and F22 (local time on a waiting row). Synthetic values only.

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
  it("cancelled without canManage: nothing", () => {
    const h = card("cancelled", false);
    expect(h).not.toContain("<form");
    expect(h).not.toContain("Credit memo");
  });
  it("executed still has all three", () => {
    const h = card("executed", true);
    expect(h).toContain("Issue the credit memo");
    expect(h).toContain("Create an invoice");
    expect(h).toContain("Hand over in person");
  });
});

describe("F22 WaitingCard received time", () => {
  it("prints local time, not the ISO string", () => {
    const w = [{ ...waiting()[0]!, receivedAt: "2026-11-08T04:58:49.353Z" }];
    const h = renderToStaticMarkup(createElement(WaitingCard, { waiting: w, conflicts: [], canManage: true, onDone: () => {}, onConflict: () => {} }));
    expect(h).toContain("Nov 7, 2026, 10:58");
    expect(h).not.toContain("T04:58");
    expect(h).not.toMatch(/\d{2}:\d{2}:\d{2}\.\d+Z/);
  });
});
