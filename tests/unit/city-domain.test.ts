import { describe, expect, it } from "vitest";

import { isNewHome, isCompletedWork, layerDay, NOT_COMPLETED_STATUSES, tagPermit, roofAge, type RoofAgeRow, customerLine } from "@rooftec/domain";

import { cleanRaw, mapParcel, mapPermit, ringsToGeoJson, asOfDay } from "../../server/city-data";
import { addressKey } from "../../server/city-routes";

// A15c: the tagger, the layer's date rule, the roof age and the feed mapping. Pure; every value is invented.

describe("the permit tagger", () => {
  const t = (workClass: string | null, description: string | null) => tagPermit({ workClass, description }).tag;
  it("Roof: work class Reshingle whatever the description says, or a description that names roofing", () => {
    expect(t("Reshingle", null)).toBe("Roof");
    expect(t("Reshingle", "Kitchen remodel")).toBe("Roof");
    expect(t("Repair", "Tear off and replace roof shingles")).toBe("Roof");
    expect(t("Remodel", "Re-roof of dwelling")).toBe("Roof");
    expect(t("Repair", "ROOFING - reshingle 28 squares")).toBe("Roof");
  });
  it("never tags other work as Roof: a roof named only in passing, or left alone, is not roofing", () => {
    for (const d of [
      "Install roof-mounted solar PV system", "Replace gutters and roof flashing", "Basement finish, no roof work", "Remodel kitchen; roof untouched",
      "solar panels on roof", "gutters and roof vents", "shingle siding",
    ]) expect(t("Repair", d), d).not.toBe("Roof");
    expect(t("Repair", "Install roof-mounted solar PV system")).toBe("Roof related");
    expect(t("Repair", "Basement finish, no roof work")).toBe("Not roof");
    expect(t("Remodel", "Remodel kitchen; roof untouched")).toBe("Not roof");
    expect(t("Repair", "shingle siding")).toBe("Not roof");
    expect(t("Repair", "Roof")).toBe("Unclear"); // a bare word is not enough
  });
  it("reads a roof named only to be excluded as not roofing, in every wording", () => {
    for (const d of [
      "Kitchen remodel, not including roof replacement", "Interior remodel; excluding the roof replacement", "non-roofing permit", "non roofing permit",
      "basement finish, no new roof",
    ]) expect(t("Remodel", d), d).not.toBe("Roof");
    expect(t("Remodel", "Kitchen remodel, not including roof replacement")).toBe("Not roof");
    expect(t("Remodel", "basement finish, no new roof")).toBe("Not roof");
  });
  it("reads \"re roof\" as Roof", () => {
    expect(t("Repair", "re roof of house")).toBe("Roof");
    expect(t("Repair", "Re-Roof and new gutters")).toBe("Roof");
  });
  it("Roof related: gutters, solar, skylights and the like", () => {
    expect(t("Repair", "Replace gutters and downspouts")).toBe("Roof related");
    expect(t("Remodel", "Install rooftop solar photovoltaic system")).toBe("Roof related");
    expect(t("Repair", "New skylight in kitchen")).toBe("Roof related");
    expect(t("Repair", "Chimney flashing")).toBe("Roof related");
  });
  it("Not roof: a description that names other work", () => {
    expect(t("Remodel", "Finish basement, add bathroom")).toBe("Not roof");
    expect(t("Repair", "Replace furnace and water heater")).toBe("Not roof");
    expect(t("Repair", "New deck and fence")).toBe("Not roof");
  });
  it("Unclear: a description that names no clear work, and no description at all", () => {
    expect(t("Repair", "Per plans")).toBe("Unclear");
    expect(t("Remodel", "See attached")).toBe("Unclear");
    expect(tagPermit({ workClass: "Repair", description: null })).toEqual({ tag: "Unclear", reason: "no description" });
    expect(tagPermit({ workClass: "Repair", description: "   " }).tag).toBe("Unclear");
    expect(tagPermit({ workClass: null, description: "" }).reason).toBe("no description");
  });
});

