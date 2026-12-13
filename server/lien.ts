import type { IsoDay, LienBasis, MaterialDayKind, WorkDayKind } from "@rooftec/domain";
import { lastMaterialDay, lastWorkDay, lienDeadline, lienLastDay } from "@rooftec/domain";
import type pg from "pg";

import { lockedAgreement, memberNames } from "./agreements";
import { HttpError } from "./authorize";
import { type MaybeView, maybeView } from "./measurements";
import { printable } from "./quotes";

// T14 (C11, CLK-9): the contractor's work days on an executed agreement and the lien-statement deadline they give.
// The deadline reads only the recorded work days, the CLK-9 days and the holiday table's end: never today and never
// the start date. CLK-9 is unset in production (days null), so the deadline is unknown there and names it.

export interface WorkDayView {
  id: string;
  day: string;
  kind: WorkDayKind;
  correctsId: string | null;
  note: string | null;
  superseded: boolean;
  entered: { userId: string; name: string | null; at: string };
}
export interface MaterialDayView {
  id: string;
  day: string;
  kind: MaterialDayKind;
  correctsId: string | null;
  note: string | null;
  superseded: boolean;
  entered: { userId: string; name: string | null; at: string };
}
export interface LienView {
  workDays: WorkDayView[];
  materialDays: MaterialDayView[];
  lastWorkDay: MaybeView<string>;
  lastMaterialDay: MaybeView<string>;
  /** The day of physical completion (company time zone); null until recorded. Nothing dated after it counts (1.4f). */
  physicalCompletionOn: string | null;
  /** Which recorded date the deadline counts from; null while neither is recorded. */
  lienBasis: LienBasis | null;
  lienDeadline: MaybeView<string>;
  lienDeadlineLabel: string;
  /** The stored setting: the Owner accepts the days once in Settings (null until then). */
  lienDays: { days: number | null; acceptedAt: string | null; acceptedBy: string | null };
}
/** `days` is a test seam; production passes null and the company's accepted days are read. */
type LienInput = { days: bigint | null; coversThrough: IsoDay };

interface Row {
  id: string;
  day: string;
  kind: WorkDayKind;
  corrects_id: string | null;
  note: string | null;
  entered_by: string;
  entered_at: string;
}

const SELECT = `select id, to_char(work_day, 'YYYY-MM-DD') as day, kind, corrects_id, note, entered_by,
                       to_char(entered_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as entered_at
                  from work_day`;

async function views(c: pg.PoolClient, rows: readonly Row[]): Promise<WorkDayView[]> {
  const names = await memberNames(c, rows.map((r) => r.entered_by));
  const superseded = new Set(rows.map((r) => r.corrects_id).filter((x): x is string => x !== null));
  return rows.map((r) => ({
    id: r.id,
    day: r.day,
    kind: r.kind,
    correctsId: r.corrects_id,
    note: r.note,
    superseded: superseded.has(r.id),
    entered: { userId: r.entered_by, name: names.get(r.entered_by) ?? null, at: r.entered_at },
  }));
}

interface MaterialRow {
  id: string;
  day: string;
  kind: MaterialDayKind;
  corrects_id: string | null;
  note: string | null;
  entered_by: string;
  entered_at: string;
}

const MATERIAL_SELECT = `select id, to_char(occurred_on, 'YYYY-MM-DD') as day, kind, corrects_id, note, entered_by,
                                to_char(entered_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as entered_at
                           from material_day`;

async function materialViews(c: pg.PoolClient, rows: readonly MaterialRow[]): Promise<MaterialDayView[]> {
  const names = await memberNames(c, rows.map((r) => r.entered_by));
  const superseded = new Set(rows.map((r) => r.corrects_id).filter((x): x is string => x !== null));
  return rows.map((r) => ({
    id: r.id,
    day: r.day,
    kind: r.kind,
    correctsId: r.corrects_id,
    note: r.note,
    superseded: superseded.has(r.id),
    entered: { userId: r.entered_by, name: names.get(r.entered_by) ?? null, at: r.entered_at },
  }));
}

