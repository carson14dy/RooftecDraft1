// The Pricebook page's bag (A43b): every value the generated page (app/ui/generated/_pages/Pricebook.tsx, Page and PageAfter) reads, from the book (GET /api/pricebook) and
// the rate lines (GET /api/settings). Pure: no I/O, no clock of its own, no design logic and no sample data. The meaning of each key follows the design's logic
// (once app/ui/legacy/Pricebook.logic.ts, now the sample board's app/sample/pricebook-design.ts, pageVals), read and not imported; tests/unit/a43-pricebook-parity.test.ts holds the two together.
//
// What this bag does that the design does not:
//   * What a person may do comes from the server's `may` (the book's and each rate line's), never from the role here (decision 1). With no `may` every control is off.
//   * Unknown is not zero: a product with no price reads "unknown: price not entered", a restored supplier price reads "unknown", a rate with no value shows the unknown chip.
//   * No sample figure: the store's name, the freshness and every price come from the server. The design's proposals (Sales and the Project manager send a rate for approval)
//     are not served by the engine: a rate the role may change is changed.
//   * Held, each an open item "A43b engine gap" (decision 3): Retire, adding a product for the General contractor. (The Suppliers tab is live: ./tabs.ts rows, the P-75 sheet below.
//     The Hidden conditions tab is the PRC-10 chips and the tarp's standing price, both live; its PRC-10 values wait for Carson, C14.)
//   * The tabs the page does not draw yet are in ./tabs.ts and the price import in ./import.ts, each called once.
import { settingChip, type SettingRow } from "../../kit/SettingChip";
import type { MemberRole } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import type { BookMay, BookV, Load, PricebookData, ProductV, RateHistoryRow, RateLine, SupplierV } from "./data";
import { importBag, NO_IMPORT, type ImportState } from "./import";
import { repinKeys } from "./repin-keys";
import { histBag, tabsBag, type HistRow } from "./tabs";
import { t, tp } from "./words";

const noop = () => {};
/** The word for a value nobody has entered (invariant 6): never a number. */
export const UNKNOWN = "unknown";

export const TABS: ReadonlyArray<readonly [string, string]> = [
  ["products", t("Products and prices")], ["rates", t("Rates")], ["recipe", t("Recipe")], ["hidden", t("Hidden conditions and standing prices")], ["suppliers", t("Suppliers")],
];
/** The kinds of a supplier, as Project Materials names them (materials/sheets.ts KINDS: design rows, so no `t()`). */
export const SUPPLIER_KINDS: ReadonlyArray<readonly [string, string]> = [["menards", "Store pickup"], ["local", "Local supplier"], ["other", "Other"]];
const kindWord = (k: string) => SUPPLIER_KINDS.find((x) => x[0] === k)?.[1] ?? "Other";
/** Where a price comes from (the design's four). The value is what the route stores. */
export const SOURCES: ReadonlyArray<readonly [string, string]> = [["receipt", t("Receipt")], ["shelf tag", t("Shelf tag")], ["phone quote", t("Phone quote")], ["store web listing", t("Store web listing")]];
/** The rate lines the page lists, in the design's order. */
export const RATE_IDS = ["PRC-1", "PRC-2", "LAB-2", "LAB-4", "LAB-1", "LAB-3", "LAB-5", "LAB-7", "PRC-3", "PRC-5", "PRC-6", "PRC-7"] as const;
const PER_SQUARE = ["PRC-1", "PRC-2", "PRC-3", "LAB-1", "LAB-3"];
const PERCENT = ["PRC-5", "PRC-6", "PRC-7"];

export type HeldWhy = "viewing" | "role";
/** The page's fragment ("#tab=rates", "#rates", "#suppliers", "#sku=<sku>") as the tab and the SKU it names. A fragment that is not valid percent-encoding ("#tab=%") names nothing
 * and never throws: the page is read as it stands. */
