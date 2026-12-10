import { readFileSync } from "node:fs";

import { lineFulfilment, type MaterialEventInput } from "@rooftec/domain";
import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { canSeePrices, materialsBag, modelOf, NO_ACTIONS, NO_UI, type MaterialsInput } from "../../app/pages/project/materials/bag";
import {
  type EventKind, type EventView, type Figures, type LineView, LOADING, type MaterialsBody, type MaterialsData, type OrderView, type ScheduleBody, type ScheduleEntry,
} from "../../app/pages/project/materials/data";
import { Materials } from "../../app/pages/project/materials/Materials";
import { wordKey } from "../../app/pages/project/materials/words";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Project-Materials";
import en from "../../public/words/en.json";
import es from "../../public/words/es.json";
// @ts-expect-error: plain JavaScript module without type declarations
import { sampleSentinels } from "../../scripts/words-check.mjs";

// A35a P1: the Materials page's bag. The keys come from the generated page itself (PageBody and PageAfter, and the project frame it draws first),
// so a key the page adds is caught here. Synthetic data only: nothing below is a design sample or a real job.
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
const page = read("app/ui/generated/_pages/Project-Materials.tsx");
const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
const FRAME_KEYS = keysOf(read("app/ui/generated/_shell/ProjectFrame.tsx"));

const JOB = "11111111-1111-1111-1111-111111111111";
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const head = { id: JOB, jobNumber: "P-2001", status: "open", revision: 3, work_type: "replacement", lead_source: "referral", address_line: "700 Dash Test Ave", unit: null, city: "Sioux Falls" };
const overview = { step: { id: "materials", label: "Materials", accountable: { id: "u1", name: "Wren Tester" }, due: { text: "Place the order", on: "2026-12-20" } }, sections: [{ id: "s1", name: "Main roof", squares: "14.60", pitch: "6/12", measured: true }], funding: null } as never;
const LEVELS: Record<string, string> = { measure: "full", quote: "full", agreement: "full", payments: "full", materials: "full", production: "full", closeout: "full", pricebook: "full" };

const fig = (f: ReturnType<typeof lineFulfilment> & { ok: true }): Figures => Object.fromEntries(Object.entries(f.fulfilment).map(([k, v]) => [k, v.toString()])) as unknown as Figures;
let seq = 0;
const ev = (lineId: string, kind: EventKind, units: number, on = "2026-12-01", extra: Partial<EventView> = {}): EventView => ({ id: id(900 + ++seq), lineId, kind, units: String(units), occurredOn: on, receivedAs: null, note: null, jobDocumentId: null, ...extra });
/** A line with its events and the server's own figures (lineFulfilment, as the route computes them); `prices` adds the price keys (a reader of prices). */
function line(n: number, label: string, ordered: number | null, events: EventView[] = [], o: { reorderOf?: string; reordered?: number; cents?: string | null; prices?: boolean } = {}): LineView {
  const lid = id(n);
  const evs = events.map((e) => ({ ...e, lineId: lid }));
  const f = ordered === null ? null : lineFulfilment(BigInt(ordered), evs.map((e): MaterialEventInput => ({ kind: e.kind, units: BigInt(e.units) })), BigInt(o.reordered ?? 0));
  const base: LineView = {
    id: lid, lineKey: label.toLowerCase().replace(/\W+/g, "_"), label, sku: null, unit: "bundle", ordered: ordered === null ? null : String(ordered), quantityUnknownReason: ordered === null ? "waste for this job not entered" : null,
    reorderOfLineId: o.reorderOf ?? null, fulfilment: f === null ? { known: false, reason: "the quantity is not known" } : f.ok ? { known: true, value: fig(f) } : { known: false, reason: f.code }, events: evs,
  };
  if (!o.prices) return base;
  return { ...base, unitPrice: o.cents == null ? { known: false, reason: "no price" } : { known: true, cents: o.cents }, paid: { known: false, reason: "not purchased" }, pricePaidDiffers: false };
}
const order = (n: number, source: OrderView["source"], lines: LineView[], o: Partial<OrderView> = {}): OrderView => ({
  id: id(n), agreementId: id(7), source, fulfilment: "undecided", supplierId: null, contractVersionId: id(8), changeVersionId: source === "change_order" ? id(9) : null, warnings: [], createdAt: "2026-12-01T16:00:00.000Z", lines,
  ready: { known: false, reason: "a line's quantity is not known" }, ...o,
});
const SUP = { id: id(50), name: "Test Supply Yard", kind: "local", storeRef: null, phone: "605-555-0100", email: null, addressLine: null, note: "Back gate", active: true };
const GATE_OPEN = { allowed: true, releaseAt: "", reasons: [] };
const body = (orders: OrderView[], o: Partial<MaterialsBody> = {}): MaterialsBody => ({ orderGate: GATE_OPEN, orders, suppliers: [], ...o });
const entry = (o: Partial<ScheduleEntry> = {}): ScheduleEntry => ({ id: id(70), kind: "delivery", startsOn: "2026-12-18", endsOn: "2026-12-18", status: "tentative", rescheduleReason: null, confirmationNote: null, confirmationDocumentId: null, ...o });
const sched = (delivery: ScheduleEntry | null = null, permit: ScheduleBody["permit"] = null): ScheduleBody => ({ schedule: { install: null, delivery }, permit });
const data = (b: MaterialsBody | MaterialsData["materials"], over: Partial<MaterialsData> = {}): MaterialsData => ({ head, overview, materials: b, schedule: sched(), levels: LEVELS, ...over });
const input = (d: MaterialsData, over: Partial<MaterialsInput> = {}): MaterialsInput => ({ jobId: JOB, role: "owner_admin", tab: "picklist", data: d, now: new Date("2026-12-10T16:00:00Z"), ui: NO_UI, act: NO_ACTIONS, ...over });
const bagOf = (d: MaterialsData, over: Partial<MaterialsInput> = {}) => materialsBag(input(d, over));
const text = (b: Record<string, unknown>) => JSON.stringify(b, (_k, v) => (typeof v === "function" ? undefined : v));