export async function lienView(c: pg.PoolClient, agreementId: string, lien: LienInput): Promise<LienView> {
  const { rows } = await c.query<Row>(`${SELECT} where agreement_id = $1 and party = 'contractor' order by entered_at, id`, [agreementId]);
  const { rows: material } = await c.query<MaterialRow>(`${MATERIAL_SELECT} where agreement_id = $1 order by entered_at, id`, [agreementId]);
  const { rows: setting } = await c.query<{ days: number | null; accepted_at: string | null; accepted_by: string | null }>(
    `select lien_days as days, to_char(lien_days_accepted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as accepted_at, lien_days_accepted_by as accepted_by
       from company where id = app_company_id()`,
  );
  const stored = setting[0]?.days ?? null;
  const days = lien.days ?? (stored === null ? null : BigInt(stored));
  // A12a (1.4f): the day is the one entered with the physical record (round 1), never the day it was recorded; only a work day or a delivery up to the day of physical completion counts; the later ones stay listed and never move the deadline.
  const completedOn = (
    await c.query<{ day: string }>(
      `select to_char(r.completed_on, 'YYYY-MM-DD') as day
         from completion_record r join agreement a on a.company_id = r.company_id and a.project_id = r.project_id
        where a.id = $1 and r.kind = 'physical'
          and not exists (select 1 from completion_record n where n.company_id = r.company_id and n.supersedes_id = r.id)`,
      [agreementId],
    )
  ).rows[0]?.day ?? null;
  const work = lastWorkDay(rows.map((r) => ({ id: r.id, day: r.day, correctsId: r.corrects_id, kind: r.kind })), completedOn as IsoDay | null);
  const lastMaterial = lastMaterialDay(material.map((r) => ({ id: r.id, day: r.day, correctsId: r.corrects_id, kind: r.kind })), completedOn as IsoDay | null);
  const { last, basis } = lienLastDay({ work, material: lastMaterial });
  const deadline = lienDeadline({ last, days, coversThrough: lien.coversThrough });
  const acceptedBy = setting[0]?.accepted_by ? ((await memberNames(c, [setting[0].accepted_by])).get(setting[0].accepted_by) ?? null) : null;
  return {
    workDays: await views(c, rows),
    materialDays: await materialViews(c, material),
    lastWorkDay: maybeView(work, (d) => d),
    lastMaterialDay: maybeView(lastMaterial, (d) => d),
    physicalCompletionOn: completedOn,
    lienBasis: basis,
    lienDeadline: maybeView(deadline, (d) => d),
    lienDeadlineLabel: deadline.known ? "provisional - counsel" : deadline.reason,
    lienDays: { days: stored, acceptedAt: setting[0]?.accepted_at ?? null, acceptedBy },
  };
}

/** A work day falls between the agreement's executed day and today, in the agreement's own time zone (C11). The work-day route and the General contractor's proposal both ask it. */
export async function assertWorkDayInWindow(c: pg.PoolClient, agreementId: string, day: IsoDay): Promise<void> {
  const { rows: span } = await c.query<{ first: string; today: string }>(
    `select to_char((executed_at at time zone time_zone)::date, 'YYYY-MM-DD') as first,
            to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') as today
       from agreement where id = $1`,
    [agreementId],
  );
  const { first, today } = span[0]!;
  if (day < first || day > today) {
    throw new HttpError(400, "invalid", `day is between the executed day (${first}) and today (${today}).`);
  }
}

