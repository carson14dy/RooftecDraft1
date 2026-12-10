import {
  distinctParcels, drawerStormDayWords, type DrawerStormDay, hailInches, HISTORY_UNVERIFIED, historyMessage, historyState, isStormDay, mailingLine, occupiedWords, NO_CITY_RECORD, OWNER_UNKNOWN,
  ownerSection, pinDistanceWords, roofAgeLine, ROOF_AGE_NO_PERMIT, STORM_EMPTY, stormCoverageLine, stormDaysInRange,
} from "@rooftec/domain";
import { describe, expect, it } from "vitest";

// A41 T3: the drawer's pure rules, on worked values. Every name is invented.

const day = (d: string, over: Partial<DrawerStormDay> = {}): DrawerStormDay => ({ day: d, hail: 1, wind: 0, tornado: 0, largestHailIn: 1.25, hailSizeUnknown: 0, preliminary: false, ...over });

describe("History states", () => {
  it("counts distinct parcels: the same key twice is one, a null key is its own", () => {
    expect(distinctParcels([])).toBe(0);
    expect(distinctParcels([{ parcelId: "SYN-P1", objectId: 1 }, { parcelId: "SYN-P1", objectId: 2 }])).toBe(1);
    expect(distinctParcels([{ parcelId: "SYN-P1", objectId: 1 }, { parcelId: "SYN-P2", objectId: 2 }])).toBe(2);
    expect(distinctParcels([{ parcelId: null, objectId: 1 }, { parcelId: null, objectId: 2 }])).toBe(2);
  });
  it("is unverified with no single parcel or no address, never 'no City record'", () => {
    expect(historyState({ parcels: 0, addressKnown: true, permits: 0 })).toBe("unverified");
    expect(historyState({ parcels: 2, addressKnown: true, permits: 3 })).toBe("unverified");
    expect(historyState({ parcels: 1, addressKnown: false, permits: 0 })).toBe("unverified");
    expect(historyMessage("unverified")).toBe("City records unverified for this building");
    expect(HISTORY_UNVERIFIED).toBe("City records unverified for this building");
  });
  it("reads 'no City record since 2015' only for a known address with no permit; the list otherwise", () => {
    expect(historyState({ parcels: 1, addressKnown: true, permits: 0 })).toBe("no_record");
    expect(historyMessage("no_record")).toBe(NO_CITY_RECORD);
    expect(NO_CITY_RECORD).toBe("no City record since 2015");
    expect(NO_CITY_RECORD).not.toMatch(/no work/i);
    expect(historyState({ parcels: 1, addressKnown: true, permits: 2 })).toBe("permits");
    expect(historyMessage("permits")).toBeNull();
  });
});

describe("the owner line by tier", () => {
  const facts = { names: ["SYNTHETIC OWNER ONE", "SYNTHETIC OWNER TWO"], occupied: "Owner occupied" as const, mailing: { line: "9 Example Mailing Rd", city: "Samplecity", state: "ZZ", zip: "00000-0000" } };
  it("gives the site tier nothing at all", () => expect(ownerSection("site", 1, facts)).toBeNull());
  it("gives the owner tier names and the occupied line, no mailing key", () => {
    const s = ownerSection("owner", 1, facts)!;
    expect(s.line).toBe("Owner on record: SYNTHETIC OWNER ONE, SYNTHETIC OWNER TWO");
    expect(s.occupiedLine).toBe("Owner occupied");
    expect("mailingLine" in s).toBe(false);
  });
  it("gives the private tier the mailing address too", () => {
    expect(ownerSection("private", 1, facts)!.mailingLine).toBe("Mailing address: 9 Example Mailing Rd, Samplecity, ZZ 00000-0000");
  });
  it("is unknown, never a guess, with no parcel or several", () => {
    for (const n of [0, 2]) {
      const s = ownerSection("private", n, facts)!;
      expect(s.line).toBe(OWNER_UNKNOWN);
      expect(s.occupiedLine).toBeNull();
      expect(s.mailingLine).toBe("Mailing address: unknown");
    }
    expect(ownerSection("owner", 1, { names: [], occupied: null })!.line).toBe(OWNER_UNKNOWN);
  });
  it("shows no occupied line when the City's status is blank", () => {
    expect(ownerSection("owner", 1, { names: ["SYNTHETIC OWNER ONE"], occupied: null })!.occupiedLine).toBeNull();
    expect(mailingLine(null)).toBe("Mailing address: unknown");
    expect(mailingLine({ line: null, city: null, state: null, zip: null })).toBe("Mailing address: unknown");
  });
});

describe("the roof-age line is always inferred", () => {
  it("names its source in the three ways", () => {
    expect(roofAgeLine({ roofYear: 2014, ageYears: 12, basis: "roof permit" })).toBe("Roof age (inferred from City permits): 2014, 12 years, from a re-shingle permit");
    expect(roofAgeLine({ roofYear: 2016, ageYears: 10, basis: "marked roof-related permit" })).toContain("from a reviewed repair permit");
    expect(roofAgeLine({ roofYear: 2003, ageYears: 23, basis: "new home" })).toContain("original roof, built 2003");
  });
  it("keeps 'inferred' and a reason when unknown, and never says zero", () => {
    const l = roofAgeLine(null);
    expect(l).toContain("inferred");
    expect(l).toContain(ROOF_AGE_NO_PERMIT);
    expect(l).toContain("unknown");
    expect(roofAgeLine(null, "not checked")).toMatch(/inferred.*unknown, not checked/);
  });
});

