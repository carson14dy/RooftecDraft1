import {
  type Cents,
  type CostEntryInput,
  type CostState,
  type Fulfilment,
  type Maybe,
  type MaterialEventInput,
  type MaterialEventKind,
  type ReceivedAs,
  type SupplierCostEvent,
  type SupplierCostKind,
  type Warning,
  COST_STATES,
  MATERIAL_EVENT_KINDS,
  PERMIT_FEE_LINE_KEY,
  PROFIT_CONTRACT_UNKNOWN,
  RECEIVED_AS,
  canonicalJson,
  costViews,
  dollars,
  foldPriceEvents,
  formatJobNumber,
  isCommissionLineKey,
  jobDirectCosts,
  jobProfit,
  known,
  lineFulfilment,
  orderReady,
  orderTotal,
  paidTotal,
  PRICE_PAID_NOT_ENTERED,
  pickListCsv,
  quoteFromSnapshot,
  reorderAllowed,
  snapshotFromCanonical,
  supplierCost,
  unknown,
  writesDeliveryDay,
} from "@rooftec/domain";
import type express from "express";
import type { NextFunction, Request, Response } from "express";
import type pg from "pg";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, can, canSeeCommission, HttpError } from "./authorize";
import { isUuid, withTenant } from "./db";
import type { RequestPool } from "./db-logins";
import { type Handler, headersOf, idParam, oneOf, optionalText, revision, staleOrMissing, text } from "./http";
import { getProjectRef } from "./measurements";
import { notify, recipientsOf } from "./notifications";
import { pickListFromLines, renderPickListPdf } from "./pick-list";
import { sha256Hex } from "./quote-pdf";
import { SAMPLE_PRICES_NOTE, orderIsSample } from "./sample-prices";
import { idempotency, lockedVersion } from "./quotes";
import { keySubjectId, requireAcknowledged, type Warning as AckWarning } from "./warnings";

/**
 * Materials (T15, C.7, CG6, CG7, CG14; FX06, FX08). The execution draft order is written inside the agreement's execute
 * transaction from the frozen snapshot; change-order orders, supplier events, reorders, supplier costs and cost entries
 * are Owner/Admin's routes. Orders, lines and events are append-only: a change is a new row. Crew sees no money and
 * never gets a pick list. A supplier credit or any cost row never touches a payment row. Migration 030's guards are the
 * backstop for every refusal a route pre-checks here. Lock order: the quote chain, then the payments lock, then 'mat:'.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;
type OrderGate = (c: pg.PoolClient, projectId: string) => Promise<{ allowed: boolean; releaseAt: string; reasons: string[] }>;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const KEY_REUSED = "This key was already used for a different request.";
const AMOUNT = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// ---------- field readers ----------

function uuidIn(body: Record<string, unknown>, key: string, optional = false): string | null {
  const v = body[key];
  if (optional && (v === undefined || v === null)) return null;
  if (!isUuid(v)) throw new HttpError(400, "invalid", `${key} must be an id.`, { field: key });
  return v.toLowerCase();
}

function dayIn(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (typeof v !== "string" || !DAY.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
    throw new HttpError(400, "invalid", `${key} is a day, YYYY-MM-DD.`, { field: key });
  }
  return v;
}

/** A positive whole number of units: a JSON integer or a digit string, under ten million. */
function unitsIn(body: Record<string, unknown>, key: string): bigint {
  const v = body[key];
  const s = typeof v === "number" && Number.isInteger(v) ? String(v) : typeof v === "string" && /^[0-9]{1,8}$/.test(v) ? v : "";
  if (s === "" || BigInt(s) <= 0n || BigInt(s) >= 10_000_000n) throw new HttpError(400, "invalid", `${key} is a positive whole number of units.`, { field: key });
  return BigInt(s);
}

function amountIn(body: Record<string, unknown>, key: string): Cents {
  const v = body[key];
  if (typeof v !== "string" || !AMOUNT.test(v)) throw new HttpError(400, "invalid", `${key} is dollars as text, such as 4000.00, with at most two decimals.`, { field: key });
  const cents = dollars(v);
  if (cents <= 0n) throw new HttpError(400, "invalid", `${key} is more than $0.00.`, { field: key });
  return cents;
}

/** Dollars as text for a figure that may be $0.00 (a receipt's tax or rebate). */
function amountOrZeroIn(body: Record<string, unknown>, key: string): Cents {
  const v = body[key];
  if (typeof v !== "string" || !AMOUNT.test(v)) throw new HttpError(400, "invalid", `${key} is dollars as text, such as 0.00, with at most two decimals.`, { field: key });
  return dollars(v);
}

const money = (m: Maybe<bigint>) => (m.known ? { known: true as const, cents: m.value.toString() } : { known: false as const, reason: m.reason });
const sha = (value: unknown) => sha256Hex(canonicalJson(value));

// ---------- candidate lines from a frozen snapshot ----------

interface Candidate {
  readonly key: string;
  readonly label: string;
  readonly productId: string | null;
  readonly sku: string | null;
  readonly unit: string;
  /** The whole units from the snapshot's measured take-off; unknown names its constant. */
  readonly units: Maybe<bigint>;
  readonly unitCents: bigint | null;
  readonly priceEventId: string | null;
  readonly priceUnknownReason: string | null;
}

/**
 * The priced take-off lines of a version, re-derived from its snapshot alone. The unit price is the pinned price when
 * orderTotal() would use it (current only: stale, freshness-unknown, unavailable and missing prices stay unknown and
 * say why, naming MAT-7 where it applies); the price event is the pinned last good observation of the product.
 */
function candidateLines(snapshotJson: string): Candidate[] {
  const snapshot = snapshotFromCanonical(snapshotJson);
  const result = quoteFromSnapshot(snapshot);
  return result.draft.takeoff.lines.map((l): Candidate => {
    const price = orderTotal([{ units: known(1n), price: l.price }]);
    const events = snapshot.products[l.key]?.events ?? [];
    return {
      key: l.key,
      label: l.label,
      productId: l.product?.productId ?? null,
      sku: l.product?.sku ?? null,
      unit: l.product?.packageUnit ?? "unit not set",
      units: l.quantity.known ? known(l.quantity.value.units) : unknown(l.quantity.reason),
      unitCents: price.known ? price.value : null,
      priceEventId: price.known ? (foldPriceEvents(events).lastGood?.id ?? null) : null,
      priceUnknownReason: price.known ? null : price.reason,
    };
  });
}

// ---------- writing orders ----------

interface OrderInsert {
  readonly agreementId: string;
  readonly projectId: string;
  readonly supplierId: string | null;
  readonly fulfilment: "pickup" | "delivery" | "undecided";
  readonly source: "execution_draft" | "change_order" | "reorder";
  readonly changeVersionId: string | null;
  readonly key: string;
  readonly requestSha256: string;
}

/**
 * One order row. The contract version is the agreement's current one (the guard checks it) and the warnings are that
 * version's own, copied by SQL so they are equal to the stored ones (FX06); a reorder carries none.
 */
async function insertOrder(c: pg.PoolClient, o: OrderInsert): Promise<string> {
  const { rows } = await c.query<{ id: string }>(
    `insert into material_order (company_id, project_id, agreement_id, contract_version_id, supplier_id, fulfilment, source, change_version_id, warnings,
                                 idempotency_key, request_sha256)
     values (app_company_id(), $1, $2, agreement_contract_version(app_company_id(), $2), $3, $4, $5, $6,
             case when $5 = 'reorder' then '[]'::jsonb
                  else (select v.warnings from estimate_version v where v.id = agreement_contract_version(app_company_id(), $2)) end,
             $7, $8)
     returning id`,
    [o.projectId, o.agreementId, o.supplierId, o.fulfilment, o.source, o.changeVersionId, o.key, o.requestSha256],
  );
  return rows[0]!.id;
}

interface LineInsert {
  readonly key: string;
  readonly productId: string | null;
  readonly sku: string | null;
  readonly label: string;
  readonly unit: string;
  readonly orderedUnits: bigint | null;
  readonly quantityUnknownReason: string | null;
  readonly unitCents: bigint | null;
  readonly priceUnknownReason: string | null;
  readonly priceEventId: string | null;
  readonly reorderOfLineId: string | null;
}

async function insertLine(c: pg.PoolClient, orderId: string, l: LineInsert): Promise<void> {
  await c.query(
    `insert into material_order_line (company_id, order_id, line_key, product_id, sku, label, unit, ordered_units, quantity_unknown_reason,
                                      unit_cents, price_unknown_reason, price_event_id, reorder_of_line_id)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7::bigint, $8, $9::bigint, $10, $11, $12)`,
    [orderId, l.key, l.productId, l.sku, l.label, l.unit, l.orderedUnits?.toString() ?? null, l.quantityUnknownReason, l.unitCents?.toString() ?? null, l.priceUnknownReason, l.priceEventId, l.reorderOfLineId],
  );
}

/** A candidate as an order line: its whole units, or the unknown reason that names the constant. */
function lineOf(cand: Candidate, units: Maybe<bigint>): LineInsert {
  return {
    key: cand.key,
    productId: cand.productId,
    sku: cand.sku,
    label: cand.label,
    unit: cand.unit,
    orderedUnits: units.known ? units.value : null,
    quantityUnknownReason: units.known ? null : units.reason,
    unitCents: cand.unitCents,
    priceUnknownReason: cand.priceUnknownReason,
    priceEventId: cand.priceEventId,
    reorderOfLineId: null,
  };
}

/**
 * The execution draft order (plan section 6): written inside the agreement's execute transaction, after the agreement is
 * executed (the guard refuses an order on any other state), with key order:<agreementId>. A replay of execute finds it
 * and writes nothing. Its lines come from the contract version's frozen snapshot. A line whose quantity is a known 0
 * is left out: nothing is to be ordered for it. A line with an unknown quantity or price is kept and names why.
 */
export async function createExecutionDraftOrder(c: pg.PoolClient, agreementId: string): Promise<void> {
  const key = `order:${agreementId}`;
  const prior = await c.query("select 1 from material_order where idempotency_key = $1", [key]);
  if (prior.rowCount) return;
  const { rows } = await c.query<{ project_id: string; snapshot_json: string }>(
    `select a.project_id, v.snapshot_json from agreement a
       join estimate_version v on v.company_id = a.company_id and v.id = agreement_contract_version(a.company_id, a.id)
      where a.id = $1`,
    [agreementId],
  );
  const a = rows[0]!;
  const orderId = await insertOrder(c, {
    agreementId,
    projectId: a.project_id,
    supplierId: null,
    fulfilment: "undecided",
    source: "execution_draft",
    changeVersionId: null,
    key,
    requestSha256: sha256Hex(key),
  });
  for (const cand of candidateLines(a.snapshot_json)) {
    if (cand.units.known && cand.units.value <= 0n) continue;
    await insertLine(c, orderId, lineOf(cand, cand.units));
  }
}

/** A change version's order lines: its units less what the agreement's orders already cover for the same line key; positive deltas only. */
export function changeOrderLines(
  change: readonly Candidate[],
  ordered: ReadonlyMap<string, Maybe<bigint>>,
): { lines: LineInsert[]; skipped: number } {
  const lines: LineInsert[] = [];
  let skipped = 0;
  for (const cand of change) {
    const before = ordered.get(cand.key);
    if (!cand.units.known) {
      lines.push(lineOf(cand, cand.units));
    } else if (before !== undefined && !before.known) {
      lines.push(lineOf(cand, unknown(`the quantity already ordered for ${cand.label} is not known: ${before.reason}`)));
    } else {
      const delta = cand.units.value - (before === undefined ? 0n : (before as { value: bigint }).value);
      if (delta > 0n) lines.push(lineOf(cand, known(delta)));
      else skipped += 1;
    }
  }
  return { lines, skipped };
}

