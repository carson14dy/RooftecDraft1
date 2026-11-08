import { describe, expect, it } from "vitest";

import { BUILDING_INDEX_WORDS, classCheckWords, matchWords, sizeWords, useWords } from "../../packages/domain/src/buildings";
import { BuildingImportError, pageUrl, readStructure, STRUCTURE_FIELDS, USA_STRUCTURES, USA_STRUCTURES_CREDIT } from "../../server/buildings/import";

// MX1, the shared building index (2026-11-08). Synthetic features in the USA Structures GeoJSON shape; no source
// data is committed.

const feature = (props: Record<string, unknown>, geometry: unknown = { type: "Polygon", coordinates: [[[-96.7, 43.5], [-96.7, 43.5001], [-96.6999, 43.5001], [-96.7, 43.5]]] }) =>
  ({ properties: { UUID: "de776cce-5189-44a3-89b4-f38b92ef3d24", BUILD_ID: 2579027, OCC_CLS: "Residential", PRIM_OCC: "Single Family Dwelling", SEC_OCC: null, SQFEET: 1016.7, IMAGE_DATE: 1746230400000, PROD_DATE: 1776297600000, VAL_METHOD: "Manual", LATITUDE: 43.5, LONGITUDE: -96.7, ...props }, geometry }) as never;

describe("reading a USA Structures feature", () => {
  it("keeps the source's id, class, size, dates and validation, rounding the size", () => {
    expect(readStructure(feature({}))).toMatchObject({
      sourceId: "de776cce-5189-44a3-89b4-f38b92ef3d24", buildId: 2579027, occupancy: "Residential", primaryUse: "Single Family Dwelling",
      secondaryUse: null, sqFeet: 1017, imageDate: "2025-05-03", productionDate: "2026-04-16", validation: "Manual", lat: 43.5, lon: -96.7,
    });
  });

  it("reads a UUID written in Esri's braces as the same id (5,295 of the service area's rows on 2026-11-08)", () => {
    expect(readStructure(feature({ UUID: "{04ECBFA7-6996-4A92-A3EC-91BA4D9C86B7}" })).sourceId).toBe("04ecbfa7-6996-4a92-a3ec-91ba4d9c86b7");
  });

  it("refuses a feature without an id or a position, rather than inventing one", () => {
    expect(() => readStructure(feature({ UUID: null }))).toThrow(BuildingImportError);
    expect(() => readStructure(feature({ UUID: "not-a-uuid" }))).toThrow(BuildingImportError);
    expect(() => readStructure(feature({ LATITUDE: 0, LONGITUDE: 0 }))).toThrow(BuildingImportError);
    expect(() => readStructure(feature({ LATITUDE: null }))).toThrow(BuildingImportError);
  });

  it("keeps an unknown size, date or footprint unknown, never zero", () => {
    const r = readStructure(feature({ SQFEET: null, IMAGE_DATE: null }, null));
    expect([r.sqFeet, r.imageDate, r.footprint]).toEqual([null, null, null]);
  });
});

describe("the USA Structures query", () => {
  const url = new URL(pageUrl({ west: -97.05, south: 43.35, east: -96.45, north: 43.75 }, 4000));

  it("asks for named fields only, never outFields=* (CLAUDE.md, plan §5)", () => {
    expect(url.origin + url.pathname).toBe(`${USA_STRUCTURES}/query`);
    expect(url.searchParams.get("outFields")).toBe(STRUCTURE_FIELDS.join(","));
    expect(url.toString()).not.toContain("*");
  });

  it("never asks for the City-derived address fields, the population estimates or anything about people", () => {
    for (const field of ["PROP_ADDR", "PROP_CITY", "PROP_ST", "PROP_ZIP", "PROP_CNTY", "POP_MEDIAN", "POP_CI95_UPPER", "POP_CI95_LOWER", "REMARKS"]) {
      expect(STRUCTURE_FIELDS as readonly string[]).not.toContain(field);
    }
  });

  it("pages in a stable order, in WGS 84 GeoJSON", () => {
    expect(url.searchParams.get("orderByFields")).toBe("OBJECTID");
    expect(url.searchParams.get("resultOffset")).toBe("4000");
    expect(url.searchParams.get("outSR")).toBe("4326");
    expect(url.searchParams.get("f")).toBe("geojson");
  });

  it("credits ORNL and FEMA under CC BY 4.0", () => {
    expect(USA_STRUCTURES_CREDIT).toContain("Oak Ridge National Laboratory (ORNL)");
    expect(USA_STRUCTURES_CREDIT).toContain("CC BY 4.0");
  });
});

describe("a building in words", () => {
  it("says the class is the source's, how it was checked, and that a footprint is not roof area", () => {
    expect(useWords("Residential", "Single Family Dwelling")).toBe("Single Family Dwelling (source's class)");
    expect(useWords("Residential", "Multi - Family Dwelling")).toBe("Multi-Family Dwelling (source's class)");
    expect(useWords("Unclassified", "Unclassified")).toBe("Use not classified by the source");
    expect(classCheckWords("Spatial Intersect")).toBe("class taken from an overlapping parcel record");
    expect(classCheckWords(null)).toBe("how the class was checked is not given");
    expect(sizeWords(1017)).toBe("Footprint about 1,017 sq ft (not roof area)");
    expect(sizeWords(null)).toBe("Footprint size not given");
  });

  it("never calls a dot a lead, a damage report or a verified address", () => {
    expect(BUILDING_INDEX_WORDS.notALead).toContain("not a lead and not a damage report");
    expect(BUILDING_INDEX_WORDS.noAddress).toContain("No address");
    expect(matchWords("within_15_m")).toContain("check it is the same one");
  });
});
