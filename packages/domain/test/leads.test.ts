import { describe, expect, it } from "vitest";

import {
  DUPLICATE_RADIUS_METERS,
  LEAD_SOURCES,
  nextActionProblems,
  normalizeAddress,
  normalizeEmail,
  normalizePhone,
  normalizeUnit,
} from "../src/server";

describe("lead sources (N18-2, LP1)", () => {
  it("include both LP1 values and Other", () => {
    expect(LEAD_SOURCES.city_permit_record).toBe("City permit record");
    expect(LEAD_SOURCES.neighbor_of_rooftec_job).toBe("Neighbor of a Rooftec job");
    expect(LEAD_SOURCES.other).toBe("Other");
  });
});

describe("duplicate matching (DUP-2)", () => {
  it("reads the 15 m radius from the constants page", () => {
    expect(DUPLICATE_RADIUS_METERS).toBe(15);
  });

  it("matches the same address however it is typed", () => {
    const a = normalizeAddress("1420 Example Avenue", "Sioux Falls");
    expect(a).toBe("1420 EXAMPLE AVE|SIOUX FALLS");
    expect(normalizeAddress("1420  example ave.", "sioux falls")).toBe(a);
    expect(normalizeAddress("1420 South Example Ave", null)).toBe("1420 S EXAMPLE AVE");
    expect(normalizeAddress("", "Sioux Falls")).toBeNull();
    expect(normalizeAddress(null)).toBeNull();
  });

  it("matches units with or without their designator", () => {
    expect(normalizeUnit("Apt 2")).toBe("2");
    expect(normalizeUnit("#2")).toBe("2");
    expect(normalizeUnit("unit 2b")).toBe("2B");
    expect(normalizeUnit("  ")).toBeNull();
  });

  it("matches phone numbers by their ten digits and emails in lower case", () => {
    expect(normalizePhone("(605) 555-0143")).toBe("6055550143");
    expect(normalizePhone("+1 605 555 0143")).toBe("6055550143");
    expect(normalizePhone("555-0143")).toBeNull();
    expect(normalizeEmail(" Dana@Example.ORG ")).toBe("dana@example.org");
    expect(normalizeEmail("not an email")).toBeNull();
  });
});

describe("accountability (A18)", () => {
  it("needs a person, a next action and a due date", () => {
    expect(nextActionProblems({ accountableUserId: "u", nextAction: "Call back", nextActionDue: "2026-11-09" })).toEqual([]);
    expect(nextActionProblems({})).toEqual(["accountable person", "next action", "due date"]);
    expect(nextActionProblems({ accountableUserId: "u", nextAction: "  ", nextActionDue: "Nov 9" })).toEqual(["next action", "due date"]);
  });
});
