import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { NO_ACTIONS, NO_SHEET, NO_UI, parseHash, pricebookBag, rowsOf, type Actions, type SheetState, type UiState } from "../../app/pages/pricebook/bag";
import type { BookMay, BookV, LineV, PricebookData, ProductV, RateHistoryRow, RateLine } from "../../app/pages/pricebook/data";
import { Pricebook } from "../../app/pages/pricebook/Pricebook";
import { addProduct, addSupplier, dollarsOf, editProduct, editSupplier, enterPrice, flagProduct, pitchOf, restoreProduct, restoreRate, retireProduct, setRate, type Gate } from "../../app/pages/pricebook/writes";
import { wordKey } from "../../app/pages/pricebook/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Pricebook";
import type { Bag } from "../../app/ui/runtime";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";

// A43b: the Pricebook bag's own rules. The keys come from the generated page itself (Page and PageAfter), so a key the page adds is caught here. The parity with the design's
// logic is a43-pricebook-parity.test.ts. Synthetic data only.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Pricebook.tsx");
const KEYS = [...new Set([...page.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const text = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));

const ALL: BookMay = { setPrice: true, restore: true, flag: true, edit: true, add: true, import: true, standing: true, suppliers: true, suppliersRead: true };
const NONE: BookMay = { setPrice: false, restore: false, flag: false, edit: false, add: false, import: false, standing: false, suppliers: false, suppliersRead: false };
const GCM: BookMay = { ...NONE, suppliers: false, suppliersRead: true, setPrice: true, restore: true, flag: true, import: true };

const product = (over: Partial<ProductV> & { recipeLine: string }, may: BookMay = ALL): ProductV => ({
  id: `p-${over.recipeLine}`, sku: null, name: `Test ${over.recipeLine}`, packageUnit: "bundle", coverage: null, coverageSource: null, active: true, revision: 1, state: "missing", may, ...over,
});
const priced = (recipeLine: string, price: string, state: ProductV["state"] = "current", may: BookMay = ALL): ProductV =>
  product({ recipeLine, state, unitPrice: price, lastGood: { price, source: "receipt", observedAt: "2026-12-01T18:00:00.000Z", storeLabel: "Test store" }, flag: null, history: [{ id: "e1", kind: "observed", price, source: "receipt", observedAt: "2026-12-01T18:00:00.000Z", reason: null, importFile: null, enteredAt: "2026-12-01T18:05:00.000Z" }] }, may);
const line = (key: string, label: string, products: ProductV[], over: Partial<LineV> = {}): LineV => ({ key, label, basis: "area", packageUnit: "bundle", conversion: "product", coverageFromConstants: null, products, ...over });
function book(over: Partial<BookV> = {}, may: BookMay = ALL): BookV {
  return {
    showsCosts: true, may, store: { label: "Test store", ref: "0000", notices: [] },
    lines: [
      line("shingles", "Shingles", [priced("shingles", "38.9", "current", may)], { conversion: "MAT-2", coverageFromConstants: { constant: "MAT-2", sqFtPerBundle: "32.8" } }),
      line("starter", "Starter", [product({ recipeLine: "starter" }, may)]),
      line("hip_ridge", "Hip and ridge", []),
    ],
    ...over,
  };
}
const RATES: RateLine[] = [
  { id: "PRC-1", name: "Cash base rate", status: "Set", word: "Set", setters: ["Owner"], customizable: true, source: "signed", value: "385.00", signedValue: "385.00", may: { setRate: true, restoreRate: true } },
  { id: "PRC-2", name: "Insurance base rate", status: "Unset", word: "Unset", setters: ["Owner"], customizable: true, source: "unknown", may: { setRate: true, restoreRate: true } },
  { id: "LAB-1", name: "Labor per square", status: "Set", word: "Set", setters: ["Owner"], customizable: true, source: "custom", value: "105.00", signedValue: "100.00", may: { setRate: true, restoreRate: true } },
  { id: "LAB-2", name: "First pitch step", status: "Set", word: "Set", setters: ["Owner"], customizable: true, source: "signed", value: "7.00", signedValue: "7.00", may: { setRate: false, restoreRate: false } },
  { id: "PRC-6", name: "Margin", status: "Unset", word: "Unset", setters: ["Owner"], customizable: false, source: "unknown" },
];
const HIST: Record<string, RateHistoryRow[]> = { "LAB-1": [{ value_before: "100.00", value_after: "105.00", created_at: "2026-12-05T18:00:00.000Z" }] };
const data = (over: Partial<PricebookData> = {}): PricebookData => ({ book: book(), rates: { lines: RATES }, history: HIST, ...over });

type Role = "owner_admin" | "project_manager" | "estimator" | "general_contractor";
const bag = (over: { role?: Role; data?: PricebookData; ui?: Partial<UiState>; sheet?: Partial<SheetState>; act?: Partial<Actions>; online?: boolean; viewing?: boolean } = {}): Bag =>
  pricebookBag({ role: over.role ?? "owner_admin", timeZone: "America/Chicago", data: over.data ?? data(), ui: { ...NO_UI, ...over.ui }, sheet: { ...NO_SHEET, ...over.sheet }, act: { ...NO_ACTIONS, ...over.act }, online: over.online, viewing: over.viewing, office: { shSideCls: "x" } });
const spies = () => {
  const act = { ...NO_ACTIONS } as Record<string, unknown>;
  for (const k of Object.keys(NO_ACTIONS)) act[k] = vi.fn();
  return act as unknown as Actions & Record<keyof Actions, ReturnType<typeof vi.fn>>;
};
const rowsOfBag = (b: Bag) => b.pgRows as Array<Record<string, any>>;
const ratesOfBag = (b: Bag) => b.pgRates as Array<Record<string, any>>;

describe("the Pricebook bag's keys", () => {
  it("holds every key Page and PageAfter read, each defined, in every state", () => {
    expect(KEYS.length).toBeGreaterThan(60);
    const states: Array<[string, Bag]> = [
      ["loading", bag({ data: { book: "loading", rates: "loading", history: {} } })],
      ["unavailable", bag({ data: { book: "unavailable", rates: "unavailable", history: {} } })],
      ["denied", bag({ data: { book: "denied", rates: "denied", history: {} } })],
      ["empty", bag({ data: data({ book: book({ lines: [line("shingles", "Shingles", [])] }) }) })],
      ["owner", bag()], ["gc", bag({ role: "general_contractor", data: data({ book: book({}, GCM) }) })], ["sales", bag({ role: "estimator", data: data({ book: book({ showsCosts: false }, NONE) }) })],
      ...(["PGHIST", "PGPRICE", "PGPROD", "PGRATE", "PGIMP", "PGTARP"] as const).map((pop): [string, Bag] => [pop, bag({ sheet: { pop, sel: "p-shingles" } })]),
      ...(["products", "rates", "recipe", "hidden", "suppliers"]).map((tab): [string, Bag] => [tab, bag({ ui: { tab } })]),
    ];
    for (const [name, b] of states) for (const k of KEYS) expect(b[k], `${name}: ${k}`).not.toBeUndefined();
  });

  it("draws every state without throwing and without a sample's text", () => {
    for (const pop of ["", "PGHIST", "PGPRICE", "PGPROD", "PGRATE", "PGIMP", "PGTARP"] as const) {
      const b = bag({ sheet: { pop, sel: pop === "PGRATE" ? "PRC-1" : "p-shingles", F: { price: "1", value: "1" } } });
      const html = renderToString(createElement("div", null, Page(b), PageAfter(b)));
      expect(html).not.toMatch(/P-10\d\d|Lindgren|10:12 am|10:09 am|Daily check|daily check|Carson changed this/);
    }
  });
});

describe("Products and prices, by role", () => {
  it("the Owner sees the price column, the actions and the server's `may` on each row", () => {
    const b = bag();
    expect(b).toMatchObject({ pgOwner: true, pgMayPrice: true, pgReady: true, pgAddOff: false, pgStoreT: "Test store" });
    const rows = rowsOfBag(b);
    expect(rows.map((r) => r.line)).toEqual(["Shingles", "Starter", "Hip and ridge"]);
    expect(rows[0]).toMatchObject({ name: "Test shingles", priceT: "$38.90 per bundle", hasPrice: true, status: "Current", canEnter: true, custom: true, covT: "32.8 sq ft per bundle", covFixed: true });
    expect(rows[1]).toMatchObject({ priceT: "unknown: price not entered", hasPrice: false, status: "No price: unknown", custom: false, srcT: "" });
    expect(rows[2]).toMatchObject({ name: "No product", retired: true, canEnter: false, priceT: "No product on this line" });
  });

  it("a role the server gave no `may` has no control: with none, every action is off", () => {
    for (const may of [undefined, NONE]) {
      const none = book({ showsCosts: false }, NONE);
      const b = bag({ role: "estimator", data: data({ book: { ...none, may, lines: none.lines.map((l) => ({ ...l, products: l.products.map((p) => ({ ...p, may })) })) } }) });
      expect(b.pgMayPrice).toBe(false);
      for (const r of rowsOfBag(b)) expect(r.canEnter, r.line).toBe(false);
      expect(b.pgH).toEqual({});
    }
  });

  it("Sales with no costs reads states and no price anywhere in the bag", () => {
    const sales: BookV = { ...book({ showsCosts: false }, NONE), lines: [line("shingles", "Shingles", [product({ recipeLine: "shingles", state: "current" }, NONE)])] };
    const b = bag({ role: "estimator", data: data({ book: sales, rates: { lines: [] }, history: {} }) });
    expect(b.pgSales).toBe(true);
    expect(rowsOfBag(b)[0]).toMatchObject({ status: "Current", hasPrice: false, priceT: "unknown: price not entered" });
    expect(text(b).match(/.{20}\$\d.{10}/g)).toBeNull();
  });

  it("Sales and the Project manager granted the costs are drawn as the price role: no 'internal costs' note, no second line name, no Owner-only tab", () => {
    const GRANT: BookMay = { ...NONE, setPrice: true, flag: true, import: true };
    for (const role of ["estimator", "project_manager"] as const) {
      const b = bag({ role, data: data({ book: book({ showsCosts: true }, GRANT) }) });
      expect(b, role).toMatchObject({ pgSales: false, pgOwner: false, pgGc: false, pgMayPrice: true });
      expect(rowsOfBag(b)[0], role).toMatchObject({ priceT: "$38.90 per bundle", hasPrice: true });
      // The page draws the line name once: as the price role's button, not also as the Sales view's plain text.
      const html = renderToString(createElement("div", null, Page(b)));
      expect(html, role).not.toContain("Prices are internal costs");
      expect(html.match(/data-pg-line="p-shingles"/g), role).toHaveLength(1);
      expect([...html.matchAll(/<th scope="row">(.*?)<\/th>/g)][0]![1]!.replace(/<[^>]*>/g, "").match(/Shingles/g), role).toHaveLength(1);
      expect((b.pgTabs as Array<{ href: string }>).map((x) => x.href), role).not.toContain("#tab=hidden");
    }
    // Without the grant they are still the Sales view: the note, one plain line name, no price.
    for (const role of ["estimator", "project_manager"] as const) {
      const b = bag({ role, data: data({ book: book({ showsCosts: false }, NONE) }) });
      expect(b, role).toMatchObject({ pgSales: true, pgMayPrice: false });
      const html = renderToString(createElement("div", null, Page(b)));
      expect(html, role).toContain("Prices are internal costs");
      expect(html, role).not.toContain("data-pg-line");
      expect((b.pgTabs as Array<{ href: string }>).map((x) => x.href), role).toContain("#tab=hidden");
    }
  });

  it("seeing a price is split from changing one: showsCosts alone draws the prices, the book's `may` alone draws the write controls", () => {
    // The Owner viewing as an ungranted Sales (no costs): states only, the note, no price. Viewing as a granted Sales (showsCosts true, `may` absent from the book or all off): the
    // price column and the line-name button, no Import/Add block, no Actions, no "state, not price" note.
    const noMay = (): BookV => {
      const b = book({ showsCosts: true }, NONE);
      return { ...b, may: undefined, lines: b.lines.map((l) => ({ ...l, products: l.products.map((p) => ({ ...p, may: undefined })) })) };
    };
    const states: Array<[string, boolean, BookV]> = [
      ["granted Sales viewed, no may", true, noMay()],
      ["granted Sales viewed, may all off", true, book({ showsCosts: true }, NONE)],
    ];
    for (const [name, viewing, bk] of states) {
      for (const role of ["estimator", "project_manager"] as const) {
        const b = bag({ role, viewing, data: data({ book: bk }) });
        expect(b, `${name} ${role}`).toMatchObject({ pgSales: false, pgSeePrice: true, pgMayPrice: false });
        expect(rowsOfBag(b)[0], `${name} ${role}`).toMatchObject({ priceT: "$38.90 per bundle", hasPrice: true, canEnter: false });
        const html = renderToString(createElement("div", null, Page(b), PageAfter(b)));
        expect(html, `${name} ${role}`).toContain("Last good price");
        expect(html, `${name} ${role}`).toContain("$38.90");
        expect(html.match(/data-pg-line="p-shingles"/g), `${name} ${role}`).toHaveLength(1);
        expect(html, `${name} ${role}`).not.toContain("Prices are internal costs");
        expect(html, `${name} ${role}`).not.toContain("Import prices");
        expect(html, `${name} ${role}`).not.toContain("+ Add product");
        expect(html, `${name} ${role}`).not.toContain("Enter price");
      }
    }
    // The Owner viewing as an ungranted Sales: the book has no costs.
    const gabe = bag({ role: "estimator", viewing: true, data: data({ book: book({ showsCosts: false }, NONE) }) });
    expect(gabe).toMatchObject({ pgSales: true, pgSeePrice: false, pgMayPrice: false });
    const gh = renderToString(createElement("div", null, Page(gabe)));
    expect(gh).toContain("Prices are internal costs");
    expect(gh).not.toContain("$38.90");
    // The Owner viewing as Jaran (the General contractor): his book shows supplier prices (seesSupplierPrices: he holds pricebook.price), `may` absent while
    // viewing: the prices draw, no write control, no "state, not price" note.
    const noMayGc = noMay();
    const jaran = bag({ role: "general_contractor", viewing: true, data: data({ book: noMayGc }) });
    expect(jaran).toMatchObject({ pgSales: false, pgSeePrice: true, pgMayPrice: false });
    expect(rowsOfBag(jaran)[0]).toMatchObject({ priceT: "$38.90 per bundle", hasPrice: true, canEnter: false });
    const jh = renderToString(createElement("div", null, Page(jaran), PageAfter(jaran)));
    expect(jh).toContain("$38.90");
    expect(jh).not.toContain("Prices are internal costs");
    expect(jh).not.toContain("Import prices");
    expect(jh).not.toContain("+ Add product");
    expect(jh).not.toContain("Enter price");
    // The write block still follows the flag: costs and `import` draw it, the Owner viewing as him included.
    const owner = bag({ viewing: true, data: data({ book: book({}, ALL) }) });
    expect(owner).toMatchObject({ pgSeePrice: true, pgMayPrice: true });
    expect(renderToString(createElement("div", null, Page(owner)))).toContain("Import prices");
  });

  it("Retire's press asks the page to retire the open product, and the write sends { active: false, revision } to its PATCH", async () => {
    const act = spies();
    const b = bag({ data: data({ book: book({}, ALL) }), sheet: { pop: "PGHIST", sel: "p-shingles" }, act });
    (b.pgHRetire as () => void)();
    expect(act.retire).toHaveBeenCalledWith("p-shingles");
    expect(act.held).not.toHaveBeenCalled();
  });

  it("the General contractor sees prices and flags, not the product's edit or add", () => {
    const b = bag({ role: "general_contractor", data: data({ book: book({}, GCM) }), sheet: { pop: "PGHIST", sel: "p-shingles" } });
    expect(b).toMatchObject({ pgGc: true, pgMayPrice: true });
    expect(rowsOfBag(b)[0]!.canEnter).toBe(true);
    expect(b.pgH).toMatchObject({ canEnter: true, canRestore: true, owner: true });
    // The tab list has no Hidden conditions for him.
    expect((b.pgTabs as Array<{ label: string }>).map((x) => x.label)).toEqual(["Products and prices", "Rates", "Recipe", "Suppliers"]);
    // Add is held for him: the press says "not built yet".
    const act = spies();
    bag({ role: "general_contractor", data: data({ book: book({}, GCM) }), act }).pgAdd?.();
    expect(act.held).toHaveBeenCalledTimes(1);
    expect(act.openAdd).not.toHaveBeenCalled();
  });

  it("unknown never shows as $0.00: no price, a restored price and a retired line all read unknown or none", () => {
    const restored: ProductV = { ...priced("shingles", "38.9"), state: "missing", unitPrice: undefined, lastGood: null, history: [{ id: "e2", kind: "restored_default", price: null, source: null, observedAt: null, reason: "Restored", importFile: null, enteredAt: "2026-12-02T18:05:00.000Z" }, ...priced("shingles", "38.9").history!] };
    const b = bag({ data: data({ book: book({ lines: [line("shingles", "Shingles", [restored])] }) }), sheet: { pop: "PGHIST", sel: "p-shingles" } });
    const r = rowsOfBag(b)[0]!;
    expect(r).toMatchObject({ priceT: "unknown: price not entered", hasPrice: false, status: "No price: unknown", custom: false });
    expect(text(b)).not.toMatch(/\$0\.00|\$0\b/);
    const h = b.pgH as Record<string, any>;
    expect(h.rows[0].t).toBe("Default restored: the price now reads unknown");
    expect(h.canRestore).toBe(false);
    expect(h.title).toBe("Shingles · Test shingles");
  });

  it("a product marked unavailable reads unknown for its price; the last good price is only in the price sheet and the history", () => {
    const flagged = { ...priced("shingles", "38.9", "unavailable"), flag: { kind: "unavailable" as const, reason: "Out of stock at the store" } };
    const b = bag({ data: data({ book: book({ lines: [line("shingles", "Shingles", [flagged])] }) }), sheet: { pop: "PGPRICE", sel: "p-shingles" } });
    const r = rowsOfBag(b)[0]!;
    expect(r).toMatchObject({ status: "Unavailable", hasPrice: false, priceT: "unknown: marked unavailable", srcT: expect.any(String), custom: false, customT: "", hasLast: true });
    expect(r.priceT).not.toMatch(/\$/);
    expect(b.pgP).toMatchObject({ cur: expect.stringContaining("Last good price: $38.90 per bundle") });
    // The history still lists it, and Restore the default still applies (a price is on file).
    const h = bag({ data: data({ book: book({ lines: [line("shingles", "Shingles", [flagged])] }) }), sheet: { pop: "PGHIST", sel: "p-shingles" } });
    expect((h.pgH as { rows: Array<{ t: string }>; canRestore: boolean }).rows.map((e) => e.t)).toContain("$38.90 per bundle · receipt");
    expect((h.pgH as { canRestore: boolean }).canRestore).toBe(true);
    // A stale product keeps its price on the row.
    const stale = bag({ data: data({ book: book({ lines: [line("shingles", "Shingles", [{ ...priced("shingles", "38.9", "stale"), flag: { kind: "stale" as const, reason: "x" } }])] }) }) });
    expect(rowsOfBag(stale)[0]).toMatchObject({ hasPrice: true, priceT: "$38.90 per bundle" });
  });

  it("a control the person may not use says why, never 'not built yet'; the engine's gaps keep that word", () => {
    const act = spies();
    // The Owner viewing as someone else: every control off, and it says so.
    const v = bag({ viewing: true, act, data: data({ book: book({}, ALL) }) });
    (v.pgAdd as () => void)();
    (v.pgImpOpen as () => void)();
    expect(act.held.mock.calls.map((c) => c[0])).toEqual(["viewing", "viewing"]);
    // A role the server's `may` refuses: "role".
    const act2 = spies();
    const s = bag({ role: "estimator", act: act2, data: data({ book: book({ showsCosts: true }, NONE) }) });
    (s.pgAdd as () => void)();
    (s.pgImpOpen as () => void)();
    (s.pgImpGo as () => void)();
    expect(act2.held.mock.calls.map((c) => c[0])).toEqual(["role", "role", "role"]);
    const act3 = spies();
    const t3 = bag({ role: "project_manager", act: act3, ui: { tab: "hidden" }, data: data({ book: book({}, NONE), standing: "denied" }) });
    (t3.pgTarpOpen as () => void)();
    expect(act3.held.mock.calls.map((c) => c[0])).toEqual(["role"]);
    // An engine gap (adding a product for the General contractor) is "not built yet": no reason. Adding a supplier on this tab is held for him ("role": permissions.md:107, A43b, an open item for Carson) and opens no sheet.
    const act4 = spies();
    const g = bag({ role: "general_contractor", act: act4, ui: { tab: "suppliers" }, data: data({ book: book({}, GCM) }) });
    (g.pgSupAdd as () => void)();
    (g.pgAdd as () => void)();
    expect(act4.held.mock.calls.map((c) => c[0])).toEqual(["role", undefined]);
    expect(act4.openSupAdd).not.toHaveBeenCalled();
    // A person whose book says `suppliers` opens the sheet (A43b T2).
    const act5 = spies();
    const o = bag({ role: "owner_admin", act: act5, ui: { tab: "suppliers" }, data: data({ book: book({}, ALL) }) });
    (o.pgSupAdd as () => void)();
    expect(act5.openSupAdd).toHaveBeenCalledTimes(1);
  });

  it("a fragment that is not valid percent-encoding names nothing and does not throw", () => {
    expect(() => parseHash("#tab=%")).not.toThrow();
    expect(parseHash("#tab=%")).toEqual({ tab: "", sku: "" });
    expect(parseHash("#sku=%E0%A4%A")).toEqual({ tab: "", sku: "" });
    expect(parseHash("")).toEqual({ tab: "", sku: "" });
    expect(parseHash("#tab=rates&sku=ABC%2D1")).toEqual({ tab: "rates", sku: "ABC-1" });
    expect(parseHash("#suppliers")).toEqual({ tab: "suppliers", sku: "" });
    expect(parseHash("#tab=nonsense")).toEqual({ tab: "", sku: "" });
  });

  it("a product with a hand flag reads Stale or Unavailable, and Re-enter price now", () => {
    const flagged = { ...priced("shingles", "38.9", "stale"), flag: { kind: "stale", reason: "Shelf tag changed" } };
    const b = bag({ data: data({ book: book({ lines: [line("shingles", "Shingles", [flagged])] }) }) });
    expect(rowsOfBag(b)[0]).toMatchObject({ status: "Stale", markOn: true, enterLabel: "Re-enter price now…" });
    const f = bag({ data: data({ book: book({ lines: [line("shingles", "Shingles", [flagged])] }) }), ui: { filter: "stale" } });
    expect(rowsOfBag(f)).toHaveLength(1);
    expect(f.pgNoneT).toBe("No line is marked stale.");
    expect(rowsOfBag(bag({ ui: { filter: "noprice" } }))).toHaveLength(1);
  });

  it("the first-use panel, the loading panel and the unavailable panel are each alone", () => {
    expect(bag({ data: data({ book: book({ lines: [line("shingles", "Shingles", [])] }) }) })).toMatchObject({ pgFirst: true, pgReady: false, pgFirstT: "No products yet. Add one for each recipe line.", pgFirstA: "Add product" });
    expect(bag({ data: data({ book: "loading" }) })).toMatchObject({ pgLoading: true, pgReady: false, pgFirst: false, pgUnavailable: false });
    expect(bag({ data: data({ book: "unavailable" }) })).toMatchObject({ pgUnavailable: true, pgReady: false, pgLoading: false });
    expect(bag({ data: data({ book: "denied" }) })).toMatchObject({ shPageDenied: true, shPageOk: false });
  });

  it("a refused read of the book leaves the rates standing, and the other way round", () => {
    const rates = bag({ ui: { tab: "rates" }, data: data({ book: "unavailable" }) });
    expect(ratesOfBag(rates).length).toBeGreaterThan(0);
    const products = bag({ data: data({ rates: "unavailable" }) });
    expect(products.pgReady).toBe(true);
    expect(bag({ data: data({ rates: "unavailable" }) }).pgRateNote).toBe("The rates cannot be shown right now. That is not the same as none.");
  });

  it("the Owner viewing as someone else has every control off", () => {
    const b = bag({ viewing: true });
    for (const r of rowsOfBag(b)) expect(r.canEnter, r.line).toBe(false);
    for (const r of ratesOfBag(b)) expect([r.canChange, r.canRestore], r.id).toEqual([false, false]);
    expect(b.pgAdd).not.toBeUndefined();
  });

  it("the add sheet lists the lines with no product, and an edit of a priced product fixes unit and coverage", () => {
    const add = bag({ sheet: { pop: "PGPROD", sel: "", F: { line: "", name: "" } } });
    expect(add.pgPr).toMatchObject({ add: true, edit: false, many: false, one: true, lineT: "Hip and ridge", title: "Add product" });
    const edit = bag({ sheet: { pop: "PGPROD", sel: "p-shingles", F: { name: "Test shingles", active: "true" } } });
    expect(edit.pgPr).toMatchObject({ edit: true, fixed: true, free: false, title: "Edit product · Shingles", unitT: "bundle", activeT: "Active" });
    const off = bag({ sheet: { pop: "PGPROD", sel: "p-shingles", F: { active: "false" } } });
    expect((off.pgPr as Record<string, unknown>).activeT).toBe("Not active");
  });

  it("the price sheet names the last good price and the sources; a connection loss holds Save and says why", () => {
    const b = bag({ sheet: { pop: "PGPRICE", sel: "p-shingles", F: { price: "", source: "receipt" } }, online: false });
    expect(b.pgP).toMatchObject({ title: "Enter price · Shingles", perL: "Price per bundle, dollars" });
    expect((b.pgP as Record<string, string>).cur).toContain("$38.90 per bundle");
    expect((b.pgSrcs as Array<{ label: string; pressed: string }>).map((s) => [s.label, s.pressed])).toEqual([["Receipt", "true"], ["Shelf tag", "false"], ["Phone quote", "false"], ["Store web listing", "false"]]);
    expect(b.pgBusy).toBe(true);
    expect(b.pgOffPrice).toBe("Entering a price needs a connection. Nothing was saved.");
    expect(bag({ sheet: { pop: "PGPRICE", sel: "p-shingles", msg: "This product has no price to restore: it already reads unknown." } }).pgOffPrice).toBe("This product has no price to restore: it already reads unknown.");
  });
});

describe("Rates, by role", () => {
  it("the Owner sees every line; value, custom, unknown and read-only follow the server's `may`", () => {
    const rows = ratesOfBag(bag({ ui: { tab: "rates" } }));
    expect(rows.map((r) => r.id)).toEqual(["PRC-1", "PRC-2", "LAB-2", "LAB-1", "PRC-6"]);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    expect(byId["PRC-1"]).toMatchObject({ hasVal: true, val: "$385.00 per square", canChange: true, canRestore: false, readOnly: false });
    expect(byId["PRC-2"]).toMatchObject({ isUnk: true, hasVal: false, val: "unknown" });
    expect(byId["LAB-1"]).toMatchObject({ isCustom: true, cval: "$105.00 per square", cdef: "The signed default is $100.00 per square · LAB-1", canChange: true, canRestore: true, hasH: true });
    expect(byId["LAB-1"]!.hRows[0]).toMatchObject({ t: "Changed: $105.00 per square" });
    expect(byId["LAB-2"]).toMatchObject({ canChange: false, readOnly: true, notPrice: true });
    expect(byId["PRC-6"]).toMatchObject({ isUnk: true, readOnly: true, canChange: false });
  });

  it("a role is not drawn a line it is sent no value of", () => {
    const lines: RateLine[] = [
      { ...RATES[0]!, value: undefined, signedValue: undefined, may: { setRate: false, restoreRate: false } },
      { ...RATES[3]! },
      { ...RATES[4]! },
    ];
    const rows = ratesOfBag(bag({ role: "project_manager", ui: { tab: "rates" }, data: data({ rates: { lines } }) }));
    expect(rows.map((r) => r.id)).toEqual(["LAB-2"]);
  });

  it("the Owner's history toggle and the sheets are keyed by the rate line", () => {
    const act = spies();
    const rows = ratesOfBag(bag({ ui: { tab: "rates", rateHist: { "LAB-1": true } }, act }));
    expect(rows.find((r) => r.id === "LAB-1")).toMatchObject({ hOpen: "true", hShow: true });
    rows.find((r) => r.id === "LAB-1")!.hToggle();
    rows.find((r) => r.id === "LAB-1")!.change({});
    rows.find((r) => r.id === "LAB-1")!.restore();
    expect([act.toggleRateHist.mock.calls[0], act.openRate.mock.calls[0]?.[0], act.restoreRate.mock.calls[0]]).toEqual([["LAB-1"], "LAB-1", ["LAB-1"]]);
    const sheet = bag({ sheet: { pop: "PGRATE", sel: "LAB-1", F: { value: "" } } });
    expect(sheet.pgR).toMatchObject({ title: "Change a rate · Labor per square", label: "New value, dollars per square", propose: false, notPrice: false });
    expect((sheet.pgR as Record<string, string>).def).toBe("Default: $100.00 per square · LAB-1 · on the signed list");
  });
});

const RECIPE = {
  id: "oc-duration", version: "r1-unvalidated", validated: false, productLine: "Test shingle line",
  lines: [
    { key: "shingles", label: "Shingles", basis: "area", drivers: ["roof_area"], packageUnit: "bundle", conversion: "MAT-2", waste: "QTY-3" },
    { key: "starter", label: "Starter", basis: "linear", drivers: ["eave", "rake"], packageUnit: "bundle", conversion: "product", waste: "QTY-3" },
    { key: "hip_ridge", label: "Hip and ridge", basis: "linear", drivers: ["hip", "ridge"], packageUnit: "bundle", conversion: "product", waste: "QTY-3" },
  ],
};
const STANDING = { standingPrices: [{ id: "s1", label: "Emergency tarp", state: "set" as const, price: "450.00", note: "Up to 400 sq ft", enteredAt: "2026-12-05T18:00:00.000Z" }], history: [] };

describe("Recipe, standing price and import entry (T2b)", () => {
  const rec = (over: Partial<PricebookData> = {}, role: Role = "owner_admin", may: BookMay = ALL) => bag({ role, ui: { tab: "recipe" }, data: data({ book: book({ recipe: RECIPE }, may), ...over }) });

  it("the Recipe tab lists the recipe's lines with the line's product, driver and coverage; the ordered column is a dash, never 0", () => {
    const rows = rec().pgRecipe as Array<Record<string, string>>;
    expect(rows.map((r) => r.line)).toEqual(["Shingles", "Starter", "Hip and ridge"]);
    expect(rows[0]).toMatchObject({ name: "Test shingles", driver: "Roof area", cov: "32.8 sq ft per bundle", pack: "whole bundles, rounded up", ordered: "—" });
    expect(rows[1]).toMatchObject({ name: "Test starter", driver: "Eave, rake", cov: "coverage not entered: unknown" });
    expect(rows[2]).toMatchObject({ name: "No product" });
    expect(rec().pgRecipeCap).toBe("Test shingle line · version r1-unvalidated · not validated");
    expect(text(rec())).not.toContain("$0.00");
  });
  it("with no recipe in the book the tab is empty and says so", () => {
    const b = bag({ ui: { tab: "recipe" } });
    expect(b.pgRecipe).toEqual([]);
    expect(b.pgRecipeCap).toBe("The recipe lines are not listed here yet.");
  });

  it("the Owner sees the standing price the route sent, in dollars; its sheet opens and Save is the page's", () => {
    const open = vi.fn();
    const held = vi.fn();
    const b = bag({ ui: { tab: "hidden" }, data: data({ book: book({ recipe: RECIPE }), standing: STANDING }), act: { openTarp: open, held } });
    expect(b.pgTarp).toEqual({ has: true, t: "$450.00", covers: "Up to 400 sq ft", m: "Dec 5, 2026" });
    expect(b).toMatchObject({ pgTarpNone: false, pgTarpLabel: "Change the standing price…" });
    (b.pgTarpOpen as () => void)();
    expect(open).toHaveBeenCalledTimes(1);
    expect(held).not.toHaveBeenCalled();
  });
  it("no standing price yet reads Set the standing price; a price the route sent as unknown is never $0.00; a failed read is not drawn as none set", () => {
    const none = bag({ ui: { tab: "hidden" }, data: data({ standing: { standingPrices: [], history: [] } }) });
    expect(none).toMatchObject({ pgTarp: { has: false }, pgTarpNone: true, pgTarpLabel: "Set the standing price…" });
    const unk = bag({ ui: { tab: "hidden" }, data: data({ standing: { standingPrices: [{ ...STANDING.standingPrices[0]!, state: "unknown", price: null }], history: [] } }) });
    expect(unk.pgTarp).toEqual({ has: false });
    expect(text(unk)).not.toContain("$0.00");
    const failed = bag({ ui: { tab: "hidden" }, data: data({ standing: "unavailable" }) });
    expect(failed).toMatchObject({ pgTarpNone: false, pgTarp: { has: true, t: "unknown" } });
    const held = vi.fn();
    const f2 = bag({ ui: { tab: "hidden" }, data: data({ standing: "unavailable" }), act: { held, openTarp: vi.fn() } });
    (f2.pgTarpOpen as () => void)();
    expect(held).toHaveBeenCalled();
  });
  it("a role the server gave no `standing` flag, and the Owner viewing as someone else, cannot open or save it", () => {
    for (const [role, may, viewing] of [["estimator", { ...ALL, standing: false }, false], ["project_manager", NONE, false], ["owner_admin", ALL, true]] as const) {
      const open = vi.fn();
      const held = vi.fn();
      const b = bag({ role, viewing, ui: { tab: "hidden" }, data: data({ book: book({}, may), standing: "denied" }), act: { openTarp: open, held } });
      (b.pgTarpOpen as () => void)();
      expect(open, role).not.toHaveBeenCalled();
      expect(held, role).toHaveBeenCalled();
      expect(b.pgTarp, role).toEqual({ has: false });
      expect((b.shp as Record<string, boolean>).PGTARP, role).toBe(false);
    }
    // Sales and the Project manager who see no costs get the board's own "Owner only." (pgSales); the General contractor has no tab. (T1 had this for any role with no rights; the
    // split rule, A43 review: a role that sees the prices is drawn as the price role whatever it may change, so only showsCosts false is the Sales view.)
    expect(bag({ role: "estimator", ui: { tab: "hidden" }, data: data({ book: book({ showsCosts: false }, NONE), standing: "denied" }) })).toMatchObject({ pgSales: true, pgOwner: false, pgSeePrice: false });
    expect(bag({ role: "estimator", ui: { tab: "hidden" }, data: data({ book: book({}, NONE), standing: "denied" }) })).toMatchObject({ pgSales: false, pgOwner: false, pgSeePrice: true, pgMayPrice: false });
    expect((bag({ role: "general_contractor", data: data({ book: book({}, GCM) }) }).pgTabs as Array<{ href: string }>).map((x) => x.href)).not.toContain("#tab=hidden");
    // The sheet shows only when the flag is true.
    expect((bag({ sheet: { pop: "PGTARP" } }).shp as Record<string, boolean>).PGTARP).toBe(true);
  });
  it("the standing price's own words: amount and covers are required by the page's save", () => {
    const b = bag({ sheet: { pop: "PGTARP", F: { amount: "", covers: "" } } });
    expect((b.shp as Record<string, boolean>).PGTARP).toBe(true);
    expect(b.pgOffTarp).toBe("");
  });

  it("the import entry shows only with `may.import`: a role with costs but without it sees no Import prices block and its sheet never draws", () => {
    const noImp: BookMay = { ...ALL, import: false };
    const b = bag({ role: "estimator", data: data({ book: book({}, noImp) }), sheet: { pop: "PGIMP" } });
    expect(b.pgMayPrice).toBe(false);
    expect((b.shp as Record<string, boolean>).PGIMP).toBe(false);
    const html = renderToString(createElement("div", null, Page(b), PageAfter(b)));
    expect(html).not.toContain("Import prices");
    const ok = bag({ data: data({ book: book({}, ALL) }), sheet: { pop: "PGIMP" } });
    expect(ok.pgMayPrice).toBe(true);
    expect((ok.shp as Record<string, boolean>).PGIMP).toBe(true);
    expect(renderToString(createElement("div", null, Page(ok), PageAfter(ok)))).toContain("Import prices");
  });
});

describe("the writes", () => {
  const gate = (book: BookMay | undefined = ALL, viewing = false): Gate => ({ book, viewing });
  const ok = (body: unknown = {}) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  const calls = () => {
    const f = vi.fn(async (_u: string, _i?: RequestInit) => ok());
    return f as unknown as typeof fetch & typeof f;
  };
  const sent = (f: ReturnType<typeof calls>, n = 0) => ({ url: f.mock.calls[n]![0] as string, method: f.mock.calls[n]![1]!.method, body: JSON.parse(String(f.mock.calls[n]![1]!.body)) });

  it("money goes through the exact parser: dollars text, never a float, never zero", () => {
    expect(dollarsOf("$42.5")).toBe("42.50");
    expect(dollarsOf("1,042")).toBe("1042.00");
    for (const bad of ["", "0", "0.00", "-3", "4.999", "abc", "1e3"]) expect(dollarsOf(bad), bad).toBeNull();
    // Only a well-formed amount: a stray comma or space never joins two digits into a bigger number.
    for (const [raw, want] of [["42", "42.00"], [" $42.50 ", "42.50"], ["$1,042.5", "1042.50"], ["12,345,678.90", "12345678.90"], ["1042.07", "1042.07"]] as const) expect(dollarsOf(raw), raw).toBe(want);
    for (const bad of ["1,5", "4 2", "1,04", "1,0422", ",100", "100,", "1,,000", "$ 42", "$$42", "42.", ".50", "4.2.1", "1 042", "42 .50", "$", " ", "1,000,00", "٤٢"]) expect(dollarsOf(bad), bad).toBeNull();
  });

  it("a pitch (LAB-2, LAB-4) is a plain decimal: no dollar sign, no comma, never zero", () => {
    for (const [raw, want] of [["7", "7.00"], ["7.5", "7.50"], [" 7.00 ", "7.00"], ["12.25", "12.25"], ["0.5", "0.50"]] as const) expect(pitchOf(raw), raw).toBe(want);
    for (const bad of ["", "0", "0.00", "$7", "$7.00", "1,000", "1,5", "7.001", "-7", "7.", ".5", "7 5", "abc", "1e1", "٧"]) expect(pitchOf(bad), bad).toBeNull();
    // Dollars still take the sign and the groups; the two parsers are not the same rule.
    expect(dollarsOf("$7.00")).toBe("7.00");
  });

  it("Retire sends { active: false, revision } to the product's PATCH and nothing else; a refused write sends nothing", async () => {
    const f = calls();
    await retireProduct(f, gate(), { id: "p-shingles", revision: 3 });
    expect(sent(f, 0)).toMatchObject({ method: "PATCH", url: "/api/pricebook/products/p-shingles", body: { active: false, revision: 3 } });
    expect(Object.keys(sent(f, 0).body).sort()).toEqual(["active", "revision"]);
    const g = calls();
    expect(await retireProduct(g, gate(NONE), { id: "p1", revision: 1 })).toMatchObject({ ok: false, status: 403 });
    expect(await retireProduct(g, gate(ALL, true), { id: "p1", revision: 1 })).toMatchObject({ ok: false, code: "viewing" });
  });


  it("every POST carries the body key it was given, and a refused write sends nothing", async () => {
    const f = calls();
    await enterPrice(f, gate(), { id: "p1", price: "42.5", source: "receipt", key: "key-price-1" });
    await flagProduct(f, gate(), { id: "p1", kind: "stale", reason: "Shelf tag changed", key: "key-flag-1" });
    await restoreProduct(f, gate(), { id: "p1", key: "key-restore-1" });
    await addProduct(f, gate(), { recipeLine: "starter", packageUnit: "bundle", name: "Test", sku: "", coverage: "", coverageSource: "", key: "key-add-1" });
    await restoreRate(f, { may: { setRate: true, restoreRate: true }, viewing: false }, { id: "LAB-1", key: "key-rate-1" });
    await setRate(f, { may: { setRate: true, restoreRate: true }, viewing: false }, { id: "LAB-1", value: "105.00", key: "key-rate-2" });
    const all = [0, 1, 2, 3, 4, 5].map((n) => sent(f, n));
    expect(all.map((x) => [x.method, x.url])).toEqual([
      ["POST", "/api/pricebook/products/p1/prices"], ["POST", "/api/pricebook/products/p1/flags"], ["POST", "/api/pricebook/products/p1/restore"], ["POST", "/api/pricebook/products"],
      ["POST", "/api/rates/LAB-1/restore"], ["PUT", "/api/rates/LAB-1"],
    ]);
    expect(all.map((x) => x.body.key)).toEqual(["key-price-1", "key-flag-1", "key-restore-1", "key-add-1", "key-rate-1", "key-rate-2"]);
    expect(all[0]!.body).toEqual({ key: "key-price-1", price: "42.50", source: "receipt" });
    // A write the server's flag does not allow, an empty price and the Owner viewing as someone else send nothing.
    const g = calls();
    expect(await enterPrice(g, gate(NONE), { id: "p1", price: "1", source: "receipt", key: "k-12345678" })).toMatchObject({ ok: false, status: 403 });
    expect(await enterPrice(g, gate(ALL), { id: "p1", price: "", source: "receipt", key: "k-12345678" })).toMatchObject({ ok: false, status: 400 });
    expect(await restoreProduct(g, gate(ALL, true), { id: "p1", key: "k-12345678" })).toMatchObject({ ok: false, code: "viewing" });
    expect(await editProduct(g, gate({ ...ALL, edit: false }), { id: "p1", revision: 1, name: "x", sku: "", active: true })).toMatchObject({ ok: false, status: 403 });
    expect(await setRate(g, { may: { setRate: false, restoreRate: false }, viewing: false }, { id: "LAB-2", value: "7.00", key: "k-12345678" })).toMatchObject({ ok: false, status: 403 });
    expect(g).not.toHaveBeenCalled();
  });

  it("a 409's code is told, and read as a refusal, never a success", async () => {
    const refused = (code: string) => vi.fn(async () => new Response(JSON.stringify({ error: code, message: "Server's sentence." }), { status: 409 })) as unknown as typeof fetch;
    for (const code of ["key_reused", "duplicate", "no_price", "no_custom", "signed_wins", "fingerprint_mismatch"]) {
      const r = await restoreProduct(refused(code), gate(), { id: "p1", key: "k-12345678" });
      expect(r, code).toMatchObject({ ok: false, status: 409, code });
    }
    const { refusalText } = await import("../../app/pages/pricebook/writes");
    expect(refusalText({ ok: false, status: 409, code: "no_price", message: "x" })).toBe("This product has no price to restore: it already reads unknown.");
    expect(refusalText({ ok: false, status: 409, code: "no_custom", message: "x" })).toBe("This rate has no custom price to restore.");
    expect(refusalText({ ok: false, status: 400, code: "invalid", message: "Plain." })).toBe("Plain.");
  });
});

describe("the page's own words and its first render", () => {
  const dir = join(__dirname, "../../app/pages/pricebook");
  const code = readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f)).map((f) => readFileSync(join(dir, f), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n")).join("\n");
  const words = [...code.matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string);

  it("every sentence this page writes is a key in both word files, with the same value markers", () => {
    expect(words.length).toBeGreaterThan(80);
    for (const w of words) {
      const k = wordKey(w);
      expect((en as Record<string, string>)[k], `en ${k}`).toBe(w);
      expect((es as Record<string, string>)[k], `es ${k}`).toBeTruthy();
      expect([...((es as Record<string, string>)[k] ?? "").matchAll(/\{\d#?\}/g)].map((m) => m[0]).sort(), `markers ${k}`).toEqual([...w.matchAll(/\{\d#?\}/g)].map((m) => m[0]).sort());
    }
  });

  it("the first render does not depend on the clock", () => {
    const html = (at: string) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(at));
      try {
        return renderToString(createElement(StaticRouter, { location: "/pricebook" }, createElement(Pricebook, { office: {}, role: "owner_admin", timeZone: "America/Chicago" })));
      } finally {
        vi.useRealTimers();
      }
    };
    const a = html("2026-12-09T18:05:59Z");
    expect(html("2026-12-10T18:06:00Z")).toBe(a);
    expect(a.replace(/<[^>]*>/g, " ")).not.toMatch(/December|Wednesday|as of|\d{1,2}:\d{2}\s?[ap]m/i);
  });

  it("the route imports no server module (the client bundle holds none)", () => {
    const seen = new Set<string>();
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = readFileSync(file, "utf8").replace(/import type[\s\S]*?from\s+"[^"]+";/g, "");
      for (const m of src.matchAll(/from\s+"([^"]+)"/g)) {
        const spec = m[1]!;
        expect(spec, `${file} imports ${spec}`).not.toMatch(/server|\/db|pg$|better-auth|pg-boss/);
        if (!spec.startsWith(".") || /\?url$/.test(spec)) continue;
        const base = resolve(dirname(file), spec);
        const found = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((ext) => base + ext).find((f) => /\.(ts|tsx)$/.test(f) && existsSync(f));
        if (found) walk(found);
      }
    };
    walk(resolve(__dirname, "../../app/routes/pricebook.tsx"));
    expect(seen.size).toBeGreaterThan(5);
  });
});

// ---- A43b T2: the Suppliers tab
const SUPS = { suppliers: [
  { id: "s1", name: "Test store one", kind: "menards", phone: "605-555-0100", note: "Pickup at the desk", active: true, revision: 1 },
  { id: "s2", name: "Test local yard", kind: "local", phone: null, note: null, active: true, revision: 3 },
] };
const SUPS_ONLY: BookMay = { ...NONE, suppliers: true, suppliersRead: true };
const PRICE_ONLY: BookMay = { ...NONE, setPrice: true, restore: true, flag: true, import: true, add: true, edit: true };
const sup = (over: Parameters<typeof bag>[0] = {}) => bag({ ui: { tab: "suppliers" }, ...over });
const sups = (b: Bag) => b.pgSups as Array<Record<string, any>>;

describe("the Suppliers tab (A43b T2)", () => {
  it("draws name, kind word, phone and note from GET /api/suppliers, and no Store ID chip (Project Materials has no such rule)", () => {
    const b = sup({ data: data({ suppliers: SUPS }) });
    expect(sups(b).map((r) => [r.name, r.kind, r.more, r.hasMore, r.west])).toEqual([
      ["Test store one", "Store pickup", "605-555-0100 · Pickup at the desk", true, false],
      ["Test local yard", "Local supplier", "", false, false],
    ]);
    expect(sups(b)[0]!.editAria).toBe("Edit Test store one");
  });
  it("a role the book does not let list them gets no rows (the page draws its note line), and the data layer makes no call", async () => {
    const b = sup({ role: "estimator", data: data({ book: book({ showsCosts: false }, NONE), suppliers: "denied" }) });
    expect(sups(b)).toEqual([]);
    expect(b).toMatchObject({ pgSales: true, pgMayPrice: false });
    const { readAll } = await import("../../app/pages/pricebook/data");
    const urls: string[] = [];
    const real = globalThis.fetch;
    const body = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json" } });
    globalThis.fetch = (async (u: string) => {
      urls.push(String(u));
      return u.startsWith("/api/pricebook") && !u.includes("standing") ? body({ showsCosts: false, may: NONE, store: { label: null, ref: null, notices: [] }, lines: [] }) : u === "/api/suppliers" ? body(SUPS) : body({ settings: [] });
    }) as typeof fetch;
    try {
      expect((await readAll()).suppliers).toBe("denied");
      expect(urls).not.toContain("/api/suppliers");
      urls.length = 0;
      // The same answer with the read flag on: the list is read.
      globalThis.fetch = (async (u: string) => {
        urls.push(String(u));
        return u === "/api/pricebook" ? body({ showsCosts: false, may: { ...NONE, suppliersRead: true }, store: { label: null, ref: null, notices: [] }, lines: [] }) : u === "/api/suppliers" ? body(SUPS) : body({ settings: [] });
      }) as typeof fetch;
      expect((await readAll()).suppliers).toEqual(SUPS);
      expect(urls).toContain("/api/suppliers");
    } finally {
      globalThis.fetch = real;
    }
  });
  it("the write key follows the suppliers right on this tab and the price right on every other tab, both ways, with no control of the other kind", () => {
    const only = (tab: string, may: BookMay) => bag({ role: "general_contractor", ui: { tab }, data: data({ book: book({}, may), suppliers: SUPS }) });
    for (const tab of ["products", "rates", "recipe", "suppliers"]) {
      expect(only(tab, SUPS_ONLY).pgMayPrice, `suppliers right only, ${tab}`).toBe(tab === "suppliers");
      expect(only(tab, PRICE_ONLY).pgMayPrice, `price right only, ${tab}`).toBe(tab !== "suppliers");
    }
    // The suppliers-only person's header controls (the page draws them with the key) write nothing: they say the role does not change this.
    const act = spies();
    const b = bag({ role: "owner_admin", act, ui: { tab: "suppliers" }, data: data({ book: book({}, SUPS_ONLY), suppliers: SUPS }) });
    (b.pgAdd as () => void)();
    (b.pgImpOpen as () => void)();
    expect(act.openAdd).not.toHaveBeenCalled();
    expect(act.openImport).not.toHaveBeenCalled();
    expect(act.held.mock.calls.map((c) => c[0])).toEqual(["role", "role"]);
    // The price-only person: no supplier control opens the sheet, and the press says why.
    const act2 = spies();
    const p = bag({ role: "general_contractor", act: act2, ui: { tab: "suppliers" }, data: data({ book: book({}, PRICE_ONLY), suppliers: SUPS }) });
    (p.pgSupAdd as () => void)();
    sups(p)[0]!.edit();
    expect(act2.openSupAdd).not.toHaveBeenCalled();
    expect(act2.openSupEdit).not.toHaveBeenCalled();
    expect(act2.held.mock.calls.map((c) => c[0])).toEqual(["role", "role"]);
  });
  it("Add and Edit open the P-75 sheet with the right; Edit is prefilled and the sheet's keys are the kit sheet's; nothing says 'not built yet'", () => {
    const act = spies();
    const b = sup({ act, data: data({ suppliers: SUPS }) });
    (b.pgSupAdd as () => void)();
    sups(b)[1]!.edit("e");
    expect(act.openSupAdd).toHaveBeenCalledTimes(1);
    expect(act.openSupEdit).toHaveBeenCalledWith("s2", "e");
    expect(act.held).not.toHaveBeenCalled();
    expect(b.kitSheetS).toBe(false);
    const add = sup({ data: data({ suppliers: SUPS }), sheet: { pop: "PGSUP", sel: "", F: { sname: "", kind: "menards", phone: "", note: "" } } });
    expect(add).toMatchObject({ kitSheetS: true, kitSheetId: "P-75", kitSheetTitle: "Add a supplier", kitOn: { P75: true }, kitF: { sname: "", phone: "", note: "" } });
    expect((add.kitSu as { kinds: Array<{ label: string; pressed: string }> }).kinds.map((k) => [k.label, k.pressed])).toEqual([["Store pickup", "true"], ["Local supplier", "false"], ["Other", "false"]]);
    const edit = sup({ data: data({ suppliers: SUPS }), sheet: { pop: "PGSUP", sel: "s1", F: { sname: "Test store one", kind: "menards", phone: "605-555-0100", note: "Pickup at the desk" }, E: { sname: "A supplier with this name exists." } } });
    expect(edit).toMatchObject({ kitSheetTitle: "Edit supplier", kitCloseAria: "Close edit supplier", kitF: { sname: "Test store one", phone: "605-555-0100", note: "Pickup at the desk" }, kitBad: { sname: "true" }, kitErr: { sname: "A supplier with this name exists." } });
    for (const k of ["kitSuSave", "kitIn"]) expect(edit[k], k).toBeTruthy();
    // The Owner viewing as someone else: the controls are off and say so.
    const act2 = spies();
    const v = sup({ viewing: true, act: act2, data: data({ suppliers: SUPS }) });
    (v.pgSupAdd as () => void)();
    sups(v)[0]!.edit();
    expect(act2.held.mock.calls.map((c) => c[0])).toEqual(["viewing", "viewing"]);
  });
  it("Save in the sheet is held while busy or offline, and says it needs a connection", () => {
    const sheet = { pop: "PGSUP" as const, sel: "", F: { sname: "X", kind: "other" } };
    expect(sup({ data: data({ suppliers: SUPS }), sheet: { ...sheet, busy: true } })).toMatchObject({ kitOffHold: true, kitSu: { label: "Saving…" } });
    expect(sup({ data: data({ suppliers: SUPS }), sheet, online: false })).toMatchObject({ kitOffHold: true, kitOffLine: "Saving a supplier needs a connection. Nothing was saved." });
  });
  it("the supplier writes: POST is keyed and leaves an empty phone and note out; PATCH carries the revision and clears an emptied field; the gate refuses without the right", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), init });
      return new Response("{}", { status: 200 });
    }) as unknown as typeof fetch;
    const g: Gate = { book: ALL, viewing: false };
    await addSupplier(f, g, { name: " Test yard ", kind: "local", phone: "", note: " ", key: "key-12345678" });
    expect(calls[0]).toMatchObject({ url: "/api/suppliers", init: { method: "POST" } });
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ idempotencyKey: "key-12345678", name: "Test yard", kind: "local" });
    await editSupplier(f, g, { id: "s 1", revision: 4, name: "Test yard", kind: "other", phone: "", note: "n" });
    expect(calls[1]).toMatchObject({ url: "/api/suppliers/s%201", init: { method: "PATCH" } });
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ revision: 4, name: "Test yard", kind: "other", phone: null, note: "n" });
    for (const gate of [{ book: NONE, viewing: false }, { book: ALL, viewing: true }, { book: undefined, viewing: false }] as Gate[]) {
      const a = await addSupplier(f, gate, { name: "x", kind: "other", phone: "", note: "", key: "key-12345678" });
      const e = await editSupplier(f, gate, { id: "s1", revision: 1, name: "x", kind: "other", phone: "", note: "" });
      expect([a.ok, e.ok]).toEqual([false, false]);
    }
    expect(calls.length).toBe(2);
  });
  it("no supplier control calls the 'not built yet' toast on any tab, for any right", () => {
    for (const may of [ALL, GCM, SUPS_ONLY, PRICE_ONLY, NONE]) {
      const act = spies();
      const b = bag({ role: "general_contractor", act, ui: { tab: "suppliers" }, data: data({ book: book({}, may), suppliers: SUPS }) });
      (b.pgSupAdd as () => void)();
      for (const r of sups(b)) r.edit();
      expect(act.held.mock.calls.map((c) => c[0]).filter((w) => w === undefined)).toEqual([]);
    }
  });
});

describe("the rows", () => {
  it("rowsOf reads each product once and adds a No product row only for a line with none", () => {
    const rows = rowsOf(book());
    expect(rows.map((r) => [r.line, r.p?.id ?? null])).toEqual([["Shingles", "p-shingles"], ["Starter", "p-starter"], ["Hip and ridge", null]]);
    const inactive = rowsOf(book({ lines: [line("starter", "Starter", [product({ recipeLine: "starter", active: false })])] }));
    expect(inactive.map((r) => [r.retired, r.status])).toEqual([[true, "No product"], [true, "No product"]]);
  });
});
