import { readFileSync } from "node:fs";

import { lineFulfilment, type MaterialEventInput } from "@rooftec/domain";
import { describe, expect, it, vi } from "vitest";

import { materialsBag, NO_ACTIONS, NO_UI } from "../../app/pages/project/materials/bag";
import type { EventView, Figures, LineView, MaterialsBody, MaterialsData, OrderView, ScheduleEntry } from "../../app/pages/project/materials/data";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import { rewrittenLogic } from "./rewritten-logic";

// A35a P1: the Materials page's bag, fed the design's facts for P-1036, gives the same Order card, tiles, supplier card, timeline and Pick list
// keys as the design's own logic (the Owner; a fresh story, then the same job part delivered and short, delivered in full, and a pickup). The
// sample render stays on the design logic; this test keeps the production page bag and the design from drifting. What is compared is what the
// real page can know. EXCLUDED lists every other key of these sections with its reason, and the last test fails when a key of the page is in
// neither list, so an exclusion cannot grow silently.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Project-Materials.tsx");
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");
const read = (rel: string) => readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");

async function design(viewAs = "owner") {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Project-Materials.tsx"]!();
  const L = await rewrittenLogic("Project-Materials", logics);
  const registry = (await import("../../fixtures/canvas/registry")) as unknown as Record<string, any>;
  // The design reads who is viewing from the registry's store (the sample build's own switch), not from a prop.
  if (viewAs === "owner") registry.storeSet("rooftec.viewAs", null);
  else registry.viewAsSet(viewAs);
  const host = new DcHost({ file: "Project-Materials", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs }) });
  const initial = { ...host.logic.state };
  /** The design's bag with some of its page state set (what was delivered, the events, the pickup or delivery choice). */
  const bagWith = (state: Bag = {}, viewAs?: string) => {
    host.logic.state = { ...initial, ...state, ...(viewAs ? { shWho: viewAs } : {}) };
    const { bag, error } = host.bag();
    expect(error, "renderVals").toBeNull();
    return bag as Bag;
  };
  return { bagWith, R: registry };
}

// ---- the design's facts as the server's answer
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
let seq = 0;
const ev = (lineId: string, kind: EventView["kind"], units: number, occurredOn: string): EventView => ({ id: id(500 + ++seq), lineId, kind, units: String(units), occurredOn, receivedAs: null, note: null, jobDocumentId: null });
const figures = (f: Extract<ReturnType<typeof lineFulfilment>, { ok: true }>): Figures => Object.fromEntries(Object.entries(f.fulfilment).map(([k, v]) => [k, v.toString()])) as unknown as Figures;

interface Facts { got: Record<string, number>; short: Record<string, number>; mode: "pickup" | "delivery" }
const WEST = { id: id(60), name: "West store", kind: "local", storeRef: null, phone: null, email: null, addressLine: null, note: null, active: true };
const EAST = { id: id(61), name: "East store", kind: "local", storeRef: null, phone: null, email: null, addressLine: null, note: null, active: true };

