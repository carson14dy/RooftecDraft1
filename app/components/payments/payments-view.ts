// Client types, labels and pure helpers for the Payments screens (T14). Shapes copy the server's
// GET /api/projects/:id/payments body (server/payments.ts, payment-documents.ts, payment-inbound.ts, lien.ts).
// Money is the server's dollar text or bigint cents; never a float.
import { dollars, formatDollars } from "@rooftec/domain";
import type { IconName } from "../Icon";
import type { MaybeView } from "../measurements/view";

export type { MaybeView };

export type InstallmentKind = "deposit" | "progress" | "final";
export const INSTALLMENTS: readonly InstallmentKind[] = ["deposit", "progress", "final"];
export type PaymentEventKind = "pending" | "settled" | "failed" | "held_by_mortgagee" | "released_by_mortgagee" | "refund" | "reversal";
export type PayerType = "homeowner" | "insurer" | "mortgagee";
export const PAYER_TYPES: readonly PayerType[] = ["homeowner", "insurer", "mortgagee"];

export interface InstallmentView {
  kind: InstallmentKind;
  amount: string;
  dueUpon: string;
  dueOn: string | null;
  lienWaiver: "none" | "progress" | "final";
  paid: string;
  isPaid: MaybeView<boolean>;
}
export type ScheduleView =
  | { known: false; reason: string }
  | {
      known: true;
      id: string;
      number: number;
      supersedesId: string | null;
      contract: string;
      capCheck: "passed" | "no_cap" | "not_checked_mny7_unset" | "over_cap_acknowledged";
      depositRule: unknown;
      settingsVersion: string;
      createdAt: string;
      installments: InstallmentView[];
    };
export interface SummaryView {
  contract: string;
  collected: string;
  pending: string;
  failed: string;
  heldByMortgagee: string;
  refunded: string;
  reversed: string;
  simulated: string;
  invoiced: string;
  receivable: string;
  outstanding: string;
  overpaid: string;
  remainingNotInvoiced: MaybeView<string>;
  payout: { known: false; reason: string };
  perInstallment: Record<InstallmentKind, { amount: MaybeView<string>; paid: string; isPaid: MaybeView<boolean> }>;
}
export interface EventView {
  id: string;
  kind: PaymentEventKind;
  amount: string;
  installment: InstallmentKind;
  relatesTo: string | null;
  payerType: PayerType;
  payerContactId: string | null;
  occurredOn: string;
  tender: string | null;
  reference: string | null;
  mode: "manual" | "simulated";
  modeLabel: string;
  recorded: { userId: string; name: string | null; at: string };
}
export interface InboundView {
  inboundId: string;
  source: "manual" | "simulated_provider";
  eventId: string;
  mode: "manual" | "simulated";
  kind: PaymentEventKind;
  amount: string;
  receivedAt: string;
  receivedBy: string;
  conflictsWith: string | null;
  reason: string;
  /** The server's one sentence saying what to do, or null when the reason needs none. */
  detail: string | null;
}
export interface PaymentDocumentView {
  id: string;
  kind: "invoice" | "receipt" | "credit_memo";
  schema: string;
  installment: InstallmentKind;
  issuedOn: string;
  contract: string;
  paidToDate: string | null;
  dueNow: string | null;
  amount: string | null;
  credited: string | null;
  number: null;
  numberUnknownReason: string;
  paymentEventId: string | null;
  correctsDocumentId: string | null;
  sha256: string;
  byteSize: number;
  createdAt: string;
  pdfUrl: string;
}
export interface WorkDayView {
  id: string;
  day: string;
  /** The server sends it on every row (server/lien.ts). A callback or a warranty visit is kept for the record and never moves the lien deadline; absent reads as a work day. */
  kind?: "work" | "callback" | "warranty_visit";
  correctsId: string | null;
  note: string | null;
  superseded: boolean;
  entered: { userId: string; name: string | null; at: string };
}
export interface LienView {
  workDays: WorkDayView[];
  lastWorkDay: MaybeView<string>;
  lienDeadline: MaybeView<string>;
  lienDeadlineLabel: string;
}
export interface RefundView {
  owed: MaybeView<string>;
  dueBy: MaybeView<string>;
}
export interface PaymentsAgreement {
  id: string;
  state: "executed" | "cancelled";
  executedAt: string | null;
  refundDueBy: string | null;
}
export type PaymentsData =
  | { agreement: null; reason: string; can: { manage: boolean } }
  | {
      agreement: PaymentsAgreement;
      can: { manage: boolean };
      capNotice: string | null;
      schedule: ScheduleView;
      summary: SummaryView;
      events: EventView[];
      waiting: InboundView[];
      conflicts: InboundView[];
      documents: PaymentDocumentView[];
      refund: RefundView;
      lien: LienView;
    };
