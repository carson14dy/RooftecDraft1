// T14 (P04; C.3, C.4, CG11, FX09, invariant 9). Payment-event rules that need no I/O: when a ledger row may apply (out-of-order waits and refusals), how an
// inbound delivery compares with a stored one, and the strict decoders for manual and simulated input.
import { type IsoDay, isIsoDay } from "./clocks";
import {
  INSTALLMENT_KINDS,
  type InstallmentKind,
  type LedgerEvent,
  PAYER_TYPES,
  PAYMENT_EVENT_KINDS,
  type PayerType,
  type PaymentEventKind,
} from "./payments";
import { printableText } from "./quote-document";
import { type Cents, dollars } from "./units";

/** Why a row cannot apply yet, or never will. "related_event" is a wait; the others are refusals. */
export type ApplyWait =
  | "related_event"
  | "exceeds_settled"
  | "already_resolved"
  | "already_reversed"
  | "reversal_not_full"
  | "wrong_related_kind"
  | "amount_mismatch"
  | "mode_mismatch";

const fail = (waitingFor: ApplyWait): { readonly ok: false; readonly waitingFor: ApplyWait } => ({ ok: false, waitingFor });

function checkShape(e: LedgerEvent, prior: readonly LedgerEvent[]): void {
  if (e.amount <= 0n) throw new TypeError("a payment event amount must be more than zero");
  if (prior.some((p) => p.id === e.id)) throw new TypeError(`payment event ${e.id} already exists`);
  const hasI = e.installment !== null;
  const hasR = e.relatesTo !== null;
  let good: boolean;
  if (e.kind === "pending" || e.kind === "held_by_mortgagee") good = hasI && !hasR;
  else if (e.kind === "settled") good = hasI !== hasR;
  else good = hasR && !hasI;
  if (!good) throw new TypeError(`a ${e.kind} event has the wrong installment and relatesTo shape`);
}

/** Whether `e` may apply on top of the `prior` rows. A missing related row is a wait, not an error. */
export function applicability(
  e: LedgerEvent,
  prior: readonly LedgerEvent[],
): { readonly ok: true } | { readonly ok: false; readonly waitingFor: ApplyWait } {
  checkShape(e, prior);
  if (e.relatesTo === null) return { ok: true };
  const related = prior.find((p) => p.id === e.relatesTo);
  if (related === undefined) return fail("related_event");
  if (related.mode !== e.mode) return fail("mode_mismatch");
  const onRelated = (kinds: readonly PaymentEventKind[]): LedgerEvent[] =>
    prior.filter((p) => p.relatesTo === related.id && kinds.includes(p.kind));
  const sum = (rows: readonly LedgerEvent[]): Cents => rows.reduce((t, r) => t + r.amount, 0n);
  switch (e.kind) {
    case "failed":
      if (related.kind !== "pending") return fail("wrong_related_kind");
      if (onRelated(["settled", "failed"]).length > 0) return fail("already_resolved");
      if (e.amount !== related.amount) return fail("amount_mismatch");
      return { ok: true };
    case "settled":
      if (related.kind !== "pending" && related.kind !== "released_by_mortgagee") return fail("wrong_related_kind");
      if (onRelated(["settled", "failed"]).length > 0) return fail("already_resolved");
      if (e.amount !== related.amount) return fail("amount_mismatch");
      return { ok: true };
    case "released_by_mortgagee":
      if (related.kind !== "held_by_mortgagee") return fail("wrong_related_kind");
      if (onRelated(["released_by_mortgagee"]).length > 0) return fail("already_resolved");
      if (e.amount !== related.amount) return fail("amount_mismatch");
      return { ok: true };
    case "refund": {
      if (related.kind !== "settled") return fail("wrong_related_kind");
      if (onRelated(["reversal"]).length > 0) return fail("already_reversed");
      if (sum(onRelated(["refund"])) + e.amount > related.amount) return fail("exceeds_settled");
      return { ok: true };
    }
    case "reversal": {
      if (related.kind !== "settled") return fail("wrong_related_kind");
      if (onRelated(["reversal"]).length > 0) return fail("already_reversed");
      if (e.amount !== related.amount - sum(onRelated(["refund"]))) return fail("reversal_not_full");
      return { ok: true };
    }
    default:
      // pending and held_by_mortgagee never carry relatesTo; checkShape refused them above.
      throw new TypeError(`unexpected payment event kind ${e.kind}`);
  }
}