/** A bought job: four lines (one unknown quantity), the execution order bought, a supplier, a price on three lines (a reader of prices). */
function boughtJob(prices: boolean, ex: Partial<OrderView> = {}) {
  const p = (n: number, label: string, qty: number | null, evs: EventView[], cents: string | null) => line(n, label, qty, evs, { prices, cents });
  const lines = [
    p(1, "Test shingle", 20, [ev(id(1), "purchase", 20, "2026-12-02", prices ? { pricePaid: { known: false, reason: "price paid not entered" }, purchaseRef: "R-77" } : {}), ev(id(1), "supplier_ack", 20, "2026-12-03"), ev(id(1), "delivered", 15, "2026-12-05"), ev(id(1), "shorted", 5, "2026-12-05")], "3900"),
    p(2, "Test cap", 4, [ev(id(2), "purchase", 4, "2026-12-02"), ev(id(2), "delivered", 4, "2026-12-05")], "6200"),
    p(3, "Test vent", 6, [ev(id(3), "purchase", 6, "2026-12-02")], null),
    p(4, "Test boot", null, [], null),
  ];
  const ord = order(10, "execution_draft", lines, { fulfilment: "delivery", supplierId: SUP.id, ...(prices ? { total: { known: false, reason: "a line has no price" } as const, supplierCosts: [], supplierCost: { known: false, reason: "no supplier cost recorded" } as const } : {}), ...ex });
  return ord;
}
const costViews = (unknownLines: string[] = ["test_vent"]): MaterialsBody["costViews"] => ({
  byState: { estimated: { total: "117000", lines: 3, unknownLines }, committed: { total: "0", lines: 0, unknownLines: [] }, invoiced: { total: "0", lines: 0, unknownLines: [] }, paid: { total: "0", lines: 0, unknownLines: [] } },
  counted: { known: false, reason: "a line is unknown" },
});

