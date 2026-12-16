import type express from "express";

import { BUILDING_INDEX_WORDS, classCheckWords, matchWords, type PropertyMatch, sizeWords, useWords } from "@rooftec/domain";

import { type Action, HttpError } from "../authorize";
import { isUuid } from "../db";
import type { Handler } from "../http";
import { sampleVisible } from "../sample-scope";
import { USA_STRUCTURES_CREDIT } from "./import";

/**
 * The shared building index API (MX1), for Owner/Admin and Estimators (property.read); Crew are refused.
 *  - Map tiles (Mapbox Vector Tiles from PostGIS): below zoom 14 the buildings are counted into clusters per tile cell;
 *    from zoom 14 each building is a point. The browser draws them as MapLibre circles, never one DOM marker each.
 *  - One building's facts, its footprint, and which of the caller's own properties sit at it (row-level security keeps
 *    every other company's properties out).
 *  - The buildings in a map box, for the list beside the map.
 * The index is the same for every company and holds no address, owner or contact; a dot is never a lead.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;
export type BinaryHandler = (req: express.Request, actor: unknown, c: import("pg").PoolClient) => Promise<{ body: Buffer; contentType: string; cacheControl?: string; headers?: Record<string, string> }>;
type BinaryRoute = (action: Action, handler: BinaryHandler) => express.RequestHandler;

/** Zoom levels: none below 10 (the whole service area is a few tiles), clusters to 13, points from 14. */
export const TILE_MIN_ZOOM = 10;
export const POINT_ZOOM = 14;
export const TILE_MAX_ZOOM = 16;
/** Cluster cells per tile side. */
export const CLUSTER_GRID = 8;

function tileParams(req: express.Request) {
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(String(req.params.y).replace(/\.pbf$/, ""));
  if (![z, x, y].every(Number.isInteger) || z < 0 || z > 22 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) {
    throw new HttpError(400, "invalid", "A tile is z/x/y with 0 <= x, y < 2^z.");
  }
  return { z, x, y };
}

const EMPTY = Buffer.alloc(0);

