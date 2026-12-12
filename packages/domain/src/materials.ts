import type { PricedTakeoffLine } from "./draft";
import { NUMBER_NOT_ASSIGNED } from "./payment-document";
import type { PriceStatus } from "./pricebook";
import type { Cents } from "./units";
import { type Maybe, known, unknown } from "./unknown";
import type { Warning } from "./warnings";

// Material orders (T15, FX08). Pure arithmetic over supplier events: what was delivered, shorted,
// cancelled, substituted, returned and reordered, what is still outstanding, and what the order costs.
// Unknown is never zero: an unknown price or quantity keeps the total unknown and names its constant.

export type MaterialEventKind =
  | "purchase"
  | "supplier_ack"
  | "delivered"
  | "delivered_wrong"
  | "shorted"
  | "cancelled_by_supplier"
  | "substitution_accepted"
  | "substitution_refused"
  | "returned";

export const MATERIAL_EVENT_KINDS: readonly MaterialEventKind[] = [
  "purchase",
  "supplier_ack",
  "delivered",
  "delivered_wrong",
  "shorted",
  "cancelled_by_supplier",
  "substitution_accepted",
  "substitution_refused",
  "returned",
];

export type ReceivedAs = "delivered_to_site" | "picked_up";
export const RECEIVED_AS: readonly ReceivedAs[] = ["delivered_to_site", "picked_up"];

/**
 * Whether a recorded event is a lien delivery day (plan 1.4f; migration 030 says the same). Only a `delivered` event can be. A
 * pick-up order never writes a day; a delivery order writes one unless the event says it was picked up; an undecided order (the
 * execution draft always is) writes one only when the event says the material was delivered to the site. The safe side: a date too late
 * is the dangerous mistake, so no stated receipt writes no day.
 */
export function writesDeliveryDay(i: { readonly kind: MaterialEventKind; readonly fulfilment: "pickup" | "delivery" | "undecided"; readonly receivedAs: ReceivedAs | null }): boolean {
  if (i.kind !== "delivered" || i.fulfilment === "pickup" || i.receivedAs === "picked_up") return false;
  return i.fulfilment === "delivery" || i.receivedAs === "delivered_to_site";
}

export interface MaterialEventInput {
  readonly kind: MaterialEventKind;
  readonly units: bigint;
}

export interface Fulfilment {
  readonly ordered: bigint;
  readonly delivered: bigint;
  readonly deliveredWrong: bigint;
  readonly shorted: bigint;
  readonly cancelled: bigint;
  readonly substitutionAccepted: bigint;
  readonly substitutionRefused: bigint;
  readonly returned: bigint;
  readonly reordered: bigint;
  readonly fulfilled: bigint;
  readonly pendingSubstitution: bigint;
  readonly outstanding: bigint;
  readonly reorderable: bigint;
}

export type FulfilmentRefusal = "over_fulfilled" | "substitution_exceeds_wrong" | "return_exceeds_delivered" | "reorders_exceed_reorderable";

export type FulfilmentResult =
  | { readonly ok: true; readonly fulfilment: Fulfilment }
  | { readonly ok: false; readonly code: FulfilmentRefusal };

/**
 * One line's fulfilment. Purchase and supplier acknowledgement carry units but do not count. A reorder
 * covers only units the supplier shorted or cancelled, never fulfilled or still-outstanding units.
 * Delivered + delivered wrong + shorted + cancelled may reach ordered + returned + substitution refused:
 * a return or a refused substitution reopens its units, which a redelivery closes or a short makes reorderable.
 */
export function lineFulfilment(ordered: bigint, events: readonly MaterialEventInput[], reordered: bigint): FulfilmentResult {
  if (ordered <= 0n) throw new RangeError("ordered units must be positive");
  if (reordered < 0n) throw new RangeError("reordered units cannot be negative");
  const sum: Record<MaterialEventKind, bigint> = {
    purchase: 0n,
    supplier_ack: 0n,
    delivered: 0n,
    delivered_wrong: 0n,
    shorted: 0n,
    cancelled_by_supplier: 0n,
    substitution_accepted: 0n,
    substitution_refused: 0n,
    returned: 0n,
  };
  for (const e of events) {
    if (e.units <= 0n) throw new RangeError("event units must be positive");
    sum[e.kind] += e.units;
  }
  const D = sum.delivered;
  const W = sum.delivered_wrong;
  const S = sum.shorted;
  const C = sum.cancelled_by_supplier;
  const A = sum.substitution_accepted;
  const R = sum.substitution_refused;
  const T = sum.returned;
  // A returned good unit and a refused wrong unit reopen on the original line, so a later delivery may refill
  // them, or a short or cancellation may make them reorderable. Without this they would stay outstanding for good.
  if (D + W + S + C > ordered + T + R) return { ok: false, code: "over_fulfilled" };
  if (A + R > W) return { ok: false, code: "substitution_exceeds_wrong" };
  if (T > D + A) return { ok: false, code: "return_exceeds_delivered" };
  if (reordered > S + C) return { ok: false, code: "reorders_exceed_reorderable" };
  const fulfilled = D + A - T;
  return {
    ok: true,
    fulfilment: {
      ordered,
      delivered: D,
      deliveredWrong: W,
      shorted: S,
      cancelled: C,
      substitutionAccepted: A,
      substitutionRefused: R,
      returned: T,
      reordered,
      fulfilled,
      pendingSubstitution: W - A - R,
      outstanding: ordered - fulfilled - S - C,
      reorderable: S + C - reordered,
    },
  };
}