export function parseHash(hash: string): { tab: string; sku: string } {
  let raw: string;
  try {
    raw = decodeURIComponent(hash.replace(/^#/, ""));
  } catch {
    return { tab: "", sku: "" };
  }
  if (!raw) return { tab: "", sku: "" };
  const parts = raw.split("&");
  const get = (k: string) => parts.find((p) => p.startsWith(`${k}=`))?.slice(k.length + 1) ?? "";
  const name = get("tab") || (TABS.some((x) => x[0] === raw) ? raw : parts.find((p) => TABS.some((x) => x[0] === p)) ?? "");
  return { tab: TABS.some((x) => x[0] === name) ? name : "", sku: get("sku") };
}
export type Pop = "" | "PGHIST" | "PGPRICE" | "PGPROD" | "PGRATE" | "PGIMP" | "PGTARP" | "PGSUP";
export interface UiState {
  tab: string;
  filter: "all" | "stale" | "noprice";
  rateHist: Record<string, boolean>;
}
export const NO_UI: UiState = { tab: "products", filter: "all", rateHist: {} };
export interface SheetState {
  pop: Pop;
  /** The product's row id, or the rate line's id, the sheet is about. */
  sel: string;
  F: Record<string, string>;
  E: Record<string, string>;
  /** The sheet's message line: a refusal, or the connection. */
  msg: string;
  busy: boolean;
  stale: boolean;
  staleOk: boolean;
}
export const NO_SHEET: SheetState = { pop: "", sel: "", F: {}, E: {}, msg: "", busy: false, stale: false, staleOk: false };

/** What the page's controls do (the page wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  retry: () => void;
  setFilter: (f: UiState["filter"]) => void;
  toggleRateHist: (id: string) => void;
  openHist: (id: string, e?: unknown) => void;
  openPrice: (id: string, e?: unknown) => void;
  openAdd: (e?: unknown) => void;
  /** The standing price sheet (the emergency tarp). */
  openTarp: (e?: unknown) => void;
  /** The supplier sheet (P-75, the kit sheet Project Materials mounts): add, or edit the supplier with this id. */
  openSupAdd: (e?: unknown) => void;
  openSupEdit: (id: string, e?: unknown) => void;
  openEdit: (id: string, e?: unknown) => void;
  openRate: (id: string, e?: unknown) => void;
  close: () => void;
  setField: (k: string, v: string) => void;
  setFields: (patch: Record<string, string>) => void;
  save: () => void;
  restoreRate: (id: string) => void;
  restoreProduct: (id: string) => void;
  flag: (kind: "stale" | "unavailable") => void;
  staleReload: () => void;
  staleKeep: () => void;
  /** The press of a control that does nothing. With no reason it says "not built yet" (the engine has no route: adding a product for the General
   * contractor). With a reason it says why the control is off for this person: "viewing" (the Owner views as someone else) or "role" (the server's `may` says no). */
  held: (why?: HeldWhy) => void;
  /** Retire the product on this line (PATCH active false). */
  retire: (id: string) => void;
  /** The price import sheet (./import.ts): open it, choose the file, read it (the preview), Confirm. */
  openImport: (e?: unknown) => void;
  impPick: () => void;
  impRead: () => void;
  impGo: () => void;
}
export const NO_ACTIONS: Actions = {
  go: noop, retry: noop, setFilter: noop, toggleRateHist: noop, openHist: noop, openPrice: noop, openAdd: noop, openTarp: noop, openSupAdd: noop, openSupEdit: noop, openEdit: noop, openRate: noop, close: noop, setField: noop, setFields: noop,
  save: noop, restoreRate: noop, restoreProduct: noop, flag: noop, staleReload: noop, staleKeep: noop, held: noop, retire: noop, openImport: noop, impPick: noop, impRead: noop, impGo: noop,
};

export interface PricebookInput {
  role: MemberRole;
  timeZone?: string;
  data: PricebookData;
  ui: UiState;
  sheet: SheetState;
  /** The import sheet's state (./import.ts). */
  imp?: ImportState;
  act: Actions;
  /** Whether the browser says it is online (false: Save is held and says why). */
  online?: boolean;
  /** The shell's own values (sh* keys). */
  office?: Bag;
  /** The Owner is viewing as someone else: every control is off. */
  viewing?: boolean;
}

// ---------- display ----------

const group = (whole: string) => whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** A dollar text from the server ("38.9", "1042.50") as "$38.90", never from a number. */
export function usd(text: string): string {
  const [w = "0", f = ""] = text.replace(/[$,]/g, "").split(".");
  return `$${group(w)}.${f.padEnd(2, "0").slice(0, 2)}`;
}
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
export function dayOf(iso: string | null | undefined, zone?: string): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso.slice(0, 10);
  const f = (timeZone: string) => new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" }).format(at);
  try {
    return f(zone && zone.trim() ? zone : "America/Chicago");
  } catch {
    return f("America/Chicago");
  }
}
const nbsp = (s: string) => s.replace(/ /g, " ");
const twoPlaces = (s: string) => (/^\d+$/.test(s) ? `${s}.00` : /^\d+\.\d$/.test(s) ? `${s}0` : s);