export interface PayerContact {
  projectContactId: string;
  name: string;
  role: string;
}

// ---------- labels ----------

export const KIND_TEXT: Record<PaymentEventKind, string> = {
  pending: "Pending",
  settled: "Settled",
  failed: "Failed",
  held_by_mortgagee: "Held by mortgage company",
  released_by_mortgagee: "Released by mortgage company",
  refund: "Refund",
  reversal: "Reversal",
};
export const PAYER_TEXT: Record<PayerType, string> = {
  homeowner: "Homeowner",
  insurer: "Insurance company",
  mortgagee: "Mortgage company",
};
export const INSTALLMENT_TEXT: Record<InstallmentKind, string> = { deposit: "Deposit", progress: "Progress", final: "Final" };
export const CAP_CHECK_TEXT: Record<"passed" | "no_cap" | "not_checked_mny7_unset" | "over_cap_acknowledged", string> = {
  passed: "Deposit cap checked",
  over_cap_acknowledged: "Deposit is over the cap (acknowledged)",
  no_cap: "No deposit cap applies",
  not_checked_mny7_unset: "Deposit cap not checked (MNY-7 not set)",
};
export const DOC_KIND_TEXT: Record<PaymentDocumentView["kind"], string> = { invoice: "Invoice", receipt: "Receipt", credit_memo: "Credit memo" };

/**
 * The chip a ledger entry wears (design draft 1, template 17). The chip's word is always the app's own word for the
 * kind (KIND_TEXT); only its colour and glyph are chosen here, by meaning: money received is positive, a pending entry
 * is sand, a held entry is the warning pair, a failure is negative, and corrections are neutral. Presentation only.
 */
export const KIND_CHIP: Record<PaymentEventKind, { cls: string; icon: IconName }> = {
  settled: { cls: "pill money-paid", icon: "check" },
  pending: { cls: "pill money-open", icon: "loader" },
  failed: { cls: "pill neg", icon: "alert" },
  held_by_mortgagee: { cls: "pill money-held", icon: "lock" },
  released_by_mortgagee: { cls: "pill money-recorded", icon: "check" },
  refund: { cls: "pill money-reconciliation", icon: "refresh" },
  reversal: { cls: "pill money-reconciliation", icon: "refresh" },
};

/** The icon beside each money figure's label (decoration; the label carries the meaning). */
export const FIGURE_ICON: Record<(typeof MONEY_FIGURES)[number]["key"], IconName> = {
  contract: "documents",
  collected: "check",
  pending: "loader",
  failed: "alert",
  heldByMortgagee: "lock",
  refunded: "refresh",
  reversed: "refresh",
  invoiced: "list",
  receivable: "bars",
  remainingNotInvoiced: "folder",
  outstanding: "clipboard",
  overpaid: "warning",
  simulated: "info",
  payout: "export",
};

export function lienWaiverChip(w: InstallmentView["lienWaiver"]): string | null {
  return w === "none" ? null : "Lien waiver: to be attached - pending counsel";
}

/** Words for every reason the server gives a waiting row or a 2xx "waiting" answer (payment-inbound.ts, T14 review F4). */
const WAIT_TEXT: Record<string, string> = {
  related_event: "Waiting for the entry it relates to",
  recorder_not_active: "The person who recorded it is no longer an active Owner/Admin: another Owner/Admin can resume it",
  "conflict: needs reconciliation": "Conflicts with an earlier entry: needs reconciliation",
  not_yet_applied: "Not yet applied: resume it",
  no_schedule: "Waiting for the installment schedule: enter it, then resume",
  required_fields: "Waiting for details its receipt needs on the company or Project record: add them, then resume",
  internal_figure: "Waiting: a company or Project text would print an internal reference on the receipt; correct it, then resume",
  not_executed: "Not applied: payments apply only on an executed agreement",
  deposit_over_cap: "Refused: the deposit would pass the cap",
  event_reused: "Refused: this event id belongs to another agreement",
  key_reused: "Refused: this key was already used for a different request",
  exceeds_settled: "Refused: more than the settled amount",
  already_resolved: "Refused: that entry is already settled or failed",
  already_reversed: "Refused: that payment was already reversed",
  reversal_not_full: "Refused: a reversal is the full remaining amount",
  wrong_related_kind: "Refused: it cannot relate to that kind of entry",
  amount_mismatch: "Refused: the amount must match the entry it resolves",
  mode_mismatch: "Refused: manual and simulated entries never mix",
};
/** Reasons Resume can never move: the entry is refused for good (a conflict has its own list and no Resume). */
const FINAL_REASONS: ReadonlySet<string> = new Set([
  "exceeds_settled",
  "already_resolved",
  "already_reversed",
  "reversal_not_full",
  "wrong_related_kind",
  "amount_mismatch",
  "mode_mismatch",
  "event_reused",
  "key_reused",
  "deposit_over_cap",
  "not_executed",
]);
/**
 * A waiting row's words: the reason's text with the server's detail as its own sentence; a reason without text shows
 * the detail instead, or is spelt out. Never the bare code (T14 review F4).
 */
