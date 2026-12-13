import { type AgreementShown, type DeliveryStatus, type ExecuteCode, type HoldReason, SUPPRESS_REASONS } from "@rooftec/domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  type AgreementPageData,
  type AgreementView,
  agreementFinding,
  EXECUTE_TEXT,
  holdReasonText,
  SHOWN_TEXT,
  STATUS_TEXT,
  SUPPRESS_TEXT,
  statusText,
  walkedDayText,
  zonedToIso,
} from "../../app/components/agreement/view";
import type { VersionHeader } from "../../app/components/quote/view";

// The Agreement screen's words and parts (T13): every reason code the server sends has its text; an unset constant
// reads "unknown" with its ID and never a made-up time or $0.00; "Order materials" and the Owner override stay disabled
// with their reasons until the server allows them; a simulated signature is labelled and never counts. A typed time is
// read in Central time (CLK-1), never the browser's zone. Synthetic data only; the S31-V1 vector's server strings.

const HOLD_REASONS: HoldReason[] = ["no_executed_agreement", "windows_open", "held_until", "mail_grace_unset", "oral_notice_missing", "acknowledgment_missing", "holiday_table_gap", "cancelled"];
const EXECUTE_CODES: ExecuteCode[] = ["signature_missing", "simulated_only", "document_mismatch", "superseded", "version_closed", "validity_unknown", "expired", "not_approved"];
const SHOWN: AgreementShown[] = ["approved", "sent", "partially_signed", "executed", "cancelled", "voided", "superseded"];
const STATUSES: DeliveryStatus[] = ["draft", "queued", "handed", "sent", "failed", "suppressed"];

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const version = { id: "v1", number: 1, state: "issued", validUntil: { known: false, reason: "unset (CLK-10)" } } as unknown as VersionHeader;

/** S31-V1 as the server sends it: executed Friday 2027-05-28 at 5:00 p.m. CDT, Memorial Day skipped, CLK-6 unset. */
function executed(over: Partial<AgreementView> = {}): AgreementView {
  return {
    id: "a1",
    versionId: "v1",
    versionNumber: 1,
    version,
    state: "executed",
    shown: "executed",
    revision: 3,
    paperOfRecord: "rooftec_pdf",
    ownerCheck: null,
    warnings: ["owner_check_missing"],
    rulesPack: { version: "0.1", counsel: "pending counsel", sha256: "c".repeat(64), current: true, line: "Rules pack v0.1 - pending counsel" },
    timeZone: "America/Chicago",
    hashes: { quote: "a".repeat(64), contract: "b".repeat(64), notice: "d".repeat(64) },
    documents: [],
    approved: { by: "u0", name: "Synthetic Owner", at: "Thursday, May 27, 2027, 9:00 a.m. CDT" },
    signers: [{ projectContactId: "pc1", contactId: "c1", name: "Pat Example", relationship: "owner", position: 1, delivered: true, signed: true, simulatedOnly: false, acknowledged: true }],
    signatures: [],
    oralNotice: { at: "Friday, May 28, 2027, 4:00 p.m. CDT", by: "u0", name: "Synthetic Owner", script: "pending counsel" },
    executed: { at: "Friday, May 28, 2027, 5:00 p.m. CDT", by: "u0", name: "Synthetic Owner" },
    clocks: {
      started: true,
      sd: { kind: "sd_signing", startsAt: "Friday, May 28, 2027, 5:00 p.m. CDT", startLocalDay: "2027-05-28", ends: { known: true, text: "Monday, May 31, 2027, 5:00 p.m. CDT" }, dueLocalDay: "2027-05-31", rule: { elapsedHours: "72" }, label: "pending counsel" },
      ftc: {
        kind: "ftc",
        startsAt: "Friday, May 28, 2027, 5:00 p.m. CDT",
        startLocalDay: "2027-05-28",
        ends: { known: true, text: "Thursday, June 3, 2027, 12:00 a.m. CDT" },
        dueLocalDay: "2027-06-02",
        rule: {
          businessDays: "3",
          days: [
            { day: "2027-05-29", kind: "business", n: "1" },
            { day: "2027-05-30", kind: "sunday", n: null },
            { day: "2027-05-31", kind: "holiday", n: null },
            { day: "2027-06-01", kind: "business", n: "2" },
            { day: "2027-06-02", kind: "business", n: "3" },
          ],
        },
        label: "pending counsel",
      },
      hold: { kind: "hold", startsAt: "Friday, May 28, 2027, 5:00 p.m. CDT", startLocalDay: "2027-05-28", ends: { known: false, reason: "mail grace is not set (CLK-6)" }, dueLocalDay: null, rule: {}, label: "pending counsel" },
      refund: null,
      insurerDenial: "Insurance jobs only; not recorded (S26)",
    },
    hold: { status: "held", reasons: ["windows_open", "mail_grace_unset"], reasonText: [], canOverride: false, released: null },
    executeCheck: { ok: true },
    cancellation: null,
    voided: null,
    ...over,
  };
}