const SHA256_HEX = /^[0-9a-f]{64}$/;

/** How an inbound delivery compares with the stored one for the same event id (invariant 9). */
export function inboundOutcome(existing: { readonly sha: string } | null, sha: string): "new" | "duplicate" | "conflict" {
  if (!SHA256_HEX.test(sha)) throw new RangeError("sha must be 64 lowercase hex characters");
  if (existing === null) return "new";
  if (!SHA256_HEX.test(existing.sha)) throw new RangeError("stored sha must be 64 lowercase hex characters");
  return existing.sha === sha ? "duplicate" : "conflict";
}

export interface PaymentInput {
  readonly kind: PaymentEventKind;
  readonly amount: Cents;
  readonly installment: InstallmentKind | null;
  readonly relatesTo: string | null;
  readonly payerType: PayerType;
  readonly payerContactId: string | null;
  readonly occurredOn: IsoDay;
  readonly tender: string | null;
  readonly reference: string | null;
}
export interface SimulatedEventInput extends PaymentInput {
  readonly eventId: string;
}

/** A refused input, naming the field. */
export class PaymentInputError extends TypeError {
  readonly field: string;
  constructor(field: string, message: string) {
    super(message);
    this.name = "PaymentInputError";
    this.field = field;
  }
}

export const CARD_LIKE_MESSAGE = "12 or more digits in a row are refused: they could be a card number. Enter only the last four digits.";

/** True when `text` holds 12 or more digits in a row. Digits split by spaces or dashes are not caught. */
export function hasLongDigitRun(text: string): boolean {
  return /[0-9]{12,}/.test(text);
}

const AMOUNT = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EVENT_ID = /^[A-Za-z0-9_.:-]{8,200}$/;

const MANUAL_KEYS = ["kind", "amount", "installment", "relatesTo", "payerType", "payerContactId", "occurredOn", "tender", "reference"] as const;
const SIMULATED_KEYS = ["eventId", "kind", "amount", "installment", "relatesTo", "payerType", "occurredOn"] as const;
const REQUIRED = ["kind", "amount", "payerType", "occurredOn"] as const;

function record(d: unknown, allowed: readonly string[], required: readonly string[]): Record<string, unknown> {
  if (typeof d !== "object" || d === null || Array.isArray(d)) throw new PaymentInputError("body", "expected an object");
  const proto = Object.getPrototypeOf(d);
  if (proto !== Object.prototype && proto !== null) throw new PaymentInputError("body", "expected a plain object");
  const obj = d as Record<string, unknown>;
  for (const k of Object.keys(obj)) if (!allowed.includes(k)) throw new PaymentInputError(k, "unexpected key");
  for (const k of required) if (!Object.hasOwn(obj, k) || obj[k] === undefined) throw new PaymentInputError(k, "missing");
  return obj;
}

function oneOf<T extends string>(field: string, v: unknown, list: readonly T[]): T {
  if (typeof v !== "string" || !list.includes(v as T)) throw new PaymentInputError(field, `${field} must be one of: ${list.join(", ")}`);
  return v as T;
}

function optional(obj: Record<string, unknown>, field: string): unknown {
  const v = obj[field];
  return v === undefined ? null : v;
}

function optionalUuid(obj: Record<string, unknown>, field: string): string | null {
  const v = optional(obj, field);
  if (v === null) return null;
  if (typeof v !== "string" || !UUID.test(v)) throw new PaymentInputError(field, `${field} must be a lowercase UUID`);
  return v;
}

