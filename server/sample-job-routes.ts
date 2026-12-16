import type express from "express";
import type { NextFunction, Request, Response } from "express";
import { normalizeAddress } from "@rooftec/domain";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize } from "./authorize";
import type { BlobStore } from "./blob";
import { type Handler, headersOf } from "./http";
import { addSampleJob, MARKER_TITLE, OLDER_MARKER_TITLES, purgeSampleJob, withRequester } from "./sample-job";
import { CITY, LOT_COUNT, lotAddress, lotAddressLine, MAIN_LOT } from "./sample-culdesac-layout";

/**
 * Sample 2 (docs/briefs/sample2-missoula-job.md): the Owner's Settings section.
 *
 *   GET    /api/sample-job   {present, projectId, jobNumber, addressTaken, lots}; the main job is lot 7; lots: each lot's sample project and whether it is complete; legacy: an older sample job (not on a Sample Court address, or closed by the unversioned first Sample Court Add) is there, and Add refuses with 409 sample_legacy_job until it is removed; addressTaken: a REAL property at one of the twelve Sample Court addresses
 *   POST   /api/sample-job   Add: 201 {status:"added", projectId, jobNumber, steps, lots, main}, or 200 {status:"already_added", ...}; 409 sample_needs_missoula without a Missoula, MT area
 *   DELETE /api/sample-job   Remove: sample_purge() and then the files nothing else names
 *
 * All need sample.manage (the Owner or an Admin; a fixed lock in no area and no extra). Add makes sub-requests to this same router with the caller's own
 * cookie, so it runs outside route()'s single transaction: it authorizes first, as the byte routes do (agreements.ts bytesRoute).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export function registerSampleJobRoutes(
  api: express.Router,
  route: Route,
  deps: { db: pg.Pool; auth: Auth; blobs: BlobStore; ownerPool: () => pg.Pool | null },
): void {
  const { db, auth, blobs } = deps;

  api.get("/sample-job", route("sample.manage", async (_req, actor, c) => {
    const addresses = Array.from({ length: LOT_COUNT }, (_, i) => normalizeAddress(lotAddressLine(i + 1), CITY.city));
    // Each lot by its address: the sample project on it (the oldest) and whether the lot's closing note is there (the lot is complete).
    const { rows } = await c.query<{ addr: string; sample: boolean; id: string | null; job_number: number | null; done: boolean }>(
      `select pr.normalized_address as addr, pr.sample, p.id, p.job_number,
              p.id is not null and exists (select 1 from tool_note n where n.project_id = p.id and n.title = $2) as done
         from property pr left join project p on p.property_id = pr.id and p.sample
        where pr.normalized_address = any($1) and coalesce(pr.normalized_unit, '') = ''
        order by p.created_at nulls last, p.id`,
      [addresses, MARKER_TITLE],
    );
    const anyProject = (await c.query<{ n: number }>("select count(*)::int as n from project where sample and company_id = app_company_id()")).rows[0]!.n > 0;
    // The caller's company only: the sample buildings and storm of another company in the same database are not this company's (migration 311).
    const anyBuilding = (await c.query<{ n: number }>("select count(*)::int as n from building_index where sample and sample_company_id = app_company_id()")).rows[0]!.n > 0
      || (await c.query<{ n: number }>("select count(*)::int as n from storm_report where sample and sample_company_id = app_company_id()")).rows[0]!.n > 0;
    // An older sample job (sample 1 and 2's first form: the one main job at 409 Woodford St) is a sample project on no Sample Court address. The new Add does not
    // recognise it, so it would make a second main job beside it; Add refuses until it is removed.
    // A sample job of an older Sample Court Add (the unversioned one of PR 305, or version 2) is a sample project that holds that version's closing note: positive
    // evidence, since a lot with no closing note is only one Add has not finished (it is resumed, not refused).
    const legacy = (await c.query<{ n: number }>(
      `select count(*)::int as n from project p join property pr on pr.id = p.property_id
        where p.sample and p.company_id = app_company_id()
          and (not (pr.normalized_address = any($1) and coalesce(pr.normalized_unit, '') = '')
               or exists (select 1 from tool_note n where n.project_id = p.id and n.title = any($2::text[])))`,
      [addresses, OLDER_MARKER_TITLES],
    )).rows[0]!.n > 0;
    const lots = addresses.map((addr, i) => {
      const mine = rows.filter((r) => r.addr === addr && r.sample && r.id !== null);
      const head = mine.find((r) => r.done) ?? mine[0];
      return { lot: i + 1, address: lotAddress(i + 1), projectId: head?.id ?? null, jobNumber: head?.job_number ?? null, complete: head?.done ?? false };
    });
    const main = lots[MAIN_LOT - 1]!;
    return {
      body: {
        companyId: actor.companyId,
        present: anyProject || anyBuilding,
        projectId: main.projectId,
        jobNumber: main.jobNumber,
        addressTaken: rows.some((r) => !r.sample),
        legacy,
        lots,
      },
    };
  }));

  const outside =
    (run: (req: Request, actor: Actor) => Promise<{ status: number; body: unknown }>) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const actor = await ownerOf(req);
        const out = await run(req, actor);
        res.status(out.status).json(out.body);
      } catch (error) {
        next(error);
      }
    };
  const ownerOf = async (req: Request) => authorize(await resolveActor(auth, db, headersOf(req)), "sample.manage");

  api.post("/sample-job", outside(async (req) => {
    const out = await withRequester(api, String(req.headers.cookie ?? ""), (request) => addSampleJob(request, { ownerPool: deps.ownerPool() }));
    return { status: out.status === "added" ? 201 : 200, body: out };
  }));

  api.delete("/sample-job", outside(async (_req, actor) => ({ status: 200, body: await purgeSampleJob(db, { companyId: actor.companyId, userId: actor.userId }, blobs) })));
}