// ---------- reading ----------

interface OrderRow {
  id: string;
  agreement_id: string;
  source: string;
  fulfilment: string;
  supplier_id: string | null;
  contract_version_id: string;
  change_version_id: string | null;
  warnings: Warning[];
  created_at: Date;
  /** A35 (121): what the order has now, the order's own value or its newest setting row's (material_order_effective). */
  effective_supplier_id: string | null;
  effective_fulfilment: "pickup" | "delivery" | "undecided";
  setting_id: string | null;
  complete: boolean;
}
interface LineRow {
  id: string;
  order_id: string;
  line_key: string;
  sku: string | null;
  label: string;
  unit: string;
  ordered_units: string | null;
  quantity_unknown_reason: string | null;
  unit_cents: string | null;
  price_unknown_reason: string | null;
  reorder_of_line_id: string | null;
  ordered_n: bigint | null;
}
interface ReceiptRow {
  id: string;
  order_id: string;
  subtotal_cents: string;
  tax_cents: string;
  total_cents: string;
  rebate_cents: string | null;
  occurred_on: string;
  job_document_id: string | null;
  cost_entry_id: string;
}
const RECEIPT_COLS = "r.id, r.order_id, r.subtotal_cents::text, r.tax_cents::text, r.total_cents::text, r.rebate_cents::text, to_char(r.occurred_on, 'YYYY-MM-DD') as occurred_on, r.job_document_id, r.cost_entry_id";
/** A receipt as a screen reads it: its three amounts are always known; the rebate is an expected figure (null when none), never counted. */
const receiptView = (r: ReceiptRow) => ({
  id: r.id,
  orderId: r.order_id,
  subtotal: r.subtotal_cents,
  tax: r.tax_cents,
  total: r.total_cents,
  rebate: r.rebate_cents,
  occurredOn: r.occurred_on,
  jobDocumentId: r.job_document_id,
  costEntryId: r.cost_entry_id,
});
interface EventRow {
  id: string;
  line_id: string;
  kind: MaterialEventKind;
  units: string;
  occurred_on: string;
  received_as: ReceivedAs | null;
  note: string | null;
  job_document_id: string | null;
  paid_unit_cents?: string | null;
  paid_price_unknown_reason?: string | null;
  purchase_ref?: string | null;
}
interface SupplierCostRow {
  id: string;
  order_id: string;
  kind: SupplierCostKind;
  amount_cents: string;
  invoice_id: string | null;
  occurred_on: string;
  job_document_id: string | null;
}

const ORDER_COLS = "o.id, o.agreement_id, o.source, o.fulfilment, o.supplier_id, o.contract_version_id, o.change_version_id, o.warnings, o.created_at, ef.supplier_id as effective_supplier_id, ef.fulfilment as effective_fulfilment, ef.setting_id, material_order_complete(o.company_id, o.id) as complete";
const LINE_COLS =
  "l.id, l.order_id, l.line_key, l.sku, l.label, l.unit, l.ordered_units::text, l.quantity_unknown_reason, l.unit_cents::text, l.price_unknown_reason, l.reorder_of_line_id";

const fulfilmentView = (f: Fulfilment) => ({
  ordered: f.ordered.toString(),
  delivered: f.delivered.toString(),
  deliveredWrong: f.deliveredWrong.toString(),
  shorted: f.shorted.toString(),
  cancelled: f.cancelled.toString(),
  substitutionAccepted: f.substitutionAccepted.toString(),
  substitutionRefused: f.substitutionRefused.toString(),
  returned: f.returned.toString(),
  reordered: f.reordered.toString(),
  fulfilled: f.fulfilled.toString(),
  pendingSubstitution: f.pendingSubstitution.toString(),
  outstanding: f.outstanding.toString(),
  reorderable: f.reorderable.toString(),
});

/** The price paid of a purchase event: entered, or unknown (not entered, or the typed reason). Never zero. */
const pricePaidOf = (e: EventRow): Maybe<Cents> =>
  e.paid_unit_cents != null ? known(BigInt(e.paid_unit_cents)) : unknown(e.paid_price_unknown_reason ?? PRICE_PAID_NOT_ENTERED);

/** The event as a screen reads it. The price paid (and the purchase reference) only with purchase.read (`withPaid`); nothing of them exists otherwise. */
const eventView = (e: EventRow, withPaid = false) => ({
  id: e.id,
  lineId: e.line_id,
  kind: e.kind,
  units: e.units,
  occurredOn: e.occurred_on,
  receivedAs: e.received_as,
  note: e.note,
  jobDocumentId: e.job_document_id,
  ...(withPaid && e.kind === "purchase" ? { pricePaid: money(pricePaidOf(e)), purchaseRef: e.purchase_ref ?? null } : {}),
});

interface OrdersData {
  orders: OrderRow[];
  lines: LineRow[];
  events: EventRow[];
  costs: SupplierCostRow[];
  receipts: ReceiptRow[];
  /** The suppliers the orders have now, by id; shown only with purchase.read. */
  suppliers: Map<string, SupplierRow>;
}

async function loadOrders(c: pg.PoolClient, where: string, params: unknown[]): Promise<OrdersData> {
  const { rows: orders } = await c.query<OrderRow>(
    `select ${ORDER_COLS} from material_order o cross join lateral material_order_effective(o.company_id, o.id) ef where ${where} order by o.created_at, o.id`,
    params,
  );
  const ids = orders.map((o) => o.id);
  const { rows: supplierRows } = await c.query<SupplierRow>(`select ${SUPPLIER_COLS} from supplier s where s.id = any($1::uuid[])`, [orders.map((o) => o.effective_supplier_id).filter((x): x is string => x !== null)]);
  const suppliers = new Map(supplierRows.map((r) => [r.id, r]));
  const { rows: lines } = await c.query<LineRow>(`select ${LINE_COLS} from material_order_line l where l.order_id = any($1::uuid[]) order by l.order_id, l.line_key`, [ids]);
  for (const l of lines) l.ordered_n = l.ordered_units === null ? null : BigInt(l.ordered_units);
  const { rows: events } = await c.query<EventRow>(
    `select e.id, e.line_id, e.kind, e.units::text, to_char(e.occurred_on, 'YYYY-MM-DD') as occurred_on, e.received_as, e.note, e.job_document_id, e.paid_unit_cents::text, e.paid_price_unknown_reason, e.purchase_ref
       from material_event e where e.line_id = any($1::uuid[]) order by e.occurred_on, e.created_at, e.id`,
    [lines.map((l) => l.id)],
  );
  const { rows: costs } = await c.query<SupplierCostRow>(
    `select s.id, s.order_id, s.kind, s.amount_cents::text, s.invoice_id, to_char(s.occurred_on, 'YYYY-MM-DD') as occurred_on, s.job_document_id
       from supplier_cost_event s where s.order_id = any($1::uuid[]) order by (s.kind <> 'supplier_invoice'), s.created_at, s.id`,
    [ids],
  );
  const { rows: receipts } = await c.query<ReceiptRow>(
    `select ${RECEIPT_COLS} from material_receipt r where r.order_id = any($1::uuid[]) order by r.created_at, r.id`,
    [ids],
  );
  return { orders, lines, events, costs, receipts, suppliers };
}

/** The yard's pick list of one order, from its stored lines (A32: the pick-list route and the document viewer read it here). */
export async function pickListOfOrder(c: pg.PoolClient, id: string) {
  const data = await loadOrders(c, "o.id = $1", [id]);
  const order = data.orders[0];
  if (!order) throw new HttpError(404, "not_found", "Not found.");
  return pickListFromLines(
    data.lines.map((l) => ({ key: l.line_key, label: l.label, sku: l.sku, unit: l.unit, units: l.ordered_n === null ? unknown(l.quantity_unknown_reason ?? "the quantity is not known") : known(l.ordered_n) })),
    order.warnings,
  );
}

/**
 * What was paid on a line, beside its pricebook price (which this never changes). paid: the purchases' units times the price paid,
 * unknown while any purchase has no price paid (never zero), "not purchased" with no purchase. pricePaidDiffers: some entered price
 * paid is not the line's pricebook price.
 */
function paidSummary(l: LineRow, events: EventRow[]): { paid: unknown; pricePaidDiffers: boolean } {
  const purchases = events.filter((e) => e.kind === "purchase");
  if (purchases.length === 0) return { paid: money(unknown("not purchased")), pricePaidDiffers: false };
  let total: Maybe<Cents> = known(0n);
  for (const e of purchases) {
    const t = paidTotal(BigInt(e.units), pricePaidOf(e));
    total = !total.known ? total : !t.known ? t : known(total.value + t.value);
  }
  const differs = l.unit_cents !== null && purchases.some((e) => e.paid_unit_cents != null && e.paid_unit_cents !== l.unit_cents);
  return { paid: money(total), pricePaidDiffers: differs };
}

/**
 * One line's figures that never refuse. lineFulfilment refuses a count past the order (over_fulfilled, more substitutions than wrong units, more returned
 * than delivered, reorders past the reorderable units); Gates 3 lets such a count be recorded once acknowledged (migration 366), so a reader cannot
 * treat the refusal as "unknown". The same figures as lineFulfilment when it accepts; when it refuses, the counts as recorded, and every figure a
 * reader subtracts ("still to come", units waiting on a decision, reorderable, fulfilled) is clamped at zero, the fulfilled units at the ordered units.
 */
function figuresOf(ordered: bigint, events: readonly MaterialEventInput[], reordered: bigint): Fulfilment {
  const f = lineFulfilment(ordered, events, reordered);
  if (f.ok) return f.fulfilment;
  const t = sumsOf(events);
  const zero = (n: bigint) => (n < 0n ? 0n : n);
  // The fulfilled units are held between none and the ordered units; the units still to come follow from that figure, so the two never pass the ordered units.
  const raw = t.delivered + t.substitutionAccepted - t.returned;
  const fulfilled = raw < 0n ? 0n : raw > ordered ? ordered : raw;
  return {
    ordered,
    delivered: t.delivered,
    deliveredWrong: t.deliveredWrong,
    shorted: t.shorted,
    cancelled: t.cancelled,
    substitutionAccepted: t.substitutionAccepted,
    substitutionRefused: t.substitutionRefused,
    returned: t.returned,
    reordered,
    fulfilled,
    pendingSubstitution: zero(t.deliveredWrong - t.substitutionAccepted - t.substitutionRefused),
    outstanding: zero(ordered - fulfilled - t.shorted - t.cancelled),
    reorderable: zero(t.shorted + t.cancelled - reordered),
  };
}
function sumsOf(events: readonly MaterialEventInput[]) {
  const t = { delivered: 0n, deliveredWrong: 0n, shorted: 0n, cancelled: 0n, substitutionAccepted: 0n, substitutionRefused: 0n, returned: 0n };
  for (const e of events) {
    if (e.kind === "delivered") t.delivered += e.units;
    else if (e.kind === "delivered_wrong") t.deliveredWrong += e.units;
    else if (e.kind === "shorted") t.shorted += e.units;
    else if (e.kind === "cancelled_by_supplier") t.cancelled += e.units;
    else if (e.kind === "substitution_accepted") t.substitutionAccepted += e.units;
    else if (e.kind === "substitution_refused") t.substitutionRefused += e.units;
    else if (e.kind === "returned") t.returned += e.units;
  }
  return t;
}

