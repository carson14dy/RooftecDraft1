// A15b (plan 1.4h, rows W51 to W54; COM-1 to COM-7): the commission rule. Pure: integer cents and scaled percents in bigint, no
// floats, no I/O. Commission is a share of the job's profit on each cleared payment: payment x (profit / contract price) x rate, to
// the cent (half up). It is paid out of profit and is never a cost: nothing here reads or writes a cost line. Unknown is never zero.
import { mulDivHalfUp } from "./fixed";
import { type Cents, HUNDRED_PERCENT, type Percent } from "./units";
import { type Maybe, known, unknown } from "./unknown";

export type LeadType = "company" | "found";
export const LEAD_TYPES: readonly LeadType[] = ["company", "found"];
export const LEAD_TYPE_WORDS: Readonly<Record<LeadType, string>> = { company: "Company lead", found: "Found by the rep" };
export type CommissionKind = "payment" | "reversal" | "closeout_adjustment";
export const COMMISSION_KINDS: readonly CommissionKind[] = ["payment", "reversal", "closeout_adjustment"];
export type CommissionState = "earned" | "approved" | "paid_out";
export const COMMISSION_STATES: readonly CommissionState[] = ["earned", "approved", "paid_out"];
/** Where the profit of a line came from: the estimate (costs as recorded before the job closes) or the actual costs (after it closes). */
export type ProfitSource = "estimate" | "actual_costs";

/** The reason every line carries while the job's profit is unknown; screens print it as "unknown: <reason>". */
export const COSTS_INCOMPLETE = "this job's costs are not complete";
export const COMMISSION_COSTS_UNKNOWN = `unknown: ${COSTS_INCOMPLETE}`;
export const RATES_NOT_SET = "the commission rates are not set";
export const RATE_NOT_SET_FOR_DAY = "no commission rate was in force on the day the agreement was executed";
export const CONTRACT_NOT_POSITIVE = "the contract price is not known";

/** The two company rates (COM-3 and COM-4), as percents held to 4 decimals (12% is 120000n). They start as the base pair COM-3/COM-4; the Owner or an Admin enters later pairs. */
export interface CommissionRates {
  readonly companyLead: Percent;
  readonly foundByRep: Percent;
}
export interface RateRow extends CommissionRates {
  /** The first day the rates apply, as "YYYY-MM-DD" (the company's local day). */
  readonly startDay: string;
}

/** The rates in force on a day: the row with the latest start day that is not after it. None: the rates were not set that day. */
export function ratesInForce(rows: readonly RateRow[], day: string): CommissionRates | null {
  let best: RateRow | null = null;
  for (const r of rows) if (r.startDay <= day && (best === null || r.startDay > best.startDay)) best = r;
  return best === null ? null : { companyLead: best.companyLead, foundByRep: best.foundByRep };
}

/** The day the company's base pair (COM-3 and COM-4 on the constants page) starts: before any day a job can be executed. */
export const BASE_RATES_START_DAY = "0000-01-01";

/**
 * A job uses the rates in force on the day its agreement was executed (W51). A rate change never reaches an executed job. `base` is the
 * pair on the constants page (COM-3, COM-4): it applies from the start until the Owner or an Admin enters a later pair. With no base and
 * no row the rates are unset and the answer is unknown.
 */
export function rateFor(leadType: LeadType, rows: readonly RateRow[], agreementExecutedDay: string | null, base?: CommissionRates): Maybe<Percent> {
  const all: readonly RateRow[] = base ? [{ startDay: BASE_RATES_START_DAY, ...base }, ...rows] : rows;
  if (all.length === 0) return unknown(RATES_NOT_SET);
  if (agreementExecutedDay === null) return unknown(RATE_NOT_SET_FOR_DAY);
  const r = ratesInForce(all, agreementExecutedDay);
  if (r === null) return unknown(RATE_NOT_SET_FOR_DAY);
  return known(leadType === "found" ? r.foundByRep : r.companyLead);
}

/**
 * The commission on a cleared amount: payment x (profit / contract price) x rate, one rounding, half up to the cent.
 * Unknown while the profit is unknown (never zero). $0.00 for a job with no profit or a loss, whatever the rate: the rep is never
 * charged (COM-7). The excise tax is not deducted before profit (COM-6): the caller passes the profit of jobProfit, which has none.
 */
export function commissionAmount(i: { readonly payment: Cents; readonly contract: Maybe<Cents>; readonly profit: Maybe<Cents>; readonly rate: Maybe<Percent> }): Maybe<Cents> {
  if (i.payment < 0n) throw new RangeError("a payment is not negative: a refund is a reversal");
  if (!i.profit.known) return unknown(COSTS_INCOMPLETE);
  if (i.profit.value <= 0n) return known(0n);
  if (!i.contract.known || i.contract.value <= 0n) return unknown(CONTRACT_NOT_POSITIVE);
  if (!i.rate.known) return i.rate;
  return known(mulDivHalfUp(i.payment * i.profit.value, i.rate.value, i.contract.value * HUNDRED_PERCENT));
}

