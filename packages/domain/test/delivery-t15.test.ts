import { describe, expect, it } from "vitest";

import {
  DELIVERY_PURPOSES,
  type DeliveryFile,
  type DeliveryPurpose,
  MONEY_PURPOSES,
  type RecheckInput,
  boundFiles,
  composeHandoffMessage,
  composeHandoffSubject,
  deliveryRecheck,
  initialDeliveryStatus,
  isMoneyPurpose,
  versionIsSuperseded,
} from "../src/delivery";
import { known } from "../src/unknown";

// T15 deliveries: a change order, a completion certificate and a warranty are drafts for Owner/Admin review, handed over
// in person only, and rechecked in the order of SQL delivery_recheck (migration 033). A change does not supersede its root.

const sha = "a".repeat(64);
const NEW: readonly DeliveryPurpose[] = ["change_order", "completion_certificate", "warranty"];
const file = (purpose: DeliveryPurpose): DeliveryFile => ({ kind: purpose === "change_order" ? "change_order" : (purpose as "completion_certificate" | "warranty"), sha256: sha });

const base = (purpose: DeliveryPurpose): RecheckInput => ({
  purpose,
  channel: "in_person",
  version: { state: "accepted", superseded: false, validUntil: null, today: "2026-11-08" },
  versionAmends: purpose === "change_order",
  agreement: { state: "executed" },
  approverActive: true,
  files: [file(purpose)],
  boundFiles: [file(purpose)],
  contactOnProject: true,
  recipient: { snapshot: "Pat", current: null },
  channelConsent: true,
  optedOut: false,
  eRecordsConsent: false,
});