describe("every code the server sends has its words", () => {
  it("each hold reason, naming the constant an unknown waits on", () => {
    for (const r of HOLD_REASONS) expect(holdReasonText(r, executed()).length, r).toBeGreaterThan(10);
    expect(holdReasonText("mail_grace_unset", null)).toContain("(CLK-6)");
    expect(holdReasonText("holiday_table_gap", null)).toContain("(CLK-5)");
    expect(holdReasonText("windows_open", executed())).toBe("Cancellation windows open: SD until Monday, May 31, 2027, 5:00 p.m. CDT; FTC until midnight ending Wednesday, June 2, 2027");
  });

  it("each execute code; CLK-10 and simulated signatures are named", () => {
    for (const c of EXECUTE_CODES) expect(EXECUTE_TEXT[c].length, c).toBeGreaterThan(10);
    expect(EXECUTE_TEXT.validity_unknown).toBe("Price-hold days are unset (CLK-10), so nothing can execute yet.");
    expect(EXECUTE_TEXT.simulated_only).toContain("Simulated signatures never execute");
  });

  it("each suppression reason, shown state and delivery status", () => {
    for (const r of SUPPRESS_REASONS) expect(SUPPRESS_TEXT[r]?.length, r).toBeGreaterThan(5);
    for (const s of SHOWN) expect(SHOWN_TEXT[s]).toBeTruthy();
    for (const s of STATUSES) expect(STATUS_TEXT[s]).toBeTruthy();
    expect(STATUS_TEXT.handed).toBe("Handed - awaiting confirmation");
    expect(statusText({ status: "suppressed", suppressedReason: "no_erecords_consent" })).toBe("Suppressed: no e-records consent for this channel (N18-7)");
  });

  it("each walked day; an observed holiday is pending counsel", () => {
    expect(walkedDayText({ kind: "business", n: "2" })).toBe("Day 2");
    expect(walkedDayText({ kind: "sunday", n: null })).toBe("Sunday: skipped");
    expect(walkedDayText({ kind: "holiday", n: null })).toBe("Holiday: skipped");
    expect(walkedDayText({ kind: "observed_holiday", n: null })).toBe("Observed holiday: skipped (pending counsel)");
  });
});

describe("the leading finding", () => {
  it("says why orders are held, from the server's reasons", () => {
    expect(agreementFinding({ agreement: executed(), eligibleVersions: [] })).toEqual({
      text: "Executed Friday, May 28, 2027, 5:00 p.m. CDT. Orders are held: the cancellation windows are open.",
      tone: "warn",
    });
    const after = executed({ hold: { status: "held", reasons: ["mail_grace_unset"], reasonText: [], canOverride: true, released: null } });
    expect(agreementFinding({ agreement: after, eligibleVersions: [] }).text).toBe(
      "Executed Friday, May 28, 2027, 5:00 p.m. CDT. Orders are held: mail grace is not set (CLK-6), so the release time is unknown.",
    );
    expect(agreementFinding({ agreement: null, eligibleVersions: [{ id: "v1", number: 1, state: "approved", documentSha256: null, validUntil: { known: false, reason: "unset (CLK-10)" } }] }).text).toBe(
      "No agreement yet. Orders are held: no executed agreement.",
    );
  });
});

describe("times typed on the screen are Central time (CLK-1)", () => {
  it("reads a wall time in America/Chicago whatever the browser's zone, across DST", () => {
    expect(zonedToIso("2027-05-28T17:00", "America/Chicago")).toBe("2027-05-28T22:00:00.000Z");
    expect(zonedToIso("2027-01-15T17:00:30", "America/Chicago")).toBe("2027-01-15T23:00:30.000Z");
    expect(zonedToIso("2026-11-01T00:30", "America/Chicago")).toBe("2026-11-01T05:30:00.000Z");
    expect(() => zonedToIso("", "America/Chicago")).toThrow("Enter the day and time.");
  });
});
