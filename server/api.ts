import { toNodeHandler } from "better-auth/node";
import express, { type NextFunction, type Request, type Response } from "express";
import type pg from "pg";

import { RECORDED_RATES } from "./rates";
import { type Auth, inviteUser, resolveActor, revokeSessions } from "./auth";
import { type Action, type Actor, authorize, HttpError } from "./authorize";
import { isUuid, withTenant } from "./db";

/**
 * The JSON API (T4). Every route resolves the actor from the session, authorizes the action, then runs
 * inside withTenant, where row-level security limits it to the actor's company. The company always comes
 * from the session: a company_id in a body or query is never read (invariant 8). Another company's id
 * answers 404, exactly like an id that does not exist.
 */

type Handler = (req: Request, actor: Actor, db: pg.PoolClient) => Promise<{ status?: number; body: unknown }>;

const ROLES = ["owner_admin", "estimator", "crew"] as const;
const MODES = ["simulated", "manual", "live"] as const;

function headersOf(req: Request): Headers {
  const h = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) h.append(key, v);
    else if (typeof value === "string") h.set(key, value);
  }
  return h;
}

function text(body: unknown, key: string, max = 200): string {
  const v = (body as Record<string, unknown> | undefined)?.[key];
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new HttpError(400, "invalid", `${key} is required.`);
  return v.trim();
}

function revision(body: unknown): number {
  const v = (body as Record<string, unknown> | undefined)?.revision;
  if (!Number.isInteger(v) || (v as number) < 1) throw new HttpError(400, "invalid", "revision is required: the revision you read.");
  return v as number;
}

function oneOf<T extends string>(body: unknown, key: string, values: readonly T[]): T {
  const v = (body as Record<string, unknown> | undefined)?.[key];
  if (typeof v !== "string" || !values.includes(v as T)) throw new HttpError(400, "invalid", `${key} must be one of ${values.join(", ")}.`);
  return v as T;
}

function idParam(req: Request): string {
  const id = req.params.id;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Not found.");
  return id;
}

/** An update that matched nothing: either the record is not ours (404) or its revision moved on (409). */
async function staleOrMissing(db: pg.PoolClient, table: "company" | "membership" | "source_definition", id: string): Promise<never> {
  const { rows } = await db.query<{ revision: number }>(`select revision from ${table} where id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${rows[0].revision}.`);
}

function pgError(error: unknown): HttpError | null {
  const code = (error as { code?: string }).code;
  if (code === "23503") return new HttpError(404, "not_found", "A referenced record was not found in your company.");
  if (code === "23505") return new HttpError(409, "duplicate", "That record already exists.");
  if (code === "23514" || code === "22P02") return new HttpError(400, "invalid", "That value is not allowed.");
  if (code === "42501") return new HttpError(403, "forbidden", "Not allowed.");
  return null;
}

