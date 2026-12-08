import { describe, expect, it } from "vitest";

import { businessMinutesBetween as bm, DEFAULT_BUSINESS_HOURS as H, validWeekHours } from "@rooftec/domain";

const Z = "America/Chicago";
const at = (s: string) => new Date(s);

describe("business minutes (A19)", () => {
  it("counts inside one day", () => {
    // Tue 2026-12-08 10:00 to 12:30 Central (UTC-6)
    expect(bm(at("2026-12-08T16:00:00Z"), at("2026-12-08T18:30:00Z"), H, Z)).toBe(150);
  });
  it("after hours counts from the next opening", () => {
    // Tue 18:00 Central to Wed 09:00 Central: only Wed 08:00-09:00
    expect(bm(at("2026-12-09T00:00:00Z"), at("2026-12-09T15:00:00Z"), H, Z)).toBe(60);
  });
  it("a weekend counts nothing", () => {
    // Fri 17:00 to Mon 08:00 Central
    expect(bm(at("2026-12-11T23:00:00Z"), at("2026-12-14T14:00:00Z"), H, Z)).toBe(0);
  });
  it("spans days: Mon 16:00 to Wed 09:00 Central is 60 + 540 + 60", () => {
    expect(bm(at("2026-12-07T22:00:00Z"), at("2026-12-09T15:00:00Z"), H, Z)).toBe(660);
  });
  it("is 0 when to is not after from", () => {
    expect(bm(at("2026-12-08T16:00:00Z"), at("2026-12-08T16:00:00Z"), H, Z)).toBe(0);
  });
  it("handles the spring DST change (2026-03-08): Fri 17:00 CST to Mon 09:00 CDT is 60 minutes", () => {
    expect(bm(at("2026-03-06T23:00:00Z"), at("2026-03-09T14:00:00Z"), H, Z)).toBe(60);
  });
  it("handles the fall DST change (2026-11-01): Fri 16:00 CDT to Mon 09:00 CST is 120 minutes", () => {
    expect(bm(at("2026-10-30T21:00:00Z"), at("2026-11-02T15:00:00Z"), H, Z)).toBe(120);
  });
  it("a day whose open hours straddle the change keeps real elapsed time", () => {
    const night = [{ open: "00:00", close: "06:00" }, null, null, null, null, null, null] as const;
    // Sun 2026-03-08 00:00 CST to 06:00 CDT is 5 real hours
    expect(bm(at("2026-03-08T06:00:00Z"), at("2026-03-08T11:00:00Z"), night, Z)).toBe(300);
  });
  it("an unknown zone throws, never answers 0", () => {
    expect(() => bm(at("2026-12-08T16:00:00Z"), at("2026-12-08T18:00:00Z"), H, "Nowhere/Land")).toThrow();
  });
  it("validates a week", () => {
    expect(validWeekHours(H)).toBe(true);
    expect(validWeekHours([...H].slice(1))).toBe(false);
    expect(validWeekHours([{ open: "17:00", close: "08:00" }, null, null, null, null, null, null])).toBe(false);
  });
});
