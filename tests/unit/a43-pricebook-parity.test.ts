import { DURATION_RECIPE } from "@rooftec/domain";
import { describe, expect, it, vi } from "vitest";

import { NO_ACTIONS, NO_SHEET, NO_UI, pricebookBag } from "../../app/pages/pricebook/bag";
import type { BookV, BookMay, PricebookData, RateLine } from "../../app/pages/pricebook/data";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import { rewrittenLogic } from "./rewritten-logic";

// A43b: the production Pricebook bag, fed the answers the engine gives for the design's sample book, gives the same keys as the design's own logic
// (once app/ui/legacy/Pricebook.logic.ts, now the sample board's app/sample/pricebook-design.ts, pageVals) for the Owner, the Project manager, Gabe and Eli (Sales) and Jaran (General contractor), and for the empty company (first use).
// The sample is read through the design's own bag and put in the server's shapes (the products by recipe line, the settings lines), so the two cannot drift apart.
// What the live data cannot say, or the engine does not serve, is in DIFFERENCES with the reason.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Pricebook.tsx");
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

type Who = "owner" | "pm" | "sales-gabe" | "sales-eli" | "gc";
async function design(who: Who, panelState = "ready", tab = ""): Promise<Bag> {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Pricebook.tsx"]!();
  const L = await rewrittenLogic("Pricebook", logics);
  const host = new DcHost({ file: "Pricebook", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs: who, panelState }) });
  if (tab) host.logic.state = { ...host.logic.state, pgTab: tab };
  const { bag, error } = host.bag();
  expect(error, "renderVals").toBeNull();
  return bag as Bag;
}

const KEY: Record<string, string> = { shingle: "shingles", starter: "starter", ridge: "hip_ridge", underlayment: "underlayment", icewater: "ice_water", dripedge: "drip_edge", vent: "vents", nails: "fasteners", pipeboot: "pipe_boots" };
type Role = { who: Who; role: "owner_admin" | "project_manager" | "estimator" | "general_contractor"; costs: boolean; may: BookMay };
const ALL: BookMay = { setPrice: true, restore: true, flag: true, edit: true, add: true, import: true, standing: true, suppliers: true, suppliersRead: true };
const NONE: BookMay = { setPrice: false, restore: false, flag: false, edit: false, add: false, import: false, standing: false, suppliers: false, suppliersRead: false };
const ROLES: Role[] = [
  { who: "owner", role: "owner_admin", costs: true, may: ALL },
  { who: "pm", role: "project_manager", costs: false, may: NONE },
  { who: "sales-gabe", role: "estimator", costs: false, may: NONE },
  { who: "sales-eli", role: "estimator", costs: false, may: NONE },
  { who: "gc", role: "general_contractor", costs: true, may: { ...NONE, suppliers: false, suppliersRead: true, setPrice: true, restore: true, flag: true, import: true } },
];

/** The sample's nine recipe products, as GET /api/pricebook answers them for this role. */
function bookOf(sample: Bag, r: Role, empty = false): BookV {
  const rows = (sample.pgRows as Array<Record<string, any>>) ?? [];
  const sampleRows = rows.length ? rows : [];
  return {
    showsCosts: r.costs, may: r.may, store: { label: "West store", ref: null, notices: [] },
    lines: DURATION_RECIPE.lines.map((line) => {
      const src = empty ? undefined : sampleRows.find((x) => KEY[x.id as string] === line.key);
      return {
        key: line.key, label: line.label, basis: line.basis, packageUnit: line.packageUnit, conversion: line.conversion, coverageFromConstants: null,
        products: src
          ? [{
              id: String(src.id), recipeLine: line.key, sku: null, name: String(src.name), packageUnit: line.packageUnit, coverage: null, coverageSource: null, active: true, revision: 1,
              state: src.hasPrice ? ("freshness-unknown" as const) : ("missing" as const),
              ...(r.costs && src.hasPrice ? { unitPrice: String(src.priceT).replace(/^\$/, "").replace(/ .*$/, ""), lastGood: { price: String(src.priceT).replace(/^\$/, "").replace(/ .*$/, ""), source: "store web listing", observedAt: "2026-11-13T18:00:00.000Z", storeLabel: "West store" } } : {}),
              may: r.may,
            }]
          : [],
      };
    }),
  };
}
function ratesOf(sample: Bag, r: Role): RateLine[] {
  // The Owner's settings list is every line; the others are sent the lines they see (a value only where the role sees it).
  const rows = ((sample.pgRates as Array<Record<string, any>>) ?? []).filter((x) => x.id);
  const priceIds = ["PRC-1", "PRC-2", "LAB-1", "LAB-2", "LAB-3", "LAB-4"];
  return rows.map((x) => ({
    id: String(x.id), name: String(x.name), status: x.isUnk ? "Unset" : "Set", word: x.isUnk ? "Unset" : "Set", setters: ["Owner"], customizable: priceIds.includes(String(x.id)),
    source: x.isUnk ? ("unknown" as const) : ("signed" as const), ...(x.isUnk ? {} : { value: String(x.val).replace(/[^0-9.]/g, "") || "1", signedValue: String(x.val).replace(/[^0-9.]/g, "") || "1" }),
    ...(priceIds.includes(String(x.id)) ? { may: { setRate: r.role === "owner_admin" || (r.role === "general_contractor" && ["LAB-1", "LAB-3"].includes(String(x.id))), restoreRate: false } } : {}),
  }));
}
const live = (r: Role, book: BookV, rates: RateLine[], ui = NO_UI): Bag =>
  pricebookBag({ role: r.role, timeZone: "America/Chicago", data: { book, rates: { lines: rates }, history: {} } as PricebookData, ui, sheet: NO_SHEET, act: NO_ACTIONS, office: {} });
