import { roleLabel } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { DEFAULT_LANGUAGE, FIRST_TEAM, type Language, checkName, sameName } from "../app/lib/people";
import type { CompanyChoice, RevenueSwitch, TeamChoice, ViewerRecord } from "../app/lib/viewer";
import type { Auth } from "./auth";
import { type Action, HttpError, type Role } from "./authorize";
import { type Handler, headersOf, idParam, revision, staleOrMissing } from "./http";
import { revenueSwitches, revenueTotalsOn } from "./visibility";

/**
 * Names, people, companies and teams (A13; plan 1.4j, rows W39 and W57).
 *
 * - The person: `readPerson` reads the signed-in member once, inside the tenant context, for /api/me and for the office
 *   layout's viewer (server/viewer.ts), so a page load reads it one time. The person's name comes from the account through
 *   company_member_names() (the request login has no rights on the account tables); the language is the membership's.
 * - Companies: the list is the person's own live memberships (my_companies(), migration 035), so a member sees only their
 *   own companies. Rename and add keep the display name only (60 characters, the design's rule); the legal values are A18b.
 *   Renaming and adding are the Owner/Admin's (company.configure). Switching moves the session's active company to another
 *   company the person belongs to; the role there decides what they can do, read fresh on every request.
 * - Teams: a small table; every company starts with "Team 1". Owner/Admin adds and renames, and picks the team the header
 *   shows (membership.team_id; null is the company's oldest team).
 */

export interface Person {
  id: string;
  userId: string;
  name: string;
  role: Role;
  /** Whether this Owner/Admin is the Owner (A14). */
  isOwner: boolean;
  language: Language;
  companyId: string;
  companyName: string;
  companyRevision: number;
  teamId: string;
  teamName: string;
  companies: CompanyChoice[];
  teams: TeamChoice[];
  /** Whether company totals are on for this person's role (A16a). */
  revenueTotals: boolean;
  /** The four switches with their holders: the Owner's or an Admin's to change, so only they are sent (A16a). */
  revenueSwitches?: RevenueSwitch[];
}

/** The signed-in member as one read inside the tenant context, or null when the membership is not live. */
export async function readPerson(c: pg.PoolClient, userId: string, companyId: string): Promise<Person | null> {
  const m = await c.query<{ id: string; role: Role; is_owner: boolean; language: Language; team_id: string | null }>(
    "select id, role, is_owner, language, team_id from membership where user_id = app_user_id() and revoked_at is null",
  );
  const me = m.rows[0];
  if (!me) return null;
  const who = await c.query<{ name: string }>("select name from company_member_names() where user_id = app_user_id()");
  const co = await c.query<{ name: string; revision: number }>("select name, revision from company where id = app_company_id()");
  const teams = await c.query<{ id: string; name: string; revision: number }>("select id, name, revision from team order by created_at, id");
  const mine = await c.query<{ id: string; name: string }>("select id, name from my_companies()");
  const company = co.rows[0];
  if (!company) return null;
  const team = teams.rows.find((t) => t.id === me.team_id) ?? teams.rows[0];
  return {
    id: me.id,
    userId,
    name: who.rows[0]?.name ?? "",
    role: me.role,
    isOwner: me.is_owner,
    language: me.language ?? DEFAULT_LANGUAGE,
    companyId,
    companyName: company.name,
    companyRevision: company.revision,
    teamId: team?.id ?? "",
    teamName: team?.name ?? FIRST_TEAM,
    companies: mine.rows.map((r) => ({ id: r.id, name: r.name, current: r.id === companyId })),
    teams: teams.rows.map((t) => ({ id: t.id, name: t.name, revision: t.revision, current: t.id === team?.id })),
    revenueTotals: await revenueTotalsOn(c, me.role),
    ...(me.role === "owner_admin" ? { revenueSwitches: await revenueSwitches(c) } : {}),
  };
}

/** What the shell reads for the viewer (app/lib/viewer.ts): the person, without the account's other fields. */
export function viewerRecordOf(p: Person): ViewerRecord {
  return {
    userId: p.userId,
    id: p.id,
    name: p.name,
    role: p.role,
    isOwner: p.isOwner,
    language: p.language,
    companyId: p.companyId,
    companyName: p.companyName,
    companyRevision: p.companyRevision,
    teamId: p.teamId,
    teamName: p.teamName,
    companies: p.companies,
    teams: p.teams,
    revenueTotals: p.revenueTotals,
    ...(p.revenueSwitches ? { revenueSwitches: p.revenueSwitches } : {}),
  };
}

