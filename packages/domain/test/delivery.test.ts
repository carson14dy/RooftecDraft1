import { describe, expect, it } from "vitest";

import {
  DELIVERY_PURPOSES,
  DELIVERY_TRANSITIONS,
  type DeliveryPurpose,
  type DeliveryStatus,
  MESSAGE_MAX,
  MONEY_PURPOSES,
  type RecheckInput,
  SIMULATED_PREFIX,
  SUPPRESS_REASONS,
  boundFiles,
  canMoveDelivery,
  composeHandoffMessage,
  MessageTextError,
  deliveryRecheck,
  executeCheck,
  initialDeliveryStatus,
  isMoneyPurpose,
  known,
  linkAccess,
  linkClosed,
  linkExpiryDay,
  redactLink,
  signatureCheck,
  unknown,
} from "../src";
import { fixture } from "./fixture-input";

// FX15 Communications (T13; CG5, invariants 4, 9 and 10, N18-1, N18-7) at the domain level, from
// fixtures/golden/fx15-communications.json; the database tests prove the same cases through the routes.

interface Case {
  id: string;
  name: string;
  layer: "domain+integration" | "integration" | "not_run";
  recheck?: Partial<Omit<RecheckInput, "version" | "agreement" | "recipient">> & {
    version?: Partial<RecheckInput["version"]>;
    agreement?: { state: "approved" | "executed" | "cancelled" | "voided" };
    recipient?: Partial<RecheckInput["recipient"]>;
  };
  transition?: { purpose?: DeliveryPurpose; from: DeliveryStatus; to: DeliveryStatus };
  message?: Parameters<typeof composeHandoffMessage>[0];
  signature?: Parameters<typeof signatureCheck>[0];
  execute?: Parameters<typeof executeCheck>[0];
  link?: Omit<Parameters<typeof linkAccess>[0], "closed"> & { closed?: boolean };
  closedBy?: Parameters<typeof linkClosed>[0];
  integration: string;
  expect: Record<string, unknown>;
}
interface Fx15 {
  constantsVersion: string;
  baseRecheck: RecheckInput;
  baseExpect: { ok: true; paymentState: string };
  cases: Case[];
}

const f = fixture<Fx15>("fx15-communications.json");
const merged = (c: NonNullable<Case["recheck"]>): RecheckInput => ({
  ...f.baseRecheck,
  ...c,
  version: { ...f.baseRecheck.version, ...c.version },
  agreement: c.agreement === undefined ? f.baseRecheck.agreement : { ...c.agreement },
  recipient: { ...f.baseRecheck.recipient, ...c.recipient },
});