const pick = (o: Bag, keys: string[]) => Object.fromEntries(keys.map((k) => [k, o[k]]));

const DIFFERENCES: Record<string, string> = {
  pgRates: "the design lists every rate line for the Owner and lets him Change each, and lets Sales and the Project manager propose; live only the six price lines carry a custom value (PRC-1, PRC-2, LAB-1 to LAB-4), a line the role is sent no value of is not listed, and the engine has no proposals (a change the role may make is made).",
  pgRateNote: "the Sales and Project manager sentence about a proposal is not true live; the other two sentences are compared.",
  pgRows: "compared by recipe line for the nine products; live order is the recipe's, the design's list has two rows outside the recipe and a Nails row where the recipe says Fasteners.",
  pgFirstGo: "a function.",
  pgRecipe: "ordered is a dash (no job here), pack says pieces where the design says 10 ft pieces, the caption names the recipe's version, and the design's Fasteners line is Nails.",
  pgAsOf: "the design's offline stamp; live there is no offline cache yet: always false.",
  pgEntered: "the design says its prices are sample figures; live says they are entered by hand or imported.",
};

describe.each(ROLES)("A43b parity: $who", (r) => {
  it("draws the same role view, tabs, filters and sources as the design", async () => {
    const d = await design(r.who);
    const book = bookOf(d, r);
    const l = live(r, book, ratesOf(d, r));
    expect(pick(l, ["pgOwner", "pgSales", "pgGc", "pgMayPrice", "pgSeePrice", "pgReady", "pgFirst", "pgLoading", "pgUnavailable"])).toEqual(pick(d, ["pgOwner", "pgSales", "pgGc", "pgMayPrice", "pgSeePrice", "pgReady", "pgFirst", "pgLoading", "pgUnavailable"]));
    expect((l.pgTabs as Array<{ label: string; href: string; cur: string | null }>)).toEqual(d.pgTabs);
    expect((l.pgFilters as Array<{ label: string; pressed: string }>).map((f) => [f.label, f.pressed])).toEqual((d.pgFilters as Array<{ label: string; pressed: string }>).map((f) => [f.label, f.pressed]));
    expect(l.pgIs).toEqual(d.pgIs);
    expect((l.pgSrcs as Array<{ label: string }>).map((x) => x.label)).toEqual((d.pgSrcs as Array<{ label: string }>).map((x) => x.label));
  });

  it("draws the nine recipe lines with the design's names, stores, status words and price words", async () => {
    const d = await design(r.who);
    const l = live(r, bookOf(d, r), ratesOf(d, r));
    const want = new Map((d.pgRows as Array<Record<string, any>>).filter((x) => KEY[x.id]).map((x) => [KEY[x.id]!, x]));
    const got = l.pgRows as Array<Record<string, any>>;
    expect(got.length).toBe(9);
    for (const x of got) {
      const w = want.get(DURATION_RECIPE.lines.find((y) => y.label === x.line)!.key)!;
      // "Nails" in the design is "Fasteners" in the recipe (DIFFERENCES.pgRows): the line label is compared for the other eight.
      if (x.line !== "Fasteners") expect(x.line, "line").toBe(w.line);
      expect({ ...pick(x, ["name", "store", "skuT", "status", "pill", "enterLabel"]), retired: !!x.retired }, x.line).toEqual({ ...pick(w, ["name", "store", "skuT", "status", "pill", "enterLabel"]), retired: !!w.retired });
      if (r.costs) expect(pick(x, ["priceT", "hasPrice"]), x.line).toEqual(pick(w, ["priceT", "hasPrice"]));
    }
  });

  it("lists the rate lines the role sees, with the design's names and the unknown chip where the design draws it", async () => {
    const d = await design(r.who, "ready", "rates");
    const l = live(r, bookOf(d, r), ratesOf(d, r), { ...NO_UI, tab: "rates" });
    const want = new Map((d.pgRates as Array<Record<string, any>>).map((x) => [x.id, x]));
    for (const x of l.pgRates as Array<Record<string, any>>) {
      const w = want.get(x.id)!;
      expect(w, `${x.id} is in the design's list for this role`).toBeTruthy();
      expect(pick(x, ["id", "name", "isUnk", "hasVal", "notPrice", "notPriceT"]), x.id).toEqual(pick(w, ["id", "name", "isUnk", "hasVal", "notPrice", "notPriceT"]));
    }
    expect(d.pgIs).toMatchObject({ rates: true });
    expect(l.pgIs).toMatchObject({ rates: true });
    if (r.who === "owner") expect((l.pgRates as unknown[]).length).toBe(12);
  });
});

