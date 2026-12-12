import { type AgreementShown, type DeliveryStatus, type ExecuteCode, type HoldReason, SUPPRESS_REASONS } from "@rooftec/domain";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PrepareForm, previewMissingText } from "../../app/components/agreement/PrepareForm";
import { CancellationForm } from "../../app/components/agreement/CancellationForm";
import { ClockPanel } from "../../app/components/agreement/ClockPanel";
import { HoldActions } from "../../app/components/agreement/HoldActions";
import { SignersPanel } from "../../app/components/agreement/SignersPanel";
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

describe("the paperwork clock (S31-V1)", () => {
  const html = renderToStaticMarkup(createElement(ClockPanel, { agreement: executed(), packLine: "Rules pack v0.1 - pending counsel" }));
  const t = text(html);

  it("shows the server's times and the walk, with Memorial Day skipped", () => {
    expect(t).toContain("Rules pack v0.1, pending counsel");
    expect(t).toContain("Ends Monday, May 31, 2027, 5:00 p.m. CDT");
    expect(t).toContain("Last window end: midnight ending Wednesday, June 2, 2027");
    expect(t).toContain("Sat May 29: Day 1");
    expect(t).toContain("Sun May 30: Sunday: skipped");
    expect(t).toContain("Mon May 31: Holiday: skipped");
    expect(t).toContain("Wed Jun 2: Day 3");
    expect(t).toContain("Insurance jobs only; not recorded (S26)");
  });

  it("reads the release as unknown with CLK-6, never a made-up time or $0.00", () => {
    expect(t).toContain("Release: unknown - mail grace is not set (CLK-6)");
    expect(t).not.toMatch(/\$0\.00|GMT|UTC/);
  });

  it("before execution, says the windows start then", () => {
    const before = text(renderToStaticMarkup(createElement(ClockPanel, { agreement: null, packLine: "Rules pack v0.1 - pending counsel" })));
    expect(before).toContain("Windows start when the agreement is executed");
  });
});

describe("the order hold", () => {
  const render = (a: AgreementView | null, canManage = true) =>
    renderToStaticMarkup(createElement(HoldActions, { agreement: a, gateReasons: a ? [] : ["no_executed_agreement"], canManage, onDone: () => {}, onConflict: () => {} }));

  it("keeps Order materials disabled with every reason while held; the override waits for both windows", () => {
    const html = render(executed());
    expect(html).toMatch(/data-testid="order-materials"[^>]*aria-disabled="true"|aria-disabled="true"[^>]*data-testid="order-materials"/);
    const t = text(html);
    expect(t).toContain("Cancellation windows open: SD until");
    expect(t).toContain("Mail grace is not set (CLK-6), so the release time is unknown");
    expect(t).toContain("An override waits until both cancellation windows have ended.");
    expect(html).toMatch(/aria-disabled="true"[^>]*data-testid="override-submit"/);
  });

  it("offers the override once the server allows it, labelled pending counsel; Order materials stays disabled", () => {
    const html = render(executed({ hold: { status: "held", reasons: ["mail_grace_unset"], reasonText: [], canOverride: true, released: null } }));
    expect(html).not.toMatch(/aria-disabled="true"[^>]*data-testid="override-submit"/);
    expect(html).toMatch(/aria-disabled="true"[^>]*data-testid="order-materials"/);
    expect(text(html)).toContain("It never shortens a window - pending counsel.");
  });

  it("with no executed agreement, says so; an Estimator reads the reasons and gets no override", () => {
    expect(text(render(null))).toContain("No executed agreement");
    const est = text(render(executed({ hold: { status: "held", reasons: ["mail_grace_unset"], reasonText: [], canOverride: true, released: null } }), false));
    expect(est).toContain("Owner/Admin releases the hold.");
  });
});

describe("signers", () => {
  it("labels a simulated signature and never counts it", () => {
    const a = executed({
      state: "approved",
      shown: "sent",
      signers: [{ projectContactId: "pc1", contactId: "c1", name: "Pat Example", relationship: "tenant", position: 1, delivered: true, signed: false, simulatedOnly: true, acknowledged: false }],
      signatures: [
        {
          id: "g1",
          projectContactId: "pc1",
          method: "signing_page",
          mode: "simulated",
          counts: false,
          note: "Simulated: never signs the agreement",
          signedAt: "Saturday, November 7, 2026, 9:00 a.m. CST",
          acknowledgedAt: null,
          typedName: "Pat Example",
          returnedFileSha256: null,
          acknowledgmentFileSha256: null,
          contractSha256: "b".repeat(64),
          noticeSha256: "d".repeat(64),
        },
      ],
    });
    const t = text(renderToStaticMarkup(createElement(SignersPanel, { agreement: a, canManage: true, onDone: () => {}, onConflict: () => {} })));
    expect(t).toContain("Simulated Signing page");
    expect(t).toContain("Simulated: never signs the agreement");
    expect(t).toContain("Not signed: only a simulated signature");
    expect(t).toContain("Tenant (not an owner)");
    expect(t).toContain("Record Pat Example's signed return");
  });
});