describe("the signed dates rule", () => {
  it("a value at exactly 00:00 UTC is a date-only value and shows as that date", () => {
    expect(layerDay(Date.UTC(2015, 0, 6))).toEqual({ day: "2015-01-06", dateOnly: true });
    expect(layerDay(Date.UTC(2022, 11, 31))).toEqual({ day: "2022-12-31", dateOnly: true });
  });
  it("any other value shows in UTC-6 (the layer's fixed reference), never shifted to reconcile counts", () => {
    expect(layerDay(Date.UTC(2015, 0, 6, 17, 30))).toEqual({ day: "2015-01-06", dateOnly: false });
    expect(layerDay(Date.UTC(2015, 0, 6, 3, 0))).toEqual({ day: "2015-01-05", dateOnly: false }); // 21:00 the evening before
    expect(layerDay(Date.UTC(2015, 0, 6, 5, 59, 59))).toEqual({ day: "2015-01-05", dateOnly: false });
    expect(layerDay(Date.UTC(2015, 0, 6, 6, 0, 0))).toEqual({ day: "2015-01-06", dateOnly: false });
  });
  it("a missing date is unknown, never a day", () => {
    expect(layerDay(null)).toBeNull();
    expect(layerDay(Number.NaN)).toBeNull();
  });
});

describe("statuses", () => {
  it("only Finaled is completed work; Issued, Cancelled, Withdrawn, Expired, Void and Denied never are", () => {
    expect(isCompletedWork("Finaled")).toBe(true);
    expect(isCompletedWork(" finaled ")).toBe(true);
    for (const s of NOT_COMPLETED_STATUSES) expect(isCompletedWork(s), s).toBe(false);
    expect(NOT_COMPLETED_STATUSES).toEqual(["Issued", "Cancelled", "Withdrawn", "Expired", "Void", "Denied"]);
    expect(isCompletedWork(null)).toBe(false);
    expect(isCompletedWork("Something new")).toBe(false);
  });
});

describe("roof age", () => {
  const row = (over: Partial<RoofAgeRow> = {}): RoofAgeRow => ({
    permitNumber: "SYN-B-1", status: "Finaled", tag: "Roof", marked: false, newHome: false, finalizedMs: Date.UTC(2016, 5, 1, 18), issuedMs: Date.UTC(2016, 4, 20), ...over,
  });
  it("reads a Finaled Roof row, labelled inferred, with the age in whole years", () => {
    const a = roofAge([row()], 2026);
    expect(a.known && a.value.label).toBe("inferred");
    expect(a.known && a.value.value).toMatchObject({ roofYear: 2016, ageYears: 10, basis: "roof permit", flag: null });
  });
  it("takes the most recent counted row", () => {
    const a = roofAge([row({ permitNumber: "SYN-B-1" }), row({ permitNumber: "SYN-B-2", finalizedMs: Date.UTC(2022, 2, 3, 18) })], 2026);
    expect(a.known && a.value.value.permitNumber).toBe("SYN-B-2");
  });
  it("counts Roof related only once Owner/Admin has marked it; Not roof and Unclear never count", () => {
    expect(roofAge([row({ tag: "Roof related" })], 2026).known).toBe(false);
    const marked = roofAge([row({ tag: "Roof related", marked: true })], 2026);
    expect(marked.known && marked.value.value.basis).toBe("marked roof-related permit");
    expect(roofAge([row({ tag: "Not roof", marked: true })], 2026).known).toBe(false);
    expect(roofAge([row({ tag: "Unclear" })], 2026).known).toBe(false);
  });
  it("counts a new-home row as the original roof, whatever its tag", () => {
    const a = roofAge([row({ tag: "Not roof", newHome: true, finalizedMs: Date.UTC(2004, 8, 9, 18) })], 2026);
    expect(a.known && a.value.value).toMatchObject({ roofYear: 2004, basis: "new home" });
  });
  it("never counts an Issued, Cancelled, Withdrawn, Expired, Void or Denied row", () => {
    for (const status of NOT_COMPLETED_STATUSES) expect(roofAge([row({ status })], 2026).known, status).toBe(false);
  });
  it("a Finaled row with no finalize date uses the issue date and says so", () => {
    const a = roofAge([row({ finalizedMs: null })], 2026);
    expect(a.known && a.value.value).toMatchObject({ roofYear: 2016, flag: expect.stringContaining("issue date") });
  });
  it("a row marked Not roof or Unclear is out even when it is a new home", () => {
    const home = row({ tag: "Not roof", marked: true, newHome: true });
    expect(roofAge([home], 2026).known).toBe(false);
    expect(roofAge([{ ...home, tag: "Unclear" }], 2026).known).toBe(false);
    expect(roofAge([{ ...home, marked: false, tag: "Not roof" }], 2026).known).toBe(true); // the tagger's guess alone does not remove a new home
  });
  it("a new home is a residential dwelling permit with a work class starting New", () => {
    const h = { workClass: "New", permitType: "Residential Building", dwellingUnits: 1 };
    expect(isNewHome(h)).toBe(true);
    expect(isNewHome({ ...h, dwellingUnits: 0 })).toBe(false); // a garage
    expect(isNewHome({ ...h, dwellingUnits: null })).toBe(false);
    expect(isNewHome({ ...h, permitType: "Commercial Building" })).toBe(false);
    expect(isNewHome({ ...h, permitType: "Residential Shed" })).toBe(false);
    expect(isNewHome({ ...h, workClass: "Remodel" })).toBe(false);
  });
  it("no permit is unknown, never zero", () => {
    const a = roofAge([], 2026);
    expect(a).toEqual({ known: false, reason: expect.stringContaining("no City record since 2015") });
  });
  it("is inferred, so a customer document refuses it (R8)", () => {
    const a = roofAge([row()], 2026);
    if (!a.known) throw new Error("expected an age");
    // The type refuses it at compile time too: an inferred value is not a CustomerValue.
    // @ts-expect-error inferred is not measured or entered
    expect(() => customerLine("Roof age", a.value)).toThrow(/inferred value cannot appear on a customer document/);
  });
});

