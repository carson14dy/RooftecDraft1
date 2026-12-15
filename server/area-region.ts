import type pg from "pg";

import { defaultArea, getArea } from "./areas";
import { isUuid } from "./db";
import { HttpError } from "./authorize";

/**
 * The public-data region a request reads (A60b part 2; docs/briefs/a60b-read-the-area.md). The shared stores (storm, buildings,
 * City data) carry region_key (migration 182); a company's area names its region in data_region_key (migration 180).
 *
 *   1. the request's `?area=` area (another company's area, or text that is not an id, is refused 400 invalid);
 *   2. else the company's default area;
 *   3. only for a company with no areas at all, the Sioux Falls region (what every reader did before areas).
 *
 * An area with no data region answers null: it has no public data yet, so a reader shows "unavailable" or nothing, and never
 * falls back to Sioux Falls (invariant 6).
 */
export const LEGACY_REGION = "us-sd-sioux-falls";

export async function regionFor(c: pg.PoolClient, areaParam?: unknown): Promise<string | null> {
  if (areaParam !== undefined && areaParam !== null && areaParam !== "") {
    if (typeof areaParam !== "string" || !isUuid(areaParam)) throw new HttpError(400, "invalid", "area must be one of this company's areas.");
    const area = await getArea(c, areaParam);
    if (!area) throw new HttpError(400, "invalid", "area must be one of this company's areas.");
    return area.dataRegionKey;
  }
  const area = await defaultArea(c);
  if (area) return area.dataRegionKey;
  const { rows } = await c.query<{ n: number }>("select count(*)::int as n from area where company_id = app_company_id()");
  return rows[0]!.n === 0 ? LEGACY_REGION : null;
}
