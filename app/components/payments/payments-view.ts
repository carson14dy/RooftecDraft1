// Client types, labels and pure helpers for the Payments screens (T14). Shapes copy the server's
// GET /api/projects/:id/payments body (server/payments.ts, payment-documents.ts, payment-inbound.ts, lien.ts).
// Money is the server's dollar text or bigint cents; never a float.
import { dollars, formatDollars } from "@rooftec/domain";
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
      capCheck: "passed" | "no_cap" | "not_checked_mny7_unset";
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
export const CAP_CHECK_TEXT: Record<"passed" | "no_cap" | "not_checked_mny7_unset", string> = {
  passed: "Deposit cap checked",
  no_cap: "No deposit cap applies",
  not_checked_mny7_unset: "Deposit cap not checked (MNY-7 not set)",
};
export const DOC_KIND_TEXT: Record<PaymentDocumentView["kind"], string> = { invoice: "Invoice", receipt: "Receipt", credit_memo: "Credit memo" };

export function lienWaiverChip(w: InstallmentView["lienWaiver"]): string | null {
  return w === "none" ? null : "Lien waiver: to be attached - pending counsel";
}

const WAIT_TEXT: Record<string, string> = {
  related_event: "Waiting for the entry it relates to",
  recorder_not_active: "The person who recorded it is no longer an active Owner/Admin: another Owner/Admin can resume it",
  "conflict: needs reconciliation": "Conflicts with an earlier entry: needs reconciliation",
  not_yet_applied: "Not yet applied: resume it",
  exceeds_settled: "Refused: more than the settled amount",
  already_resolved: "Refused: that entry is already settled or failed",
  already_reversed: "Refused: that payment was already reversed",
  reversal_not_full: "Refused: a reversal is the full remaining amount",
  wrong_related_kind: "Refused: it cannot relate to that kind of entry",
  amount_mismatch: "Refused: the amount must match the entry it resolves",
  mode_mismatch: "Refused: manual and simulated entries never mix",
};
export function waitText(reason: string): string {
  return Object.hasOwn(WAIT_TEXT, reason) ? (WAIT_TEXT[reason] as string) : reason;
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
