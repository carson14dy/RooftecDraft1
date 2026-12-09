import { canonicalJson, formatJobNumber } from "@rooftec/domain";
import type pg from "pg";

import { type Action, type Actor, can, HttpError } from "../authorize";
import { isUuid } from "../db";
import type { Handler } from "../http";
import { nowMs } from "../clocks";
import { sha256Hex } from "../quote-pdf";
import { idempotency } from "../quotes";
import type express from "express";

/** Shared by the Tools page's notes, tasks and lists (A21). Every row is the calling member's own: each query filters on the member. */

export type Route = (action: Action, handler: Handler) => express.RequestHandler;

export const body = (req: { body?: unknown }): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? (req.body as Record<string, unknown>) : {});

// Plain text: no control character but a tab, a line feed and a carriage return (a NUL is not storable). No HTML is made or stored; the page draws the text escaped.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

/** A text field: a string of at most `max` characters; trimmed when `trim`. `null` for an absent or null field when optional. */
export function plain(b: Record<string, unknown>, key: string, max: number, opts: { required?: boolean; trim?: boolean } = {}): string | undefined {
  const v = b[key];
  if (v === undefined) {
    if (opts.required) throw new HttpError(400, "invalid", `${key} is required.`);
    return undefined;
  }
  if (typeof v !== "string" || v.length > max || CONTROL.test(v)) throw new HttpError(400, "invalid", `${key} is plain text of at most ${max} characters.`);
  const out = (opts.trim === false ? v : v.trim()).normalize("NFC");
  if (opts.required && !out.trim()) throw new HttpError(400, "invalid", `${key} is required.`);
  return out;
}

/** An optional id: undefined when absent, null when cleared, else a lower-case uuid. */
export function optionalId(b: Record<string, unknown>, key: string): string | null | undefined {
  const v = b[key];
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!isUuid(v)) throw new HttpError(400, "invalid", `${key} must be an id, or null.`);
  return v.toLowerCase();
}

/** The idempotency key of a create: the house rule (8 to 200 characters, no reserved "receipt:" prefix), from server/quotes.ts as the other route modules use it. */
export const keyOf = (b: Record<string, unknown>): string => idempotency(b);

export const hashOf = (v: unknown): string => sha256Hex(canonicalJson(v));

/** The job a note or task links to: in the caller's company (row-level security) and one the caller may read (the job page's own rule, project.read). */
export async function checkProject(c: pg.PoolClient, actor: Actor, projectId: string | null | undefined): Promise<void> {
  if (!projectId) return;
  if (!can(actor, "project.read")) throw new HttpError(403, "forbidden", "Your role does not allow reading that job.");
  const { rows } = await c.query("select 1 from project where id = $1", [projectId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "That job was not found.");
}

/** The job number of each linked project, as "P-" and its number, by project id. */
export async function jobNumbers(c: pg.PoolClient, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => x !== null))];
  if (wanted.length === 0) return new Map();
  const { rows } = await c.query<{ id: string; job_number: number }>("select id, job_number from project where id = any($1::uuid[])", [wanted]);
  return new Map(rows.map((r) => [r.id, formatJobNumber(r.job_number)]));
}

/** The company's day today, YYYY-MM-DD, in its own time zone (from the database's instant; never the process's zone). */
export async function companyToday(c: pg.PoolClient): Promise<string> {
  const { rows } = await c.query<{ time_zone: string }>("select time_zone from company where id = app_company_id()");
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone: rows[0]!.time_zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(Number(await nowMs(c))));
  } catch (e) {
    if (e instanceof RangeError) throw new HttpError(409, "time_zone_invalid", "The company's time zone is not set or is not valid. Set it in Settings, then try again.");
    throw e;
  }
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** An update that matched nothing: not the caller's own row (404) or a revision that moved on (409). */
export async function staleOrNotMine(c: pg.PoolClient, table: "tool_list" | "tool_task" | "tool_note", id: string, membershipId: string): Promise<never> {
  const { rows } = await c.query<{ revision: number }>(`select revision from ${table} where id = $1 and membership_id = $2`, [id, membershipId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${rows[0].revision}.`);
}

/** A replayed create: the row this key made for this member when the content matches; null when the key is new; 409 when it was used for something else. */
export async function replayOf(c: pg.PoolClient, table: "tool_list" | "tool_task" | "tool_note", membershipId: string, key: string, requestSha256: string): Promise<string | null> {
  const { rows } = await c.query<{ id: string; request_sha256: string }>(`select id, request_sha256 from ${table} where membership_id = $1 and idempotency_key = $2`, [membershipId, key]);
  if (!rows[0]) return null;
  if (rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
  return rows[0].id;
}