/** A rate value as the page prints it. A value the server did not send is "unknown", never a number. */
export function fmtRate(id: string, v: unknown): string {
  if (v === null || v === undefined || v === "") return UNKNOWN;
  if (typeof v === "object") {
    const o = v as { rise?: string | number };
    return o.rise === undefined ? UNKNOWN : `${twoPlaces(String(o.rise))}/12`;
  }
  const s = String(v);
  if (PER_SQUARE.includes(id) && /^\d+(\.\d+)?$/.test(s)) return `${usd(s)} ${t("per square")}`;
  if (id === "LAB-2" && /^\d+(\.\d+)?$/.test(s)) return `${twoPlaces(s)}/12${t(", inclusive")}`;
  if (PERCENT.includes(id) && /^\d+(\.\d+)?$/.test(s)) return `${s}%`;
  return s;
}
const unitOf = (id: string) => (PERCENT.includes(id) ? "pct" : id === "LAB-2" || id === "LAB-4" ? "pitch" : "usd");

// ---------- the product rows ----------

const BASIS_UNIT: Record<string, string> = { area: "sq ft", linear: "lin ft", count: "each" };
const PILL: Record<string, string> = { "No product": "is-bad", Unavailable: "is-bad", Stale: "is-warn", "No price: unknown": "is-unk", Current: "is-ok" };

export interface Row extends HistRow {
  /** The recipe line's key and the product it holds (null: the line has no active product). */
  lineKey: string;
  p: ProductV | null;
  skuT: string;
  covT: string;
  covCls: string;
  covFixed: boolean;
  covSub: string;
  priceT: string;
  srcT: string;
  custom: boolean;
  customT: string;
  /** The last good price when the line is marked unavailable: its price reads unknown (it is not drawn), and this holds the price that was good before, for the price sheet. */
  lastT: string;
  defT: string;
  per: string;
  mark: "stale" | "unavailable" | null;
}

/** One row per product, a "No product" row for a recipe line with no active product. Prices are read as the server sent them. */
export function rowsOf(book: BookV, zone?: string): Row[] {
  const store = book.store.label ?? "";
  const out: Row[] = [];
  const costs = book.showsCosts;
  const build = (line: BookV["lines"][number], p: ProductV | null): Row => {
    const retired = p === null || !p.active;
    const per = line.packageUnit;
    const perW = per === "each" ? ` ${t("each")}` : ` ${t("per")} ${per}`;
    const last = p?.lastGood ?? null;
    const price = costs && p && p.state !== "missing" && p.state !== "unavailable" ? p.unitPrice ?? last?.price ?? null : costs ? last?.price ?? null : null;
    // A price is on file (hasLast). A product marked unavailable has one, and its price reads unknown (as the domain's extendedCost does: unknown, never the old figure); the last good
    // price stays in the history and in the price sheet's "Last good price" line only.
    const hasLast = !retired && price !== null && p?.state !== "missing";
    const unavailable = !retired && p?.state === "unavailable";
    const hasPrice = hasLast && !unavailable;
    const mark = p?.flag?.kind === "stale" || p?.flag?.kind === "unavailable" ? (p.flag.kind as "stale" | "unavailable") : null;
    const status = p === null ? "No product" : !p.active ? "No product" : p.state === "unavailable" ? "Unavailable" : p.state === "stale" ? "Stale" : p.state === "missing" ? t("No price: unknown") : p.state === "current" ? t("Current") : "Freshness unknown (MAT-7)";
    const cov = line.conversion === "MAT-2" ? (line.coverageFromConstants?.sqFtPerBundle != null ? `${line.coverageFromConstants.sqFtPerBundle} sq ft ${t("per")} ${per}` : "") : p?.coverage ? `${p.coverage} ${BASIS_UNIT[line.basis] ?? ""} ${t("per")} ${per}` : "";
    const events = (p?.history ?? []).filter((e) => e.kind !== "refresh_attempt").map((e) => ({
      t: e.kind === "marked_stale" ? `${t("Marked stale:")} ${e.reason ?? ""}` : e.kind === "marked_unavailable" ? `${t("Marked unavailable:")} ${e.reason ?? ""}`
        : e.kind === "restored_default" ? t("Default restored: the price now reads unknown")
        : `${e.importFile ? `${t("Imported")} · ${e.importFile}: ` : ""}${e.price === null ? UNKNOWN : usd(e.price)}${perW}${e.importFile || !e.source ? "" : ` · ${e.source}`}`,
      m: `${dayOf(e.enteredAt, zone)}${e.observedAt && e.kind === "observed" ? ` · ${t("observed")} ${dayOf(e.observedAt, zone)}` : ""}`,
    }));
    return {
      id: p?.id ?? `none-${line.key}`, line: line.label, lineKey: line.key, name: retired && p === null ? "No product" : p!.name, store, unit: per, sku: p?.sku ?? "", retired, status, pill: `pg-pill ${PILL[status] ?? "is-unk"}`,
      markOn: mark !== null, mark, hasPrice, hasLast, perW, events, may: p?.may ?? book.may, p, per,
      skuT: p?.sku ?? t("unset"),
      covT: cov || t("coverage not entered: unknown"), covCls: cov ? "" : "pg-muted", covFixed: line.conversion === "MAT-2" && cov !== "", covSub: line.conversion === "MAT-2" ? t("MAT-2 · fixed for this product") : "",
      priceT: retired ? t("No product on this line") : hasPrice ? `${usd(price!)}${perW}` : unavailable ? t("unknown: marked unavailable") : t("unknown: price not entered"),
      lastT: unavailable && hasLast ? `${usd(price!)}${perW} · ${[cap(last?.source ?? ""), last?.observedAt ? nbsp(dayOf(last.observedAt, zone)) : ""].filter(Boolean).join(" · ")}` : "",
      srcT: hasLast ? [cap(last?.source ?? ""), last?.observedAt ? nbsp(dayOf(last.observedAt, zone)) : ""].filter(Boolean).join(" · ") : "",
      custom: hasPrice, customT: hasPrice ? t("Custom price") : "", defT: hasPrice ? t("Default: no price recorded, unknown") : "",
    };
  };
  for (const line of book.lines) {
    const active = line.products.filter((p) => p.active);
    for (const p of line.products) out.push(build(line, p));
    if (active.length === 0) out.push(build(line, null));
  }
  return out;
}

