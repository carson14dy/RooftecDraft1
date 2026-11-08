// T14 (P04; C.3, C.4, C.5, CG11, FX09, invariants 6 and 10): the payment ledger
// arithmetic. Pure and exact: integer cents in bigint, no I/O, no floats.
// Unknown is never zero: an unset constant stays unknown and names its ID.
import type { AgreementStoredState } from "./agreement";
import type { IsoDay } from "./clocks";
import { satisfiesGate } from "./evidence";
import { mulDivHalfUp } from "./fixed";
import { type Cents, HUNDRED_PERCENT, type Percent } from "./units";
import { type Maybe, type Unknown, known, unknown } from "./unknown";

/** Which installment of the schedule a payment belongs to. */
export type InstallmentKind = "deposit" | "progress" | "final";
/** Installments in schedule order. */
export const INSTALLMENT_KINDS: readonly InstallmentKind[] = ["deposit", "progress", "final"];
/** What a ledger row records. */
export type PaymentEventKind = "pending" | "settled" | "failed" | "held_by_mortgagee" | "released_by_mortgagee" | "refund" | "reversal";
/** Every ledger row kind. */
export const PAYMENT_EVENT_KINDS: readonly PaymentEventKind[] = ["pending", "settled", "failed", "held_by_mortgagee", "released_by_mortgagee", "refund", "reversal"];
/** Who pays. */
export type PayerType = "homeowner" | "insurer" | "mortgagee";
/** Every payer type. */
export const PAYER_TYPES: readonly PayerType[] = ["homeowner", "insurer", "mortgagee"];
/** A ledger row's mode: never 'live' while MNY-8 is off. */
export type LedgerMode = "simulated" | "manual";
/** MNY-7's deposit rule; percent is in Percent units (HUNDRED_PERCENT = 1_000_000n = 100%, so 10% = 100_000n). */
export type DepositRule = { readonly cap: "off" } | { readonly cap: "on"; readonly percent: Percent; readonly maxCents: Cents };
/** The three installment amounts in cents. */
export type InstallmentAmounts = Readonly<Record<InstallmentKind, Cents>>;
/** One append-only ledger row. */
export interface LedgerEvent {
  readonly id: string;
  readonly kind: PaymentEventKind;
  readonly amount: Cents;
  readonly installment: InstallmentKind | null;
  readonly relatesTo: string | null;
  readonly mode: LedgerMode;
  readonly payer: PayerType;
}
/** Reason shown while the installment amounts are unset. */
export const MNY7_UNSET = "installment amounts not set (MNY-7)";
/** Reason shown while the deposit rule is unset. */
export const DEPOSIT_RULE_UNSET = "deposit rule not set (MNY-7)";
/** Reason shown for any payout: there is no provider. */
export const NO_PAYOUT = "no payment provider: MNY-8 off";
/** Reason shown when an invoice would have nothing due. */
export const NOTHING_DUE = "nothing due";
/** Reason shown while restocking and emergency-repair amounts are unset. */
export const REFUND_AMOUNT_UNSET = "restocking and emergency-repair amounts not set; pending counsel";
/** Reason shown when a refund question is asked of an agreement that is not cancelled. */
export const NOT_CANCELLED = "the agreement is not cancelled";
/** Reason shown while a manual settled payment is recorded but not yet applied to the ledger. */
export const REFUND_UNAPPLIED_PAYMENT = "a payment entered before the cancellation is not yet applied";
/** Reason shown while a pending or held payment is not resolved. */
export const REFUND_UNRESOLVED_PAYMENT = "a pending or held payment is not resolved";

/** One installment's figures: amount, money paid against it, and whether it is paid. */
export interface InstallmentState { readonly amount: Maybe<Cents>; readonly paid: Cents; readonly credited: Cents; readonly isPaid: Maybe<boolean> }
/** The ledger's figures for one agreement. */
export interface LedgerSummary {
  readonly contract: Cents;
  readonly collected: Cents;
  readonly pending: Cents;
  readonly failed: Cents;
  readonly heldByMortgagee: Cents;
  readonly refunded: Cents;
  readonly reversed: Cents;
  readonly simulated: Cents;
  readonly invoiced: Cents;
  readonly credited: Cents;
  readonly receivable: Cents;
  readonly remainingNotInvoiced: Maybe<Cents>;
  readonly outstanding: Cents;
  readonly overpaid: Cents;
  readonly payout: Unknown;
  readonly perInstallment: Readonly<Record<InstallmentKind, InstallmentState>>;
}

