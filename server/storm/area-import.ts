import type express from "express";
import type pg from "pg";

import { type Actor, HttpError } from "../authorize";
import { type Tenant, withTenant } from "../db";
import type { Handler } from "../http";
import { idParam } from "../http";

/**
 * Import storms for one area (A60e, docs/briefs/a60e-missoula-follow-ups.md item 4; migration 255).
 *
 *   POST /api/areas/:id/storm-import   body {days?}: starts an import of the area's data region; 202 and the run row. area.manage
 *                                      (Owner/Admin only; nothing is widened). A second press while one runs: 409 already_running.
 *   GET  /api/areas/:id/storm-import   the last run of the area's region: state, day range, counts, failure line.
 *
 * A person presses it: no timer, no queue entry. It runs in this process after the request is answered, like the City refresh, and
 * fetches only the area's own data region (importStorms `region`). Choices (recorded in the change note):
 *   - the range is the last N whole days in the area's time zone, ending yesterday: N defaults to 30 and is at most 90; there is no years option;
 *   - the sources are spc_daily and mesh (the command's defaults);
 *   - notify is off: a button-started import never sends storm-day notices for old days;
 *   - one import of a region runs at a time in a company. A "running" row that nothing in this process drives and that began over 10 minutes ago (a restart) is marked
 *     failed and does not block a new press; a younger one is still starting and a press gets 409.
 * The run row is kept per data region (two areas of one region show the same last run).
 */

type Route = (action: "area.manage", handler: Handler) => express.RequestHandler;

export const STORM_BUTTON_DEFAULT_DAYS = 30;
export const STORM_BUTTON_MAX_DAYS = 90;
/** A "running" row that nothing in this process drives is taken as ended only after this many minutes. */
export const STORM_RUN_STALE_MINUTES = 10;
export const STORM_BUTTON_SOURCES = ["spc_daily", "mesh"];

export interface AreaStormInput {
  region: string;
  from: string;
  to: string;
  sources: string[];
  notify: false;
}
export interface AreaStormSummary {
  reports: number;
  meshDays: number;
  unavailable: number;
}
export type AreaStormRunner = (input: AreaStormInput) => Promise<AreaStormSummary>;

/** The real import (server/app.ts importStorms, the command's own code). Loaded when first pressed: app.ts builds this router. */
const liveRunner: AreaStormRunner = async (input) => {
  const { importStorms } = await import("../app");
  return importStorms(input, () => undefined);
};

let runner: AreaStormRunner = liveRunner;
/** Tests only: stands in for the import so no press reaches NOAA. Refused under NODE_ENV=production. Pass null to restore. */
export function setAreaStormRunner(next: AreaStormRunner | null): void {
  if (process.env.NODE_ENV === "production") throw new Error("the storm runner is a test seam and is refused under NODE_ENV=production (A60e)");
  runner = next ?? liveRunner;
}

const driving = new Map<string, Promise<void>>();
/** Tests: wait until every import this process started has stopped. */
export const settleStormImports = async (): Promise<void> => {
  await Promise.allSettled([...driving.values()]);
};

interface RunRow {
  id: string;
  regionKey: string;
  state: "running" | "done" | "failed";
  from: string;
  to: string;
  sources: string[];
  reportsStored: number;
  meshDays: number;
  sourceDaysUnavailable: number;
  startedAt: string;
  finishedAt: string | null;
  failure: string | null;
  startedBy: string;
}
const RUN_COLS = `id, region_key as "regionKey", state, to_char(day_from, 'YYYY-MM-DD') as "from", to_char(day_to, 'YYYY-MM-DD') as "to", sources,
  reports_stored as "reportsStored", mesh_days as "meshDays", source_days_unavailable as "sourceDaysUnavailable", started_at as "startedAt",
  finished_at as "finishedAt", failure, started_by as "startedBy"`;

const failedWords = (reason: string): string => reason.slice(0, 480);