// ---------- the chips ----------

function chipsOf(lines: RateLine[] | null, open: () => void): Bag {
  const one = (id: string, name: string, who: string) => {
    const l = lines?.find((x) => x.id === id);
    const row: SettingRow = { id, name: l?.name ?? name, who: l ? l.setters.join(" and ").toLowerCase() : who, status: l?.word ?? "Unset" };
    return settingChip(row, !!l && l.source !== "unknown" && l.value !== undefined && l.value !== null && l.word !== "Unset", open);
  };
  return {
    MAT4: one("MAT-4", t("West store ID"), "carson"), MAT7: one("MAT-7", t("Price freshness"), "carson"), PRC10: one("PRC-10", t("Hidden-condition prices and cap"), "carson"),
    QTY3: one("QTY-3", t("Waste factor"), "carson"),
    TARP: settingChip({ id: "", name: t("Emergency tarp standing price"), who: "carson", status: "Unset" }, false, open),
  };
}

// ---------- the bag ----------

const shellKeys = (office: Bag | undefined): Bag => Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k)));
const failed = (x: Load<unknown>) => x === "unavailable" || x === "missing";

/** Every key of the page with its quiet value: off, empty or a no-op. A state overrides what it draws. */
function quiet(): Bag {
  return {
    ...repinKeys(),
    kitAnch: "", kitChips: {}, shPageOk: false, shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", shp: {}, shCloseBtn: noop, shScrim: noop,
    pgOwner: false, pgSales: false, pgGc: false, pgMayPrice: false, pgSeePrice: false, pgAsOf: false, pgReady: false, pgFirst: false, pgLoading: false, pgUnavailable: false, pgRetry: noop,
    pgFirstT: "", pgFirstA: "", pgFirstGo: noop, pgTabs: [], pgIs: {}, pgAddOff: false, pgAdd: noop, pgFilters: [], pgRows: [], pgRowsAny: false, pgRowsNone: false, pgNoneT: "", pgShowAll: noop,
    pgEntered: "", pgH: {}, pgHEnter: noop, pgHRestore: noop, pgHStale: noop, pgHUnav: noop, pgHRetire: noop, pgHEdit: noop, pgP: {}, pgF: {}, pgIn: {}, pgErr: {}, pgBad: {}, pgSrcs: [],
    pgPriceSave: noop, pgSaveLabel: t("Save"), pgBusy: false, pgOffPrice: "", pgOffProd: "", pgOffRate: "", pgOffTarp: "", kitSheetS: false, pgStale: false, pgStaleReload: noop, pgStaleKeep: noop,
    pgPr: { edit: false, add: true, title: "", fixed: false, free: true, lineOpts: [], many: false, one: false, lineT: "", active: "true", activeT: "", unitT: "", covT: "" }, pgActTog: noop, pgProdSave: noop,
    pgRates: [], pgRateNote: "", pgR: {}, pgRateSave: noop,
    ...importBag({ may: false, held: noop, state: NO_IMPORT, open: noop, pick: noop, read: noop, go: noop, usd, day: (s) => s, off: "" }),
    ...tabsBag({ held: noop, no: noop, sups: [], supAdd: noop, chips: {}, recipe: undefined, recipeRows: [], standing: undefined, mayStanding: false, openTarp: noop, save: noop, usd, day: (s) => s, unknown: UNKNOWN }),
  };
}

function denied(title: string, text: string, link: string): Bag {
  return { shPageDenied: true, shPermTitle: title, shPermText: text, shPermHref: "/pipeline", shPermLink: link };
}

