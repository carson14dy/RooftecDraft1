import { describe, expect, it } from "vitest";

import {
  RULES_NOT_SET_NO_STATE,
  RULES_NO_AREA,
  RULE_SET_UNKNOWN_CLOCK,
  noticesRequired,
  US_ZONE_ABBREVIATIONS,
  formatLocalTime,
  rulesNotInVersionReason,
  rulesNotSetReason,
  ruleSetFor,
  usStateName,
  type IsoDay,
  type LocalTime,
  localTimeText,
} from "../src";

const base = { ruleSetKey: null, projectHasArea: false, areaState: null, companyHasAreas: false };

describe("US zone abbreviations (A60c, CLK-2)", () => {
  it("prints Mountain time, including both DST edges", () => {
    expect(formatLocalTime("2027-03-14", "01:59", "MST")).toBe("Sunday, March 14, 2027, 1:59 a.m. MST");
    expect(formatLocalTime("2027-03-14", "03:00", "MDT")).toBe("Sunday, March 14, 2027, 3:00 a.m. MDT");
    expect(formatLocalTime("2027-11-07", "01:30", "MDT")).toBe("Sunday, November 7, 2027, 1:30 a.m. MDT");
    expect(formatLocalTime("2027-11-07", "01:30", "MST")).toBe("Sunday, November 7, 2027, 1:30 a.m. MST");
    const t: LocalTime = { day: "2027-11-07" as IsoDay, hhmm: "13:30", zone: "MST" };
    expect(localTimeText(t)).toBe("Sunday, November 7, 2027, 1:30 p.m. MST");
  });
  it("accepts every US abbreviation", () => {
    expect(US_ZONE_ABBREVIATIONS).toHaveLength(11);
    for (const z of US_ZONE_ABBREVIATIONS) expect(formatLocalTime("2027-05-31", "17:00", z)).toBe(`Monday, May 31, 2027, 5:00 p.m. ${z}`);
  });
  it("refuses non-US zones and offsets", () => {
    for (const z of ["GMT", "UTC", "Z", "CET", "+03", "-05", "", "cst"]) expect(() => formatLocalTime("2027-05-31", "17:00", z as "CDT")).toThrow(/never/);
    expect(() => formatLocalTime("2027-05-31", "17:00", "GMT" as "CDT")).toThrow(/CLK-2/);
  });
  it("keeps CST and CDT text as before", () => {
    expect(formatLocalTime("2027-05-31", "17:00", "CDT")).toBe("Monday, May 31, 2027, 5:00 p.m. CDT");
    expect(formatLocalTime("2026-11-05", "12:05", "CST")).toBe("Thursday, November 5, 2026, 12:05 p.m. CST");
  });
});

describe("ruleSetFor (A60c)", () => {
  it("keeps the signed pack for a company with no areas", () => {
    expect(ruleSetFor(base)).toEqual({ known: true, value: "SD" });
  });
  it("is SD for an area whose key is SD", () => {
    expect(ruleSetFor({ ...base, projectHasArea: true, companyHasAreas: true, ruleSetKey: "SD", areaState: "SD" })).toEqual({ known: true, value: "SD" });
  });
  it("reads the pin first: a pinned SD is SD with or without an area, another key is never SD", () => {
    expect(ruleSetFor({ ...base, ruleSetKey: "SD", companyHasAreas: true })).toEqual({ known: true, value: "SD" });
    expect(ruleSetFor({ ...base, ruleSetKey: "SD", companyHasAreas: false })).toEqual({ known: true, value: "SD" });
    expect(ruleSetFor({ ...base, ruleSetKey: "MT", companyHasAreas: true })).toEqual({ known: false, reason: rulesNotInVersionReason("MT") });
    expect(ruleSetFor({ ...base, ruleSetKey: "MT", companyHasAreas: false })).toEqual({ known: false, reason: rulesNotInVersionReason("MT") });
  });
  it("is unknown, in words, when an area has no key", () => {
    const r = ruleSetFor({ ...base, projectHasArea: true, companyHasAreas: true, areaState: "MT" });
    expect(r).toEqual({ known: false, reason: "Montana rules not set yet" });
    expect(r).toEqual({ known: false, reason: rulesNotSetReason("Montana") });
    expect(ruleSetFor({ ...base, projectHasArea: true, companyHasAreas: true })).toEqual({ known: false, reason: RULES_NOT_SET_NO_STATE });
    expect(ruleSetFor({ ...base, projectHasArea: true, companyHasAreas: true, areaState: "ZZ" })).toEqual({ known: false, reason: RULES_NOT_SET_NO_STATE });
  });
  it("is unknown when a company has areas and the job has none", () => {
    expect(ruleSetFor({ ...base, companyHasAreas: true })).toEqual({ known: false, reason: RULES_NO_AREA });
    expect(RULES_NO_AREA).toBe("This job has no area yet, so its rules are unknown");
  });
  it("never returns SD for another key", () => {
    for (const key of ["MT", "sd", "", "SD ", "ND"]) {
      const r = ruleSetFor({ ...base, projectHasArea: true, companyHasAreas: true, ruleSetKey: key, areaState: "SD" });
      expect(r).toEqual({ known: false, reason: rulesNotInVersionReason(key) });
    }
    expect(rulesNotInVersionReason("MT")).toBe("The MT rules are not in this version of Rooftec");
  });
  it("names the 50 states and DC", () => {
    expect(usStateName("MT")).toBe("Montana");
    expect(usStateName("DC")).toBe("District of Columbia");
    expect(usStateName("XX")).toBeNull();
    expect(usStateName(null)).toBeNull();
    expect(usStateName("constructor")).toBeNull();
  });
});

describe("an agreement frozen unknown (legal 1, migration 340)", () => {
  it("never requires the South Dakota storm notice, whatever the answers; South Dakota is as before", () => {
    for (const [storm, insurance] of [[true, true], [true, null], [null, null], [false, false]] as const) {
      expect(noticesRequired({ storm, insurance, ruleSet: "unknown" })).toEqual({ kinds: ["door_to_door_notice"], stormBecause: null });
    }
    expect(noticesRequired({ storm: true, insurance: false, ruleSet: "SD" })).toEqual({ kinds: ["door_to_door_notice", "storm_notice"], stormBecause: "storm" });
    expect(noticesRequired({ storm: null, insurance: null })).toEqual({ kinds: ["door_to_door_notice", "storm_notice"], stormBecause: "unknown" });
  });
  it("names its two unknown clock rows with fixed reasons, which the database checks exactly", () => {
    expect(RULE_SET_UNKNOWN_CLOCK).toEqual({
      sdSigning: "the state cancellation window is not set (state rules unknown)",
      hold: "the state cancellation window is not set, so the release time is unknown",
    });
  });
});
