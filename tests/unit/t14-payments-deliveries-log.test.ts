import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DeliveriesLog } from "../../app/components/agreement/DeliveriesLog";
import type { DeliveryView } from "../../app/components/agreement/view";
import { AGREEMENT_ID, OWNER_CONTACT_ID } from "./t14-payments-fixtures";

// T14 stage 4 (S4-O5): the draft-approval label per purpose on the Agreement page's delivery log (kept in A34d2: DeliveriesLog stays). Synthetic values only.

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
