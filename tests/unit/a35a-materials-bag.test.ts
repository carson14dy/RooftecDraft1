import { readFileSync } from "node:fs";

import { lineFulfilment, type MaterialEventInput } from "@rooftec/domain";
import { createElement } from "react";
import { renderToStaticMarkup, renderToString } from "react-dom/server";
import { StaticRouter } from "react-router";
import { describe, expect, it } from "vitest";

import { canSeePrices, materialsBag, modelOf, NO_ACTIONS, NO_UI, type MaterialsInput, type UiState } from "../../app/pages/project/materials/bag";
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
import { plain } from "../support/typed-text";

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
const order = (n: number, source: OrderView["source"], lines: LineView[], o: Partial<OrderView> = {}): OrderView => {
  const r = {
    id: id(n), agreementId: id(7), source, fulfilment: "undecided" as const, supplierId: null, contractVersionId: id(8), changeVersionId: source === "change_order" ? id(9) : null, warnings: [], createdAt: "2026-12-01T16:00:00.000Z", lines,
    ready: { known: false as const, reason: "a line's quantity is not known" }, settingId: null, ...o,
  };
  // What the server sends since A35 settings: the effective supplier and mode (the order's own unless a test sets them) and the server's "complete".
  return { ...r, effectiveSupplierId: o.effectiveSupplierId !== undefined ? o.effectiveSupplierId : r.supplierId, effectiveFulfilment: o.effectiveFulfilment ?? r.fulfilment, complete: o.complete ?? false } as OrderView;
};
const SUP = { id: id(50), name: "Test Supply Yard", kind: "local", storeRef: null, phone: "605-555-0100", email: null, addressLine: null, note: "Back gate", active: true };
const GATE_OPEN = { allowed: true, releaseAt: "", reasons: [] };
const body = (orders: OrderView[], o: Partial<MaterialsBody> = {}): MaterialsBody => ({ orderGate: GATE_OPEN, orders, suppliers: [], ...o });
const entry = (o: Partial<ScheduleEntry> = {}): ScheduleEntry => ({ id: id(70), kind: "delivery", startsOn: "2026-12-18", endsOn: "2026-12-18", status: "tentative", rescheduleReason: null, confirmationNote: null, confirmationDocumentId: null, ...o });
const sched = (delivery: ScheduleEntry | null = null, permit: ScheduleBody["permit"] = null): ScheduleBody => ({ schedule: { install: null, delivery }, permit });
const data = (b: MaterialsBody | MaterialsData["materials"], over: Partial<MaterialsData> = {}): MaterialsData => ({ head, overview, materials: b, schedule: sched(), levels: LEVELS, assignedToMe: null, ...over });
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

  it("reads an added or renamed lead source as the company's own word on the frame, a built-in one as before", () => {
    const sub = (h: object) => plain(bagOf(data(body([]), { head: { ...head, ...h } }))).kitFrSub as string;
    expect(sub({})).toContain("Source: Referral");
    expect(sub({ leadSourceKey: "referral", leadSourceLabel: "Referral" })).toContain("Source: Referral");
    expect(sub({ lead_source: "custom_0123456789ab", leadSourceKey: "custom_0123456789ab", leadSourceLabel: "Home and garden show" })).toContain("Source: Home and garden show");
    expect(sub({ leadSourceKey: "referral", leadSourceLabel: "Word of mouth plus" })).toContain("Source: Word of mouth plus");
  });

  it("draws the frame with Materials as the current tab, the job's own tab links and the pick list's two downloads", () => {
    const b = bagOf(data(body([boughtJob(false)])));
    // Nothing on this page leads to the planned page of its own tab, and the track's Materials step leads here.
    expect(text(b)).not.toContain("/planned/materials");
    expect((b.kitFrTrack as Array<{ sid: string; href: string }>).find((x) => x.sid === "materials")!.href).toBe(`/projects/${JOB}/materials`);
    const tabs = b.kitFrTabsList as Array<{ label: string; href: string; cur: string | null }>;
    expect(tabs.find((x) => x.cur === "page")).toMatchObject({ label: "Materials", href: `/projects/${JOB}/materials` });
    expect(tabs.filter((x) => x.cur === "page")).toHaveLength(1);
    expect(plain(b)).toMatchObject({ kitFrCrumbTab: "Materials", kitFrTitle: "700 Dash Test Ave", kitFrStepName: "Materials", pgP: "P-2001" });
    // A reader's frame holds the two downloads; a person who records deliveries has Record delivery first (the table link moves to the page).
    const links = [["Pick list (PDF)", `/api/material-orders/${id(10)}/pick-list.pdf`], ["Pick list (table)", `/api/material-orders/${id(10)}/pick-list.csv`]];
    expect((bagOf(data(body([boughtJob(false)])), { role: "estimator" }).kitFrActs as Array<{ href: string; label: string }>).map((a) => [a.label, a.href])).toEqual(links);
    expect((b.kitFrActs as Array<{ href: string; label: string }>).map((a) => a.label)).toEqual(["Record delivery", "Pick list (PDF)"]);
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
      // A35b: the pick list extensions through the domain (20 x $39.00 + 4 x $62.00; the vent has no price and the boot no quantity), the ledger through supplierCost.
      { k: "Estimated", v: "unknown", sub: "Known so far, not a total: $1,028.00 · 2 lines unknown" },
      { k: "Committed", v: "Not recorded", sub: "Nothing recorded in this state yet" },
      { k: "Invoiced", v: "Not recorded", sub: "No supplier invoice yet" },
      { k: "Paid", v: "Not recorded", sub: "No supplier payment yet" },
    ]);
    expect(b.pgKnownT).toBe("unknown: a line has no price");
    expect(b.pgCostNone).toBe(true);
    // The permit fee: absent keys claim nothing; "not entered" only when the permit record says so.
    expect(bagOf(data(body([boughtJob(true)], { costViews: costViews() }), { schedule: sched(null, { feeCents: "12500", cardFeeCents: null }) }), { tab: "costs" }).pgPermitFee).toBe("$125.00");
    expect(bagOf(data(body([boughtJob(true)], { costViews: costViews() }), { schedule: sched(null, { feeCents: null }) }), { tab: "costs" }).pgPermitFee).toBe("not entered");
    expect(bagOf(data(body([boughtJob(true)], { costViews: costViews() }), { schedule: sched(null, { permitRequired: "yes" }) }), { tab: "costs" }).pgPermitFee).toBe("not shown for your role");
    expect(bagOf(data(body([boughtJob(true)], { costViews: costViews() }), { schedule: "denied" }), { tab: "costs" }).pgPermitFee).toBe("not shown for your role");
  });

  it("draws the supplier's costs the server sent, newest first, and the Owner's margin line as the MNY-4 chip, never a number", () => {
    const o = boughtJob(true, { supplierCosts: [{ id: id(60), kind: "supplier_invoice", amount: "400000", invoiceId: null, occurredOn: "2026-12-08", jobDocumentId: null }, { id: id(61), kind: "supplier_credit", amount: "20000", invoiceId: id(60), occurredOn: "2026-12-09", jobDocumentId: id(99) }] });
    const b = bagOf(data(body([o], { costViews: costViews(), jobCosts: { profit: { known: true, cents: "100" } } }), { levels: LEVELS }), { tab: "costs" });
    expect((b.pgCostRows as Array<{ t: string }>).map((r) => r.t)).toEqual(["Supplier credit · $200.00 · Dec 9, 2026 · with a file", "Supplier invoice · $4,000.00 · Dec 8, 2026"]);
    expect(b).toMatchObject({ pgMarginOn: true, pgCostDo: true });
    const chip = (b.kitChips as { MNY4: { label: string; word: string } }).MNY4;
    expect(chip).toMatchObject({ word: "unknown", label: "unknown · Contractor's excise · MNY-4 · the CPA" });
    expect(text(b)).not.toMatch(/Realized margin.*\$/);
    // Jaran records costs and has no margin line; Sales with the cost grant read the tab and record nothing.
    const gcBag = bagOf(data(body([o], { costViews: costViews() })), { role: "general_contractor", tab: "costs" });
    expect(gcBag).toMatchObject({ pgMarginOn: false, pgCostDo: true, kitChips: {} });
    expect(bagOf(data(body([o], { costViews: costViews() })), { role: "estimator", tab: "costs" })).toMatchObject({ pgMarginOn: false, pgCostDo: false });
  });

  it("draws the latest receipt as Committed with its parts, invoices less credits as Invoiced and payments as Paid, each through the domain", () => {
    const rc = (n: number, total: string, sub: string, tax: string, rebate: string | null, day: string) => ({ id: id(n), orderId: id(10), subtotal: sub, tax, total, rebate, occurredOn: day, jobDocumentId: null, costEntryId: id(n + 1) });
    const o = boughtJob(true, {
      supplierCosts: [
        { id: id(60), kind: "supplier_invoice", amount: "400000", invoiceId: null, occurredOn: "2026-12-08", jobDocumentId: null },
        { id: id(61), kind: "supplier_credit", amount: "20000", invoiceId: id(60), occurredOn: "2026-12-09", jobDocumentId: null },
        { id: id(62), kind: "supplier_payment", amount: "150000", invoiceId: null, occurredOn: "2026-12-09", jobDocumentId: null },
      ],
      receipts: [rc(70, "100000", "92000", "8000", null, "2026-12-05"), rc(72, "133750", "125000", "8750", "5000", "2026-12-06")],
    });
    const b = bagOf(data(body([o], { costViews: costViews() })), { tab: "costs" });
    expect(b.pgStates).toEqual([
      { k: "Estimated", v: "unknown", sub: "Known so far, not a total: $1,028.00 · 2 lines unknown" },
      { k: "Committed", v: "$1,337.50", sub: "Receipt: subtotal $1,250.00, tax $87.50, rebate expected $50.00" },
      { k: "Invoiced", v: "$3,800.00", sub: "Invoices total $4,000.00 · less credits of $200.00 · net after credit $3,800.00" },
      { k: "Paid", v: "$1,500.00", sub: "Supplier payments recorded" },
    ]);
    expect((b.pgCostRows as Array<{ t: string }>).map((r) => r.t)).toEqual([
      "Supplier credit · $200.00 · Dec 9, 2026", "Supplier payment · $1,500.00 · Dec 9, 2026", "Supplier invoice · $4,000.00 · Dec 8, 2026", "Receipt totals · $1,337.50 · Dec 6, 2026", "Receipt totals · $1,000.00 · Dec 5, 2026",
    ]);
    // A receipt with no rebate names none; and Estimated is a total only when every line is known.
    const noRebate = bagOf(data(body([boughtJob(true, { receipts: [rc(70, "100000", "92000", "8000", null, "2026-12-05")] })], { costViews: costViews() })), { tab: "costs" });
    expect((noRebate.pgStates as Array<{ sub: string }>)[1]!.sub).toBe("Receipt: subtotal $920.00, tax $80.00");
    const all = order(10, "execution_draft", [line(1, "Test shingle", 20, [ev(id(1), "purchase", 20)], { prices: true, cents: "3900" }), line(2, "Test cap", 4, [ev(id(2), "purchase", 4)], { prices: true, cents: "6200" })], { fulfilment: "delivery", total: { known: true, cents: "102800" }, supplierCosts: [], receipts: [] });
    expect((bagOf(data(body([all], { costViews: costViews([]) })), { tab: "costs" }).pgStates as Array<{ v: string; sub: string }>)[0]).toEqual({ k: "Estimated", v: "$1,028.00", sub: "From the pick list prices" });
  });

  it("does not turn absent supplier costs into none: a reader without them keeps the server's cost views", () => {
    const only = bagOf(data(body([boughtJob(false)], { costViews: costViews() })), { tab: "costs" });
    expect((only.pgStates as Array<{ k: string; sub: string }>).slice(2).map((x) => x.sub)).toEqual(["Nothing recorded in this state yet", "Nothing recorded in this state yet"]);
  });

  it("offers the credit only against an invoice with room left, and says why it cannot otherwise", () => {
    const inv = (n: number, amount: string) => ({ id: id(n), kind: "supplier_invoice" as const, amount, invoiceId: null, occurredOn: "2026-12-08", jobDocumentId: null });
    const cr = (n: number, of: number, amount: string) => ({ id: id(n), kind: "supplier_credit" as const, amount, invoiceId: id(of), occurredOn: "2026-12-09", jobDocumentId: null });
    const at = (costs: Array<ReturnType<typeof inv> | ReturnType<typeof cr>>, ui: Partial<UiState> = {}) => bagOf(data(body([boughtJob(true, { supplierCosts: costs })], { costViews: costViews() })), { tab: "costs", ui: { ...NO_UI, ...ui } });
    expect(at([])).toMatchObject({ pgCrOff: true, pgCrWhy: "A credit names its invoice. No supplier invoice yet." });
    expect(at([inv(60, "400000")])).toMatchObject({ pgCrOff: false, pgCrWhy: "" });
    const full = at([inv(60, "400000"), cr(61, 60, "400000")]);
    expect(full).toMatchObject({ pgCrOff: true, pgCrWhy: "Every supplier invoice is already credited in full." });
    const sheet = at([inv(60, "400000"), cr(61, 60, "150000")], { sheet: "cost", f: { cmode: "credit", inv: id(60) } });
    expect(sheet.shp).toMatchObject({ PGCOST: true });
    expect(sheet).toMatchObject({ pgCostTitle: "Add supplier credit", pgCostCredit: true });
    expect(sheet.pgInvs).toEqual([{ label: "Invoice $4,000.00 · Dec 8, 2026 · $2,500.00 left to credit", pressed: "true", pick: expect.any(Function) }]);
    expect(at([], { sheet: "cost", f: { cmode: "payment" } })).toMatchObject({ pgCostTitle: "Record supplier payment", pgCostCredit: false });
    expect(at([], { sheet: "rcpt" }).shp).toMatchObject({ PGRCPT: true });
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
    const sheet = bagOf(data(body([boughtJob(true)])), { ui: { ...NO_UI, line: id(4) } });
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
    expect(bagOf(data(body([bought([])], { suppliers: [SUP] }), { schedule: sched(entry()) }))).toMatchObject({ pgOrPill: "Purchased", pgBought: true, pgBoughtLine: "Order purchased on Dec 2, 2026", pgTilesOn: true, pgPickOn: true, pgRdWhy: "nothing delivered yet" });
    expect(bagOf(data(body([bought([ev(id(1), "delivered", 1)])])))).toMatchObject({ pgOrPill: "Part delivered", pgFind: "Test shingle: 1 of 3 delivered, 2 open." });
    expect(bagOf(data(body([bought([ev(id(1), "delivered", 3)])])))).toMatchObject({ pgOrPill: "Delivered", pgFind: "Everything ordered is delivered.", pgFindCls: "pg-find is-ok", pgRdWord: "Ready", pgRdWhy: "every line delivered", pgPickOn: false });
  });

  it("draws the delivery day as tentative or confirmed with how it was confirmed, and says moved", () => {
    const o = boughtJob(false, { fulfilment: "delivery" });
    const at = (e: ScheduleEntry | null) => bagOf(data(body([o]), { schedule: sched(e) }));
    expect(at(entry())).toMatchObject({ pgDelOn: true, pgDelLine: "Delivery on Dec 18, 2026", pgDelTag: "tentative", pgDelCls: "pg-ent", pgDelNote: "", pgConfOn: true, pgMoveOn: true });
    expect(at(entry({ status: "confirmed", confirmationNote: "By phone with the yard" }))).toMatchObject({ pgDelTag: "confirmed", pgDelCls: "pg-ent is-confirmed", pgDelNote: "Confirmed how: By phone with the yard", pgDelTagCls: "kit-pill is-sent" });
    expect(at(entry({ rescheduleReason: "weather" }))).toMatchObject({ pgDelNote: "Moved for weather. A move clears the confirmation." });
    // No day saved (Place order's second write failed): the delivery line says so and Move delivery sets the day; there is nothing to confirm.
    expect(at(null)).toMatchObject({ pgDelOn: true, pgDelLine: "No delivery day is saved for this order.", pgDelTag: "not set", pgMoveOn: true, pgConfOn: false });
    expect(at(entry({ status: "cancelled" }))).toMatchObject({ pgDelOn: true, pgDelLine: "No delivery day is saved for this order." });
    expect(bagOf(data(body([o]), { schedule: "denied" }))).toMatchObject({ pgDelOn: false });
    // A pickup order whose day was never saved has the same path: its line says so and Move delivery sets the day.
    const pick = boughtJob(false, { fulfilment: "pickup" });
    expect(bagOf(data(body([pick])))).toMatchObject({ pgDelOn: true, pgPickOn: false, pgMoveOn: true });
    expect(bagOf(data(body([pick]), { schedule: sched(entry()) }))).toMatchObject({ pgDelOn: false, pgPickOn: true, pgMoveOn: false });
    // A reader without the supplier list is told the store is not shown, not that none is named.
    expect(bagOf(data(body([pick]), { schedule: sched(entry()) })).pgFind).not.toContain("store not named");
  });

  it("says no delivery day is recorded for a delivery on an order made as pick-up and changed to delivery, and only for that", () => {
    const NOTE = "This order was made as pick-up, so this delivery is not recorded as a lien delivery day.";
    const changed = boughtJob(false, { fulfilment: "pickup", effectiveFulfilment: "delivery" });
    const b = bagOf(data(body([changed]), { schedule: sched(entry()) }));
    expect(b).toMatchObject({ pgDelOn: true, pgDelNote: NOTE });
    expect((b.pgTl as Array<{ t: string }>).filter((x) => x.t.includes(NOTE)).map((x) => x.t).sort()).toEqual(["Test cap: 4 delivered · " + NOTE, "Test shingle: 15 delivered · " + NOTE]);
    const open = bagOf(data(body([changed]), { schedule: sched(entry()) }), { ui: { ...NO_UI, line: id(1) } });
    expect((open.pgLnHist as Array<{ t: string }>).some((x) => x.t.includes(NOTE))).toBe(true);
    // a plain delivery order, a pick-up order and one changed the other way (the stored receipt says picked up) say nothing of the kind
    for (const o of [boughtJob(false, { fulfilment: "delivery" }), boughtJob(false, { fulfilment: "pickup" }), boughtJob(false, { fulfilment: "delivery", effectiveFulfilment: "pickup" })]) {
      const r = bagOf(data(body([o]), { schedule: sched(entry()) }));
      expect(text(r)).not.toContain(NOTE);
    }
  });

  it("reads the units a return may take from the recorded counts, not the server's figure held at the ordered units", () => {
    // 12 recorded delivered against 10 ordered (acknowledged): the server holds `fulfilled` at 10, the recorded counts say 12.
    const l = line(1, "Test shingle", 10, [ev(id(1), "purchase", 10)]);
    const over: LineView = { ...l, fulfilment: { known: true, value: { ordered: "10", delivered: "12", deliveredWrong: "0", shorted: "0", cancelled: "0", substitutionAccepted: "0", substitutionRefused: "0", returned: "0", reordered: "0", fulfilled: "10", pendingSubstitution: "0", outstanding: "0", reorderable: "0" } } };
    const m = modelOf(body([order(10, "execution_draft", [over], { fulfilment: "pickup" })]));
    expect(m.rows[0]!.figs!.returnable).toBe(12n);
    const back = { ...over, fulfilment: { known: true as const, value: { ...(over.fulfilment as { value: Figures }).value, returned: "5" } } };
    expect(modelOf(body([order(10, "execution_draft", [back], { fulfilment: "pickup" })])).rows[0]!.figs!.returnable).toBe(7n);
  });

  it("reads the server's effective supplier id and mode, and the full supplier record only when it came with the order", () => {
    const own = boughtJob(false, { fulfilment: "pickup", supplierId: null });
    expect(bagOf(data(body([own]))).pgFulWord).toBe("Pickup");
    // A reader without purchase.read: the id only, no record and no list, so the supplier is withheld, not "none".
    const eff = boughtJob(false, { fulfilment: "undecided", supplierId: null, effectiveFulfilment: "pickup", effectiveSupplierId: SUP.id });
    expect(bagOf(data(body([eff]))).pgSupOn).toBe(false);
    // A reader of prices: the record rides with the order (effectiveSupplier), and the list is not needed for the name.
    const effP = boughtJob(true, { fulfilment: "undecided", supplierId: null, effectiveFulfilment: "pickup", effectiveSupplierId: SUP.id, effectiveSupplier: SUP });
    expect(bagOf(data(body([effP], { suppliers: [] }), { schedule: sched(entry()) }))).toMatchObject({ pgFulWord: "The pickup is at Test Supply Yard", pgSupName: "Test Supply Yard", pgSupKind: "Local", pgPickOn: true });
    // The order's own supplier is not read when a setting row changed it.
    const moved = boughtJob(true, { supplierId: SUP.id, effectiveSupplierId: null });
    expect(bagOf(data(body([moved], { suppliers: [SUP] })))).toMatchObject({ pgSupNone: true, pgSupHas: false });
  });

  it("reads 'Differs by order' when a change order has another mode, and tags that order's lines with its own", () => {
    const co = order(11, "change_order", [line(5, "Test ridge vent", 42, [], { prices: false })], { fulfilment: "delivery" });
    const b = bagOf(data(body([boughtJob(false, { fulfilment: "pickup" }), co])));
    expect(b.pgFulWord).toBe("Differs by order");
    expect((b.pgRows as Array<{ name: string; adj: string; state: string; delT: string }>).find((r) => r.name === "Test ridge vent")).toMatchObject({ adj: "change order (by delivery)", state: "To order · change order", delT: "not ordered" });
    expect(b.pgRdWhy).not.toBe("every line delivered");
  });

  it("never shows the design's sample-only lines, and draws the A35b controls (receipt photo, Returns, Costs) by role", () => {
    const d = data(body([boughtJob(true)], { suppliers: [SUP], costViews: costViews() }));
    expect(bagOf(d)).toMatchObject({ pgWasteBtn: false, pgWasteRow: false, pgWarnOn: false, pgPriceMeta: false, pgAsOf: false, pgOverride: false, pgMailOn: false, kitStale: false });
    const gates = (role: MaterialsInput["role"]) => {
      const b = bagOf(d, { role });
      return { pgRecOn: b.pgRecOn, pgRcDo: b.pgRcDo, pgRetDo: b.pgRetDo, pgCostDo: b.pgCostDo, pgMarginOn: b.pgMarginOn };
    };
    expect(gates("owner_admin")).toEqual({ pgRecOn: true, pgRcDo: true, pgRetDo: true, pgCostDo: true, pgMarginOn: true });
    // Jaran: Record delivery and the Costs entries, and no receipt photo, no return and no margin (he cannot file those photo kinds; the margin is the Owner's).
    expect(gates("general_contractor")).toEqual({ pgRecOn: true, pgRcDo: false, pgRetDo: false, pgCostDo: true, pgMarginOn: false });
    for (const role of ["estimator", "project_manager"] as const) expect(gates(role), role).toEqual({ pgRecOn: false, pgRcDo: false, pgRetDo: false, pgCostDo: false, pgMarginOn: false });
    // Materials below Full takes every control away from a role that holds them.
    expect(bagOf(data(body([boughtJob(true)], { suppliers: [SUP], costViews: costViews() }), { levels: { ...LEVELS, materials: "read" } })).pgCostDo).toBe(false);
  });

  it("lists the receipt photos the server holds, says none only when it read none, and draws no receipt control for the General contractor", () => {
    const o = boughtJob(true);
    const at = (receiptDocs: MaterialsData["receiptDocs"], role: MaterialsInput["role"] = "owner_admin") => bagOf(data(body([o], { costViews: costViews() }), { receiptDocs }), { role, tab: "deliveries" });
    expect(at([{ id: id(80), fileName: "store-receipt.jpg", createdAt: "2026-12-06T10:00:00Z" }])).toMatchObject({ pgRcNone: false, pgRcDo: true, pgRc: [expect.objectContaining({ subject: "store-receipt.jpg", word: "Uploaded · stored as a job document", cls: "kit-tile is-uploaded", up: false })] });
    expect(at([])).toMatchObject({ pgRcNone: true, pgRc: [] });
    // Not read (a failed or absent read) is not "none".
    expect(at(null)).toMatchObject({ pgRcNone: false, pgRc: [] });
    expect(at(undefined)).toMatchObject({ pgRcNone: false });
    expect(at([{ id: id(80), fileName: "x.jpg", createdAt: "2026-12-06T10:00:00Z" }], "general_contractor")).toMatchObject({ pgRcDo: false, pgRcNone: false, pgRc: [] });
  });

  it("opens the Returns control on a line that has units to return, picks the line first, and keeps the General contractor's page free of it", () => {
    const d = data(body([boughtJob(true)], { costViews: costViews() }));
    const b = bagOf(d, { tab: "returns" });
    expect(b).toMatchObject({ pgRetDo: true, pgRetOff: false, pgRetWhy: "" });
    const none = bagOf(data(body([order(10, "execution_draft", [line(1, "Test shingle", 5, [ev(id(1), "purchase", 5)], { prices: true, cents: "3900" })], { fulfilment: "delivery", total: { known: false, reason: "x" } })])), { tab: "returns" });
    expect(none).toMatchObject({ pgRetDo: true, pgRetOff: true, pgRetWhy: "Nothing delivered yet, so nothing to return." });
    const opened: Array<[string, unknown]> = [];
    const act = { ...NO_ACTIONS, open: (sheet: string, init?: unknown) => opened.push([sheet, init]) } as typeof NO_ACTIONS;
    (bagOf(d, { tab: "returns", act }).pgRetGo as () => void)();
    // Two lines have units delivered: the sheet opens with no line chosen.
    expect(opened).toEqual([["act", { mode: "return", row: "" }]]);
    const sheet = bagOf(d, { tab: "returns", ui: { ...NO_UI, sheet: "act", mode: "return" } });
    expect(sheet).toMatchObject({ pgActTitle: "Record a return", pgActPick: true, pgActPhoto: true, pgActHint: "Choose the line first.", pgActLabel: "Record the return" });
    expect((sheet.pgActLines as Array<{ label: string }>).map((x) => x.label)).toEqual(["Test shingle · 15 can be returned", "Test cap · 4 can be returned"]);
    const one = bagOf(d, { tab: "returns", ui: { ...NO_UI, sheet: "act", mode: "return", f: { line: id(2), units: "2" } } });
    expect(one).toMatchObject({ pgActTitle: "Record a return · Test cap", pgActHint: "4 delivered on this line can be returned." });
  });
});