/** The design's P-1036 pick list as the engine would hold it after the purchase on Nov 12, its acknowledgement on Nov 13 and the deliveries and shorts in `facts`. */
function server(R: Record<string, any>, facts: Facts, prices: boolean): MaterialsData {
  const PL: Array<[string, string, number, number | null, number | null]> = R.PICKLISTS["P-1036"].lines;
  const lines: LineView[] = PL.map(([name, unit, qty, price], i) => {
    const lid = id(10 + i);
    const events: EventView[] = [ev(lid, "purchase", qty, "2026-11-12"), ev(lid, "supplier_ack", qty, "2026-11-13")];
    if (facts.got[name]) events.push(ev(lid, "delivered", facts.got[name]!, "2026-11-16"));
    if (facts.short[name]) events.push(ev(lid, "shorted", facts.short[name]!, "2026-11-16"));
    const f = lineFulfilment(BigInt(qty), events.map((e): MaterialEventInput => ({ kind: e.kind, units: BigInt(e.units) })), 0n);
    if (!f.ok) throw new Error("the design's facts are not a valid line: " + f.code);
    const base: LineView = { id: lid, lineKey: "k" + i, label: name, sku: null, unit, ordered: String(qty), quantityUnknownReason: null, reorderOfLineId: null, fulfilment: { known: true, value: figures(f) }, events };
    return prices ? { ...base, unitPrice: price === null ? { known: false, reason: "no price" } : { known: true, cents: String(Math.round(price * 100)) }, paid: { known: false, reason: "not purchased" }, pricePaidDiffers: false } : base;
  });
  const order: OrderView = {
    id: id(1), agreementId: id(2), source: "execution_draft", fulfilment: "undecided", supplierId: WEST.id, effectiveSupplierId: WEST.id, effectiveFulfilment: facts.mode, settingId: null, complete: lines.every((l) => l.fulfilment.known && l.fulfilment.value.outstanding === "0" && l.fulfilment.value.reorderable === "0"), ...(prices ? { effectiveSupplier: WEST } : {}), contractVersionId: id(3), changeVersionId: null, warnings: [], createdAt: "2026-10-30T20:30:00.000Z", lines,
    ready: { known: false, reason: "x" }, ...(prices ? { total: { known: false, reason: "a line has no price" } as const, supplierCosts: [], supplierCost: { known: false, reason: "no supplier cost recorded" } as const } : {}),
  };
  const entry: ScheduleEntry = { id: id(70), kind: "delivery", startsOn: "2026-11-18", endsOn: "2026-11-18", status: "tentative", rescheduleReason: null, confirmationNote: null, confirmationDocumentId: null };
  const materials: MaterialsBody = { orderGate: { allowed: true, releaseAt: "", reasons: [] }, orders: [order], suppliers: prices ? [WEST, EAST] : [] };
  return {
    head: { id: id(99), jobNumber: "P-1036", status: "open", revision: 1, work_type: "replacement", lead_source: "referral", address_line: "1 Test St", unit: null, city: "Sioux Falls" },
    overview: "unavailable", materials, schedule: { schedule: { install: null, delivery: entry }, permit: null }, levels: { production: "full", pricebook: "full", materials: "full" }, assignedToMe: true, receiptDocs: [],
  };
}
const live = (d: MaterialsData, role: "owner_admin" | "estimator" | "general_contractor" | "project_manager" = "owner_admin") => materialsBag({ jobId: id(99), role, tab: "picklist", data: d, now: null, ui: NO_UI, act: NO_ACTIONS });
const liveTab = (d: MaterialsData, tab: "deliveries") => materialsBag({ jobId: id(99), role: "owner_admin", tab, data: d, now: null, ui: NO_UI, act: NO_ACTIONS });

/** The design writes a day as "Wed Nov 18, 7:00 am" and the page as "Nov 18, 2026" (the server holds a day, no time, no weekday). */
/** The design says "4 short"; the page says "4 units short" (a pattern needs fixed letters of its own, tests/unit/words-screens.test.ts). */
const unitless = (x: unknown) => String(x).replace(/(\d+) units (short|reordered|returned)/g, "$1 $2");
const norm = (s: unknown) => String(s).replace(/\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) /g, "").replace(/, \d{1,2}:\d\d [ap]m/g, "").replace(/, 2026/g, "").replace(/ · driveway/g, "");

