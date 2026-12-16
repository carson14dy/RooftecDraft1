import { createHash } from "node:crypto";
import type pg from "pg";

import { type AckSubject, type AckWarning, type AckWarningView, WARNING_KEY, fingerprintText } from "../packages/domain/src/acknowledge";
import { HttpError } from "./authorize";

export type Subject = AckSubject;
export type Warning = AckWarning;
export type WarningView = AckWarningView;

/**
 * Warnings that never stop an action (legal1; docs/spec/acknowledge.md). A route computes its warnings, then calls requireAcknowledged inside its
 * transaction before the write. A warning the person has not acknowledged answers 409 "acknowledge_required" with every warning; the screen shows
 * them with an Acknowledge button and sends the same request again with the fingerprints in `acknowledge`. The press is recorded (warning_ack,
 * migration 341) and the action goes through. The same facts are not asked twice; changed facts are a new fingerprint and ask again.
 */

/** sha256 hex of the key, the subject and the facts. */
export function fingerprintOf(subject: Pick<Subject, "table" | "id">, warning: Pick<Warning, "key" | "values">): string {
  return createHash("sha256").update(fingerprintText(subject, warning)).digest("hex");
}

/**
 * The subject id for a create whose record does not exist yet: the request's idempotency key (8 to 200 characters), as sha256 hex (64), because
 * warning_ack.subject_id holds at most 80. A trigger twin computes the same: encode(sha256(convert_to(key, 'UTF8')), 'hex') (migration 368).
 */
export function keySubjectId(key: string): string {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

/** Each warning with its fingerprint and, if it was acknowledged before, who and when. */
export async function warningStates(c: pg.PoolClient, subject: Subject, warnings: readonly Warning[]): Promise<WarningView[]> {
  for (const w of warnings) if (!WARNING_KEY.test(w.key) || w.key.length > 80) throw new Error(`"${w.key}" is not a warning key`);
  const prints = warnings.map((w) => fingerprintOf(subject, w));
  if (!prints.length) return [];
  const { rows } = await c.query<{ fingerprint: string; at: Date; name: string | null }>(
    `select a.fingerprint, a.acknowledged_at as at, n.name
       from warning_ack a left join company_member_names() n on n.user_id = a.acknowledged_by
      where a.subject_table = $1 and a.subject_id = $2 and a.fingerprint = any($3)`,
    [subject.table, subject.id, prints],
  );
  const found = new Map(rows.map((r) => [r.fingerprint, r]));
  return warnings.map((w, i) => {
    const r = found.get(prints[i]!);
    return { key: w.key, text: w.text, values: w.values, fingerprint: prints[i]!, acknowledged: r ? { by: r.name ?? "not recorded", at: r.at.toISOString() } : null };
  });
}

/**
 * The warnings already acknowledged on a subject whose key starts with `keyPrefix`, as they were worded and acknowledged (oldest first). A reading screen shows
 * them after the facts that raised them are gone (the agreement executed, the hold released); no warning is made up here, and none is pending.
 */
export async function acknowledgedOn(c: pg.PoolClient, subject: Pick<Subject, "table" | "id">, keyPrefix: string): Promise<WarningView[]> {
  const { rows } = await c.query<{ key: string; text: string; values: Record<string, unknown>; fingerprint: string; at: Date; name: string | null }>(
    `select a.warning_key as key, a.warning_text as text, a.warning_values as values, a.fingerprint, a.acknowledged_at as at, n.name
       from warning_ack a left join company_member_names() n on n.user_id = a.acknowledged_by
      where a.subject_table = $1 and a.subject_id = $2 and starts_with(a.warning_key, $3)
      order by a.seq`,
    [subject.table, subject.id, keyPrefix],
  );
  return rows.map((r) => ({ key: r.key, text: r.text, values: r.values, fingerprint: r.fingerprint, acknowledged: { by: r.name ?? "not recorded", at: r.at.toISOString() } }));
}

/** The fingerprints a request names in `body.acknowledge` (absent is none); anything but a list of strings is a 400. */
function askedFingerprints(body: unknown): Set<string> {
  const named = (body as { acknowledge?: unknown } | null | undefined)?.acknowledge;
  if (named !== undefined && (!Array.isArray(named) || named.some((x) => typeof x !== "string"))) {
    throw new HttpError(400, "invalid", "acknowledge is a list of warning fingerprints.");
  }
  return new Set<string>((named as string[] | undefined) ?? []);
}

/**
 * Records the acknowledgements a request names (`body.acknowledge`, fingerprints; absent is none) for the warnings that are pending, in the caller's
 * transaction. Then, if any warning is still not acknowledged, throws 409 acknowledge_required (message: the first pending text; `warnings`: every
 * warning as warningStates reads it, so the rows this call would have written are not yet shown). A fingerprint that matches no current warning is
 * ignored: the screen was stale, and the warning whose facts changed asks again. Returns every warning, all acknowledged, for the route to echo.
 */
export async function requireAcknowledged(c: pg.PoolClient, subject: Subject, warnings: readonly Warning[], body: unknown): Promise<WarningView[]> {
  const asked = askedFingerprints(body);
  const states = await warningStates(c, subject, warnings);
  const pending = states.filter((s) => !s.acknowledged);
  const open = pending.filter((s) => !asked.has(s.fingerprint));
  if (open.length) throw new HttpError(409, "acknowledge_required", open[0]!.text, { warnings: states });
  for (const s of pending) {
    await c.query(
      `insert into warning_ack (company_id, project_id, warning_key, subject_table, subject_id, fingerprint, warning_text, warning_values, acknowledged_by)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, app_user_id())
       on conflict do nothing`,
      [subject.projectId, s.key, subject.table, subject.id, s.fingerprint, s.text, JSON.stringify(s.values)],
    );
  }
  return pending.length ? warningStates(c, subject, warnings) : states;
}

/**
 * One press for warnings on several subjects (an agreement and a version, say): when any warning of any group is still pending, throws ONE 409
 * acknowledge_required whose `warnings` hold every warning of every group (message: the first pending text), so the person presses Acknowledge once and
 * the same request goes again with all the fingerprints. When every pending one is named, each group is recorded on its own subject. Returns all warnings.
 */
export async function requireAcknowledgedAcross(
  c: pg.PoolClient,
  groups: ReadonlyArray<{ subject: Subject; warnings: readonly Warning[] }>,
  body: unknown,
): Promise<WarningView[]> {
  const asked = askedFingerprints(body);
  const live = groups.filter((g) => g.warnings.length > 0);
  const all: WarningView[] = [];
  for (const g of live) all.push(...(await warningStates(c, g.subject, g.warnings)));
  const open = all.filter((s) => !s.acknowledged && !asked.has(s.fingerprint));
  if (open.length) throw new HttpError(409, "acknowledge_required", open[0]!.text, { warnings: all });
  const done: WarningView[] = [];
  for (const g of live) done.push(...(await requireAcknowledged(c, g.subject, g.warnings, body)));
  return done;
}