function decodeCommon(obj: Record<string, unknown>) {
  const kind = oneOf("kind", obj.kind, PAYMENT_EVENT_KINDS);
  if (typeof obj.amount !== "string" || !AMOUNT.test(obj.amount)) {
    throw new PaymentInputError("amount", "amount must be dollars as text, such as 3000.00, with at most two decimals");
  }
  const amount = dollars(obj.amount);
  if (amount <= 0n) throw new PaymentInputError("amount", "amount must be more than $0.00");
  const rawInstallment = optional(obj, "installment");
  const installment = rawInstallment === null ? null : oneOf("installment", rawInstallment, INSTALLMENT_KINDS);
  const relatesTo = optionalUuid(obj, "relatesTo");
  const payerType = oneOf("payerType", obj.payerType, PAYER_TYPES);
  if (typeof obj.occurredOn !== "string" || !isIsoDay(obj.occurredOn)) {
    throw new PaymentInputError("occurredOn", "occurredOn must be a real day as YYYY-MM-DD");
  }
  if (kind === "pending" || kind === "held_by_mortgagee") {
    if (installment === null) throw new PaymentInputError("installment", `a ${kind} event needs an installment`);
    if (relatesTo !== null) throw new PaymentInputError("relatesTo", `a ${kind} event has no related event`);
  } else if (kind === "settled") {
    if ((installment === null) === (relatesTo === null)) {
      throw new PaymentInputError("installment", "a settled event needs exactly one of installment and relatesTo");
    }
  } else {
    if (relatesTo === null) throw new PaymentInputError("relatesTo", `a ${kind} event needs the event it relates to`);
    if (installment !== null) throw new PaymentInputError("installment", `a ${kind} event has no installment`);
  }
  return { kind, amount, installment, relatesTo, payerType, occurredOn: obj.occurredOn };
}

function decodeTender(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "string") throw new PaymentInputError("tender", "tender must be text");
  const text = v.normalize("NFC").trim();
  const length = [...text].length;
  if (length < 1 || length > 60) throw new PaymentInputError("tender", "tender must be 1 to 60 characters");
  if (!printableText(text)) throw new PaymentInputError("tender", "tender has a character that cannot print on a receipt");
  if (hasLongDigitRun(text)) throw new PaymentInputError("tender", CARD_LIKE_MESSAGE);
  return text;
}

function decodeReference(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "string") throw new PaymentInputError("reference", "reference must be text");
  const text = v.trim();
  const length = [...text].length;
  if (length < 1 || length > 120) throw new PaymentInputError("reference", "reference must be 1 to 120 characters");
  for (const ch of text) {
    if ((ch.codePointAt(0) ?? 0) < 0x20) throw new PaymentInputError("reference", "reference has a control character");
  }
  if (hasLongDigitRun(text)) throw new PaymentInputError("reference", CARD_LIKE_MESSAGE);
  return text;
}

/** Decode a manual payment body. Exact keys, no coercion; the result is frozen with every key present. */
export function manualPaymentFromData(d: unknown): PaymentInput {
  const obj = record(d, MANUAL_KEYS, REQUIRED);
  const common = decodeCommon(obj);
  const payerContactId = optionalUuid(obj, "payerContactId");
  const tender = decodeTender(optional(obj, "tender"));
  const reference = decodeReference(optional(obj, "reference"));
  return Object.freeze({ ...common, payerContactId, tender, reference });
}

/** Decode a simulated provider event body. Tender, reference and payer contact are always null. */
export function simulatedEventFromData(d: unknown): SimulatedEventInput {
  const obj = record(d, SIMULATED_KEYS, ["eventId", ...REQUIRED]);
  if (typeof obj.eventId !== "string" || !EVENT_ID.test(obj.eventId)) {
    throw new PaymentInputError("eventId", "eventId must be 8 to 200 characters of letters, digits and _ . : -");
  }
  if (hasLongDigitRun(obj.eventId)) throw new PaymentInputError("eventId", CARD_LIKE_MESSAGE);
  const common = decodeCommon(obj);
  return Object.freeze({ eventId: obj.eventId, ...common, payerContactId: null, tender: null, reference: null });
}
