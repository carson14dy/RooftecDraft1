import type express from "express";
import type pg from "pg";

import { type Auth, resolveActor, viewableMembers } from "./auth";
import { HttpError } from "./authorize";
import { withTenant } from "./db";
import { headersOf } from "./http";

/**
 * View as (A16b; plan 1.4, 1.4a): the Owner's or an Admin's read-only preview, held by the server. The flag is one column on the
 * server's own session record (auth_session."viewAsMembershipId", migration 046), written only here through Better Auth's own adapter,
 * as the active company is. No header, cookie or body value turns it on: the browser names a person and the server checks that the
 * person is an active Project manager, Sales or General contractor of the session's company and that the session's own membership is
 * an Owner/Admin (never the previewed person's). While it is set, resolveActor answers with that person's actor, so a read is the
 * person's own read; a write is refused before any route runs (api.ts), with the one line below.
 *
 *   POST   /api/view-as   { membershipId }   start (or switch) a preview; an audit row records it
 *   DELETE /api/view-as                      stop it; an audit row records it
 *
 * Both answer for the session's real person (resolveActor with real: true), so a preview never blocks its own end.
 */

/** The refusal for any write while previewing; the word files carry it as app.viewing-as-x-read-only. */
export const viewAsReadOnly = (name: string): string => `Viewing as ${name.trim().split(/\s+/)[0] || "this person"}: read only`;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
/** The only changes a preview allows: stopping it, and ending the session (sign-out; Better Auth's other routes change the real person). */
const ALLOWED_WRITES = new Set(["/view-as", "/auth/sign-out"]);

type Who = { id: string; name: string; role: string };

/** One audit row for the start (insert) or stop (delete) of a preview, by the real Owner, in the caller's tenant transaction. */
const logView = (c: pg.PoolClient, sessionId: string, action: "insert" | "delete", who: Who) =>
  c.query("insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after) values (app_company_id(), app_user_id(), $1, 'view_as', $2, $3, $4)", [
    action,
    sessionId,
    action === "delete" ? who : null,
    action === "insert" ? who : null,
  ]);

/**
 * Express middleware, ahead of Better Auth's routes and every other route: any request that changes something is refused while the
 * session is previewing someone, apart from ALLOWED_WRITES (an exact path check). Signing out also writes the stop row.
 */
export const refuseWritesWhileViewing = (auth: Auth, db: pg.Pool): express.RequestHandler => async (req, _res, next) => {
  if (SAFE_METHODS.has(req.method)) return next();
  try {
    const actor = await resolveActor(auth, db, headersOf(req));
    if (!actor?.viewingAs) return next();
    if (!ALLOWED_WRITES.has(req.path)) throw new HttpError(403, "view_as_read_only", viewAsReadOnly(actor.viewingAs.name));
    if (req.path === "/auth/sign-out") {
      const sessionId = (await auth.api.getSession({ headers: headersOf(req) }))?.session.id;
      if (sessionId) await withTenant(db, { companyId: actor.companyId, userId: actor.viewingAs.realUserId }, (c) => logView(c, sessionId, "delete", { id: actor.membershipId, name: actor.viewingAs!.name, role: actor.role }));
    }
    next();
  } catch (error) {
    next(error);
  }
};

export function registerViewAsRoutes(api: express.Router, deps: { auth: Auth; db: pg.Pool }): void {
  const { auth, db } = deps;

  /**
   * Changes the preview as the session's real Owner/Admin: `next` is the person to preview, or null to stop. The audit row is written in
   * the transaction; the session flag moves after the commit, so a flag never exists without its row.
   */
  const change =
    (pick: (req: express.Request, people: Awaited<ReturnType<typeof viewableMembers>>) => { id: string; name: string; role: string } | null): express.RequestHandler =>
    async (req, res, next) => {
      try {
        const headers = headersOf(req);
        const real = await resolveActor(auth, db, headers, { real: true });
        if (!real) throw new HttpError(401, "unauthenticated", "Sign in first.");
        if (real.role !== "owner_admin") throw new HttpError(403, "forbidden", "Your role does not allow this.");
        const session = (await auth.api.getSession({ headers }))!.session as { id: string; viewAsMembershipId?: string | null };
        const before = session.viewAsMembershipId ?? null;
        const target = await withTenant(db, { companyId: real.companyId, userId: real.userId }, async (c) => {
          const people = await viewableMembers(c);
          const next = pick(req, people);
          // The stop row is written even when the previewed person is no longer viewable (revoked or promoted).
          const was = people.find((p) => p.id === before);
          if (before && (!next || next.id !== before)) await logView(c, session.id, "delete", was ? { id: was.id, name: was.name, role: was.role } : { id: before, name: "", role: "" });
          if (next && next.id !== before) await logView(c, session.id, "insert", next);
          return next;
        });
        const ctx = await auth.$context;
        await ctx.adapter.update({ model: "session", where: [{ field: "id", value: session.id }], update: { viewAsMembershipId: target?.id ?? null } });
        res.json({ viewing: target ? { id: target.id, name: target.name, role: target.role } : null });
      } catch (error) {
        next(error);
      }
    };

  api.post("/view-as", change((req, people) => {
    const id = (req.body as Record<string, unknown> | undefined)?.membershipId;
    const who = typeof id === "string" ? people.find((p) => p.id === id) : undefined;
    if (!who) throw new HttpError(404, "not_found", "Not found.");
    return who;
  }));
  api.delete("/view-as", change(() => null));
}
