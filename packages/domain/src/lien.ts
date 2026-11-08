// T14 (C11, CLK-9): the contractor's last work day and the lien-statement deadline. Pure: no clock and no start
// date are read. CLK-9 is unset in production, so the deadline is unknown and names it.
import { type IsoDay, addDays, isIsoDay } from "./clocks";
import { type Maybe, known, unknown } from "./unknown";

/** One recorded contractor work day; a correction row carries its own day and names the row it replaces. */
export interface WorkDayRow {
  readonly id: string;
  readonly day: IsoDay;
  readonly correctsId: string | null;
}

/** Reason shown when no contractor work day is recorded. */
export const NO_WORK_DAY = "no contractor work day recorded";
/** Reason shown while CLK-9 is unset. */
export const LIEN_DAYS_UNSET = "lien deadline days not set (CLK-9)";

/** The latest work day among rows no correction supersedes (a correction carries its own day). */
export function lastWorkDay(rows: readonly WorkDayRow[]): Maybe<IsoDay> {
  const ids = new Set<string>();
  for (const r of rows) {
    if (!isIsoDay(r.day)) throw new RangeError(`Work day is not a calendar day: ${String(r.day)}`);
    if (ids.has(r.id)) throw new TypeError(`Duplicate work day row id: ${r.id}`);
    ids.add(r.id);
  }
  const superseded = new Set<string>();
  for (const r of rows) {
    if (r.correctsId === null) continue;
    if (r.correctsId === r.id || !ids.has(r.correctsId)) throw new TypeError(`Work day row ${r.id} corrects an unknown row: ${r.correctsId}`);
    superseded.add(r.correctsId);
  }
  let last: IsoDay | null = null;
  for (const r of rows) {
    if (superseded.has(r.id)) continue;
    if (last === null || r.day > last) last = r.day;
  }
  return last === null ? unknown(NO_WORK_DAY) : known(last);
}

/** last + days calendar days (CLK-9, on the CLK-1 calendar); unknown with no work day, with CLK-9 unset, or past the holiday table. Reads no clock and no start date. */
export function lienDeadline(i: { readonly last: Maybe<IsoDay>; readonly days: bigint | null; readonly coversThrough: IsoDay }): Maybe<IsoDay> {
  if (!i.last.known) return i.last;
  if (i.days === null) return unknown(LIEN_DAYS_UNSET);
  if (i.days <= 0n) throw new RangeError("Lien deadline days must be positive (CLK-9)");
  if (!isIsoDay(i.coversThrough)) throw new RangeError(`Holiday table end is not a calendar day: ${String(i.coversThrough)}`);
  const d = addDays(i.last.value, i.days);
  if (d > i.coversThrough) return unknown(`${d} is past the holiday table (CLK-5), which covers through ${i.coversThrough}`);
  return known(d);
}