/** The orders as a screen reads them. Prices, supplier costs and totals only with purchase.read (the Owner, an Admin, the General contractor, and a member with "Sees internal costs"); nothing of them exists without it. */
function ordersView(actor: Actor, data: OrdersData) {
  const costs = can(actor, "purchase.read");
  const reorderedOf = new Map<string, bigint>();
  for (const l of data.lines) {
    if (l.reorder_of_line_id !== null && l.ordered_n !== null) reorderedOf.set(l.reorder_of_line_id, (reorderedOf.get(l.reorder_of_line_id) ?? 0n) + l.ordered_n);
  }
  return data.orders.map((o) => {
    const lines = data.lines.filter((l) => l.order_id === o.id);
    const lineViews = lines.map((l) => {
      const events = data.events.filter((e) => e.line_id === l.id);
      let fulfilment: { known: true; value: ReturnType<typeof fulfilmentView> } | { known: false; reason: string };
      let figures: Fulfilment | null = null;
      if (l.ordered_n === null) fulfilment = { known: false, reason: l.quantity_unknown_reason ?? "the quantity is not known" };
      else {
        figures = figuresOf(l.ordered_n, events.map((e): MaterialEventInput => ({ kind: e.kind, units: BigInt(e.units) })), reorderedOf.get(l.id) ?? 0n);
        fulfilment = { known: true, value: fulfilmentView(figures) };
      }
      return {
        view: {
          id: l.id,
          lineKey: l.line_key,
          label: l.label,
          sku: l.sku,
          unit: l.unit,
          ordered: l.ordered_units,
          quantityUnknownReason: l.quantity_unknown_reason,
          reorderOfLineId: l.reorder_of_line_id,
          fulfilment,
          events: events.map((e) => eventView(e, costs)),
          ...(costs
            ? {
                unitPrice: l.unit_cents !== null ? { known: true as const, cents: l.unit_cents } : { known: false as const, reason: l.price_unknown_reason ?? "no price" },
                ...paidSummary(l, events),
              }
            : {}),
        },
        figures,
        ordered: l.ordered_n,
        priced: l,
      };
    });
    const ready = orderReady(lineViews.map((l) => ({ ordered: l.ordered, fulfilment: l.figures })));
    const base = {
      id: o.id,
      agreementId: o.agreement_id,
      source: o.source,
      fulfilment: o.fulfilment,
      supplierId: o.supplier_id,
      // A35: what the order has now. The id is as open as supplierId always was; the supplier's own record only with purchase.read.
      effectiveSupplierId: o.effective_supplier_id,
      effectiveFulfilment: o.effective_fulfilment,
      settingId: o.setting_id,
      // The one rule for "complete" (migration 122), so a page never works it out again.
      complete: o.complete,
      contractVersionId: o.contract_version_id,
      changeVersionId: o.change_version_id,
      warnings: o.warnings,
      createdAt: o.created_at,
      lines: lineViews.map((l) => l.view),
      ready,
    };
    if (!costs) return base;
    const total = orderTotal(
      lineViews.map((l) => ({
        units: l.ordered === null ? unknown(l.priced.quantity_unknown_reason ?? "the quantity is not known") : known(l.ordered),
        price:
          l.priced.unit_cents !== null
            ? ({ state: "current", cents: BigInt(l.priced.unit_cents), observedAtMs: 0n, ageHours: 0n, reasons: [] } as const)
            : ({ state: "unavailable", reason: l.priced.price_unknown_reason ?? "no price" } as const),
      })),
    );
    const rows = data.costs.filter((s) => s.order_id === o.id);
    const events: SupplierCostEvent[] = rows.map((s) => ({ id: s.id, kind: s.kind, amount: BigInt(s.amount_cents), invoiceId: s.invoice_id }));
    let supplier: unknown;
    if (events.length === 0) supplier = { known: false, reason: "no supplier cost recorded" };
    else {
      const r = supplierCost(events);
      supplier = r.ok ? { known: true, invoiced: r.invoiced.toString(), credited: r.credited.toString(), net: r.net.toString(), paid: r.paid.toString() } : { known: false, reason: r.code };
    }
    return {
      ...base,
      effectiveSupplier: o.effective_supplier_id !== null && data.suppliers.has(o.effective_supplier_id) ? supplierView(data.suppliers.get(o.effective_supplier_id)!) : null,
      total: money(total),
      supplierCosts: rows.map((s) => ({ id: s.id, kind: s.kind, amount: s.amount_cents, invoiceId: s.invoice_id, occurredOn: s.occurred_on, jobDocumentId: s.job_document_id })),
      // A35b: the order's receipts, oldest first; the last is the one that counts. Only with purchase.read (this branch).
      receipts: data.receipts.filter((r) => r.order_id === o.id).map(receiptView),
      supplierCost: supplier,
    };
  });
}

interface SupplierRow {
  id: string;
  name: string;
  kind: string;
  store_ref: string | null;
  phone: string | null;
  email: string | null;
  address_line: string | null;
  note: string | null;
  active: boolean;
  revision: number;
  created_at: Date;
}
const SUPPLIER_COLS = "s.id, s.name, s.kind, s.store_ref, s.phone, s.email, s.address_line, s.note, s.active, s.revision, s.created_at";
const supplierView = (s: SupplierRow) => ({
  id: s.id,
  name: s.name,
  kind: s.kind,
  storeRef: s.store_ref,
  phone: s.phone,
  email: s.email,
  addressLine: s.address_line,
  note: s.note,
  active: s.active,
  revision: s.revision,
  createdAt: s.created_at,
});

const costViewsView = (v: ReturnType<typeof costViews>) => ({
  byState: Object.fromEntries(COST_STATES.map((s) => [s, { total: v.byState[s].total.toString(), lines: v.byState[s].lines, unknownLines: v.byState[s].unknownLines }])),
  lines: v.lines.map((l) => ({
    lineKey: l.lineKey,
    materialOrderId: l.materialOrderId,
    latest: l.latest,
    states: Object.fromEntries(Object.entries(l.states).map(([s, m]) => [s, money(m as Maybe<bigint>)])),
    counted: money(l.counted),
  })),
  counted: money(v.counted),
});

interface CostEntryRow {
  id: string;
  project_id: string;
  posts_to_project_id: string;
  line_key: string;
  state: CostState;
  amount_cents: string | null;
  unknown_reason: string | null;
  crew_member_id: string | null;
  material_order_id: string | null;
  kind: "material" | "other";
  corrects_id: string | null;
  no_charge_reason: string | null;
  paid_reference: string | null;
  note: string | null;
  request_sha256: string;
}
const ENTRY_COLS =
  "e.id, e.project_id, e.posts_to_project_id, e.line_key, e.state, e.amount_cents::text, e.unknown_reason, e.no_charge_reason, e.crew_member_id, e.material_order_id, e.kind, e.corrects_id, e.paid_reference, e.note, e.request_sha256";
const entryView = (e: CostEntryRow) => ({
  id: e.id,
  projectId: e.project_id,
  postsToProjectId: e.posts_to_project_id,
  lineKey: e.line_key,
  state: e.state,
  amount: e.amount_cents !== null ? { known: true as const, cents: e.amount_cents } : { known: false as const, reason: e.unknown_reason },
  crewMemberId: e.crew_member_id,
  materialOrderId: e.material_order_id,
  kind: e.kind,
  correctsId: e.corrects_id,
  noChargeReason: e.no_charge_reason,
  paidReference: e.paid_reference,
  note: e.note,
});

