// The Pricebook page's writes (A43b): the calls that change a price, a flag, a product or a rate, as functions of an injected `fetch` so the tests run them without a
// network. Each one first asks the gate: the server's own `may` for that write (decision 1: the client never branches on a role), and never while the Owner is viewing as
// someone else; a refused write sends nothing. Every POST carries a fresh body `key` (decision 6: the caller makes one per press, so a retry is one event). A 409 is told by
// its code and never read as a success. Money goes through the domain's exact parser: "42.50" is what the routes take, an empty field never posts 0 (decision 5).
import { dollars, formatDollars } from "@rooftec/domain";

import type { WarningView } from "../../lib/acknowledge";
import type { BookMay } from "./data";
import { t } from "./words";

export type Fetch = typeof fetch;
export type Done<T = unknown> =
  | { ok: true; body: T }
  | { ok: false; status: number; code: string; message: string; warnings?: WarningView[] };

/** Who is asking: the book's `may` (or a rate line's), and whether the Owner is viewing as another person. */
export interface Gate {
  book: BookMay | undefined;
  viewing: boolean;
}
export type Flag = keyof BookMay;
export const allowed = (g: Gate, flag: Flag): boolean => !g.viewing && g.book?.[flag] === true;

const refuse = (message: string, code = "invalid", status = 400): Done<never> => ({ ok: false, status, code, message });
const denied = (g: Gate): Done<never> =>
  g.viewing ? refuse(t("Nothing is changed while you view as someone else."), "viewing", 403) : refuse(t("Your role does not allow this."), "forbidden", 403);

async function send<T>(f: Fetch, method: string, path: string, json?: unknown, raw?: { body: ArrayBuffer; headers: Record<string, string> }): Promise<Done<T>> {
  let res: Response;
  try {
    res = await f(path, {
      method,
      credentials: "same-origin",
      headers: raw ? { accept: "application/json", ...raw.headers } : { accept: "application/json", ...(json !== undefined ? { "content-type": "application/json" } : {}) },
      body: raw ? raw.body : json === undefined ? undefined : JSON.stringify(json),
    });
  } catch {
    return refuse(t("Nothing was saved. There is no connection."), "offline", 0);
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text };
  }
  if (!res.ok) {
    const warnings = res.status === 409 && body?.error === "acknowledge_required" && Array.isArray(body.warnings) ? (body.warnings as WarningView[]) : null;
    return { ok: false, status: res.status, code: String(body?.error ?? body?.code ?? "error"), message: String(body?.message ?? `Request failed (${res.status}).`), ...(warnings ? { warnings } : {}) };
  }
  return { ok: true, body: body as T };
}

/** A POST of a file's own bytes (the price import): the headers carry the file's name and fingerprint. */
export const sendRaw = <T>(f: Fetch, path: string, body: ArrayBuffer, headers: Record<string, string>): Promise<Done<T>> => send<T>(f, "POST", path, undefined, { body, headers });

/** The dollars text a route takes ("42.50"), from what was typed ("$42.5", "1,042"); null for an empty, zero, negative or over-precise entry. Never 0.
 * What is accepted: an optional "$", then digits or digits grouped by commas in threes ("1,042", never "1,5"), then an optional ".", one or two digits; spaces only around it ("4 2" is refused). */
export function dollarsOf(raw: string): string | null {
  const m = /^\$?(\d+|\d{1,3}(?:,\d{3})+)(\.\d{1,2})?$/.exec(raw.trim());
  if (!m) return null;
  const v = dollars(`${m[1]!.replace(/,/g, "")}${m[2] ?? ""}`); // packages/domain parseScaled(text, 2): exact, never a float
  return v > 0n ? formatDollars(v) : null;
}

/** A pitch's text ("7", "7.5", "7.00"), for the two pitch lines (LAB-2, LAB-4): a plain decimal, digits with up to two decimals, no "$" and no comma. Null for anything else and for 0.
 * The two decimals are the routes' own scale for a rate value; the returned text is the same shape dollarsOf gives ("7.00"). */
export function pitchOf(raw: string): string | null {
  const m = /^(\d+)(\.\d{1,2})?$/.exec(raw.trim());
  if (!m) return null;
  const v = dollars(`${m[1]}${m[2] ?? ""}`);
  return v > 0n ? formatDollars(v) : null;
}

/** The refusal a 409's code names (decision 6). The caller shows it as the sheet's alert; a code not named here shows the server's own sentence. */
export function refusalText(r: Extract<Done, { ok: false }>): string {
  if (r.status !== 409) return r.message;
  switch (r.code) {
    case "key_reused": return t("This press was already sent for a different request. Close this sheet and try again.");
    case "duplicate": return r.message;
    case "no_price": return t("This product has no price to restore: it already reads unknown.");
    case "no_custom": return t("This rate has no custom price to restore.");
    case "signed_wins": return t("This line is on the signed list; a typed value fills only a line the list leaves unset.");
    case "fingerprint_mismatch": return t("This file is not the one that was previewed. Choose it again.");
    default: return r.message;
  }
}
/** The record changed since it was read (the stale banner). Any other 409 is a refusal. */
export const isStale = (r: Done): boolean => !r.ok && r.status === 409 && r.code === "stale_revision";

const enc = encodeURIComponent;

