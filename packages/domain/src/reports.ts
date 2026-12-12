// A48a (plan A48a; W8; invariants 6 and 10): the pure maths behind the Reports routes. No I/O, integer cents in bigint.
// The ledger rules stay in payments.ts: a receivable is read from ledgerSummary's per-installment figures, never recomputed from events.
import { type InstallmentKind, type LedgerMode, type LedgerSummary, type PaymentEventKind, installmentPaid } from "./payments";
import { satisfiesGate } from "./evidence";
import { type CostState, EXCISE_UNSET_MARGIN } from "./costs";
import { mulDivHalfUp } from "./fixed";
import { type Cents, HUNDRED_PERCENT, type Percent } from "./units";
import { type Maybe, known, unknown } from "./unknown";

/** One invoiced installment's unpaid balance: unknown while the installment amount is unset. */
export interface InstallmentReceivable { readonly kind: InstallmentKind; readonly balance: Maybe<Cents> }
/** A job's receivable: the invoiced installments' balances and their sum (unknown when any one is). */
export interface JobReceivable { readonly installments: readonly InstallmentReceivable[]; readonly total: Maybe<Cents> }

const ORDER: readonly InstallmentKind[] = ["deposit", "progress", "final"];

/**
 * The unpaid balance of each invoiced installment: amount, less what is paid on it (settled less refunds and reversals) and
 * what credit memos took off it, never below zero. An installment with no invoice is not a receivable (FX10), whatever the
 * schedule says. Paid-ness is installmentPaid's. Unknown (with the ledger's reason) while the amount is unset: never 0.
 */
export function jobReceivable(summary: LedgerSummary, invoiced: readonly InstallmentKind[]): JobReceivable {
  const installments: InstallmentReceivable[] = [];
  let total: Maybe<Cents> = known(0n);
  for (const kind of ORDER) {
    if (!invoiced.includes(kind)) continue;
    const st = summary.perInstallment[kind];
    const paid = installmentPaid(summary, kind);
    let balance: Maybe<Cents>;
    if (!st.amount.known) balance = unknown(st.amount.reason);
    else if (paid.known && paid.value) balance = known(0n);
    else balance = known(st.amount.value - st.paid - st.credited);
    installments.push({ kind, balance });
    if (!balance.known) total = balance;
    else if (total.known) total = known(total.value + balance.value);
  }
  return { installments, total };
}

/**
 * W8 "unpaid invoices by age" buckets. The constants page signs none, so these are the reading used (A31a lane, 2026-12-10, for
 * Carson to overrule): whole days since the invoice was issued, 0 to 30, 31 to 60, 61 to 90, 91 and over.
 */
export const AGE_BUCKETS: readonly { readonly key: string; readonly label: string; readonly from: number }[] = [
  { key: "0-30", label: "0 to 30 days", from: 0 },
  { key: "31-60", label: "31 to 60 days", from: 31 },
  { key: "61-90", label: "61 to 90 days", from: 61 },
  { key: "91+", label: "91 days or more", from: 91 },
];

/** Counts of invoice ages (whole days) per bucket: counts only. A negative age counts in the first bucket. */
export function countByAge(ages: readonly number[]): { key: string; label: string; count: number }[] {
  return AGE_BUCKETS.map((b, i) => {
    const next = AGE_BUCKETS[i + 1]?.from ?? Infinity;
    return { key: b.key, label: b.label, count: ages.filter((d) => (i === 0 ? d < next : d >= b.from && d < next)).length };
  });
}

/** A timer (W1): minutes when both stored events exist and run forward, otherwise "not recorded". Never 0 for a missing event. */
export type Timer = { readonly recorded: true; readonly minutes: number } | { readonly recorded: false; readonly label: "not recorded" };
const NOT_RECORDED: Timer = { recorded: false, label: "not recorded" };

/**
 * Wall-clock whole minutes from a start event to an end event. A missing start or end, or an end before the start (a bad
 * record), is "not recorded": a timer is never made up as 0.
 */
export function wallClockTimer(start: Date | null, end: Date | null): Timer {
  if (!start || !end || end.getTime() < start.getTime()) return NOT_RECORDED;
  return { recorded: true, minutes: Math.floor((end.getTime() - start.getTime()) / 60_000) };
}