/** A name from a request body: trimmed, 1 to 60 characters, or 400 with the design's sentence. */
export function nameFrom(body: unknown, kind: "company" | "team"): string {
  const checked = checkName((body as Record<string, unknown> | undefined)?.name, kind);
  if (!checked.ok) throw new HttpError(400, "invalid", checked.message);
  return checked.name;
}

/** Refuses a company name that one of the person's other companies already has (any letter case), as the design does. */
export async function refuseDuplicateCompany(c: pg.PoolClient, name: string, exceptId: string | null): Promise<void> {
  // A per-person lock to the end of the transaction, taken before the read, so parallel adds and renames of this person's
  // company names are checked one at a time (the same key add_company takes, migration 035).
  await c.query("select pg_advisory_xact_lock(hashtextextended('companies:' || app_user_id(), 0))");
  const { rows } = await c.query<{ id: string; name: string }>("select id, name from my_companies()");
  if (rows.some((r) => r.id !== exceptId && sameName(r.name, name))) {
    throw new HttpError(409, "duplicate_name", "A company with that name already exists.");
  }
}

/** The signed-in session's id, to move its active company. */
async function sessionIdOf(auth: Auth, req: express.Request): Promise<string> {
  const found = await auth.api.getSession({ headers: headersOf(req) });
  if (!found) throw new HttpError(401, "unauthenticated", "Sign in first.");
  return found.session.id;
}

/** Points one session at another company the person belongs to (the sign-in login's own adapter, as revokeSessions does). */
export async function setActiveCompany(auth: Auth, sessionId: string, companyId: string): Promise<void> {
  const ctx = await auth.$context;
  await ctx.adapter.update({ model: "session", where: [{ field: "id", value: sessionId }], update: { activeCompanyId: companyId } });
}

