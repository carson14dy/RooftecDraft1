// T15 (A16, S18, P11, C1): crew documents. Insurance expiry, a W-9 kept as a document (never as
// text) and a 1099 flag; crew acceptance per work-order version. Pure, no I/O.
import { type IsoDay, isIsoDay } from "./clocks";
import type { Cents } from "./units";
import { type Maybe, type Unknown, known, unknown } from "./unknown";

export type InsuranceState = "valid" | "expired" | "unknown";
export type W9State = "on_file" | "missing" | "not_required" | "unknown";

/**
 * Insurance is valid only if it runs through the last day of the install (`endsOn`), not just the first: a certificate
 * that lapses on day two of a three-day job is expired for that job (A10 fix, "crew insurance date"; the draft compared
 * the start day). A missing certificate or install end is unknown, never valid.
 */
export function crewDocumentState(i: {
  readonly insuranceExpiresOn: IsoDay | null;
  readonly w9OnFile: boolean;
  readonly form1099: boolean | null;
  readonly endsOn: IsoDay | null;
}): { readonly insurance: InsuranceState; readonly w9: W9State } {
  for (const d of [i.insuranceExpiresOn, i.endsOn]) {
    if (d !== null && !isIsoDay(d)) throw new RangeError(`Not a day: "${String(d)}"`);
  }
  let insurance: InsuranceState = "unknown";
  if (i.insuranceExpiresOn !== null && i.endsOn !== null) insurance = i.insuranceExpiresOn < i.endsOn ? "expired" : "valid";
  const w9: W9State = i.form1099 === null ? "unknown" : i.form1099 ? (i.w9OnFile ? "on_file" : "missing") : "not_required";
  return { insurance, w9 };
}

export const THRESHOLD_NOT_COMPUTED = "1099 threshold not computed: the CPA decides";

export function form1099View(i: {
  readonly paid: Cents;
  readonly form1099: boolean | null;
  readonly w9OnFile: boolean;
}): { readonly paid: Cents; readonly reportable: Maybe<boolean>; readonly w9: "on_file" | "missing"; readonly threshold: Unknown } {
  if (i.paid < 0n) throw new RangeError("paid must not be negative");
  return {
    paid: i.paid,
    reportable: i.form1099 === null ? unknown("1099 flag not set") : known(i.form1099),
    w9: i.w9OnFile ? "on_file" : "missing",
    threshold: unknown(THRESHOLD_NOT_COMPUTED),
  };
}

export type WorkOrderStatus = "no_work_order" | "awaiting" | "accepted" | "declined";

export function workOrderStatus(i: {
  readonly versions: readonly { readonly id: string; readonly number: number }[];
  readonly acceptances: readonly { readonly versionId: string; readonly crewMemberId: string; readonly decision: "accepted" | "rejected" }[];
  readonly crewMemberId: string;
}): { readonly status: WorkOrderStatus; readonly versionId: string | null; readonly number: number | null } {
  let latest: { readonly id: string; readonly number: number } | null = null;
  for (const v of i.versions) if (latest === null || v.number > latest.number) latest = v;
  if (latest === null) return { status: "no_work_order", versionId: null, number: null };
  const a = i.acceptances.find((x) => x.versionId === latest.id && x.crewMemberId === i.crewMemberId);
  const status: WorkOrderStatus = a === undefined ? "awaiting" : a.decision === "accepted" ? "accepted" : "declined";
  return { status, versionId: latest.id, number: latest.number };
}
