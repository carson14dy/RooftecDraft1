import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { LIEN_DAYS_UNSET, NO_WORK_DAY, type WorkDayRow, lastWorkDay, lienDeadline } from "../src/lien";
import { known, unknown } from "../src/unknown";

const row = (id: string, day: string, correctsId: string | null = null): WorkDayRow => ({ id, day, correctsId });

describe("lastWorkDay and lienDeadline (C11, contractor only)", () => {
  it("T14-LIEN-1: the latest uncorrected work day, plus CLK-9 days, inside the holiday table", () => {
    const rows = [row("w1", "2027-05-28"), row("w2", "2027-06-01"), row("w3", "2027-06-03", "w2")];
    const last = lastWorkDay(rows);
    expect(last).toEqual(known("2027-06-03"));
    expect(lienDeadline({ last, days: 120n, coversThrough: "2028-12-31" })).toEqual(known("2027-10-01"));
    const past = lienDeadline({ last, days: 120n, coversThrough: "2027-09-30" });
    expect(past.known).toBe(false);
    if (!past.known) expect(past.reason).toContain("CLK-5");
  });

  it("a correction can move the day earlier", () => {
    const last = lastWorkDay([row("w1", "2027-06-03"), row("w2", "2027-06-01", "w1")]);
    expect(last).toEqual(known("2027-06-01"));
    expect(lienDeadline({ last, days: 120n, coversThrough: "2028-12-31" })).toEqual(known("2027-09-29"));
  });

  it("a chain of corrections counts only the last link", () => {
    expect(lastWorkDay([row("w1", "2027-06-10"), row("w2", "2027-06-05", "w1"), row("w3", "2027-06-04", "w2")])).toEqual(known("2027-06-04"));
  });

  it("no rows is unknown, and the deadline passes it through", () => {
    const last = lastWorkDay([]);
    expect(last).toEqual(unknown(NO_WORK_DAY));
    expect(NO_WORK_DAY).toBe("no contractor work day recorded");
    expect(lienDeadline({ last, days: 120n, coversThrough: "2028-12-31" })).toEqual(last);
  });

  it("CLK-9 unset is unknown, never a default", () => {
    expect(lienDeadline({ last: known("2027-06-03"), days: null, coversThrough: "2028-12-31" })).toEqual(unknown(LIEN_DAYS_UNSET));
    expect(LIEN_DAYS_UNSET).toBe("lien deadline days not set (CLK-9)");
  });

  it("refuses bad input", () => {
    expect(() => lastWorkDay([row("w1", "2027-06-03", "nope")])).toThrow(TypeError);
    expect(() => lastWorkDay([row("w1", "2027-06-03"), row("w1", "2027-06-04")])).toThrow(TypeError);
    expect(() => lastWorkDay([row("w1", "June 3")])).toThrow(RangeError);
    expect(() => lienDeadline({ last: known("2027-06-03"), days: 0n, coversThrough: "2028-12-31" })).toThrow(RangeError);
  });

  it("never reads today", () => {
    expect(lienDeadline.length).toBe(1);
    expect(readFileSync(new URL("../src/lien.ts", import.meta.url), "utf8")).not.toMatch(/\bDate\b|\btoday\b|commenced/);
  });

  it("a deadline landing exactly on the last day of the holiday table is known", () => {
    expect(lienDeadline({ last: known("2027-06-03"), days: 120n, coversThrough: "2027-10-01" })).toEqual(known("2027-10-01"));
  });
});
