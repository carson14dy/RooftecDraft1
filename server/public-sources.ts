import type { CityLayer, Feature, ParcelRow, PermitRow } from "./city-data";
import { blankParcel, blankPermit, cleanRaw, epoch, ringsToGeoJson, str } from "./city-data";

/**
 * The public-data sources by data region (A60d; migration 220 holds the same lines in data_source).
 *
 * CLAUDE.md: only the Sioux Falls City permit and parcel stores are copied whole (outFields=*). Every other source is requested by named fields only,
 * and its mapper keeps in `raw` only the fields the source names. A `whole` source can be made for one region alone: the type admits one key, and
 * `wholeSource` and `assertSource` refuse any other at run time. Montana addresses are code constants here, not settings anyone can type.
 */

/** The one region whose layers are copied whole. A literal here (city-data.ts holds the same key as CITY_REGION). */
export const WHOLE_REGION = "us-sd-sioux-falls" as const;
export const MISSOULA_REGION = "us-mt-missoula" as const;

export interface WholeSource {
  kind: "whole";
  url: string;
}

export interface NamedSource {
  kind: "named";
  url: string;
  /** The fields a refresh may read; never empty, never "*". */
  fields: readonly string[];
  /** The service's own filter, before the OBJECTID keyset. */
  where?: string;
  /** Whether the request is cut to the data region's box (data_region.bbox). */
  inBox: boolean;
  map: (f: Feature) => PermitRow | ParcelRow | null;
  /** The credit printed beside the rows. */
  credit: string;
  /** The body that issues these records ("City of Missoula"): the permit authority default and the source line of a live row (A60e). */
  authority?: string;
  /** The field names a live one-permit ask puts in its question: the permit number's and the address's (A60e). Absent: the source is never asked live. */
  askFields?: { number: string; address: string };
  /** The IANA zone this source's dates are shown in (A60e); absent keeps the signed fixed UTC-6 rule. */
  timeZone?: string;
}

export type LayerSource = WholeSource | NamedSource;

export function wholeSource(region: typeof WHOLE_REGION, url: string): WholeSource {
  if ((region as string) !== WHOLE_REGION) throw new Error(`only ${WHOLE_REGION} is copied whole, not ${String(region)}`);
  return { kind: "whole", url };
}

/** Throws when a source may not serve the region: a whole copy outside Sioux Falls, or a named source without named fields. */
export function assertSource(region: string, source: LayerSource): LayerSource {
  if (source.kind === "whole") {
    if (region !== WHOLE_REGION) throw new Error(`only ${WHOLE_REGION} is copied whole, not ${region}`);
    return source;
  }
  if (source.fields.length === 0 || source.fields.some((f) => f.trim() === "" || f.includes("*"))) throw new Error(`the ${region} source names no fields`);
  return source;
}

/** The query of one page of a named source: its fields (never "*"), its filter with the keyset, and its box when it has one. */
export interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}

export function namedQueryUrl(source: NamedSource, after: number | null, box: Box | null, pageSize: number): string {
  assertSource("named", source);
  if (source.inBox && box === null) throw new Error("this source is read inside the region's box, and the box is not known");
  const parts: string[] = [];
  if (source.where) parts.push(`(${source.where})`);
  if (after !== null) parts.push(`OBJECTID > ${after}`);
  const u = new URL(source.url.replace(/\/+$/, "") + "/query");
  const p = new URLSearchParams({ where: parts.length ? parts.join(" AND ") : "1=1", outFields: source.fields.join(","), returnGeometry: "true", outSR: "4326", f: "json", orderByFields: "OBJECTID", resultRecordCount: String(pageSize) });
  if (source.inBox && box) {
    p.set("geometry", `${box.west},${box.south},${box.east},${box.north}`);
    p.set("geometryType", "esriGeometryEnvelope");
    p.set("inSR", "4326");
    p.set("spatialRel", "esriSpatialRelIntersects");
  }
  u.search = p.toString();
  return u.toString();
}

/** The record of only the named fields the feature carries, under the names as the source gives them (the store refuses any other key). */
function namedRaw(fields: readonly string[], a: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (Object.prototype.hasOwnProperty.call(a, f) && a[f] !== undefined) out[f] = a[f];
  return cleanRaw(out);
}