const maxOf = (a: bigint, b: bigint): bigint => (a > b ? a : b);
const nonNeg = (a: bigint): bigint => maxOf(a, 0n);

/** Cumulative installments up to and including `through`. */
function cumulative(a: InstallmentAmounts, through: InstallmentKind): Cents {
  let total = 0n;
  for (const k of INSTALLMENT_KINDS) {
    total += a[k];
    if (k === through) break;
  }
  return total;
}

/**
 * MNY-7's deposit cap: the lesser of the percent of the contract (half-up) and
 * the dollar cap. Unknown while the rule is unset.
 */
export function depositCap(contract: Cents, rule: DepositRule | null): Maybe<Cents | "no_cap"> {
  if (contract <= 0n) throw new RangeError("contract must be positive");
  if (rule === null) return unknown(DEPOSIT_RULE_UNSET);
  if (rule.cap === "off") return known("no_cap");
  const byPercent = mulDivHalfUp(contract, rule.percent, HUNDRED_PERCENT);
  return known(byPercent < rule.maxCents ? byPercent : rule.maxCents);
}

/**
 * Check an installment schedule against the contract and the deposit rule.
 * Order: positive amounts, exact sum, then the cap (not checked while MNY-7 is unset).
 */
export function checkSchedule(i: {
  readonly contract: Cents;
  readonly amounts: InstallmentAmounts;
  readonly rule: DepositRule | null;
}):
  | { readonly ok: true; readonly capCheck: "passed" | "no_cap" | "not_checked_mny7_unset" }
  | { readonly ok: false; readonly reason: "not_positive" | "sum_mismatch" | "deposit_over_cap" } {
  const { contract, amounts, rule } = i;
  if (contract <= 0n || INSTALLMENT_KINDS.some((k) => amounts[k] <= 0n)) return { ok: false, reason: "not_positive" };
  if (amounts.deposit + amounts.progress + amounts.final !== contract) return { ok: false, reason: "sum_mismatch" };
  if (rule === null) return { ok: true, capCheck: "not_checked_mny7_unset" };
  if (rule.cap === "off") return { ok: true, capCheck: "no_cap" };
  const cap = depositCap(contract, rule);
  if (cap.known && cap.value !== "no_cap" && amounts.deposit > cap.value) return { ok: false, reason: "deposit_over_cap" };
  return { ok: true, capCheck: "passed" };
}

/**
 * Split a contract by cumulative Percent units (0 < c0 < c1 < c2 = 100%). The
 * parts sum exactly to the contract. A test vector only until MNY-7 is set
 * (open item 4): it is not a product rule.
 */
export function splitByCumulative(contract: Cents, cum: readonly [bigint, bigint, bigint]): readonly [Cents, Cents, Cents] {
  if (contract <= 0n) throw new RangeError("contract must be positive");
  if (!(0n < cum[0] && cum[0] < cum[1] && cum[1] < cum[2] && cum[2] === HUNDRED_PERCENT)) {
    throw new RangeError("cumulative percents must increase strictly and end at 100%");
  }
  const p1 = mulDivHalfUp(contract, cum[0], HUNDRED_PERCENT);
  const p2 = mulDivHalfUp(contract, cum[1], HUNDRED_PERCENT);
  return [p1, p2 - p1, contract - p2];
}

/**
 * The amount due now on an invoice through an installment: the cumulative
 * installments minus the credits (credit memos permanently lower what is owed)
 * minus what is collected. Unknown (nothing due) at or below zero.
 */
export function invoiceDue(i: {
  readonly through: InstallmentKind;
  readonly installments: InstallmentAmounts;
  readonly collected: Cents;
  readonly credits?: Cents;
}): Maybe<Cents> {
  const credits = i.credits ?? 0n;
  if (i.collected < 0n) throw new RangeError("collected must not be negative");
  if (credits < 0n) throw new RangeError("credits must not be negative");
  const due = cumulative(i.installments, i.through) - credits - i.collected;
  return due <= 0n ? unknown(NOTHING_DUE) : known(due);
}

