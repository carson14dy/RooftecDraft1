import { describe, expect, it } from "vitest";

import { CITY_REGION, type CityDeps, cityDepsFromEnv, PAGE_SIZE, sourceOf } from "../../server/city-data";
import { assertSource, MISSOULA_REGION, MONTANA_SOURCES, namedQueryUrl, type NamedSource, PUBLIC_SOURCES, wholeSource, WHOLE_REGION } from "../../server/public-sources";

// A60d: the named-field sources by data region. Invented ids, addresses and names only; nothing here reaches a service.

const parcels = MONTANA_SOURCES[MISSOULA_REGION].parcels;
const permits = MONTANA_SOURCES[MISSOULA_REGION].permits;
const BOX = { west: -114.75, south: 45.95, east: -113.65, north: 48.45 };
const params = (url: string) => new URL(url).searchParams;

describe("A60d: Montana query URLs", () => {
  it("ask for the named fields, never outFields=*, and carry the box, the filter and the keyset", () => {
    const first = namedQueryUrl(parcels, null, BOX, PAGE_SIZE);
    expect(first).not.toContain("outFields=*");
    expect(first.startsWith("https://gisservice.mt.gov/ArcGIS/rest/services/msdi_cadastral_map_v1/MapServer/1/query?")).toBe(true);
    const p = params(first);
    expect(p.get("outFields")).toBe("OBJECTID,PARCELID,CountyName,AddressLine1,CityStateZip,OwnerName");
    expect(p.get("where")).toBe("1=1");
    expect(p.get("geometry")).toBe("-114.75,45.95,-113.65,48.45");
    expect(p.get("geometryType")).toBe("esriGeometryEnvelope");
    expect(p.get("inSR")).toBe("4326");
    expect(p.get("spatialRel")).toBe("esriSpatialRelIntersects");
    expect(p.get("outSR")).toBe("4326");
    expect(p.get("orderByFields")).toBe("OBJECTID");
    expect(p.get("resultRecordCount")).toBe("1000");
    expect(params(namedQueryUrl(parcels, 41, BOX, PAGE_SIZE)).get("where")).toBe("OBJECTID > 41");
  });

  it("the permit source keeps its filter in brackets before the keyset, and has no box", () => {
    const a = namedQueryUrl(permits, null, BOX, PAGE_SIZE);
    expect(a).not.toContain("outFields=*");
    expect(params(a).get("where")).toBe("(B1_PER_TYPE = 'Roofing')");
    expect(params(a).get("outFields")).toBe("OBJECTID,RecordID,B1_PER_TYPE,RecordStatus,RecordStatusDate,ApplicationDate,Address");
    expect(params(a).has("geometry")).toBe(false);
    expect(params(namedQueryUrl(permits, 7, null, PAGE_SIZE)).get("where")).toBe("(B1_PER_TYPE = 'Roofing') AND OBJECTID > 7");
  });

  it("a source read inside a box is never asked without the box", () => {
    expect(() => namedQueryUrl(parcels, null, null, PAGE_SIZE)).toThrow(/box/);
  });

  it("every registry source names fields and none names '*'", () => {
    for (const [region, layers] of Object.entries(PUBLIC_SOURCES)) {
      for (const source of Object.values(layers)) {
        expect(source.kind, region).toBe("named");
        expect(source.fields.length, region).toBeGreaterThan(0);
        expect(source.fields.some((f) => f.includes("*")), region).toBe(false);
        expect(source.fields[0]).toBe("OBJECTID");
      }
    }
  });
});

describe("A60d: only Sioux Falls is copied whole", () => {
  it("a whole source is made for us-sd-sioux-falls alone", () => {
    expect(wholeSource(WHOLE_REGION, "https://synthetic.invalid/x")).toEqual({ kind: "whole", url: "https://synthetic.invalid/x" });
    expect(() => wholeSource(MISSOULA_REGION as never, "https://synthetic.invalid/x")).toThrow(/only us-sd-sioux-falls/);
    expect(() => assertSource(MISSOULA_REGION, { kind: "whole", url: "https://synthetic.invalid/x" })).toThrow(/only us-sd-sioux-falls/);
    expect(() => assertSource("us-xx-nowhere", { kind: "whole", url: "https://synthetic.invalid/x" })).toThrow();
  });

  it("a named source with no fields, or with '*', is refused", () => {
    expect(() => assertSource(MISSOULA_REGION, { ...parcels, fields: [] })).toThrow(/no fields/);
    expect(() => assertSource(MISSOULA_REGION, { ...parcels, fields: ["*"] })).toThrow(/no fields/);
    expect(() => namedQueryUrl({ ...parcels, fields: ["*"] }, null, BOX, PAGE_SIZE)).toThrow();
  });

  it("sourceOf gives the whole layer for Sioux Falls only, from the settings address", () => {
    const deps: CityDeps = { fetch, region: CITY_REGION, layers: { permits: "https://synthetic.invalid/p", parcels: undefined }, regions: PUBLIC_SOURCES };
    expect(sourceOf(deps, CITY_REGION, "permits")).toEqual({ kind: "whole", url: "https://synthetic.invalid/p" });
    expect(sourceOf(deps, CITY_REGION, "parcels")).toBeNull();
    expect(sourceOf(deps, MISSOULA_REGION, "parcels")?.kind).toBe("named");
    expect(sourceOf(deps, "us-xx-nowhere", "permits")).toBeNull();
    // A whole-layer address does not make Montana a whole copy: the settings addresses are Sioux Falls'.
    expect(sourceOf({ ...deps, regions: undefined }, MISSOULA_REGION, "permits")).toBeNull();
    // A named source slipped in under the Sioux Falls key is not read for Montana's key, and a whole one is refused outside Sioux Falls.
    const sneaky = { regions: { [MISSOULA_REGION]: { permits: { kind: "whole", url: "https://synthetic.invalid/p" } as unknown as NamedSource } } };
    expect(() => sourceOf({ ...deps, ...sneaky }, MISSOULA_REGION, "permits")).toThrow();
  });

  it("the settings built from the environment carry the Montana registry and the Sioux Falls addresses", () => {
    const deps = cityDepsFromEnv({ CITY_PERMITS_LAYER_URL: "https://synthetic.invalid/p" } as never, fetch);
    expect(deps.region).toBe(CITY_REGION);
    expect(deps.layers.permits).toBe("https://synthetic.invalid/p");
    expect(deps.regions?.[MISSOULA_REGION]?.parcels?.url).toBe(parcels.url);
  });
});

