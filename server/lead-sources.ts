import { randomBytes } from "node:crypto";

import {
  checkLeadSourceLabel,
  isAddedLeadSourceKey,
  LEAD_SOURCES,
  type LeadSourceEntry,
  mergeLeadSources,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { obj } from "./agreements";
import { type Action, HttpError } from "./authorize";
import type { Handler } from "./http";
import { requireAcknowledged } from "./warnings";

/**
 * The company's lead sources (owner-finish-lead-sources; docs/briefs/owner-finish-lead-sources.md; migration 191).
 * Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner renames, adds, retires and restores lead sources in
 * Settings > Lists; built-ins keep their keys, a retired source stays on its old leads, and every change is in the history.
 *
 *   GET   /api/lead-sources          every member (company.read): key, label, builtIn, retired, revision, how many projects use it
 *   POST  /api/lead-sources          Owner/Admin (company.configure): { label, key? } adds a source (a repeat of the same key and name answers 200)
 *   PATCH /api/lead-sources/:key     Owner/Admin: { revision?, label?, retired? } renames, retires or restores
 *
 * Every company has a row for each built-in (migration 280, revision 1) and one for each added source. A project's source key is
 * project.lead_source itself (a built-in key or custom_ and 12 hex digits, with a foreign key to the list); its words come from the list,
 * so a rename shows on old projects too. project_lead_source stays as history and is no longer written.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

interface StoredRow { key: string; label: string; retired_at: Date | null; revision: number }

/** The company's list: the built-ins in order with the stored changes over them, then the added sources, oldest first. Retired ones are in it. */
export async function loadLeadSources(c: pg.PoolClient): Promise<(LeadSourceEntry & { revision: number })[]> {
  const { rows } = await c.query<StoredRow>("select key, label, retired_at, revision from company_lead_source order by created_at, key");
  const merged = mergeLeadSources(rows.map((r) => ({ key: r.key, label: r.label, retired: r.retired_at !== null })));
  const rev = new Map(rows.map((r) => [r.key, r.revision]));
  return merged.map((e) => ({ ...e, revision: rev.get(e.key) ?? 0 }));
}

/** The SQL that names a project's source key: project.lead_source (`p` is the project). The join is empty now; callers keep it in their queries. */
export const SOURCE_KEY_SQL = "p.lead_source";
export const SOURCE_JOIN_SQL = "";

/**
 * The words for a source key, or null when the key reads as it always did (a built-in nobody renamed): the caller then keeps its earlier
 * words, so a company with no stored changes gets exactly today's output.
 */
export function changedLabel(list: readonly LeadSourceEntry[], key: string): string | null {
  const e = list.find((x) => x.key === key);
  if (!e) return null;
  if (e.builtIn && e.label === (LEAD_SOURCES as Record<string, string>)[key]) return null;
  return e.label;
}

/** The label of any source key in the list; an unknown key reads as itself. */
export function labelOf(list: readonly LeadSourceEntry[], key: string): string {
  return list.find((x) => x.key === key)?.label ?? (LEAD_SOURCES as Record<string, string>)[key] ?? key;
}

/** The unique index on (company, lower(label)) in migration 191. */
const LABEL_INDEX = "company_lead_source_label";
const stale = () => new HttpError(409, "stale_revision", "This list changed since you read it. Reload and try again.");

export function registerLeadSourceRoutes(api: express.Router, route: Route): void {
  api.get("/lead-sources", route("company.read", async (_req, _a, c) => {
    const list = await loadLeadSources(c);
    const used = new Map(
      (await c.query<{ key: string; n: string }>(
        `select ${SOURCE_KEY_SQL} as key, count(*)::text as n from project p ${SOURCE_JOIN_SQL} where p.company_id = app_company_id() and p.deleted_at is null group by 1`,
      )).rows.map((r) => [r.key, Number(r.n)]),
    );
    return { body: { sources: list.map((e) => ({ key: e.key, label: e.label, builtIn: e.builtIn, retired: e.retired, revision: e.revision, projects: used.get(e.key) ?? 0 })) } };
  }));

  api.post("/lead-sources", route("company.configure", async (req, _a, c) => {
    const b = obj(req.body);
    for (const k of Object.keys(b)) if (k !== "label" && k !== "key") throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
    const key = b.key === undefined ? `custom_${randomBytes(6).toString("hex")}` : b.key;
    if (typeof key !== "string" || !isAddedLeadSourceKey(key)) throw new HttpError(400, "invalid", "key is custom_ and 12 hex digits.");
    const list = await loadLeadSources(c);
    const same = list.find((e) => e.key === key);
    const checked = checkLeadSourceLabel(b.label, list, same ? key : undefined);
    // The same key with the same name is a repeat of the same press: it answers what is stored.
    if (same) {
      if (!checked.ok || checked.label !== same.label) throw new HttpError(409, "key_reused", "That key was already used for a different source.");
      return { status: 200, body: { source: same, replayed: true } };
    }
    if (!checked.ok) throw new HttpError(400, "invalid", checked.message, { field: "label" });
    await c.query("savepoint lead_source_add");
    try {
      await c.query("insert into company_lead_source (company_id, key, label, created_by) values (app_company_id(), $1, $2, app_user_id())", [key, checked.label]);
    } catch (e) {
      if ((e as { code?: string }).code !== "23505") throw e;
      await c.query("rollback to savepoint lead_source_add");
      // Another press of the same key won the insert (primary key): answer as a sequential repeat would. Otherwise the name is taken (label index).
      const won = (await loadLeadSources(c)).find((x) => x.key === key);
      if (won) {
        if (won.label !== checked.label) throw new HttpError(409, "key_reused", "That key was already used for a different source.");
        return { status: 200, body: { source: won, replayed: true } };
      }
      throw new HttpError(400, "invalid", "That name is already in the list.", { field: "label" });
    }
    const added = (await loadLeadSources(c)).find((e) => e.key === key)!;
    return { status: 201, body: { source: added } };
  }));

  api.patch("/lead-sources/:key", route("company.configure", async (req, _a, c) => {
    const key = String(req.params.key);
    const b = obj(req.body);
    for (const k of Object.keys(b)) if (!["label", "retired", "revision", "acknowledge"].includes(k)) throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
    if (b.label === undefined && b.retired === undefined) throw new HttpError(400, "invalid", "Send a label or retired.");
    if (b.retired !== undefined && typeof b.retired !== "boolean") throw new HttpError(400, "invalid", "retired is true or false.", { field: "retired" });
    const list = await loadLeadSources(c);
    const entry = list.find((e) => e.key === key);
    if (!entry) throw new HttpError(404, "not_found", "Not found.");
    const label = b.label === undefined ? entry.label : (() => {
      const r = checkLeadSourceLabel(b.label, list, key);
      if (!r.ok) throw new HttpError(400, "invalid", r.message, { field: "label" });
      return r.label;
    })();
    const retired = b.retired === undefined ? entry.retired : b.retired;
    // revision: the stored row's; a built-in nobody changed yet has no row, and the list shows its revision as 0.
    const wanted = b.revision;
    if (!Number.isInteger(wanted) || (wanted as number) < 0) throw new HttpError(400, "invalid", "revision is required: the revision you read.");
    const current = entry.revision;
    if (wanted !== current) throw stale();
    if (label === entry.label && retired === entry.retired) return { body: { source: entry, unchanged: true } };
    // "Other" is where a lead with no named source goes: retiring it warns, and goes through once acknowledged.
    if (key === "other" && retired && !entry.retired) {
      await requireAcknowledged(c, { table: "company_lead_source", id: key, projectId: null }, [{
        key: "lead_source.retire_other",
        text: "Other is where a lead with no named source goes; new leads can still pick it after a warning.",
        values: { key },
      }], req.body);
    }
    await c.query("savepoint lead_source_set");
    try {
      if (entry.revision === 0) {
        // A built-in's first change stores its row. A restore of an unchanged built-in is not a change (handled above).
        await c.query(
          `insert into company_lead_source (company_id, key, label, created_by, retired_at) values (app_company_id(), $1, $2, app_user_id(), ${retired ? "now()" : "null"})`,
          [key, label],
        );
      } else {
        const r = await c.query(
          `update company_lead_source set label = $2, retired_at = ${retired ? "coalesce(retired_at, now())" : "null"}, retired_by = ${retired ? "coalesce(retired_by, app_user_id())" : "null"}
            where key = $1 and revision = $3`,
          [key, label, entry.revision],
        );
        if (!r.rowCount) throw stale();
      }
    } catch (e) {
      if ((e as { code?: string }).code !== "23505") throw e;
      await c.query("rollback to savepoint lead_source_set");
      // Only the label's unique index means "name taken". The primary key means another tab stored this built-in's row first (two tabs at revision 0).
      if ((e as { constraint?: string }).constraint !== LABEL_INDEX) throw stale();
      throw new HttpError(400, "invalid", "That name is already in the list.", { field: "label" });
    }
    return { body: { source: (await loadLeadSources(c)).find((e) => e.key === key)! } };
  }));
}
