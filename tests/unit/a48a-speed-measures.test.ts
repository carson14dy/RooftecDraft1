import { describe, expect, it } from "vitest";

import { areaDifference, captureToDurable, medianMinutes, medianOfTimers, wallClockTimer } from "../../packages/domain/src/reports";

// A48a part 3: the W1 speed measures' pure helpers. Synthetic values only.
const d = (s: string) => new Date(s);
const NR = { recorded: false, label: "not recorded" };

describe("medianMinutes", () => {
  it("is the middle value, the mean of the two middle values for an even count, and null for none", () => {
    expect(medianMinutes([])).toBeNull();
    expect(medianMinutes([7])).toBe(7);
    expect(medianMinutes([9, 1, 5])).toBe(5);
    expect(medianMinutes([10, 2, 4, 8])).toBe(6);
    expect(medianMinutes([1, 2])).toBe(1.5);
  });
});

describe("medianOfTimers", () => {
  it("uses recorded timers only and counts the jobs that fed it", () => {
    const t = [wallClockTimer(d("2026-03-02T10:00:00Z"), d("2026-03-02T10:04:00Z")), NR, wallClockTimer(d("2026-03-02T10:00:00Z"), d("2026-03-02T10:10:00Z")), wallClockTimer(d("2026-03-02T11:00:00Z"), d("2026-03-02T10:00:00Z"))] as never[];
    expect(medianOfTimers(t)).toEqual({ recorded: true, minutes: 7, jobs: 2 });
  });
  it("is not recorded, never 0, when no job has the timer", () => {
    expect(medianOfTimers([])).toEqual(NR);
    expect(medianOfTimers([NR as never])).toEqual(NR);
  });
  it("keeps a recorded 0 minutes as 0", () => {
    expect(medianOfTimers([{ recorded: true, minutes: 0 }])).toEqual({ recorded: true, minutes: 0, jobs: 1 });
  });
});

describe("captureToDurable", () => {
  it("takes the median of usable photos, and counts pending and clock-skewed ones without using them as minutes", () => {
    const r = captureToDurable([
      { capturedAt: d("2026-03-02T10:00:00Z"), durableAt: d("2026-03-02T10:02:00Z") },
      { capturedAt: d("2026-03-02T10:00:00Z"), durableAt: d("2026-03-02T10:10:30Z") },
      { capturedAt: d("2026-03-02T10:00:00Z"), durableAt: null },
      { capturedAt: d("2026-03-02T10:05:00Z"), durableAt: d("2026-03-02T10:00:00Z") },
    ]);
    expect(r).toEqual({ recorded: true, photos: 2, medianMinutes: 6, pending: 1, clockSkewed: 1 });
  });
  it("is not recorded when no photo is usable, still counting pending and skewed", () => {
    expect(captureToDurable([])).toEqual({ ...NR, photos: 0, pending: 0, clockSkewed: 0 });
    expect(captureToDurable([{ capturedAt: d("2026-03-02T10:00:00Z"), durableAt: null }])).toEqual({ ...NR, photos: 0, pending: 1, clockSkewed: 0 });
    expect(captureToDurable([{ capturedAt: d("2026-03-02T10:05:00Z"), durableAt: d("2026-03-02T10:00:00Z") }])).toEqual({ ...NR, photos: 0, pending: 0, clockSkewed: 1 });
  });
  it("keeps a photo that went durable the same minute as 0 minutes, usable", () => {
    expect(captureToDurable([{ capturedAt: d("2026-03-02T10:00:00Z"), durableAt: d("2026-03-02T10:00:20Z") }])).toMatchObject({ recorded: true, photos: 1, medianMinutes: 0 });
  });
});

describe("areaDifference", () => {
  it("gives measured minus draft in square feet and percent of draft, only when both are known", () => {
    expect(areaDifference("2200.00", "2310.00")).toEqual({ differenceSqFt: "110.00", differencePercent: "5.0" });
    expect(areaDifference("2200.00", "2090.00")).toEqual({ differenceSqFt: "-110.00", differencePercent: "-5.0" });
    expect(areaDifference("3.00", "4.00")).toEqual({ differenceSqFt: "1.00", differencePercent: "33.3" });
    expect(areaDifference("2200.00", "2200.00")).toEqual({ differenceSqFt: "0.00", differencePercent: "0.0" });
  });
  it("leaves unknown unknown", () => {
    expect(areaDifference(null, "2200.00")).toEqual({ differenceSqFt: null, differencePercent: null });
    expect(areaDifference("2200.00", null)).toEqual({ differenceSqFt: null, differencePercent: null });
    expect(areaDifference("0.00", "10.00")).toEqual({ differenceSqFt: "10.00", differencePercent: null });
  });
});