describe("the Materials bag's keys", () => {
  it("holds every key PageBody, PageAfter and the project frame read, each defined, in every state", () => {
    expect(PAGE_KEYS.length).toBeGreaterThan(150);
    const states: MaterialsData[] = [
      data(body([boughtJob(true)], { suppliers: [SUP], costViews: costViews() })), data(body([])), data("loading"), data("unavailable"), data("denied"), data("missing"),
      { ...LOADING }, data(body([]), { head: "denied" }), data(body([]), { head: "missing" }), data(body([]), { head: "unavailable" }),
    ];
    for (const d of states) for (const tab of ["picklist", "deliveries", "returns", "costs"] as const) {
      const b = bagOf(d, { tab });
      expect(PAGE_KEYS.filter((k) => !(k in b))).toEqual([]);
      expect(FRAME_KEYS.filter((k) => !(k in b))).toEqual([]);
      expect([...PAGE_KEYS, ...FRAME_KEYS].filter((k) => b[k] === undefined)).toEqual([]);
    }
  });

  it("draws nothing while loading, and a permission panel for a job or an order list that cannot be opened", () => {
    expect(bagOf(LOADING)).toMatchObject({ shPageOk: false, shPageDenied: false, kitFrOn: false });
    expect(bagOf(data(body([]), { head: "denied" }))).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "Permission needed", shPermHref: "/pipeline" });
    expect(bagOf(data("denied"))).toMatchObject({ shPageDenied: true, shPermTitle: "Permission needed" });
    expect(bagOf(data("missing"))).toMatchObject({ shPageDenied: true, shPermTitle: "Job not found" });
    expect(bagOf(data(body([]), { head: "unavailable" }))).toMatchObject({ shPageDenied: true, shPermTitle: "Could not load the job" });
  });

  it("says loading, unavailable and first use apart, and draws the frame in each", () => {
    expect(bagOf(data("loading"))).toMatchObject({ pgLoading: true, pgUnavail: false, pgFirst: false, kitFrOn: true, pgT_picklist: false });
    expect(bagOf(data("unavailable"))).toMatchObject({ pgLoading: false, pgUnavail: true, pgFirst: false, pgT_picklist: false });
    expect(bagOf(data(body([])))).toMatchObject({ pgLoading: false, pgUnavail: false, pgFirst: true, pgFirstText: "No pick list yet.", pgT_picklist: false, pgFind: "No pick list yet." });
  });

  it("draws the frame with Materials as the current tab, the job's own tab links and the pick list's two downloads", () => {
    const b = bagOf(data(body([boughtJob(false)])));
    // Nothing on this page leads to the planned page of its own tab, and the track's Materials step leads here.
    expect(text(b)).not.toContain("/planned/materials");
    expect((b.kitFrTrack as Array<{ sid: string; href: string }>).find((x) => x.sid === "materials")!.href).toBe(`/projects/${JOB}/materials`);
    const tabs = b.kitFrTabsList as Array<{ label: string; href: string; cur: string | null }>;
    expect(tabs.find((x) => x.cur === "page")).toMatchObject({ label: "Materials", href: `/projects/${JOB}/materials` });
    expect(tabs.filter((x) => x.cur === "page")).toHaveLength(1);
    expect(b).toMatchObject({ kitFrCrumbTab: "Materials", kitFrTitle: "700 Dash Test Ave", kitFrStepName: "Materials", pgP: "P-2001" });
    expect((b.kitFrActs as Array<{ href: string; label: string }>).map((a) => [a.label, a.href])).toEqual([["Pick list (PDF)", `/api/material-orders/${id(10)}/pick-list.pdf`], ["Pick list (table)", `/api/material-orders/${id(10)}/pick-list.csv`]]);
    // Without the Overview's answer the page does not know the step: it draws no track.
    expect(bagOf(data(body([boughtJob(false)]), { overview: "unavailable" }))).toMatchObject({ kitFrTrack: [], kitFrStepName: "" });
  });
});