export function waitLine(reason: string, detail: string | null = null): { label: string; detail: string | null } {
  if (Object.hasOwn(WAIT_TEXT, reason)) return { label: WAIT_TEXT[reason] as string, detail };
  if (detail) return { label: detail, detail: null };
  return { label: `Not applied: ${reason.replace(/_/g, " ")}`, detail: null };
}
export function waitText(reason: string): string {
  return waitLine(reason).label;
}
/** Whether Resume can still move a waiting row with this reason. */
export function canResume(reason: string): boolean {
  return !FINAL_REASONS.has(reason);
}
const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
/** What the Record form says after a 2xx answer that did not apply the entry; null when it applied (T14 review F4). */
export function recordOutcome(body: { status?: string; waitingFor?: string; [k: string]: unknown } | null | undefined): string | null {
  if (!body || body.status === "applied") return null;
  if (body.status === "waiting") return `Recorded, but not applied: ${lowerFirst(waitText(body.waitingFor ?? "not_yet_applied"))}. It is listed under Waiting entries.`;
  return "Recorded, but not applied yet. It is listed under Waiting entries.";
}
/** What the Resume form says after the server's answer; null when the entry applied (T14 review F4). */
export function resumeOutcome(body: { status?: string; reason?: string; [k: string]: unknown } | null | undefined): string | null {
  if (!body || body.status === "applied") return null;
  if (body.status === "conflict") return "Not applied: it conflicts with an earlier entry and needs reconciliation.";
  return `Not applied: ${lowerFirst(waitText(body.reason ?? "not_yet_applied"))}.`;
}
/**
 * The schedule form's body. `expectedCurrentScheduleId` is the schedule this screen saw (null before the first), so
 * the server answers 409 schedule_moved when another Owner/Admin entered one meanwhile (T14 review F17).
 */
export function scheduleRequest(
  idempotencyKey: string,
  amounts: Record<InstallmentKind, string>,
  dueUpon: Record<string, string>,
  dueOn: Record<string, string>,
  schedule: { known: false } | { known: true; id: string },
): Record<string, unknown> {
  return { idempotencyKey, ...amounts, dueUpon, dueOn, expectedCurrentScheduleId: schedule.known ? schedule.id : null };
}

/** Each figure is shown separately; none is summed into another (plan section 9). */
export const MONEY_FIGURES: readonly { key: Exclude<keyof SummaryView, "perInstallment">; label: string; note: string | null }[] = [
  { key: "contract", label: "Contract", note: null },
  { key: "collected", label: "Collected", note: null },
  { key: "pending", label: "Pending", note: null },
  { key: "failed", label: "Failed", note: null },
  { key: "heldByMortgagee", label: "Held by mortgage company", note: "not paid" },
  { key: "refunded", label: "Refunded", note: null },
  { key: "reversed", label: "Reversed", note: null },
  { key: "invoiced", label: "Invoiced", note: null },
  { key: "receivable", label: "Receivable", note: null },
  { key: "remainingNotInvoiced", label: "Remaining not invoiced", note: "not a receivable until invoiced" },
  { key: "outstanding", label: "Outstanding", note: null },
  { key: "overpaid", label: "Overpaid", note: null },
  { key: "simulated", label: "Simulated", note: "not money" },
  { key: "payout", label: "Payout", note: "not applicable - manual ledger" },
];

// ---------- pure helpers ----------

const AMOUNT = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;
const GROUPED = /^[1-9][0-9]{0,2}(,[0-9]{3})+(\.[0-9]*)?$/;

