import { ACCESS_AREAS, areaCell, defaultLevel, effectiveLevel, FIXED_LOCKS, type Level, type MemberRole, STORE_RULES, storeAllows, storeMax } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, AREA_ACTIONS, can, HttpError, mayWorkContacts } from "./authorize";
import { isUuid } from "./db";
import { type Handler, oneOf } from "./http";

/**
 * The permission store's engine (A14; plan 1.4a). The Owner or an Admin changes what a role may do on one area, and adds or removes
 * a permission for one person. Both are append-only with their history; a change applies at the person's next action because the
 * server reads the newest rows with the membership on every request (server/auth.ts). The screens (Settings, People) are A46 and A49.
 *
 *   GET  /api/permissions            the areas, the fixed locks, the stored role changes and added permissions, and the history
 *   POST /api/permissions/roles      { role, area, level: none | read | full }
 *   POST /api/permissions/members    { membershipId, area, level: read | full | removed }
 *   GET  /api/me/access              what the signed-in person's own role gives on every area (the "Your access" pane)
 *
 * A fixed lock refuses with its one-line reason, here and in the database (permission_cell_ok, migration 038).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const STORABLE_ROLES = ["project_manager", "estimator", "general_contractor"] as const;
const LEVELS = ["none", "read", "full"] as const;
const MEMBER_LEVELS = ["read", "full", "removed"] as const;

/** The reason a fixed lock gives for an area, or a plain one when the area takes this role or level no further. */
export function refusalFor(role: MemberRole, area: string, level: Level): string {
  const lock = FIXED_LOCKS.find((l) => l.areas.includes(area));
  if (lock) return `Locked: ${lock.line}.`;
  const rule = STORE_RULES[area];
  if (rule && !rule.roles.includes(role)) return "This area is never given to that role.";
  if (rule && level === "full" && rule.max === "read") return "This area opens to Read at most: recording a payment and approving a price are locked.";
  if (rule && level === "full" && STORE_RULES[area]?.grantFull?.includes(role)) return "Supplier prices are written only by a person who holds \"Sees internal costs\": add Full for that person after the grant, not for the whole role.";
  if (rule && level === "full") return "The database refuses this role's writes in this area, so the store does not claim them.";
  return "That permission cannot be stored.";
}

function areaOf(body: unknown): string {
  const area = (body as Record<string, unknown> | undefined)?.area;
  if (typeof area !== "string" || !ACCESS_AREAS.some((a) => a.area === area)) throw new HttpError(400, "invalid", "area is one of the access table's areas.");
  return area;
}

const currentRoleRows = async (c: pg.PoolClient) =>
  (await c.query<{ role: MemberRole; area: string; level: Level; created_by: string; created_at: Date }>(
    `select distinct on (role, area) role, area, level, created_by, created_at from role_permission order by role, area, seq desc`,
  )).rows;
const currentMemberRows = async (c: pg.PoolClient) =>
  (await c.query<{ membership_id: string; area: string; level: string; created_by: string; created_at: Date }>(
    `select distinct on (membership_id, area) membership_id, area, level, created_by, created_at from member_permission order by membership_id, area, seq desc`,
  )).rows.filter((r) => r.level !== "removed");

