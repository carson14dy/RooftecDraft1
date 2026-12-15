import type express from "express";
import type { NextFunction, Request, Response } from "express";
import { normalizeAddress, normalizeUnit } from "@rooftec/domain";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize } from "./authorize";
import type { BlobStore } from "./blob";
import { type Handler, headersOf } from "./http";
import { addSampleJob, purgeSampleJob, SAMPLE_ADDRESS, withRequester } from "./sample-job";

/**
 * Sample 2 (docs/briefs/sample2-missoula-job.md): the Owner's Settings section.
 *
 *   GET    /api/sample-job   {present, projectId, jobNumber, addressTaken}; addressTaken: a property at the sample's address (any, real or sample) already exists in the company, so Add would land on it
 *   POST   /api/sample-job   Add: 201 {status:"added", projectId, jobNumber, steps}, or 200 {status:"already_added", ...}; 409 sample_needs_missoula without a Missoula, MT area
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

  api.get("/sample-job", route("sample.manage", async (_req, _actor, c) => {
    const { rows } = await c.query<{ id: string; job_number: number }>("select id, job_number from project where sample and company_id = app_company_id() order by created_at, id limit 1");
    const taken = await c.query("select 1 from property where normalized_address = $1 and coalesce(normalized_unit, '') = coalesce($2, '') limit 1", [normalizeAddress(SAMPLE_ADDRESS.addressLine, SAMPLE_ADDRESS.city), normalizeUnit(null)]);
    return { body: { present: rows.length > 0, projectId: rows[0]?.id ?? null, jobNumber: rows[0]?.job_number ?? null, addressTaken: taken.rows.length > 0 } };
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