describe("who may act: the design's role rule cut down by the access levels and the order's own complete", () => {
  const draft = () => order(10, "execution_draft", [line(1, "Test shingle", 3, [], { prices: true, cents: "3900" })], { effectiveSupplierId: SUP.id, supplierId: SUP.id, effectiveSupplier: SUP, total: { known: false, reason: "a line has no price" } });
  const placed = (o: Partial<OrderView> = {}) => boughtJob(true, { fulfilment: "undecided", effectiveFulfilment: "delivery", effectiveSupplierId: SUP.id, effectiveSupplier: SUP, ...o });
  const at = (role: MaterialsInput["role"], d: MaterialsData) => bagOf(d, { role });

  it("draws Place order for the Owner and the General contractor on a draft, and a words-only line for Sales and the Project manager", () => {
    const d = data(body([draft()], { suppliers: [SUP] }));
    for (const role of ["owner_admin", "general_contractor"] as const) expect(at(role, d)).toMatchObject({ pgPlaceOn: true, pgPlaceRead: false, pgPlaceOff: false, pgPlaceWhy: "" });
    for (const role of ["estimator", "project_manager"] as const) expect(at(role, data(body([draft()]))), role).toMatchObject({ pgPlaceOn: false, pgPlaceRead: true, pgPlaceReadText: "Not ordered yet. The Owner or the General contractor places the order." });
    // Held: the button is drawn and says why it is off.
    expect(at("owner_admin", data(body([draft()], { orderGate: { allowed: false, releaseAt: "", reasons: ["windows_open"] }, suppliers: [SUP] })))).toMatchObject({ pgPlaceOn: true, pgPlaceOff: true, pgPlaceWhy: "Resolve the agreement hold first" });
    // Nothing known to order: off, and says so.
    const none = order(10, "execution_draft", [line(1, "Test boot", null, [], { prices: true })], {});
    expect(at("owner_admin", data(body([none]))).pgPlaceWhy).toBe("No line has a known quantity yet, so nothing can be ordered.");
  });

  it("follows the access table: Materials below Full takes the controls away from a role that would hold them", () => {
    const d = data(body([draft()], { suppliers: [SUP] }), { levels: { ...LEVELS, materials: "read" } });
    expect(at("general_contractor", d)).toMatchObject({ pgPlaceOn: false, pgSupAdd: false });
    expect(at("general_contractor", data(body([placed()], { suppliers: [SUP] }), { levels: { ...LEVELS, materials: "read" } }))).toMatchObject({ pgSupChange: false, pgSupAdd: false });
  });

  it("draws pickup or delivery as choices for the doers on any order (a change of a decided or complete order warns, Gates 3), else as words", () => {
    const o = placed({ fulfilment: "undecided", effectiveFulfilment: "undecided" });
    const b = at("general_contractor", data(body([o], { suppliers: [SUP] })));
    expect(b).toMatchObject({ pgFulDo: true, pgFulRead: false });
    expect((b.pgFuls as Array<{ label: string; pressed: string }>).map((x) => [x.label, x.pressed])).toEqual([["Pickup", "false"], ["Delivery", "false"], ["Undecided", "true"]]);
    expect(at("general_contractor", data(body([placed({ fulfilment: "delivery" })], { suppliers: [SUP] })))).toMatchObject({ pgFulDo: true, pgFulRead: false });
    expect(at("owner_admin", data(body([placed({ complete: true })], { suppliers: [SUP] })))).toMatchObject({ pgFulDo: true, pgFulRead: false, pgSupChange: true });
    expect(at("estimator", data(body([o], { suppliers: [] })))).toMatchObject({ pgFulDo: false, pgFulRead: true });
  });

  it("hides the delivery-day controls of an order whose complete is true, keeps the supplier and mode controls (Gates 3), and Record delivery waits for a row with a unit open", () => {
    const o = placed({ complete: true });
    const b = at("owner_admin", data(body([o], { suppliers: [SUP] }), { schedule: sched(entry()) }));
    expect(b).toMatchObject({ pgConfOn: false, pgMoveOn: false, pgDelOn: false, pgSupChange: true, pgFulDo: true });
    // Every unit delivered: nothing to record on the line, no Record delivery in the frame.
    const done = order(10, "execution_draft", [line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 10)], { prices: true, cents: "3900" })], { fulfilment: "undecided", effectiveFulfilment: "delivery", effectiveSupplierId: SUP.id, effectiveSupplier: SUP, complete: true, total: { known: false, reason: "x" } });
    const d = data(body([done], { suppliers: [SUP] }));
    expect((at("owner_admin", d).kitFrActs as Array<{ label: string }>).map((a) => a.label)).not.toContain("Record delivery");
    // Gates 3: a line delivered in full still offers every action (none is disabled for having no unit open); a count past the order warns on the server.
    const sheet = bagOf(d, { ui: { ...NO_UI, line: id(1) } });
    expect((sheet.pgLnActs as Array<{ label: string; off: boolean }>).map((a) => [a.label, a.off])).toEqual([["Delivered wrong…", false], ["Mark short…", false], ["Cancelled by the store…", false], ["Reorder…", false], ["Record a return…", false]]);
    // The General contractor files no return (A35b), and has the others.
    const gc = bagOf(d, { role: "general_contractor", ui: { ...NO_UI, line: id(1) } });
    expect((gc.pgLnActs as Array<{ label: string }>).map((a) => a.label)).toEqual(["Delivered wrong…", "Mark short…", "Cancelled by the store…", "Reorder…"]);
    expect(gc).toMatchObject({ pgLnActsOn: true, pgLnRead: false });
  });

  it("keeps Record delivery for a row whose own order is complete while the units it reordered are still to come (the reorder line sits on an order of its own)", () => {
    // 10 ordered, 4 delivered, 6 shorted and all 6 reordered: the root order has nothing open and nothing to reorder (complete), the reorder order has 6 open.
    const root = line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 4), ev(id(1), "shorted", 6)], { prices: true, cents: "3900", reordered: 6 });
    const re = line(2, "Test shingle", 6, [ev(id(2), "purchase", 6)], { reorderOf: id(1), prices: true, cents: "3900" });
    const orders = [order(10, "execution_draft", [root], { fulfilment: "delivery", complete: true, effectiveSupplierId: SUP.id, effectiveSupplier: SUP, total: { known: false, reason: "x" } }), order(11, "reorder", [re], { fulfilment: "delivery", total: { known: false, reason: "x" } })];
    const b = at("owner_admin", data(body(orders, { suppliers: [SUP] })));
    expect((b.kitFrActs as Array<{ label: string }>).map((a) => a.label)).toContain("Record delivery");
    expect(b.pgSupChange).toBe(true); // the order itself is complete: its supplier can still change, after a warning (Gates 3)
  });

  it("draws Confirm delivery for the Owner and the General contractor, and Move delivery for the Owner or the General contractor on his assigned job", () => {
    const d = (assigned: boolean | null) => data(body([placed()], { suppliers: [SUP] }), { schedule: sched(entry()), assignedToMe: assigned });
    expect(at("owner_admin", d(null))).toMatchObject({ pgConfOn: true, pgMoveOn: true });
    expect(at("general_contractor", d(null))).toMatchObject({ pgConfOn: true, pgMoveOn: false });
    expect(at("general_contractor", d(false))).toMatchObject({ pgConfOn: true, pgMoveOn: false });
    expect(at("general_contractor", d(true))).toMatchObject({ pgConfOn: true, pgMoveOn: true });
    expect(at("estimator", d(null))).toMatchObject({ pgConfOn: false, pgMoveOn: false });
    // A confirmed day is not confirmed again; Production below Full takes both away.
    expect(at("owner_admin", data(body([placed()], { suppliers: [SUP] }), { schedule: sched(entry({ status: "confirmed", confirmationNote: "By phone" })) }))).toMatchObject({ pgConfOn: false, pgMoveOn: true });
    expect(at("owner_admin", data(body([placed()], { suppliers: [SUP] }), { schedule: sched(entry()), levels: { ...LEVELS, production: "read" } }))).toMatchObject({ pgConfOn: false, pgMoveOn: false });
  });

  it("offers Record delivery in the frame while a bought line has units open, to the doers only, never while held", () => {
    const acts = (role: MaterialsInput["role"], d: MaterialsData) => (at(role, d).kitFrActs as Array<{ label: string }>).map((a) => a.label);
    const d = data(body([placed()], { suppliers: [SUP] }));
    expect(acts("owner_admin", d)).toEqual(["Record delivery", "Pick list (PDF)"]); // the frame holds two; the table link moves to the page
expect(acts("estimator", d)).toEqual(["Pick list (PDF)", "Pick list (table)"]);
    expect(acts("general_contractor", d)).toContain("Record delivery");
    expect(acts("estimator", d)).not.toContain("Record delivery");
    expect(acts("owner_admin", data(body([draft()], { suppliers: [SUP] })))).not.toContain("Record delivery");
  });

  it("draws the line sheet's actions on a bought line with units open, and accept or refuse on a substitution waiting for a decision", () => {
    const l = line(1, "Test shingle", 10, [ev(id(1), "purchase", 10), ev(id(1), "delivered", 4), ev(id(1), "delivered_wrong", 2), ev(id(1), "shorted", 1)], { prices: true, cents: "3900" });
    const o = order(10, "execution_draft", [l], { fulfilment: "delivery", effectiveSupplierId: SUP.id, effectiveSupplier: SUP, total: { known: false, reason: "x" } });
    const sheet = (role: MaterialsInput["role"]) => bagOf(data(body([o], { suppliers: [SUP] })), { role, ui: { ...NO_UI, line: id(1) } });
    const owner = sheet("owner_admin");
    expect((owner.pgLnActs as Array<{ label: string; off: boolean }>).map((a) => [a.label, a.off])).toEqual([["Delivered wrong…", false], ["Mark short…", false], ["Cancelled by the store…", false], ["Reorder…", false], ["Record a return…", false]]);
    expect(owner).toMatchObject({ pgLnActsOn: true, pgLnDecOn: true });
    expect((owner.pgLnDecs as Array<{ t: string }>)[0]!.t).toBe("2 units substituted, waiting for a decision");
    expect(sheet("general_contractor")).toMatchObject({ pgLnActsOn: true, pgLnDecOn: true });
    // A return needs a photo the General contractor cannot file: his line sheet has no return control. Sales read the line, and the sheet says so.
    expect(sheet("estimator")).toMatchObject({ pgLnActsOn: false, pgLnDecOn: false, pgLnRead: true, pgLnReadT: "You can read this line. The Owner and the General contractor record what happens to it." });
    expect((sheet("general_contractor").pgLnActs as Array<{ label: string }>).map((a) => a.label)).not.toContain("Record a return…");
    expect(text(sheet("estimator"))).not.toContain("Record a return");
  });

  it("opens each sheet's keys from the typed state: Place order, Confirm, Move, Record delivery, Change and Add supplier", () => {
    const d = data(body([placed({ fulfilment: "undecided", effectiveFulfilment: "undecided" })], { suppliers: [SUP] }), { schedule: sched(entry()) });
    const sheet = (s: UiState["sheet"], f: Record<string, string> = {}, over: Partial<UiState> = {}) => bagOf(d, { ui: { ...NO_UI, sheet: s, f, ...over } });
    const place = sheet("place", { sup: SUP.id, mode: "delivery", ["pp:" + id(1)]: "39.50" });
    expect(place.shp).toMatchObject({ PG71: true, PGLINE: false });
    expect((place.pg71Lines as Array<{ name: string; v: string; ps: string }>)[0]).toMatchObject({ name: "Test shingle", v: "39.50", ps: "Pricebook price $39.00" });
    expect(place.pg71Total).toBe("Known so far $790.00 (order total unknown)"); // one line has no known quantity: the total stays unknown
    expect((place.pgModes as Array<{ label: string; pressed: string }>).map((x) => [x.label, x.pressed])).toEqual([["Pickup", "false"], ["Delivery", "true"]]);
    expect((place.pgSups as Array<{ label: string; pressed: string }>).map((x) => [x.label, x.pressed])).toEqual([["Test Supply Yard · Local supplier", "true"]]);
    expect(sheet("place").pg71Total).toBe("unknown: no line has both a quantity and a price");
    expect(sheet("conf").pgConfWhat).toBe("Delivery on Dec 18, 2026");
    expect(sheet("conf", {}, { files: { confirm: "slip.pdf · 3 KB" } }).pgFileName).toBe("slip.pdf · 3 KB");
    const move = sheet("move", { date: "Dec 21", reason: "weather" });
    expect(move).toMatchObject({ kitSheetS: true, kitOn: { P76: true }, kitSheetTitle: "Reschedule the delivery · P-2001" });
    // Owner 11: today's day (Chicago) in the date placeholders, the plain stale line, the role in the person sentences.
    expect(move).toMatchObject({ kitPh: { date: "Dec 10, 2026", ddate: "Dec 10, 2026" }, kitStaleLine: "This changed since you opened it.", kitTx: { confirmNext: "Next: confirm with the customer." } });
    expect((move.kitRs as { now: string; reasons: Array<{ label: string; pressed: string }> }).reasons.map((x) => [x.label, x.pressed])).toEqual([["Weather", "true"], ["Crew", "false"], ["Materials", "false"], ["Customer", "false"]]);
    expect(sheet("rec")).toMatchObject({ kitOn: { P73: true }, kitSheetTitle: "Record delivery · P-2001" });
    expect(sheet("supadd", { sname: "New Yard" })).toMatchObject({ kitOn: { P75: true }, kitF: { sname: "New Yard" } });
    expect(sheet("sup", { sup: SUP.id }).shp).toMatchObject({ PGSUP: true });
    // The stale banner is the PG sheets' own and says nothing of a person; a kit sheet never sets it (its text is the design's).
    expect(sheet("place", {}, { stale: true })).toMatchObject({ kitStale: true, pgStaleOrder: "This changed since you opened it. Reload to see the latest, then try again." });
    expect(sheet("move", {}, { stale: true, msg: "The delivery day changed since you opened this. Nothing was saved." })).toMatchObject({ kitStale: false, kitMsg: "The delivery day changed since you opened this. Nothing was saved." });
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
    const sheet = bagOf(data(body(orders)), { ui: { ...NO_UI, line: id(1) } });
    expect(sheet.shp).toMatchObject({ PGLINE: true, PGACT: false, PG71: false });
    expect((sheet.pgLnHist as Array<{ t: string }>).length).toBe(5);
    expect((sheet.pgLnFacts as Array<{ k: string; v: string }>).find((x) => x.k === "Reordered")!.v).toBe("8");
    expect((sheet.pgLnFacts as Array<{ k: string; v: string }>).find((x) => x.k === "Ordered")!.v).toBe("20");
    expect(sheet).toMatchObject({ pgLnActsOn: true, pgLnRead: false });
    // 20 shorted 8 and 8 were reordered: nothing is left to reorder, and the control says so.
    expect((sheet.pgLnActs as Array<{ label: string; off: boolean }>).find((a) => a.label === "Reorder…")).toMatchObject({ off: false });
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
    ...(["picklist", "deliveries", "returns", "costs"] as const).flatMap((tab) => ["owner_admin", "general_contractor", "estimator", "project_manager"].map((role) => bagOf(data(body([boughtJob(role === "owner_admin" || role === "general_contractor", { fulfilment: "delivery" })], { suppliers: [SUP], costViews: costViews() }), { schedule: sched(entry({ status: "confirmed", confirmationNote: "By phone" })) }), { tab, role: role as never, ui: { ...NO_UI, line: id(1) } }))),
  ];
  it("holds no sample customer, job number, supplier or figure for a synthetic job, in any role or tab", () => {
    expect(sentinels.length).toBeGreaterThan(30);
    const out = everything.map(text).join("\n");
    expect(sentinels.filter((w) => out.includes(w))).toEqual([]);
  });

  it("renders the page without the design's sample sentences, with a control only where the role holds it, per role and tab", () => {
    const LITERALS = ["Carson or Jaran", "Wed Nov 18", "As of 10:12", "captured Nov 15", "quote v2", "Hidden-condition", "Starter strip rounds", "10:09 am", "Carson DeYoung"];
    // Never drawn for anyone: waste (Measure's) and Place order (the Order card's button is a different text). The A35b controls are the Owner's and the
    // General contractor's (costs) and the Owner's alone (the photo kinds: a return, a receipt), absent for Sales and the Project manager.
    const NEVER = ["Enter waste for this job…", "Place order…"];
    const FILE_ONLY = ["Record a return…", "Photograph the receipt…", "Choose a receipt file"];
    const COST_DOERS = ["Add supplier invoice…", "Add supplier credit…", "Record supplier payment…", "Type receipt totals…"];
    const DOERS = ["Confirm delivery…", "Move delivery…", "Change supplier…", "Add a supplier…", "Delivered wrong…", "Mark short…", "Reorder…", "Accept", "Refuse…"];
    for (const role of ["owner_admin", "general_contractor", "estimator", "project_manager"] as const) {
      for (const tab of ["picklist", "deliveries", "returns", "costs"] as const) {
        const priced = role === "owner_admin" || role === "general_contractor";
        const v = bagOf(data(body([boughtJob(priced, { fulfilment: "delivery" })], { suppliers: [SUP], costViews: priced ? costViews() : undefined }), { schedule: sched(entry()) }), { role, tab, ui: { ...NO_UI, line: id(1) } });
        const html = renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(v)));
        const plain = html.replace(/<[^>]*>/g, " ");
        expect(LITERALS.filter((x) => plain.includes(x)), `${role} ${tab}`).toEqual([]);
        expect(NEVER.filter((x) => plain.includes(x)), `${role} ${tab}`).toEqual([]);
        if (role !== "owner_admin") expect(FILE_ONLY.filter((x) => plain.includes(x)), `${role} ${tab}`).toEqual([]);
        if (!priced) expect([...DOERS, ...COST_DOERS].filter((x) => plain.includes(x)), `${role} ${tab}`).toEqual([]);
        // The Owner and the General contractor see the cost controls on the Costs tab.
        if (priced && tab === "costs") expect(COST_DOERS.filter((x) => !plain.includes(x)), `${role} ${tab}`).toEqual([]);
        // The photo kinds are the Owner's: his Returns and Order and deliveries tabs draw them.
        if (role === "owner_admin" && tab === "returns") expect(plain).toContain("Record a return…");
        if (role === "owner_admin" && tab === "deliveries") expect(plain).toContain("Photograph the receipt…");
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
    const files = ["bag", "sheets", "save", "actions", "data", "costs"].map((f) => `app/pages/project/materials/${f}.ts`).concat(["Materials"].map((f) => `app/pages/project/materials/${f}.tsx`));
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