export function registerPermissionRoutes(api: express.Router, route: Route): void {
  api.get("/permissions", route("permission.manage", async (_req, _a, c) => {
    const history = await c.query(
      `select * from (
         select seq, 'role' as scope, role::text as who, area, level, created_by, created_at from role_permission
         union all select seq, 'member', membership_id::text, area, level, created_by, created_at from member_permission) h
       order by created_at desc, seq desc limit 200`,
    );
    return {
      body: {
        areas: ACCESS_AREAS.map((a) => ({
          area: a.area,
          label: a.label,
          cells: { project_manager: areaCell("project_manager", a.area), estimator: areaCell("estimator", a.area), general_contractor: areaCell("general_contractor", a.area) },
          storable: STORE_RULES[a.area] !== undefined,
          max: STORE_RULES[a.area]?.max ?? null,
          maxByRole: Object.fromEntries(STORABLE_ROLES.map((r) => [r, storeMax(r, a.area)])),
          roles: STORE_RULES[a.area]?.roles ?? [],
        })),
        locks: FIXED_LOCKS.map((l) => ({ id: l.id, line: l.line, allowed: l.allowed, areas: l.areas })),
        roleChanges: await currentRoleRows(c),
        added: await currentMemberRows(c),
        history: history.rows,
      },
    };
  }));

  api.post("/permissions/roles", route("permission.manage", async (req, _a, c) => {
    const role = oneOf(req.body, "role", STORABLE_ROLES);
    const level = oneOf(req.body, "level", LEVELS);
    const area = areaOf(req.body);
    if (!storeAllows(role, area, level)) throw new HttpError(403, "locked", refusalFor(role, area, level));
    const { rows } = await c.query("insert into role_permission (company_id, role, area, level, created_by) values (app_company_id(), $1, $2, $3, app_user_id()) returning seq, role, area, level, created_at", [role, area, level]);
    return { status: 201, body: { change: rows[0], defaultLevel: defaultLevel(role, area) } };
  }));

  api.post("/permissions/members", route("permission.manage", async (req, _a, c) => {
    const membershipId = (req.body as { membershipId?: unknown } | undefined)?.membershipId;
    if (typeof membershipId !== "string" || !isUuid(membershipId)) throw new HttpError(400, "invalid", "membershipId is required.");
    const level = oneOf(req.body, "level", MEMBER_LEVELS);
    const area = areaOf(req.body);
    const { rows: m } = await c.query<{ role: MemberRole; internalCostGrant: boolean }>("select role, internal_cost_grant as \"internalCostGrant\" from membership where id = $1 and revoked_at is null", [membershipId]);
    if (!m[0]) throw new HttpError(404, "not_found", "Not found.");
    if (level !== "removed" && !storeAllows(m[0].role, area, level, { internalCostGrant: m[0].internalCostGrant })) throw new HttpError(403, "locked", refusalFor(m[0].role, area, level));
    const { rows } = await c.query(
      "insert into member_permission (company_id, membership_id, area, level, created_by) values (app_company_id(), $1, $2, $3, app_user_id()) returning seq, membership_id, area, level, created_at",
      [membershipId, area, level],
    );
    return { status: 201, body: { change: rows[0] } };
  }));

  // "Your access": the person's own level on every area, as the server answers it (A14 review round 1).
  api.get("/me/access", route("company.read", async (_req, a: Actor) => ({
    body: {
      role: a.role,
      // What the screens ask of the server instead of a role name: may the person log a call (the New menu's Log a contact), and the person's level on
      // the Reports area ("none", "read" or "full": the Reports page draws the Owner's board for full, the Sales board for read, the refusal panel for none; A48b).
      may: { logCall: mayWorkContacts(a, true), reports: effectiveAccess(a, "reports") },
      areas: ACCESS_AREAS.map((x) => ({ area: x.area, label: x.label, cell: areaCell(a.role, x.area), level: effectiveAccess(a, x.area), partial: partialRights(a, x.area) })),
    },
  })));
}

/**
 * The Full actions of an area a person can do while the area as a whole is not Full (the Project manager records site reviews though he
 * does not schedule; Sales create leads though they cannot list jobs). A46 shows these as "can do part of this".
 */
export function partialRights(a: Actor, area: string): Action[] {
  const acts = AREA_ACTIONS[area];
  if (!acts || a.role === "owner_admin" || a.role === "crew" || effectiveAccess(a, area) === "full") return [];
  return acts.full.filter((x) => can(a, x));
}

/**
 * The level one area really gives this person: what can() answers for the area's actions, not the table's cell. So a withheld cell, an
 * added permission, a grant, the amounts rule and a fixed lock all show as the server decides them. An area with actions is Full when
 * its read check and all its Full actions are allowed, Read when only the read check is, else none. An area with no action yet (screens built later) reads
 * the lock and then the stored rules.
 */
export function effectiveAccess(a: Actor, area: string): Level {
  if (a.role === "owner_admin") return "full";
  if (a.role === "crew") return "none";
  if (area === "approve") return can(a, "estimate.approve") ? "full" : "none";
  const lock = FIXED_LOCKS.find((l) => l.areas.includes(area));
  if (lock && !lock.allowed.includes(a.role)) return "none";
  // Leads has no read action of its own: reading leads is reading the job list (listing it in AREA_ACTIONS would open the list to Sales).
  const acts = area === "leads" ? { ...AREA_ACTIONS.leads!, read: ["project.read" as Action] } : AREA_ACTIONS[area];
  if (acts) {
    // Read must pass first. Full needs every Full action of the area (round 3: "any one" over-reported Leads for Sales, who cannot list jobs,
    // and Production for the Project manager, who cannot schedule). What a person can do in a part of an area shows in `partialRights`.
    if (acts.read.length > 0 && acts.read.every((x) => can(a, x))) {
      if (acts.full.length > 0) return acts.full.every((x) => can(a, x)) ? "full" : "read";
      // An area with no Full action yet (Maps: the property writes are the Owner's until A15) takes its Full from the cell's stored or default level.
      return effectiveLevel(a.role, area, { ...a.stored, internalCostGrant: a.internalCostGrant }) === "full" ? "full" : "read";
    }
    // An empty action list says nothing: the cell's stored or default level decides.
    if (acts.read.length === 0) return effectiveLevel(a.role, area, { ...a.stored, internalCostGrant: a.internalCostGrant });
    return "none";
  }
  return effectiveLevel(a.role, area, { ...a.stored, internalCostGrant: a.internalCostGrant });
}