/** The agreement's current locks, in the plan's order: the quote chain, then payments. 'mat:' follows, taken by the guards or by the caller. */
async function lockAgreement(c: pg.PoolClient, agreementId: string): Promise<{ id: string; project_id: string; version_id: string; state: string }> {
  const { rows } = await c.query<{ id: string; project_id: string; version_id: string; state: string }>("select id, project_id, version_id, state from agreement where id = $1", [agreementId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  await lockedVersion(c, rows[0].version_id);
  // The payments lock, the same key payment-ledger.ts's lockPayments takes (that module imports the agreement routes, so it is not imported here).
  await c.query("select pg_advisory_xact_lock(hashtextextended('pay:' || $1::uuid::text, 0))", [agreementId]);
  return rows[0];
}
/**
 * The quote-chain locks of the project's agreements, the ones a cancellation and a hold release take (the guards in 030 take the
 * same): a purchase either commits before them or waits for them and then reads the new state. Re-entrant.
 */
async function lockProjectAgreements(c: pg.PoolClient, projectId: string): Promise<void> {
  const { rows } = await c.query<{ version_id: string }>("select version_id from agreement where project_id = $1 order by id", [projectId]);
  for (const r of rows) await lockedVersion(c, r.version_id);
}
/** A new purchase waits for the order hold (the guards in 030 say the same); the answer names when it ends. */
const requireOrderOpen = (c: pg.PoolClient, orderGate: OrderGate, projectId: string) => refuseUnlessOpen(c, orderGate, projectId);
/**
 * The hold's scope (round 2; migration 030's purchase_stage says the same). 'hold': an executed agreement whose hold is on, and every
 * purchase write waits. 'closed': no executed agreement (cancelled, void, or none as on a callback): no new purchase or commitment.
 * 'open': nothing is held. The paying or invoicing of a cost that exists, and every cost that names no material order, never calls this.
 */
async function purchaseStage(c: pg.PoolClient, projectId: string): Promise<"open" | "hold" | "closed"> {
  const { rows } = await c.query<{ s: "open" | "hold" | "closed" }>("select purchase_stage(app_company_id(), $1) as s", [projectId]);
  return rows[0]!.s;
}
/** Refuses a new purchase unless the hold is released: 409 order_hold, naming when the hold ends. Takes the chain locks first. */
async function refuseUnlessOpen(c: pg.PoolClient, orderGate: OrderGate, projectId: string, only: readonly ("hold" | "closed")[] = ["hold", "closed"]): Promise<void> {
  await lockProjectAgreements(c, projectId);
  const stage = await purchaseStage(c, projectId);
  if (stage === "open" || !only.includes(stage)) return;
  const gate = await orderGate(c, projectId);
  throw new HttpError(
    409,
    "order_hold",
    stage === "hold" ? "Nothing is bought while the order hold is on." : "Nothing new is bought or committed on a cancelled agreement.",
    { releaseAt: gate.releaseAt, reasons: gate.reasons },
  );
}
/**
 * A delivery (not a pick-up) is also a material day on the lien ledger (030); a return and a supplier credit are not. It is dated between the day the agreement
 * was signed and today, in its own time zone (CLK-1). The database says the same; this names the days.
 */
async function requireMaterialDay(c: pg.PoolClient, orderId: string, occurredOn: string): Promise<void> {
  const { rows } = await c.query<{ first: string; today: string }>(
    `select to_char((a.executed_at at time zone a.time_zone)::date, 'YYYY-MM-DD') as first, to_char((now() at time zone a.time_zone)::date, 'YYYY-MM-DD') as today
       from material_order o join agreement a on a.company_id = o.company_id and a.id = o.agreement_id where o.id = $1`,
    [orderId],
  );
  const span = rows[0];
  if (span && (occurredOn < span.first || occurredOn > span.today)) {
    throw new HttpError(400, "invalid", `This is dated between the day the agreement was signed (${span.first}) and today (${span.today}).`, { field: "occurredOn" });
  }
}
const lockOrder = (c: pg.PoolClient, orderId: string) => c.query("select pg_advisory_xact_lock(hashtextextended('mat:' || $1::uuid::text, 0))", [orderId]);

async function orderResponse(c: pg.PoolClient, actor: Actor, orderId: string) {
  return ordersView(actor, await loadOrders(c, "o.id = $1", [orderId]))[0]!;
}

/**
 * W51: the job's cost entries, direct costs, contract price and profit, read in the caller's transaction and worked out by
 * the one pure function (jobDirectCosts, jobProfit). Unknown while any cost is unknown or not entered; commission is no cost
 * line and is not read here. The materials screen and the closeout (W52) both read it.
 */
export async function loadJobProfit(c: pg.PoolClient, projectId: string) {
  const { rows } = await c.query<CostEntryRow>(`select ${ENTRY_COLS} from cost_entry e where e.posts_to_project_id = $1 order by e.created_at, e.created_xact, e.id`, [projectId]);
  const inputs: CostEntryInput[] = rows.map((e, i) => ({
    id: e.id,
    projectId: e.project_id,
    postsToProjectId: e.posts_to_project_id,
    lineKey: e.line_key,
    state: e.state,
    amount: e.amount_cents !== null ? known(BigInt(e.amount_cents)) : unknown(e.unknown_reason ?? "cost not known"),
    seq: BigInt(i + 1),
    materialOrderId: e.material_order_id,
    correctsId: e.corrects_id,
    noChargeReason: e.no_charge_reason,
  }));
  const permit = (
    await c.query<{ permit_required: "yes" | "no" | "unknown"; fee_cents: string | null; card_fee_cents: string | null }>(
      `select p.permit_required, p.fee_cents::text, p.card_fee_cents::text from permit p where p.project_id = $1
          and not exists (select 1 from permit n where n.company_id = p.company_id and n.supersedes_id = p.id) limit 1`,
      [projectId],
    )
  ).rows[0];
  // An order needs a covering cost entry when material was bought or received, or a supplier invoiced or was paid for it: a
  // purchase, a delivery (also a wrong one or an accepted substitution), a supplier invoice or a supplier payment. An old cancelled
  // agreement's draft order, or a reorder nobody bought or received, adds no cost line (A11 rounds 2 and 3).
  const orderIds = (
    await c.query<{ id: string }>(
      `select o.id from material_order o where o.project_id = $1
          and (exists (select 1 from material_order_line l join material_event e on e.company_id = l.company_id and e.line_id = l.id
                        where l.company_id = o.company_id and l.order_id = o.id
                          and e.kind in ('purchase', 'delivered', 'delivered_wrong', 'substitution_accepted'))
            or exists (select 1 from supplier_cost_event s where s.company_id = o.company_id and s.order_id = o.id
                        and s.kind in ('supplier_invoice', 'supplier_payment')))`,
      [projectId],
    )
  ).rows.map((r) => r.id);
  const costs = jobDirectCosts({
    entries: inputs,
    projectId,
    materialOrderIds: orderIds,
    permit: permit
      ? {
          required: permit.permit_required,
          feeCents: permit.fee_cents === null ? null : BigInt(permit.fee_cents),
          cardFeeCents: permit.card_fee_cents === null ? null : BigInt(permit.card_fee_cents),
        }
      : null,
  });
  const agreement = (await c.query<{ id: string }>("select id from agreement where project_id = $1 and state = 'executed' order by executed_at desc, id limit 1", [projectId])).rows[0];
  const contractTotal = agreement ? (await c.query<{ t: string | null }>("select contract_total_cents(app_company_id(), $1)::text as t", [agreement.id])).rows[0]!.t : null;
  // Unknown is not zero: an approved version with an unknown total leaves the contract, and so the profit, unknown.
  const contract: Maybe<Cents> = contractTotal !== null ? known(BigInt(contractTotal)) : unknown(PROFIT_CONTRACT_UNKNOWN);
  return { inputs, costs, contract, profit: jobProfit({ contract, direct: costs.direct }) };
}

// ---------- the routes ----------

/** The price paid on a purchase: dollars per unit, or the reason it is unknown; neither means "not entered". Both is refused. */
type PaidIn = { cents: Cents; reason: null } | { cents: null; reason: string } | null;
function paidIn(b: Record<string, unknown>): PaidIn {
  const hasPrice = b.paidUnitPrice !== undefined && b.paidUnitPrice !== null;
  const reason = optionalText(b, "paidPriceUnknownReason", 200);
  if (hasPrice && reason !== undefined) throw new HttpError(400, "invalid", "Give the price paid or the reason it is unknown, not both.", { field: "paidUnitPrice" });
  if (hasPrice) return { cents: amountIn(b, "paidUnitPrice"), reason: null };
  return reason !== undefined ? { cents: null, reason } : null;
}
/** A line's own key inside an order-level purchase: derived, fixed-length, and the same on a replay. */
const lineKey = (key: string, lineId: string) => `po:${sha({ key, lineId }).slice(0, 48)}`;

const NOTICE_EVENTS: readonly MaterialEventKind[] = ["delivered", "delivered_wrong", "shorted", "cancelled_by_supplier", "substitution_accepted", "substitution_refused", "returned"];

interface EventInput {
  lineId: string;
  key: string;
  kind: MaterialEventKind;
  units: bigint;
  occurredOn: string;
  note: string | null;
  jobDocumentId: string | null;
  receivedAs: ReceivedAs | null;
  paid: PaidIn;
  ref: string | null;
  /** The request's body: its `acknowledge` list carries the warnings the person pressed Acknowledge on (docs/spec/acknowledge.md). */
  body: unknown;
}


export function registerMaterialRoutes(api: express.Router, route: Route, deps: { db: RequestPool; auth: Auth; orderGate: OrderGate }): void {
  const { db, auth, orderGate } = deps;

  const SETTING_FULFILMENT = ["pickup", "delivery", "undecided"] as const;
  /** The supplier and fulfilment a request names (each optional). Neither empty is refused by the caller. */
  function settingIn(b: Record<string, unknown>): { supplierId: string | null; fulfilment: (typeof SETTING_FULFILMENT)[number] | null } {
    return {
      supplierId: uuidIn(b, "supplierId", true),
      fulfilment: b.fulfilment === undefined || b.fulfilment === null ? null : oneOf(b, "fulfilment", SETTING_FULFILMENT),
    };
  }
  /** The hash holds only the fields the request names, so a later field never changes an older request's hash. */
  const settingSha = (orderId: string, s: { supplierId: string | null; fulfilment: string | null }) =>
    sha({ kind: "material_order_setting", orderId, ...(s.supplierId !== null ? { supplierId: s.supplierId } : {}), ...(s.fulfilment !== null ? { fulfilment: s.fulfilment } : {}) });
  /**
   * The warnings of a supplier or pick-up or delivery choice (Gates 3; docs/spec/acknowledge.md), subject the order. Each used to refuse and now asks for
   * an Acknowledge: a supplier that is not active, a change of a pick-up or delivery the order was made as, a change on an order that is complete
   * (migration 367's setting guard says the last two). Only what would change is read: a value the order already has asks nothing.
   */
  async function settingWarnings(c: pg.PoolClient, orderId: string, s: { supplierId: string | null; fulfilment: string | null }, opts: { nothingChosen?: boolean } = {}): Promise<AckWarning[]> {
    const out: AckWarning[] = [];
    if (opts.nothingChosen) {
      out.push({ key: "materials.setting_nothing_chosen", text: "No supplier and no pick-up or delivery is chosen. It is saved as it stands, undecided.", values: { fulfilment: s.fulfilment } });
    }
    if (s.supplierId !== null && !opts.nothingChosen) {
      const { rows } = await c.query<{ active: boolean; name: string }>("select active, name from supplier where id = $1", [s.supplierId]);
      if (rows[0] && !rows[0].active) out.push({ key: "materials.supplier_inactive", text: `${rows[0].name} is not an active supplier.`, values: { supplierId: s.supplierId } });
    }
    const o = (await c.query<{ fulfilment: string }>("select fulfilment from material_order where id = $1", [orderId])).rows[0];
    if (o && s.fulfilment !== null && o.fulfilment !== "undecided") {
      out.push({ key: "materials.fulfilment_decided", text: `This order was made as ${o.fulfilment === "pickup" ? "pick-up" : "delivery"}, and the choice is being changed.`, values: { was: o.fulfilment, to: s.fulfilment } });
    }
    const done = (await c.query<{ complete: boolean }>("select material_order_complete(app_company_id(), $1) as complete", [orderId])).rows[0];
    if (done?.complete) out.push({ key: "materials.order_complete", text: "Everything on this order is delivered, and its supplier or pick-up or delivery is being changed.", values: { supplierId: s.supplierId, fulfilment: s.fulfilment } });
    return out;
  }
  async function insertSetting(c: pg.PoolClient, orderId: string, projectId: string, s: { supplierId: string | null; fulfilment: string | null }, key: string, requestSha256: string, body: unknown, opts: { nothingChosen?: boolean } = {}) {
    if (s.supplierId !== null) {
      const { rows } = await c.query<{ active: boolean }>("select active from supplier where id = $1", [s.supplierId]);
      if (!rows[0]) throw new HttpError(400, "invalid", "supplierId names no supplier of yours.", { field: "supplierId" });
    }
    await requireAcknowledged(c, { table: "material_order", id: orderId, projectId }, await settingWarnings(c, orderId, s, opts), body);
    const { rows } = await c.query<{ id: string }>(
      `insert into material_order_setting (company_id, order_id, supplier_id, fulfilment, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5) returning id`,
      [orderId, s.supplierId, s.fulfilment, key, requestSha256],
    );
    return rows[0]!.id;
  }

  /**
   * Writes one material event (the checks of migration 030 are pre-checked here) and, for a delivery-type kind, the delivery notice,
   * in the same transaction. The price paid is in request_sha256 only when present, so a key used before A35 still replays.
   */
  async function recordEvent(c: pg.PoolClient, actor: Actor, i: EventInput): Promise<{ replayed: boolean; event: ReturnType<typeof eventView> }> {
    const withPaid = can(actor, "purchase.read");
    const { lineId, key, kind, units, occurredOn, note, jobDocumentId, paid, ref } = i;
    let receivedAs = i.receivedAs;
    const { rows: found } = await c.query<{ order_id: string; project_id: string; agreement_id: string; fulfilment: "pickup" | "delivery" | "undecided"; ordered_units: string | null; quantity_unknown_reason: string | null; label: string }>(
      `select l.order_id, o.project_id, o.agreement_id, o.fulfilment, l.ordered_units::text, l.quantity_unknown_reason, l.label
         from material_order_line l join material_order o on o.company_id = l.company_id and o.id = l.order_id where l.id = $1`,
      [lineId],
    );
    const line = found[0];
    if (!line) throw new HttpError(404, "not_found", "Not found.");
    const requestSha256 = sha({
      kind: "material_event", lineId, eventKind: kind, units: units.toString(), occurredOn, note, jobDocumentId, receivedAs,
      ...(paid !== null ? { paidUnitCents: paid.cents === null ? null : paid.cents.toString(), paidPriceUnknownReason: paid.reason } : {}),
      ...(ref !== null ? { purchaseRef: ref } : {}),
    });
    await lockProjectAgreements(c, line.project_id);
    await lockOrder(c, line.order_id);
    const cols =
      "e.id, e.line_id, e.kind, e.units::text, to_char(e.occurred_on, 'YYYY-MM-DD') as occurred_on, e.received_as, e.note, e.job_document_id, e.paid_unit_cents::text, e.paid_price_unknown_reason, e.purchase_ref, e.request_sha256";
    const prior = await c.query<EventRow & { request_sha256: string }>(`select ${cols} from material_event e where e.idempotency_key = $1`, [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { replayed: true, event: eventView(prior.rows[0], withPaid) };
    }
    // A35 (2026-12-10 reading): a delivery that says nothing about how it was received, on an order made 'undecided' whose pick-up or
    // delivery was chosen since, takes that choice. It is resolved after the replay check (the hash holds what the client sent) and the
    // stored row says it, so 030's day trigger and writesDeliveryDay agree. No choice means no stated receipt: no day, as before.
    // Only for a person who may write a material day (agreement.manage, Owner/Admin; A14.md:92): the General contractor keeps no stated receipt, as on main.
    if (kind === "delivered" && receivedAs === null && can(actor, "agreement.manage")) {
      // Read under the order's lock (a settings change commits before or after this event, never between): the value the event is stored with.
      const effective = (await c.query<{ fulfilment: string }>("select fulfilment from material_order_effective(app_company_id(), $1)", [line.order_id])).rows[0]!.fulfilment;
      // Gates 3: an order made as pick-up or delivery whose choice was changed (acknowledged) follows the choice as it stands, as an undecided one always has.
      // The lien day follows the order's own column (030's day trigger: a pick-up order never writes one), so a delivery chosen over an order made as
      // pick-up is stored with no stated receipt: "delivered_to_site" there would claim a day the database does not write. The Materials screen says so.
      if (line.fulfilment === "undecided") receivedAs = effective === "delivery" ? "delivered_to_site" : effective === "pickup" ? "picked_up" : null;
      else if (effective !== line.fulfilment) receivedAs = effective === "pickup" ? "picked_up" : null;
    }
    if (kind === "purchase") await requireOrderOpen(c, orderGate, line.project_id);
    // A delivery or a purchase over a day the agreement was not open is refused (the same dates the database checks).
    if (writesDeliveryDay({ kind, fulfilment: line.fulfilment, receivedAs })) await requireMaterialDay(c, line.order_id, occurredOn);
    if (line.ordered_units === null) {
      throw new HttpError(409, "quantity_unknown", `This line's quantity is not known (${line.quantity_unknown_reason ?? "unknown"}), so nothing is recorded against it.`);
    }
    // Gates 3 (docs/spec/acknowledge.md): what used to refuse the event now warns, and the person's Acknowledge records it and lets it through.
    // The counts and the missing return document are the line's. (The date window stays a refusal: lien-ledger dates are the legal lane's.)
    const { rows: events } = await c.query<EventRow>("select e.kind, e.units::text from material_event e where e.line_id = $1", [lineId]);
    const t = sumsOf([...events.map((e): MaterialEventInput => ({ kind: e.kind, units: BigInt(e.units) })), { kind, units }]);
    const ordered = BigInt(line.ordered_units);
    const lineWarnings: AckWarning[] = [];
    if (kind === "returned" && jobDocumentId === null) {
      // The request's own key is in the values: an Acknowledge covers this return, not a later one on the line (a replay answers above, before any warning).
      // The 366 trigger twin reads subject and key only; this route always asks first.
      lineWarnings.push({ key: "materials.return_without_document", text: `This return on ${line.label} has no document attached.`, values: { units: units.toString(), idempotencyKey: key } });
    }
    const counted = t.delivered + t.deliveredWrong + t.shorted + t.cancelled;
    const allowed = ordered + t.returned + t.substitutionRefused;
    if (counted > allowed) {
      lineWarnings.push({ key: "materials.over_fulfilled", text: `More units are recorded on ${line.label} than were ordered: ${counted} delivered, wrong, shorted or cancelled against ${allowed} that can be.`, values: { ordered: ordered.toString(), counted: counted.toString(), allowed: allowed.toString() } });
    }
    if (t.substitutionAccepted + t.substitutionRefused > t.deliveredWrong) {
      lineWarnings.push({ key: "materials.substitution_exceeds_wrong", text: `More substitutions are decided on ${line.label} than wrong units were delivered.`, values: { decided: (t.substitutionAccepted + t.substitutionRefused).toString(), wrong: t.deliveredWrong.toString() } });
    }
    if (t.returned > t.delivered + t.substitutionAccepted) {
      lineWarnings.push({ key: "materials.return_exceeds_delivered", text: `More units are returned on ${line.label} than were delivered or accepted.`, values: { returned: t.returned.toString(), delivered: (t.delivered + t.substitutionAccepted).toString() } });
    }
    if (lineWarnings.length) await requireAcknowledged(c, { table: "material_order_line", id: lineId, projectId: line.project_id }, lineWarnings, i.body);
    const { rows } = await c.query<EventRow>(
      `insert into material_event (company_id, line_id, kind, units, job_document_id, occurred_on, received_as, note, paid_unit_cents, paid_price_unknown_reason, purchase_ref, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3::bigint, $4, $5::date, $6, $7, $8::bigint, $9, $10, $11, $12)
       returning id, line_id, kind, units::text, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, received_as, note, job_document_id, paid_unit_cents::text, paid_price_unknown_reason, purchase_ref`,
      [lineId, kind, units.toString(), jobDocumentId, occurredOn, receivedAs, note, paid?.cents?.toString() ?? null, paid?.reason ?? null, ref, key, requestSha256],
    );
    // The delivery notice, in this transaction: to everyone who may receive it except the person who recorded the event. No amount in it.
    if (NOTICE_EVENTS.includes(kind)) {
      const recipients = await recipientsOf(c, actor.companyId, "material_delivery", { except: actor.userId });
      if (recipients.length > 0) {
        const { rows: pj } = await c.query<{ job_number: number }>("select job_number from project where id = $1", [line.project_id]);
        await notify(c, {
          companyId: actor.companyId,
          kind: "material_delivery",
          recipients,
          subject: { table: "material_event", id: rows[0]!.id },
          payload: { projectId: line.project_id, jobNumber: pj[0] ? formatJobNumber(pj[0].job_number) : undefined, eventKind: kind, label: line.label, units: units.toString() },
        });
      }
    }
    return { replayed: false, event: eventView(rows[0]!, withPaid) };
  }

  // The Materials screen: orders with their lines and events, the order gate, suppliers; money only with cost.read.
  api.get("/projects/:id/materials", route("material.read", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const data = await loadOrders(c, "o.project_id = $1", [project.id]);
    const { rows: suppliers } = await c.query<SupplierRow>(`select ${SUPPLIER_COLS} from supplier s order by s.name, s.id`);
    const body: Record<string, unknown> = { orderGate: await orderGate(c, project.id), orders: ordersView(actor, data), suppliers: can(actor, "purchase.read") ? suppliers.map(supplierView) : [] };
    if (can(actor, "cost.read") || can(actor, "purchase.read")) {
      const { inputs, costs, contract, profit } = await loadJobProfit(c, project.id);
      body.costViews = costViewsView(costViews(inputs, project.id));
      // The permit fee and card fee are the permit record's (W46): the Project manager never sees them, with the grant or without it.
      // The totals include the fee, so a reader who cannot see it gets "withheld" for them too (never a zero, never unknown), or the fee
      // could be worked out as the total less the other lines (A14 review round 3, fix 1).
      const withheld = { withheld: true as const };
      const feeOk = can(actor, "permit.fee"); // = canSeePermitFee (production.ts)
      const jobCosts: Record<string, unknown> = feeOk
        ? {
            direct: money(costs.direct),
            recorded: money(costs.recorded),
            permitFee: costs.permitFee === null ? null : money(costs.permitFee),
            cardFee: costs.cardFee === null ? null : money(known(costs.cardFee)),
          }
        : { direct: withheld, recorded: withheld };
      // Profit is the commission lock's (Owner/Admin until A15b) and the contract total is a customer amount: a cost reader sees neither
      // unless the lock or the amounts rule says so (A14 review round 2, fix 1).
      if (can(actor, "amounts.read") || can(actor, "payment.read")) jobCosts.contract = money(contract);
      if (canSeeCommission(actor)) jobCosts.profit = money(profit);
      body.jobCosts = jobCosts;
    }
    return { body };
  }));

  // A change-order order: the change version's units less what the agreement's orders already cover, per line key.
  api.post("/projects/:id/material-orders", route("material.manage", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    const key = idempotency(b);
    const changeVersionId = uuidIn(b, "changeVersionId")!;
    const supplierId = uuidIn(b, "supplierId", true);
    const fulfilment = oneOf(b, "fulfilment", ["pickup", "delivery", "undecided"] as const);
    const requestSha256 = sha({ kind: "change_order_order", projectId: project.id, changeVersionId, supplierId, fulfilment });
    const { rows: ags } = await c.query<{ id: string }>("select id from agreement where project_id = $1 and state = 'executed'", [project.id]);
    const agreementId = ags[0]?.id;
    const prior = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from material_order where idempotency_key = $1", [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { order: await orderResponse(c, actor, prior.rows[0].id), replayed: true } };
    }
    if (!agreementId) throw new HttpError(409, "not_executed", "Material orders are placed on an executed agreement.");
    const a = await lockAgreement(c, agreementId);
    const { rows: ch } = await c.query<{ state: string; amends_id: string | null; project_id: string; snapshot_json: string }>(
      "select state, amends_id, project_id, snapshot_json from estimate_version where id = $1",
      [changeVersionId],
    );
    if (!ch[0] || ch[0].state !== "accepted" || ch[0].amends_id !== a.version_id || ch[0].project_id !== project.id) {
      throw new HttpError(409, "change_not_accepted", "That is not an accepted change order of this project's agreement.");
    }
    await requireOrderOpen(c, orderGate, project.id);
    const dup = await c.query<{ id: string }>("select id from material_order where agreement_id = $1 and source = 'change_order' and change_version_id = $2 order by created_at, id", [agreementId, changeVersionId]);
    const { rows: before } = await c.query<{ line_key: string; ordered_units: string | null; quantity_unknown_reason: string | null }>(
      `select l.line_key, l.ordered_units::text, l.quantity_unknown_reason
         from material_order_line l join material_order o on o.company_id = l.company_id and o.id = l.order_id
        where o.agreement_id = $1 and o.source in ('execution_draft', 'change_order')`,
      [agreementId],
    );
    const ordered = new Map<string, Maybe<bigint>>();
    for (const r of before) {
      const cur = ordered.get(r.line_key);
      if (r.ordered_units === null) ordered.set(r.line_key, unknown(r.quantity_unknown_reason ?? "quantity not known"));
      else if (cur === undefined) ordered.set(r.line_key, known(BigInt(r.ordered_units)));
      else if (cur.known) ordered.set(r.line_key, known(cur.value + BigInt(r.ordered_units)));
    }
    const { lines } = changeOrderLines(candidateLines(ch[0].snapshot_json), ordered);
    // Gates 3 (docs/spec/acknowledge.md): a second order for the same change, and an order of nothing, are warnings. Subject the change version.
    const orderWarnings: AckWarning[] = [];
    if (dup.rowCount) {
      orderWarnings.push({ key: "materials.change_already_ordered", text: "This change order already has its material order. Another order is being made for it.", values: { orders: dup.rows.map((r) => r.id) } });
    }
    if (lines.length === 0) {
      orderWarnings.push({ key: "materials.nothing_to_order", text: "The change adds no materials beyond what is already ordered, so this order has no lines.", values: { changeVersionId } });
    }
    if (orderWarnings.length) await requireAcknowledged(c, { table: "estimate_version", id: changeVersionId, projectId: project.id }, orderWarnings, req.body);
    const orderId = await insertOrder(c, { agreementId, projectId: project.id, supplierId, fulfilment, source: "change_order", changeVersionId, key, requestSha256 });
    for (const l of lines) await insertLine(c, orderId, l);
    return { status: 201, body: { order: await orderResponse(c, actor, orderId) } };
  }));

  // A supplier event on a line. Purchase waits for the order hold; the other kinds never do.
  api.post("/material-order-lines/:id/events", route("material.manage", async (req, actor, c) => {
    const lineId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const kind = oneOf(b, "kind", MATERIAL_EVENT_KINDS);
    const units = unitsIn(b, "units");
    const occurredOn = dayIn(b, "occurredOn");
    const note = optionalText(b, "note", 500) ?? null;
    const jobDocumentId = uuidIn(b, "jobDocumentId", true);
    // How the material was received: it decides whether a `delivered` event is a lien delivery day when the order's fulfilment is
    // undecided (the execution draft always is). No stated receipt on an undecided order writes no day (plan 1.4f, the safe side).
    const receivedAs = b.receivedAs === undefined || b.receivedAs === null ? null : oneOf(b, "receivedAs", RECEIVED_AS);
    if (receivedAs !== null && kind !== "delivered") throw new HttpError(400, "invalid", "receivedAs goes only with a delivered event.", { field: "receivedAs" });
    const paid = paidIn(b);
    const ref = optionalText(b, "reference", 100) ?? null;
    if ((paid !== null || ref !== null) && kind !== "purchase") throw new HttpError(400, "invalid", "The price paid and the reference go only with a purchase event.", { field: paid !== null ? "paidUnitPrice" : "reference" });
    const r = await recordEvent(c, actor, { lineId, key, kind, units, occurredOn, note, jobDocumentId, receivedAs, paid, ref, body: b });
    return { status: r.replayed ? 200 : 201, body: r.replayed ? { event: r.event, replayed: true } : { event: r.event } };
  }));

  /**
   * The Supplier card and the Pickup/Delivery control (A35, migration 121): one append-only row, the newest of each field winning.
   * An allowed choice while the order hold is on; refused on a cancelled agreement, on a supplier once bought or invoiced, and on a
   * fulfilment once delivered or on an order made as pick-up or delivery (the database says the same). expectedSettingId is the
   * settingId the screen read (null when none): a moved head is 409 stale_revision. The key is looked up first, so a replay answers.
   */
  api.post("/material-orders/:id/settings", route("material.manage", async (req, actor, c) => {
    const orderId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const chosen = settingIn(b);
    if (b.expectedSettingId === undefined) throw new HttpError(400, "invalid", "expectedSettingId is the head you read, or null when there is none.", { field: "expectedSettingId" });
    const expected = uuidIn(b, "expectedSettingId", true);
    const requestSha256 = settingSha(orderId, chosen);
    const { rows: orders } = await c.query<{ project_id: string }>("select project_id from material_order where id = $1", [orderId]);
    if (!orders[0]) throw new HttpError(404, "not_found", "Not found.");
    await lockProjectAgreements(c, orders[0].project_id);
    await lockOrder(c, orderId);
    const prior = await c.query<{ request_sha256: string }>("select request_sha256 from material_order_setting where idempotency_key = $1", [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { order: await orderResponse(c, actor, orderId), replayed: true } };
    }
    const head = (await c.query<{ setting_id: string | null }>("select setting_id from material_order_effective(app_company_id(), $1)", [orderId])).rows[0]!.setting_id;
    if (head !== expected) throw new HttpError(409, "stale_revision", "This order's supplier or pick-up or delivery changed since you read it.", { settingId: head });
    // Nothing chosen is a warning (Gates 3): the setting is saved with the order's own pick-up or delivery, undecided on an order that has none, so the
    // table's "something is chosen" check holds and nothing about the order changes. The request's hash stays that of the request.
    const nothing = chosen.supplierId === null && chosen.fulfilment === null;
    const stored = nothing ? { supplierId: null, fulfilment: (await c.query<{ fulfilment: string }>("select fulfilment from material_order_effective(app_company_id(), $1)", [orderId])).rows[0]!.fulfilment } : chosen;
    await insertSetting(c, orderId, orders[0].project_id, stored, key, requestSha256, req.body, { nothingChosen: nothing });
    return { status: 201, body: { order: await orderResponse(c, actor, orderId) } };
  }));

  /**
   * "Place order" (P-71): one purchase event per line of an order, each with its quantity and price paid, in one transaction. The
   * units default to the line's ordered units; a price paid left out reads "not entered". The hold is checked before any write.
   */
  api.post("/material-orders/:id/purchase", route("material.manage", async (req, actor, c) => {
    const orderId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const occurredOn = dayIn(b, "occurredOn");
    const ref = optionalText(b, "reference", 100) ?? null;
    const chosen = settingIn(b);
    // Optional: the settingId the screen read (null when none). Given, a moved head is 409 stale_revision and nothing is bought; absent, the choice is written.
    const expectedHead = b.expectedSettingId === undefined ? undefined : uuidIn(b, "expectedSettingId", true);
    if (!Array.isArray(b.lines) || b.lines.length === 0 || b.lines.length > 200) throw new HttpError(400, "invalid", "lines is a list of the order's lines to purchase.", { field: "lines" });
    const picked = (b.lines as unknown[]).map((raw) => {
      const l = obj(raw);
      const lineId = uuidIn(l, "lineId")!;
      return { lineId, units: l.units === undefined || l.units === null ? null : unitsIn(l, "units"), paid: paidIn(l) };
    });
    if (new Set(picked.map((l) => l.lineId)).size !== picked.length) throw new HttpError(400, "invalid", "A line is named once.", { field: "lines" });
    const { rows: orders } = await c.query<{ project_id: string }>("select project_id from material_order where id = $1", [orderId]);
    if (!orders[0]) throw new HttpError(404, "not_found", "Not found.");
    const { rows: own } = await c.query<{ id: string; ordered_units: string | null; quantity_unknown_reason: string | null }>(
      "select id, ordered_units::text, quantity_unknown_reason from material_order_line where order_id = $1",
      [orderId],
    );
    const byId = new Map(own.map((l) => [l.id, l]));
    for (const l of picked) if (!byId.has(l.lineId)) throw new HttpError(400, "invalid", "A line named here does not belong to this order.", { field: "lines" });
    await lockProjectAgreements(c, orders[0].project_id);
    await lockOrder(c, orderId);
    // The hold answers before any line is written (and a replay of an earlier purchase still answers from its own rows).
    const first = await c.query("select 1 from material_event where idempotency_key = $1", [lineKey(key, picked[0]!.lineId)]);
    if (!first.rowCount) await requireOrderOpen(c, orderGate, orders[0].project_id);
    // A35: the supplier and pick-up or delivery chosen with the order go in ONE setting row in this transaction, before the first
    // purchase (a bought order keeps its supplier). A value the order already has is no change and writes nothing, so a second Place
    // order for other lines may repeat it. The row's key is derived from the purchase's, and a replay is checked against its hash.
    // A replay of a finished Place order (THIS request's own first event exists) never writes a setting row, whatever the order has become
    // since. A new request on an order that already has purchases is not a replay: since 122 the supplier and mode change until the order is
    // complete, so its choice is written (or refused by the guard), never dropped.
    if (!first.rowCount && expectedHead !== undefined) {
      const head = (await c.query<{ setting_id: string | null }>("select setting_id from material_order_effective(app_company_id(), $1)", [orderId])).rows[0]!.setting_id;
      if (head !== expectedHead) throw new HttpError(409, "stale_revision", "This order's supplier or pick-up or delivery changed since you read it.", { settingId: head });
    }
    if (chosen.supplierId !== null || chosen.fulfilment !== null) {
      const setKey = `ps:${sha({ key, orderId }).slice(0, 48)}`;
      const setSha = settingSha(orderId, chosen);
      const prior = await c.query<{ request_sha256: string }>("select request_sha256 from material_order_setting where idempotency_key = $1", [setKey]);
      if (prior.rows[0]) {
        if (prior.rows[0].request_sha256 !== setSha) throw new HttpError(409, "key_reused", KEY_REUSED);
      } else if (!first.rowCount) {
        const eff = (await c.query<{ supplier_id: string | null; fulfilment: string }>("select supplier_id, fulfilment from material_order_effective(app_company_id(), $1)", [orderId])).rows[0]!;
        const change = {
          supplierId: chosen.supplierId !== null && chosen.supplierId !== eff.supplier_id ? chosen.supplierId : null,
          fulfilment: chosen.fulfilment !== null && chosen.fulfilment !== eff.fulfilment ? chosen.fulfilment : null,
        };
        if (change.supplierId !== null || change.fulfilment !== null) await insertSetting(c, orderId, orders[0].project_id, change, setKey, setSha, req.body);
      }
    }
    const events: unknown[] = [];
    let replayed = true;
    for (const l of picked) {
      const row = byId.get(l.lineId)!;
      if (l.units === null && row.ordered_units === null) {
        throw new HttpError(409, "quantity_unknown", `This line's quantity is not known (${row.quantity_unknown_reason ?? "unknown"}), so nothing is recorded against it.`, { lineId: l.lineId });
      }
      const units = l.units ?? BigInt(row.ordered_units!);
      const r = await recordEvent(c, actor, { lineId: l.lineId, key: lineKey(key, l.lineId), kind: "purchase", units, occurredOn, note: null, jobDocumentId: null, receivedAs: null, paid: l.paid, ref, body: b });
      if (!r.replayed) replayed = false;
      events.push(r.event);
    }
    return { status: replayed ? 200 : 201, body: replayed ? { events, replayed: true } : { events } };
  }));

  // A reorder of units the supplier shorted or cancelled: a new order of source 'reorder' with one line.
  api.post("/material-order-lines/:id/reorder", route("material.manage", async (req, actor, c) => {
    const lineId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const units = unitsIn(b, "units");
    const requestSha256 = sha({ kind: "reorder", lineId, units: units.toString() });
    const { rows: found } = await c.query<{ order_id: string; agreement_id: string; project_id: string }>(
      `select l.order_id, o.agreement_id, o.project_id
         from material_order_line l join material_order o on o.company_id = l.company_id and o.id = l.order_id where l.id = $1`,
      [lineId],
    );
    const orig = found[0];
    if (!orig) throw new HttpError(404, "not_found", "Not found.");
    await lockAgreement(c, orig.agreement_id);
    await lockOrder(c, orig.order_id);
    // What the order has now, read under its lock (a settings change commits before or after this reorder, never between).
    const eff = (await c.query<{ supplier_id: string | null; fulfilment: "pickup" | "delivery" | "undecided" }>("select supplier_id, fulfilment from material_order_effective(app_company_id(), $1)", [orig.order_id])).rows[0]!;
    const prior = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from material_order where idempotency_key = $1", [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { order: await orderResponse(c, actor, prior.rows[0].id), replayed: true } };
    }
    await requireOrderOpen(c, orderGate, orig.project_id);
    const { rows: ls } = await c.query<LineRow & { product_id: string | null; price_event_id: string | null }>(
      `select ${LINE_COLS}, l.product_id, l.price_event_id from material_order_line l where l.id = $1`,
      [lineId],
    );
    const l = ls[0]!;
    if (l.ordered_units === null) throw new HttpError(409, "quantity_unknown", `This line's quantity is not known (${l.quantity_unknown_reason ?? "unknown"}), so it cannot be reordered.`);
    const { rows: events } = await c.query<EventRow>("select e.kind, e.units::text from material_event e where e.line_id = $1", [lineId]);
    const { rows: re } = await c.query<{ n: string }>("select coalesce(sum(ordered_units), 0)::text as n from material_order_line where reorder_of_line_id = $1", [lineId]);
    const f = figuresOf(BigInt(l.ordered_units), events.map((e): MaterialEventInput => ({ kind: e.kind, units: BigInt(e.units) })), BigInt(re[0]!.n));
    // Gates 3: a reorder past the shorted or cancelled units is a warning (migration 366's line guard says the same). Subject the line reordered.
    if (!reorderAllowed(f, units).ok) {
      await requireAcknowledged(
        c,
        { table: "material_order_line", id: lineId, projectId: orig.project_id },
        [{ key: "materials.reorder_exceeds_unfulfilled", text: `A reorder normally covers only the units the supplier shorted or cancelled that nobody has reordered: ${f.reorderable} of ${l.label}, and ${units} are being reordered.`, values: { units: units.toString(), reorderable: f.reorderable.toString() } }],
        req.body,
      );
    }
    const orderId = await insertOrder(c, {
      agreementId: orig.agreement_id,
      projectId: orig.project_id,
      supplierId: eff.supplier_id,
      fulfilment: eff.fulfilment,
      source: "reorder",
      changeVersionId: null,
      key,
      requestSha256,
    });
    await insertLine(c, orderId, {
      key: l.line_key,
      productId: l.product_id,
      sku: l.sku,
      label: l.label,
      unit: l.unit,
      orderedUnits: units,
      quantityUnknownReason: null,
      unitCents: l.unit_cents === null ? null : BigInt(l.unit_cents),
      priceUnknownReason: l.price_unknown_reason,
      priceEventId: l.price_event_id,
      reorderOfLineId: lineId,
    });
    return { status: 201, body: { order: await orderResponse(c, actor, orderId) } };
  }));

  // Supplier invoices, credits and payments on an order. Cost only: no payment or quote row is written.
  api.post("/material-orders/:id/supplier-costs", route("material.manage", async (req, _actor, c) => {
    const orderId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const kind = oneOf(b, "kind", ["supplier_invoice", "supplier_credit", "supplier_payment"] as const);
    const amount = amountIn(b, "amount");
    const invoiceId = uuidIn(b, "invoiceId", true);
    const occurredOn = dayIn(b, "occurredOn");
    const jobDocumentId = uuidIn(b, "jobDocumentId", true);
    if (kind === "supplier_credit" && invoiceId === null) throw new HttpError(400, "invalid", "A supplier credit names its invoice (invoiceId).", { field: "invoiceId" });
    if (kind !== "supplier_credit" && invoiceId !== null) throw new HttpError(400, "invalid", "Only a supplier credit names an invoice.", { field: "invoiceId" });
    const requestSha256 = sha({ kind: "supplier_cost", orderId, costKind: kind, amount: amount.toString(), invoiceId, occurredOn, jobDocumentId });
    const exists = await c.query<{ project_id: string }>("select project_id from material_order where id = $1", [orderId]);
    if (!exists.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const orderProjectId = exists.rows[0].project_id;
    await lockProjectAgreements(c, orderProjectId);
    await lockOrder(c, orderId);
    const cols = "s.id, s.order_id, s.kind, s.amount_cents::text, s.invoice_id, to_char(s.occurred_on, 'YYYY-MM-DD') as occurred_on, s.job_document_id";
    const prior = await c.query<SupplierCostRow & { request_sha256: string }>(`select ${cols}, s.request_sha256 from supplier_cost_event s where s.idempotency_key = $1`, [key]);
    const view = (s: SupplierCostRow) => ({ id: s.id, orderId: s.order_id, kind: s.kind, amount: s.amount_cents, invoiceId: s.invoice_id, occurredOn: s.occurred_on, jobDocumentId: s.job_document_id });
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { supplierCost: view(prior.rows[0]), replayed: true } };
    }
    // While the hold is on an invoice or a payment waits for it (nothing is bought). Once the agreement is cancelled the invoices that
    // exist are still recorded and paid, so they never wait. A credit is not a purchase.
    if (kind !== "supplier_credit") await refuseUnlessOpen(c, orderGate, orderProjectId, ["hold"]);
    if (kind === "supplier_credit") {
      const { rows: inv } = await c.query<{ amount: string; credited: string }>(
        `select i.amount_cents::text as amount,
                (select coalesce(sum(x.amount_cents), 0)::text from supplier_cost_event x where x.invoice_id = i.id and x.kind = 'supplier_credit') as credited
           from supplier_cost_event i where i.id = $1 and i.order_id = $2 and i.kind = 'supplier_invoice'`,
        [invoiceId, orderId],
      );
      if (!inv[0]) throw new HttpError(400, "invalid", "invoiceId names a supplier invoice of this order.", { field: "invoiceId" });
      if (BigInt(inv[0].credited) + amount > BigInt(inv[0].amount)) throw new HttpError(409, "credit_exceeds_invoice", "Credits on an invoice never pass its amount.");
    }
    const { rows } = await c.query<SupplierCostRow>(
      `insert into supplier_cost_event (company_id, order_id, kind, amount_cents, invoice_id, occurred_on, job_document_id, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3::bigint, $4, $5::date, $6, $7, $8)
       returning id, order_id, kind, amount_cents::text, invoice_id, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, job_document_id`,
      [orderId, kind, amount.toString(), invoiceId, occurredOn, jobDocumentId, key, requestSha256],
    );
    return { status: 201, body: { supplierCost: view(rows[0]!) } };
  }));

  // A store receipt's totals on an order (A35b, migration 123). A receipt is the order's job cost: it writes the order's committed cost entry
  // for its total and leaves it the order's only effective committed cost (see below), so the latest receipt counts and
  // nothing counts twice. Supplier invoices, credits and payments write no cost entry. The rebate is an expected figure and never counts.
  api.post("/material-orders/:id/receipts", route("material.manage", async (req, actor, c) => {
    const orderId = idParam(req);
    if (!can(actor, "cost.record")) throw new HttpError(403, "forbidden", "You cannot record costs.");
    const b = obj(req.body);
    const key = idempotency(b);
    const subtotal = amountIn(b, "subtotal");
    const tax = amountOrZeroIn(b, "tax");
    const total = amountIn(b, "total");
    const rebate = b.rebate === undefined || b.rebate === null ? null : amountOrZeroIn(b, "rebate");
    if (subtotal + tax !== total) throw new HttpError(400, "invalid", "The total is the subtotal plus the tax.", { field: "total" });
    const occurredOn = dayIn(b, "occurredOn");
    const jobDocumentId = uuidIn(b, "jobDocumentId", true);
    const requestSha256 = sha({ kind: "material_receipt", orderId, subtotal: subtotal.toString(), tax: tax.toString(), total: total.toString(), rebate: rebate?.toString() ?? null, occurredOn, jobDocumentId });
    const exists = await c.query<{ project_id: string }>("select project_id from material_order where id = $1", [orderId]);
    if (!exists.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const projectId = exists.rows[0].project_id;
    await lockProjectAgreements(c, projectId);
    await lockOrder(c, orderId);
    const view = async (id: string) => {
      const { rows } = await c.query<ReceiptRow>(`select ${RECEIPT_COLS} from material_receipt r where r.id = $1`, [id]);
      return receiptView(rows[0]!);
    };
    const prior = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from material_receipt where idempotency_key = $1", [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { receipt: await view(prior.rows[0].id), replayed: true } };
    }
    // A receipt leaves exactly one effective committed cost for the order, equal to its total, whatever lines the typed entries used (reading
    // 2026-12-10). Every effective committed entry naming the order counts today (entries add up), so the newest is corrected by the receipt's
    // entry (its own line, so the correction matches) and each other one by a known $0 no-charge entry on its own line. A known $0 entry adds nothing, so it is left as it is.
    const { rows: heads } = await c.query<{ id: string; line_key: string; posts_to_project_id: string }>(
      `select e.id, e.line_key, e.posts_to_project_id from cost_entry e
        where e.project_id = $1 and e.material_order_id = $2 and e.state = 'committed' and e.kind = 'material' and e.crew_member_id is null and e.amount_cents is distinct from 0
          and not exists (select 1 from cost_entry n where n.corrects_id = e.id)
        order by e.created_at, e.created_xact, e.id`,
      [projectId, orderId],
    );
    const target = heads.length > 0 ? heads[heads.length - 1]! : null;
    await refuseUnlessOpen(c, orderGate, projectId, target ? ["hold"] : ["hold", "closed"]);
    const entry = await c.query<{ id: string }>(
      `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, material_order_id, kind, corrects_id, note, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, 'committed', $4::bigint, $5, 'material', $6, 'From a receipt', $7, $8) returning id`,
      [projectId, target?.posts_to_project_id ?? projectId, target?.line_key ?? "materials", total.toString(), orderId, target?.id ?? null, "receipt:" + sha256Hex(key), sha({ kind: "receipt_cost_entry", requestSha256 })],
    );
    for (const old of heads.slice(0, -1)) {
      await c.query(
        `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, no_charge_reason, material_order_id, kind, corrects_id, note, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, 'committed', 0, $4, $5, 'material', $6, 'Replaced by a receipt', $7, $8)`,
        [projectId, old.posts_to_project_id, old.line_key, `replaced by the store receipt of ${occurredOn}`, orderId, old.id, "receipt:" + sha256Hex(key + ":" + old.id), sha({ kind: "receipt_replaced_entry", requestSha256, replaces: old.id })],
      );
    }
    const { rows } = await c.query<{ id: string }>(
      `insert into material_receipt (company_id, order_id, subtotal_cents, tax_cents, total_cents, rebate_cents, occurred_on, job_document_id, cost_entry_id, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2::bigint, $3::bigint, $4::bigint, $5::bigint, $6::date, $7, $8, $9, $10) returning id`,
      [orderId, subtotal.toString(), tax.toString(), total.toString(), rebate?.toString() ?? null, occurredOn, jobDocumentId, entry.rows[0]!.id, key, requestSha256],
    );
    return { status: 201, body: { receipt: await view(rows[0]!.id), costEntryId: entry.rows[0]!.id, corrects: target?.id ?? null } };
  }));

  // ---------- suppliers ----------

  const storeRefIn = (body: Record<string, unknown>): string | null | undefined => {
    if (body.storeRef === undefined) return undefined;
    if (body.storeRef === null) return null;
    const v = optionalText(body, "storeRef", 40);
    if (v === undefined) return null;
    return v;
  };
  /**
   * Menards East (store 3192, with or without spaces or leading zeros) is normally not used for orders (MAT-4, A3). Gates 3: a warning, not a refusal
   * ('materials.store_3192'; migration 367's supplier guard says the same). The subject is the supplier ('supplier', its id), or on a create the
   * request's idempotency key.
   */
  const store3192 = (storeRef: string | null | undefined): AckWarning[] =>
    typeof storeRef === "string" && storeRef.trim().replace(/^0+/, "") === "3192"
      ? [{ key: "materials.store_3192", text: "Store 3192 is normally not used for orders (A3).", values: { storeRef: storeRef.trim() } }]
      : [];
  const optionalField = (body: Record<string, unknown>, key: string, max: number): string | null | undefined =>
    body[key] === undefined ? undefined : body[key] === null ? null : (optionalText(body, key, max) ?? null);

  api.get("/suppliers", route("purchase.read", async (_req, _actor, c) => {
    const { rows } = await c.query<SupplierRow>(`select ${SUPPLIER_COLS} from supplier s order by s.name, s.id`);
    return { body: { suppliers: rows.map(supplierView) } };
  }));

  api.post("/suppliers", route("material.manage", async (req, _actor, c) => {
    const b = obj(req.body);
    const key = idempotency(b);
    const name = text(b, "name", 200);
    const kind = oneOf(b, "kind", ["menards", "local", "other"] as const);
    const fields = {
      storeRef: storeRefIn(b) ?? null,
      phone: optionalField(b, "phone", 40) ?? null,
      email: optionalField(b, "email", 200) ?? null,
      addressLine: optionalField(b, "addressLine", 300) ?? null,
      note: optionalField(b, "note", 500) ?? null,
    };
    if (b.active !== undefined && typeof b.active !== "boolean") throw new HttpError(400, "invalid", "active is true or false.");
    const active = b.active !== false;
    const requestSha256 = sha({ kind: "supplier", name, supplierKind: kind, ...fields, active });
    const prior = await c.query<SupplierRow & { request_sha256: string }>(`select ${SUPPLIER_COLS}, s.request_sha256 from supplier s where s.idempotency_key = $1`, [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { supplier: supplierView(prior.rows[0]), replayed: true } };
    }
    await requireAcknowledged(c, { table: "supplier", id: keySubjectId(key), projectId: null }, store3192(fields.storeRef), b);
    const { rows } = await c.query<SupplierRow>(
      `insert into supplier (company_id, name, kind, store_ref, phone, email, address_line, note, active, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       returning ${SUPPLIER_COLS.replace(/s\./g, "")}`,
      [name, kind, fields.storeRef, fields.phone, fields.email, fields.addressLine, fields.note, active, key, requestSha256],
    );
    return { status: 201, body: { supplier: supplierView(rows[0]!) } };
  }));

  api.patch("/suppliers/:id", route("material.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const rev = revision(b);
    const sets: string[] = [];
    const params: unknown[] = [];
    const set = (column: string, value: unknown) => {
      params.push(value);
      sets.push(`${column} = $${params.length}`);
    };
    if (b.name !== undefined) set("name", text(b, "name", 200));
    if (b.kind !== undefined) set("kind", oneOf(b, "kind", ["menards", "local", "other"] as const));
    const store = storeRefIn(b);
    if (store !== undefined) set("store_ref", store);
    await requireAcknowledged(c, { table: "supplier", id, projectId: null }, store3192(store), b);
    for (const [field, column, max] of [["phone", "phone", 40], ["email", "email", 200], ["addressLine", "address_line", 300], ["note", "note", 500]] as const) {
      const v = optionalField(b, field, max);
      if (v !== undefined) set(column, v);
    }
    if (b.active !== undefined) {
      if (typeof b.active !== "boolean") throw new HttpError(400, "invalid", "active is true or false.");
      set("active", b.active);
    }
    if (sets.length === 0) throw new HttpError(400, "invalid", "Nothing to change.");
    params.push(id, rev);
    const { rows } = await c.query<SupplierRow>(
      `update supplier set ${sets.join(", ")} where id = $${params.length - 1} and revision = $${params.length} returning ${SUPPLIER_COLS.replace(/s\./g, "")}`,
      params,
    );
    if (!rows[0]) return staleOrMissing(c, "supplier", id);
    return { body: { supplier: supplierView(rows[0]) } };
  }));

  // ---------- cost entries ----------

  api.post("/projects/:id/cost-entries", route("cost.record", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    const key = idempotency(b);
    const lineKey = text(b, "lineKey", 100);
    // Commission is a share of the profit and is no cost line (W51); the permit fee is the permit record's cost line (W46), counted once.
    if (isCommissionLineKey(lineKey)) throw new HttpError(400, "invalid", "Commission is not a cost line: it is taken from the profit.", { field: "lineKey" });
    if (lineKey.trim().toLowerCase() === PERMIT_FEE_LINE_KEY) throw new HttpError(400, "invalid", "The permit fee is entered on the permit record, not as a cost entry.", { field: "lineKey" });
    const state = oneOf(b, "state", COST_STATES);
    const hasAmount = b.amount !== undefined && b.amount !== null;
    const hasReason = b.unknownReason !== undefined && b.unknownReason !== null;
    const hasNoCharge = b.noChargeReason !== undefined && b.noChargeReason !== null;
    if ([hasAmount, hasReason, hasNoCharge].filter(Boolean).length !== 1) {
      throw new HttpError(400, "invalid", "Give exactly one of amount (dollars), unknownReason and noChargeReason (a known $0, with its reason).");
    }
    const noChargeReason = hasNoCharge ? text(b, "noChargeReason", 200) : null;
    // A known $0 is typed as "no charge" with its reason; a typed zero is known, unlike an unknown.
    const amount = hasAmount ? amountIn(b, "amount") : noChargeReason !== null ? 0n : null;
    const unknownReason = hasReason ? text(b, "unknownReason", 200) : null;
    // A correction names the entry it replaces: same project, line, state, crew member and order. Entries otherwise add up.
    const correctsId = uuidIn(b, "correctsId", true);
    const crewMemberId = uuidIn(b, "crewMemberId", true);
    const materialOrderId = uuidIn(b, "materialOrderId", true);
    // 'material' for a purchase of material (an entry that names an order is always material); 'other' for labor, dump, restocking.
    const costKind = b.kind === undefined || b.kind === null ? (materialOrderId !== null ? "material" : "other") : oneOf(b, "kind", ["material", "other"] as const);
    if (materialOrderId !== null && costKind !== "material") throw new HttpError(400, "invalid", "A cost that names a material order is a material cost.", { field: "kind" });
    const paidReference = optionalText(b, "paidReference", 200) ?? null;
    if (paidReference !== null && state !== "paid") throw new HttpError(400, "invalid", "A payment reference goes only with the paid state.", { field: "paidReference" });
    const note = optionalText(b, "note", 500) ?? null;
    const postsTo = uuidIn(b, "postsToProjectId", true) ?? project.id;
    const requestSha256 = sha({ kind: "cost_entry", projectId: project.id, lineKey, state, amount: amount?.toString() ?? null, unknownReason, noChargeReason, crewMemberId, materialOrderId, costKind, correctsId, paidReference, note, postsTo });
    const prior = await c.query<CostEntryRow>(`select ${ENTRY_COLS} from cost_entry e where e.idempotency_key = $1`, [key]);
    if (prior.rows[0]) {
      if (prior.rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { costEntry: entryView(prior.rows[0]), replayed: true } };
    }
    if (materialOrderId !== null) {
      const own = await c.query("select 1 from material_order where id = $1 and project_id = $2", [materialOrderId, project.id]);
      if (!own.rowCount) throw new HttpError(404, "not_found", "That material order is not on this project.");
    }
    // The hold refuses a NEW material cost, with or without an order named, and never a cost of another kind (labor, dump, permit,
    // restocking). While the hold is on every material entry past the estimate waits; on a cancelled agreement (or none, as on a
    // callback) a new material commitment is refused, and an invoice, a payment or a correction of a cost that exists is recorded.
    // The guard in 030 says the same.
    if (costKind === "material" && state !== "estimated") {
      await refuseUnlessOpen(c, orderGate, project.id, state === "committed" && correctsId === null ? ["hold", "closed"] : ["hold"]);
    }
    if (correctsId !== null) {
      const { rows: target } = await c.query<{ project_id: string; line_key: string; state: string; crew_member_id: string | null; material_order_id: string | null; kind: string }>(
        "select project_id, line_key, state, crew_member_id, material_order_id, kind from cost_entry where id = $1",
        [correctsId],
      );
      const t = target[0];
      if (!t || t.project_id !== project.id) throw new HttpError(404, "not_found", "That cost entry is not on this project.");
      if (t.line_key !== lineKey || t.state !== state || t.crew_member_id !== crewMemberId || t.material_order_id !== materialOrderId || t.kind !== costKind) {
        throw new HttpError(409, "corrects_mismatch", "A correction names an entry of the same project, line, state, crew member and order.");
      }
      const done = await c.query("select 1 from cost_entry where corrects_id = $1", [correctsId]);
      if (done.rowCount) throw new HttpError(409, "already_corrected", "That entry is already corrected: correct the correction.");
    }
    try {
      const { rows } = await c.query<CostEntryRow>(
        `insert into cost_entry (company_id, project_id, posts_to_project_id, line_key, state, amount_cents, unknown_reason, no_charge_reason, crew_member_id,
                                 material_order_id, kind, corrects_id, paid_reference, note, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, $4, $5::bigint, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         returning ${ENTRY_COLS.replace(/e\./g, "")}`,
        [project.id, postsTo, lineKey, state, amount?.toString() ?? null, unknownReason, noChargeReason, crewMemberId, materialOrderId, costKind, correctsId, paidReference, note, key, requestSha256],
      );
      return { status: 201, body: { costEntry: entryView(rows[0]!) } };
    } catch (error) {
      // The guard says posts_to_not_allowed as a check violation; the route answers it as the conflict it is.
      if ((error as { code?: string }).code === "23514" && /^posts_to_not_allowed/.test(String((error as Error).message))) {
        throw new HttpError(409, "posts_to_not_allowed", "A cost posts to its own project, or to the original job of a callback.");
      }
      throw error;
    }
  }));

  // ---------- the pick list: quantities only, from the stored lines, never stored ----------

  const bytesRoute =
    (action: Action, read: (req: Request, c: pg.PoolClient) => Promise<{ bytes: Uint8Array | Buffer; type: string; name: string }>) =>
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = authorize(await resolveActor(auth, db, headersOf(req)), action);
        const out = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, (c) => read(req, c));
        const bytes = Buffer.from(out.bytes);
        res.status(200);
        res.setHeader("content-type", out.type);
        res.setHeader("content-length", String(bytes.length));
        res.setHeader("content-disposition", `inline; filename="${out.name}"`);
        res.setHeader("cache-control", "private, no-store");
        res.setHeader("x-content-type-options", "nosniff");
        res.end(bytes);
      } catch (error) {
        next(error);
      }
    };

  const pickListOf = (req: Request, c: pg.PoolClient) => pickListOfOrder(c, idParam(req));

  api.get("/material-orders/:id/pick-list.pdf", bytesRoute("material.read", async (req, c) => ({ bytes: renderPickListPdf(await pickListOf(req, c), (await orderIsSample(c, idParam(req))) ? SAMPLE_PRICES_NOTE : undefined), type: "application/pdf", name: "pick-list.pdf" })));
  api.get("/material-orders/:id/pick-list.csv", bytesRoute("material.read", async (req, c) => ({
    bytes: Buffer.from(pickListCsv(await pickListOf(req, c)), "utf8"),
    type: "text/csv; charset=utf-8",
    name: "pick-list.csv",
  })));
}