// The keys of each section. EXCLUDED holds the others, each with the reason it is not compared.
const COMPARED = {
  order: ["pgP", "pgFind", "pgFindCls", "pgOrPill", "pgOrPillCls", "pgBought", "pgBoughtLine", "pgFulOn", "pgFulWord", "pgDelOn", "pgDelCls", "pgDelLine", "pgDelTag", "pgDelTagCls", "pgPickOn", "pgPickLine", "pgRdWord", "pgRdCls", "pgRdWhy", "pgRdLink"],
  tiles: ["pgTilesOn", "pgTilesWait", "pgTiles", "pgTilesNote"],
  supplier: ["pgSupOn", "pgSupHas", "pgSupNone", "pgSupName", "pgSupOther", "pgSupMore", "pgSupMoreOn", "pgSupLink"],
  timeline: ["pgTl"],
  gates: ["pgPlaceOn", "pgPlaceRead", "pgFulDo", "pgConfOn", "pgMoveOn", "pgSupChange", "pgSupAdd", "pgRecOn", "pgRcDo", "pgRetDo", "pgRetOff", "pgRetWhy", "pgCostDo", "pgMarginOn"],
  // A35b: the Order and deliveries receipt list (the Owner's: a receipt is a job document only the Owner and an Admin file).
  receipts: ["pgRc", "pgRcNone"],
  picklist: ["pgPrice", "pgRows", "pgTabs", "pgDRows", "pgDNone", "pgDHas"],
} as const;
const EXCLUDED: Record<string, string> = {
  // The re-pin's holes (A35a P2): the drawn sample job's own sentences and dates. The design's logic returns the old text so the sample renders as before;
  // live every one is empty, and the branch that reads it is never drawn (tests/unit/client-bundle.test.ts holds the built page to none of the text).
  ...Object.fromEntries(["pgPlaceReadText", "pgOvrNote", "pgWarnHead", "pgWarnPrcText", "pgWarnStrip", "pgAsOfText", "pgPriceMetaText", "pgStaleLine", "pgStaleOrder", "pgStaleDel", "pgStaleSup", "pgStaleCosts", "pgPlDate", "pgPlDay"].map((k) => [k, "re-pin hole (P2): the design's sample text, empty live and never drawn"])),
  // Order card
  pgBoughtMeta: "the design's line holds the purchase's weekday, the supplier's acknowledgement day and the person; the server's purchase event holds a day and no person (the page's own line is tested in a35a-materials-bag)",
  pgHoldOn: "the design's hold is another job's sample story (P-1039, dates); live it is the server's order gate, tested in a35a-materials-bag",
  pgHoldReasons: "the design's reasons are sample dates; live they are the server's reason lines",
  pgOverride: "sample-only: the Owner's override link is A33's and its design text holds a sample date (P2 re-pin): always false live",
  pgOverrideHref: "sample-only: a design file link (A33's)",
  pgMailOn: "sample-only: the mail-grace chip is A33's (P2 re-pin): always false live",
  pgWarnOn: "the design's warnings are frozen sample text (\"quote v2\", the starter strip): always false live; the P2 re-pin made them holes",
  pgWarnPrc: "the same sample warning text",
  pgPlaceWhy: "the design words its reason by job and person; live it is the hold or the missing quantity (tested in a35a-materials-bag)",
  pgPlaceOff: "follows pgPlaceWhy and the save in flight; tested in a35a-materials-bag",
  pgPlaceGo: "a handler: what it does is tested in a35a-materials-save",
  pgFulRead: "live it is true wherever an order exists; the design shows it only when the control is not offered",
  pgFuls: "a list of handlers; the page presses the server’s effective mode (tested in a35a-materials-bag)",
  pgFulOff: "the design draws its offline line from the connection; live it is always false (a write that cannot reach the server says so in the toast)",
  pgConfGo: "a handler: tested in a35a-materials-save",
  pgMoveGo: "a handler: tested in a35a-materials-save",
  pgDelOffOn: "the design draws its offline line from the connection; live it is always false",
  pgDelNote: "the design's note names how and by whom a delivery was confirmed; the server's entry holds the note and no person (tested in a35a-materials-bag)",
  pgRdHref: "a design file link; live the job's own Production address",
  pgAsOf: "sample-only: \"As of 10:12 am\" is fixed text in the design (P2 re-pin): always false live",
  // Tiles
  // (none)
  // Supplier card
  pgSupKind: "the design's kinds are free text (\"Store pickup\"); the engine's supplier kind is menards, local or other",
  pgSupId: "the design's Store ID chip (MAT-4) is a settings chip; the page draws none",
  pgSupChangeGo: "a handler: tested in a35a-materials-save",
  pgSupAddGo: "a handler: tested in a35a-materials-save",
  // Timeline
  "(not a key) Sales' substitution proposal": "the engine has no event kind for a proposal (open item): no control is drawn for any role, and the design's \"Propose a substitution\" is not compared",
  "(not a key) the General contractor's receipt photo and return": "the design draws pgRcDo, pgRetDo and the receipt list for Jaran; he cannot file the receipt or return_photo kinds (job-documents, 403), so live both are absent for him (open item for Carson). The gate loop asserts that divergence, key by key",
  "(not a key) the Owner's override link": "A33's: the design's link text holds a sample date; pgOverride is false live",
  "(not a key) mail grace": "A33's chip: pgMailOn is false live",
  "(not a key) the timeline's rest": "(not a key) the design's other entries (the hold released by an override, the waste entered, the draft's creation by weekday and person) are facts the engine's GET does not carry as events; live there is the order's creation, the purchase and each line event",
  // Pick list
  pgKnownT: "the design adds the known lines' extensions into \"Known so far $4,900.90\"; the page shows the server's order total only, never a sum of its own (the brief: no summing beyond server totals)",
  pgPlMeta: "the design's line holds the sample squares, waste and the person; live the page says where the quantities come from",
  pgPriceMeta: "sample-only: \"captured Nov 15\" and the freshness chip: always false live (P2 re-pin)",
  pgWasteRow: "waste is Measure's: no engine field on the order (the page links to Measure from a line of its own)",
  pgWasteBtn: "waste is Measure's",
  pgWasteGo: "waste is Measure's",
  pgWasteT: "waste is Measure's",
  pgLastMat: "the design reads the registry's last material day and says it feeds the lien deadline; the page words the last recorded delivery without that claim",
  pgRecNoteOn: "the design shows the note only without the Record delivery button and words it by person; live it is the same rule on the page's own words (tested in a35a-materials-bag)",
  pgRecNote: "the design shows a note only when it has no Record delivery button; with the button absent the page words its own note",
};

