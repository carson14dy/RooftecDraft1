import type pg from "pg";

import { SERVICE_AREA_REGION } from "../storm/import";

/**
 * The shared building index (MX1; docs/plan/map-storm-expansion.md §4.1): FEMA / ORNL USA Structures, CC BY 4.0,
 * credited "Oak Ridge National Laboratory (ORNL); Federal Emergency Management Agency (FEMA) Geospatial Response
 * Office". One row per structure in the service area, the same for every company, written by the import command.
 *
 * Named fields only (CLAUDE.md, plan §5). Never requested: the address fields PROP_ADDR, PROP_CITY, PROP_ST,
 * PROP_ZIP and PROP_CNTY (they come from the NAD, which is the City of Sioux Falls' data, not cleared until the City
 * answers), the population estimates, and anything about people. A building in the index has no address until a
 * cleared source or a contractor supplies one.
 */

export const USA_STRUCTURES = "https://services2.arcgis.com/FiaPA4ga0iQKduv3/ArcGIS/rest/services/USA_Structures_View/FeatureServer/0";
export const USA_STRUCTURES_CREDIT =
  "Buildings: USA Structures, Oak Ridge National Laboratory (ORNL); Federal Emergency Management Agency (FEMA) Geospatial Response Office (CC BY 4.0).";
/** The only attributes asked for. */
export const STRUCTURE_FIELDS = [
  "UUID", "BUILD_ID", "OCC_CLS", "PRIM_OCC", "SEC_OCC", "SQFEET", "IMAGE_DATE", "PROD_DATE", "VAL_METHOD", "LATITUDE", "LONGITUDE",
] as const;
const PAGE = 2000;
const USER_AGENT = "Rooftec building index (app.rooftecstudio.com)";

export interface Box {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** One structure as Rooftec stores it. */
export interface StructureRow {
  sourceId: string;
  buildId: number | null;
  occupancy: string | null;
  primaryUse: string | null;
  secondaryUse: string | null;
  sqFeet: number | null;
  imageDate: string | null;
  productionDate: string | null;
  validation: string | null;
  lat: number;
  lon: number;
  /** GeoJSON Polygon or MultiPolygon, WGS 84. */
  footprint: unknown;
}

export class BuildingImportError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const day = (ms: unknown): string | null => (typeof ms === "number" && Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : null);
const textOf = (v: unknown, max = 80): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Reads one GeoJSON feature from the service; a feature without a usable id or position is refused, not guessed. */
export function readStructure(feature: { properties?: Record<string, unknown>; geometry?: { type?: string } | null }): StructureRow {
  const p = feature.properties ?? {};
  // Some rows write the UUID in Esri's GUID form, wrapped in braces ({04ecbfa7-…}): the same id, normalized.
  const sourceId = typeof p.UUID === "string" ? p.UUID.trim().replace(/^\{(.*)\}$/, "$1").toLowerCase() : "";
  if (!UUID.test(sourceId)) throw new BuildingImportError(`a structure without a UUID: ${JSON.stringify(p).slice(0, 120)}`);
  // A missing coordinate is refused: Number(null) is 0, which would put the building on the equator.
  const lat = typeof p.LATITUDE === "number" ? p.LATITUDE : NaN;
  const lon = typeof p.LONGITUDE === "number" ? p.LONGITUDE : NaN;
  if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180) || lat === 0 || lon === 0) throw new BuildingImportError(`structure ${sourceId} has no position`);
  const type = feature.geometry?.type;
  const sq = Number(p.SQFEET);
  return {
    sourceId,
    buildId: Number.isSafeInteger(p.BUILD_ID) ? (p.BUILD_ID as number) : null,
    occupancy: textOf(p.OCC_CLS),
    primaryUse: textOf(p.PRIM_OCC),
    secondaryUse: textOf(p.SEC_OCC),
    sqFeet: Number.isFinite(sq) && sq > 0 ? Math.round(sq) : null,
    imageDate: day(p.IMAGE_DATE),
    productionDate: day(p.PROD_DATE),
    validation: textOf(p.VAL_METHOD, 40),
    lat,
    lon,
    footprint: type === "Polygon" || type === "MultiPolygon" ? feature.geometry : null,
  };
}