describe("the role views come from what the server sent", () => {
  const priced = data(body([boughtJob(true)], { suppliers: [SUP], costViews: costViews() }));
  const unpriced = data(body([boughtJob(false)]));

  it("shows prices, the Costs tab and the supplier list when the server sent them (the Owner, the General contractor, Sales with the grant)", () => {
    expect(canSeePrices(modelOf(priced.materials as MaterialsBody))).toBe(true);
    for (const role of ["owner_admin", "general_contractor", "estimator"] as const) {
      const b = bagOf(priced, { role });
      expect(b.pgPrice).toBe(true);
      expect((b.pgTabs as Array<{ label: string }>).map((x) => x.label)).toEqual(["Pick list", "Order and deliveries", "Returns", "Costs"]);
      const rows = b.pgRows as Array<{ name: string; up: string; ext: string; ps: string }>;
      expect(rows[0]).toMatchObject({ name: "Test shingle", up: "$39.00", ext: "$780.00", ps: "Pricebook price, date unknown" });
      expect(rows[2]).toMatchObject({ name: "Test vent", up: "unknown", ext: "unknown", ps: "No price" });
      expect(b.pgSupName).toBe("Test Supply Yard");
      expect(b.pgSupMore).toBe("605-555-0100 · Back gate");
    }
  });

  it("shows no price anywhere, no Costs tab and no supplier claim to a role the server sent no price to (Sales without the grant, the Project manager)", () => {
    for (const role of ["estimator", "project_manager"] as const) {
      const b = bagOf(unpriced, { role });
      expect(b.pgPrice).toBe(false);
      expect((b.pgTabs as Array<{ label: string }>).map((x) => x.label)).toEqual(["Pick list", "Order and deliveries", "Returns"]);
      expect((b.pgRows as Array<{ up: string; ext: string; ps: string }>).every((r) => r.up === "" && r.ext === "" && r.ps === "")).toBe(true);
      expect(b).toMatchObject({ pgKnownT: "unknown", pgStates: [], pgEva: [], pgSupOn: false, pgSupHas: false, pgSupNone: false, pgSupLink: false, pgT_costs: false, pgPermitFee: "" });
      expect(text(b)).not.toMatch(/\$\s?\d/);
      expect(text(b)).not.toContain("Test Supply Yard");
      // Asking for the Costs tab by address still draws the Pick list.
      expect(bagOf(unpriced, { role, tab: "costs" })).toMatchObject({ pgT_picklist: true, pgT_costs: false, pgTabId: "pg-tab-picklist" });
    }
  });

  it("opens the Costs tab for a reader of cost the server sent cost views to, without claiming prices or supplier costs it did not send", () => {
    const only = data(body([boughtJob(false)], { costViews: costViews() }));
    const b = bagOf(only, { tab: "costs" });
    expect(b).toMatchObject({ pgPrice: false, pgT_costs: true, pgCostNone: false, pgCostRows: [] });
    expect((b.pgTabs as Array<{ label: string }>).map((x) => x.label)).toContain("Costs");
    expect((b.pgStates as Array<{ k: string }>).map((x) => x.k)).toEqual(["Estimated", "Committed", "Invoiced", "Paid"]);
    expect((b.pgEva as Array<{ estC: string }>).every((r) => r.estC === "not shown for your role")).toBe(true);
  });

  it("says a withheld supplier is withheld: no supplier list is not 'no supplier yet'; a null supplier is", () => {
    expect(bagOf(unpriced)).toMatchObject({ pgSupOn: false, pgSupNone: false });
    const none = data(body([order(10, "execution_draft", [line(1, "Test shingle", 3)])]));
    expect(bagOf(none)).toMatchObject({ pgSupOn: true, pgSupNone: true, pgSupHas: false });
  });

  it("draws the Costs tab from the server's cost views: unknown lines keep a state unknown, an empty state reads 'Not recorded', and nothing is added up", () => {
    const b = bagOf(priced, { tab: "costs" });
    expect(b.pgT_costs).toBe(true);
    expect(b.pgStates).toEqual([
      { k: "Estimated", v: "unknown", sub: "Known so far, not a total: $1,170.00 · 1 line unknown" },
      { k: "Committed", v: "Not recorded", sub: "Nothing recorded in this state yet" },
      { k: "Invoiced", v: "Not recorded", sub: "Nothing recorded in this state yet" },
      { k: "Paid", v: "Not recorded", sub: "Nothing recorded in this state yet" },
    ]);
    expect(b.pgKnownT).toBe("unknown: a line has no price");
    expect(b.pgCostNone).toBe(true);
    // The permit fee: absent keys claim nothing; "not entered" only when the permit record says so.
    expect(bagOf(data(body([boughtJob(true)], { costViews: costViews() }), { schedule: sched(null, { feeCents: "12500", cardFeeCents: null }) }), { tab: "costs" }).pgPermitFee).toBe("$125.00");
    expect(bagOf(data(body([boughtJob(true)], { costViews: costViews() }), { schedule: sched(null, { feeCents: null }) }), { tab: "costs" }).pgPermitFee).toBe("not entered");
    expect(bagOf(data(body([boughtJob(true)], { costViews: costViews() }), { schedule: sched(null, { permitRequired: "yes" }) }), { tab: "costs" }).pgPermitFee).toBe("not shown for your role");
    expect(bagOf(data(body([boughtJob(true)], { costViews: costViews() }), { schedule: "denied" }), { tab: "costs" }).pgPermitFee).toBe("not shown for your role");
  });

  it("draws the supplier's costs the server sent, newest first, and a margin line never (the Owner's margin is A35b's)", () => {
    const o = boughtJob(true, { supplierCosts: [{ id: id(60), kind: "supplier_invoice", amount: "400000", invoiceId: null, occurredOn: "2026-12-08", jobDocumentId: null }, { id: id(61), kind: "supplier_credit", amount: "20000", invoiceId: id(60), occurredOn: "2026-12-09", jobDocumentId: id(99) }] });
    const b = bagOf(data(body([o], { costViews: costViews(), jobCosts: { profit: { known: true, cents: "100" } } }), { levels: LEVELS }), { tab: "costs" });
    expect((b.pgCostRows as Array<{ t: string }>).map((r) => r.t)).toEqual(["Supplier credit · $200.00 · Dec 9, 2026 · with a file", "Supplier invoice · $4,000.00 · Dec 8, 2026"]);
    expect(b.pgMarginOn).toBe(false);
    expect(b.pgCostDo).toBe(false);
  });
});