/**
 * The same shape in business minutes, by the function the caller passes (the Pipeline's own businessMinutesBetween with the
 * company's week and zone). A RangeError from an unusable zone reads "not recorded", as the Pipeline's wait does (null).
 */
export function businessTimer(start: Date | null, end: Date | null, between: (from: Date, to: Date) => number): Timer {
  if (!start || !end || end.getTime() < start.getTime()) return NOT_RECORDED;
  try { return { recorded: true, minutes: between(start, end) }; } catch (e) { if (e instanceof RangeError) return NOT_RECORDED; throw e; }
}

/**
 * A48a R4, the CPA export (a cash ledger). Which payment rows move money in the ledger: only manual-mode settled (in) and refund or
 * reversal (out), exactly the rows ledgerSummary's collected adds up (payments.ts). Pending, failed, held, released and simulated rows
 * move none, so they carry no collected figure. A credit memo is not a payment event: it carries a credited figure instead.
 */
export type CollectedDirection = "in" | "out";

export function collectedDirection(kind: PaymentEventKind, mode: LedgerMode): CollectedDirection | null {
  if (!satisfiesGate(mode)) return null;
  if (kind === "settled") return "in";
  if (kind === "refund" || kind === "reversal") return "out";
  return null;
}

/** One export row's effect cells: collected (with its direction) for a payment row, credited for a credit memo, otherwise both empty. */
export interface CashEffect { readonly direction: CollectedDirection | null; readonly collected: Cents | null; readonly credited: Cents | null }

export function cashEffect(row: { readonly rowKind: PaymentEventKind | "credit_memo"; readonly mode: LedgerMode | null; readonly amount: Cents }): CashEffect {
  if (row.rowKind === "credit_memo") return { direction: null, collected: null, credited: row.amount };
  const direction = row.mode === null ? null : collectedDirection(row.rowKind, row.mode);
  return { direction, collected: direction === null ? null : row.amount, credited: null };
}

/** The CPA export's header row: every cell is a fixed word. */
export const CPA_EXPORT_COLUMNS: readonly string[] = [
  "job_number", "job_deleted", "agreement_state", "installment", "row_kind", "event_date", "mode", "payer_type", "tender", "reference",
  "amount_cents", "collected_direction", "collected_cents", "credited_cents", "owner_furnished",
];

/** A48a R2: the reason the overhead line is unknown while PRC-5 is unset (no rate ships in code). */
export const OVERHEAD_UNSET_MARGIN = "margin unknown: the overhead percentage is not set (PRC-5)";

/** A48a review round 1: why a job's direct cost is unknown for the margin report while a counted cost line is still only an estimate. */
export const ESTIMATED_COST_MARGIN = "margin unknown: a cost is still estimated";

/**
 * The direct cost as the margin report reads it. The margin is an actual one, so a job with any counted cost line still at
 * "estimated" (its furthest state, after corrections) has no actual direct cost yet: unknown with ESTIMATED_COST_MARGIN, never the
 * estimate. Committed, invoiced and paid lines count. An already unknown direct cost keeps its own reason. The materials screen's
 * profit does not use this: it keeps jobDirectCosts as it is.
 */
export function actualDirectCost(direct: Maybe<Cents>, lineStates: readonly CostState[]): Maybe<Cents> {
  if (!direct.known) return direct;
  return lineStates.includes("estimated") ? unknown(ESTIMATED_COST_MARGIN) : direct;
}

/** One job's margin, worked out line by line. Every line is a Maybe: unknown with its reason, never 0. */
export interface JobMargin {
  readonly contract: Maybe<Cents>;
  readonly direct: Maybe<Cents>;
  readonly excise: Maybe<Cents>;
  readonly overhead: Maybe<Cents>;
  readonly margin: Maybe<Cents>;
}

/**
 * A48a R2, margin by job: contract less excise (MNY-4 rate of the contract) less the direct costs less overhead (PRC-5 percentage of
 * the direct costs), each rounded half up to the cent. Unknown while the contract, the direct costs, MNY-4 or PRC-5 is unknown; the
 * margin's reason names every missing part. May be negative.
 */
