// What the Materials page's controls send (A35a, P3): the typed text read into the server's own fields, the request bodies, the writes in their
// order, and what each refusal says. Pure where it can be (the bodies, the day and price readers, the split of units over lines) so the tests
// can read them; the senders take `fetch` as an argument. No money is worked out here except a line's units times its own price, through the
// domain's `lineExtension`, on bigint cents. A value that was not typed is left out of the request, never sent as zero.
import { dollars, extensionsSoFar, formatDollars, known, lineExtension, unknown } from "@rooftec/domain";

import { type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import { newKey } from "../../../lib/api";
import { sha256Hex } from "../overview/data";
import type { Figures, LineView, ScheduleEntry } from "./data";
import type { FileSlot } from "./ui";
import { t, tp } from "./words";

export type Fetch = typeof fetch;
export type Done<T = unknown> =
  | { ok: true; body: T }
  | { ok: false; status: number; code: string; message: string; details?: Record<string, unknown> };

async function send<T>(f: Fetch, method: string, path: string, init: { json?: unknown; bytes?: BodyInit; headers?: Record<string, string> } = {}): Promise<Done<T>> {
  let res: Response;
  try {
    res = await f(path, {
      method,
      credentials: "same-origin",
      headers: { accept: "application/json", ...(init.json !== undefined ? { "content-type": "application/json" } : {}), ...init.headers },
      body: init.bytes ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
    });
  } catch {
    return { ok: false, status: 0, code: "offline", message: t("Nothing was saved. There is no connection.") };
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text };
  }
  if (!res.ok) return { ok: false, status: res.status, code: String(body?.error ?? body?.code ?? "error"), message: String(body?.message ?? `Request failed (${res.status}).`), details: body?.details };
  return { ok: true, body: body as T };
}

// ---------- warnings that never stop a write (Gates 3; docs/spec/acknowledge.md) ----------

/** The writes whose refusals became warnings: the order's events, reorders, settings and purchase, a change-order order, and a supplier. */
const ACK_PATH = /^\/api\/(material-order-lines\/[^/]+\/(events|reorder)|material-orders\/[^/]+\/(settings|purchase)|projects\/[^/]+\/material-orders|suppliers(\/[^/]+)?)$/;

/**
 * The same request with the fingerprints the person acknowledged in its JSON body (`acknowledge`). Only the writes above carry them, and the body
 * the key was minted from is unchanged, so a resend after a part landed replays that part (the server finds its key) and writes the rest.
 */
export function withAcknowledgement(path: string, init: RequestInit | undefined, fingerprints: readonly string[]): RequestInit | undefined {
  if (fingerprints.length === 0 || !init || typeof init.body !== "string" || !ACK_PATH.test(path)) return init;
  try {
    const body = JSON.parse(init.body) as unknown;
    if (body && typeof body === "object" && !Array.isArray(body)) return { ...init, body: JSON.stringify(withAcknowledged(body as Record<string, unknown>, fingerprints)) };
  } catch {
    // not JSON: sent as it is
  }
  return init;
}

/** The warnings of an "acknowledge_required" answer's body, or null. */
export function warningsOf(status: number, body: unknown): WarningView[] | null {
  const b = body as { error?: unknown; warnings?: unknown } | null;
  return status === 409 && b?.error === "acknowledge_required" && Array.isArray(b.warnings) ? (b.warnings as WarningView[]) : null;
}

// ---------- one key per intent ----------

/** A request's identity: the same typed values keep their key (a retry replays), changed values get a new one (the server refuses a changed body under an old key). */
export type KeyBook = Map<string, { sig: string; key: string }>;
export function keyFor(book: KeyBook, intent: string, body: unknown, mint: () => string = newKey): string {
  const sig = JSON.stringify(body);
  const had = book.get(intent);
  if (had && had.sig === sig) return had.key;
  const key = mint();
  book.set(intent, { sig, key });
  return key;
}

// ---------- typed days and prices ----------

