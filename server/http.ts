import type { Request } from "express";
import type pg from "pg";

import { type Actor, HttpError } from "./authorize";
import { isUuid } from "./db";

/** Request helpers shared by the API routes: validation, revision conflicts and database errors. */

/** Tables whose rows carry a revision that updates must quote (invariant 7). */
export type RevisedTable =
  | "company"
  | "team"
  | "membership"
  | "source_definition"
  | "property"
  | "contact"
  | "contact_point"
  | "project"
  | "project_stage_status"
  | "appointment"
  | "structure"
  | "roof_section"
  | "product"
  | "estimate_version"
  | "agreement"
  | "delivery"
  | "crew_member"
  | "supplier";

export type Handler = (req: Request, actor: Actor, db: pg.PoolClient) => Promise<{ status?: number; body: unknown; afterCommit?: () => Promise<void> }>;

export const ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor", "crew"] as const;
export const MODES = ["simulated", "manual", "live"] as const;

export function headersOf(req: Request): Headers {
  const h = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) h.append(key, v);
    else if (typeof value === "string") h.set(key, value);
  }
  return h;
}

export function text(body: unknown, key: string, max = 200): string {
  const v = (body as Record<string, unknown> | undefined)?.[key];
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new HttpError(400, "invalid", `${key} is required.`);
  return v.trim();
}

/** The largest revision a column can hold (integer). */
const MAX_REVISION = 2_147_483_647;

export function revision(body: unknown): number {
  const v = (body as Record<string, unknown> | undefined)?.revision;
  if (!Number.isInteger(v) || (v as number) < 1 || (v as number) > MAX_REVISION) throw new HttpError(400, "invalid", "revision is required: the revision you read.");
  return v as number;
}

export function oneOf<T extends string>(body: unknown, key: string, values: readonly T[]): T {
  const v = (body as Record<string, unknown> | undefined)?.[key];
  if (typeof v !== "string" || !values.includes(v as T)) throw new HttpError(400, "invalid", `${key} must be one of ${values.join(", ")}.`);
  return v as T;
}

/** The :id of a route, in lower case as the database writes a uuid as text (review F18). */
export function idParam(req: Request): string {
  const id = req.params.id;
  if (!isUuid(id)) throw new HttpError(404, "not_found", "Not found.");
  return id.toLowerCase();
}

/** An update that matched nothing: either the record is not ours (404) or its revision moved on (409). */
export async function staleOrMissing(db: pg.PoolClient, table: RevisedTable, id: string): Promise<never> {
  const { rows } = await db.query<{ revision: number }>(`select revision from ${table} where id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  // A28: who made the newer write and when, from the record's newest audit row (null when nothing is on record).
  const { rows: last } = await db.query<{ at: Date; name: string | null }>(
    `select e.at, (select n.name from company_member_names() n where n.user_id = e.actor_user_id) as name
       from audit_event e where e.table_name = $1 and e.record_id = $2 order by e.id desc limit 1`,
    [table, id],
  );
  const details = { changedBy: last[0]?.name ?? null, changedAt: last[0] ? last[0].at.toISOString() : null };
  throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${rows[0].revision}.`, { details });
}

export function pgError(error: unknown): HttpError | null {
  const code = (error as { code?: string }).code;
  // A trigger's conflict with the current state of a quote chain (T12). The trigger's text starts with the code the
  // route answers for the same conflict ("version_accepted: ..."), which becomes the error code; the rest is the
  // message, written for people, naming no SQL (review F17).
  if (code === "RT409") {
    const text = String((error as { message?: string }).message ?? "That conflicts with the record's current state.");
    // 031's sign-off refusal names the line and its blocker: "not_ready: crew:work_order_not_accepted".
    const notReady = /^not_ready: ([a-z_]+):([a-z_0-9]+)$/.exec(text);
    if (notReady) {
      const [, line, blocker] = notReady;
      return new HttpError(409, "not_ready", `Not ready: ${line!.replace(/_/g, " ")} (${blocker}).`, { line, blocker });
    }
    const coded = /^([a-z][a-z_]*): (.+)$/s.exec(text);
    if (!coded) return new HttpError(409, "conflict", text);
    const rest = coded[2]!;
    return new HttpError(409, coded[1]!, rest.charAt(0).toUpperCase() + rest.slice(1));
  }
  if (code === "23503") return new HttpError(404, "not_found", "A referenced record was not found in your company.");
  if (code === "23505") return new HttpError(409, "duplicate", "That record already exists.");
  if (code === "23514" || code === "22P02") return new HttpError(400, "invalid", "That value is not allowed.");
  // A value that passed the route's checks but does not fit its column: a client error, never a 500 (review F12).
  if (code === "22003") return new HttpError(400, "invalid", "That number is too large.");
  if (code === "22007" || code === "22008") return new HttpError(400, "invalid", "That date and time is not valid.");
  // A zone offset or name PostgreSQL cannot read (T13 review F34).
  if (code === "22009") return new HttpError(400, "invalid", "That time zone offset is not valid.");
  if (code === "22023") return new HttpError(400, "invalid", "That value is not valid.");
  // The document backstop (018) refused owner text that would print on a customer document: a conflict the owner can fix.
  if (code === "42501") {
    const text = String((error as { message?: string }).message ?? "");
    const m = /^internal_figure: (.+)$/s.exec(text);
    if (m) return new HttpError(409, "internal_figure", m[1]!.charAt(0).toUpperCase() + m[1]!.slice(1));
    // A15 (migration 042): the General contractor's write on a job that is not assigned to him.
    const scoped = /^(not_assigned|not_your_job): (.+)$/s.exec(text);
    if (scoped) return new HttpError(403, scoped[1]!, scoped[2]!);
    return new HttpError(403, "forbidden", "Not allowed.");
  }
  return null;
}

/** An optional trimmed text field: undefined when absent or blank. */
export function optionalText(body: unknown, key: string, max = 2000): string | undefined {
  const v = (body as Record<string, unknown> | undefined)?.[key];
  if (v === undefined || v === null || (typeof v === "string" && !v.trim())) return undefined;
  if (typeof v !== "string" || v.length > max) throw new HttpError(400, "invalid", `${key} must be text of at most ${max} characters.`);
  return v.trim();
}

/**
 * Who made the newer write and when, from the record's newest audit row (null when nothing is on record). A 409's `details`
 * carries it, so the writer can be told "changed by X at T" (A30: the inspection and measurement chains; staleOrMissing above has the same query inline, as A28 wrote it).
 */
export async function changeDetails(db: pg.PoolClient, table: string, id: string): Promise<{ changedBy: string | null; changedAt: string | null }> {
  const { rows: last } = await db.query<{ at: Date; name: string | null }>(
    `select e.at, (select n.name from company_member_names() n where n.user_id = e.actor_user_id) as name
       from audit_event e where e.table_name = $1 and e.record_id = $2 order by e.id desc limit 1`,
    [table, id],
  );
  return { changedBy: last[0]?.name ?? null, changedAt: last[0] ? last[0].at.toISOString() : null };
}
