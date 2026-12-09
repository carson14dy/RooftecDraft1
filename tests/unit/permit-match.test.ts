import {
  addressMatches, ADDRESS_NO_MATCH, cityStatusToState, hasPermitSource, inCityExtent, judgeCandidate, OUTSIDE_EXTENT, PARCEL_MISMATCH, permitDifferences, PERMIT_STATES, statusBehind, streetAskWord, streetNameWord,
} from "@rooftec/domain";
import { describe, expect, it } from "vitest";

// A15d: the pure rules of the permit lookup. Every address and number is invented.

describe("the address match", () => {
  it("matches by the normalized street: case, punctuation, Avenue and AVE, North and N", () => {
    expect(addressMatches("410 Synthetic Ave", "410 SYNTHETIC AVENUE")).toBe(true);
    expect(addressMatches("410 North Example St.", "410 N EXAMPLE ST")).toBe(true);
    expect(addressMatches("410 Synthetic Ave", "410 Synthetic Ave Apt 2")).toBe(true);
  });
  it("refuses another number, another street, a street that only starts alike and a blank", () => {
    expect(addressMatches("410 Synthetic Ave", "411 Synthetic Ave")).toBe(false);
    expect(addressMatches("410 Synthetic Ave", "410 Synthetic Aveson St")).toBe(false);
    expect(addressMatches("41 Synthetic Ave", "410 Synthetic Ave")).toBe(false);
    expect(addressMatches("410 Synthetic Ave", null)).toBe(false);
    expect(addressMatches(null, "410 Synthetic Ave")).toBe(false);
    expect(addressMatches("", "")).toBe(false);
  });
});

describe("the City's status words and the six signed states", () => {
  it("maps only the words the repo records: Issued to Pulled and Finaled to Completed", () => {
    expect(cityStatusToState("Issued")).toBe("pulled");
    expect(cityStatusToState("Finaled")).toBe("completed");
    expect(cityStatusToState(" finaled ")).toBe("completed");
    for (const s of ["pulled", "completed"]) expect(PERMIT_STATES).toContain(s);
  });
  it("every other word maps to null, so it is entered by hand: a guessed word must not pass readiness line 4 or the close gate", () => {
    for (const w of ["Closed", "Active", "Expired", "Final", "Completed", "Applied", "In Review", "Inspection Scheduled", "Cancelled", "Withdrawn", "Void", "Denied", "Posted", "Drafted", "", "  ", "Something New", null]) {
      expect(cityStatusToState(w), String(w)).toBeNull();
    }
  });
});

describe("the City's extent and the City's limits", () => {
  it("a point inside is true, outside is false, none is unknown", () => {
    expect(inCityExtent({ lat: 43.55, lon: -96.7 })).toBe(true);
    expect(inCityExtent({ lat: 0, lon: 0 })).toBe(false);
    expect(inCityExtent({ lat: 44.9, lon: -93.2 })).toBe(false);
    expect(inCityExtent(null)).toBeNull();
    expect(inCityExtent({ lat: Number.NaN, lon: -96.7 })).toBeNull();
  });
  it("only a Sioux Falls, South Dakota address has a permit source", () => {
    expect(hasPermitSource({ city: "Sioux Falls", state: "SD" })).toBe(true);
    expect(hasPermitSource({ city: "Brandon", state: "SD" })).toBe(false);
    expect(hasPermitSource({ city: "Sioux Falls", state: "IA" })).toBe(false);
    expect(hasPermitSource({ city: null, state: null })).toBe(false);
  });
});

