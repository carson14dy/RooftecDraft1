import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ClockPanel } from "../../app/components/agreement/ClockPanel";
import { HoldActions } from "../../app/components/agreement/HoldActions";
import { type AgreementView, agreementFinding, zonedToIso } from "../../app/components/agreement/view";
import type { VersionHeader } from "../../app/components/quote/view";

// T13 review, clock screens: F24 (CLK-5 holiday-table gap wording), F30 (zonedToIso gap and repeated hour), F49 (no
// constant built into the screens). Synthetic data only.

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

const version = { id: "v1", number: 1, state: "issued", validUntil: { known: false, reason: "unset (CLK-10)" } } as unknown as VersionHeader;

function executed(over: Partial<AgreementView> = {}): AgreementView {
  return {
    id: "a1", versionId: "v1", versionNumber: 1, version, state: "executed", shown: "executed", revision: 3, paperOfRecord: "rooftec_pdf", ownerCheck: null, warnings: [],
    rulesPack: { version: "0.1", counsel: "pending counsel", sha256: "c".repeat(64), current: true, line: "Rules pack v0.1 - pending counsel" },
    timeZone: "America/Chicago",
    hashes: { quote: "a".repeat(64), contract: "b".repeat(64), notice: "d".repeat(64) },
    documents: [], approved: null, signers: [], signatures: [], oralNotice: null,
    executed: { at: "Friday, December 29, 2028, 5:00 p.m. CST", by: "u0", name: "Synthetic Owner" },
    clocks: {
      started: true,
      sd: { kind: "sd_signing", startsAt: "x", startLocalDay: "2028-12-29", ends: { known: true, text: "Monday, January 1, 2029, 5:00 p.m. CST" }, dueLocalDay: "2029-01-01", rule: { elapsedHours: "72" }, label: "pending counsel" },
      ftc: { kind: "ftc", startsAt: "x", startLocalDay: "2028-12-29", ends: { known: false, reason: "a cancellation window is unknown (CLK-5 holiday table)" }, dueLocalDay: null, rule: { businessDays: "3" }, label: "pending counsel" },
      hold: { kind: "hold", startsAt: "x", startLocalDay: "2028-12-29", ends: { known: false, reason: "a cancellation window is unknown (CLK-5 holiday table)" }, dueLocalDay: null, rule: {}, label: "pending counsel" },
      refund: null,
      insurerDenial: "Insurance jobs only; not recorded (S26)",
    },
    hold: { status: "held", reasons: ["holiday_table_gap"], reasonText: [], canOverride: false, released: null },
    executeCheck: { ok: true }, cancellation: null, voided: null,
    ...over,
  } as AgreementView;
}

describe("F24 holiday-table gap (S31-V11)", () => {
  const a = executed();
  const t = text(renderToStaticMarkup(createElement(ClockPanel, { agreement: a, packLine: "Rules pack v0.1 - pending counsel" })));
  it("the clock panel says the window cannot be computed, not CLK-6, and promises no override", () => {
    expect(t).toContain("A cancellation window cannot be computed: the rules pack's holiday table (CLK-5) does not cover these dates, so the release time is unknown and no override is possible until a newer rules pack covers them - pending counsel.");
    expect(t).not.toContain("Mail grace is not set (CLK-6), so the release time is unknown");
    expect(t).not.toContain("override after both windows end");
  });
  it("the hold panel says no override", () => {
    const h = text(renderToStaticMarkup(createElement(HoldActions, { agreement: a, gateReasons: [], canManage: true, onDone: () => {}, onConflict: () => {} })));
    expect(h).toContain("No override: a cancellation window is unknown (CLK-5 holiday table).");
    expect(h).not.toContain("An override waits until both cancellation windows have ended");
  });
  it("the finding keeps constant IDs in capitals", () => {
    const f = agreementFinding({ agreement: a, eligibleVersions: [] }).text;
    expect(f).toContain("(CLK-5)");
    expect(f).not.toContain("(clk-5)");
    const s24 = agreementFinding({ agreement: executed({ hold: { status: "held", reasons: ["oral_notice_missing", "acknowledgment_missing"], reasonText: [], canOverride: false, released: null } }), eligibleVersions: [] }).text;
    expect(s24).toContain("(S24)");
    expect(s24).not.toContain("(s24)");
    expect(s24).toContain("held: oral notice");
  });
});