describe("unknown is never zero", () => {
  const b = bagOf(data(body([boughtJob(true)], { suppliers: [SUP], costViews: costViews() })));
  it("reads an unknown quantity as unknown in the row, the sheet, the tiles' note and the deliveries table", () => {
    const rows = b.pgRows as Array<{ name: string; unk: boolean; known: boolean; qtyT: string; delT: string; state: string; unkT: string; ext: string }>;
    expect(rows[3]).toMatchObject({ name: "Test boot", unk: true, known: false, qtyT: "unknown", delT: "unknown", state: "unknown", unkT: "unknown: waste for this job not entered", ext: "unknown" });
    expect(b.pgTilesNote).toBe("Units across all lines; 1 line with an unknown quantity left out.");
    const d = bagOf(data(body([boughtJob(true)])), { tab: "deliveries" });
    expect((d.pgDRows as Array<{ name: string }>).map((r) => r.name)).toEqual(["Test shingle", "Test cap", "Test vent"]);
    const sheet = bagOf(data(body([boughtJob(true)])), { ui: { line: id(4) } });
    expect(sheet.pgLnFacts).toEqual(["Ordered", "Delivered", "Open", "Short", "Cancelled by the store", "Reordered", "Delivered wrong", "Returned"].map((k) => ({ k, v: "unknown" })));
  });

  it("reads every tile unknown, not 0, when no line has a known quantity", () => {
    const o = order(10, "execution_draft", [line(1, "Test boot", null, [ev(id(1), "purchase", 1)])], { fulfilment: "pickup" });
    expect((bagOf(data(body([o]))).pgTiles as Array<{ v: string }>).map((t) => t.v)).toEqual(Array(6).fill("unknown"));
  });

  it("reads a line the server refused to total as unknown", () => {
    const l = line(1, "Test shingle", 5, [ev(id(1), "delivered", 6)]);
    expect(l.fulfilment).toEqual({ known: false, reason: "over_fulfilled" });
    const b2 = bagOf(data(body([order(10, "execution_draft", [l, line(2, "Test cap", 2, [ev(id(2), "purchase", 2)])])])));
    expect((b2.pgRows as Array<{ state: string; delT: string }>)[0]).toMatchObject({ state: "unknown", delT: "unknown" });
  });

  it("reads the delivery day as unknown when the schedule cannot be read, and the page still draws", () => {
    const o = order(10, "execution_draft", [line(1, "Test shingle", 3, [ev(id(1), "purchase", 3, "2026-12-02")])], { fulfilment: "delivery" });
    const denied = bagOf(data(body([o]), { schedule: "denied" }));
    expect(denied).toMatchObject({ shPageOk: true, shPageDenied: false, pgDelOn: false, pgFind: "Purchased on Dec 2, 2026. Delivery day unknown." });
    expect(bagOf(data(body([o]), { schedule: sched(null) })).pgFind).toBe("Purchased on Dec 2, 2026. Delivery day not set.");
  });
});