export async function recordWorkDay(
  c: pg.PoolClient,
  agreementId: string,
  input: { day: IsoDay; kind?: WorkDayKind; correctsId: string | null; note: string | null; key: string; requestSha256: string },
  lien: LienInput,
): Promise<{ workDay: WorkDayView; replayed: boolean; lien: LienView }> {
  const kind: WorkDayKind = input.kind ?? "work";
  const { a } = await lockedAgreement(c, agreementId);
  const prior = await c.query<{ id: string; request_sha256: string; agreement_id: string }>(
    "select id, request_sha256, agreement_id from work_day where idempotency_key = $1",
    [input.key],
  );
  if (prior.rows[0]) {
    if (prior.rows[0].request_sha256 !== input.requestSha256 || prior.rows[0].agreement_id !== agreementId) {
      throw new HttpError(409, "key_reused", "This key was already used for a different request.");
    }
    const l = await lienView(c, agreementId, lien);
    return { workDay: l.workDays.find((w) => w.id === prior.rows[0]!.id)!, replayed: true, lien: l };
  }
  if (a.state !== "executed") throw new HttpError(409, "not_executed", "Work days are logged on an executed agreement.");

  await assertWorkDayInWindow(c, agreementId, input.day);
  if (input.correctsId !== null) {
    const { rows } = await c.query("select 1 from work_day where id = $1 and agreement_id = $2 and kind = $3", [input.correctsId, agreementId, kind]);
    if (rows.length === 0) throw new HttpError(400, "invalid", "correctsId is not a work day of this agreement and this kind.");
    const done = await c.query("select 1 from work_day where corrects_id = $1", [input.correctsId]);
    if (done.rows.length > 0) throw new HttpError(409, "already_corrected", "That work day already has a correction.");
  }
  let note: string | null = null;
  if (input.note !== null) {
    note = input.note.trim();
    if (note.length < 1 || note.length > 500) throw new HttpError(400, "invalid", "note is 1 to 500 characters.");
    note = printable(note, "note");
  }
  const ins = await c.query<{ id: string }>(
    `insert into work_day (company_id, agreement_id, party, work_day, kind, corrects_id, note, idempotency_key, request_sha256, entered_by, entered_xact)
     values (app_company_id(), $1, 'contractor', $2, $7, $3, $4, $5, $6, app_user_id(), 0) returning id`,
    [agreementId, input.day, input.correctsId, note, input.key, input.requestSha256, kind],
  );
  const l = await lienView(c, agreementId, lien);
  return { workDay: l.workDays.find((w) => w.id === ins.rows[0]!.id)!, replayed: false, lien: l };
}

/**
 * A material day (A10, 1.4f): a delivery, return, credit or pick-up on an executed agreement. Only a delivery moves the
 * lien deadline; the others are kept and never do. A11's recorded deliveries write the same rows.
 */
export async function recordMaterialDay(
  c: pg.PoolClient,
  agreementId: string,
  input: { day: IsoDay; kind: MaterialDayKind; correctsId: string | null; note: string | null; key: string; requestSha256: string },
  lien: LienInput,
): Promise<{ materialDay: MaterialDayView; replayed: boolean; lien: LienView }> {
  const { a } = await lockedAgreement(c, agreementId);
  const prior = await c.query<{ id: string; request_sha256: string; agreement_id: string }>(
    "select id, request_sha256, agreement_id from material_day where idempotency_key = $1",
    [input.key],
  );
  if (prior.rows[0]) {
    if (prior.rows[0].request_sha256 !== input.requestSha256 || prior.rows[0].agreement_id !== agreementId) {
      throw new HttpError(409, "key_reused", "This key was already used for a different request.");
    }
    const l = await lienView(c, agreementId, lien);
    return { materialDay: l.materialDays.find((w) => w.id === prior.rows[0]!.id)!, replayed: true, lien: l };
  }
  if (a.state !== "executed") throw new HttpError(409, "not_executed", "Material days are recorded on an executed agreement.");

  const { rows: span } = await c.query<{ first: string; today: string }>(
    `select to_char((executed_at at time zone time_zone)::date, 'YYYY-MM-DD') as first,
            to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') as today
       from agreement where id = $1`,
    [agreementId],
  );
  const { first, today } = span[0]!;
  if (input.day < first || input.day > today) {
    throw new HttpError(400, "invalid", `day is between the executed day (${first}) and today (${today}).`);
  }
  if (input.correctsId !== null) {
    const { rows } = await c.query("select 1 from material_day where id = $1 and agreement_id = $2 and kind = $3", [input.correctsId, agreementId, input.kind]);
    if (rows.length === 0) throw new HttpError(400, "invalid", "correctsId is not a material day of this agreement and this kind.");
    const done = await c.query("select 1 from material_day where corrects_id = $1", [input.correctsId]);
    if (done.rows.length > 0) throw new HttpError(409, "already_corrected", "That material day already has a correction.");
  }
  let note: string | null = null;
  if (input.note !== null) {
    note = input.note.trim();
    if (note.length < 1 || note.length > 500) throw new HttpError(400, "invalid", "note is 1 to 500 characters.");
    note = printable(note, "note");
  }
  const ins = await c.query<{ id: string }>(
    `insert into material_day (company_id, agreement_id, kind, occurred_on, corrects_id, note, idempotency_key, request_sha256, entered_by, entered_xact)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, app_user_id(), 0) returning id`,
    [agreementId, input.kind, input.day, input.correctsId, note, input.key, input.requestSha256],
  );
  const l = await lienView(c, agreementId, lien);
  return { materialDay: l.materialDays.find((w) => w.id === ins.rows[0]!.id)!, replayed: false, lien: l };
}
