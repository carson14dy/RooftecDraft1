import { describe, expect, it } from "vitest";

import { cityStatusToState, finalizedMsIn, isCompletedWork, isCompletedWorkIn, MISSOULA_PERMIT_REGION, permitDefaultByAddress, permitDefaultForJob, roofAge, tagPermitIn, type RoofAgeRow } from "@rooftec/domain";
import { type PermitDb, permitView, roofAgeOf } from "../../server/city-routes";

// Areas 6b (Carson, 2026-12-15: recommended answers approved, relayed by the coordinator). This replaces the areas 6 "Finaled only" line.
// - A City of Missoula row counts toward roof age at exactly "Final" (the City's word) or "Finaled"; "Issued" is read but never sets roof age;
//   every other word is refused. Its day is RecordStatusDate and a "Roofing" row tags Roof (choices made for Carson, the A60d recommendation).
// - Sioux Falls rows keep their rules: "Finaled" only, tagged from the work class or description, dated by the stored finalize date.
// - The job permit lookup's state words do not change: "Final" maps to no state there.
// - A new job in the Missoula area with a Montana address starts at Required Yes; Sioux Falls and other jobs keep their address default.
// Synthetic rows only.
const MSO = MISSOULA_PERMIT_REGION;
const SF = "us-sd-sioux-falls";
const JUNE_2021 = Date.UTC(2021, 5, 1, 18);

/** A stored row as the store keeps a City of Missoula permit (server/public-sources.ts mapMissoulaPermit): no work class, no description, no issue or finalize date. */
const msoRow = (status: string, over: Partial<PermitDb> = {}): PermitDb => ({
  object_id: "1", permit_number: "SYN-ROOF-1", permit_type: "Roofing", work_class: null, status, address: "101 SYNTHETIC AVE", valuation: null, dwelling_units: null,
  applied_ms: String(Date.UTC(2021, 3, 1, 18)), issued_ms: null, finalized_ms: null, lat: null, lon: null, description: null, description_source: null,
  read_at: new Date("2026-12-15T12:00:00Z"), data_as_of: "2026-12-15", source_line: "City of Missoula", region_key: MSO, raw_dates: { ApplicationDate: Date.UTC(2021, 3, 1, 18), RecordStatusDate: JUNE_2021 }, ...over,
});
const sfRow = (status: string, over: Partial<PermitDb> = {}): PermitDb => ({
  ...msoRow(status), permit_type: "Residential Building", work_class: "Reshingle", region_key: SF, raw_dates: {}, finalized_ms: String(JUNE_2021), source_line: "City of Sioux Falls", ...over,
});
const noTags = () => undefined;

describe("which statuses are completed work, by region", () => {
  it("a Missoula row is completed at exactly Final or Finaled; Issued and every other word are not", () => {
    for (const w of ["Final", "Finaled", " FINAL ", "finaled"]) expect(isCompletedWorkIn(w, MSO), w).toBe(true);
    for (const w of ["Issued", "Closed", "Inspections Complete", "Finalized", "Final Inspection", "", null]) expect(isCompletedWorkIn(w, MSO), String(w)).toBe(false);
  });

  it("a Sioux Falls row (or one with no region) keeps Finaled only", () => {
    for (const region of [SF, null, undefined]) {
      expect(isCompletedWorkIn("Finaled", region)).toBe(true);
      expect(isCompletedWorkIn("Final", region)).toBe(false);
      expect(isCompletedWorkIn("Issued", region)).toBe(false);
    }
    expect(isCompletedWork("Final")).toBe(false);
  });

  it("the job permit lookup's state words do not change: Final maps to no state", () => {
    expect(cityStatusToState("Issued")).toBe("pulled");
    expect(cityStatusToState("Finaled")).toBe("completed");
    expect(cityStatusToState("Final")).toBeNull();
  });
});

describe("tag and day of a Missoula row", () => {
  it("a Roofing row tags Roof in Missoula only", () => {
    expect(tagPermitIn({ workClass: null, description: null, permitType: "Roofing" }, MSO).tag).toBe("Roof");
    expect(tagPermitIn({ workClass: null, description: null, permitType: "Roofing" }, SF).tag).toBe("Unclear");
    expect(tagPermitIn({ workClass: null, description: null, permitType: "Building" }, MSO).tag).toBe("Unclear");
  });

  it("a completed Missoula row with no finalize date is dated by RecordStatusDate; anything else stays unknown", () => {
    expect(finalizedMsIn({ finalizedMs: null, status: "Final", rawDates: { RecordStatusDate: JUNE_2021 } }, MSO)).toBe(JUNE_2021);
    expect(finalizedMsIn({ finalizedMs: null, status: "Final", rawDates: { RecordStatusDate: String(JUNE_2021) } }, MSO)).toBe(JUNE_2021);
    expect(finalizedMsIn({ finalizedMs: null, status: "Issued", rawDates: { RecordStatusDate: JUNE_2021 } }, MSO)).toBeNull();
    expect(finalizedMsIn({ finalizedMs: null, status: "Final", rawDates: { RecordStatusDate: "June 2021" } }, MSO)).toBeNull();
    expect(finalizedMsIn({ finalizedMs: null, status: "Final", rawDates: {} }, MSO)).toBeNull();
    expect(finalizedMsIn({ finalizedMs: null, status: "Final", rawDates: { RecordStatusDate: 9e15 } }, MSO)).toBeNull();
    expect(finalizedMsIn({ finalizedMs: null, status: "Finaled", rawDates: { RecordStatusDate: JUNE_2021 } }, SF)).toBeNull();
    expect(finalizedMsIn({ finalizedMs: 5, status: "Final", rawDates: { RecordStatusDate: JUNE_2021 } }, MSO)).toBe(5);
  });
});