export function reorderAllowed(
  f: Fulfilment,
  units: bigint,
): { readonly ok: true } | { readonly ok: false; readonly code: "reorder_exceeds_unfulfilled" } {
  if (units <= 0n) throw new RangeError("reorder units must be positive");
  return units <= f.reorderable ? { ok: true } : { ok: false, code: "reorder_exceeds_unfulfilled" };
}

const NO_LINES = "the order has no lines";

/** Ready only when every line has nothing outstanding and no wrong delivery waiting on a decision. */
export function orderReady(lines: readonly { readonly ordered: bigint | null; readonly fulfilment: Fulfilment | null }[]): Maybe<boolean> {
  if (lines.length === 0) return unknown(NO_LINES);
  if (lines.some((l) => l.ordered === null || l.fulfilment === null)) return unknown("a line's quantity is not known");
  return known(lines.every((l) => l.fulfilment !== null && l.fulfilment.outstanding === 0n && l.fulfilment.pendingSubstitution === 0n));
}

export interface PricedUnits {
  readonly units: Maybe<bigint>;
  readonly price: PriceStatus | null;
}

export const PRICE_PAID_NOT_ENTERED = "price paid not entered";

/** The paid total of a purchase: units x the price paid per unit. An unknown price paid keeps the total unknown (never zero). */
export function paidTotal(units: bigint, paid: Maybe<Cents>): Maybe<Cents> {
  return paid.known ? known(units * paid.value) : unknown(paid.reason);
}

/** A line's own extension: its quantity x its unit price. An unknown price or quantity keeps it unknown (never zero). */
export function lineExtension(unit: Maybe<Cents>, qty: bigint | null): Maybe<Cents> {
  if (!unit.known) return unknown(unit.reason);
  if (qty === null) return unknown("quantity unknown");
  return known(qty * unit.value);
}

/**
 * The extensions of a list of lines (units x price each): the sum of every line whose quantity and price are both known ("known so far"), and
 * the total only when every line is known and there is at least one. An unknown line is left out of the partial sum and keeps the total unknown;
 * it is never counted as zero.
 */
export function extensionsSoFar(lines: ReadonlyArray<{ readonly unit: Maybe<Cents>; readonly qty: bigint | null }>): { readonly total: Maybe<Cents>; readonly soFar: Cents } {
  let soFar = 0n;
  let reason: string | null = null;
  for (const l of lines) {
    const e = lineExtension(l.unit, l.qty);
    if (e.known) soFar += e.value;
    else if (reason === null) reason = e.reason;
  }
  return { total: lines.length === 0 ? unknown(NO_LINES) : reason !== null ? unknown(reason) : known(soFar), soFar };
}

export const PRICE_STALE = "price is stale (MAT-7)";
export const PRICE_FRESHNESS_UNKNOWN = "price freshness unknown: the stale threshold is not set (MAT-7)";

/** The unit price when it may be used on an order, else why not (never zero). */
function usablePrice(price: PriceStatus | null): Maybe<Cents> {
  if (price === null || price.state === "missing") return unknown("no price entered");
  if (price.state === "unavailable") return unknown(price.reason);
  if (price.state === "stale") return unknown(PRICE_STALE);
  if (price.state === "freshness-unknown") return unknown(PRICE_FRESHNESS_UNKNOWN);
  return known(price.cents);
}

/** Sum of units x current price; any unknown line keeps the total unknown, with every distinct reason. */
export function orderTotal(lines: readonly PricedUnits[]): Maybe<Cents> {
  if (lines.length === 0) return unknown(NO_LINES);
  const reasons: string[] = [];
  let sum = 0n;
  for (const l of lines) {
    const price = usablePrice(l.price);
    const reason = !l.units.known ? l.units.reason : !price.known ? price.reason : null;
    if (reason !== null) {
      if (!reasons.includes(reason)) reasons.push(reason);
      continue;
    }
    if (l.units.known && price.known) sum += l.units.value * price.value;
  }
  return reasons.length > 0 ? unknown(reasons.join("; ")) : known(sum);
}

export type SupplierCostKind = "supplier_invoice" | "supplier_credit" | "supplier_payment";

export interface SupplierCostEvent {
  readonly id: string;
  readonly kind: SupplierCostKind;
  readonly amount: Cents;
  readonly invoiceId: string | null;
}