describe("the pin distance (W17)", () => {
  it("is metres or unknown, never zero for a missing value", () => {
    expect(pinDistanceWords(12.4)).toBe("12 m from the nearest building outline");
    expect(pinDistanceWords(0)).toBe("0 m from the nearest building outline");
    expect(pinDistanceWords(null)).toBe("unknown");
    expect(pinDistanceWords(Number.NaN)).toBe("unknown");
  });
});

describe("the storm days (W15)", () => {
  const all = [day("2020-06-01"), day("2024-07-04", { largestHailIn: null, hailSizeUnknown: 2, hail: 2 }), day("2022-05-20", { hail: 0, wind: 3, largestHailIn: null }), day("2026-08-01", { preliminary: true })];
  it("keeps the days inside the range, newest first", () => {
    expect(stormDaysInRange(all, "2022-01-01", "2025-01-01").map((d) => d.day)).toEqual(["2024-07-04", "2022-05-20"]);
    expect(stormDaysInRange(all, "2022-05-20", "2022-05-20").map((d) => d.day)).toEqual(["2022-05-20"]);
    expect(stormDaysInRange(all, null, null).map((d) => d.day)).toEqual(["2026-08-01", "2024-07-04", "2022-05-20", "2020-06-01"]);
    expect(stormDaysInRange(all, "2030-01-01", null)).toEqual([]);
  });
  it("writes the coverage line, and says unknown when the tables are empty", () => {
    expect(stormCoverageLine("2015-01-01", "2026-12-08")).toBe("Storm records from 2015-01-01 to 2026-12-08");
    expect(stormCoverageLine(null, null)).toBe("Storm records: coverage unknown");
    expect(STORM_EMPTY).toBe("no matching storm observations in the available records");
    expect(STORM_EMPTY).not.toMatch(/^no storms/);
  });
  it("keeps an unknown hail size unknown", () => {
    expect(drawerStormDayWords(all[1]!)).toBe("2024-07-04: hail 2 (size unknown)");
    expect(drawerStormDayWords(all[0]!)).toBe("2020-06-01: hail 1 (largest 1.25 in)");
    expect(drawerStormDayWords(all[2]!)).toBe("2022-05-20: wind 3");
    expect(drawerStormDayWords(all[3]!)).toContain("(preliminary)");
    expect(drawerStormDayWords(day("2021-01-01", { hail: 3, largestHailIn: 1, hailSizeUnknown: 1 }))).toBe("2021-01-01: hail 3 (largest 1 in, 1 without a size)");
  });
});

describe("A41 review fixes: dates, hail sizes, occupied", () => {
  it("a storm day is a real calendar date: a day that Date.parse rolls over is refused", () => {
    for (const ok of ["2026-02-28", "2024-02-29", "2025-12-31"]) expect(isStormDay(ok), ok).toBe(true);
    for (const bad of ["2026-02-31", "2025-02-29", "2026-04-31", "2026-13-01", "2026-00-10", "2026-1-01", "yesterday", "", 20260101, null]) expect(isStormDay(bad), String(bad)).toBe(false);
  });
  it("reads a hail size as a decimal or a simple fraction of an inch; anything else is unset, never a wrong number", () => {
    const cases: Array<[string, number | null]> = [
      ["1.5 inches", 1.5], ["1.75 in", 1.75], ["2", 2], ["3/4 in", 0.75], ["3/4", 0.75], ["1 1/4", 1.25], ["1 1/4 inches", 1.25], ["1/2\"", 0.5], ["  1.0  ", 1],
      ["0", null], ["0/4", null], ["3/0", null], ["-1", null], ["abc", null], ["", null], ["1.5 cm", null], ["3/4 mm", null], ["1/2/3", null], ["1,5", null], ["1.5 in hail", null],
    ];
    for (const [text, want] of cases) expect(hailInches(text), text).toBe(want);
    expect(hailInches(null)).toBeNull();
    expect(hailInches(undefined)).toBeNull();
  });
  it("the City's occupied status reads yes, no or unknown: an unfamiliar word is never 'Not owner occupied'", () => {
    expect(occupiedWords("Owner Occupied")).toBe("Owner occupied");
    expect(occupiedWords("Yes")).toBe("Owner occupied");
    expect(occupiedWords("Not Owner Occupied")).toBe("Not owner occupied");
    expect(occupiedWords("No")).toBe("Not owner occupied");
    expect(occupiedWords("Non-owner occupied")).toBe("Not owner occupied");
    for (const odd of ["", "  ", null, undefined, "Unknown", "Pending", "Vacant", "N/A"]) expect(occupiedWords(odd), String(odd)).toBeNull();
  });
});