describe("FX15 Communications (fx15-communications.json)", () => {
  it("lists a1..a5, b1..b4, c1..c3, d1..d2, e1..e5 and f1..f6", () => {
    const want = [
      ...[1, 2, 3, 4, 5].map((n) => `a${n}`),
      ...[1, 2, 3, 4].map((n) => `b${n}`),
      ...[1, 2, 3].map((n) => `c${n}`),
      ...[1, 2].map((n) => `d${n}`),
      ...[1, 2, 3, 4, 5].map((n) => `e${n}`),
      ...[1, 2, 3, 4, 5, 6].map((n) => `f${n}`),
    ].map((x) => `FX15-${x}`);
    expect(f.cases.map((c) => c.id)).toEqual(want);
    for (const c of f.cases) expect(c.integration, c.id).not.toBe("");
  });

  it("the base delivery passes the recheck with paymentState not_applicable", () => {
    expect(deliveryRecheck(f.baseRecheck)).toEqual(f.baseExpect);
  });

  for (const c of f.cases) {
    if (c.layer !== "domain+integration") continue;
    it(`${c.id}: ${c.name}`, () => {
      if (c.recheck) expect(deliveryRecheck(merged(c.recheck))).toEqual({ ok: false, reason: c.expect.suppressed });
      if (c.transition) {
        expect(canMoveDelivery(c.transition.from, c.transition.to)).toBe(c.expect.allowed ?? c.expect.draftToHandedAllowed);
        if (c.transition.purpose) expect(initialDeliveryStatus(c.transition.purpose)).toBe(c.expect.initialStatus);
      }
      if (c.message) {
        const text = composeHandoffMessage(c.message);
        expect(text.startsWith(c.expect.startsWith as string)).toBe(true);
        expect(/https?:|\/l#t=/.test(text)).toBe(c.expect.hasLink);
      }
      if (c.signature) expect(signatureCheck(c.signature)).toEqual({ ok: false, codes: c.expect.codes });
      if (c.execute) expect(executeCheck(c.execute)).toEqual({ ok: false, codes: c.expect.codes });
      if (c.closedBy) expect(linkClosed(c.closedBy)).toBe(c.expect.closed);
      if (c.link) {
        const closed = c.link.closed ?? (c.closedBy ? linkClosed(c.closedBy) : false);
        expect(linkAccess({ ...c.link, closed })).toEqual({ ok: false, status: c.expect.status, code: c.expect.code });
      }
    });
  }
});

describe("the pre-send recheck (CG5)", () => {
  const base = f.baseRecheck;

  it("names every reason, in its order", () => {
    expect(SUPPRESS_REASONS).toHaveLength(15);
    expect(new Set(SUPPRESS_REASONS).size).toBe(15);
    expect(SUPPRESS_REASONS.indexOf("already_paid")).toBe(SUPPRESS_REASONS.indexOf("already_executed") + 1);
  });

  it("suppresses a delivery whose link day passed before the handoff (link_expired, review F8); today still works", () => {
    const today = base.version.today;
    const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    expect(deliveryRecheck({ ...base, linkExpiresOn: yesterday })).toEqual({ ok: false, reason: "link_expired" });
    expect(deliveryRecheck({ ...base, linkExpiresOn: today }).ok).toBe(true);
    expect(deliveryRecheck({ ...base, linkExpiresOn: null }).ok).toBe(true);
    // A closed agreement is named first.
    expect(deliveryRecheck({ ...base, linkExpiresOn: yesterday, agreement: { state: "voided" } })).toEqual({ ok: false, reason: "agreement_voided" });
    expect(() => deliveryRecheck({ ...base, linkExpiresOn: "Nov 6" })).toThrow(RangeError);
  });

  it("suppresses a quote past valid-until, but not an accepted version's executed copy", () => {
    const q: RecheckInput = { ...base, purpose: "quote", agreement: null, version: { ...base.version, validUntil: "2026-11-06" } };
    expect(deliveryRecheck(q)).toEqual({ ok: false, reason: "expired" });
    expect(deliveryRecheck({ ...q, version: { ...q.version, validUntil: "2026-11-07" } }).ok).toBe(true);
    const copy: RecheckInput = { ...base, purpose: "executed_copy", agreement: { state: "executed" }, version: { ...base.version, state: "accepted", validUntil: "2026-11-01" } };
    expect(deliveryRecheck(copy)).toEqual({ ok: true, paymentState: "not_applicable" });
    expect(deliveryRecheck(q)).toEqual({ ok: false, reason: "expired" });
  });

  it("an agreement or reminder send stops once the agreement is executed; an executed copy needs an executed agreement", () => {
    expect(deliveryRecheck({ ...base, agreement: { state: "executed" } })).toEqual({ ok: false, reason: "already_executed" });
    expect(deliveryRecheck({ ...base, purpose: "executed_copy", agreement: { state: "approved" } })).toEqual({ ok: false, reason: "approval_revoked" });
    expect(deliveryRecheck({ ...base, purpose: "executed_copy", agreement: { state: "cancelled" } })).toEqual({ ok: false, reason: "agreement_cancelled" });
    expect(() => deliveryRecheck({ ...base, agreement: null })).toThrow(TypeError);
  });

  it("suppresses changed files, a contact taken off the project, and a changed or removed recipient", () => {
    expect(deliveryRecheck({ ...base, boundFiles: [base.files[1]!, base.files[0]!] })).toEqual({ ok: false, reason: "document_changed" });
    expect(deliveryRecheck({ ...base, boundFiles: [base.files[0]!, { kind: "notice", sha256: "d".repeat(64) }] })).toEqual({ ok: false, reason: "document_changed" });
    expect(deliveryRecheck({ ...base, contactOnProject: false })).toEqual({ ok: false, reason: "not_on_project" });
    expect(deliveryRecheck({ ...base, recipient: { snapshot: "+16055550101", current: "+16055550109" } })).toEqual({ ok: false, reason: "recipient_changed" });
    expect(deliveryRecheck({ ...base, recipient: { snapshot: "+16055550101", current: null } })).toEqual({ ok: false, reason: "recipient_changed" });
  });

  it("paper in person needs no channel or e-records consent, but an opt-out still suppresses it", () => {
    const paper: RecheckInput = { ...base, channel: "in_person", recipient: { snapshot: "Pat Example", current: null }, channelConsent: false, eRecordsConsent: false };
    expect(deliveryRecheck(paper).ok).toBe(true);
    expect(deliveryRecheck({ ...paper, optedOut: true })).toEqual({ ok: false, reason: "opted_out" });
  });

  it("an email needs its own consent like an SMS", () => {
    const mail: RecheckInput = { ...base, channel: "email_carson_mailbox", recipient: { snapshot: "pat.owner@example.test", current: "pat.owner@example.test" } };
    expect(deliveryRecheck(mail).ok).toBe(true);
    expect(deliveryRecheck({ ...mail, channelConsent: false })).toEqual({ ok: false, reason: "no_channel_consent" });
  });

  it("the first failing reason wins: a voided version is approval_revoked even when everything else fails too", () => {
    const all: RecheckInput = {
      ...base,
      version: { ...base.version, state: "voided", superseded: true },
      agreement: { state: "voided" },
      approverActive: false,
      contactOnProject: false,
      optedOut: true,
      channelConsent: false,
      eRecordsConsent: false,
    };
    expect(deliveryRecheck(all)).toEqual({ ok: false, reason: "approval_revoked" });
  });
});

describe("delivery states", () => {
  it("has exactly the listed moves; a handed row is never handed again", () => {
    expect(DELIVERY_TRANSITIONS).toEqual({ draft: ["queued"], queued: ["handed", "sent", "suppressed"], handed: ["sent", "failed"], sent: [], failed: [], suppressed: [] });
    expect(canMoveDelivery("queued", "handed")).toBe(true);
    for (const to of ["handed", "queued", "draft"] as const) expect(canMoveDelivery("handed", to)).toBe(false);
    expect(canMoveDelivery("sent", "sent")).toBe(false);
    expect(canMoveDelivery("suppressed", "queued")).toBe(false);
  });

  it("starts a reminder as a draft and everything else queued", () => {
    expect(initialDeliveryStatus("reminder")).toBe("draft");
    for (const p of ["quote", "agreement", "executed_copy"] as const) expect(initialDeliveryStatus(p)).toBe("queued");
    for (const p of ["invoice", "receipt", "payment_reminder"] as const) expect(initialDeliveryStatus(p)).toBe("draft");
  });

  it("binds the files to the documents: the quote alone, contract and notice, or all three for the executed copy", () => {
    const docs = { quoteSha256: "c".repeat(64), contractSha256: "a".repeat(64), noticeSha256: "b".repeat(64), executionRecordSha256: null };
    expect(boundFiles("quote", docs)).toEqual(known([{ kind: "customer_quote", sha256: "c".repeat(64) }]));
    expect(boundFiles("reminder", docs)).toEqual(boundFiles("agreement", docs));
    expect(boundFiles("executed_copy", docs).known).toBe(false);
    const all = boundFiles("executed_copy", { ...docs, executionRecordSha256: "e".repeat(64) });
    expect(all.known && all.value.map((x) => x.kind)).toEqual(["contract", "notice", "execution_record"]);
  });
});

describe("money documents (T14)", () => {
  const sha = "d".repeat(64);
  const invoice = [{ kind: "invoice" as const, sha256: sha }];
  const base: RecheckInput = {
    ...f.baseRecheck,
    purpose: "invoice",
    channel: "in_person",
    version: { state: "accepted", superseded: false, validUntil: null, today: "2026-11-07" },
    agreement: { state: "executed" },
    files: invoice,
    boundFiles: invoice,
    payment: { installmentPaid: false },
  };
  const paid = { ...base, payment: { installmentPaid: true } };

  it("an invoice or reminder for an unpaid installment passes as unpaid; a paid one is already_paid; a reversal re-opens it", () => {
    for (const purpose of ["invoice", "payment_reminder"] as const) {
      expect(deliveryRecheck({ ...base, purpose })).toEqual({ ok: true, paymentState: "unpaid" });
      expect(deliveryRecheck({ ...paid, purpose })).toEqual({ ok: false, reason: "already_paid" });
      expect(deliveryRecheck({ ...paid, purpose, payment: { installmentPaid: false } })).toEqual({ ok: true, paymentState: "unpaid" });
    }
  });

  it("a receipt is exempt from the payment state", () => {
    const receipt: RecheckInput = { ...base, purpose: "receipt", files: [{ kind: "receipt", sha256: sha }], boundFiles: [{ kind: "receipt", sha256: sha }] };
    const na = { ok: true, paymentState: "not_applicable" };
    expect(deliveryRecheck(receipt)).toEqual(na);
    expect(deliveryRecheck({ ...receipt, payment: undefined })).toEqual(na);
    expect(deliveryRecheck({ ...receipt, payment: { installmentPaid: true } })).toEqual(na);
  });

  it("needs an executed agreement; a voided one is named first", () => {
    expect(deliveryRecheck({ ...base, agreement: { state: "approved" } })).toEqual({ ok: false, reason: "approval_revoked" });
    expect(deliveryRecheck({ ...base, agreement: { state: "cancelled" } })).toEqual({ ok: false, reason: "agreement_cancelled" });
    expect(deliveryRecheck({ ...paid, agreement: { state: "voided" } })).toEqual({ ok: false, reason: "agreement_voided" });
  });

  it("goes in person or by link (A38a), and an invoice needs the payment state", () => {
    expect(() => deliveryRecheck({ ...base, channel: "sms_carson_phone" })).not.toThrow();
    expect(() => deliveryRecheck({ ...base, channel: "email_carson_mailbox" })).not.toThrow();
    expect(() => deliveryRecheck({ ...base, payment: undefined })).toThrow(TypeError);
    expect(() => deliveryRecheck({ ...base, purpose: "payment_reminder", payment: undefined })).toThrow(TypeError);
  });

  it("existing purposes return not_applicable", () => {
    expect(deliveryRecheck({ ...f.baseRecheck, purpose: "executed_copy", agreement: { state: "executed" } })).toEqual({ ok: true, paymentState: "not_applicable" });
    expect(deliveryRecheck({ ...f.baseRecheck, purpose: "quote", agreement: null })).toEqual({ ok: true, paymentState: "not_applicable" });
  });

  it("A38a: a credit memo binds its own credit memo; a paper link's expiry is the entered day only", () => {
    const docs = { quoteSha256: null, contractSha256: null, noticeSha256: null, executionRecordSha256: null };
    expect(boundFiles("credit_memo", { ...docs, paymentDocument: { kind: "credit_memo", sha256: "e".repeat(64) } })).toEqual(known([{ kind: "credit_memo", sha256: "e".repeat(64) }]));
    expect(boundFiles("credit_memo", { ...docs, paymentDocument: { kind: "invoice", sha256: "e".repeat(64) } }).known).toBe(false);
    expect(boundFiles("invoice", { ...docs, paymentDocument: { kind: "credit_memo", sha256: "e".repeat(64) } }).known).toBe(false);
    for (const purpose of ["invoice", "receipt", "credit_memo", "change_order", "warranty"] as const) {
      expect(linkExpiryDay({ validUntil: "2026-11-01", enteredDay: null, today: "2026-11-06", purpose }).known).toBe(false);
      expect(linkExpiryDay({ validUntil: "2026-11-01", enteredDay: "2026-11-30", today: "2026-11-06", purpose })).toEqual(known("2026-11-30"));
    }
  });

  it("lists the money purposes last", () => {
    expect(DELIVERY_PURPOSES.slice(-4)).toEqual(["invoice", "receipt", "payment_reminder", "credit_memo"]);
    expect(MONEY_PURPOSES).toEqual(["invoice", "receipt", "payment_reminder", "credit_memo"]);
    for (const p of DELIVERY_PURPOSES) expect(isMoneyPurpose(p)).toBe(MONEY_PURPOSES.includes(p));
  });

  it("binds a payment document: the invoice for an invoice or reminder, the receipt for a receipt", () => {
    const docs = { quoteSha256: null, contractSha256: null, noticeSha256: null, executionRecordSha256: null };
    const inv = { ...docs, paymentDocument: { kind: "invoice" as const, sha256: sha } };
    expect(boundFiles("invoice", inv)).toEqual(known([{ kind: "invoice", sha256: sha }]));
    expect(boundFiles("payment_reminder", inv)).toEqual(known([{ kind: "invoice", sha256: sha }]));
    expect(boundFiles("receipt", { ...docs, paymentDocument: { kind: "receipt", sha256: sha } })).toEqual(known([{ kind: "receipt", sha256: sha }]));
    expect(boundFiles("invoice", docs).known).toBe(false);
    expect(boundFiles("invoice", { ...docs, paymentDocument: null }).known).toBe(false);
    expect(boundFiles("invoice", { ...docs, paymentDocument: { kind: "receipt", sha256: sha } }).known).toBe(false);
    expect(boundFiles("receipt", inv).known).toBe(false);
    expect(boundFiles("payment_reminder", { ...docs, paymentDocument: { kind: "receipt", sha256: sha } }).known).toBe(false);
  });

  it("composes a handoff message for every purpose", () => {
    for (const p of DELIVERY_PURPOSES) {
      expect(() => composeHandoffMessage({ companyName: "Synthetic Roofing Co", purpose: p, propertyLine: "100 Example Ave", linkUrl: null, expiresOnText: null, simulated: true })).not.toThrow();
    }
  });
});

describe("link expiry (no default lifetime)", () => {
  const today = "2026-11-07";
  it("needs an entered day while valid-until is unset (CLK-10)", () => {
    expect(linkExpiryDay({ validUntil: null, enteredDay: null, today, purpose: "agreement" })).toEqual(unknown("valid-until is not set (CLK-10): enter a link expiry day"));
    expect(linkExpiryDay({ validUntil: null, enteredDay: "2026-11-21", today, purpose: "agreement" })).toEqual(known("2026-11-21"));
  });

  it("takes the earlier of valid-until and the entered day, and refuses a day past valid-until or before today", () => {
    expect(linkExpiryDay({ validUntil: "2026-12-07", enteredDay: null, today, purpose: "quote" })).toEqual(known("2026-12-07"));
    expect(linkExpiryDay({ validUntil: "2026-12-07", enteredDay: "2026-11-20", today, purpose: "quote" })).toEqual(known("2026-11-20"));
    expect(linkExpiryDay({ validUntil: "2026-12-07", enteredDay: "2026-12-08", today, purpose: "quote" }).known).toBe(false);
    expect(linkExpiryDay({ validUntil: "2026-12-07", enteredDay: "2026-11-06", today, purpose: "quote" }).known).toBe(false);
    expect(linkExpiryDay({ validUntil: "2026-11-06", enteredDay: null, today, purpose: "quote" }).known).toBe(false);
    expect(linkExpiryDay({ validUntil: "2026-12-07", enteredDay: today, today, purpose: "quote" })).toEqual(known(today));
  });

  it("an executed copy uses the entered day only", () => {
    expect(linkExpiryDay({ validUntil: "2026-12-07", enteredDay: null, today, purpose: "executed_copy" }).known).toBe(false);
    expect(linkExpiryDay({ validUntil: "2026-11-08", enteredDay: "2027-01-31", today, purpose: "executed_copy" })).toEqual(known("2027-01-31"));
    expect(() => linkExpiryDay({ validUntil: null, enteredDay: "Nov 30", today, purpose: "quote" })).toThrow(RangeError);
  });
});

describe("the handoff message (Carson's phone or mailbox, at $0)", () => {
  const link = "https://rooftec.example.test/l#t=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const msg = { companyName: "Synthetic Roofing Co", purpose: "agreement" as const, propertyLine: "100 Example Ave, Sioux Falls, SD 57104", linkUrl: link, expiresOnText: "November 21, 2026", simulated: false };

  it("names the company, the property and the link, with its expiry", () => {
    expect(composeHandoffMessage(msg)).toBe(
      `Synthetic Roofing Co: your roof replacement agreement and notice of cancellation for 100 Example Ave, Sioux Falls, SD 57104: ${link} (link works until November 21, 2026)`,
    );
  });

  it("a simulated message carries the label and never a link", () => {
    const text = composeHandoffMessage({ ...msg, linkUrl: null, simulated: true });
    expect(text.startsWith(SIMULATED_PREFIX)).toBe(true);
    expect(text).not.toContain("http");
    expect(() => composeHandoffMessage({ ...msg, simulated: true })).toThrow(/no link/);
    expect(() => composeHandoffMessage({ ...msg, linkUrl: null })).toThrow(/carries its link/);
  });

  it("is ASCII and at most 320 characters: accents are dropped, a long property line is shortened, other characters are refused", () => {
    const accented = composeHandoffMessage({ ...msg, companyName: "Toitures Bélanger" });
    expect(accented.startsWith("Toitures Belanger:")).toBe(true);
    const long = composeHandoffMessage({ ...msg, propertyLine: `${"1234 Very Long Street Name ".repeat(20)}Sioux Falls` });
    expect(long.length).toBeLessThanOrEqual(MESSAGE_MAX);
    expect(long).toContain(link);
    expect(long).toContain("...");
    expect(/^[\x20-\x7e]*$/.test(long)).toBe(true);
    expect(() => composeHandoffMessage({ ...msg, companyName: "Roofing \u{1F3E0}" })).toThrow(/plain-text message/);
    expect(() => composeHandoffMessage({ ...msg, companyName: "X".repeat(400) })).toThrow(/longer than 320/);
  });

  it("spells typographic text a PDF prints in ASCII (review F11), and names the field it cannot carry", () => {
    expect(composeHandoffMessage({ ...msg, companyName: "DeYoung\u2019s \u201cBest\u201d Roofing \u2013 LLC\u2026" }).startsWith(`DeYoung's "Best" Roofing - LLC...:`)).toBe(true);
    expect(composeHandoffMessage({ ...msg, propertyLine: "12\u00bd Synthetic Ave, S\u00f8rensen Court" })).toContain("for 12 1/2 Synthetic Ave, Sorensen Court");
    const field = (over: Partial<typeof msg>) => {
      try {
        composeHandoffMessage({ ...msg, ...over });
        return "none";
      } catch (e) {
        return e instanceof MessageTextError ? e.field : "other";
      }
    };
    expect(field({ companyName: "Section \u00a7 Roofing" })).toBe("companyName");
    expect(field({ propertyLine: "1 Main St \u00a7 2" })).toBe("propertyLine");
    expect(field({ companyName: "X".repeat(400) })).toBe("length");
  });
});

describe("redactLink", () => {
  it("stores the message with the link replaced, so no token sits in any column", () => {
    const url = "https://rooftec.example.test/l#t=SECRETSECRET";
    expect(redactLink(`Here: ${url} (thanks) ${url}`, url)).toBe("Here: [link] (thanks) [link]");
    expect(() => redactLink("text", "")).toThrow(RangeError);
  });
});

describe("public link access (FX15-f)", () => {
  const live = { state: "live" as const, purpose: "review_and_sign" as const, closed: false };
  it("answers 404 for an unknown token, and revoked wins over expired", () => {
    expect(linkAccess({ ...live, state: "unknown", action: "read" })).toEqual({ ok: false, status: 404, code: "link_unavailable" });
    expect(linkAccess({ ...live, action: "read", closed: true })).toEqual({ ok: false, status: 410, code: "link_closed" });
  });

  it("opens a review_and_sign file or signature only after this link's consent", () => {
    expect(linkAccess({ ...live, action: "file", fileBound: true })).toEqual({ ok: false, status: 403, code: "consent_required" });
    expect(linkAccess({ ...live, action: "file", fileBound: true, consented: true })).toEqual({ ok: true });
    expect(linkAccess({ ...live, action: "sign", consented: true })).toEqual({ ok: true });
    expect(linkAccess({ ...live, action: "consent" })).toEqual({ ok: true });
    expect(linkAccess({ ...live, purpose: "documents", action: "file", fileBound: true })).toEqual({ ok: true });
    expect(linkAccess({ ...live, purpose: "documents", action: "consent" })).toEqual({ ok: false, status: 403, code: "wrong_purpose" });
  });

  it("closes on a superseded, voided, returned, declined or expired version, or a voided agreement", () => {
    const v = { purpose: "review_and_sign" as const, versionState: "approved" as const, superseded: false, validUntil: null, today: "2026-11-07", agreementState: "approved" as const, otherAccepted: false };
    expect(linkClosed(v)).toBe(false);
    expect(linkClosed({ ...v, superseded: true })).toBe(true);
    for (const versionState of ["voided", "returned", "declined", "draft"] as const) expect(linkClosed({ ...v, versionState })).toBe(true);
    expect(linkClosed({ ...v, validUntil: "2026-11-06" })).toBe(true);
    // The executed copy's documents link of an accepted version stays open after valid_until.
    expect(linkClosed({ ...v, purpose: "documents", versionState: "accepted", validUntil: "2026-11-06", agreementState: "executed" })).toBe(false);
  });

  // Review F13: an executed or cancelled agreement's signing link stayed live, offering consent and a typed name that
  // the database then refused as late_signature. A documents link (the quote, the executed copy) stays open.
  it("closes a review-and-sign link once its agreement is executed, cancelled or voided; a documents link stays open", () => {
    const v = { purpose: "review_and_sign" as const, versionState: "accepted" as const, superseded: false, validUntil: null, today: "2026-11-07", agreementState: "executed" as const, otherAccepted: false };
    expect(linkClosed(v)).toBe(true);
    expect(linkClosed({ ...v, agreementState: "cancelled" })).toBe(true);
    expect(linkClosed({ ...v, agreementState: "voided" })).toBe(true);
    expect(linkClosed({ ...v, versionState: "approved", agreementState: "approved" })).toBe(false);
    expect(linkClosed({ ...v, versionState: "issued", agreementState: "approved" })).toBe(false);
    for (const agreementState of ["executed", "cancelled"] as const) expect(linkClosed({ ...v, purpose: "documents", agreementState })).toBe(false);
    expect(linkClosed({ ...v, purpose: "documents", agreementState: "voided" })).toBe(true);
    for (const action of ["read", "file", "consent", "sign"] as const) {
      expect(linkAccess({ state: "live", purpose: "review_and_sign", action, closed: linkClosed(v), fileBound: true, consented: true })).toEqual({ ok: false, status: 410, code: "link_closed" });
    }
  });

  // F-A (Carson-delegated, 2026-11-07): once a version of the project is accepted, every other version's links close,
  // whatever their own state; a cancelled agreement on the accepted version does not reopen them.
  it("closes every link of another version once a version of the project is accepted; the accepted version's own stay open", () => {
    const v = { purpose: "review_and_sign" as const, versionState: "approved" as const, superseded: false, validUntil: null, today: "2026-11-07", agreementState: "approved" as const, otherAccepted: true };
    expect(linkClosed(v)).toBe(true);
    expect(linkClosed({ ...v, versionState: "issued" })).toBe(true);
    expect(linkClosed({ ...v, agreementState: null })).toBe(true);
    expect(linkClosed({ ...v, otherAccepted: false })).toBe(false);
    expect(linkClosed({ ...v, purpose: "documents", versionState: "accepted", agreementState: "executed", otherAccepted: false })).toBe(false);
    expect(linkAccess({ state: "live", purpose: "review_and_sign", action: "sign", closed: linkClosed(v), consented: true })).toEqual({ ok: false, status: 410, code: "link_closed" });
  });
});
