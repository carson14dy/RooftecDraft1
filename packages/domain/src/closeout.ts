// T15 (C.5, N18-12): closeout. Physical completion, paperwork and the paid balance are three
// independent flags; complete-but-unpaid is representable. Paid is never stored: it comes from the
// ledger only, and credit memos count (outstanding = contract - credits - collected). Pure, no I/O.
import type { LedgerSummary } from "./payments";
import { PHOTO_STAGES, type PhotoStage } from "./photos";
import { type Maybe, known, unknown } from "./unknown";

export interface CompletionMark { readonly at: string; readonly by: string }
export interface CompletionFlags { readonly physical: boolean; readonly paperwork: boolean; readonly paid: Maybe<boolean> }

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
    if (!i.flags.paperwork) codes.push("paperwork_missing");
    if (!i.flags.paid.known) codes.push("paid_unknown");
    else if (!i.flags.paid.value) codes.push("not_paid");
  }
  return codes.length === 0 ? { ok: true } : { ok: false, codes };
}

export function closeAllowed(i: Parameters<typeof completionAllowed>[1]): ReturnType<typeof completionAllowed> {
  return completionAllowed("closed", i);
}
