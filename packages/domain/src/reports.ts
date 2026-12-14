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

/** The median of minutes (the mean of the two middle values for an even count), or null for none: never 0 for nothing. */
export function medianMinutes(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** The median across jobs of one timer, over the jobs where it is recorded; `jobs` is how many fed it. None recorded: not recorded. */
export function medianOfTimers(timers: readonly Timer[]): Timer | { readonly recorded: true; readonly minutes: number; readonly jobs: number } {
  const minutes: number[] = [];
  for (const t of timers) if (t.recorded) minutes.push(t.minutes);
  const m = medianMinutes(minutes);
  return m === null ? NOT_RECORDED : { recorded: true, minutes: m, jobs: minutes.length };
}

export interface PhotoStamps { readonly capturedAt: Date; readonly durableAt: Date | null }
export type CaptureToDurable =
  | { readonly recorded: true; readonly photos: number; readonly medianMinutes: number; readonly pending: number; readonly clockSkewed: number }
  | { readonly recorded: false; readonly label: "not recorded"; readonly photos: 0; readonly pending: number; readonly clockSkewed: number };

/**
 * Photo capture to durable (W1), per job. A photo with no durable_at is pending; durable before captured is the phone's clock
 * (counted as clockSkewed, never used as a negative or zero). The median is over the photos with both times running forward.
 */
export function captureToDurable(photos: readonly PhotoStamps[]): CaptureToDurable {
  let pending = 0;
  let clockSkewed = 0;
  const minutes: number[] = [];
  for (const p of photos) {
    if (!p.durableAt) pending += 1;
    else if (p.durableAt.getTime() < p.capturedAt.getTime()) clockSkewed += 1;
    else minutes.push(Math.floor((p.durableAt.getTime() - p.capturedAt.getTime()) / 60_000));
  }
  const m = medianMinutes(minutes);
  return m === null
    ? { recorded: false, label: "not recorded", photos: 0, pending, clockSkewed }
    : { recorded: true, photos: minutes.length, medianMinutes: m, pending, clockSkewed };
}

const hundredths = (s: string): bigint => {
  const m = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new RangeError(`not a decimal: ${s}`);
  const v = BigInt(m[2]!) * 100n + BigInt((m[3] ?? "").padEnd(2, "0") || "0");
  return m[1] ? -v : v;
};
const fixed = (v: bigint, scale: bigint): string => {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const digits = scale === 100n ? 2 : 1;
  const whole = a / scale;
  const frac = (a % scale).toString().padStart(digits, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
};

/**
 * Measured minus draft roof area in square feet, and as a percent of the draft (one decimal, halves away from zero). Both areas are
 * decimal text (numeric(12,2)); a null (unknown) on either side leaves both answers null, and a draft of 0 leaves the percent null.
 */
export function areaDifference(draft: string | null, measured: string | null): { differenceSqFt: string | null; differencePercent: string | null } {
  if (draft === null || measured === null) return { differenceSqFt: null, differencePercent: null };
  const dr = hundredths(draft);
  const diff = hundredths(measured) - dr;
  if (dr === 0n) return { differenceSqFt: fixed(diff, 100n), differencePercent: null };
  // percent in tenths: diff/dr*100*10 = diff*1000/dr, rounded half away from zero
  const num = diff * 1000n;
  const q = num / dr;
  const r = num % dr;
  const abs = (x: bigint) => (x < 0n ? -x : x);
  const tenths = abs(r) * 2n >= abs(dr) ? q + (num < 0n !== dr < 0n ? -1n : 1n) : q;
  return { differenceSqFt: fixed(diff, 100n), differencePercent: fixed(tenths, 10n) };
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

// ---------- A48a part 2: the pilot records (paperwork fix log, baseline, review results) ----------
// Pure checks of what a person types. The lists below are the database's own (migration 170); a test reads the migration against them.

/** The five exit-review figures (T17, the design's review sheet), in the sheet's order. */
export const REVIEW_FIGURES = ["wipe", "restore", "export", "unaided", "teachback"] as const;
export type ReviewFigure = (typeof REVIEW_FIGURES)[number];
export const REVIEW_FIGURE_LABELS: Readonly<Record<ReviewFigure, string>> = {
  wipe: "Photo durability",
  restore: "Restore drill",
  export: "Export reopens without the app",
  unaided: "Field use unaided",
  teachback: "Job summary teach-back",
};
/** What a review can find: passed or not passed (never a third state). */
export const REVIEW_RESULTS = ["passed", "not_passed"] as const;
export type ReviewResult = (typeof REVIEW_RESULTS)[number];

/** The five baseline measures, as the answer names them, in the sheet's order. */
export const BASELINE_FIELDS = ["fixes", "arriveMinutes", "roofMinutes", "officeMinutes", "photosDocuments"] as const;
export type BaselineField = (typeof BASELINE_FIELDS)[number];

/**
 * The document kinds a paperwork fix line may name (A48a part 2, review round 1): the papers Rooftec signs or sends. They are the kinds the job's
 * document list (server/document-rows.ts ListedKind) gives them. Uploaded job files, the work order, pick list and inspection report (internal
 * prints) and the payment papers are not. The completion certificate and the warranty count too (Carson, 2026-12-14: build with the
 * recommended option; he may change it later): they are papers Rooftec stores and hands to the customer.
 */
export const SIGNED_DOCUMENT_KINDS: readonly string[] = ["quote", "agreement", "change_order", "cancellation_notice", "execution_record", "certificate", "warranty"];
export const PILOT_LIMITS = { text: 300, minutesMax: 999, baselineMax: 9999, who: 120, note: 500 } as const;

export type PilotCheck<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly field: string; readonly message: string };
const bad = (field: string, message: string): PilotCheck<never> => ({ ok: false, field, message });

const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** A whole number from a JSON integer or a plain digit string, between min and max. */
function whole(v: unknown, min: number, max: number): number | null {
  const n = typeof v === "number" && Number.isInteger(v) ? v : typeof v === "string" && /^[0-9]{1,5}$/.test(v) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

function words(body: Record<string, unknown>, field: string, max: number, label: string): PilotCheck<string> {
  const v = body[field];
  if (typeof v !== "string" || v.trim() === "" || v.trim().length > max) return bad(field, `${label} is required, 1 to ${max} characters.`);
  if (v.includes("\u0000")) return bad(field, `${label} holds a character that cannot be stored.`);
  return { ok: true, value: v.trim() };
}

/** A fix line's own words and minutes (the job and the document are the route's). */
export function checkFixText(raw: unknown): PilotCheck<{ what: string; minutes: number }> {
  const b = asRecord(raw);
  const what = words(b, "what", PILOT_LIMITS.text, "What was fixed");
  if (!what.ok) return what;
  const minutes = whole(b.minutes, 1, PILOT_LIMITS.minutesMax);
  if (minutes === null) return bad("minutes", `minutes is a whole number, 1 to ${PILOT_LIMITS.minutesMax}.`);
  return { ok: true, value: { what: what.value, minutes } };
}

/** A withdrawal's reason. */
export function checkWithdrawalReason(raw: unknown): PilotCheck<string> {
  return words(asRecord(raw), "reason", PILOT_LIMITS.text, "The reason");
}

/** The baseline: all five measures, each a whole number 0 to 9999; a measure not taken is typed as 0 by the person, never defaulted. */
export function checkBaseline(raw: unknown): PilotCheck<Record<BaselineField, number>> {
  const b = asRecord(raw);
  const out = {} as Record<BaselineField, number>;
  for (const f of BASELINE_FIELDS) {
    const n = whole(b[f], 0, PILOT_LIMITS.baselineMax);
    if (n === null) return bad(f, `${f} is a whole number, 0 to ${PILOT_LIMITS.baselineMax}.`);
    out[f] = n;
  }
  return { ok: true, value: out };
}

/** A review result. `today` is today's day (YYYY-MM-DD) in the company's zone; the checked day is a real day, not after it. */
export function checkReview(raw: unknown, today: string): PilotCheck<{ figure: ReviewFigure; result: ReviewResult; checkedOn: string; checkedBy: string; note: string | null }> {
  const b = asRecord(raw);
  if (typeof b.figure !== "string" || !(REVIEW_FIGURES as readonly string[]).includes(b.figure)) return bad("figure", `figure is one of ${REVIEW_FIGURES.join(", ")}.`);
  if (typeof b.result !== "string" || !(REVIEW_RESULTS as readonly string[]).includes(b.result)) return bad("result", `result is ${REVIEW_RESULTS.join(" or ")}.`);
  const day = b.checkedOn;
  const real = typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day;
  if (!real || (day as string) < "1900-01-01") return bad("checkedOn", "checkedOn is a day, YYYY-MM-DD, from 1900 on.");
  if ((day as string) > today) return bad("checkedOn", "checkedOn is not after today.");
  const who = words(b, "checkedBy", PILOT_LIMITS.who, "Who checked it");
  if (!who.ok) return who;
  let note: string | null = null;
  if (b.note !== undefined && b.note !== null) {
    if (typeof b.note !== "string" || b.note.trim().length > PILOT_LIMITS.note) return bad("note", `note is up to ${PILOT_LIMITS.note} characters.`);
    if (b.note.includes("\u0000")) return bad("note", "note holds a character that cannot be stored.");
    note = b.note.trim() === "" ? null : b.note.trim();
  }
  return { ok: true, value: { figure: b.figure as ReviewFigure, result: b.result as ReviewResult, checkedOn: day as string, checkedBy: who.value, note } };
}