describe("T15 delivery purposes", () => {
  it("lists the three new purposes, none of them money, with the money purposes still last", () => {
    for (const p of NEW) {
      expect(DELIVERY_PURPOSES).toContain(p);
      expect(isMoneyPurpose(p)).toBe(false);
    }
    expect(DELIVERY_PURPOSES.slice(-MONEY_PURPOSES.length)).toEqual(MONEY_PURPOSES);
  });

  it("each starts as a draft", () => {
    for (const p of NEW) expect(initialDeliveryStatus(p)).toBe("draft");
    expect(initialDeliveryStatus("quote")).toBe("queued");
  });

  it("composes a message for each", () => {
    for (const p of NEW) {
      expect(composeHandoffMessage({ companyName: "Synthetic Roofing Co", purpose: p, propertyLine: "100 Example Ave", linkUrl: null, expiresOnText: null, simulated: true })).toContain("Synthetic Roofing Co");
    }
  });

  it("the mailto subject: the quote, agreement, reminder and executed copy keep their old text byte for byte; each new paper has its own", () => {
    const by = (p: DeliveryPurpose) => composeHandoffSubject({ companyName: "Synthetic Roofing Co", purpose: p });
    // What main sent before A38a: `${company}: ${purpose === "quote" ? "your quote" : "your agreement"}`.
    expect(by("quote")).toBe("Synthetic Roofing Co: your quote");
    expect(by("agreement")).toBe("Synthetic Roofing Co: your agreement");
    expect(by("reminder")).toBe("Synthetic Roofing Co: your agreement");
    expect(by("executed_copy")).toBe("Synthetic Roofing Co: your agreement");
    const fresh: DeliveryPurpose[] = ["invoice", "receipt", "credit_memo", "change_order", "completion_certificate", "warranty", "payment_reminder"];
    const subjects = fresh.map(by);
    expect(new Set(subjects).size).toBe(fresh.length);
    for (const s of subjects) expect(s).not.toMatch(/: your (quote|agreement)$/);
    expect(by("invoice")).toBe("Synthetic Roofing Co: your invoice");
    expect(by("receipt")).toContain("receipt");
    expect(by("credit_memo")).toContain("credit memo");
    expect(by("change_order")).toContain("change order");
    expect(by("completion_certificate")).toContain("certificate");
    expect(by("warranty")).toContain("warranty");
    expect(by("payment_reminder")).toContain("reminder");
  });

  it("binds its stored document only", () => {
    const docs = { quoteSha256: null, contractSha256: null, noticeSha256: null, executionRecordSha256: null };
    expect(boundFiles("change_order", { ...docs, changeOrderSha256: sha })).toEqual(known([{ kind: "change_order", sha256: sha }]));
    expect(boundFiles("change_order", docs).known).toBe(false);
    expect(boundFiles("completion_certificate", { ...docs, closeoutDocument: { kind: "completion_certificate", sha256: sha } })).toEqual(known([{ kind: "completion_certificate", sha256: sha }]));
    expect(boundFiles("warranty", { ...docs, closeoutDocument: { kind: "warranty", sha256: sha } })).toEqual(known([{ kind: "warranty", sha256: sha }]));
    expect(boundFiles("warranty", { ...docs, closeoutDocument: { kind: "completion_certificate", sha256: sha } }).known).toBe(false);
    expect(boundFiles("completion_certificate", docs).known).toBe(false);
  });

  it("passes when everything holds and carries no payment state", () => {
    for (const p of NEW) expect(deliveryRecheck(base(p))).toEqual({ ok: true, paymentState: "not_applicable" });
  });

  it("goes in person or by link (A38a)", () => {
    for (const p of NEW) for (const channel of ["sms_carson_phone", "email_carson_mailbox"] as const) expect(() => deliveryRecheck({ ...base(p), channel })).not.toThrow();
  });

  it("checks in the SQL order: version state, superseded, expired, voided, cancelled, purpose, approver, files, contact, opt-out", () => {
    for (const p of NEW) {
      const b = base(p);
      const worst: RecheckInput = {
        ...b,
        version: { state: "declined", superseded: true, validUntil: "2026-01-01", today: "2026-11-08" },
        agreement: { state: "voided" },
        approverActive: false,
        files: [],
        contactOnProject: false,
        optedOut: true,
      };
      expect(deliveryRecheck(worst)).toEqual({ ok: false, reason: "approval_revoked" });
      expect(deliveryRecheck({ ...b, version: { ...b.version, state: "approved", validUntil: "2026-01-01" } })).toEqual({ ok: false, reason: "expired" });
      expect(deliveryRecheck({ ...b, version: { ...b.version, superseded: true }, agreement: { state: "voided" } })).toEqual({ ok: false, reason: "superseded" });
      expect(deliveryRecheck({ ...b, agreement: { state: "voided" }, approverActive: false })).toEqual({ ok: false, reason: "agreement_voided" });
      expect(deliveryRecheck({ ...b, agreement: { state: "cancelled" }, approverActive: false })).toEqual({ ok: false, reason: "agreement_cancelled" });
      expect(deliveryRecheck({ ...b, agreement: { state: "approved" }, approverActive: false })).toEqual({ ok: false, reason: "approval_revoked" });
      expect(deliveryRecheck({ ...b, approverActive: false, files: [] })).toEqual({ ok: false, reason: "approver_not_active" });
      expect(deliveryRecheck({ ...b, files: [], contactOnProject: false })).toEqual({ ok: false, reason: "document_changed" });
      expect(deliveryRecheck({ ...b, contactOnProject: false, optedOut: true })).toEqual({ ok: false, reason: "not_on_project" });
      expect(deliveryRecheck({ ...b, optedOut: true })).toEqual({ ok: false, reason: "opted_out" });
    }
  });

  it("a change order needs a version that amends a root; a closed version is approval_revoked", () => {
    expect(deliveryRecheck({ ...base("change_order"), versionAmends: false })).toEqual({ ok: false, reason: "approval_revoked" });
    expect(deliveryRecheck({ ...base("change_order"), version: { ...base("change_order").version, state: "voided" } })).toEqual({ ok: false, reason: "approval_revoked" });
    expect(deliveryRecheck({ ...base("change_order"), version: { ...base("change_order").version, state: "approved" } }).ok).toBe(true);
  });

  it("a certificate or warranty whose stored document is gone is document_changed", () => {
    for (const p of ["completion_certificate", "warranty"] as const) expect(deliveryRecheck({ ...base(p), boundFiles: [] })).toEqual({ ok: false, reason: "document_changed" });
  });

  it("an executed copy or invoice of v1 is not superseded when its only successor amends the root", () => {
    const v1 = { id: "v1", state: "accepted" as const, amendsId: null };
    const change = [{ supersedesId: "v1", amendsId: "v1" }];
    const superseded = versionIsSuperseded(v1, change);
    expect(superseded).toBe(false);
    for (const purpose of ["executed_copy", "invoice", "receipt", "payment_reminder"] as const) {
      const input: RecheckInput = {
        ...base(purpose),
        version: { state: "accepted", superseded, validUntil: null, today: "2026-11-08" },
        files: [],
        boundFiles: [],
        payment: { installmentPaid: false },
      };
      expect(deliveryRecheck(input).ok).toBe(true);
    }
    // a plain successor still supersedes
    const plain = versionIsSuperseded(v1, [{ supersedesId: "v1", amendsId: null }]);
    expect(plain).toBe(true);
    expect(deliveryRecheck({ ...base("executed_copy"), version: { state: "accepted", superseded: plain, validUntil: null, today: "2026-11-08" }, files: [], boundFiles: [] })).toEqual({ ok: false, reason: "superseded" });
  });
});
