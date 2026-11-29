import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  LIEN_DAYS_READING,
  LIEN_DAYS_UNSET,
  NO_LIEN_DATES,
  NO_MATERIAL_DELIVERY,
  NO_WORK_DAY,
  type MaterialDayKind,
  type MaterialDayRow,
  type WorkDayKind,
  type WorkDayRow,
  lastMaterialDay,
  lastWorkDay,
  lienDeadline,
  lienLastDay,
} from "../src/lien";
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
    expect(LIEN_DAYS_UNSET).toBe("lien days not yet accepted in Settings (CLK-9)");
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

// A10 (plan 1.4f, Carson 2026-11-17): the later of the last work day and the last material delivery.
const wd = (id: string, day: string, kind: WorkDayKind = "work", correctsId: string | null = null): WorkDayRow => ({ id, day, correctsId, kind });
const md = (id: string, day: string, kind: MaterialDayKind = "delivery", correctsId: string | null = null): MaterialDayRow => ({ id, day, correctsId, kind });
const reading = (work: readonly WorkDayRow[], material: readonly MaterialDayRow[], days: bigint | null = 120n, completedOn: string | null = null) => {
  const { last, basis } = lienLastDay({ work: lastWorkDay(work, completedOn), material: lastMaterialDay(material, completedOn) });
  return { basis, deadline: lienDeadline({ last, days, coversThrough: "2028-12-31" }) };
};

describe("the lien reader counts the later of the last work day and the last material delivery (1.4f)", () => {
  it("T14-LIEN-1 stays 2027-06-03 to 2027-10-01 with no material delivery recorded", () => {
    expect(reading([wd("w1", "2027-06-03")], [])).toEqual({ basis: "work_day", deadline: known("2027-10-01") });
  });

  it("a later material delivery moves the date and says it was the date used", () => {
    expect(reading([wd("w1", "2027-06-03")], [md("m1", "2027-06-10")])).toEqual({ basis: "material_delivery", deadline: known("2027-10-08") });
  });

  it("an earlier material delivery does not move it; the same day reads both", () => {
    expect(reading([wd("w1", "2027-06-03")], [md("m1", "2027-05-20")])).toEqual({ basis: "work_day", deadline: known("2027-10-01") });
    expect(reading([wd("w1", "2027-06-03")], [md("m1", "2027-06-03")]).basis).toBe("both");
  });

  it("a return, a credit and a pick-up never move it", () => {
    for (const kind of ["return", "credit", "pickup"] as const) {
      expect(reading([wd("w1", "2027-06-03")], [md("m1", "2027-06-20", kind)]), kind).toEqual({ basis: "work_day", deadline: known("2027-10-01") });
    }
    expect(lastMaterialDay([md("m1", "2027-06-20", "return")])).toEqual(unknown(NO_MATERIAL_DELIVERY));
  });

  it("a callback and a warranty visit never move it", () => {
    for (const kind of ["callback", "warranty_visit"] as const) {
      expect(reading([wd("w1", "2027-06-03"), wd("w2", "2027-08-15", kind)], []), kind).toEqual({ basis: "work_day", deadline: known("2027-10-01") });
    }
    expect(lastWorkDay([wd("w1", "2027-08-15", "callback")])).toEqual(unknown(NO_WORK_DAY));
  });

  it("with only one date recorded it counts from that one", () => {
    expect(reading([], [md("m1", "2027-06-10")])).toEqual({ basis: "material_delivery", deadline: known("2027-10-08") });
    expect(reading([wd("w1", "2027-06-03")], []).basis).toBe("work_day");
  });

  it("with neither date recorded the deadline is unknown, never a date", () => {
    const r = reading([], []);
    expect(r.basis).toBeNull();
    expect(r.deadline).toEqual(unknown(NO_LIEN_DATES));
    expect(NO_LIEN_DATES).toBe("no work day or material delivery recorded");
    // Only a callback and a return recorded: still neither date.
    expect(reading([wd("w1", "2027-08-15", "callback")], [md("m1", "2027-06-20", "return")]).deadline).toEqual(unknown(NO_LIEN_DATES));
  });

  it("while the 120 days are not accepted the deadline is unknown, whatever the dates", () => {
    expect(reading([wd("w1", "2027-06-03")], [md("m1", "2027-06-10")], null).deadline).toEqual(unknown(LIEN_DAYS_UNSET));
    expect(LIEN_DAYS_READING).toBe(120n);
  });

  it("only days up to physical completion count", () => {
    expect(reading([wd("w1", "2027-06-03")], [md("m1", "2027-06-25")], 120n, "2027-06-10")).toEqual({ basis: "work_day", deadline: known("2027-10-01") });
    expect(reading([wd("w1", "2027-06-03")], [md("m1", "2027-06-10")], 120n, "2027-06-10").basis).toBe("material_delivery");
  });

  it("a correction replaces a delivery day, and bad rows are refused", () => {
    expect(lastMaterialDay([md("m1", "2027-06-20"), md("m2", "2027-06-08", "delivery", "m1")])).toEqual(known("2027-06-08"));
    expect(() => lastMaterialDay([md("m1", "2027-06-20", "delivery", "nope")])).toThrow(TypeError);
    expect(() => lastMaterialDay([md("m1", "June 20")])).toThrow(RangeError);
    expect(() => lastWorkDay([wd("w1", "2027-06-03")], "soon")).toThrow(RangeError);
  });
});
