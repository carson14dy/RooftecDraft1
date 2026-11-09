import type { IsoDay } from "@rooftec/domain";
import { lastWorkDay, lienDeadline } from "@rooftec/domain";
import type pg from "pg";

import { lockedAgreement, memberNames } from "./agreements";
import { HttpError } from "./authorize";
import { type MaybeView, maybeView } from "./measurements";
import { printable } from "./quotes";

// T14 (C11, CLK-9): the contractor's work days on an executed agreement and the lien-statement deadline they give.
// Only the contractor's own rows count (crew work days, party 'crew', never move it). The deadline reads only the recorded work days, the CLK-9 days and the holiday table's end: never today and never
// the start date. CLK-9 is unset in production (days null), so the deadline is unknown there and names it.

export interface WorkDayView {
  id: string;
  day: string;
  correctsId: string | null;
  note: string | null;
  superseded: boolean;
  entered: { userId: string; name: string | null; at: string };
}
export interface LienView {
  workDays: WorkDayView[];
  lastWorkDay: MaybeView<string>;
  lienDeadline: MaybeView<string>;
  lienDeadlineLabel: string;
}
type LienInput = { days: bigint | null; coversThrough: IsoDay };

interface Row {
  id: string;
  day: string;
  corrects_id: string | null;
  note: string | null;
  entered_by: string;
  entered_at: string;
}

const SELECT = `select id, to_char(work_day, 'YYYY-MM-DD') as day, corrects_id, note, entered_by,
                       to_char(entered_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as entered_at
                  from work_day`;

async function views(c: pg.PoolClient, rows: readonly Row[]): Promise<WorkDayView[]> {
  const names = await memberNames(c, rows.map((r) => r.entered_by));
  const superseded = new Set(rows.map((r) => r.corrects_id).filter((x): x is string => x !== null));
  return rows.map((r) => ({
    id: r.id,
    day: r.day,
    correctsId: r.corrects_id,
    note: r.note,
    superseded: superseded.has(r.id),
    entered: { userId: r.entered_by, name: names.get(r.entered_by) ?? null, at: r.entered_at },
  }));
}

export async function lienView(c: pg.PoolClient, agreementId: string, lien: LienInput): Promise<LienView> {
  const { rows } = await c.query<Row>(`${SELECT} where agreement_id = $1 and party = 'contractor' order by entered_at, id`, [agreementId]);
  const last = lastWorkDay(rows.map((r) => ({ id: r.id, day: r.day, correctsId: r.corrects_id })));
  const deadline = lienDeadline({ last, days: lien.days, coversThrough: lien.coversThrough });
  return {
    workDays: await views(c, rows),
    lastWorkDay: maybeView(last, (d) => d),
    lienDeadline: maybeView(deadline, (d) => d),
    lienDeadlineLabel: deadline.known ? "provisional - counsel" : deadline.reason,
  };
}

export async function recordWorkDay(
  c: pg.PoolClient,
  agreementId: string,
  input: { day: IsoDay; correctsId: string | null; note: string | null; key: string; requestSha256: string },
  lien: LienInput,
): Promise<{ workDay: WorkDayView; replayed: boolean; lien: LienView }> {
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
    const { rows } = await c.query("select 1 from work_day where id = $1 and agreement_id = $2", [input.correctsId, agreementId]);
    if (rows.length === 0) throw new HttpError(400, "invalid", "correctsId is not a work day of this agreement.");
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
    `insert into work_day (company_id, agreement_id, party, work_day, corrects_id, note, idempotency_key, request_sha256, entered_by, entered_xact)
     values (app_company_id(), $1, 'contractor', $2, $3, $4, $5, $6, app_user_id(), 0) returning id`,
    [agreementId, input.day, input.correctsId, note, input.key, input.requestSha256],
  );
  const l = await lienView(c, agreementId, lien);
  return { workDay: l.workDays.find((w) => w.id === ins.rows[0]!.id)!, replayed: false, lien: l };
}