describe("A60d: the Montana mappers", () => {
  it("a parcel keeps its named fields, the owner's name and the outline; mailing and the rest are null", () => {
    const ring = [[-113.99, 46.87], [-113.99, 46.8702], [-113.9898, 46.8702], [-113.9898, 46.87], [-113.99, 46.87]];
    const row = parcels.map({
      attributes: {
        OBJECTID: 9, PARCELID: "SYN-MT-P00009", CountyName: "Synthetic", AddressLine1: "9 Example Rd", CityStateZip: "Samplecity ZZ 00000", OwnerName: "SYNTHETIC MT OWNER 9",
        OwnerAddress1: "9 Example Mailing Rd", OwnerPhone: "000-000-0000",
      },
      geometry: { rings: [ring] },
    }) as unknown as Record<string, unknown>;
    expect(row).toMatchObject({
      object_id: 9, parcel_id: "SYN-MT-P00009", county: "Synthetic", address: "9 Example Rd", owner_name1: "SYNTHETIC MT OWNER 9",
      county_id: null, legal: null, form_signedby: null, form_comments: null, owner_name2: null, own_address: null, own_city: null, own_state: null, own_zip: null, own_zip2: null, owner_occ_status: null,
    });
    expect(JSON.parse(row.outline as string).type).toBe("MultiPolygon");
    // Only the named fields reach the raw record: the unnamed mailing and phone fields are dropped.
    expect(Object.keys(row.raw as object).sort()).toEqual(["AddressLine1", "CityStateZip", "CountyName", "OBJECTID", "OwnerName", "PARCELID"]);
  });

  it("a parcel id longer than the column is null, and a feature with no OBJECTID is no row", () => {
    expect((parcels.map({ attributes: { OBJECTID: 1, PARCELID: "x".repeat(81) } }) as { parcel_id: string | null }).parcel_id).toBeNull();
    expect(parcels.map({ attributes: { PARCELID: "SYN-MT-P1" } })).toBeNull();
  });

  it("a permit maps its named fields: the record id, the status and the two dates; work class, issued, finalized and the contractor are unset", () => {
    const row = permits.map({
      attributes: { OBJECTID: 4, RecordID: "SYN-B-00004", B1_PER_TYPE: "Roofing", RecordStatus: "Final", RecordStatusDate: 1_600_000_000_000, ApplicationDate: 1_590_000_000_000, Address: "4 Synthetic Ave", DescriptionOfWork: "text", ContactEmail: "a@example.invalid" },
      geometry: { x: -113.99, y: 46.87 },
    }) as unknown as Record<string, unknown>;
    expect(row).toMatchObject({
      object_id: 4, permit_number: "SYN-B-00004", permit_type: "Roofing", status: "Final", address: "4 Synthetic Ave", applied_ms: 1_590_000_000_000,
      work_class: null, issued_ms: null, finalized_ms: null, valuation: null, dwelling_units: null, lon: -113.99, lat: 46.87,
      raw_dates: { ApplicationDate: 1_590_000_000_000, RecordStatusDate: 1_600_000_000_000 },
    });
    expect(Object.keys(row).filter((k) => /contractor/i.test(k)).every((k) => row[k] === null)).toBe(true);
    expect(Object.keys(row.raw as object).sort()).toEqual(["Address", "ApplicationDate", "B1_PER_TYPE", "OBJECTID", "RecordID", "RecordStatus", "RecordStatusDate"]);
  });

  it("a phone or email key the feature carries is dropped", () => {
    // A contact field the feature carries is not in the source's list, and never reaches raw.
    const row = permits.map({ attributes: { OBJECTID: 1, RecordID: "SYN-B-00001", OwnerPhone: "000-000-0000", ContactEmail: "a@example.invalid" } });
    expect(JSON.stringify(row?.raw)).not.toMatch(/Phone|Email|000-000/);
  });
});
