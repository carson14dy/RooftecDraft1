// T15 (C.5, N18-12): closeout. Physical completion, paperwork and the paid balance are three
// independent flags; complete-but-unpaid is representable. Paid is never stored: it comes from the
// ledger only, and credit memos count (outstanding = contract - credits - collected). Pure, no I/O.
import { jobProfit } from "./costs";
import type { LedgerSummary } from "./payments";
import type { PermitRequired, PermitState } from "./permit";
import { PHOTO_STAGES, type PhotoStage } from "./photos";
import type { Cents } from "./units";
import { type Maybe, known, unknown } from "./unknown";

export interface CompletionMark { readonly at: string; readonly by: string }
export interface CompletionFlags { readonly physical: boolean; readonly paperwork: boolean; readonly paid: Maybe<boolean> }

/** The close gate's two reasons as the screens print them (plan 1.4g and A12a). */
export const PERMIT_FINAL_NOT_PASSED = "Permit: final inspection not passed";
export const WARRANTY_YEARS_NOT_SET = "Warranty: labor years not set";

/**
 * The company's labor warranty years, as Settings offers them (question 58, answered 2026-11-17, Carson: "recommended on
 * everything"): 5 years is the company's default and 10 years is the standard other choice. This is a suggestion only: nothing
 * here, in the database or in a document reads it as the company's value. The value is the company's own, entered at the first
 * set-up (A54) with that dated line as its source, and it stays unset ("Not set") until then.
 */
export const LABOR_WARRANTY_SUGGESTION = { defaultYears: 5, otherYears: 10, source: "Carson, 2026-11-17, question 58 (recommended)" } as const;
export const LABOR_WARRANTY_NOT_SET = "Not set";

/** The company value when it is set: a whole number of years from 1 to 99; anything else reads as not set. */
export const laborYearsSet = (years: number | null | undefined): years is number => typeof years === "number" && Number.isInteger(years) && years >= 1 && years <= 99;

/** The current permit record as the close gate reads it (null: none is recorded). */
export interface ClosePermit { readonly required: PermitRequired; readonly status: PermitState | null }

/**
 * The permit gate on closing (Carson, 2026-11-18, "defaults on all"; plan 1.4g, W44): the final inspection has passed when
 * the permit is Completed, or "No permit needed" is recorded (the table holds its reason). No record, "Unknown" and every
 * earlier status are not passed. Only closing reads this: the certificate and the paperwork steps are not blocked by it.
 */
export function permitFinalPassed(p: ClosePermit | null): boolean {
  if (p === null) return false;
  if (p.required === "no") return true;
  return p.required === "yes" && p.status === "completed";
}

export const PAID_UNKNOWN_NO_LEDGER = "paid status unknown: no executed agreement or payment record";

export function completionFlags(i: {
  readonly physical: CompletionMark | null;
  readonly paperwork: CompletionMark | null;
  readonly ledger: LedgerSummary | null;
}): CompletionFlags {
  const l = i.ledger;
  const paid: Maybe<boolean> = l === null ? unknown(PAID_UNKNOWN_NO_LEDGER) : known(l.outstanding === 0n && l.pending === 0n && l.heldByMortgagee === 0n);
  return { physical: i.physical !== null, paperwork: i.paperwork !== null, paid };
}

type StagePhoto = { readonly stage: PhotoStage; readonly synced: boolean };

export function stagesPresent(photos: readonly StagePhoto[]): { readonly present: readonly PhotoStage[]; readonly missing: readonly PhotoStage[] } {
  const present: PhotoStage[] = [];
  const missing: PhotoStage[] = [];
  for (const stage of Object.keys(PHOTO_STAGES) as PhotoStage[]) {
    (photos.some((p) => p.stage === stage && p.synced) ? present : missing).push(stage);
  }
  return { present, missing };
}

export type CompletionKind = "physical" | "paperwork" | "closed";

export function completionAllowed(
  kind: CompletionKind,
  i: {
    readonly photos: readonly StagePhoto[];
    readonly openPunchItems: number;
    readonly documents: { readonly certificate: boolean; readonly warranty: boolean };
    readonly flags: CompletionFlags;
    /** The current permit record; read only when closing. */
    readonly permit: ClosePermit | null;
    /** The company's labor warranty years (null: not set); read only when closing. */
    readonly laborYears: number | null;
    /**
     * A callback is work on the original contract and nothing was sold (2026-11-29, recommended answer taken under Carson's rule):
     * it closes without the paid rule, the paperwork record, the certificate, the warranty and the labor years, and still needs
     * its own physical completion and, only if it has a permit record, that permit passed. Default false.
     */
    readonly callback?: boolean;
  },
): { readonly ok: true } | { readonly ok: false; readonly codes: readonly string[] } {
  if (typeof i.openPunchItems !== "number" || i.openPunchItems < 0 || i.openPunchItems % 1 !== 0) {
    throw new RangeError("openPunchItems must be a non-negative integer");
  }
  const codes: string[] = [];
  if (kind === "physical") {
    for (const s of stagesPresent(i.photos).missing) codes.push(`missing_stage_photo:${s}`);
    if (i.openPunchItems > 0) codes.push("punch_open");
  } else if (kind === "paperwork") {
    if (!i.documents.certificate) codes.push("certificate_missing");
    if (!i.documents.warranty) codes.push("warranty_missing");
  } else {
    if (!i.flags.physical) codes.push("physical_missing");
    if (i.callback === true) {
      if (i.permit !== null && !permitFinalPassed(i.permit)) codes.push("permit_final_not_passed");
      return codes.length === 0 ? { ok: true } : { ok: false, codes };
    }
    if (!i.flags.paperwork) codes.push("paperwork_missing");
    // The certificate and the warranty must be the ones for the contract version as it stands (a change accepted after the
    // paperwork makes the old ones stale), not only a paperwork record.
    if (!i.documents.certificate) codes.push("certificate_missing");
    if (!i.documents.warranty) codes.push("warranty_missing");
    if (!i.flags.paid.known) codes.push("paid_unknown");
    else if (!i.flags.paid.value) codes.push("not_paid");
    if (!laborYearsSet(i.laborYears)) codes.push("labor_years_not_set");
    if (!permitFinalPassed(i.permit)) codes.push("permit_final_not_passed");
  }
  return codes.length === 0 ? { ok: true } : { ok: false, codes };
}

export function closeAllowed(i: Parameters<typeof completionAllowed>[1]): ReturnType<typeof completionAllowed> {
  return completionAllowed("closed", i);
}

/**
 * W52 (plan 1.4h, sixteenth round; COM-5): what closing can hand to the commission record. The adjustment line is worked
 * from the job's profit on its ACTUAL costs: the contract price with accepted changes, less the direct costs, through the
 * one function A11 wrote (jobProfit over jobDirectCosts). It is unknown while the price or any cost is unknown; unknown is
 * never zero and a negative profit is not clamped here (COM-7's $0 floor belongs to the rate rule). No rate is read here:
 * rates come from the commission record (A15b), and the line itself is made there, so `line` says it waits.
 */
export interface CloseoutCommissionBasis {
  readonly profit: Maybe<Cents>;
  readonly source: "actual_costs";
  readonly line: "waits_for_commission_record";
}
export function closeoutCommissionBasis(i: { readonly contract: Maybe<Cents>; readonly direct: Maybe<Cents> }): CloseoutCommissionBasis {
  return { profit: jobProfit(i), source: "actual_costs", line: "waits_for_commission_record" };
}