describe("judging one result", () => {
  const base = { jobAddress: "410 Synthetic Ave", permitAddress: "410 Synthetic Ave", permitPoint: { lat: 43.55, lon: -96.7 }, parcel: "same" as const, status: "Issued" };
  it("a match on the address and the parcel is usable and clean", () => {
    expect(judgeCandidate(base)).toEqual({ usable: true, refusal: null, flags: [] });
  });
  it("another address is refused with 'Address does not match'", () => {
    expect(judgeCandidate({ ...base, permitAddress: "999 Elsewhere Ave" })).toMatchObject({ usable: false, refusal: ADDRESS_NO_MATCH });
  });
  it("a point outside the City's extent is flagged and never matched, even at the right address", () => {
    expect(judgeCandidate({ ...base, permitPoint: { lat: 0, lon: 0 } })).toEqual({ usable: false, refusal: OUTSIDE_EXTENT, flags: [OUTSIDE_EXTENT] });
  });
  it("a point on another parcel is a mismatch; a parcel that cannot be checked is flagged and still usable", () => {
    expect(judgeCandidate({ ...base, parcel: "different" })).toMatchObject({ usable: false, refusal: PARCEL_MISMATCH });
    expect(PARCEL_MISMATCH).toBe("This permit is on another parcel than the job.");
    const unchecked = judgeCandidate({ ...base, parcel: "unknown" });
    expect(unchecked.usable).toBe(true);
    expect(unchecked.flags.join(" ")).toMatch(/Parcel not checked/);
  });
  it("a status that is no signed state cannot be saved", () => {
    expect(judgeCandidate({ ...base, status: "Cancelled" })).toMatchObject({ usable: false });
  });
});

describe("what a result would change", () => {
  const saved = { permitNumber: "SYN-1", status: "applied", appliedOn: "2027-01-02", issuedOn: null, finaledOn: null };
  it("lists each field that differs and holds a value; a blank City value changes nothing", () => {
    expect(permitDifferences(saved, { permitNumber: "SYN-1", status: "pulled", appliedOn: "2027-01-02", issuedOn: "2027-01-09", finaledOn: null })).toEqual([
      { field: "status", from: "applied", to: "pulled" },
      { field: "issuedOn", from: null, to: "2027-01-09" },
    ]);
    expect(permitDifferences(saved, { ...saved })).toEqual([]);
    expect(permitDifferences(saved, { ...saved, appliedOn: null })).toEqual([]);
  });
});

describe("the street's name word", () => {
  it("skips the house number, the direction and the suffix", () => {
    expect(streetNameWord("460 South Synthetic Avenue")).toBe("SYNTHETIC");
    expect(streetNameWord("461 S. Synthetic Ave")).toBe("SYNTHETIC");
    expect(streetNameWord("12 N 12th St")).toBe("12TH");
    expect(streetNameWord("462 Ñandu Ave")).toBe("ÑANDU");
    expect(streetNameWord("5 Ave")).toBeNull();
    expect(streetNameWord(null)).toBeNull();
  });
});

describe("a lookup never moves a permit backwards", () => {
  it("a status behind the saved one is no change; one ahead is", () => {
    expect(statusBehind("completed", "pulled")).toBe(true);
    expect(statusBehind("posted", "pulled")).toBe(true);
    expect(statusBehind("inspection_scheduled", "pulled")).toBe(true);
    expect(statusBehind("applied", "pulled")).toBe(false);
    expect(statusBehind(null, "pulled")).toBe(false);
    const saved = { permitNumber: "SYN-1", status: "completed", appliedOn: null, issuedOn: null, finaledOn: null };
    expect(permitDifferences(saved, { ...saved, status: "pulled", issuedOn: "2027-01-01" })).toEqual([{ field: "issuedOn", from: null, to: "2027-01-01" }]);
    expect(permitDifferences({ ...saved, status: "pulled" }, { ...saved, status: "completed" })).toEqual([{ field: "status", from: "pulled", to: "completed" }]);
  });
});

describe("the word the City is asked for", () => {
  it("is the name word, or else the raw word before the suffix, even one letter long", () => {
    expect(streetAskWord("460 South Synthetic Avenue")).toBe("SYNTHETIC");
    expect(streetAskWord("1200 S West Ave")).toBe("WEST");
    expect(streetAskWord("5 Circle Dr")).toBe("CIRCLE");
    expect(streetAskWord("12 S K Ave")).toBe("K");
    expect(streetAskWord("9 W Way")).toBe("W");
    expect(streetAskWord("100 N Ave")).toBe("N");
    expect(streetAskWord("5 Ave")).toBeNull();
    expect(streetAskWord(null)).toBeNull();
  });
});