export type SupplierCostResult =
  | { readonly ok: true; readonly invoiced: Cents; readonly credited: Cents; readonly net: Cents; readonly paid: Cents }
  | { readonly ok: false; readonly code: "credit_names_no_invoice" | "credit_exceeds_invoice" };

/**
 * What the supplier cost is: invoices less credits. A payment never changes it. A supplier credit changes
 * cost only: this takes no customer contract or ledger, so it cannot touch the customer price.
 */
export function supplierCost(events: readonly SupplierCostEvent[]): SupplierCostResult {
  const seen = new Set<string>();
  const invoices = new Map<string, Cents>();
  const credits = new Map<string, Cents>();
  let invoiced = 0n;
  let credited = 0n;
  let paid = 0n;
  for (const e of events) {
    if (e.amount <= 0n) throw new RangeError("a supplier amount must be positive");
    if (seen.has(e.id)) throw new TypeError(`duplicate supplier event id: ${e.id}`);
    seen.add(e.id);
    if (e.kind === "supplier_invoice") {
      invoices.set(e.id, e.amount);
      invoiced += e.amount;
    } else if (e.kind === "supplier_payment") {
      paid += e.amount;
    } else {
      const invoice = e.invoiceId === null ? undefined : invoices.get(e.invoiceId);
      if (e.invoiceId === null || invoice === undefined) return { ok: false, code: "credit_names_no_invoice" };
      const total = (credits.get(e.invoiceId) ?? 0n) + e.amount;
      if (total > invoice) return { ok: false, code: "credit_exceeds_invoice" };
      credits.set(e.invoiceId, total);
      credited += e.amount;
    }
  }
  return { ok: true, invoiced, credited, net: invoiced - credited, paid };
}

/**
 * What is left to credit on a supplier invoice: its amount less the credits already against it. Never below zero: a credit that would pass the
 * invoice is refused (`supplierCost` says credit_exceeds_invoice), so a negative result only means the data is wrong and reads as nothing left.
 */
export function creditRoom(invoice: Cents, credited: Cents): Cents {
  if (invoice <= 0n) throw new RangeError("a supplier invoice amount must be positive");
  if (credited < 0n) throw new RangeError("credited cannot be negative");
  return credited >= invoice ? 0n : invoice - credited;
}

/** A store receipt's three amounts agree: the total is the subtotal plus the tax (tax may be zero; the rebate is an expected figure and is not part of it). */
export function receiptTotalsAgree(subtotal: Cents, tax: Cents, total: Cents): boolean {
  return subtotal > 0n && tax >= 0n && total > 0n && subtotal + tax === total;
}

export type PickListSource = Pick<PricedTakeoffLine, "key" | "label" | "product" | "quantity" | "price">;

export interface PickListLine {
  readonly key: string;
  readonly label: string;
  readonly sku: string | null;
  readonly unit: string;
  readonly units: Maybe<bigint>;
  readonly unitPrice?: Maybe<Cents>;
}

export interface PickList {
  readonly number: string;
  readonly lines: readonly PickListLine[];
  readonly warnings: readonly Warning[];
}

/** Nothing to acknowledge (FX06): the same warnings in the same order, in a frozen copy. */
export function orderWarnings(versionWarnings: readonly Warning[]): readonly Warning[] {
  return Object.freeze([...versionWarnings]);
}

/** The pick list for the yard: quantities, and unit prices only when asked (never for Crew). Never stored. */
export function pickList(source: readonly PickListSource[], warnings: readonly Warning[], opts: { readonly includePrices: boolean }): PickList {
  const lines = source.map((s): PickListLine => {
    const base = {
      key: s.key as string,
      label: s.label,
      sku: s.product?.sku ?? null,
      unit: s.product?.packageUnit ?? "unit not set",
      units: s.quantity.known ? known(s.quantity.value.units) : unknown(s.quantity.reason),
    };
    return opts.includePrices ? { ...base, unitPrice: usablePrice(s.price) } : base;
  });
  return { number: NUMBER_NOT_ASSIGNED, lines, warnings: orderWarnings(warnings) };
}

/** A field a spreadsheet will not run as a formula: a first non-space character of = + - @ tab or carriage return (after any leading spaces) gets a quote mark. */
const csvField = (raw: string): string => {
  const v = /^ *[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

/** Quantities only, never prices. */
export function pickListCsv(p: PickList): string {
  const rows = p.lines.map((l) => {
    let quantity: string;
    if (l.units.known) quantity = l.units.value.toString();
    else {
      const ids = [...new Set(l.units.reason.match(/[A-Z]{3}-[0-9]+/g) ?? [])];
      quantity = ids.length > 0 ? `unknown (${ids.join(", ")})` : "unknown";
    }
    return [l.label, l.sku ?? "", l.unit, quantity].map(csvField).join(",");
  });
  return ["line,sku,unit,quantity", ...rows].join("\r\n") + "\r\n";
}