/** Every key of the page that is in none of the section lists above: handlers and sheet values, which are not drawn read only, the other tabs, the frame and the shell. */
const OTHER_TABS = ["pgRets", "pgRetNone", "pgRetGo", "pgStates", "pgPermitFee", "pgCostRows", "pgCostNone", "pgCrOff", "pgCrWhy", "pgCostOff", "pgRcptGo", "pgInvGo", "pgCrGo", "pgPayGo", "pgEva", "pgRecGo", "pgRcCam", "pgRcFile", "pgRcHint", "pgRcAsk", "pgT_picklist", "pgT_deliveries", "pgT_returns", "pgT_costs", "pgTabId", "pgTabKey"];
const PAGE_STATE = ["pgFirst", "pgFirstText", "pgLoading", "pgUnavail", "pgRetry", "pgCsvGo", "pgDlHref", "pgDlOff", "kitAnch", "kitChips", "kitFrFull", "kitStale", "kitStaleKeep", "shPageOk", "shPageDenied", "shPermTitle", "shPermText", "shPermHref", "shPermLink", "shp", "shCloseBtn", "shScrim", "shMenuKey"];
const SHEETS = ["pg71Lines", "pg71Save", "pg71Total", "pgActHint", "pgActLabel", "pgActLines", "pgActOffer", "pgActPhoto", "pgActPick", "pgActSave", "pgActSub", "pgActSubOn", "pgActTitle", "pgActWhat", "pgBadA", "pgBusyLabel", "pgConfLabel", "pgConfSave", "pgConfWhat", "pgCostCredit", "pgCostLabel", "pgCostSave", "pgCostTitle", "pgErr", "pgF", "pgFileAsk", "pgFileHint", "pgFileIn", "pgFileName", "pgIn", "pgInvs", "pgLnActs", "pgLnActsOn", "pgLnDecOn", "pgLnDecs", "pgLnFacts", "pgLnFlag", "pgLnFlagOn", "pgLnHist", "pgLnName", "pgLnRead", "pgLnReadT", "pgModes", "pgMsg", "pgOffLine", "pgPhotoGo", "pgPhotoLabel", "pgPhotoOn", "pgPlaceLabel", "pgRcptSave", "pgSaveOff", "pgStaleReload", "pgSupSave", "pgSups", "pgUnitsDown", "pgUnitsUp", "pgWhats"];

