// T14 (C11, CLK-9) and A10 (plan 1.4f, Carson 2026-11-17): the lien-statement deadline is 120 calendar days after the later
// of the last work day and the last material delivery recorded on the job, counting only what was recorded up to physical
// completion. Pure: no clock and no start date are read. The days are the company's stored setting, accepted once by the
// Owner; until then the deadline is unknown and names it.
import { type IsoDay, addDays, isIsoDay } from "./clocks";
import { type Maybe, known, unknown } from "./unknown";

/**
 * The kind of a recorded work day. Only "work" can move the deadline: a callback or a warranty visit never does
 * (1.4f), however late or early it is recorded.
 */
export type WorkDayKind = "work" | "callback" | "warranty_visit";
/** The kind of a recorded material movement. Only a "delivery" to the job can move the deadline: a return, a credit or a pick-up never does. */
export type MaterialDayKind = "delivery" | "return" | "credit" | "pickup";

/** One recorded contractor work day; a correction row carries its own day and names the row it replaces. A row with no kind is a work day. */
export interface WorkDayRow {
  readonly id: string;
  readonly day: IsoDay;
  readonly correctsId: string | null;
  readonly kind?: WorkDayKind;
}

/** One recorded material movement to or from the job; a correction row carries its own day and names the row it replaces. */
export interface MaterialDayRow {
  readonly id: string;
  readonly day: IsoDay;
  readonly correctsId: string | null;
  readonly kind: MaterialDayKind;
}

/** Reason shown when neither a work day nor a material delivery is recorded. */
export const NO_LIEN_DATES = "no work day or material delivery recorded";
/** Reason shown when no material delivery is recorded. */
export const NO_MATERIAL_DELIVERY = "no material delivery recorded";
/** The 120 calendar days of plan 1.4f (SDCL 44-9-15), the one value the Owner may accept in Settings. It is never applied until accepted. */
export const LIEN_DAYS_READING = 120n;

/** Reason shown when no contractor work day is recorded. */
export const NO_WORK_DAY = "no contractor work day recorded";
/** Reason shown while the lien days are not accepted in Settings (CLK-9). The text is pinned by t14-named-cases (golden). */
export const LIEN_DAYS_UNSET = "lien deadline days not set (CLK-9)";

interface DayRow {
  readonly id: string;
  readonly day: IsoDay;
  readonly correctsId: string | null;
}

/** The latest day among rows no correction supersedes and that `counts` accepts (a correction carries its own day). */
function latestDay(rows: readonly DayRow[], what: string, counts: (i: number) => boolean, completedOn: IsoDay | null): IsoDay | null {
  if (completedOn !== null && !isIsoDay(completedOn)) throw new RangeError(`Physical completion is not a calendar day: ${String(completedOn)}`);
  const ids = new Set<string>();
  for (const r of rows) {
    if (!isIsoDay(r.day)) throw new RangeError(`${what} is not a calendar day: ${String(r.day)}`);
    if (ids.has(r.id)) throw new TypeError(`Duplicate ${what} row id: ${r.id}`);
    ids.add(r.id);
  }
  const superseded = new Set<string>();
  for (const r of rows) {
    if (r.correctsId === null) continue;
    if (r.correctsId === r.id || !ids.has(r.correctsId)) throw new TypeError(`${what} row ${r.id} corrects an unknown row: ${r.correctsId}`);
    superseded.add(r.correctsId);
  }
  let last: IsoDay | null = null;
  rows.forEach((r, i) => {
    if (superseded.has(r.id) || !counts(i)) return;
    // Only what was recorded up to physical completion counts; a later day is a callback in effect (1.4f).
    if (completedOn !== null && r.day > completedOn) return;
    if (last === null || r.day > last) last = r.day;
  });
  return last;
}

/**
 * The latest work day among rows no correction supersedes (a correction carries its own day). A callback or a warranty
 * visit never counts, and, when physical completion is given, nothing after it counts.
 */
export function lastWorkDay(rows: readonly WorkDayRow[], completedOn: IsoDay | null = null): Maybe<IsoDay> {
  const last = latestDay(rows, "Work day", (i) => (rows[i]!.kind ?? "work") === "work", completedOn);
  return last === null ? unknown(NO_WORK_DAY) : known(last);
}

/**
 * The latest material delivery among rows no correction supersedes. A return, a credit or a pick-up never counts, and,
 * when physical completion is given, nothing after it counts.
 */
export function lastMaterialDay(rows: readonly MaterialDayRow[], completedOn: IsoDay | null = null): Maybe<IsoDay> {
  const last = latestDay(rows, "Material day", (i) => rows[i]!.kind === "delivery", completedOn);
  return last === null ? unknown(NO_MATERIAL_DELIVERY) : known(last);
}

/** Which recorded date the deadline counts from. */
export type LienBasis = "work_day" | "material_delivery" | "both";

/**
 * The later of the two dates. With only one recorded it is that one, which gives the same date or an earlier one and
 * never a later one; with neither it is unknown. It says which date it used (1.4f).
 */
export function lienLastDay(i: { readonly work: Maybe<IsoDay>; readonly material: Maybe<IsoDay> }): { readonly last: Maybe<IsoDay>; readonly basis: LienBasis | null } {
  if (i.work.known && i.material.known) {
    if (i.work.value === i.material.value) return { last: i.work, basis: "both" };
    return i.work.value > i.material.value ? { last: i.work, basis: "work_day" } : { last: i.material, basis: "material_delivery" };
  }
  if (i.work.known) return { last: i.work, basis: "work_day" };
  if (i.material.known) return { last: i.material, basis: "material_delivery" };
  return { last: unknown(NO_LIEN_DATES), basis: null };
}

/** last + days calendar days (CLK-9, on the CLK-1 calendar); unknown with no work day or material delivery, with CLK-9 unset, or past the holiday table. Reads no clock and no start date. */
export function lienDeadline(i: { readonly last: Maybe<IsoDay>; readonly days: bigint | null; readonly coversThrough: IsoDay }): Maybe<IsoDay> {
  if (!i.last.known) return i.last;
  if (i.days === null) return unknown(LIEN_DAYS_UNSET);
  if (i.days <= 0n) throw new RangeError("Lien deadline days must be positive (CLK-9)");
  if (!isIsoDay(i.coversThrough)) throw new RangeError(`Holiday table end is not a calendar day: ${String(i.coversThrough)}`);
  const d = addDays(i.last.value, i.days);
  if (d > i.coversThrough) return unknown(`${d} is past the holiday table (CLK-5), which covers through ${i.coversThrough}`);
  return known(d);
}