async function drive(db: pg.Pool, tenant: Tenant, run: RunRow): Promise<void> {
  try {
    const out = await runner({ region: run.regionKey, from: run.from, to: run.to, sources: run.sources, notify: false });
    try {
      await withTenant(db, tenant, (c) => c.query(
        "update storm_import_run set state = 'done', reports_stored = $2, mesh_days = $3, source_days_unavailable = $4 where id = $1 and state = 'running'",
        [run.id, out.reports, out.meshDays, out.unavailable],
      ));
    } catch (e) {
      // The import itself finished; only its row could not be closed. Say so, and let the failure branch below try to mark the row.
      console.error(`storm import run ${run.id}: could not record the result: ${(e as Error).message}`);
      throw e;
    }
  } catch (error) {
    await withTenant(db, tenant, (c) => c.query("update storm_import_run set state = 'failed', failure = $2 where id = $1 and state = 'running'", [run.id, failedWords(`the import stopped (${(error as Error).message})`)])).catch((e: unknown) => {
      console.error(`storm import run ${run.id}: could not record the failure: ${(e as Error).message}`);
    });
  }
}

export function registerStormImportRoutes(api: express.Router, route: Route, deps: { db: pg.Pool }): void {
  const regionOf = async (c: pg.PoolClient, areaId: string): Promise<{ region: string | null; zone: string }> => {
    const { rows } = await c.query<{ region: string | null; zone: string }>("select data_region_key as region, time_zone as zone from area where company_id = app_company_id() and id = $1", [areaId]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return rows[0];
  };

  api.get("/areas/:id/storm-import", route("area.manage", async (req, _a, c) => {
    const { region } = await regionOf(c, idParam(req));
    if (!region) return { body: { regionKey: null, run: null } };
    const { rows } = await c.query<RunRow>(`select ${RUN_COLS} from storm_import_run where region_key = $1 order by started_at desc limit 1`, [region]);
    return { body: { regionKey: region, run: rows[0] ?? null } };
  }));

  api.post("/areas/:id/storm-import", route("area.manage", async (req, a: Actor, c) => {
    const sent = (req.body as { days?: unknown } | undefined)?.days;
    if (sent !== undefined && (typeof sent !== "number" || !Number.isInteger(sent) || sent < 1 || sent > STORM_BUTTON_MAX_DAYS)) {
      throw new HttpError(400, "invalid", `days is a whole number from 1 to ${STORM_BUTTON_MAX_DAYS}.`, { field: "days" });
    }
    const days = sent ?? STORM_BUTTON_DEFAULT_DAYS;
    const { region, zone } = await regionOf(c, idParam(req));
    if (!region) throw new HttpError(409, "no_region", "This area has no data region yet, so there is nothing to import.");
    const running = await c.query<{ id: string; stale: boolean }>(
      "select id, started_at < now() - ($2 || ' minutes')::interval as stale from storm_import_run where region_key = $1 and state = 'running'",
      [region, String(STORM_RUN_STALE_MINUTES)],
    );
    if (running.rows[0]) {
      // The run row commits before the runner is registered in `driving`, so a fresh row that nothing drives is still starting: it blocks.
      if (driving.has(running.rows[0].id) || !running.rows[0].stale) throw new HttpError(409, "already_running", "A storm import for this area is already running.", { runId: running.rows[0].id });
      // Nothing in this process drives it and it began over STORM_RUN_STALE_MINUTES ago (the server restarted): it ended, so it is marked and no longer blocks.
      await c.query("update storm_import_run set state = 'failed', failure = 'the import stopped when the server restarted' where id = $1 and state = 'running'", [running.rows[0].id]);
    }
    // The last whole day in the area's own zone, and the days before it.
    let rows: RunRow[];
    try {
      ({ rows } = await c.query<RunRow>(
        `insert into storm_import_run (company_id, region_key, started_by, day_from, day_to, sources)
         values (app_company_id(), $1, app_user_id(), ((now() at time zone $2)::date - 1) - ($3::int - 1), (now() at time zone $2)::date - 1, $4)
         returning ${RUN_COLS}`,
        [region, zone, days, STORM_BUTTON_SOURCES],
      ));
    } catch (e) {
      // Two presses at once: the one-running-per-region index stopped the second.
      if ((e as { code?: string }).code === "23505") throw new HttpError(409, "already_running", "A storm import for this area is already running.");
      throw e;
    }
    const run = rows[0]!;
    const tenant = { companyId: a.companyId, userId: a.userId };
    return {
      status: 202,
      body: { run },
      afterCommit: async () => {
        const p = drive(deps.db, tenant, run).finally(() => driving.delete(run.id));
        driving.set(run.id, p);
      },
    };
  }));
}
