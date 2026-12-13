import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { zonedToIso } from "../../app/components/agreement/view";

// T13 review, clock screens: F30 (zonedToIso gap and repeated hour), F49 (no constant built into the screens). Synthetic data only.
// A33d2: F24 and the two F49 wording checks held the old ClockPanel and HoldActions; they are in tests/unit/a33d-agreement-bag.test.ts.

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
    walk("app/pages/project/agreement");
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