const MONTH = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const real = (y: number, m: number, d: number): string | null => {
  const at = new Date(Date.UTC(y, m - 1, d));
  if (at.getUTCFullYear() !== y || at.getUTCMonth() !== m - 1 || at.getUTCDate() !== d) return null;
  return at.toISOString().slice(0, 10);
};

/** A typed day as YYYY-MM-DD: "2026-12-18", "Dec 18", "Fri Dec 18" or "December 18, 2027" (a day with no year is this year's). Null when it is no day. */
export function parseDay(text: string, today: string): string | null {
  const s = text.trim().replace(/\s+/g, " ");
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return real(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(?:[A-Za-z]{3,9},?\s+)?([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?$/.exec(s);
  if (!m) return null;
  const mo = MONTH.indexOf(m[1]!.slice(0, 3).toLowerCase());
  if (mo < 0) return null;
  const year = Number(today.slice(0, 4));
  const day = real(m[3] ? Number(m[3]) : year, mo + 1, Number(m[2]));
  // No year: this year's, and the next year's when that day is long past ("Jan 5" typed in December). A day a little past stays past, so the sheet says so.
  if (day !== null && !m[3] && (Date.parse(today) - Date.parse(day)) / 86_400_000 > 90) return real(year + 1, mo + 1, Number(m[2]));
  return day;
}

/** The price paid per unit as typed to the server's plain dollar text, or why not (above zero; empty is not entered). */
export const priceText = (raw: string) => amountText(raw, false);

/**
 * An amount as typed ("1,250.00", "$12.5") to the server's plain dollar text, or why not. Empty is left out (not entered), never zero. Zero is
 * refused unless `zero` allows it (a receipt's tax or rebate may be $0.00; a price, an invoice or a total may not).
 */
export function amountText(raw: string, zero = false): { ok: true; value: string | null } | { ok: false; err: string } {
  const s = raw.trim().replace(/^\$/, "").replace(/\s/g, "");
  if (s === "") return { ok: true, value: null };
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s) || /^\d+,\d{1,2}$/.test(s)) return { ok: false, err: t("Use a point for cents, like 9,400.00.") };
  const m = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return { ok: false, err: t("Enter an amount like 12.50.") };
  const whole = m[1]!.replace(/,/g, "").replace(/^0+(?=\d)/, "");
  if (whole.length > 10) return { ok: false, err: t("Enter an amount like 12.50.") };
  const value = whole + (m[2] ? "." + m[2] : "");
  return !zero && /^0(\.0+)?$/.test(value) ? { ok: false, err: t("Enter an amount above zero.") } : { ok: true, value };
}

/** A line's price paid times its units, in cents (or null: either is unknown), through the domain's helper. */
export function lineCents(price: string | null, units: bigint | null): bigint | null {
  const e = lineExtension(price === null ? unknown("not entered") : known(dollars(price)), units);
  return e.known ? e.value : null;
}

/** The total a Place order sheet shows: the domain's sum over the lines (units x the price paid), whole only when every line is known, else what is known so far. */
export function placeTotal(rows: ReadonlyArray<{ units: bigint | null; price: string | null }>): { total: bigint | null; sofar: bigint } {
  const r = extensionsSoFar(rows.map((x) => ({ unit: x.price === null ? unknown("not entered") : known(dollars(x.price)), qty: x.units })));
  return { total: r.total.known ? r.total.value : null, sofar: r.soFar };
}
export const centsText = (c: bigint): string => "$" + formatDollars(c).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

// ---------- units over lines ----------

/**
 * Split `units` over the lines of a folded row by what each can take (`room`), root first. Units past what the lines can take go on the first line
 * with a known quantity: the server warns about a count past the order, the person acknowledges, and it is recorded (Gates 3). Null only when
 * the row has no line with a known quantity.
 */
export function allocate(members: readonly LineView[], units: bigint, room: (f: Figures) => string): Array<{ lineId: string; units: bigint }> | null {
  let left = units;
  const out: Array<{ lineId: string; units: bigint }> = [];
  for (const m of members) {
    if (left <= 0n) break;
    if (!m.fulfilment.known) continue;
    const can = BigInt(room(m.fulfilment.value));
    const take = can < left ? can : left;
    if (take > 0n) {
      out.push({ lineId: m.id, units: take });
      left -= take;
    }
  }
  if (left > 0n) {
    const first = members.find((m) => m.fulfilment.known);
    if (!first) return null;
    const at = out.find((o) => o.lineId === first.id);
    if (at) at.units += left;
    else out.unshift({ lineId: first.id, units: left });
  }
  return out.length > 0 ? out : null;
}

// ---------- request bodies ----------

export interface Head {
  id: string;
  startsOn: string;
  endsOn: string;
  status: ScheduleEntry["status"];
  crewMemberId?: string | null;
}
export const headOf = (e: ScheduleEntry | null): Head | null => (e ? { id: e.id, startsOn: e.startsOn, endsOn: e.endsOn, status: e.status, crewMemberId: e.crewMemberId } : null);

/** The schedule route's body (server/production.ts): the head read, the dates, and a reason only for a move (a first entry or the same dates have none). */
export function scheduleBody(i: { key: string; kind: "delivery" | "install"; head: Head | null; startsOn: string; endsOn: string; status: "tentative" | "confirmed"; reason?: string | null; note?: string | null; documentId?: string | null; moveGroup?: string | null }) {
  const moved = i.head !== null && (i.startsOn !== i.head.startsOn || i.endsOn !== i.head.endsOn || i.head.status === "cancelled");
  return {
    idempotencyKey: i.key,
    kind: i.kind,
    expectedHeadEntryId: i.head?.id ?? null,
    startsOn: i.startsOn,
    endsOn: i.endsOn,
    status: i.status,
    crewMemberId: i.head?.crewMemberId ?? null,
    ...(moved && i.reason ? { rescheduleReason: i.reason } : {}),
    ...(i.moveGroup ? { moveGroup: i.moveGroup } : {}),
    ...(i.status === "confirmed" ? { confirmationNote: i.note ?? "", ...(i.documentId ? { confirmationDocumentId: i.documentId } : {}) } : {}),
  };
}

/** Confirm: the same dates and crew, status confirmed, how it was confirmed, and the file when one was given. */
export const confirmBody = (key: string, head: Head, note: string, documentId: string | null) =>
  scheduleBody({ key, kind: "delivery", head, startsOn: head.startsOn, endsOn: head.endsOn, status: "confirmed", note, documentId });

/** The first day (from Place order) when no entry exists. With a head the body names it and carries no reason: Move delivery adds the person's reason (moveBody). */
export const dayBody = (key: string, head: Head | null, day: string) => {
  const span = head ? Math.round((Date.parse(head.endsOn) - Date.parse(head.startsOn)) / 86_400_000) : 0;
  const end = new Date(Date.parse(day + "T00:00:00Z") + span * 86_400_000).toISOString().slice(0, 10);
  return scheduleBody({ key, kind: "delivery", head, startsOn: day, endsOn: end, status: "tentative" });
};

/** Move delivery: new day, tentative (a move clears a confirmation), the reason named. */
export const moveBody = (key: string, head: Head | null, day: string, reason: string) => {
  const b = dayBody(key, head, day);
  return head ? { ...b, rescheduleReason: reason } : b;
};

/** "Together": the install entry moves by the same number of days as the delivery, and both name one move group. Two bodies, install first. */
export function togetherBodies(i: { keyDelivery: string; keyInstall: string; delivery: Head | null; install: Head; day: string; reason: string; group: string }) {
  const shift = Math.round((Date.parse(i.day + "T00:00:00Z") - Date.parse((i.delivery ?? i.install).startsOn + "T00:00:00Z")) / 86_400_000);
  const add = (d: string) => new Date(Date.parse(d + "T00:00:00Z") + shift * 86_400_000).toISOString().slice(0, 10);
  return [
    scheduleBody({ key: i.keyInstall, kind: "install", head: i.install, startsOn: add(i.install.startsOn), endsOn: add(i.install.endsOn), status: "tentative", reason: i.reason, moveGroup: i.group }),
    scheduleBody({ key: i.keyDelivery, kind: "delivery", head: i.delivery, startsOn: i.day, endsOn: i.day, status: "tentative", reason: i.reason, moveGroup: i.group }),
  ];
}

export interface PlaceInput {
  key: string;
  dayKey: string;
  today: string;
  reference: string;
  supplierId: string | null;
  fulfilment: "pickup" | "delivery" | null;
  expectedSettingId: string | null;
  /** The lines to purchase: only lines whose quantity is known. A price left empty is not sent (not entered). */
  lines: ReadonlyArray<{ lineId: string; price: string | null }>;
  day: string;
  head: Head | null;
}

export const purchaseBody = (i: PlaceInput) => ({
  idempotencyKey: i.key,
  occurredOn: i.today,
  reference: i.reference,
  ...(i.supplierId ? { supplierId: i.supplierId } : {}),
  ...(i.fulfilment ? { fulfilment: i.fulfilment } : {}),
  expectedSettingId: i.expectedSettingId,
  lines: i.lines.map((l) => ({ lineId: l.lineId, ...(l.price !== null ? { paidUnitPrice: l.price } : {}) })),
});

// ---------- what a refusal says ----------

export interface Refusal {
  text: string;
  /** The order or the schedule moved under the person: the sheet offers to reload. */
  stale: boolean;
  status: number;
}
export function refusal(d: Extract<Done, { ok: false }>): Refusal {
  const stale = d.code === "stale_revision" || d.code === "schedule_moved" || d.code === "credit_exceeds_invoice";
  const text =
    d.code === "order_hold" ? t("Orders are still held. Nothing was recorded.")
    : d.code === "stale_revision" ? t("The supplier or pickup or delivery of this order changed since you opened it. Nothing was saved.")
    : d.code === "schedule_moved" ? t("The delivery day changed since you opened this. Nothing was saved.")
    : d.code === "credit_exceeds_invoice" ? t("Credits on this invoice would pass its amount. Nothing was recorded.")
    : d.code === "key_reused" ? t("This request was already sent with other values. Close the sheet and try again.")
    : d.message;
  return { text, stale, status: d.status };
}

// ---------- the writes ----------

export type PlaceResult =
  | { ok: false; refusal: Refusal }
  | { ok: true; day: "saved" | "none" | { failed: string } };

/** Place order: the purchase first, then the delivery day. A purchase is never taken back: when the day fails the purchase stands and the page says so. */
export async function placeOrder(f: Fetch, ctx: { orderId: string; jobId: string }, i: PlaceInput): Promise<PlaceResult> {
  const bought = await send(f, "POST", `/api/material-orders/${ctx.orderId}/purchase`, { json: purchaseBody(i) });
  if (!bought.ok) return { ok: false, refusal: refusal(bought) };
  if (!i.day) return { ok: true, day: "none" };
  // The day is written only as a first entry. A day that already exists is a person's record: the same day needs no write, and another day or a
  // cancelled one is a move that names a reason the person gives (the guard refuses a move with none), so Move delivery does it, not this write.
  if (i.head && i.head.status !== "cancelled") {
    return { ok: true, day: i.head.startsOn === i.day ? "saved" : { failed: tp("The delivery day {1} is already saved. Use Move delivery to change it.", i.head.startsOn) } };
  }
  if (i.head) return { ok: true, day: { failed: t("The delivery day was cancelled. Use Move delivery to set a new one, with its reason.") } };
  const day = await send(f, "POST", `/api/projects/${ctx.jobId}/schedule-entries`, { json: dayBody(i.dayKey, i.head, i.day) });
  return { ok: true, day: day.ok ? "saved" : { failed: refusal(day).text } };
}

export const writeSchedule = (f: Fetch, jobId: string, body: unknown) => send(f, "POST", `/api/projects/${jobId}/schedule-entries`, { json: body });
export const writeSetting = (f: Fetch, orderId: string, body: { idempotencyKey: string; supplierId?: string; fulfilment?: string; expectedSettingId: string | null }) =>
  send(f, "POST", `/api/material-orders/${orderId}/settings`, { json: body });
export const writeEvent = (f: Fetch, lineId: string, body: Record<string, unknown>) => send(f, "POST", `/api/material-order-lines/${lineId}/events`, { json: body });
export const writeReorder = (f: Fetch, lineId: string, body: { idempotencyKey: string; units: string }) => send(f, "POST", `/api/material-order-lines/${lineId}/reorder`, { json: body });
export const writeSupplier = (f: Fetch, body: Record<string, unknown>) => send(f, "POST", "/api/suppliers", { json: body });

// ---------- Costs: receipt totals and supplier costs (A35b) ----------

/** POST /material-orders/:id/receipts (server/materials.ts): the three amounts as plain dollars, the rebate only when typed, the day. */
export const receiptBody = (i: { key: string; subtotal: string; tax: string; total: string; rebate: string | null; occurredOn: string }) => ({
  idempotencyKey: i.key, subtotal: i.subtotal, tax: i.tax, total: i.total, ...(i.rebate !== null ? { rebate: i.rebate } : {}), occurredOn: i.occurredOn,
});
/** POST /material-orders/:id/supplier-costs: the kind, the amount, the day, and for a credit the invoice it names (no other kind names one). */
export const supplierCostBody = (i: { key: string; kind: "supplier_invoice" | "supplier_credit" | "supplier_payment"; amount: string; occurredOn: string; invoiceId?: string | null }) => ({
  idempotencyKey: i.key, kind: i.kind, amount: i.amount, occurredOn: i.occurredOn, ...(i.kind === "supplier_credit" && i.invoiceId ? { invoiceId: i.invoiceId } : {}),
});
export const writeReceipt = (f: Fetch, orderId: string, body: unknown) => send(f, "POST", `/api/material-orders/${orderId}/receipts`, { json: body });
export const writeSupplierCost = (f: Fetch, orderId: string, body: unknown) => send(f, "POST", `/api/material-orders/${orderId}/supplier-costs`, { json: body });

const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png"];
export interface PickedFile {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}
/** What is wrong with a chosen file, or "". */
export function fileProblem(file: { name: string; type: string; size: number }): string {
  const ok = DOC_TYPES.includes(file.type) || /\.(pdf|jpe?g|png)$/i.test(file.name);
  return !ok ? t("This file is not a PDF or photo.") : file.size > 50 * 1048576 ? t("Larger than 50 MB.") : "";
}
/**
 * Why a chosen file is not taken, by role and slot, or "". The route refuses the General contractor the delivery photo (403), on Confirm
 * delivery and on Record delivery alike, so the page says so when he picks one rather than dropping it (A35b).
 */
export function fileRefusal(role: string, slot: FileSlot): string {
  if (role !== "general_contractor") return "";
  if (slot === "confirm") return t("Only the Owner or an Admin attaches this file. Confirm without it.");
  if (slot === "drop") return t("Only the Owner or an Admin attaches a photo. Record the delivery without it.");
  return t("Only the Owner or an Admin attaches a photo. Record it without one.");
}
export const sizeText = (n: number): string => (n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");

/** The kinds of job file this page files. All three are the Owner's and an Admin's: the route refuses the General contractor (403), so the page sends him none. */
export type JobFileKind = "delivery_photo" | "return_photo" | "receipt";

/** File a photo or file on the job by its kind (the delivery photo unless said). The key follows the file, so a retry finds the same document. */
export async function uploadDeliveryPhoto(f: Fetch, jobId: string, file: PickedFile, key: string, kind: JobFileKind = "delivery_photo"): Promise<Done<{ document: { id: string } }>> {
  const bytes = await file.arrayBuffer();
  const type = DOC_TYPES.includes(file.type) ? file.type : /\.pdf$/i.test(file.name) ? "application/pdf" : /\.png$/i.test(file.name) ? "image/png" : "image/jpeg";
  return send(f, "POST", `/api/projects/${jobId}/job-documents`, {
    bytes,
    headers: { "content-type": type, "x-rooftec-kind": kind, "x-rooftec-file-name": encodeURIComponent(file.name), "x-rooftec-sha256": await sha256Hex(bytes), "x-rooftec-idempotency-key": key },
  });
}