/** The page's bag. While the book is read it draws the loading panel; a role the book refuses draws the permission panel. */
export function pricebookBag(i: PricebookInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const { book } = i.data;
  if (book === "denied") return { ...base, ...denied(t("Permission needed"), t("Your role does not open this page."), t("Back to Pipeline")) };
  return { ...base, ...loaded(i, book) };
}

function loaded(i: PricebookInput, book: Load<BookV>): Bag {
  const { role, ui, sheet, act, data } = i;
  const online = i.online !== false;
  const zone = i.timeZone;
  const owner = role === "owner_admin";
  const gc = role === "general_contractor";
  const sales = !owner && !gc;
  const B: BookV | null = typeof book === "string" ? null : book;
  const lines: RateLine[] | null = typeof data.rates === "string" ? null : data.rates.lines;
  const may: BookMay | undefined = i.viewing ? undefined : B?.may;
  // Seeing is split from changing. `seePrice` (the price column, the "Last good price" heading, the line name as a button that opens the history, and the notes above them) follows
  // the book's `showsCosts` alone: the server sends a price to whoever may see it, and a person who sees a price sees it whatever else the book's `may` allows (the Owner viewing
  // as another person, a role granted "Sees internal costs" with no write right). `mayPrice` is the write entry: the page draws "Import prices…" and "+ Add product" in one block,
  // the Actions column and the Suppliers buttons with it, shown with the costs and the server's own `import` flag (read from the book, not the viewing gate, so the Owner viewing
  // as someone else still sees the block; its controls are off).
  const seePrice = !!B?.showsCosts;
  const mayPrice = seePrice && B?.may?.import === true;
  // While the Suppliers tab is open the same key (the page's write block: Add, Edit) follows the book's `suppliers` flag, so a person with one right has no control of the other kind
  // on its tab, and on every other tab the key is still the price right. The page's header block ("Import prices…", "+ Add product") shares the key; a press of either says the role
  // does not change it (the server's `may` for it is off), and writes nothing.
  const maySupplier = B?.may?.suppliers === true;
  // The page's `pgSales` draws "Prices are internal costs: you see each product's state, not its price.", the line's name as plain text (the price role draws it as a button) and the
  // "Owner only." / suppliers notes. A role that sees the prices (a Sales or Project manager the Owner granted "Sees internal costs", or one viewed as) is drawn as the price role
  // (pgSeePrice), so it is not "sales" to the page: both would draw the line name twice and say the prices are hidden above visible prices. The rate note (`sales`) is about the
  // rate list, so it stays.
  const salesView = sales && !seePrice;
  const rows = B ? rowsOf(B, zone) : [];
  const first = !!B && rows.every((r) => r.p === null);
  // The Hidden conditions tab is the Owner's: a role with the price view but not the Owner (the General contractor, a granted Sales or Project manager) has no tab, because the page's
  // "Owner only." line is drawn for `pgSales` alone.
  const tabs = TABS.filter((x) => !((gc || (sales && mayPrice)) && x[0] === "hidden"));
  const tab = tabs.some((x) => x[0] === ui.tab) ? ui.tab : "products";
  const is: Record<string, boolean> = {};
  for (const x of tabs) is[x[0]] = x[0] === tab;
  const offLine = (a: string) => (!online ? tp("{1} needs a connection. Nothing was saved.", a) : "");
  const msgOf = (pop: Pop, a: string) => offLine(a) || (sheet.pop === pop ? sheet.msg : "");
  // A control the person may not use says why (the Owner viewing as someone else, or the server's `may`), never "not built yet": that is for the engine's gaps only.
  const no = () => act.held(i.viewing ? "viewing" : "role");
  const F = sheet.F;
  const E = sheet.E;
  const busy = sheet.busy;
  const rowSel = rows.find((r) => r.id === sheet.sel) ?? null;
  const pn = { ready: !!B && !first, first, loading: book === "loading", unavailable: failed(book) };

  // ---- Products and prices
  const shown = rows.filter((r) => ui.filter === "all" || (ui.filter === "stale" && r.status === "Stale") || (ui.filter === "noprice" && r.status === t("No price: unknown")));
  const prodRows = shown.map((r) => ({
    ...r, extra: false, canEnter: r.may?.setPrice === true && !r.retired && !i.viewing, noEnter: !(r.may?.setPrice === true) || r.retired,
    enterLabel: r.markOn ? "Re-enter price now…" : t("Enter price…"), histAria: tp("Price history, {1}, {2}, {3}", r.line, r.name, r.store),
    enterAria: r.markOn ? tp("Re-enter price now, {1}, {2}", r.line, r.store) : tp("Enter price, {1}, {2}", r.line, r.store),
    hist: (e?: unknown) => act.openHist(r.id, e), enter: (e?: unknown) => act.openPrice(r.id, e),
  }));
  const fopt = (k: UiState["filter"], label: string) => ({ label, pressed: ui.filter === k ? "true" : "false", pick: () => act.setFilter(k) });
  const allHave = !!B && B.lines.every((l) => l.products.some((p) => p.active));
  const empty = B ? B.lines.filter((l) => !l.products.some((p) => p.active)) : [];

  // ---- the rates
  const seen = (id: string): RateLine | null => {
    const l = lines?.find((x) => x.id === id);
    if (!l) return null;
    // A line the role is not sent a value of is not drawn (its chip would say "unknown" of a rate that is set); the Owner's list is every line.
    return l.customizable ? (l.value !== undefined || l.may?.setRate === true ? l : null) : owner ? l : null;
  };
  const rateRows = RATE_IDS.map((id) => seen(id)).filter((l): l is RateLine => l !== null).map((l) => {
    const hist = (data.history[l.id] ?? []).slice().reverse();
    const isSet = l.source !== "unknown" && l.value !== undefined && l.value !== null && l.word !== "Unset";
    const custom = l.source === "custom" && l.value !== undefined && l.value !== null;
    const rule = l.id === "LAB-7";
    const fmt = (v: unknown) => fmtRate(l.id, v);
    const valueOf = (x: string | null): unknown => {
      if (x === null) return null;
      if (l.id === "LAB-4") {
        try {
          return JSON.parse(x);
        } catch {
          return x;
        }
      }
      return x;
    };
    const hRows = hist.map((h: RateHistoryRow) => ({
      t: h.value_after === null ? t("Back to the default") : `${t("Changed:")} ${fmt(valueOf(h.value_after))}`,
      m: [dayOf(h.created_at, zone), h.import_file ? tp("Imported from the file {1}", h.import_file) : ""].filter(Boolean).join(" · "),
    }));
    const hOpen = !!ui.rateHist[l.id];
    const mayR = l.may;
    const canChange = !i.viewing && mayR?.setRate === true;
    const row: SettingRow = { id: l.id, name: l.name, who: l.setters.join(" and ").toLowerCase(), status: l.word };
    const lastSet = hist.find((h) => h.value_after !== null);
    return {
      id: l.id, name: l.name, chip: settingChip(row, isSet || custom, () => act.go("/settings")), isUnk: !isSet && !custom, hasVal: isSet && !custom, isCustom: custom,
      val: isSet ? (l.id === "LAB-3" ? `+${fmt(l.value)}` : fmt(l.value)) : UNKNOWN, valSub: rule ? t("Rule · no single value") : t("Default · set"), valCls: rule ? "" : "sv-num",
      cval: custom ? fmt(l.value) : "", cchip: custom ? `${t("Custom")}${lastSet?.created_at ? ` · ${dayOf(lastSet.created_at, zone)}` : ""}` : "", cdef: custom ? tp("The signed default is {1} · {2}", l.signedValue === null || l.signedValue === undefined ? UNKNOWN : fmt(l.signedValue), l.id) : "",
      canChange, canRestore: !i.viewing && mayR?.restoreRate === true && custom, readOnly: !canChange, notPrice: l.id === "LAB-2" || l.id === "LAB-4",
      notPriceT: l.id === "LAB-2" ? t("Not a price: it sets where the customer’s pitch add-on starts.") : t("Not a price: it sets where the first steep band ends, which moves the customer’s price."),
      changeAria: tp("Change the rate {1}, {2}", l.name, l.id), restoreAria: tp("Restore the default for {1}", l.name),
      hasProp: false, propT: "", propWhy: "", hasRet: false, retT: "", canDecide: false, canWithdraw: false, acceptAria: "", returnAria: "", withdrawAria: "", accept: noop, giveBack: noop, withdraw: noop, offP: "",
      hasH: hRows.length > 0, hRows, hOpen: hOpen ? "true" : "false", hShow: hOpen && hRows.length > 0, hAria: tp("History of {1}, {2} changes", l.name, hRows.length), hToggle: () => act.toggleRateHist(l.id),
      offR: canChange || (mayR?.restoreRate === true && custom) ? offLine(t("Restoring the default")) : "",
      change: (e?: unknown) => act.openRate(l.id, e), restore: () => act.restoreRate(l.id),
    };
  });
  const rateLine = sheet.pop === "PGRATE" ? lines?.find((x) => x.id === sheet.sel) ?? null : null;
  const ru = rateLine ? unitOf(rateLine.id) : "usd";
  const rateNote = data.rates === "loading" ? t("Loading the rates…") : failed(data.rates) || data.rates === "denied" ? t("The rates cannot be shown right now. That is not the same as none.")
    : sales ? t("Customer base rates, and the pitch step and its bound. Labor rates and costs are internal.")
    : gc ? t("Labor rates. The pitch step and its bound set where the customer’s pitch add-on starts, so only Carson changes them.") : t("Every rate line with its default. A custom value keeps who set it and when.");

  // ---- the sheets
  const pin = (k: string) => (e: unknown) => act.setField(k, e && typeof e === "object" && "target" in e ? String((e as { target: { value: string } }).target.value) : String(e ?? ""));
  const bad = Object.fromEntries(["price", "source", "at", "name", "line", "unit", "value", "reason", "amount", "covers"].map((k) => [k, E[k] ? "true" : "false"]));
  const editing = sheet.pop === "PGPROD" && !!sheet.sel;
  const ed = editing ? rowSel : null;
  const fixed = !!(ed && ed.hasLast);
  const lineOpts = empty.map((l) => ({ label: l.label, pressed: F.line === l.key ? "true" : "false", pick: () => act.setFields({ line: l.key, unit: l.packageUnit }) }));
  const activeOn = F.active !== "false";
  const hist = histBag({
    sel: sheet.pop === "PGHIST" ? rowSel : null, offLine: msgOf("PGHIST", t("Restoring the default")),
    act: {
      held: act.held, retire: () => (rowSel?.may?.edit === true ? act.retire(rowSel.id) : no()), enter: () => rowSel && act.openPrice(rowSel.id), edit: () => (rowSel?.may?.edit === true ? act.openEdit(rowSel.id) : no()),
      flag: act.flag, restore: () => rowSel && act.restoreProduct(rowSel.id),
    },
  });
  const chips = chipsOf(lines, () => act.go("/settings"));
  // ---- Suppliers: GET /api/suppliers when the role may list them (data.ts), else no rows (the page's own note line says who adds and edits). No MAT-4 chip: Project Materials draws none.
  const supList: SupplierV[] = typeof data.suppliers === "object" && data.suppliers !== null ? data.suppliers.suppliers : [];
  const sups = supList.map((s) => ({
    name: s.name, kind: kindWord(s.kind), west: false, more: [s.phone, s.note].filter(Boolean).join(" · "), hasMore: !!(s.phone || s.note),
    edit: (e?: unknown) => (may?.suppliers === true ? act.openSupEdit(s.id, e) : no()), editAria: `Edit ${s.name}`,
  }));
  const supEditing = sheet.pop === "PGSUP" && !!sheet.sel;
  const kitSup: Bag = sheet.pop === "PGSUP" ? {
    kitSheetS: true, kitSheetId: "P-75", kitSheetTitle: supEditing ? "Edit supplier" : "Add a supplier", kitSheetW: "width:440px", kitCloseAria: supEditing ? "Close edit supplier" : t("Close add a supplier"),
    kitOn: { P75: true }, kitF: { sname: F.sname ?? "", phone: F.phone ?? "", note: F.note ?? "" }, kitBad: { sname: E.sname ? "true" : "false" }, kitErr: { sname: E.sname ?? "" },
    kitIn: { sname: pin("sname"), phone: pin("phone"), note: pin("note") },
    kitSu: { kinds: SUPPLIER_KINDS.map(([v, label]) => ({ label, pressed: F.kind === v ? "true" : "false", pick: () => act.setField("kind", v) })), label: busy ? t("Saving…") : t("Save") },
    kitSuSave: act.save, kitOffHold: busy || !online, kitOffLine: msgOf("PGSUP", "Saving a supplier"),
  } : {};
  const tabsPart = tabsBag({
    held: act.held, no, sups, supAdd: may?.suppliers === true ? act.openSupAdd : no, chips, recipe: B?.recipe, recipeRows: rows, standing: data.standing, mayStanding: may?.standing === true, openTarp: act.openTarp, save: act.save,
    usd, day: (iso) => dayOf(iso, zone), unknown: UNKNOWN,
  });
  // Adding a product is held for the General contractor (engine gap); anyone else the server's `may` refuses is told so.
  const addOff = gc && !i.viewing ? act.held : no;
  const imp = importBag({
    may: may?.import === true, held: no, state: i.imp ?? NO_IMPORT, open: act.openImport, pick: act.impPick, read: act.impRead, go: act.impGo, usd, day: (s) => dayOf(s, zone),
    off: online ? "" : tp("{1} needs a connection. Nothing was saved.", t("Importing prices")),
  });

  return {
    pgOwner: owner, pgSales: salesView, pgGc: gc, pgMayPrice: tab === "suppliers" ? maySupplier : mayPrice, pgSeePrice: seePrice, pgAsOf: false, pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgRetry: act.retry,
    pgFirstT: may?.add === true ? t("No products yet. Add one for each recipe line.") : t("No products yet."), pgFirstA: t("Add product"), pgFirstGo: may?.add === true ? act.openAdd : addOff,
    pgTabs: tabs.map((x) => ({ label: x[1], href: `#tab=${x[0]}`, cur: x[0] === tab ? "page" : null })), pgIs: is,
    pgAddOff: allHave, pgAdd: may?.add === true ? act.openAdd : addOff,
    pgStoreT: B?.store.label ?? "", pgNoteText: t("Prices are entered by hand or imported from a file."), pgEntered: t("Prices are entered by hand or imported from a file. Re-check before quoting."),
    pgHistNote: t("Prices are before mail-in rebates; earlier prices keep their times."),
    pgFilters: [fopt("all", t("All")), fopt("stale", "Stale"), fopt("noprice", t("No price"))], pgRows: prodRows, pgRowsAny: prodRows.length > 0, pgRowsNone: prodRows.length === 0,
    pgNoneT: ui.filter === "stale" ? t("No line is marked stale.") : t("Every recipe line has a price."), pgShowAll: () => act.setFilter("all"),
    ...hist,
    pgP: rowSel ? {
      title: rowSel.markOn ? tp("Re-enter price now · {1}", rowSel.line) : tp("Enter price · {1}", rowSel.line), name: `${rowSel.name} · ${rowSel.store}`, perL: rowSel.per === "each" ? t("Price each, dollars") : tp("Price per {1}, dollars", rowSel.per),
      unit: rowSel.unit, cur: rowSel.hasPrice ? `${"Last good price:"} ${rowSel.priceT} · ${rowSel.srcT}` : rowSel.lastT ? `${"Last good price:"} ${rowSel.lastT}` : t("No price on file: unknown."),
    } : {},
    pgF: F, pgIn: Object.fromEntries(["price", "at", "name", "sku", "unit", "cov", "covFrom", "value", "reason", "amount", "covers"].map((k) => [k, pin(k)])), pgErr: E, pgBad: bad,
    pgSrcs: SOURCES.map(([v, label]) => ({ label, pressed: F.source === v ? "true" : "false", pick: () => act.setFields({ source: v }) })),
    pgPriceSave: act.save, pgSaveLabel: busy ? t("Saving…") : t("Save"), pgBusy: busy || !online,
    pgOffPrice: msgOf("PGPRICE", t("Entering a price")), pgOffProd: msgOf("PGPROD", t("Saving a product")), pgOffRate: msgOf("PGRATE", t("Changing a rate")), pgOffTarp: msgOf("PGTARP", t("Setting the standing price")),
    pgStale: sheet.stale, pgStaleText: t("This changed since you opened it. Reload to see it, then try again."), pgStaleReload: act.staleReload, pgStaleKeep: act.staleKeep,
    pgPr: {
      edit: editing, add: !editing, title: editing && ed ? tp("Edit product · {1}", ed.line) : t("Add product"), fixed, free: !fixed, lineOpts, many: empty.length > 1, one: empty.length === 1, lineT: empty.length === 1 ? empty[0]!.label : "",
      active: activeOn ? "true" : "false", activeT: activeOn ? t("Active") : t("Not active"), unitT: ed ? ed.unit : "", covT: ed ? ed.covT : "",
    },
    pgActTog: () => act.setFields({ active: activeOn ? "false" : "true" }), pgProdSave: act.save,
    pgRates: rateRows, pgRateNote: rateNote,
    pgR: rateLine ? {
      title: tp("Change a rate · {1}", rateLine.name), def: tp("Default: {1} · {2} · on the signed list", rateLine.signedValue === null || rateLine.signedValue === undefined ? UNKNOWN : fmtRate(rateLine.id, rateLine.signedValue), rateLine.id),
      unit: ru === "pct" ? "percent" : ru === "pitch" ? t("rise per 12") : t("dollars per square"),
      label: ru === "pct" ? t("New value, percent") : ru === "pitch" ? t("New value, rise per 12") : t("New value, dollars per square"), notPrice: rateLine.id === "LAB-2" || rateLine.id === "LAB-4",
      notPriceT: rateLine.id === "LAB-4" ? t("Not a price: it sets where the first steep band ends, so it moves the customer’s price.") : t("Not a price: it sets where the customer’s pitch add-on starts, so it moves the customer’s price."),
      propose: false, go: busy ? t("Saving…") : t("Save"),
    } : {},
    pgRateSave: act.save,
    ...imp, ...tabsPart, ...kitSup,
    shp: { PGHIST: sheet.pop === "PGHIST", PGPRICE: sheet.pop === "PGPRICE", PGPROD: sheet.pop === "PGPROD", PGRATE: sheet.pop === "PGRATE", PGIMP: sheet.pop === "PGIMP" && may?.import === true, PGTARP: sheet.pop === "PGTARP" && may?.standing === true },
    shCloseBtn: act.close, shScrim: act.close, shPageOk: true, shPageDenied: false,
  };
}