/** A device label from a user agent: browser on system, or "Unknown device". Small and local; no library. */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const system = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X|Macintosh/.test(ua) ? "Mac" : /CrOS/.test(ua) ? "ChromeOS" : /Linux/.test(ua) ? "Linux" : null;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\/|FxiOS/.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : null;
  return browser && system ? `${browser} on ${system}` : (browser ?? system ?? "Unknown device");
}

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export function registerPeopleRoutes(api: express.Router, route: Route, deps: { auth: Auth }): void {
  const { auth } = deps;

  // ---------- me ----------
  // Any member. The shell reads the same record on the server for the office layout.
  api.get("/me", route("company.read", async (_req, a, c) => {
    const p = await readPerson(c, a.userId, a.companyId);
    if (!p) throw new HttpError(401, "unauthenticated", "Sign in first.");
    return {
      body: {
        id: p.id,
        userId: p.userId,
        name: p.name,
        companyId: p.companyId,
        companyName: p.companyName,
        role: p.role,
        roleLabel: roleLabel(p.role, p.isOwner),
        isOwner: p.isOwner,
        language: p.language,
        teamId: p.teamId,
        teamName: p.teamName,
        readinessGrant: a.readinessGrant,
        internalCostGrant: a.internalCostGrant,
        historyConfirmGrant: a.historyConfirmGrant,
        revenueTotals: p.revenueTotals,
      },
    };
  }));

  // ---------- devices and last active (A46) ----------
  // One row per live session of this member in this company: a device label and the last-seen time. Never the IP or the
  // token. The Owner or an Admin reads anyone's; every other person reads only their own (403 for another's).
  api.get("/members/:id/devices", route("company.read", async (req, a, c) => {
    const id = idParam(req);
    let userId = a.userId;
    if (id !== a.membershipId) {
      if (a.role !== "owner_admin") throw new HttpError(403, "own_devices_only", "You see only your own devices.");
      const found = await c.query<{ user_id: string }>("select user_id from membership where id = $1", [id]);
      if (!found.rows[0]) throw new HttpError(404, "not_found", "Not found.");
      userId = found.rows[0].user_id;
    }
    const ctx = await auth.$context;
    const sessions = await ctx.adapter.findMany<{ userAgent?: string | null; updatedAt: Date | string }>({
      model: "session",
      where: [
        { field: "userId", value: userId },
        { field: "activeCompanyId", value: a.companyId },
      ],
    });
    const devices = sessions
      .map((s) => ({ label: deviceLabel(s.userAgent), lastSeen: new Date(s.updatedAt).toISOString() }))
      .sort((x, y) => y.lastSeen.localeCompare(x.lastSeen));
    return { body: { lastActive: devices[0]?.lastSeen ?? null, devices } };
  }));

  // ---------- companies ----------
  const companyView = (p: Person) => ({
    current: p.companyId,
    companies: p.companies.map((x) => ({ id: x.id, name: x.name, current: x.current })),
  });
  api.get("/companies", route("company.read", async (_req, a, c) => {
    const p = await readPerson(c, a.userId, a.companyId);
    if (!p) throw new HttpError(401, "unauthenticated", "Sign in first.");
    return { body: companyView(p) };
  }));
  // Adds a company and switches this session to it ("You switch to it right away. It starts empty."). Owner/Admin only.
  api.post("/companies", route("company.configure", async (req, a, c) => {
    const name = nameFrom(req.body, "company");
    const sessionId = await sessionIdOf(auth, req);
    await refuseDuplicateCompany(c, name, null);
    const { rows } = await c.query<{ id: string }>("select add_company($1) as id", [name]);
    const id = rows[0]!.id;
    // The session moves after the transaction commits (afterCommit): a failed commit leaves the person where they were.
    const body = { id, name, switched: true };
    return {
      status: 201,
      body,
      afterCommit: async () => {
        try {
          await setActiveCompany(auth, sessionId, id);
        } catch {
          body.switched = false; // the company exists; the person stays in the current one and can switch
        }
      },
    };
  }));
  // Renames the company this request acts for. Another company's id, or one of the person's others, is not found: a
  // rename acts on the current company only (switch first).
  api.patch("/companies/:id", route("company.configure", async (req, a, c) => {
    const id = idParam(req);
    if (id !== a.companyId) throw new HttpError(404, "not_found", "Not found.");
    const name = nameFrom(req.body, "company");
    await refuseDuplicateCompany(c, name, id);
    const { rows } = await c.query<{ id: string; name: string; revision: number }>(
      "update company set name = $1 where id = app_company_id() and revision = $2 returning id, name, revision",
      [name, revision(req.body)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "company", a.companyId);
  }));
  // Moves this session to another company the person belongs to. Anyone's own companies; nobody else's (404).
  api.post("/companies/:id/switch", route("company.read", async (req, _a, c) => {
    const id = idParam(req);
    const { rows } = await c.query("select 1 from my_companies() where id = $1", [id]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    await setActiveCompany(auth, await sessionIdOf(auth, req), id);
    return { body: { id, switched: true } };
  }));

  // ---------- teams ----------
  const teamCols = "id, name, revision";
  api.get("/teams", route("company.read", async (_req, a, c) => {
    const p = await readPerson(c, a.userId, a.companyId);
    if (!p) throw new HttpError(401, "unauthenticated", "Sign in first.");
    return { body: { current: p.teamId, teams: p.teams } };
  }));
  const duplicateTeam = (error: unknown): never => {
    if ((error as { code?: string }).code === "23505") throw new HttpError(409, "duplicate_name", "A team with that name already exists.");
    throw error;
  };
  // Adds a team and makes it the person's own ("You switch to it right away. It starts empty."). Owner/Admin only.
  api.post("/teams", route("company.configure", async (req, a, c) => {
    const name = nameFrom(req.body, "team");
    const made = await c.query<{ id: string; name: string; revision: number }>(
      `insert into team (company_id, name) values (app_company_id(), $1) returning ${teamCols}`,
      [name],
    ).catch(duplicateTeam);
    await c.query("update membership set team_id = $1 where id = $2", [made.rows[0]!.id, a.membershipId]);
    return { status: 201, body: { ...made.rows[0]!, current: true } };
  }));
  api.patch("/teams/:id", route("company.configure", async (req, a, c) => {
    const id = idParam(req);
    const name = nameFrom(req.body, "team");
    const { rows } = await c.query<{ id: string; name: string; revision: number }>(
      `update team set name = $1 where id = $2 and revision = $3 returning ${teamCols}`,
      [name, id, revision(req.body)],
    ).catch(duplicateTeam);
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "team", id);
  }));
  // The team the header shows for this person. Owner/Admin picks (the database lets only an Owner/Admin change a membership).
  api.post("/teams/:id/switch", route("company.configure", async (req, a, c) => {
    const id = idParam(req);
    const found = await c.query("select 1 from team where id = $1", [id]);
    if (!found.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    await c.query("update membership set team_id = $1 where id = $2", [id, a.membershipId]);
    return { body: { id, switched: true } };
  }));
}