describe.each(ROLES)("A43b parity (tabs): $who", (r) => {
  it("draws the standing price's empty state, the recipe's column head and the recipe lines as the design does", async () => {
    const d = await design(r.who, "ready", "hidden");
    const l = live(r, bookOf(d, r), ratesOf(d, r), { ...NO_UI, tab: "hidden" });
    expect(pick(l, ["pgTarpNone", "pgTarpLabel", "pgIs"])).toEqual(pick(d, ["pgTarpNone", "pgTarpLabel", "pgIs"]));
    expect(l.pgRecipeCol, "Ordered: DIFFERENCES.pgRecipeCol").toBe("Ordered");
    expect((d.pgRecipe as unknown[]).length).toBe(9);
    // Live the recipe rows come with the engine's recipe (a book with no `recipe` draws none).
    const withRecipe = pricebookBag({ role: r.role, timeZone: "America/Chicago", data: { book: { ...bookOf(d, r), recipe: { id: "x", version: "v", validated: false, productLine: "p", lines: DURATION_RECIPE.lines.map((x) => ({ ...x, drivers: [...x.drivers] })) } }, rates: { lines: [] }, history: {} } as PricebookData, ui: NO_UI, sheet: NO_SHEET, act: NO_ACTIONS, office: {} });
    const want = (d.pgRecipe as Array<Record<string, string>>).map((x) => x.line);
    expect((withRecipe.pgRecipe as Array<Record<string, string>>).map((x) => x.line).filter((x) => x !== "Fasteners")).toEqual(want.filter((x) => x !== "Nails"));
  });
});

const KIND_OF: Record<string, string> = { "Store pickup": "menards", "Local supplier": "local", Other: "other" };
/** The design's sample suppliers, as GET /api/suppliers answers them (A43b T2). */
const suppliersOf = (d: Bag) => ({ suppliers: (d.pgSups as Array<Record<string, any>>).map((s, i) => ({ id: `s${i}`, name: String(s.name), kind: KIND_OF[String(s.kind)] ?? "other", phone: null, note: s.hasMore ? String(s.more) : null, active: true, revision: 1 })) });