/** A positive dollar amount typed by a person, as the server's dollar text, or null. */
export function amountText(input: string): string | null {
  let t = input.replace(/\s+/g, "");
  if (t.startsWith("$")) t = t.slice(1);
  if (t.includes(",")) {
    if (!GROUPED.test(t)) return null;
    t = t.replace(/,/g, "");
  }
  if (!AMOUNT.test(t)) return null;
  return dollars(t) > 0n ? t : null;
}

export function scheduleSum(deposit: string, progress: string, final: string, contract: string): { sum: string; matches: boolean } | null {
  const parts = [deposit, progress, final, contract].map(amountText);
  if (parts.some((p) => p === null)) return null;
  const [d, p, f, c] = parts.map((p) => dollars(p as string)) as [bigint, bigint, bigint, bigint];
  const sum = d + p + f;
  return { sum: formatDollars(sum), matches: sum === c };
}

export type RowActionKind = "settled" | "failed" | "released_by_mortgagee" | "refund" | "reversal";
export interface RowAction {
  kind: RowActionKind;
  label: "Settled" | "Failed" | "Released" | "Refund" | "Reverse";
  submit: string;
  amount: string;
  fixedAmount: boolean;
  max: string | null;
}

/** Mirrors packages/domain/src/payment-events.ts applicability for the row's own buttons. */
export function rowActions(e: EventView, events: readonly EventView[]): RowAction[] {
  if (e.mode === "simulated") return [];
  const related = (kinds: readonly PaymentEventKind[]): EventView[] => events.filter((x) => x.relatesTo === e.id && kinds.includes(x.kind));
  const settled: RowAction = { kind: "settled", label: "Settled", submit: "Record settled", amount: e.amount, fixedAmount: true, max: null };
  switch (e.kind) {
    case "pending":
      if (related(["settled", "failed"]).length > 0) return [];
      return [settled, { kind: "failed", label: "Failed", submit: "Record failed", amount: e.amount, fixedAmount: true, max: null }];
    case "held_by_mortgagee":
      if (related(["released_by_mortgagee"]).length > 0) return [];
      return [{ kind: "released_by_mortgagee", label: "Released", submit: "Record released", amount: e.amount, fixedAmount: true, max: null }];
    case "released_by_mortgagee":
      return related(["settled", "failed"]).length > 0 ? [] : [settled];
    case "settled": {
      if (related(["reversal"]).length > 0) return [];
      const remaining = related(["refund"]).reduce((t, r) => t - dollars(r.amount), dollars(e.amount));
      if (remaining <= 0n) return [];
      const left = formatDollars(remaining);
      return [
        { kind: "refund", label: "Refund", submit: "Record the refund", amount: left, fixedAmount: false, max: left },
        { kind: "reversal", label: "Reverse", submit: "Record the reversal", amount: left, fixedAmount: true, max: null },
      ];
    }
    default:
      return [];
  }
}

/** Body for an entry that relates to another. Never carries installment: the decoder refuses it beside relatesTo. */
export function relatedPaymentBody(
  e: EventView,
  kind: RowActionKind,
  f: { amount: string; occurredOn: string; tender?: string | null; reference?: string | null },
): Record<string, string> {
  const body: Record<string, string> = { kind, amount: f.amount, relatesTo: e.id, payerType: e.payerType, occurredOn: f.occurredOn };
  if (e.payerContactId !== null) body.payerContactId = e.payerContactId;
  if (f.tender) body.tender = f.tender;
  if (f.reference) body.reference = f.reference;
  return body;
}

export function newPaymentBody(f: {
  kind: "settled" | "pending" | "held_by_mortgagee";
  amount: string;
  installment: InstallmentKind;
  payerType: PayerType;
  payerContactId: string | null;
  occurredOn: string;
  tender: string | null;
  reference: string | null;
}): Record<string, string> {
  const body: Record<string, string> = { kind: f.kind, amount: f.amount, installment: f.installment, payerType: f.payerType, occurredOn: f.occurredOn };
  if (f.payerContactId) body.payerContactId = f.payerContactId;
  if (f.tender) body.tender = f.tender;
  if (f.reference) body.reference = f.reference;
  return body;
}

/** The people a payment may name: the server's money-document rule (owner, signer or payer). */
export function payerContacts(contacts: readonly { projectContactId: string; name: string; role: string }[]): PayerContact[] {
  return contacts
    .filter((c) => c.role === "owner" || c.role === "signer" || c.role === "payer")
    .map((c) => ({ projectContactId: c.projectContactId, name: c.name, role: c.role }));
}