const SCENARIOS: Array<{ name: string; facts: Facts; state: (R: Record<string, any>) => Bag }> = [
  { name: "bought, nothing delivered (the design's own start)", facts: { got: {}, short: {}, mode: "delivery" }, state: () => ({}) },
  {
    name: "90 of 94 shingle bundles delivered and 4 marked short",
    facts: { got: { "Architectural shingle": 90 }, short: { "Architectural shingle": 4 }, mode: "delivery" },
    state: () => ({ kitDelivered: { "Architectural shingle": 90 }, pgFacts: { "1036.matEvents": [{ id: "e1", at: "Mon Nov 16, 9:00 am", by: "x", kind: "short", line: "Architectural shingle", units: 4, t: "x" }] } }),
  },
  {
    name: "everything delivered",
    facts: { got: { "Architectural shingle": 94, "Starter strip": 4, "Hip and ridge cap": 5, "Synthetic underlayment": 3, "Ice and water barrier": 4, "Drip edge": 22, "Roof vent (box)": 6, "Coil nails": 5, "Pipe boot": 3 }, short: {}, mode: "delivery" },
    state: () => ({ kitDelivered: { "Architectural shingle": 94, "Starter strip": 4, "Hip and ridge cap": 5, "Synthetic underlayment": 3, "Ice and water barrier": 4, "Drip edge": 22, "Roof vent (box)": 6, "Coil nails": 5, "Pipe boot": 3 } }),
  },
  { name: "pickup chosen", facts: { got: {}, short: {}, mode: "pickup" }, state: () => ({ pgFacts: { "1036.fulfil": { mode: "Pickup" } } }) },
];