describe("mapping a feature", () => {
  it("keeps the raw record minus any phone or email key, and the dates as sent", () => {
    const row = mapPermit({
      attributes: { OBJECTID: 7, PERMITNUMBER: " SYN-B-1 ", WORKCLASS: "Reshingle", PERMITSTATUS: "Finaled", MAINADDRESS: "1 Synthetic Ave", DwellingUnits: 1, ISSUEDATE: 1420502400000, APPLYDATE: "2015-01-01", FINALIZEDATE: 1420545600000, contractor_name: "SYNTHETIC CO", CONTACT_PHONE: "1", OwnerEmail: "x@example.invalid", EXTRA: 5 },
      geometry: { x: -96.7, y: 43.5 },
    })!;
    expect(row).toMatchObject({ permit_number: "SYN-B-1", work_class: "Reshingle", issued_ms: 1420502400000, finalized_ms: 1420545600000, applied_ms: null, object_id: 7, dwelling_units: 1, status: "Finaled", address: "1 Synthetic Ave", contractor_name: "SYNTHETIC CO", lon: -96.7, lat: 43.5 });
    expect(row.raw_dates).toEqual({ APPLYDATE: "2015-01-01", ISSUEDATE: 1420502400000, FINALIZEDATE: 1420545600000 });
    expect(Object.keys(row.raw).sort()).toEqual(["APPLYDATE", "DwellingUnits", "EXTRA", "FINALIZEDATE", "ISSUEDATE", "MAINADDRESS", "OBJECTID", "PERMITNUMBER", "PERMITSTATUS", "WORKCLASS", "contractor_name"]);
    expect(mapPermit({ attributes: { PERMITSTATUS: "x" } })).toBeNull();
  });
  it("maps a parcel with its owners and mailing address, and the rings to a multipolygon", () => {
    const row = mapParcel({
      attributes: { OBJECTID: 3, TAG: "SYN-P1", COUNTYID: "ZZ-1", LEGAL: "LOT 1", OWNNAME1: "SYNTHETIC ONE", OWNADDRESS: "1 Example Mailing Rd", OWNZIP2: "0000", OWNEROCCSTATUS: "Owner Occupied" },
      geometry: { rings: [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]] },
    })!;
    expect(row).toMatchObject({ object_id: 3, parcel_id: "SYN-P1", county_id: "ZZ-1", legal: "LOT 1", owner_name1: "SYNTHETIC ONE", own_address: "1 Example Mailing Rd", own_zip2: "0000", owner_occ_status: "Owner Occupied" });
    expect(JSON.parse(row.outline!)).toMatchObject({ type: "MultiPolygon" });
    expect(ringsToGeoJson([])).toBeNull();
    expect(cleanRaw({ a: 1, phone: 2, Mobile: 3, EMAIL_ADDR: 4 })).toEqual({ a: 1 });
  });
  it("takes only a finite whole number or a string of digits as a date or an id: a blank, 0x10 or true is null, and the raw value stays in raw_dates", () => {
    const row = (v: unknown) => mapPermit({ attributes: { OBJECTID: 1, FINALIZEDATE: v } })!;
    for (const v of [" ", "0x10", true, "1e3", "12 ", Number.NaN, 1.5, {}]) {
      const r = row(v);
      expect(r.finalized_ms, JSON.stringify(v)).toBeNull();
      if (v !== " " && typeof v !== "object" && !Number.isNaN(v)) expect(r.raw_dates.FINALIZEDATE).toEqual(v);
    }
    expect(row(" ").raw_dates.FINALIZEDATE).toBe(" ");
    expect(row("1420545600000").finalized_ms).toBe(1420545600000);
    expect(row(1420545600000).finalized_ms).toBe(1420545600000);
    expect(mapPermit({ attributes: { PERMITNUMBER: "X" } })).toBeNull(); // no OBJECTID, no key
    expect(mapPermit({ attributes: { OBJECTID: 5, VALUATION: "0x10", DwellingUnits: true } })).toMatchObject({ valuation: null, dwelling_units: null, permit_number: null });
  });
  it("drops a key that names a phone or an email by whole name segment, and keeps CANCELLEDDATE and MOBILEHOME", () => {
    expect(cleanRaw({ PHONE: 1, OWNER_EMAIL: 2, home_phone: 3, FAX: 4, CELL: 5, mobile: 6, TELEPHONE: 7, email: 8, E_MAIL: 9, OwnerEmail: 10 })).toEqual({});
    expect(cleanRaw({ CANCELLEDDATE: 1, MOBILEHOME: 2, TELEMETRY: 3, FAXINATED: 4, CELLAR: 5, EMAILED: 6 })).toEqual({ CANCELLEDDATE: 1, MOBILEHOME: 2, TELEMETRY: 3, FAXINATED: 4, CELLAR: 5, EMAILED: 6 });
  });
  it("accepts only a safe whole number as a date: 9999999999999999 is null", () => {
    expect(mapPermit({ attributes: { OBJECTID: 1, ISSUEDATE: "9999999999999999" } })!.issued_ms).toBeNull();
    expect(mapPermit({ attributes: { OBJECTID: 1, ISSUEDATE: "9007199254740991" } })!.issued_ms).toBe(9007199254740991);
    expect(mapPermit({ attributes: { OBJECTID: 1, ISSUEDATE: 9007199254740993 } })!.issued_ms).toBeNull();
    expect(mapPermit({ attributes: { OBJECTID: 1, VALUATION: 1e12 } })!.valuation).toBeNull();
    expect(mapPermit({ attributes: { OBJECTID: 1, VALUATION: 999999999999.99 } })!.valuation).toBe(999999999999.99);
  });
  it("reads the layer's last edit date as 'data as of', else the day it was read", () => {
    expect(asOfDay({ editingInfo: { lastEditDate: Date.UTC(2026, 10, 20) } }, new Date("2026-12-01T00:00:00Z"))).toBe("2026-11-20");
    expect(asOfDay({}, new Date("2026-12-01T10:00:00Z"))).toBe("2026-12-01");
  });
  it("writes an address the way the store's address key does", () => {
    expect(addressKey("  101 S. Synthetic  Ave. ")).toBe("101 s synthetic ave");
  });
});