describe("a cancelled agreement", () => {
  it("shows the refund day pending counsel, restocking with no amount, and orders blocked for good", () => {
    const a = executed({
      state: "cancelled",
      shown: "cancelled",
      hold: { status: "cancelled", reasons: ["cancelled"], reasonText: [], canOverride: false, released: null },
      cancellation: {
        customerSentAt: "Monday, May 31, 2027, 9:00 a.m. CDT",
        receivedAt: "Tuesday, June 1, 2027, 10:00 a.m. CDT",
        method: "mail",
        note: null,
        refundDueBy: { known: true, day: "2027-06-12", text: "June 12, 2027" },
        refundLabel: "pending counsel",
        restocking: "amount not set - pending counsel",
        timeliness: [
          { window: "sd_signing", known: true, withinWindow: true, label: "pending counsel" },
          { window: "ftc", known: true, withinWindow: true, label: "pending counsel" },
        ],
        orders: "Orders permanently blocked",
        by: "u0",
        name: "Synthetic Owner",
        at: "Tuesday, June 1, 2027, 10:05 a.m. CDT",
      },
    });
    const t = text(renderToStaticMarkup(createElement(CancellationForm, { agreement: a, canManage: true, onDone: () => {}, onConflict: () => {} })));
    expect(t).toContain("Refund due by June 12, 2027 - pending counsel (CLK-8)");
    expect(t).toContain("Restocking: amount not set - pending counsel");
    expect(t).toContain("Orders permanently blocked");
    expect(t).toContain("SD window: sent within the window - pending counsel");
    expect(t).not.toMatch(/\$0\.00/);
    const hold = text(renderToStaticMarkup(createElement(HoldActions, { agreement: a, gateReasons: [], canManage: true, onDone: () => {}, onConflict: () => {} })));
    expect(hold).toContain("Cancelled by the customer");
  });
});

// A33b1: the prepare form warns before submit when the notice's required company phone is not set, and names what a preview found missing.
describe("PrepareForm: the company phone", () => {
  const page = (notSet: string[]): AgreementPageData => ({
    project: { id: "p", addressLine: null, unit: null, city: null },
    can: { manage: true, send: false, payment: false },
    rulesPack: { version: "0.1", counsel: "pending counsel", line: "Rules pack v0.1 - pending counsel", sha256: "0".repeat(64) },
    company: {
      companyPhone: notSet.includes("companyPhone") ? "not set" : "605-555-0100",
      legalName: "Synthetic Roofing LLC",
      legalAddress: "200 Example St, Sioux Falls, SD 57104",
      cityLicenseNo: "CL-1234",
      exciseLicenseNo: "EX-5678",
      notSet,
      timeZone: "America/Chicago",
      timeZoneMatches: true,
    },
    eligibleVersions: [{ id: "v", number: 1, state: "approved", documentSha256: "a".repeat(64), validUntil: { state: "unknown" } as never }],
    contacts: [{ projectContactId: "c", contactId: "k", role: "owner", name: "Pat Example", points: [], eRecords: { sms: null, email: null } }],
    members: [],
    today: "2026-12-12",
    agreement: null,
    history: [],
    orderGate: { allowed: false, releaseAt: "no executed agreement", reasons: ["no_executed_agreement"] },
    payments: null,
  });
  const html = (notSet: string[]) => renderToStaticMarkup(createElement(PrepareForm, { page: page(notSet), onDone: () => {} }));

  it("blocks with 'Company phone: not set' when the phone is missing, and not otherwise", () => {
    expect(html(["companyPhone"])).toContain("Company phone: not set");
    expect(html([])).not.toContain("Company phone: not set");
  });

  it("names each value a preview found missing", () => {
    expect(previewMissingText(["company_phone"])).toBe("Not set, so the notice cannot be prepared yet: Company phone.");
  });
});