/**
 * Summarise the ledger. Only manual rows count; simulated rows count only in
 * `simulated`. `invoicedThrough` is the latest installment kind with an invoice
 * (null when none): each invoice's due_now already nets earlier collections, so
 * every figure is taken from the cumulative installments, not by summing invoices.
 * `invoicedDue` is validated but no figure uses it any more.
 *
 * A credit memo permanently lowers what the customer owes on the installment of
 * the invoice it corrects. `credits` is their total and `installmentCredits` the
 * same by installment kind (required when credits > 0, and summing to credits):
 *   invoiced = cumulative installments through invoicedThrough (gross)
 *   credited = credits
 *   receivable = max(0, invoiced - credited - collected)
 *   outstanding = max(0, contract - credited - collected)
 *   overpaid = max(0, collected + credited - contract)
 *   remainingNotInvoiced = max(0, contract - max(invoiced, collected + credited))
 *   isPaid(k) = paid(k) + credits(k) >= amount(k)
 * so outstanding = receivable + remainingNotInvoiced whenever it is known.
 */
export function ledgerSummary(i: {
  readonly contract: Cents;
  readonly installments: Maybe<InstallmentAmounts>;
  readonly invoicedThrough: InstallmentKind | null;
  readonly invoicedDue: Cents;
  readonly credits: Cents;
  readonly installmentCredits?: Readonly<Record<InstallmentKind, Cents>>;
  readonly events: readonly LedgerEvent[];
}): LedgerSummary {
  const { contract, installments, invoicedThrough, invoicedDue, credits, events } = i;
  const instCredits: Record<InstallmentKind, Cents> = i.installmentCredits
    ? { deposit: i.installmentCredits.deposit, progress: i.installmentCredits.progress, final: i.installmentCredits.final }
    : { deposit: 0n, progress: 0n, final: 0n };
  if (contract <= 0n) throw new RangeError("contract must be positive");
  if (invoicedDue < 0n || credits < 0n) throw new RangeError("invoicedDue and credits must not be negative");
  if (installments.known && INSTALLMENT_KINDS.some((k) => installments.value[k] <= 0n)) {
    throw new RangeError("installment amounts must be positive");
  }
  if (INSTALLMENT_KINDS.some((k) => instCredits[k] < 0n)) throw new RangeError("installment credits must not be negative");
  if (INSTALLMENT_KINDS.reduce((s, k) => s + instCredits[k], 0n) !== credits) {
    throw new TypeError(i.installmentCredits ? "installment credits must add up to credits" : "credits need installmentCredits");
  }
  if (invoicedThrough !== null && !installments.known) throw new TypeError("an invoice exists but the installment amounts are unset");

  const byId = new Map<string, LedgerEvent>();
  for (const e of events) {
    if (e.amount <= 0n) throw new RangeError("event amounts must be positive");
    if (byId.has(e.id)) throw new TypeError(`duplicate event id ${e.id}`);
    if (e.relatesTo !== null && !byId.has(e.relatesTo)) throw new TypeError(`event ${e.id} relates to an earlier event that does not exist`);
    byId.set(e.id, e);
  }

  const related = (kinds: readonly PaymentEventKind[]): Set<string> => {
    const out = new Set<string>();
    for (const e of events) if (e.relatesTo !== null && kinds.includes(e.kind)) out.add(e.relatesTo);
    return out;
  };
  const resolved = related(["settled", "failed"]);
  const released = related(["released_by_mortgagee"]);

  const manual = events.filter((e) => satisfiesGate(e.mode));
  const total = (rows: readonly LedgerEvent[], kind: PaymentEventKind): Cents =>
    rows.filter((e) => e.kind === kind).reduce((s, e) => s + e.amount, 0n);

  const settled = total(manual, "settled");
  const refunded = total(manual, "refund");
  const reversed = total(manual, "reversal");
  const collected = settled - refunded - reversed;
  if (collected < 0n) throw new RangeError("refunds and reversals exceed the settled amounts");

  const pending = manual.filter((e) => e.kind === "pending" && !resolved.has(e.id)).reduce((s, e) => s + e.amount, 0n);
  const held = manual.filter((e) => e.kind === "held_by_mortgagee" && !released.has(e.id)).reduce((s, e) => s + e.amount, 0n);
  const sim = events.filter((e) => !satisfiesGate(e.mode));
  const simulated = total(sim, "settled") - total(sim, "refund") - total(sim, "reversal");

  const installmentOf = (e: LedgerEvent): InstallmentKind => {
    let cur: LedgerEvent = e;
    for (;;) {
      if (cur.installment !== null) return cur.installment;
      if (cur.relatesTo === null) throw new TypeError(`event ${e.id} has no installment`);
      cur = byId.get(cur.relatesTo) as LedgerEvent;
    }
  };
  const paid: Record<InstallmentKind, Cents> = { deposit: 0n, progress: 0n, final: 0n };
  for (const e of manual) {
    if (e.kind === "settled") paid[installmentOf(e)] += e.amount;
    else if (e.kind === "refund" || e.kind === "reversal") paid[installmentOf(e)] -= e.amount;
  }
  if (INSTALLMENT_KINDS.some((k) => paid[k] < 0n)) throw new RangeError("a refund or reversal exceeds its installment's settled amount");

  const amounts = installments.known ? installments.value : null;
  const state = (k: InstallmentKind): InstallmentState => ({
    amount: amounts ? known(amounts[k]) : unknown(MNY7_UNSET),
    paid: paid[k],
    credited: instCredits[k],
    isPaid: amounts ? known(paid[k] + instCredits[k] >= amounts[k]) : unknown(MNY7_UNSET),
  });

  const cumThrough = amounts && invoicedThrough !== null ? cumulative(amounts, invoicedThrough) : 0n;
  if (credits > cumThrough) throw new RangeError("credits exceed the invoiced installments");
  return {
    contract,
    collected,
    pending,
    failed: total(manual, "failed"),
    heldByMortgagee: held,
    refunded,
    reversed,
    simulated,
    invoiced: cumThrough,
    credited: credits,
    receivable: nonNeg(cumThrough - credits - collected),
    remainingNotInvoiced: amounts ? known(nonNeg(contract - maxOf(cumThrough, collected + credits))) : unknown(MNY7_UNSET),
    outstanding: nonNeg(contract - credits - collected),
    overpaid: nonNeg(collected + credits - contract),
    payout: unknown(NO_PAYOUT),
    perInstallment: { deposit: state("deposit"), progress: state("progress"), final: state("final") },
  };
}