/** The query for one page: the box, named fields only, GeoJSON in WGS 84, in a stable order. */
export function pageUrl(box: Box, offset: number): string {
  const q = new URLSearchParams({
    geometry: JSON.stringify({ xmin: box.west, ymin: box.south, xmax: box.east, ymax: box.north, spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    where: "1=1",
    outFields: STRUCTURE_FIELDS.join(","),
    outSR: "4326",
    geometryPrecision: "6",
    orderByFields: "OBJECTID",
    resultOffset: String(offset),
    resultRecordCount: String(PAGE),
    f: "geojson",
  });
  return `${USA_STRUCTURES}/query?${q}`;
}

type Fetch = typeof fetch;

/** Anything with a query method: a pool, or a client inside a transaction (the sample's insert runs in one, with rooftec_sample.add on). */
export type Queryable = Pick<pg.Pool, "query">;

/**
 * The insert step of the import: upserts the structures by (region, source, source id). A real import never updates a sample row (the update is
 * limited to rows whose sample tag equals the insert's). source 'sample' is for the sample cul-de-sac only: the caller sets rooftec_sample.add
 * in its transaction (migration 311 tags the row from it and refuses source 'sample' without the tag).
 */
export async function insertStructures(db: Queryable, rows: StructureRow[], release: string, seenAt: Date, region: string, source: "usa_structures" | "sample" = "usa_structures"): Promise<void> {
  if (!rows.length) return;
  await db.query(
    `insert into building_index (region_key, source, source_id, build_id, occupancy, primary_use, secondary_use, sq_feet, image_date,
                                     production_date, validation, location, footprint, release, seen_at, gone_at)
         select $4, $5, r.source_id, r.build_id, r.occupancy, r.primary_use, r.secondary_use, r.sq_feet, r.image_date,
                r.production_date, r.validation, st_setsrid(st_makepoint(r.lon, r.lat), 4326),
                case when r.footprint is null then null
                     else st_multi(st_collectionextract(st_makevalid(st_setsrid(st_geomfromgeojson(r.footprint), 4326)), 3)) end,
                $2, $3, null
         from jsonb_to_recordset($1::jsonb) as r(source_id text, build_id bigint, occupancy text, primary_use text, secondary_use text,
                                                  sq_feet integer, image_date date, production_date date, validation text,
                                                  lat double precision, lon double precision, footprint text)
         on conflict (region_key, source, source_id) do update set build_id = excluded.build_id, occupancy = excluded.occupancy,
           primary_use = excluded.primary_use, secondary_use = excluded.secondary_use, sq_feet = excluded.sq_feet,
           image_date = excluded.image_date, production_date = excluded.production_date, validation = excluded.validation,
           location = excluded.location, footprint = excluded.footprint, release = excluded.release, seen_at = excluded.seen_at,
           gone_at = null
         where building_index.sample = excluded.sample`,
    [
      JSON.stringify(rows.map((r) => ({
        source_id: r.sourceId, build_id: r.buildId, occupancy: r.occupancy, primary_use: r.primaryUse, secondary_use: r.secondaryUse,
        sq_feet: r.sqFeet, image_date: r.imageDate, production_date: r.productionDate, validation: r.validation,
        lat: r.lat, lon: r.lon, footprint: r.footprint ? JSON.stringify(r.footprint) : null,
      }))),
      release,
      seenAt,
      region,
      source,
    ],
  );
}

/**
 * Imports every structure in the box, page by page, then marks rows the source no longer returns as gone (they are
 * kept, so a company's link to one still resolves, but no longer drawn). Returns counts for the audit.
 */
export async function importStructures(pool: pg.Pool, box: Box, release: string, fetchImpl: Fetch = fetch, log: (line: string) => void = () => {}, region: string = SERVICE_AREA_REGION) {
  const started = new Date();
  let offset = 0;
  let stored = 0;
  let refused = 0;
  for (;;) {
    const res = await fetchImpl(pageUrl(box, offset), { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) throw new BuildingImportError(`USA Structures page at ${offset} answered ${res.status}`);
    const body = (await res.json()) as { features?: unknown[]; error?: unknown; properties?: { exceededTransferLimit?: boolean } };
    if (!Array.isArray(body.features)) throw new BuildingImportError(`USA Structures page at ${offset} held no features: ${JSON.stringify(body.error ?? body).slice(0, 200)}`);
    const rows: StructureRow[] = [];
    for (const f of body.features) {
      try {
        rows.push(readStructure(f as Parameters<typeof readStructure>[0]));
      } catch {
        refused++;
      }
    }
    if (rows.length) {
      await insertStructures(pool, rows, release, started, region);
      stored += rows.length;
    }
    log(`USA Structures: ${offset + body.features.length} read, ${stored} stored, ${refused} refused`);
    if (body.features.length < PAGE && !body.properties?.exceededTransferLimit) break;
    offset += body.features.length;
    if (offset > 1_000_000) throw new BuildingImportError("more than a million structures in the box: stopped");
  }
  const gone = await pool.query(
    `update building_index set gone_at = now()
     where region_key = $6 and source = 'usa_structures' and not sample and gone_at is null and seen_at < $1
       and location && st_makeenvelope($2, $3, $4, $5, 4326)`,
    [started, box.west, box.south, box.east, box.north, region],
  );
  await pool.query(
    `insert into building_source (region_key, source, release, checked_at, ok, stored, refused, credit)
     values ($5, 'usa_structures', $1, now(), true, $2, $3, $4)
     on conflict (region_key, source) do update set release = excluded.release, checked_at = excluded.checked_at, ok = true, reason = null,
       stored = excluded.stored, refused = excluded.refused, credit = excluded.credit`,
    [release, stored, refused, USA_STRUCTURES_CREDIT, region],
  );
  return { stored, refused, gone: gone.rowCount ?? 0 };
}