const PARCEL_FIELDS = ["OBJECTID", "PARCELID", "CountyName", "AddressLine1", "CityStateZip", "OwnerName"] as const;
const PERMIT_FIELDS = ["OBJECTID", "RecordID", "B1_PER_TYPE", "RecordStatus", "RecordStatusDate", "ApplicationDate", "Address"] as const;

const short = (v: string | null): string | null => (v !== null && v.length <= 80 ? v : null);

function mapMontanaParcel(f: Feature): ParcelRow | null {
  const a = (f.attributes ?? {}) as Record<string, unknown>;
  const objectId = epoch(a.OBJECTID);
  if (objectId === null) return null;
  return {
    ...blankParcel(objectId, namedRaw(PARCEL_FIELDS, a)),
    parcel_id: short(str(a.PARCELID)),
    county: str(a.CountyName),
    address: str(a.AddressLine1),
    owner_name1: str(a.OwnerName),
    outline: ringsToGeoJson(f.geometry?.rings),
  };
}

function mapMissoulaPermit(f: Feature): PermitRow | null {
  const a = (f.attributes ?? {}) as Record<string, unknown>;
  const objectId = epoch(a.OBJECTID);
  if (objectId === null) return null;
  const dates: Record<string, unknown> = {};
  for (const k of ["ApplicationDate", "RecordStatusDate"]) if (a[k] !== null && a[k] !== undefined && a[k] !== "") dates[k] = a[k];
  const g = f.geometry;
  return {
    ...blankPermit(objectId, namedRaw(PERMIT_FIELDS, a)),
    permit_number: short(str(a.RecordID)),
    permit_type: str(a.B1_PER_TYPE),
    status: str(a.RecordStatus),
    address: str(a.Address),
    applied_ms: epoch(a.ApplicationDate),
    raw_dates: dates,
    lon: g && typeof g.x === "number" ? g.x : null,
    lat: g && typeof g.y === "number" ? g.y : null,
  };
}

export const MONTANA_SOURCES: Readonly<Record<typeof MISSOULA_REGION, Readonly<Record<CityLayer, NamedSource>>>> = {
  "us-mt-missoula": {
    parcels: {
      kind: "named",
      url: "https://gisservice.mt.gov/ArcGIS/rest/services/msdi_cadastral_map_v1/MapServer/1",
      fields: PARCEL_FIELDS,
      inBox: true,
      map: mapMontanaParcel,
      credit: "Montana State Library, Department of Revenue",
      timeZone: "America/Denver",
    },
    permits: {
      kind: "named",
      url: "https://services.arcgis.com/HfwHS0BxZBQ1E5DY/arcgis/rest/services/AddressesWithPermits_mso/FeatureServer/0",
      where: "B1_PER_TYPE = 'Roofing'",
      fields: PERMIT_FIELDS,
      inBox: false,
      map: mapMissoulaPermit,
      credit: "City of Missoula",
      authority: "City of Missoula",
      askFields: { number: "RecordID", address: "Address" },
      timeZone: "America/Denver",
    },
  },
};

/** Every named source the app knows, by region and layer. */
export const PUBLIC_SOURCES: Readonly<Record<string, Partial<Record<CityLayer, NamedSource>>>> = MONTANA_SOURCES;

/** The permits source of a data region other than Sioux Falls, from a registry (the app's own, or the one a test passes); null when the region has none. */
export const permitsSourceOf = (region: string | null | undefined, registry: Readonly<Record<string, Partial<Record<CityLayer, NamedSource>>>> = PUBLIC_SOURCES): NamedSource | null =>
  region && region !== WHOLE_REGION ? (registry[region]?.permits ?? null) : null;

/** The zone a region's layer dates are shown in; undefined for Sioux Falls and any region that names none (the signed UTC-6 rule). */
export const layerZoneOf = (region: string | null | undefined, layer: CityLayer = "permits"): string | undefined =>
  region && region !== WHOLE_REGION ? PUBLIC_SOURCES[region]?.[layer]?.timeZone : undefined;

/** The permit authority of a region's permits source ("City of Missoula"); null for Sioux Falls and any region with none. */
export const permitAuthorityOf = (region: string | null | undefined): string | null => permitsSourceOf(region)?.authority ?? null;
