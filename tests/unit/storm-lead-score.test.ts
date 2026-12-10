// The storm walk list's score (A42a-2), ported from Storm Atlas's storm_leads.py:102-125: worked figures from the brief.
import { describe, expect, it } from "vitest";

import { CONSTANTS } from "../../packages/domain/src/constants.generated";
import { compareStormLeads, scoreStormLead, STORM_SCORE_WEIGHTS, type StormLeadInput } from "../../packages/domain/src/storm-lead-score";

const DAY = "2026-06-10";
const hail = (inches: number) => ({ inches, source: "reported" as const });
const input = (h: StormLeadInput["hail"], roof: StormLeadInput["roof"]): StormLeadInput => ({ stormDay: DAY, hail: h, roof });

describe("storm lead score", () => {
  it("reads its weights from the constants page", () => {
    expect(STORM_SCORE_WEIGHTS).toEqual({ pointsPerInch: 30, hailCap: 60, permitAfter: -40, recentYears: 5, recentPoints: -15, oldYears: 15, oldPoints: 15, noRecord: 10, tierA: 55, tierB: 40 });
    expect(CONSTANTS["CNV-9"].floor).toBe("55");
  });

  it("hail 1.25 in with a roof 16 years old: 38 + 15 = 53, tier B", () => {
    const s = scoreStormLead(input(hail(1.25), { kind: "permit", date: "2010-05-02" }));
    expect(s.parts.map((p) => p.points)).toEqual([38, 15]);
    expect(s.total).toBe(53);
    expect(s.tier).toBe("B");
    expect(s.parts[0]!.label).toContain("1.25");
  });

  it("hail 2 in with no Roof permit at a known address: 60 + 10 = 70, tier A", () => {
    const s = scoreStormLead(input(hail(2), { kind: "none" }));
    expect(s.total).toBe(70);
    expect(s.tier).toBe("A");
    expect(s.parts[1]!.label).toBe("no City roof record since 2015");
  });

  it("caps hail points at 60", () => {
    expect(scoreStormLead(input(hail(3.5), { kind: "none" })).parts[0]!.points).toBe(60);
  });

  it("a Roof permit after the storm: -40", () => {
    const s = scoreStormLead(input(hail(1.5), { kind: "permit", date: "2026-07-01" }));
    expect(s.parts[1]!.points).toBe(-40);
    expect(s.total).toBe(5);
    expect(s.tier).toBe("C");
  });

  it("roof age bands: 5 or fewer years -15, in between 0, 15 or more +15", () => {
    const pts = (date: string) => (scoreStormLead(input(hail(1), { kind: "permit", date })).parts[1]!.points);
    // Ages are calendar years, as Storm Atlas counts them (storm day's year minus the permit's year).
    expect(pts("2021-01-01")).toBe(-15);
    expect(pts("2021-12-31")).toBe(-15);
    expect(pts("2020-12-31")).toBe(0);
    expect(pts("2012-01-01")).toBe(0);
    expect(pts("2011-12-31")).toBe(15);
  });

  it("a wind-only building has an unknown score and no tier, never 0", () => {
    const s = scoreStormLead(input(null, { kind: "none" }));
    expect(s.total).toBeNull();
    expect(s.tier).toBeNull();
    expect(s.parts[0]!.points).toBeNull();
    expect(s.parts[1]!.points).toBe(10);
  });

  it("an unknown radar size is an unknown hail part", () => {
    expect(scoreStormLead(input({ inches: null, source: "radar" }, { kind: "none" })).total).toBeNull();
  });

  it("two parcels under a building: the roof part is unknown", () => {
    const s = scoreStormLead(input(hail(2), { kind: "unknown", why: "two parcels under the building" }));
    expect(s.total).toBeNull();
    expect(s.tier).toBeNull();
    expect(s.parts[0]!.points).toBe(60);
    expect(s.parts[1]).toEqual({ id: "roof", label: "roof record unknown: two parcels under the building", points: null });
  });

  it("orders by score, hail inches, address key, building id; unknown scores sort last", () => {
    const row = (building: string, total: number | null, inches: number | null, address: string | null) => ({ building, total, hailInches: inches, addressKey: address });
    const rows = [
      row("e", null, 2, "1 A ST"),
      row("d", 53, 1.25, "9 B ST"),
      row("c", 70, 2, "2 A ST"),
      row("b", 70, 2, "1 A ST"),
      row("a", 70, 2, "1 A ST"),
      row("f", 53, 1.5, "9 B ST"),
      row("g", null, null, null),
    ];
    expect([...rows].sort(compareStormLeads).map((r) => r.building)).toEqual(["a", "b", "c", "f", "d", "e", "g"]);
  });
});
