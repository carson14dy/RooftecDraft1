import type { InstallmentAmounts } from "./payments";
import type { VersionState } from "./quote";
import type { Cents } from "./units";

// Change-order money rule (T15, CG10, C.4). Pure integer-cent code, no I/O.
// D2 is signed 2026-11-16 (the CPA and counsel review the billing wording): when an accepted change moves the contract and a payment schedule exists,
// schedule n+1 keeps the deposit and progress installments and the final installment absorbs the change.
// It is refused once the final is invoiced, when any credit memo exists on the agreement, when the new final is
// not positive, or when the new final is below what is already paid on the final.

export interface ChangeTotals {
  readonly old: Cents;
  readonly change: Cents;
  readonly next: Cents;
}

/** Throws RangeError when old <= 0n or next <= 0n. change = next - old (may be negative or zero). */
export function changeTotals(old: Cents, next: Cents): ChangeTotals {
  if (old <= 0n || next <= 0n) throw new RangeError("contract totals must be positive");
  return { old, change: next - old, next };
}

export interface LineageVersion {
  readonly id: string;
  readonly number: number;
  readonly state: VersionState;
  readonly amendsId: string | null;
  readonly totalCents: Cents | null;
}

/**
 * The contract version: the accepted version with the highest number among the root and the versions whose
 * amendsId is rootId. Versions that amend another root are ignored. Throws TypeError when the root is missing
 * or no member is accepted.
 */
export function contractVersion(lineage: readonly LineageVersion[], rootId: string): LineageVersion {
  if (!lineage.some((v) => v.id === rootId)) throw new TypeError("the root version is not in the lineage");
  let best: LineageVersion | null = null;
  for (const v of lineage) {
    if (v.id !== rootId && v.amendsId !== rootId) continue;
    if (v.state !== "accepted") continue;
    if (best === null || v.number > best.number) best = v;
  }
  if (best === null) throw new TypeError("no accepted version in the lineage");
  return best;
}

/** contractVersion(...).totalCents; throws TypeError when it is null or <= 0n. */
export function contractTotal(lineage: readonly LineageVersion[], rootId: string): Cents {
  const t = contractVersion(lineage, rootId).totalCents;
  if (t === null || t <= 0n) throw new TypeError("the contract version has no positive total");
  return t;
}

export type RescheduleRefusal = "final_invoiced" | "schedule_has_credits" | "final_not_positive" | "final_below_paid";

export const RESCHEDULE_REFUSALS: readonly RescheduleRefusal[] = ["final_invoiced", "schedule_has_credits", "final_not_positive", "final_below_paid"];

export type RescheduleResult =
  | { readonly ok: true; readonly installments: InstallmentAmounts }
  | { readonly ok: false; readonly code: RescheduleRefusal };

/**
 * Schedule n+1 for an accepted change (D2, signed 2026-11-16): deposit and progress unchanged, final = old final + change.
 * Refusals are checked in RESCHEDULE_REFUSALS order. The input is never mutated.
 */
export function rescheduleForChange(
  old: InstallmentAmounts,
  change: Cents,
  state: { readonly finalInvoiced: boolean; readonly credits: Cents; readonly finalPaid: Cents },
): RescheduleResult {
  if (old.deposit <= 0n || old.progress <= 0n || old.final <= 0n) throw new RangeError("installment amounts must be positive");
  if (state.credits < 0n || state.finalPaid < 0n) throw new RangeError("credits and finalPaid must not be negative");
  if (state.finalInvoiced) return { ok: false, code: "final_invoiced" };
  if (state.credits > 0n) return { ok: false, code: "schedule_has_credits" };
  const newFinal = old.final + change;
  if (newFinal <= 0n) return { ok: false, code: "final_not_positive" };
  if (newFinal < state.finalPaid) return { ok: false, code: "final_below_paid" };
  return { ok: true, installments: Object.freeze({ deposit: old.deposit, progress: old.progress, final: newFinal }) };
}