export function jobMargin(i: { readonly contract: Maybe<Cents>; readonly direct: Maybe<Cents>; readonly exciseRate: Percent | null; readonly overheadPct: Percent | null }): JobMargin {
  const excise: Maybe<Cents> = !i.contract.known ? i.contract : i.exciseRate === null ? unknown(EXCISE_UNSET_MARGIN) : known(mulDivHalfUp(i.contract.value, i.exciseRate, HUNDRED_PERCENT));
  const overhead: Maybe<Cents> = !i.direct.known ? i.direct : i.overheadPct === null ? unknown(OVERHEAD_UNSET_MARGIN) : known(mulDivHalfUp(i.direct.value, i.overheadPct, HUNDRED_PERCENT));
  const reasons = [i.contract, i.direct, i.exciseRate === null ? unknown(EXCISE_UNSET_MARGIN) : known(0n), i.overheadPct === null ? unknown(OVERHEAD_UNSET_MARGIN) : known(0n)].flatMap((m) => (m.known ? [] : [m.reason]));
  if (!i.contract.known || !i.direct.known || !excise.known || !overhead.known) return { contract: i.contract, direct: i.direct, excise, overhead, margin: unknown(reasons.join("; ")) };
  return { contract: i.contract, direct: i.direct, excise, overhead, margin: known(i.contract.value - excise.value - i.direct.value - overhead.value) };
}

// ---------- A48a W8: the count reports (counts only: no money, no location, no ranking) ----------

/** What a share reads when nothing was approved: unknown, never 0%. */
export const NO_APPROVED_QUOTE = "unknown: no approved quote";

/** Accepted of approved as a whole percent, half up ("67%"); "unknown: no approved quote" when nothing was approved. */
export function acceptShare(approved: number, accepted: number): string {
  if (!Number.isInteger(approved) || !Number.isInteger(accepted) || approved < 0 || accepted < 0 || accepted > approved) throw new RangeError("accepted is a whole number from 0 to approved");
  if (approved === 0) return NO_APPROVED_QUOTE;
  return `${Math.floor((200 * accepted + approved) / (2 * approved))}%`;
}

export interface CountGroup { readonly id: string; readonly name: string }
/** A job with an approved quote: the group it counts under (its seller, or its lead source) and whether any of its quote versions was accepted. */
export interface ApprovedJob { readonly group: string; readonly accepted: boolean }
export interface QuoteCountRow { readonly id: string; readonly name: string; readonly approved: number; readonly accepted: number; readonly share: string }

/** One row per group, in the order given (never sorted by a count), and the All row, which is the sum of the rows. A job under an unlisted group is a RangeError. */
export function quoteCounts(groups: readonly CountGroup[], jobs: readonly ApprovedJob[]): { rows: QuoteCountRow[]; all: { approved: number; accepted: number; share: string } } {
  const ids = new Set(groups.map((g) => g.id));
  for (const j of jobs) if (!ids.has(j.group)) throw new RangeError(`no row for group ${j.group}`);
  const rows = groups.map((g) => {
    const mine = jobs.filter((j) => j.group === g.id);
    const accepted = mine.filter((j) => j.accepted).length;
    return { id: g.id, name: g.name, approved: mine.length, accepted, share: acceptShare(mine.length, accepted) };
  });
  const accepted = jobs.filter((j) => j.accepted).length;
  return { rows, all: { approved: jobs.length, accepted, share: acceptShare(jobs.length, accepted) } };
}

/** Jobs per reason, every reason listed in the order given (0 when none) and their count. A reason not listed is not counted. */
export function reasonCounts<R extends string>(order: readonly R[], reasons: readonly R[]): { rows: { reason: R; count: number }[]; all: { count: number } } {
  const rows = order.map((reason) => ({ reason, count: reasons.filter((r) => r === reason).length }));
  return { rows, all: { count: rows.reduce((n, r) => n + r.count, 0) } };
}

/** Projects received per source, in the order given: leads counts every project received (the design's "leads received"), jobs counts those among them with an executed agreement; jobs is a subset of leads (final review: the board draws leads as all received). */
export function sourceCounts<S extends string>(order: readonly S[], projects: readonly { source: S; isJob: boolean }[]): { rows: { source: S; leads: number; jobs: number }[]; all: { leads: number; jobs: number } } {
  const rows = order.map((source) => {
    const mine = projects.filter((p) => p.source === source);
    const jobs = mine.filter((p) => p.isJob).length;
    return { source, leads: mine.length, jobs };
  });
  return { rows, all: { leads: rows.reduce((n, r) => n + r.leads, 0), jobs: rows.reduce((n, r) => n + r.jobs, 0) } };
}