export function createApi(db: pg.Pool, auth: Auth): express.Router {
  const api = express.Router();
  // Better Auth's own routes (sign-in, sign-out, reset-password, sessions). It joins the mount path and the
  // request path itself, and it must come before the JSON body parser.
  api.all("/auth/*splat", toNodeHandler(auth));
  api.use(express.json({ limit: "100kb" }));

  const route =
    (action: Action, handler: Handler) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const actor = authorize(await resolveActor(auth, db, headersOf(req)), action);
        const out = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, (c) => handler(req, actor, c));
        res.status(out.status ?? 200).json(out.body);
      } catch (error) {
        next(error);
      }
    };

  api.get("/me", async (req, res, next) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "company.read");
      res.json({ userId: actor.userId, companyId: actor.companyId, role: actor.role, readinessGrant: actor.readinessGrant });
    } catch (error) {
      next(error);
    }
  });

  // ---------- company ----------
  api.get("/company", route("company.read", async (_req, _a, c) => {
    const { rows } = await c.query("select id, name, time_zone, revision from company");
    return { body: rows[0] };
  }));
  api.patch("/company", route("company.configure", async (req, a, c) => {
    const { rows } = await c.query(
      "update company set name = $1 where id = app_company_id() and revision = $2 returning id, name, time_zone, revision",
      [text(req.body, "name"), revision(req.body)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "company", a.companyId);
  }));
  // Carson's recorded rates: money, so Crew never reaches them (FX02).
  api.get("/company/rates", route("rates.read", async () => ({ body: RECORDED_RATES })));

  // ---------- members ----------
  api.get("/members", route("member.read", async (_req, _a, c) => {
    const { rows } = await c.query(
      `select m.id, m.user_id, m.role, m.readiness_grant, m.revoked_at, m.revision from membership m order by m.created_at`,
    );
    return { body: rows };
  }));
  api.post("/members", route("member.manage", async (req, _a, c) => {
    const role = oneOf(req.body, "role", ROLES);
    const invite = await inviteUser(auth, text(req.body, "email", 320), text(req.body, "name"));
    const { rows } = await c.query(
      "insert into membership (company_id, user_id, role) values (app_company_id(), $1, $2) returning id, user_id, role, revision",
      [invite.userId, role],
    );
    return { status: 201, body: { member: rows[0], setPasswordToken: invite.token, expiresAt: invite.expiresAt } };
  }));
  api.patch("/members/:id", route("member.manage", async (req, _a, c) => {
    const id = idParam(req);
    const role = oneOf(req.body, "role", ROLES);
    const grant = (req.body as { readinessGrant?: unknown }).readinessGrant === true;
    const { rows } = await c.query(
      `update membership set role = $1, readiness_grant = $2 where id = $3 and revision = $4 and revoked_at is null
       returning id, user_id, role, readiness_grant, revision`,
      [role, grant, id, revision(req.body)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "membership", id);
  }));
  api.delete("/members/:id", route("member.manage", async (req, a, c) => {
    const id = idParam(req);
    const { rows } = await c.query<{ user_id: string }>(
      "update membership set revoked_at = now() where id = $1 and revoked_at is null returning user_id",
      [id],
    );
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const ended = await revokeSessions(db, rows[0].user_id, a.companyId);
    return { body: { revoked: id, sessionsEnded: ended } };
  }));

  // ---------- audit ----------
  api.get("/audit", route("audit.read", async (_req, _a, c) => {
    const { rows } = await c.query(
      "select id, at, actor_user_id, action, table_name, record_id from audit_event order by id desc limit 100",
    );
    return { body: rows };
  }));

  // ---------- sources (CG18) ----------
  const sourceCols = "id, namespace, name, capability_mode, enabled, revision";
  api.get("/sources", route("source.read", async (_req, _a, c) => {
    const { rows } = await c.query(`select ${sourceCols} from source_definition order by namespace`);
    return { body: rows };
  }));
  api.post("/sources", route("source.manage", async (req, _a, c) => {
    const { rows } = await c.query(
      `insert into source_definition (company_id, namespace, name, capability_mode) values (app_company_id(), $1, $2, $3)
       returning ${sourceCols}`,
      [text(req.body, "namespace", 100), text(req.body, "name"), oneOf(req.body, "capabilityMode", MODES)],
    );
    return { status: 201, body: rows[0] };
  }));
  api.get("/sources/:id", route("source.read", async (req, _a, c) => {
    const { rows } = await c.query(`select ${sourceCols} from source_definition where id = $1`, [idParam(req)]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return { body: rows[0] };
  }));
  api.patch("/sources/:id", route("source.manage", async (req, _a, c) => {
    const id = idParam(req);
    const { rows } = await c.query(
      `update source_definition set name = $1, capability_mode = $2 where id = $3 and revision = $4 returning ${sourceCols}`,
      [text(req.body, "name"), oneOf(req.body, "capabilityMode", MODES), id, revision(req.body)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "source_definition", id);
  }));
  api.post("/sources/:id/records", route("source.manage", async (req, _a, c) => {
    const { rows } = await c.query(
      `insert into source_record (company_id, source_definition_id, raw_key, capability_mode)
       values (app_company_id(), $1, $2, $3) returning id, source_definition_id, raw_key, capability_mode`,
      [idParam(req), text(req.body, "rawKey", 200), oneOf(req.body, "capabilityMode", MODES)],
    );
    return { status: 201, body: rows[0] };
  }));

  // ---------- evidence: append-only (invariant 5, Dec. 20) ----------
  api.post("/evidence", route("evidence.append", async (req, a, c) => {
    const { rows } = await c.query(
      `insert into evidence (company_id, kind, capability_mode, captured_by) values (app_company_id(), $1, $2, $3)
       returning id, kind, capability_mode, captured_at`,
      [text(req.body, "kind", 60), oneOf(req.body, "capabilityMode", MODES), a.userId],
    );
    return { status: 201, body: rows[0] };
  }));
  api.get("/evidence/:id", route("evidence.read", async (req, _a, c) => {
    const { rows } = await c.query("select id, kind, capability_mode, captured_at, captured_by from evidence where id = $1", [idParam(req)]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return { body: rows[0] };
  }));

  api.use((_req, _res, next) => next(new HttpError(404, "not_found", "No such API route.")));
  // Errors: a known status and a short message; never a stack trace or SQL.
  api.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const known = error instanceof HttpError ? error : pgError(error);
    if (known) {
      res.status(known.status).json({ error: known.code, message: known.message });
      return;
    }
    if ((error as { type?: string }).type === "entity.parse.failed") {
      res.status(400).json({ error: "invalid", message: "The request body is not valid JSON." });
      return;
    }
    console.error("api error", error);
    res.status(500).json({ error: "server_error", message: "Something went wrong." });
  });
  return api;
}
