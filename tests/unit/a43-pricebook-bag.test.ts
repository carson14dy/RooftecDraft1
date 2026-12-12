import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { NO_ACTIONS, NO_SHEET, NO_UI, pricebookBag, rowsOf, type Actions, type SheetState, type UiState } from "../../app/pages/pricebook/bag";
import type { BookMay, BookV, LineV, PricebookData, ProductV, RateHistoryRow, RateLine } from "../../app/pages/pricebook/data";
import { Pricebook } from "../../app/pages/pricebook/Pricebook";
import { addProduct, dollarsOf, editProduct, enterPrice, flagProduct, restoreProduct, restoreRate, setRate, type Gate } from "../../app/pages/pricebook/writes";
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

const ALL: BookMay = { setPrice: true, restore: true, flag: true, edit: true, add: true, import: true, standing: true };
const NONE: BookMay = { setPrice: false, restore: false, flag: false, edit: false, add: false, import: false, standing: false };
const GCM: BookMay = { ...NONE, setPrice: true, restore: true, flag: true, import: true };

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

describe("the rows", () => {
  it("rowsOf reads each product once and adds a No product row only for a line with none", () => {
    const rows = rowsOf(book());
    expect(rows.map((r) => [r.line, r.p?.id ?? null])).toEqual([["Shingles", "p-shingles"], ["Starter", "p-starter"], ["Hip and ridge", null]]);
    const inactive = rowsOf(book({ lines: [line("starter", "Starter", [product({ recipeLine: "starter", active: false })])] }));
    expect(inactive.map((r) => [r.retired, r.status])).toEqual([[true, "No product"], [true, "No product"]]);
  });
});