describe("the Order card", () => {
  it("is Draft, then Held with the server's reasons, then Purchased, Part delivered and Delivered", () => {
    const draft = order(10, "execution_draft", [line(1, "Test shingle", 3), line(2, "Test cap", 2)]);
    expect(bagOf(data(body([draft])))).toMatchObject({ pgOrPill: "Draft", pgBought: false, pgHoldOn: false, pgTilesOn: false, pgTilesWait: true, pgFind: "Draft pick list. The hold is released; the order is not placed yet.", pgRdWord: "Not ready" });
    const held = bagOf(data(body([draft], { orderGate: { allowed: false, releaseAt: "2026-12-12T00:00:00Z", reasons: ["windows_open", "mail_grace_unset"] } })));
    expect(held).toMatchObject({ pgOrPill: "Held", pgOrPillCls: "kit-pill is-failed", pgHoldOn: true, pgHoldReasons: [{ t: "Cancellation windows are still open" }, { t: "Mail grace is not set (CLK-6), so the release time is unknown" }], pgMailOn: false, pgOverride: false });
    const bought = (evs: EventView[]) => order(10, "execution_draft", [line(1, "Test shingle", 3, [ev(id(1), "purchase", 3, "2026-12-02"), ...evs])], { fulfilment: "pickup", supplierId: SUP.id });
    expect(bagOf(data(body([bought([])], { suppliers: [SUP] })))).toMatchObject({ pgOrPill: "Purchased", pgBought: true, pgBoughtLine: "Order purchased on Dec 2, 2026", pgTilesOn: true, pgPickOn: true, pgRdWhy: "nothing delivered yet" });
    expect(bagOf(data(body([bought([ev(id(1), "delivered", 1)])])))).toMatchObject({ pgOrPill: "Part delivered", pgFind: "Test shingle: 1 of 3 delivered, 2 open." });
    expect(bagOf(data(body([bought([ev(id(1), "delivered", 3)])])))).toMatchObject({ pgOrPill: "Delivered", pgFind: "Everything ordered is delivered.", pgFindCls: "pg-find is-ok", pgRdWord: "Ready", pgRdWhy: "every line delivered", pgPickOn: false });
  });

  it("draws the delivery day as tentative or confirmed with how it was confirmed, and says moved", () => {
    const o = boughtJob(false, { fulfilment: "delivery" });
    const at = (e: ScheduleEntry | null) => bagOf(data(body([o]), { schedule: sched(e) }));
    expect(at(entry())).toMatchObject({ pgDelOn: true, pgDelLine: "Delivery on Dec 18, 2026", pgDelTag: "tentative", pgDelCls: "pg-ent", pgDelNote: "", pgConfOn: false, pgMoveOn: false });
    expect(at(entry({ status: "confirmed", confirmationNote: "By phone with the yard" }))).toMatchObject({ pgDelTag: "confirmed", pgDelCls: "pg-ent is-confirmed", pgDelNote: "Confirmed how: By phone with the yard", pgDelTagCls: "kit-pill is-sent" });
    expect(at(entry({ rescheduleReason: "weather" }))).toMatchObject({ pgDelNote: "Moved for weather. A move clears the confirmation." });
    expect(at(null)).toMatchObject({ pgDelOn: false });
    expect(at(entry({ status: "cancelled" }))).toMatchObject({ pgDelOn: false });
  });

  it("reads the effective supplier and mode when the engine sends them, else the order's own", () => {
    const own = boughtJob(false, { fulfilment: "pickup", supplierId: null });
    expect(bagOf(data(body([own]))).pgFulWord).toBe("Pickup");
    const eff = boughtJob(false, { fulfilment: "undecided", supplierId: null, effectiveFulfilment: "pickup", effectiveSupplier: SUP.id });
    expect(bagOf(data(body([eff]))).pgSupOn).toBe(false); // no price key on this order and no supplier list: the supplier is withheld, not "none"
    const effP = boughtJob(true, { fulfilment: "undecided", supplierId: null, effectiveFulfilment: { value: "pickup" }, effectiveSupplier: { id: SUP.id } });
    expect(bagOf(data(body([effP], { suppliers: [SUP] })))).toMatchObject({ pgFulWord: "The pickup is at Test Supply Yard", pgSupName: "Test Supply Yard", pgSupKind: "Local", pgPickOn: true });
  });

  it("reads 'Differs by order' when a change order has another mode, and tags that order's lines with its own", () => {
    const co = order(11, "change_order", [line(5, "Test ridge vent", 42, [], { prices: false })], { fulfilment: "delivery" });
    const b = bagOf(data(body([boughtJob(false, { fulfilment: "pickup" }), co])));
    expect(b.pgFulWord).toBe("Differs by order");
    expect((b.pgRows as Array<{ name: string; adj: string; state: string; delT: string }>).find((r) => r.name === "Test ridge vent")).toMatchObject({ adj: "change order (by delivery)", state: "To order · change order", delT: "not ordered" });
    expect(b.pgRdWhy).not.toBe("every line delivered");
  });

  it("never shows the design's sample-only controls or lines, and no recording control", () => {
    const b = bagOf(data(body([boughtJob(true)], { suppliers: [SUP], costViews: costViews() })));
    expect(b).toMatchObject({
      pgPlaceOn: false, pgPlaceRead: false, pgConfOn: false, pgMoveOn: false, pgFulDo: false, pgRecOn: false, pgRcDo: false, pgRetDo: false, pgCostDo: false, pgSupChange: false, pgSupAdd: false, pgWasteBtn: false, pgWasteRow: false,
      pgWarnOn: false, pgPriceMeta: false, pgAsOf: false, pgOverride: false, pgMailOn: false, pgMarginOn: false, kitStale: false, pgLnActsOn: false, pgLnDecOn: false,
    });
  });
});