describe("F30 zonedToIso", () => {
  const z = "America/Chicago";
  it("refuses a time in the spring-forward gap", () => {
    expect(() => zonedToIso("2027-03-14T02:30", z)).toThrow("That time does not exist in Central time on this day (clocks spring forward); enter the actual time.");
    expect(() => zonedToIso("2027-03-14T02:30", "America/New_York")).toThrow("in this time zone");
  });
  it("refuses the repeated hour unless told which", () => {
    expect(() => zonedToIso("2026-11-01T01:30", z)).toThrow(/happens twice/);
    expect(zonedToIso("2026-11-01T01:30", z, "earlier")).toBe("2026-11-01T06:30:00.000Z");
    expect(zonedToIso("2026-11-01T01:30", z, "later")).toBe("2026-11-01T07:30:00.000Z");
  });
  it("keeps every ordinary time exact", () => {
    expect(zonedToIso("2026-11-01T02:00", z)).toBe("2026-11-01T08:00:00.000Z");
    expect(zonedToIso("2026-11-01T00:30", z)).toBe("2026-11-01T05:30:00.000Z");
    expect(zonedToIso("2026-11-01T23:59", z)).toBe("2026-11-02T05:59:00.000Z");
    expect(zonedToIso("2027-03-14T00:00", z)).toBe("2027-03-14T06:00:00.000Z");
    expect(zonedToIso("2027-03-14T03:30", z)).toBe("2027-03-14T08:30:00.000Z");
    expect(zonedToIso("2027-03-14T23:59", z)).toBe("2027-03-15T04:59:00.000Z");
    expect(zonedToIso("2027-05-28T17:00", z)).toBe("2027-05-28T22:00:00.000Z");
  });
});

describe("F49 no constant built into the screens", () => {
  it("missing rule slices read unknown with the ID", () => {
    const a = executed();
    const c = a.clocks as Extract<NonNullable<AgreementView["clocks"]>, { started: true }>;
    a.clocks = { ...c, sd: { ...c.sd!, rule: {} }, ftc: { ...c.ftc!, rule: {} } };
    const t = text(renderToStaticMarkup(createElement(ClockPanel, { agreement: a, packLine: "Rules pack v0.1 - pending counsel" })));
    expect(t).toContain("unknown (CLK-3)");
    expect(t).toContain("unknown (CLK-4)");
    expect(t).not.toMatch(/72 elapsed|3 business days/);
  });
  it("the zone comes from the agreement, or CLK-1 when there is none", () => {
    const t = text(renderToStaticMarkup(createElement(ClockPanel, { agreement: executed({ timeZone: "America/Denver" }), packLine: "Rules pack v0.1 - pending counsel" })));
    expect(t).toContain("Times are local time (America/Denver).");
    expect(t).not.toContain("Central");
    const none = text(renderToStaticMarkup(createElement(ClockPanel, { agreement: null, packLine: "Rules pack v0.1 - pending counsel" })));
    expect(none).toContain("Times are in the company's time zone (CLK-1).");
  });
  it("no screen source holds a CLK value or the 50 MB literal", () => {
    const files: string[] = [];
    const walk = (d: string) => {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.tsx?$/.test(n)) files.push(p);
      }
    };
    walk("app/components/agreement");
    walk("app/routes");
    for (const f of files) {
      const s = readFileSync(f, "utf8");
      expect(s, f).not.toMatch(/CLK-3[^\n]{0,40}\b72\b/);
      expect(s, f).not.toMatch(/CLK-4[^\n]{0,40}\?\?\s*"3"/);
      expect(s, f).not.toContain("50_000_000");
      expect(s, f).not.toContain("America/Chicago).");
    }
  });
});