/**
 * The reversing line of a refunded or returned payment. The reversal to date is round(original x refunded to date / payment), capped at
 * the original; this line is that less what earlier reversals took back, so two half refunds reverse the whole line to the cent and never
 * more. The original line stays as it is; this is a new, negative line.
 */
export function reversalAmount(i: {
  readonly original: Maybe<Cents>;
  readonly paymentCents: Cents;
  /** Everything refunded of this payment so far, this refund included. */
  readonly refundedToDateCents: Cents;
  /** What the earlier reversal lines of this payment took back (a positive sum). */
  readonly earlierReversedCents: Cents;
}): Maybe<Cents> {
  if (i.paymentCents <= 0n || i.refundedToDateCents <= 0n || i.earlierReversedCents < 0n) throw new RangeError("a reversal names a payment and an amount");
  if (!i.original.known) return i.original;
  const total = i.refundedToDateCents >= i.paymentCents ? i.original.value : mulDivHalfUp(i.original.value, i.refundedToDateCents, i.paymentCents);
  const share = total > i.earlierReversedCents ? total - i.earlierReversedCents : 0n;
  return known(-share);
}

/**
 * The closeout adjustment (W52, COM-5): what makes the job's total equal the commission worked out from its actual costs. The target is
 * the commission on everything cleared (net of refunds), with the rate of the job's lead type now; the adjustment is the target less
 * the lines already made (a line whose amount is unknown has no amount and counts for nothing: the adjustment replaces it). A negative
 * adjustment is a line like any other and is netted against later commission (netLines), never taken from a past line.
 */
export function closeoutAdjustment(i: {
  readonly netClearedCents: Cents;
  readonly contract: Maybe<Cents>;
  readonly profit: Maybe<Cents>;
  readonly rate: Maybe<Percent>;
  readonly existing: readonly Maybe<Cents>[];
}): Maybe<Cents> {
  const target = commissionAmount({ payment: i.netClearedCents < 0n ? 0n : i.netClearedCents, contract: i.contract, profit: i.profit, rate: i.rate });
  if (!target.known) return target;
  let sum = 0n;
  for (const e of i.existing) if (e.known) sum += e.value;
  return known(target.value - sum);
}

export interface NetInput {
  readonly id: string;
  readonly amount: Maybe<Cents>;
}
export interface NetRow {
  readonly id: string;
  readonly amount: Maybe<Cents>;
  /** Of a positive line: what an earlier negative balance took off it. */
  readonly nettedCents: Cents;
  /** What is due on the line: its amount less what was netted. Never negative: the rep is never charged. Unknown while the amount is. */
  readonly payable: Maybe<Cents>;
}
/**
 * A negative line (a reversal, or a closeout adjustment below zero) is carried and netted against the rep's next lines, in the order the
 * lines were made. No past line changes: the netting is worked out here, on read. `carry` is the negative balance still outstanding.
 */
export function netLines(lines: readonly NetInput[]): { readonly rows: readonly NetRow[]; readonly carry: Cents } {
  let carry = 0n;
  const rows: NetRow[] = [];
  for (const l of lines) {
    if (!l.amount.known) {
      rows.push({ id: l.id, amount: l.amount, nettedCents: 0n, payable: l.amount });
      continue;
    }
    const a = l.amount.value;
    if (a < 0n) {
      carry += -a;
      rows.push({ id: l.id, amount: l.amount, nettedCents: 0n, payable: known(0n) });
      continue;
    }
    const taken = a < carry ? a : carry;
    carry -= taken;
    rows.push({ id: l.id, amount: l.amount, nettedCents: taken, payable: known(a - taken) });
  }
  return { rows, carry };
}

export const APPROVE_UNKNOWN = "A line with an unknown amount cannot be approved: this job's costs are not complete.";
/** Approve is refused while the amount is unknown, and for a line already approved or paid out. */
export function approveRefusal(l: { readonly amount: Maybe<Cents>; readonly state: CommissionState }): string | null {
  if (l.state !== "earned") return "This line is already approved.";
  if (!l.amount.known) return APPROVE_UNKNOWN;
  return null;
}
export function payoutRefusal(l: { readonly state: CommissionState }): string | null {
  if (l.state === "earned") return "Approve the line before marking it paid out.";
  if (l.state === "paid_out") return "This line is already paid out.";
  return null;
}

/** A new pair of rates starts after today and after the pair before it, so no job already executed meets it (the base pair counts as a pair). */
export function rateStartAllowed(i: { readonly existing: readonly RateRow[]; readonly startDay: string; readonly today: string }): boolean {
  return i.startDay > i.today && i.existing.every((r) => r.startDay < i.startDay);
}

/** A seller's default lead type when nothing was recorded: a lead the seller entered is found by the seller (set at entry), every other is the company's. */
export const DEFAULT_LEAD_TYPE: LeadType = "company";