describe("the fold: a reorder line is no row, and no unit counts twice", () => {
  // Test shingle: 20 ordered, 12 delivered, 8 short; 8 reordered on a reorder order, of which 5 arrived. A change-order order adds 10 of another line.
  const root = line(1, "Test shingle", 20, [ev(id(1), "purchase", 20), ev(id(1), "delivered", 12), ev(id(1), "shorted", 8)], { reordered: 8 });
  const re = line(2, "Test shingle", 8, [ev(id(2), "purchase", 8, "2026-12-06"), ev(id(2), "delivered", 5, "2026-12-08")], { reorderOf: id(1) });
  const co = line(3, "Test vent", 10, [ev(id(3), "purchase", 10, "2026-12-07"), ev(id(3), "delivered", 10, "2026-12-08")]);
  const orders = [order(10, "execution_draft", [root], { fulfilment: "delivery" }), order(11, "reorder", [re]), order(12, "change_order", [co], { fulfilment: "pickup" })];
  const b = bagOf(data(body(orders)));

  it("lists the root line and the change-order line only, with the reorder's units in the root's figures", () => {
    const rows = b.pgRows as Array<{ name: string; delT: string; state: string; qtyT: string }>;
    expect(rows.map((r) => r.name)).toEqual(["Test shingle", "Test vent"]);
    expect(rows[0]).toMatchObject({ qtyT: "20", delT: "17 of 20 delivered", state: "Part delivered · 8 units short · 8 units reordered" });
    expect(rows[1]).toMatchObject({ delT: "10 of 10 delivered", state: "Delivered" });
  });

  it("counts each unit once in the tiles: ordered 20 + 8 reordered + 10, delivered 12 + 5 + 10, open the 3 still to come", () => {
    expect((b.pgTiles as Array<{ label: string; v: string }>).map((t) => [t.label, t.v])).toEqual([["Ordered", "38"], ["Delivered", "27"], ["Open", "3"], ["Short", "8"], ["Cancelled", "0"], ["Returned", "0"]]);
    const dr = bagOf(data(body(orders)), { tab: "deliveries" }).pgDRows as Array<{ name: string; d: string; open: string; reo: string }>;
    expect(dr[0]).toMatchObject({ name: "Test shingle", d: "17", open: "3", reo: "0" });
  });

  it("keeps the reorder's events in the root line's sheet and in the timeline once each", () => {
    const sheet = bagOf(data(body(orders)), { ui: { line: id(1) } });
    expect(sheet.shp).toEqual({ PGLINE: true });
    expect((sheet.pgLnHist as Array<{ t: string }>).length).toBe(5);
    expect((sheet.pgLnFacts as Array<{ k: string; v: string }>).find((x) => x.k === "Reordered")!.v).toBe("8");
    expect((sheet.pgLnFacts as Array<{ k: string; v: string }>).find((x) => x.k === "Ordered")!.v).toBe("20");
    expect(sheet).toMatchObject({ pgLnActsOn: false, pgLnActs: [], pgLnRead: true });
    const tl = (b.pgTl as Array<{ t: string }>).map((x) => x.t);
    expect(tl.filter((x) => x === "Test shingle: 5 delivered")).toHaveLength(1);
  });
});

describe("the tabs", () => {
  it("marks the chosen tab, moves between tabs with the arrow keys, and falls back to the Pick list", () => {
    const picked: string[] = [];
    const d = data(body([boughtJob(true)], { costViews: costViews() }));
    const b = bagOf(d, { tab: "returns", act: { ...NO_ACTIONS, tab: (t) => picked.push(t) } });
    expect((b.pgTabs as Array<{ id: string; sel: string; ti: string }>).map((t) => [t.id, t.sel, t.ti])).toEqual([["pg-tab-picklist", "false", "-1"], ["pg-tab-deliveries", "false", "-1"], ["pg-tab-returns", "true", "0"], ["pg-tab-costs", "false", "-1"]]);
    expect(b).toMatchObject({ pgT_returns: true, pgT_picklist: false, pgTabId: "pg-tab-returns" });
    (b.pgTabs as Array<{ pick: () => void }>)[1]!.pick();
    const e = { key: "ArrowRight", preventDefault: () => {} };
    (b.pgTabKey as (e: unknown) => void)(e);
    expect(picked).toEqual(["deliveries", "costs"]);
  });

  it("lists the returns the server recorded with their photo and the lines' deliveries and the last delivery day", () => {
    const l = line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 10, "2026-12-05"), ev(id(1), "returned", 2, "2026-12-09", { jobDocumentId: id(80), note: "wrong color" })]);
    const d = data(body([order(10, "execution_draft", [l], { fulfilment: "pickup" })]));
    expect(bagOf(d, { tab: "returns" })).toMatchObject({ pgRetNone: false, pgRets: [{ t: "Test shingle · 2 units returned · Dec 9, 2026 · with a photo · wrong color" }] });
    expect(bagOf(d, { tab: "deliveries" })).toMatchObject({ pgLastMat: "Last material delivery recorded: Dec 5, 2026." });
    expect(bagOf(data(body([boughtJob(false)])), { tab: "returns" })).toMatchObject({ pgRetNone: true, pgRets: [] });
  });
});

