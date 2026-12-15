// A15c (plan 1.4i; permits-lead-source.md "Matching" and "Labels"): the roof age read from tagged City permit rows. Pure.
//
// It reads only: Roof rows, Roof related rows that Owner/Admin has marked, and new-home rows as the original roof. Only completed work
// (Finaled; for a City of Missoula row, "Final" or "Finaled", areas 6b) counts; Issued, Cancelled, Withdrawn, Expired, Void and Denied never do. A row with no description reads Unclear and does not
// count until Owner/Admin marks it. The answer is labelled "inferred" (R8: that keeps it off every customer document), and no permit
// reads "unknown", never zero and never "no work": the work may be unpermitted, older than 2015 or outside the City.
import { inferred, type Inferred } from "./labels";
import { isCompletedWorkIn, layerDay, type PermitTag } from "./permit-tag";
import { type Maybe, known, unknown } from "./unknown";

export interface RoofAgeRow {
  readonly permitNumber: string;
  readonly status: string | null;
  /** The tag in force: the tagger's, or the one Owner/Admin set. */
  readonly tag: PermitTag;
  /** True when Owner/Admin set the tag (a tag change). A Roof related row counts only then. */
  readonly marked: boolean;
  /** True for a new-home permit: its completion dates the original roof. */
  readonly newHome: boolean;
  readonly finalizedMs: number | null;
  readonly issuedMs: number | null;
  /** The IANA zone a non-Sioux Falls region shows its layer dates in (A60e); absent is the signed UTC-6 rule. */
  readonly timeZone?: string;
  /** The row's data region: a City of Missoula row (us-mt-missoula) is completed at "Final" or "Finaled" (areas 6b); absent is Sioux Falls. */
  readonly regionKey?: string | null;
}

export interface RoofAgeFact {
  readonly roofYear: number;
  readonly ageYears: number;
  readonly permitNumber: string;
  readonly basis: "roof permit" | "marked roof-related permit" | "new home";
  /** Set when the Finaled row had no finalize date and the issue date stands in. */
  readonly flag: string | null;
}

export const ROOF_AGE_NO_PERMIT = "no City record since 2015; the work may be unpermitted, older or outside the City";
export const ROOF_AGE_WORDS = "Roof age (inferred from City permits)";

/**
 * A new-home permit: work class starting "New" on a residential dwelling permit that makes at least one dwelling unit. A garage, a shed or a
 * commercial building does not count, and an unknown unit count does not count.
 */
export function isNewHome(p: { readonly workClass: string | null; readonly permitType: string | null; readonly dwellingUnits: number | null }): boolean {
  const type = (p.permitType ?? "").toLowerCase();
  return /^new\b/i.test((p.workClass ?? "").trim()) && /\bresidential\b/.test(type) && !/(commercial|garage|shed|accessory)/.test(type) && p.dwellingUnits !== null && p.dwellingUnits >= 1;
}

/** Whether the row counts toward roof age at all. */
export function countsTowardRoofAge(row: RoofAgeRow): boolean {
  if (!isCompletedWorkIn(row.status, row.regionKey)) return false;
  // A tag Owner/Admin set to Not roof or Unclear takes the row out, a new-home row included.
  if (row.marked && (row.tag === "Not roof" || row.tag === "Unclear")) return false;
  if (row.newHome) return true;
  if (row.tag === "Roof") return true;
  if (row.tag === "Roof related") return row.marked;
  return false; // Not roof and Unclear never count: marking an Unclear row sets it to Roof or Roof related first
}

/**
 * The most recent counted row's year and the age in whole years at `today` (a year, passed in: no clock here). Always labelled
 * "inferred". Unknown (with its reason) when no row counts.
 */
export function roofAge(rows: readonly RoofAgeRow[], thisYear: number): Maybe<Inferred<RoofAgeFact>> {
  if (!Number.isInteger(thisYear)) throw new RangeError("thisYear is a whole year");
  let best: { year: number; row: RoofAgeRow; flag: string | null } | null = null;
  for (const row of rows) {
    if (!countsTowardRoofAge(row)) continue;
    const final = layerDay(row.finalizedMs, row.timeZone);
    const day = final ?? layerDay(row.issuedMs, row.timeZone);
    if (!day) continue;
    const year = Number(day.day.slice(0, 4));
    if (best === null || year > best.year) best = { year, row, flag: final ? null : "Finaled with no finalize date: the issue date is shown" };
  }
  if (!best) return unknown(ROOF_AGE_NO_PERMIT);
  const basis = best.row.newHome ? "new home" : best.row.tag === "Roof" ? "roof permit" : "marked roof-related permit";
  const fact: RoofAgeFact = { roofYear: best.year, ageYears: Math.max(0, thisYear - best.year), permitNumber: best.row.permitNumber, basis, flag: best.flag };
  return known(inferred(fact, `City permit ${best.row.permitNumber}`, String(thisYear)));
}