describe("the Materials page's bag equals the design logic's on the design's P-1036 facts (A35a)", () => {
  for (const sc of SCENARIOS) {
    it(`the Order card, tiles, supplier card, timeline and Pick list agree: ${sc.name}`, async () => {
      const { bagWith, R } = await design();
      const want = bagWith(sc.state(R));
      const got = live(server(R, sc.facts, true));

      // Order card
      for (const k of ["pgP", "pgFindCls", "pgOrPill", "pgOrPillCls", "pgBought", "pgFulOn", "pgDelOn", "pgDelCls", "pgDelTag", "pgDelTagCls", "pgPickOn", "pgRdWord", "pgRdCls", "pgRdWhy", "pgRdLink"]) expect(got[k], k).toEqual(want[k]);
      // The design words the first line "N of M bundles delivered" (a unit fixed on index 0) and names no line; the page names each line and uses no unit.
      // It also hard-codes "the West store" in the pickup sentence, the sample supplier's name.
      expect(norm(got.pgFind).replace(/^Architectural shingle: /, "").replace("Purchased on ", "Purchased "), "pgFind").toBe(norm(want.pgFind).replace(" bundles delivered", " delivered").replace("Pickup at the West store ", "Pickup at West store on "));
      expect(norm(got.pgBoughtLine).replace("Order purchased on ", "Purchased "), "pgBoughtLine").toBe(norm(want.pgBoughtLine).replace(" by Jaran", "").replace(/ · ref 4471$/, ""));
      expect(String(want.pgFulWord).startsWith(String(got.pgFulWord).replace("The pickup is at ", "Pickup at ")), `pgFulWord ${got.pgFulWord} / ${want.pgFulWord}`).toBe(true);
      expect(norm(got.pgDelLine).replace("Delivery on ", "Delivery "), "pgDelLine").toBe(norm(want.pgDelLine));
      expect(norm(got.pgPickLine).replace("The pickup is at ", "Pickup at "), "pgPickLine").toBe(norm(want.pgPickLine));

      // The receipt list: the design has none on this job and says so; the page, with no receipt photo on the job, says the same.
      for (const k of COMPARED.receipts) expect(got[k], k).toEqual(want[k]);

      // Tiles
      for (const k of COMPARED.tiles) expect(got[k], k).toEqual(want[k]);

      // Supplier card (the kind is excluded)
      for (const k of ["pgSupOn", "pgSupHas", "pgSupNone", "pgSupName", "pgSupMore", "pgSupMoreOn", "pgSupLink"]) expect(got[k], k).toEqual(want[k]);
      const names = (x: unknown) => String(x).split("; ").map((y) => y.split(" · ")[0]);
      expect(names(got.pgSupOther), "pgSupOther").toEqual(names(want.pgSupOther));

      // Timeline: the two entries the engine carries as events (the purchase and its acknowledgement), in the design's order (newest first). The page adds
      // each line event (the design's delivery sheet writes none) and the order's creation, which closes the list.
      const only = (l: string[]) => l.filter((x) => x === "Supplier acknowledged" || x.startsWith("Purchased ·")).map((x) => x.split(" · ").slice(0, 2).join(" · ").replace(", ref 4471", ""));
      const wantTl = (want.pgTl as Array<{ t: string }>).map((e) => e.t);
      const gotTl = (got.pgTl as Array<{ t: string }>).map((e) => e.t);
      expect(only(gotTl)).toEqual(only(wantTl));
      expect(only(gotTl)).toEqual(["Supplier acknowledged", "Purchased · West store"]);
      expect(gotTl.at(-1)).toBe("Draft pick list created from the agreement");

      // Pick list
      expect(got.pgPrice).toBe(want.pgPrice);
      const strip = (r: Record<string, any>) => ({ name: r.name, unit: r.unit, sku: r.sku, unk: r.unk, known: r.known, qtyT: r.qtyT, delT: String(r.delT).replace(/ delivered$/, ""), state: unitless(r.state), up: r.up, ext: r.ext });
      expect((got.pgRows as Array<Record<string, any>>).map(strip)).toEqual((want.pgRows as Array<Record<string, any>>).map(strip));
      // The price state: the design's sample label is never shown; a line with no price reads the same, a priced one names the real source.
      expect((got.pgRows as Array<{ ps: string }>).map((r) => r.ps)).toEqual((want.pgRows as Array<{ up: string }>).map((r) => (r.up === "unknown" ? "No price" : "Pricebook price, date unknown")));
      expect((want.pgRows as Array<{ ps: string }>).some((r) => r.ps === "Sample price")).toBe(true);
      expect((got.pgTabs as Array<{ label: string; sel: string }>).map((t) => [t.label, t.sel])).toEqual((want.pgTabs as Array<{ label: string; sel: string }>).map((t) => [t.label, t.sel]));
      const dStrip = (r: Record<string, any>) => ({ name: r.name, d: r.d, open: r.open, s: r.s, c: r.c, reo: r.reo, aria: r.aria });
      expect((liveTab(server(R, sc.facts, true), "deliveries").pgDRows as Array<Record<string, any>>).map(dStrip)).toEqual((want.pgDRows as Array<Record<string, any>>).map(dStrip));
      expect([got.pgDNone, got.pgDHas]).toEqual([want.pgDNone, want.pgDHas]);
    });
  }

  // The control gates, role by state, against the design's own: the Owner, the General contractor and Sales, on a job part way, delivered in full and picked up.
  for (const who of [["owner", "owner_admin"], ["gc", "general_contractor"], ["sales-gabe", "estimator"], ["pm", "project_manager"]] as const) {
    for (const sc of SCENARIOS) {
      it(`draws the same controls for ${who[0]}: ${sc.name}`, async () => {
        const { bagWith, R } = await design(who[0]);
        const want = bagWith(sc.state(R));
        const got = live(server(R, sc.facts, true), who[1]);
        for (const k of COMPARED.gates) {
          // Jaran: the design draws the receipt photo and Record a return for him; they need a photo kind he cannot file (open item), so live they are absent.
          if (who[0] === "gc" && (k === "pgRcDo" || k === "pgRetDo")) {
            expect([want[k], got[k]], `${who[0]} ${k} (the recorded divergence)`).toEqual([true, false]);
            continue;
          }
          // Gates 3: the design hides the supplier and pickup or delivery controls once the order is complete; the page keeps them for the doers (the server
          // warns, the person acknowledges). The design's own answer is false there, the page's is whatever the role may do.
          if (sc.name === "everything delivered" && (k === "pgFulDo" || k === "pgSupChange") && (who[0] === "owner" || who[0] === "gc")) {
            expect(want[k], `${who[0]} ${k} (design, complete order)`).toBe(false);
            expect(got[k], `${who[0]} ${k} (the recorded divergence: Gates 3)`).toBe(true);
            continue;
          }
          expect(got[k], `${who[0]} ${k}`).toEqual(want[k]);
        }
      });
    }
  }

  it("Sales sees the same rows, tiles and tabs as the design shows Sales; the design’s Sales person (Gabe) has no cost grant, so the server sends no price", async () => {
    const { bagWith, R } = await design("sales-gabe");
    const want = bagWith({});
    const got = live(server(R, SCENARIOS[0]!.facts, false), "estimator");
    expect(got.pgPrice).toBe(want.pgPrice);
    expect((got.pgTabs as Array<{ label: string }>).map((t) => t.label)).toEqual((want.pgTabs as Array<{ label: string }>).map((t) => t.label));
    expect((got.pgRows as Array<{ name: string; qtyT: string; delT: string; state: string }>).map((r) => [r.name, r.qtyT, r.delT.replace(/ delivered$/, ""), unitless(r.state)])).toEqual((want.pgRows as Array<{ name: string; qtyT: string; delT: string; state: string }>).map((r) => [r.name, r.qtyT, r.delT, r.state]));
    expect(got.pgTiles).toEqual(want.pgTiles);
  });
});

