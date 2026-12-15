import { beforeEach, describe, expect, it, vi } from "vitest";

import { currentAreaZone, loadAreas, resetAreas } from "../../app/shell/current-area";

import { outlookValid, reportAria, reportLine, reportTime, reportWhen } from "../../app/map/storm-day";

// A60e: the storm display times take an optional IANA zone; with none they are Sioux Falls' (America/Chicago), as before.
const INSTANT = "2025-07-10T05:42:00Z"; // 12:42 am CDT, 11:42 pm MDT the evening before
const report = { kind: "hail", magnitude: 1.25, occurredAt: INSTANT, place: "4 WSW Town", county: "Some County" } as never;

describe("storm-day display zones", () => {
  it("defaults to America/Chicago, byte for byte", () => {
    expect(reportTime(INSTANT)).toBe("12:42 am");
    expect(reportTime(INSTANT, "America/Chicago")).toBe("12:42 am");
    expect(reportWhen(report)).toBe(reportWhen(report, "America/Chicago"));
    expect(reportWhen(report)).toMatch(/^Thu Jul 10, 12:42 am$/);
    expect(reportLine(report)).toBe(reportLine(report, undefined, "America/Chicago"));
    expect(reportAria(report)).toBe(reportAria(report, { zone: "America/Chicago" }));
    const o = { valid: "2025-07-09T13:00:00Z", expires: "2025-07-10T12:00:00Z" };
    expect(outlookValid(o)).toBe("forecast, valid Wed Jul 9, 2025, 8:00 am to Thu Jul 10, 2025, 7:00 am");
    expect(outlookValid(o)).toBe(outlookValid(o, "America/Chicago"));
  });

  it("a Denver area prints Mountain time, on the day before", () => {
    expect(reportTime(INSTANT, "America/Denver")).toBe("11:42 pm");
    expect(reportWhen(report, "America/Denver")).toBe("Wed Jul 9, 11:42 pm");
    expect(reportAria(report, { zone: "America/Denver" })).toContain("Wed Jul 9, 11:42 pm");
    expect(outlookValid({ valid: "2025-07-09T13:00:00Z", expires: "2025-07-10T12:00:00Z" }, "America/Denver")).toBe(
      "forecast, valid Wed Jul 9, 2025, 7:00 am to Thu Jul 10, 2025, 6:00 am",
    );
  });
});

describe("the current area's zone", () => {
  beforeEach(() => resetAreas());
  const answer = (timeZone?: string) =>
    vi.fn().mockResolvedValue({ ok: true, json: async () => ({ areas: [{ id: "m", name: "Missoula, MT", state: "MT", timeZone, centre: { lon: -114, lat: 46.9 }, zoom: 11, isDefault: true }] }) }) as unknown as typeof fetch;
  it("is undefined with no area, so the default (Chicago) applies", () => {
    expect(currentAreaZone()).toBeUndefined();
  });
  it("is the area's zone once loaded, and undefined when the area gives none", async () => {
    await loadAreas(answer("America/Denver"));
    expect(currentAreaZone()).toBe("America/Denver");
    resetAreas();
    await loadAreas(answer(undefined));
    expect(currentAreaZone()).toBeUndefined();
  });
});