describe("no design sample reaches the bag's output", () => {
  const registry = read("fixtures/canvas/registry.ts");
  const sentinels: string[] = [...sampleSentinels(registry), "West store", "Jaran", "Carson", "4471", "Nov 18", "Nov 12", "Nov 15", "Architectural shingle", "P-1036", "P-1032", "$3,656.60"];
  const everything = [
    bagOf(data(body([boughtJob(true)], { suppliers: [SUP], costViews: costViews() }))), bagOf(data(body([boughtJob(true)]))), bagOf(data(body([]))), bagOf(data("unavailable")),
    ...(["picklist", "deliveries", "returns", "costs"] as const).flatMap((tab) => ["owner_admin", "general_contractor", "estimator", "project_manager"].map((role) => bagOf(data(body([boughtJob(role === "owner_admin" || role === "general_contractor", { fulfilment: "delivery" })], { suppliers: [SUP], costViews: costViews() }), { schedule: sched(entry({ status: "confirmed", confirmationNote: "By phone" })) }), { tab, role: role as never, ui: { line: id(1) } }))),
  ];
  it("holds no sample customer, job number, supplier or figure for a synthetic job, in any role or tab", () => {
    expect(sentinels.length).toBeGreaterThan(30);
    const out = everything.map(text).join("\n");
    expect(sentinels.filter((w) => out.includes(w))).toEqual([]);
  });

  it("renders the page without the design's sample sentences or any recording control, per role and tab", () => {
    const LITERALS = ["Carson or Jaran", "Wed Nov 18", "As of 10:12", "captured Nov 15", "quote v2", "Hidden-condition", "Starter strip rounds", "10:09 am", "Carson DeYoung"];
    const CONTROLS = ["Place order…", "Confirm delivery…", "Move delivery…", "Record delivery…", "Record a return…", "Add supplier invoice…", "Add supplier credit…", "Record supplier payment…", "Type receipt totals…", "Change supplier…", "Add a supplier…", "Photograph the receipt…", "Enter waste for this job…", "Choose a receipt file", "Accept", "Refuse…", "Delivered wrong…", "Mark short…", "Reorder…"];
    for (const role of ["owner_admin", "general_contractor", "estimator", "project_manager"] as const) {
      for (const tab of ["picklist", "deliveries", "returns", "costs"] as const) {
        const priced = role === "owner_admin" || role === "general_contractor";
        const v = bagOf(data(body([boughtJob(priced, { fulfilment: "delivery" })], { suppliers: [SUP], costViews: priced ? costViews() : undefined }), { schedule: sched(entry()) }), { role, tab, ui: { line: id(1) } });
        const html = renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(v)));
        const plain = html.replace(/<[^>]*>/g, " ");
        expect(LITERALS.filter((x) => plain.includes(x)), `${role} ${tab}`).toEqual([]);
        expect(CONTROLS.filter((x) => plain.includes(x)), `${role} ${tab}`).toEqual([]);
        expect(plain).toContain("Test shingle");
      }
    }
  });

  it("draws the first render of the whole page without the clock or any data: only the loading line and the frame's empty shell", () => {
    const html = renderToString(createElement(StaticRouter, { location: `/projects/${JOB}/materials` }, createElement(Materials, { office: {}, jobId: JOB, role: "owner_admin", timeZone: "America/Chicago" })));
    expect(html.replace(/<[^>]*>/g, " ")).toContain("Loading the order");
    expect(html).not.toMatch(/kit-fr|Lindgren|P-10/);
  });
});

describe("the page's words", () => {
  it("has every fixed sentence this page writes in both word files, with the same markers", () => {
    const files = ["app/pages/project/materials/bag.ts", "app/pages/project/materials/Materials.tsx", "app/pages/project/materials/data.ts"];
    const found = new Set<string>();
    for (const f of files) for (const m of read(f).matchAll(/\bt[p]?\(\s*"((?:[^"\\]|\\.)*)"/g)) found.add(JSON.parse(`"${m[1]}"`));
    expect(found.size).toBeGreaterThan(60);
    const bad: string[] = [];
    for (const w of found) {
      const k = wordKey(w);
      if ((en as Record<string, string>)[k] !== w && !Object.values(en).includes(w)) bad.push(`en: ${w}`);
      if ((en as Record<string, string>)[k] === w && !(es as Record<string, string>)[k]) bad.push(`es: ${w}`);
    }
    expect(bad).toEqual([]);
  });
});
