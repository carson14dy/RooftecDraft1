import { describe, expect, it } from "vitest";

import { cityStatusToState, isCompletedWork, roofAge, type RoofAgeRow } from "@rooftec/domain";

// Areas 6, Missoula open item 6 (Carson, 2026-12-15: recommended answer approved). The Missoula statuses the app reads are exactly "Issued" and
// "Finaled", as A60e built: the job's permit lookup maps Issued to Pulled and Finaled to Completed, and roof age counts only Finaled (completed
// work). "Final" and every other word are refused: no state, never completed work, no roof age. "Exactly" is the word itself, with letter case and
// spaces around it ignored. No behaviour changes here; this pins it. Synthetic rows only.
const row = (status: string, over: Partial<RoofAgeRow> = {}): RoofAgeRow => ({
  permitNumber: "SYN-1", status, tag: "Roof", marked: false, newHome: false, finalizedMs: Date.UTC(2021, 5, 1, 18), issuedMs: Date.UTC(2021, 4, 1, 18), timeZone: "America/Denver", ...over,
});

describe("Missoula permit statuses (open item 6, closed 2026-12-15)", () => {
  it("the lookup maps exactly Issued and Finaled, and refuses Final and the layer's other words", () => {
    expect(cityStatusToState("Issued")).toBe("pulled");
    expect(cityStatusToState("Finaled")).toBe("completed");
    expect(cityStatusToState("  FINALED ")).toBe("completed");
    for (const w of ["Final", "Closed", "Inspections Complete", "Complete", "Finalized", "Approved", "Issued - Final", ""]) expect(cityStatusToState(w), w).toBeNull();
  });

  it("only Finaled is completed work; Issued and Final are not", () => {
    expect(isCompletedWork("Finaled")).toBe(true);
    expect(isCompletedWork("Issued")).toBe(false);
    expect(isCompletedWork("Final")).toBe(false);
    expect(isCompletedWork("Closed")).toBe(false);
  });

  it("roof age counts a Finaled Roof row in Mountain time, and stays unknown for Final or Issued", () => {
    const age = roofAge([row("Finaled")], 2026);
    expect(age.known && age.value.value.roofYear).toBe(2021);
    expect(roofAge([row("Final")], 2026).known).toBe(false);
    expect(roofAge([row("Issued")], 2026).known).toBe(false);
  });
});