/** Whether an installment is paid: the readiness hook T15 uses. Unknown while MNY-7 is unset. */
export function installmentPaid(s: LedgerSummary, k: InstallmentKind): Maybe<boolean> {
  return s.perInstallment[k].isPaid;
}

/**
 * What a cancelled agreement owes back. The restocking and emergency-repair
 * amounts are unset, so a cancelled agreement with money collected owes an
 * unknown amount (pending counsel); the due day passes through.
 */
export function refundObligation(i: {
  readonly state: AgreementStoredState;
  readonly collected: Cents;
  readonly refunded: Cents;
  readonly refundDueBy: Maybe<IsoDay>;
  /** A manual settled entry is recorded but not yet applied to the ledger. */
  readonly unappliedSettled?: boolean;
  readonly pending?: Cents;
  readonly heldByMortgagee?: Cents;
}): { readonly owed: Maybe<Cents>; readonly dueBy: Maybe<IsoDay> } {
  const pending = i.pending ?? 0n;
  const held = i.heldByMortgagee ?? 0n;
  if (i.collected < 0n || i.refunded < 0n) throw new RangeError("collected and refunded must not be negative");
  if (pending < 0n || held < 0n) throw new RangeError("pending and held must not be negative");
  if (i.state !== "cancelled") return { owed: known(0n), dueBy: unknown(NOT_CANCELLED) };
  if (i.collected > 0n) return { owed: unknown(REFUND_AMOUNT_UNSET), dueBy: i.refundDueBy };
  if (i.unappliedSettled === true) return { owed: unknown(REFUND_UNAPPLIED_PAYMENT), dueBy: i.refundDueBy };
  if (pending + held > 0n) return { owed: unknown(REFUND_UNRESOLVED_PAYMENT), dueBy: i.refundDueBy };
  return { owed: known(0n), dueBy: i.refundDueBy };
}