describe("roof age from stored rows (the shape the store keeps)", () => {
  it("a Missoula Final Roofing row gives the roof year, inferred", () => {
    const age = roofAgeOf([msoRow("Final")], noTags);
    expect(age.known).toBe(true);
    if (age.known) {
      expect(age.value.value.roofYear).toBe(2021);
      expect(age.value.value.basis).toBe("roof permit");
      expect(age.value.value.flag).toBeNull();
      expect(age.value.label).toBe("inferred");
    }
    expect(roofAgeOf([msoRow("Finaled")], noTags).known).toBe(true);
  });

  it("a Missoula Issued row, or one with no RecordStatusDate, leaves roof age unknown", () => {
    expect(roofAgeOf([msoRow("Issued")], noTags).known).toBe(false);
    expect(roofAgeOf([msoRow("Closed")], noTags).known).toBe(false);
    expect(roofAgeOf([msoRow("Final", { raw_dates: {} })], noTags).known).toBe(false);
  });

  it("an Owner/Admin tag change still wins on a Missoula row", () => {
    expect(roofAgeOf([msoRow("Final")], () => ({ tag: "Not roof", by: "u", at: "2026-12-15T00:00:00Z", note: null })).known).toBe(false);
  });

  it("Sioux Falls is unchanged: Finaled counts, Final does not", () => {
    const age = roofAgeOf([sfRow("Finaled")], noTags);
    expect(age.known && age.value.value.roofYear).toBe(2021);
    expect(roofAgeOf([sfRow("Final")], noTags).known).toBe(false);
  });

  it("the permit history line agrees: a Missoula Final row is completed work on its RecordStatusDate, tagged Roof", () => {
    const v = permitView(msoRow("Final"), undefined, false);
    expect(v.completedWork).toBe(true);
    expect(v.completedOn).toBe("2021-06-01");
    expect(v.completedFlag).toBeNull();
    expect(v.tag).toBe("Roof");
    const issued = permitView(msoRow("Issued"), undefined, false);
    expect(issued.completedWork).toBe(false);
    expect(issued.completedOn).toBeNull();
  });

  it("the domain rule alone, with the region on the row", () => {
    const row: RoofAgeRow = { permitNumber: "SYN-1", status: "Final", tag: "Roof", marked: false, newHome: false, finalizedMs: JUNE_2021, issuedMs: null, timeZone: "America/Denver", regionKey: MSO };
    expect(roofAge([row], 2026).known).toBe(true);
    expect(roofAge([{ ...row, regionKey: undefined }], 2026).known).toBe(false);
  });
});

describe("Permit required for a new job", () => {
  it("starts at Yes in the Missoula area for a Montana address (or none)", () => {
    for (const state of ["MT", "mt", "Montana", "", null]) expect(permitDefaultForJob({ city: "Missoula", state, regionKey: MSO }).required, String(state)).toBe("yes");
    expect(permitDefaultForJob({ city: "Lolo", state: "MT", regionKey: MSO }).required).toBe("yes");
  });

  it("keeps the address default elsewhere: Sioux Falls Yes with its City, other areas Unknown", () => {
    expect(permitDefaultForJob({ city: "Sioux Falls", state: "SD", regionKey: SF })).toEqual(permitDefaultByAddress({ city: "Sioux Falls", state: "SD" }));
    expect(permitDefaultForJob({ city: "Sioux Falls", state: "SD", regionKey: SF }).required).toBe("yes");
    expect(permitDefaultForJob({ city: "Missoula", state: "MT", regionKey: null }).required).toBe("unknown");
    expect(permitDefaultForJob({ city: "Bozeman", state: "MT", regionKey: "us-mt-bozeman" }).required).toBe("unknown");
    expect(permitDefaultForJob({ city: "Rapid City", state: "SD", regionKey: MSO }).required).toBe("unknown");
  });
});
