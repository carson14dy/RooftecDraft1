import { describe, expect, it } from "vitest";

import {
  activeLeadSources,
  checkLeadSourceLabel,
  DUPLICATE_RADIUS_METERS,
  isAddedLeadSourceKey,
  LEAD_SOURCES,
  mergeLeadSources,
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

describe("the company's lead-source list (owner-finish-lead-sources)", () => {
  it("reads exactly the built-ins when nothing is stored", () => {
    const list = mergeLeadSources([]);
    expect(list.map((e) => [e.key, e.label])).toEqual(Object.entries(LEAD_SOURCES));
    expect(list.every((e) => e.builtIn && !e.retired)).toBe(true);
  });
  it("lays a rename and a retirement over a built-in without moving it, and puts added sources after Other", () => {
    const list = mergeLeadSources([
      { key: "ad", label: "Advertising", retired: false },
      { key: "yard_sign", label: "Yard sign", retired: true },
      { key: "custom_0123456789ab", label: "Home show", retired: false },
    ]);
    expect(list.map((e) => e.key).slice(0, 13)).toEqual(Object.keys(LEAD_SOURCES));
    expect(list.find((e) => e.key === "ad")).toMatchObject({ label: "Advertising", builtIn: true, retired: false });
    expect(list.find((e) => e.key === "yard_sign")).toMatchObject({ label: "Yard sign", retired: true });
    expect(list.at(-1)).toEqual({ key: "custom_0123456789ab", label: "Home show", builtIn: false, retired: false });
    expect(activeLeadSources(list).some((e) => e.key === "yard_sign")).toBe(false);
  });
  it("knows an added key", () => {
    expect(isAddedLeadSourceKey("custom_0123456789ab")).toBe(true);
    for (const k of ["custom_xyz", "custom_0123456789A", "other", "custom_0123456789abc"]) expect(isAddedLeadSourceKey(k)).toBe(false);
  });
  it("checks a typed name: trimmed, 1 to 60 characters, not another source's name in any case", () => {
    const list = mergeLeadSources([]);
    expect(checkLeadSourceLabel("  Home show ", list)).toEqual({ ok: true, label: "Home show" });
    expect(checkLeadSourceLabel("   ", list)).toMatchObject({ ok: false });
    expect(checkLeadSourceLabel(undefined, list)).toMatchObject({ ok: false });
    expect(checkLeadSourceLabel("x".repeat(61), list)).toMatchObject({ ok: false });
    expect(checkLeadSourceLabel("x".repeat(60), list)).toMatchObject({ ok: true });
    expect(checkLeadSourceLabel("phone CALL", list)).toMatchObject({ ok: false, message: "That name is already in the list." });
    // Its own name is not a duplicate of itself (a rename that only changes the case).
    expect(checkLeadSourceLabel("phone call", list, "phone_call")).toEqual({ ok: true, label: "phone call" });
  });
});