export function enterPrice(f: Fetch, g: Gate, a: { id: string; price: string; source: string; observedAt?: string; key: string }): Promise<Done> | Done {
  if (!allowed(g, "setPrice")) return denied(g);
  const price = dollarsOf(a.price);
  if (price === null) return refuse(t("Enter the price in dollars and cents."));
  return send(f, "POST", `/api/pricebook/products/${enc(a.id)}/prices`, { key: a.key, price, source: a.source, ...(a.observedAt ? { observedAt: a.observedAt } : {}) });
}
export function flagProduct(f: Fetch, g: Gate, a: { id: string; kind: "stale" | "unavailable"; reason: string; key: string }): Promise<Done> | Done {
  if (!allowed(g, "flag")) return denied(g);
  if (!a.reason.trim()) return refuse(t("Enter the reason."));
  return send(f, "POST", `/api/pricebook/products/${enc(a.id)}/flags`, { key: a.key, kind: a.kind, reason: a.reason.trim() });
}
/** "Restore the default" on a supplier price: it has no recorded default, so the price reads unknown and the history stays. */
export function restoreProduct(f: Fetch, g: Gate, a: { id: string; key: string }): Promise<Done> | Done {
  if (!allowed(g, "restore")) return denied(g);
  return send(f, "POST", `/api/pricebook/products/${enc(a.id)}/restore`, { key: a.key });
}
/** Retire: the product goes inactive (the line then reads "No product"); its prices stay in the history. The route takes `active` alone with the revision read. */
export function retireProduct(f: Fetch, g: Gate, a: { id: string; revision: number }): Promise<Done> | Done {
  if (!allowed(g, "edit")) return denied(g);
  return send(f, "PATCH", `/api/pricebook/products/${enc(a.id)}`, { active: false, revision: a.revision });
}
export function addProduct(f: Fetch, g: Gate, a: { recipeLine: string; packageUnit: string; name: string; sku: string; coverage: string; coverageSource: string; key: string; acknowledge?: readonly string[] }): Promise<Done> | Done {
  if (!allowed(g, "add")) return denied(g);
  return send(f, "POST", "/api/pricebook/products", {
    key: a.key, recipeLine: a.recipeLine, packageUnit: a.packageUnit, name: a.name.trim(),
    ...(a.sku.trim() ? { sku: a.sku.trim() } : {}),
    ...(a.coverage.trim() ? { coverage: a.coverage.trim(), coverageSource: a.coverageSource.trim() } : {}),
    ...(a.acknowledge?.length ? { acknowledge: a.acknowledge } : {}),
  });
}
export function editProduct(f: Fetch, g: Gate, a: { id: string; revision: number; name: string; sku: string; active: boolean; coverage?: string; coverageSource?: string; acknowledge?: readonly string[] }): Promise<Done> | Done {
  if (!allowed(g, "edit")) return denied(g);
  return send(f, "PATCH", `/api/pricebook/products/${enc(a.id)}`, {
    revision: a.revision, name: a.name.trim(), sku: a.sku.trim() ? a.sku.trim() : null, active: a.active,
    ...(a.coverage !== undefined ? { coverage: a.coverage.trim() ? a.coverage.trim() : null, coverageSource: (a.coverageSource ?? "").trim() ? a.coverageSource!.trim() : null } : {}),
    ...(a.acknowledge?.length ? { acknowledge: a.acknowledge } : {}),
  });
}

/** A rate line's own `may` (GET /api/settings), not the book's. */
export interface RateGate {
  may: { setRate: boolean; restoreRate: boolean } | undefined;
  viewing: boolean;
}
const rateDenied = (g: RateGate): Done<never> => denied({ book: undefined, viewing: g.viewing });
/** The value as the route takes it: dollars text, or for LAB-4 the rise and whether it counts the step itself. */
export function setRate(f: Fetch, g: RateGate, a: { id: string; value: string | { rise: string; inclusive: boolean }; key: string }): Promise<Done> | Done {
  if (g.viewing || g.may?.setRate !== true) return rateDenied(g);
  return send(f, "PUT", `/api/rates/${enc(a.id)}`, { key: a.key, value: a.value });
}
export function restoreRate(f: Fetch, g: RateGate, a: { id: string; key: string }): Promise<Done> | Done {
  if (g.viewing || g.may?.restoreRate !== true) return rateDenied(g);
  return send(f, "POST", `/api/rates/${enc(a.id)}/restore`, { key: a.key });
}

/** The emergency tarp's standing price (POST /api/pricebook/standing-prices, Owner/Admin). The route keeps no idempotency key: the page's busy guard makes one press one row. */
export function setStanding(f: Fetch, g: Gate, a: { label: string; price: string; note: string }): Promise<Done> | Done {
  if (!allowed(g, "standing")) return denied(g);
  const price = dollarsOf(a.price);
  if (price === null) return refuse(t("Enter the amount in dollars, like 450.00."));
  return send(f, "POST", "/api/pricebook/standing-prices", { label: a.label, price, note: a.note.trim() });
}

/** Add a supplier (POST /api/suppliers, keyed by `idempotencyKey`): an empty phone or note is left out. */
export function addSupplier(f: Fetch, g: Gate, a: { name: string; kind: string; phone: string; note: string; key: string }): Promise<Done> | Done {
  if (!allowed(g, "suppliers")) return denied(g);
  return send(f, "POST", "/api/suppliers", {
    idempotencyKey: a.key, name: a.name.trim(), kind: a.kind,
    ...(a.phone.trim() ? { phone: a.phone.trim() } : {}), ...(a.note.trim() ? { note: a.note.trim() } : {}),
  });
}
/** Edit a supplier (PATCH /api/suppliers/:id with the revision read): an emptied phone or note is cleared (null). */
export function editSupplier(f: Fetch, g: Gate, a: { id: string; revision: number; name: string; kind: string; phone: string; note: string }): Promise<Done> | Done {
  if (!allowed(g, "suppliers")) return denied(g);
  return send(f, "PATCH", `/api/suppliers/${enc(a.id)}`, {
    revision: a.revision, name: a.name.trim(), kind: a.kind, phone: a.phone.trim() ? a.phone.trim() : null, note: a.note.trim() ? a.note.trim() : null,
  });
}