describe("every key of the page is compared, excluded with a reason, or in a named group", () => {
  const page = read("app/ui/generated/_pages/Project-Materials.tsx");
  const keysOf = (text: string) => [...new Set([...text.matchAll(/\bv\.([A-Za-z0-9_$]+)/g)].map((m) => m[1]!))].sort();
  const PAGE_KEYS = keysOf(page.slice(page.indexOf("export function PageBody(")));
  const compared = Object.values(COMPARED).flat();
  const excluded = Object.keys(EXCLUDED).filter((k) => !k.startsWith("(not a key)"));

  it("lists no key twice, and every listed key is a key of the page", () => {
    const all = [...compared, ...excluded, ...OTHER_TABS, ...PAGE_STATE, ...SHEETS];
    expect(all.filter((k, n) => all.indexOf(k) !== n)).toEqual([]);
    expect(all.filter((k) => !PAGE_KEYS.includes(k))).toEqual([]);
  });

  it("covers every key the page reads", () => {
    const all = new Set([...compared, ...excluded, ...OTHER_TABS, ...PAGE_STATE, ...SHEETS]);
    expect(PAGE_KEYS.filter((k) => !all.has(k))).toEqual([]);
  });

  it("gives each exclusion a reason of some length", () => {
    for (const [k, why] of Object.entries(EXCLUDED)) expect(why.length, k).toBeGreaterThan(10);
  });
});
