import { describe, expect, it } from "vitest";

import {
  DELIVERY_PURPOSES,
  type RecheckInput,
  boundFiles,
  composeHandoffMessage,
  composeHandoffSubject,
  deliveryRecheck,
  initialDeliveryStatus,
  isMoneyPurpose,
  isT15Purpose,
  linkExpiryDay,
} from "../src/delivery";
import { known } from "../src/unknown";

// The stored notice of cancellation sent on its own (migration 193): the Owner or an Admin, an executed agreement only, the notice file alone.
// Nothing here reads a clock: the notice's message carries no date, and no recheck step looks at a cancellation window.

const sha = (c: string) => c.repeat(64);
const NOTICE = { kind: "notice", sha256: sha("n") } as const;
const docs = { quoteSha256: sha("q"), contractSha256: sha("c"), noticeSha256: sha("n"), executionRecordSha256: sha("e") };

const base: RecheckInput = {
  purpose: "cancellation_notice",
  channel: "email_carson_mailbox",
  version: { state: "accepted", superseded: false, validUntil: null, today: "2026-12-14" },
  agreement: { state: "executed" },
  approverActive: true,
  files: [NOTICE],
  boundFiles: [NOTICE],
  contactOnProject: true,
  recipient: { snapshot: "pat@example.test", current: "pat@example.test" },
  channelConsent: true,
  optedOut: false,
  eRecordsConsent: true,
};

describe("the cancellation_notice purpose", () => {
  it("is listed, and is neither a money paper nor a T15 paper", () => {
    expect(DELIVERY_PURPOSES).toContain("cancellation_notice");
    expect(isMoneyPurpose("cancellation_notice")).toBe(false);
    expect(isT15Purpose("cancellation_notice")).toBe(false);
  });

  it("starts queued: the Owner sends it himself, as the agreement", () => {
    expect(initialDeliveryStatus("cancellation_notice")).toBe("queued");
  });

  it("binds the stored notice only, and is unknown without one", () => {
    expect(boundFiles("cancellation_notice", docs)).toEqual(known([NOTICE]));
    expect(boundFiles("cancellation_notice", { ...docs, noticeSha256: null }).known).toBe(false);
    // The agreement's own files are unchanged: the contract and the notice.
    expect(boundFiles("agreement", docs)).toEqual(known([{ kind: "contract", sha256: sha("c") }, NOTICE]));
  });

  it("is sendable on an executed agreement only", () => {
    expect(deliveryRecheck(base)).toEqual({ ok: true, paymentState: "not_applicable" });
    expect(deliveryRecheck({ ...base, agreement: { state: "approved" } })).toEqual({ ok: false, reason: "approval_revoked" });
    expect(deliveryRecheck({ ...base, agreement: { state: "voided" } })).toEqual({ ok: false, reason: "agreement_voided" });
    expect(deliveryRecheck({ ...base, agreement: { state: "cancelled" } })).toEqual({ ok: false, reason: "agreement_cancelled" });
  });

  it("is held by the same suppression rules as every purpose", () => {
    expect(deliveryRecheck({ ...base, optedOut: true })).toEqual({ ok: false, reason: "opted_out" });
    expect(deliveryRecheck({ ...base, channelConsent: false })).toEqual({ ok: false, reason: "no_channel_consent" });
    expect(deliveryRecheck({ ...base, eRecordsConsent: false })).toEqual({ ok: false, reason: "no_erecords_consent" });
    expect(deliveryRecheck({ ...base, boundFiles: [{ kind: "notice", sha256: sha("x") }] })).toEqual({ ok: false, reason: "document_changed" });
    expect(deliveryRecheck({ ...base, contactOnProject: false })).toEqual({ ok: false, reason: "not_on_project" });
  });

  it("takes the entered link day only: the quote's valid-until day, long past on an executed agreement, never refuses it", () => {
    const i = { validUntil: "2026-01-01", today: "2026-12-14", purpose: "cancellation_notice" } as const;
    expect(linkExpiryDay({ ...i, enteredDay: "2026-12-20" })).toEqual(known("2026-12-20"));
    expect(linkExpiryDay({ ...i, enteredDay: null }).known).toBe(false);
  });

  it("composes a message that names the notice and carries no date or deadline", () => {
    const text = composeHandoffMessage({
      companyName: "Synthetic Roofing Co",
      purpose: "cancellation_notice",
      propertyLine: "100 Example Ave",
      linkUrl: "https://app.example.test/l#t=abc",
      expiresOnText: "December 20, 2026",
      simulated: false,
    });
    expect(text).toBe("Synthetic Roofing Co: your roof replacement notice of cancellation for 100 Example Ave: https://app.example.test/l#t=abc");
    expect(text).not.toMatch(/\d{4}|until|within|deadline|business|midnight|expire|day/i);
    expect(composeHandoffSubject({ companyName: "Synthetic Roofing Co", purpose: "cancellation_notice" })).toBe("Synthetic Roofing Co: your notice of cancellation");
  });

  it("leaves the agreement's message and subject as they were", () => {
    const text = composeHandoffMessage({ companyName: "Synthetic Roofing Co", purpose: "agreement", propertyLine: "", linkUrl: "https://app.example.test/l#t=abc", expiresOnText: "December 20, 2026", simulated: false });
    expect(text).toBe("Synthetic Roofing Co: your roof replacement agreement and notice of cancellation: https://app.example.test/l#t=abc (link works until December 20, 2026)");
    expect(composeHandoffSubject({ companyName: "Synthetic Roofing Co", purpose: "agreement" })).toBe("Synthetic Roofing Co: your agreement");
  });
});
