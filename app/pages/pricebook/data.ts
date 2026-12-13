// The Pricebook page's data (A43b): GET /api/pricebook (the products by recipe line, with the server's `may` for each product and for the book), GET /api/settings (the rate
// lines: value where the role sees it, and `may` on each price line) and each seen price line's history (GET /api/settings/:id/history). On the client, so the loading and
// unavailable states can be reached. A refused or failed read leaves the others standing (decision 2): each part is its own Load.
import { useCallback, useEffect, useState } from "react";

import { api, ApiError } from "../../lib/api";
import type { Load } from "../project/overview/data";

export type { Load };

/** What this person may do on the book (server/pricebook.ts pricebookMay): the write routes' own checks, as verbs. */
export interface BookMay {
  setPrice: boolean;
  restore: boolean;
  flag: boolean;
  edit: boolean;
  add: boolean;
  import: boolean;
  standing: boolean;
  /** May add and edit suppliers (POST and PATCH /api/suppliers). */
  suppliers: boolean;
  /** May list suppliers (GET /api/suppliers). */
  suppliersRead: boolean;
}
export interface ProductEvent {
  id: string;
  kind: "observed" | "marked_stale" | "marked_unavailable" | "restored_default" | "refresh_attempt";
  price: string | null;
  source: string | null;
  observedAt: string | null;
  reason: string | null;
  importFile: string | null;
  enteredAt: string;
}
export interface ProductV {
  id: string;
  recipeLine: string;
  sku: string | null;
  name: string;
  packageUnit: string;
  coverage: string | null;
  coverageSource: string | null;
  active: boolean;
  revision: number;
  state: "missing" | "unavailable" | "current" | "stale" | "freshness-unknown";
  /** Only for a role that sees supplier prices. */
  unitPrice?: string;
  reason?: string;
  lastGood?: { price: string; source: string | null; observedAt: string | null; storeLabel: string | null } | null;
  flag?: { kind: string; reason: string } | null;
  history?: ProductEvent[];
  may?: BookMay;
}
export interface LineV {
  key: string;
  label: string;
  basis: string;
  packageUnit: string;
  conversion: "MAT-2" | "product";
  coverageFromConstants: { constant: string; sqFtPerBundle: string | number | null } | null;
  products: ProductV[];
}
/** The recipe of GET /api/pricebook: its lines name each line's drivers. */
export interface RecipeV {
  id: string;
  version: string;
  validated: boolean;
  productLine: string;
  lines: Array<{ key: string; label: string; basis: string; drivers: string[]; packageUnit: string; conversion: string; waste: string }>;
}
/** One standing price of GET /api/pricebook/standing-prices. `price` is dollars text ("450.00"), or null while no price was entered (unknown, never $0.00). */
export interface StandingRow {
  id: string;
  label: string;
  state: "set" | "unknown";
  price: string | null;
  note: string | null;
  enteredAt: string;
}
export interface StandingV {
  standingPrices: StandingRow[];
  history: StandingRow[];
}
export interface BookV {
  showsCosts: boolean;
  recipe?: RecipeV;
  may?: BookMay;
  store: { label: string | null; ref: string | null; notices: { constant: string; text: string }[] };
  lines: LineV[];
}
/** One line of GET /api/settings (server/settings.ts lineView, and `may` on a price line). */
export interface RateLine {
  id: string;
  name: string;
  status: string;
  word: string;
  setters: readonly string[];
  customizable?: boolean;
  typeable?: boolean;
  source: "signed" | "typed" | "custom" | "unknown";
  value?: unknown;
  signedValue?: unknown;
  may?: { setRate: boolean; restoreRate: boolean };
}
export interface RateHistoryRow {
  value_before: string | null;
  value_after: string | null;
  import_file?: string | null;
  created_at?: string;
}
/** One supplier of GET /api/suppliers (server/materials.ts supplierView): the fields the Suppliers tab and its sheet use. */
export interface SupplierV {
  id: string;
  name: string;
  kind: string;
  phone: string | null;
  note: string | null;
  active: boolean;
  revision: number;
}
export interface PricebookData {
  book: Load<BookV>;
  /** The settings lines; "unavailable" leaves the Rates tab saying so while Products stands. */
  rates: Load<{ lines: RateLine[] }>;
  history: Record<string, RateHistoryRow[]>;
  /** The standing prices: read only when the book's `may.standing` is true (Owner/Admin); absent or "denied" for everyone else. */
  standing?: Load<StandingV>;
  /** The suppliers: read only when the book's `may.suppliersRead` is true; "denied" (no call) for everyone else. */
  suppliers?: Load<{ suppliers: SupplierV[] }>;
}

export const LOADING: PricebookData = { book: "loading", rates: "loading", history: {}, standing: "loading", suppliers: "loading" };

async function read<T extends object>(call: Promise<T | null>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

/** All three reads, each alone: the book, the settings lines, and the history of each price line the role sees a value of. */
export async function readAll(signal?: AbortSignal): Promise<PricebookData> {
  const [book, settings] = await Promise.all([
    read<BookV>(api<BookV>("GET", "/api/pricebook", undefined, signal)),
    read<{ settings: RateLine[] }>(api<{ settings: RateLine[] }>("GET", "/api/settings", undefined, signal)),
  ]);
  const rates: Load<{ lines: RateLine[] }> = typeof settings === "string" ? settings : { lines: settings.settings };
  const history: Record<string, RateHistoryRow[]> = {};
  if (typeof rates !== "string") {
    await Promise.all(
      rates.lines
        .filter((l) => l.customizable && l.value !== undefined)
        .map(async (l) => {
          const h = await read<{ history: RateHistoryRow[] }>(api("GET", `/api/settings/${encodeURIComponent(l.id)}/history`, undefined, signal));
          if (typeof h !== "string") history[l.id] = h.history;
        }),
    );
  }
  // The standing prices are the Owner/Admin's: no read (and no 403) for a role the book does not give the flag.
  const standing: Load<StandingV> = typeof book !== "string" && book.may?.standing === true ? await read<StandingV>(api<StandingV>("GET", "/api/pricebook/standing-prices", undefined, signal)) : "denied";
  // The suppliers are read only for a role the book says may list them (the route refuses the others): no read, no 403.
  const suppliers: Load<{ suppliers: SupplierV[] }> = typeof book !== "string" && book.may?.suppliersRead === true ? await read<{ suppliers: SupplierV[] }>(api("GET", "/api/suppliers", undefined, signal)) : "denied";
  return { book, rates, history, standing, suppliers };
}

export function usePricebookData(): { data: PricebookData; readAt: Date | null; reload: () => void; fresh: () => Promise<PricebookData> } {
  const [data, setData] = useState<PricebookData>(LOADING);
  const [readAt, setReadAt] = useState<Date | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    setData(LOADING);
    void readAll(ctl.signal).then((d) => {
      if (ctl.signal.aborted) return;
      setData(d);
      setReadAt(new Date());
    });
    return () => ctl.abort();
  }, [n]);
  /** The latest, read without clearing the page: used after a write and by a sheet's Reload. */
  const fresh = useCallback(async () => {
    const d = await readAll();
    setData(d);
    setReadAt(new Date());
    return d;
  }, []);
  return { data, readAt, reload: useCallback(() => setN((x) => x + 1), []), fresh };
}