describe.each(ROLES.filter((r) => r.who === "owner" || r.who === "gc"))("A43b parity (Suppliers tab): $who", (r) => {
  it("lists the design's suppliers with the same name, kind word and note, the same write key, and the same Add and Edit controls", async () => {
    const d = await design(r.who, "ready", "suppliers");
    const sups = suppliersOf(d);
    expect(sups.suppliers.length).toBeGreaterThan(0);
    const l = pricebookBag({ role: r.role, timeZone: "America/Chicago", data: { book: bookOf(d, r), rates: { lines: ratesOf(d, r) }, history: {}, suppliers: sups } as PricebookData, ui: { ...NO_UI, tab: "suppliers" }, sheet: NO_SHEET, act: NO_ACTIONS, office: {} });
    // DIFFERENCES.gcSuppliers: the design draws Add and Edit for Jaran (General contractor); permissions.md:107 holds them back until A43b (an open item for Carson),
    // so the book says `suppliers: false` for him and the tab lists the suppliers with no Add or Edit. The page draws both only under pgMayPrice.
    expect(pick(l, ["pgIs", "pgSales"])).toEqual(pick(d, ["pgIs", "pgSales"]));
    expect(l.pgMayPrice).toBe(r.may.suppliers ? d.pgMayPrice : false);
    if (r.who === "gc") {
      expect(d.pgMayPrice).toBe(true);
      expect(l.pgMayPrice).toBe(false);
    }
    const row =(x: Record<string, any>) => pick(x, ["name", "kind", "more", "hasMore"]);
    expect((l.pgSups as Array<Record<string, any>>).map(row)).toEqual((d.pgSups as Array<Record<string, any>>).map(row));
    // DIFFERENCES.west: the design's West store carries the MAT-4 chip; Project Materials has no such rule, so none is drawn.
    expect((d.pgSups as Array<Record<string, any>>).some((x) => x.west)).toBe(true);
    expect((l.pgSups as Array<Record<string, any>>).some((x) => x.west)).toBe(false);
    expect((l.pgSups as Array<Record<string, any>>).map((x) => x.editAria)).toEqual((d.pgSups as Array<Record<string, any>>).map((x) => x.editAria));
  });
});

describe.each(ROLES.filter((r) => ["pm", "sales-gabe", "sales-eli"].includes(r.who)))("A43b parity (Suppliers tab, no list right): $who", (r) => {
  it("draws the design's note line and, where the design lists suppliers, none (the route refuses the role: DIFFERENCES.pgSups)", async () => {
    const d = await design(r.who, "ready", "suppliers");
    const l = pricebookBag({ role: r.role, timeZone: "America/Chicago", data: { book: bookOf(d, r), rates: { lines: ratesOf(d, r) }, history: {}, suppliers: "denied" } as PricebookData, ui: { ...NO_UI, tab: "suppliers" }, sheet: NO_SHEET, act: NO_ACTIONS, office: {} });
    expect(pick(l, ["pgIs", "pgSales", "pgMayPrice"])).toEqual({ pgIs: d.pgIs, pgSales: d.pgSales, pgMayPrice: d.pgMayPrice });
    expect(d.pgSales).toBe(true);
    expect(l.pgSups).toEqual([]);
  });
});

describe("A43b parity: the empty company", () => {
  it("draws the first-use panel as the design does", async () => {
    const d = await design("owner", "first use");
    const r = ROLES[0]!;
    const l = live(r, bookOf(d, r, true), []);
    expect(pick(l, ["pgFirst", "pgReady", "pgLoading", "pgUnavailable"])).toEqual(pick(d, ["pgFirst", "pgReady", "pgLoading", "pgUnavailable"]));
    expect(l.pgFirstA).toBe(d.pgFirstA);
    expect(l.pgFirstT).toBe(d.pgFirstT);
  });
  it("draws the loading and unavailable states as the design does", async () => {
    const r = ROLES[0]!;
    for (const [state, key] of [["loading", "pgLoading"], ["unavailable", "pgUnavailable"]] as const) {
      const d = await design("owner", state);
      const l = pricebookBag({ role: r.role, data: { book: state, rates: state, history: {} }, ui: NO_UI, sheet: NO_SHEET, act: NO_ACTIONS, office: {} });
      expect(pick(l, ["pgReady", "pgFirst", key])).toEqual(pick(d, ["pgReady", "pgFirst", key]));
    }
  });
});

describe("A43b parity: every key is accounted for", () => {
  it("the design's keys the page reads are all live keys or listed in DIFFERENCES", async () => {
    const d = await design("owner");
    const r = ROLES[0]!;
    const l = live(r, bookOf(d, r), ratesOf(d, r));
    const missing = Object.keys(d).filter((k) => /^pg/.test(k) && !(k in l) && !(k in DIFFERENCES));
    // The design's own keys the template does not read (pgRecipeJob since the re-pin, pgAddOn, pgMat4); every other pg key it returns exists live.
    expect(missing.filter((k) => !["pgRecipeJob", "pgAddOn", "pgMat4"].includes(k)), "the design's page keys the live bag lacks").toEqual([]);
  });
});