export function registerBuildingRoutes(api: express.Router, route: Route, binary: BinaryRoute): void {
  api.get("/buildings/tiles/:z/:x/:y", binary("property.read", async (req, _a, c) => {
    const { z, x, y } = tileParams(req);
    const headers = { contentType: "application/vnd.mapbox-vector-tile", cacheControl: "private, max-age=3600" };
    if (z < TILE_MIN_ZOOM || z > TILE_MAX_ZOOM) return { body: EMPTY, ...headers };
    if (z < POINT_ZOOM) {
      // Clusters: buildings counted per cell of an 8 × 8 grid over the tile, drawn at their own centroid. A cell is then
      // 64 px of a 512 px tile, room for the largest circle (28 px radius); 32 × 32 made a wall of overlapping counts on
      // the real city (MX2).
      const { rows } = await c.query<{ mvt: Buffer }>(
        `with env as (select st_tileenvelope($1, $2, $3) as e),
              cell as (select (st_xmax(e) - st_xmin(e)) / ${CLUSTER_GRID} as size, e from env),
              b as (select location_3857 as g, residential from building_index bx, env where gone_at is null and ${sampleVisible("bx")} and location_3857 && env.e),
              grouped as (
                select st_centroid(st_collect(b.g)) as g, count(*)::int as n, count(*) filter (where b.residential)::int as nr
                from b, cell group by st_snaptogrid(b.g, cell.size))
         select coalesce(st_asmvt(t, 'clusters', 4096, 'geom'), '') as mvt
         from (select st_asmvtgeom(g, cell.e, 4096, 64, true) as geom, n, nr from grouped, cell) t`,
        [z, x, y],
      );
      return { body: rows[0]?.mvt ?? EMPTY, ...headers };
    }
    const { rows } = await c.query<{ mvt: Buffer }>(
      `with env as (select st_tileenvelope($1, $2, $3) as e)
       select coalesce(st_asmvt(t, 'buildings', 4096, 'geom'), '') as mvt
       from (select st_asmvtgeom(b.location_3857, env.e, 4096, 64, true) as geom, b.id::text as id, b.residential::int as r,
                    coalesce(b.primary_use, b.occupancy, 'Unclassified') as u
             from building_index b, env where b.gone_at is null and ${sampleVisible("b")} and b.location_3857 && env.e) t`,
      [z, x, y],
    );
    return { body: rows[0]?.mvt ?? EMPTY, ...headers };
  }));

  // The buildings in a map box, nearest to its centre first: the list beside the map.
  api.get("/buildings", route("property.read", async (req, _a, c) => {
    const v = ["west", "south", "east", "north"].map((k) => Number(req.query[k]));
    if (v.some((n) => !Number.isFinite(n))) throw new HttpError(400, "invalid", "west, south, east and north are needed.");
    const [west, south, east, north] = v as [number, number, number, number];
    if (west >= east || south >= north || east - west > 0.2 || north - south > 0.2) {
      throw new HttpError(400, "invalid", "The box must be west < east, south < north, at most 0.2 degrees each way.");
    }
    const all = req.query.all === "1";
    const { rows } = await c.query(
      `select id, occupancy, primary_use as "primaryUse", residential, sq_feet as "sqFeet",
              st_y(location) as lat, st_x(location) as lng
       from building_index b
       where gone_at is null and ${sampleVisible("b")} and location && st_makeenvelope($1, $2, $3, $4, 4326) and ($5 or residential)
       order by location <-> st_setsrid(st_makepoint(($1 + $3) / 2, ($2 + $4) / 2), 4326)
       limit 300`,
      [west, south, east, north, all],
    );
    const total = await c.query<{ n: number }>(
      `select count(*)::int as n from building_index b
       where gone_at is null and ${sampleVisible("b")} and location && st_makeenvelope($1, $2, $3, $4, 4326) and ($5 or residential)`,
      [west, south, east, north, all],
    );
    return { body: { buildings: rows, total: total.rows[0]!.n, shown: rows.length, credit: USA_STRUCTURES_CREDIT, words: BUILDING_INDEX_WORDS } };
  }));

  // One building: the source's facts in words, its footprint, and the caller's own properties at it.
  api.get("/buildings/:id", route("property.read", async (req, _a, c) => {
    const id = req.params.id;
    if (typeof id !== "string" || !isUuid(id)) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query(
      `select id, source, source_id as "sourceId", build_id as "buildId", occupancy, primary_use as "primaryUse",
              secondary_use as "secondaryUse", residential, sq_feet as "sqFeet", validation,
              to_char(image_date, 'YYYY-MM-DD') as "imageDate", to_char(production_date, 'YYYY-MM-DD') as "productionDate",
              release, gone_at as "goneAt", st_y(location) as lat, st_x(location) as lng,
              st_asgeojson(footprint, 6)::json as footprint
       from building_index b where id = $1 and ${sampleVisible("b")}`,
      [id],
    );
    const b = rows[0];
    if (!b) throw new HttpError(404, "not_found", "Not found.");
    // Row-level security leaves only the caller's company's properties.
    const mine = await c.query<{ id: string; address_line: string | null; match: PropertyMatch; open_projects: number }>(
      `select p.id, p.address_line,
              case when p.building_id = bi.id then 'linked'
                   when st_intersects(p.location::geometry, bi.footprint) then 'inside_footprint' else 'within_15_m' end as match,
              (select count(*)::int from project pj where pj.property_id = p.id and pj.status = 'open' and pj.deleted_at is null) as open_projects
       from property p, building_index bi
       where bi.id = $1
         and (p.building_id = bi.id or (p.location is not null
              and (st_intersects(p.location::geometry, bi.footprint) or st_dwithin(p.location, bi.location::geography, 15))))
       order by case when p.building_id = bi.id then 0 when st_intersects(p.location::geometry, bi.footprint) then 1 else 2 end,
                p.created_at limit 10`,
      [id],
    );
    return {
      body: {
        ...b,
        words: {
          use: useWords(b.occupancy, b.primaryUse),
          classCheck: classCheckWords(b.validation),
          size: sizeWords(b.sqFeet),
          ...BUILDING_INDEX_WORDS,
        },
        myProperties: mine.rows.map((p) => ({ id: p.id, addressLine: p.address_line, match: p.match, matchWords: matchWords(p.match), openProjects: p.open_projects })),
        credit: USA_STRUCTURES_CREDIT,
      },
    };
  }));

  api.get("/buildings-source", route("property.read", async (_req, _a, c) => {
    const { rows } = await c.query(
      `select source, release, checked_at as "checkedAt", ok, reason, stored, refused, credit,
              (select count(*)::int from building_index b where gone_at is null and ${sampleVisible("b")}) as "shown",
              (select count(*)::int from building_index b where gone_at is null and residential and ${sampleVisible("b")}) as "residential"
       from building_source`,
    );
    return { body: { sources: rows, words: BUILDING_INDEX_WORDS } };
  }));
}
