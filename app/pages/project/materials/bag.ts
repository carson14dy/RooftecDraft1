// The Materials page's bag (A35a, part 1: the read-only page): every value the generated page (app/ui/generated/_pages/Project-Materials.tsx,
// PageBody and PageAfter, and the project frame it draws first) reads, from the job's own orders. Pure: no I/O, no clock of its own, no design
// logic and no sample data. The meaning of each key follows the design's logic (once app/ui/legacy/Project-Materials.logic.ts, now the sample board's app/sample/materials-design.ts, pageVals), read and not
// imported. On A28's pattern (app/pages/project/overview/bag.ts):
//   * One order per job is the design's; the engine has the execution order, change-order orders and reorder orders (the brief's fold rule).
//     The Order card is the execution order's. Change-order lines are rows of the pick list with their own tag and mode. A reorder line is no
//     row: its units fold into the line it reorders, and the tiles count each unit once.
//   * Role views come from the server's answers: a price, a supplier cost or a margin is drawn only when the server sent it, and a number the
//     server did not send reads "unknown", never zero. The only arithmetic here is a line's own units times its own unit price, and the sum of
//     units over lines whose quantity is known; the order total is the server's.
//   * Controls (P3): the Order card's, the Supplier card's, the line sheet's and the sheets that record come from ./sheets.ts, gated by the
//     design's role rule cut down by the person's access levels; the order's own `complete` hides them. The A35b controls (the receipt photo,
//     Returns, Costs and their sheets) are ./costs.ts's, on the same gates.
//   * Keys that would draw the design's own sample text stay false (they are listed in tests/unit/a35a-materials-parity.test.ts): the quote
//     warnings, the Owner override line, "As of 10:12 am", the price source note and the Sales line "Carson or Jaran places the order".
import { formatDollars, known, lineExtension, unknown } from "@rooftec/domain";

import type { MemberRole } from "../../../lib/viewer";
import { dayText, frameActions, frameTab, frameValues, JOB_TABS, projectTabHref, todayIn, wordOf } from "../../../shell/ProjectFrame";
import type { Bag } from "../../../ui/runtime";
import { headSourceWord } from "../overview/data";
import { momentText } from "../overview/bag";
import { returnableOf, type EventView, type Figures, type LineView, type MaterialsBody, type MaterialsData, type Money, type OrderView, type ScheduleEntry, type SupplierView } from "./data";
import { repinKeys } from "./repin-keys";
import { costRows, costStates } from "./costs";
import { canRecord, gatesOf, sheetKeys } from "./sheets";
import { type Actions, type Tab, type UiState, TAB_IDS } from "./ui";
import { t, tp } from "./words";

const noop = () => {};
export { NO_ACTIONS, NO_UI, TAB_IDS } from "./ui";
export type { Actions, Tab, UiState } from "./ui";

export interface MaterialsInput {
  jobId: string;
  role: MemberRole;
  timeZone?: string;
  tab: Tab;
  data: MaterialsData;
  /** The moment to read the clock at; null before the page has mounted (so the first render holds no clock text). */
  now: Date | null;
  ui: UiState;
  act: Actions;
  /** The shell's own values (sh* keys). */
  office?: Bag;
}

// ---------- the model: the orders as rows ----------

const big = (s: string): bigint => BigInt(s);
/** Cents as text to dollars. */
export const usd = (cents: string | bigint): string => {
  const c = typeof cents === "bigint" ? cents : big(cents);
  const [whole, frac] = formatDollars(c < 0n ? -c : c).split(".");
  return (c < 0n ? "-$" : "$") + whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac !== undefined ? "." + frac : "");
};
/** A line's unit price times its units, as dollars; "unknown" when either is (the product is the domain's, packages/domain/src/materials.ts). */
const extension = (up: Money | undefined, qty: bigint | null): string => {
  const e = lineExtension(up && up.known ? known(big(up.cents)) : unknown("no price"), qty);
  return e.known ? usd(e.value) : t("unknown");
};
const money = (m: Money | undefined): string | null => (m && m.known ? usd(m.cents) : null);

export interface Figs {
  ordered: bigint;
  delivered: bigint;
  open: bigint;
  short: bigint;
  cancelled: bigint;
  reordered: bigint;
  wrong: bigint;
  returned: bigint;
  pending: bigint;
  accepted: bigint;
  refused: bigint;
  reorderable: bigint;
  /** Delivered or accepted units not yet returned: what a return may take (the engine's fulfilled). */
  returnable: bigint;
}
const ZERO: Figs = { ordered: 0n, delivered: 0n, open: 0n, short: 0n, cancelled: 0n, reordered: 0n, wrong: 0n, returned: 0n, pending: 0n, accepted: 0n, refused: 0n, reorderable: 0n, returnable: 0n };

export interface Row {
  /** The root line's id. */
  id: string;
  order: OrderView;
  line: LineView;
  /** The root line, then the lines that reorder it. */
  members: LineView[];
  bought: boolean;
  label: string;
  unit: string;
  sku: string | null;
  /** The ordered units of the root line, or null: unknown. */
  qty: bigint | null;
  /** The folded figures, or null while the quantity is unknown or the server refused to total the line. */
  figs: Figs | null;
  events: EventView[];
}

const figsOf = (f: Figures): Figs => ({
  ordered: big(f.ordered), delivered: big(f.delivered), open: big(f.outstanding), short: big(f.shorted), cancelled: big(f.cancelled), reordered: big(f.reordered), wrong: big(f.deliveredWrong),
  returned: big(f.returned), pending: big(f.pendingSubstitution), accepted: big(f.substitutionAccepted), refused: big(f.substitutionRefused), reorderable: big(f.reorderable), returnable: returnableOf(f),
});
const addFigs = (a: Figs, b: Figs): Figs => Object.fromEntries((Object.keys(a) as Array<keyof Figs>).map((k) => [k, a[k] + b[k]])) as unknown as Figs;

export const isBought = (o: OrderView): boolean => o.lines.some((l) => l.events.some((e) => e.kind === "purchase"));
/** What the order has now: the server's effective mode and supplier (the newest setting row over the order's own). */
const effMode = (o: OrderView): "pickup" | "delivery" | "undecided" => o.effectiveFulfilment;

export interface Model {
  orders: OrderView[];
  /** The job's execution order (the newest), or null before an agreement is executed. */
  exec: OrderView | null;
  rows: Row[];
  bought: boolean;
  held: boolean;
  /** Every counted line is known, bought and has nothing open, short or cancelled left to reorder, and no substitution waits. */
  complete: boolean;
  got: boolean;
  subOpen: boolean;
  unknownLines: number;
  /** Rows of a change-order order that is not bought yet. */
  toOrder: number;
}

export function modelOf(body: MaterialsBody): Model {
  const orders = body.orders;
  const all = orders.flatMap((o) => o.lines.map((l) => ({ o, l })));
  const byId = new Map(all.map((x) => [x.l.id, x]));
  const rootOf = (id: string): string => {
    let cur = id;
    for (let i = 0; i < 20; i++) {
      const up = byId.get(cur)?.l.reorderOfLineId;
      if (!up || !byId.has(up)) return cur;
      cur = up;
    }
    return cur;
  };
  const rows: Row[] = [];
  for (const { o, l } of all) {
    if (l.reorderOfLineId !== null && byId.has(l.reorderOfLineId)) continue;
    const members = [l, ...all.filter((x) => x.l.id !== l.id && rootOf(x.l.id) === l.id).map((x) => x.l)];
    const known = members.every((m) => m.fulfilment.known);
    const figs = l.ordered === null || !known ? null : members.reduce<Figs>((a, m) => (m.fulfilment.known ? addFigs(a, figsOf(m.fulfilment.value)) : a), ZERO);
    // The folded "ordered" is the root's units plus the units its reorder lines ordered (the design's qty + reordered).
    const events = members.flatMap((m) => m.events);
    rows.push({ id: l.id, order: o, line: l, members, bought: isBought(o), label: l.label, unit: l.unit, sku: l.sku, qty: l.ordered === null ? null : big(l.ordered), figs, events });
  }
  const exec = [...orders].reverse().find((o) => o.source === "execution_draft") ?? null;
  const bought = exec ? isBought(exec) : false;
  const held = !!exec && !bought && !body.orderGate.allowed;
  const counted = rows.filter((r) => r.bought);
  const real = counted.filter((r) => r.figs !== null);
  const unknownLines = rows.filter((r) => r.figs === null).length;
  const toOrder = rows.filter((r) => !r.bought && r.order.source === "change_order").length;
  const subOpen = real.some((r) => r.figs!.pending > 0n);
  const complete = bought && rows.length > 0 && unknownLines === 0 && toOrder === 0 && counted.length === rows.length && real.every((r) => r.figs!.open === 0n && r.figs!.reorderable === 0n);
  return { orders, exec, rows, bought, held, complete, got: real.some((r) => r.figs!.delivered > 0n), subOpen, unknownLines, toOrder };
}

/** The non-reorder orders' modes: one mode, or "differs". */
export function modeOf(m: Model): "pickup" | "delivery" | "undecided" | "differs" | null {
  const orders = m.orders.filter((o) => o.source !== "reorder");
  if (!orders.length) return null;
  const modes = new Set(orders.map(effMode));
  return modes.size === 1 ? [...modes][0]! : "differs";
}

/** The delivery entry that counts: the head of its kind, unless cancelled. */
export const deliveryOf = (data: MaterialsData): ScheduleEntry | null => {
  const s = data.schedule;
  const e = typeof s === "string" ? null : s.schedule.delivery;
  return e && e.status !== "cancelled" ? e : null;
};

/** The sentence for a moved delivery, by the reason the move named. */
const MOVED: Record<string, string> = {
  weather: t("Moved for weather. A move clears the confirmation."), crew: t("Moved for the crew. A move clears the confirmation."),
  materials: t("Moved for materials. A move clears the confirmation."), customer: t("Moved for the customer. A move clears the confirmation."),
};
const MODE_BY = (): Record<"pickup" | "delivery" | "undecided", string> => ({ pickup: t("by pickup"), delivery: t("by delivery"), undecided: t("mode not decided") });
const KIND_WORD: Record<string, string> = { menards: t("Menards"), local: t("Local"), other: t("Other") };
const kindWord = (k: string): string => KIND_WORD[k] ?? wordOf(k);

/** What each reason the order gate names says (the server sends the code; its own words are server/agreements.ts HOLD_REASON_TEXT). */
const HOLD_TEXT: Readonly<Record<string, string>> = {
  no_executed_agreement: t("No executed agreement"),
  windows_open: t("Cancellation windows are still open"),
  held_until: t("Orders are held until the computed release time"),
  mail_grace_unset: t("Mail grace is not set (CLK-6), so the release time is unknown"),
  oral_notice_missing: t("Oral notice not recorded before execution"),
  acknowledgment_missing: t("Notice acknowledgment missing"),
  holiday_table_gap: t("A cancellation window is unknown: the holiday table (CLK-5) does not cover it"),
  cancelled: t("Cancelled by the customer"),
};

const qt = (v: bigint | null | undefined): string => (v === null || v === undefined ? t("unknown") : v.toString());

/** A line's state words (the design's pgLnWord). */
export function lineWord(r: Row, m: Model): string {
  if (r.figs === null) return t("unknown");
  if (!r.bought) return r.order.source === "change_order" ? t("To order · change order") : m.held ? t("Held") : t("Draft");
  const f = r.figs;
  const w = [f.open === 0n && f.reorderable === 0n ? t("Delivered") : f.delivered > 0n ? t("Part delivered") : r.events.some((e) => e.kind === "supplier_ack") ? t("Ordered, acknowledged") : t("Ordered")];
  if (f.short) w.push(tp("{1} units short", f.short.toString()));
  if (f.cancelled) w.push(tp("{1} cancelled by the store", f.cancelled.toString()));
  if (f.reordered) w.push(tp("{1} units reordered", f.reordered.toString()));
  if (f.wrong) w.push(tp("{1} delivered wrong", f.wrong.toString()));
  if (f.returned) w.push(tp("{1} units returned", f.returned.toString()));
  if (f.pending > 0n) w.push(t("substitution not settled"));
  if (f.accepted > 0n) w.push(t("substitution accepted"));
  if (f.refused > 0n) w.push(t("substitution refused"));
  return w.join(" · ");
}

const purchaseDay = (m: Model): string | null => {
  const days = (m.exec?.lines ?? []).flatMap((l) => l.events.filter((e) => e.kind === "purchase").map((e) => e.occurredOn)).sort();
  return days[0] ?? null;
};
const purchaseRef = (m: Model): string | null => {
  for (const l of m.exec?.lines ?? []) for (const e of l.events) if (e.kind === "purchase" && e.purchaseRef) return e.purchaseRef;
  return null;
};

/** The supplier the execution order names, when the role may read the list: the row, or null (none named), or "withheld" (named, and the list is not sent). */
function supplierOf(body: MaterialsBody, m: Model): SupplierView | null | "withheld" {
  if (!m.exec) return null;
  const id = m.exec.effectiveSupplierId;
  if (id === null) return null;
  // The full record rides with the order only for a reader of prices; otherwise the id is all there is.
  const s = m.exec.effectiveSupplier ?? body.suppliers.find((x) => x.id === id);
  if (s) return s;
  return canSeePrices(m) ? { id, name: t("unknown"), kind: "other", storeRef: null, phone: null, email: null, addressLine: null, note: null, active: true } : "withheld";
}

/** The server sends prices only to a reader of them (purchase.read): that is how a role view is told, not by the role's name. */
export const canSeePrices = (m: Model): boolean => m.orders.some((o) => "total" in o);

// ---------- the bag ----------

/** Every key of the page with its quiet value: off, empty or a no-op. A state overrides what it draws. */
function quiet(): Bag {
  return {
    ...repinKeys(), // A35a P2: the re-pin's holes, all empty live
    // The page
    kitAnch: "", kitChips: {}, kitFrFull: false, kitStale: false, kitStaleKeep: noop, shPageOk: false, shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", shp: {},
    shCloseBtn: noop, shScrim: noop, shMenuKey: noop,
    pgP: "", pgFind: "", pgFindCls: "pg-find", pgAsOf: false, pgReady: false, pgFirst: false, pgLoading: false, pgUnavail: false, pgRetry: noop, pgFirstText: "", pgNotReady: true,
    // The Order card
    pgOrPill: "", pgOrPillCls: "kit-pill is-draft", pgBought: false, pgBoughtLine: "", pgBoughtMeta: "", pgPlaceOn: false, pgPlaceRead: false, pgPlaceWhy: "", pgPlaceOff: true, pgPlaceGo: noop,
    pgHoldOn: false, pgOverride: false, pgOverrideHref: "", pgMailOn: false, pgHoldReasons: [], pgFulOn: false, pgFulDo: false, pgFulRead: false, pgFulWord: "", pgFuls: [], pgFulOff: false,
    pgDelOn: false, pgDelCls: "pg-ent", pgDelLine: "", pgDelTag: "", pgDelTagCls: "kit-pill is-draft", pgDelNote: "", pgConfOn: false, pgMoveOn: false, pgDelOffOn: false, pgPickOn: false, pgPickLine: "",
    pgConfGo: noop, pgMoveGo: noop, pgRdWord: "", pgRdCls: "kit-pill is-failed", pgRdWhy: "", pgRdHref: "", pgRdLink: false, pgWarnOn: false, pgWarnPrc: false,
    // Tiles, tabs, the pick list
    pgTilesOn: false, pgTilesWait: false, pgTiles: [], pgTilesNote: "", pgTabs: [], pgTabId: "", pgTabKey: noop, pgT_picklist: false, pgT_deliveries: false, pgT_returns: false, pgT_costs: false,
    pgPrice: false, pgRows: [], pgKnownT: "", pgPlMeta: "", pgPriceMeta: false, pgWasteRow: false, pgWasteBtn: false, pgWasteGo: noop, pgWasteT: "",
    // Order and deliveries
    pgRecOn: false, pgRecOff: false, pgRecGo: noop, pgRecNote: "", pgRecNoteOn: false, pgLastMat: "", pgDRows: [], pgDNone: true, pgDHas: false, pgRc: [], pgRcNone: false, pgRcDo: false,
    pgRcCam: noop, pgRcFile: noop, pgRcHint: false, pgRcAsk: noop,
    // Returns
    pgRets: [], pgRetNone: true, pgRetDo: false, pgRetOff: true, pgRetWhy: "", pgRetGo: noop,
    // Costs
    pgMarginOn: false, pgCostDo: false, pgStates: [], pgPermitFee: "", pgCostRows: [], pgCostNone: true, pgCrOff: true, pgCrWhy: "", pgCostOff: false, pgRcptGo: noop, pgInvGo: noop, pgCrGo: noop, pgPayGo: noop, pgEva: [],
    // The supplier card, the timeline
    pgSupOn: false, pgSupHas: false, pgSupNone: false, pgSupName: "", pgSupKind: "", pgSupId: false, pgSupOther: "", pgSupMore: "", pgSupMoreOn: false, pgSupChange: false, pgSupAdd: false, pgSupLink: false,
    pgSupChangeGo: noop, pgSupAddGo: noop, pgTl: [],
    // The line events sheet (read only) and the sheets that record (not drawn)
    pgLnName: "", pgLnFacts: [], pgLnHist: [], pgLnActs: [], pgLnActsOn: false, pgLnDecs: [], pgLnDecOn: false, pgLnRead: false, pgLnReadT: "", pgLnFlag: "", pgLnFlagOn: false,
    pgActTitle: "", pgActPick: false, pgActLines: [], pgActHint: "", pgActWhat: false, pgWhats: [], pgActOffer: false, pgActPhoto: false, pgPhotoLabel: "", pgPhotoOn: false, pgPhotoGo: noop,
    pgUnitsDown: noop, pgUnitsUp: noop, pgActLabel: "", pgActSub: "", pgActSubOn: false, pgActSave: noop, pgSups: [], pgModes: [], pg71Lines: [], pg71Total: "", pgConfWhat: "", pgFileHint: false,
    pgFileAsk: noop, pgFileName: "", pgFileIn: noop, pgInvs: [], pgCostTitle: "", pgCostCredit: false, pgCostLabel: "", pgF: {}, pgErr: {}, pgBadA: {}, pgMsg: "", pgIn: {}, pgStaleReload: noop,
    pgSaveOff: true, pgBusyLabel: "", pgPlaceLabel: "", pgConfLabel: "", pg71Save: noop, pgConfSave: noop, pgSupSave: noop, pgRcptSave: noop, pgCostSave: noop, pgOffLine: "", pgDlOff: false, pgDlHref: "", pgCsvGo: noop,
    // The project frame's own keys.
    kitFrOn: false, kitFrCrumb: "", kitFrCrumbHref: "", kitFrCrumbJob: "", kitFrCrumbTab: "", kitFrTitle: "", kitFrSub: "", kitFrActs: [], kitFrHasMore: false, kitFrMoreX: "false", kitFrMoreOpen: noop,
    kitOn: {}, kitFrMore: [], kitFrWhoAv: "background:#ECEEF2;color:#3B4A5A", kitFrWhoInit: "?", kitFrWho: "", kitFrNextText: "", kitFrDueCls: "kit-due", kitFrDue: "", kitFrCanStrip: false,
    kitFrDone: noop, kitFrChange: noop, kitFrCanReassign: false, kitFrReassign: noop, kitFrTabsList: [], kitFrStepName: "", kitFrTrack: [], kitFrEmpty: false, kitFrFirst: { title: "", text: "" }, kitJobId: "",
  };
}

const shellKeys = (office: Bag | undefined): Bag => Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k)));

function denied(title: string, text: string, link: string): Bag {
  return { shPageDenied: true, shPermTitle: title, shPermText: text, shPermHref: "/pipeline", shPermLink: link };
}

/** The page's bag. While the job and its orders are read it draws nothing (the page says it is loading); a job or an order list that cannot be opened draws the permission panel. */
export function materialsBag(i: MaterialsInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const { head, materials } = i.data;
  const back = t("Back to Pipeline");
  if (head === "denied" || materials === "denied") return { ...base, ...denied(t("Permission needed"), t("Your role does not open this page."), back) };
  if (head === "missing" || materials === "missing") return { ...base, ...denied(t("Job not found"), t("This job does not exist, or it belongs to another company."), back) };
  if (head === "unavailable") return { ...base, ...denied(t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline."), back) };
  if (head === "loading") return base;
  return { ...base, ...loaded(i, head, materials) };
}

/** The line, folded: its facts as the sheet lists them. */
const LN_EVENT: Record<string, (units: string) => string> = {
  purchase: (u) => tp("Ordered {1} units", u),
  supplier_ack: () => t("Acknowledged by the supplier"),
  delivered: (u) => tp("{1} delivered", u),
  delivered_wrong: (u) => tp("{1} delivered wrong", u),
  shorted: (u) => tp("{1} marked short", u),
  cancelled_by_supplier: (u) => tp("{1} cancelled by the store", u),
  substitution_accepted: (u) => tp("{1} substituted, accepted", u),
  substitution_refused: (u) => tp("{1} substituted, refused", u),
  returned: (u) => tp("{1} units returned", u),
};
/**
 * An order made as pick-up and then changed to delivery: its own column still says pick-up, which is what the lien day follows (migration 030), so a
 * delivery recorded on it writes no delivery day. The server stores no stated receipt for it; this page says so beside the delivery card. The schedule's delivery day is a separate record and is still confirmed or moved as before.
 */
const NO_DAY_RECORDED = (): string => t("This order was made as pick-up, so this delivery is not recorded as a lien delivery day.");
const noLienDay = (o: OrderView, e: EventView): boolean => e.kind === "delivered" && o.fulfilment === "pickup" && o.effectiveFulfilment === "delivery";
const eventText = (e: EventView, label?: string, o?: OrderView): string =>
  (label ? `${label}: ` : "") + LN_EVENT[e.kind]!(e.units) + (e.note ? ` · ${e.note}` : "") + (o && noLienDay(o, e) ? ` · ${NO_DAY_RECORDED()}` : "");

function loaded(i: MaterialsInput, head: Exclude<MaterialsData["head"], string>, mats: MaterialsData["materials"]): Bag {
  const { jobId, tab, ui, act } = i;
  const zone = i.timeZone;
  const o = typeof i.data.overview === "string" ? null : i.data.overview;
  const levels = i.data.levels;
  const mayOpen = (k: string): boolean => (levels ? (levels[k] ?? "full") !== "none" : k !== "payments");
  const tabHref = (k: string) => (k === "materials" ? `/projects/${encodeURIComponent(jobId)}/materials` : projectTabHref(k, jobId));
  const address = head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null;
  const retired = head.status === "retired";
  const squares = o ? o.sections.filter((s) => s.measured && s.squares !== null).reduce((n, s) => n + Number(s.squares), 0) : 0;
  const frame = frameValues({
    sample: head.sample === true, jobId, jobNumber: head.jobNumber, address,
    sub: [head.jobNumber, wordOf(head.work_type), o?.funding ? `Funding: ${o.funding}` : "", o && o.sections.some((s) => s.measured) ? tp("{1} squares measured", squares.toFixed(2)) : "", head.lead_source ? `Source: ${headSourceWord(head, wordOf)}` : ""],
    step: { id: o ? (retired ? "lost-dead" : o.step.id) : "", label: o ? (retired ? "Lost & Dead" : o.step.label) : "" },
    accountable: o?.step.accountable?.name ?? null, next: o?.step.due?.text ?? null, due: o?.step.due?.on ?? null, today: i.now ? todayIn(i.now, zone ?? "America/Chicago") : null,
    mayOpen, moreOpen: false, moreToggle: noop, menuKey: act.menuKey, moreItems: [],
  });
  const frameBag: Bag = {
    ...frame,
    kitFrCrumbTab: t("Materials"),
    kitFrTabsList: JOB_TABS.filter(([k]) => mayOpen(k)).map(([k, label]) => frameTab({ id: k, label, href: tabHref(k) }, "materials", [])),
    // The track's Materials step leads here (the shared frame still words its address as the planned page).
    kitFrTrack: (frame.kitFrTrack as Array<{ sid: string; href: string }>).map((x) => (x.sid === "materials" && x.href ? { ...x, href: tabHref("materials") } : x)),
    // Without the Overview's answer the page does not know the step: it draws no track rather than a wrong one.
    ...(o ? {} : { kitFrTrack: [], kitFrStepName: "" }),
  };

  if (mats === "loading") return { ...frameBag, shPageOk: true, kitFrFull: true, pgP: head.jobNumber, pgLoading: true, pgFind: t("The order is loading."), pgNotReady: true };
  if (typeof mats === "string") return { ...frameBag, shPageOk: true, kitFrFull: true, pgP: head.jobNumber, pgUnavail: true, pgRetry: act.retry, pgFind: t("The order cannot be shown right now."), pgNotReady: true };

  const body = mats;
  const m = modelOf(body);
  const price = canSeePrices(m);
  // The Costs tab is for a reader of cost: the server sends its cost views for cost.read or purchase.read, so either answer opens it.
  const showCosts = price || !!body.costViews;
  const exec = m.exec;
  const dv = deliveryOf(i.data);
  const scheduleRead = typeof i.data.schedule !== "string";
  const mode = modeOf(m);
  const sup = supplierOf(body, m);
  const supName = sup && sup !== "withheld" ? sup.name : null;
  const day = (d: string) => dayText(d);

  // ---- the finding line
  const modePart = (): string => {
    const md = exec ? effMode(exec) : "undecided";
    if (md === "pickup") return supName ? (dv ? tp("Pickup at {1} on {2}.", supName, day(dv.startsOn)) : tp("Pickup at {1}, day not set.", supName)) : dv ? tp("The pickup is on {1}.", day(dv.startsOn)) : sup === "withheld" ? t("Pickup, store not shown.") : t("Pickup, store not named.");
    if (md === "delivery") return dv ? (dv.status === "confirmed" ? tp("Delivery {1} is confirmed.", day(dv.startsOn)) : tp("Delivery {1} is not confirmed.", day(dv.startsOn))) : scheduleRead ? t("Delivery day not set.") : t("Delivery day unknown.");
    return t("Pickup or delivery is not decided yet.");
  };
  const open = m.rows.filter((r) => r.bought && r.figs && (r.figs.open > 0n || r.figs.reorderable > 0n || r.figs.short > 0n));
  const first = open[0];
  let find: [string, string];
  if (!exec) find = [t("No pick list yet."), "is-warn"];
  else if (!m.bought) find = m.held ? [t("Draft pick list from the agreement. Orders are held: cancellation windows open."), "is-warn"] : [t("Draft pick list. The hold is released; the order is not placed yet."), "is-warn"];
  else if (m.complete) find = [t("Everything ordered is delivered."), "is-ok"];
  else if (!m.got) {
    const sc = m.rows.filter((r) => r.figs && (r.figs.short > 0n || r.figs.cancelled > 0n)).map((r) => `${r.label}: ${[r.figs!.short > 0n ? tp("{1} units short", r.figs!.short.toString()) : "", r.figs!.cancelled > 0n ? tp("{1} cancelled by the store", r.figs!.cancelled.toString()) : ""].filter(Boolean).join(", ")}`).join("; ");
    find = [tp("Purchased on {1}.", day(purchaseDay(m) ?? "")) + " " + modePart() + (sc ? ` ${sc}.` : ""), "is-warn"];
  } else if (!first) find = [m.unknownLines ? t("Some lines have an unknown quantity.") : t("Everything ordered is delivered."), m.unknownLines ? "is-warn" : "is-ok"];
  else {
    const f = first.figs!;
    const head1 = f.short > 0n
      ? `${first.label}: ${tp("{1} of {2} delivered, {3} short", f.delivered.toString(), qt(first.qty), f.short.toString())}${f.reordered ? ` (${tp("{1} units reordered", f.reordered.toString())})` : ""}`
      : `${first.label}: ${tp("{1} of {2} delivered, {3} open", f.delivered.toString(), qt(first.qty), f.open.toString())}`;
    find = [head1 + (open.length > 1 ? ` · ${open.length === 2 ? t("1 other line open.") : tp("{1} other lines open.", open.length - 1)}` : "."), "is-warn"];
  }

  // ---- the Order card
  const pill: [string, string] = !exec ? [t("No order"), "kit-pill is-draft"] : m.held ? [t("Held"), "kit-pill is-failed"] : !m.bought ? [t("Draft"), "kit-pill is-draft"] : m.complete ? [t("Delivered"), "kit-pill is-sent"] : m.got ? [t("Part delivered"), "kit-pill is-draft"] : [t("Purchased"), "kit-pill is-draft"];
  const ref = purchaseRef(m);
  const pday = purchaseDay(m);
  const acks = (exec?.lines ?? []).flatMap((l) => l.events.filter((e) => e.kind === "supplier_ack").map((e) => e.occurredOn)).sort();
  const mdWord = !exec ? "" : MODE_BY()[effMode(exec)];
  const boughtLine = m.bought ? tp("Order purchased on {1}", day(pday ?? "")) + (ref ? ` · ref ${ref}` : "") : "";
  const boughtMeta = m.bought ? [sup === "withheld" ? "" : supName ?? t("no supplier named"), mdWord, acks[0] ? tp("supplier acknowledged {1}", day(acks[0])) : ""].filter(Boolean).join(" · ") : "";

  // ---- the delivery line and the pickup line
  const delShown = m.bought && !m.complete && !!exec && !exec.complete && effMode(exec) === "delivery" && !!dv;
  // A delivery with no day saved (Place order's second write failed): the delivery line says so, and its Move delivery button sets the day.
  const noDay = m.bought && !m.complete && !!exec && !exec.complete && effMode(exec) !== "undecided" && scheduleRead && !dv;
  const conf = dv?.status === "confirmed";
  const moved = dv?.rescheduleReason && !conf ? MOVED[dv.rescheduleReason] ?? "" : "";
  const dayless = !!exec && exec.lines.some((l) => l.events.some((e) => noLienDay(exec, e)));

  // ---- readiness, as Production reads it
  const stillOpen = open.filter((r) => r.figs!.open > 0n || r.figs!.reorderable > 0n).length;
  const counted = m.rows.filter((r) => r.figs !== null && r.bought);
  const rd: [string, string] = !exec ? [t("Not ready"), t("no pick list on this job yet")]
    : m.held ? [t("Not ready"), t("draft pick list; orders are held")]
    : !m.bought ? [t("Not ready"), t("draft pick list")]
    : m.complete && !m.subOpen ? [t("Ready"), t("every line delivered")]
    : !m.got ? [t("Not ready"), t("nothing delivered yet")]
    : m.subOpen ? [t("Not ready"), t("a substitution is not settled")]
    : stillOpen > 0 ? [t("Not ready"), tp("{1} of {2} lines still open", stillOpen, counted.length)]
    : m.unknownLines ? [t("Not ready"), tp("{1} lines have an unknown quantity", m.unknownLines)]
    : [t("Not ready"), t("a change order is not ordered yet")];

  // ---- the tiles: units over the lines whose quantity is known, each unit once (a reorder line is folded into the line it reorders)
  const real = counted;
  const sum = (k: keyof Figs) => real.reduce((a, r) => a + r.figs![k], 0n);
  const tiles = [[t("Ordered"), sum("ordered")], [t("Delivered"), sum("delivered")], [t("Open"), sum("open")], [t("Short"), sum("short")], [t("Cancelled"), sum("cancelled")], [t("Returned"), sum("returned")]] as const;
  const unk = m.rows.filter((r) => r.figs === null).length;
  const tilesNote = t("Units across all lines") + (unk ? `; ${unk === 1 ? tp("{1} line with an unknown quantity left out", unk) : tp("{1} lines with an unknown quantity left out", unk)}` : "") + (m.toOrder ? `; ${m.toOrder === 1 ? tp("{1} line from a change order is not on a purchase yet", m.toOrder) : tp("{1} lines from a change order are not on a purchase yet", m.toOrder)}` : "") + ".";

  // ---- tabs
  const tabList: Array<[Tab, string]> = [["picklist", t("Pick list")], ["deliveries", t("Order and deliveries")], ["returns", t("Returns")], ...(showCosts ? ([["costs", t("Costs")]] as Array<[Tab, string]>) : [])];
  const cur: Tab = tabList.some((x) => x[0] === tab) ? tab : "picklist";
  const ids = tabList.map((x) => x[0]);
  const ready = exec !== null;
  const tabKey = (e: { key: string; preventDefault(): void }) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key) || !ids.length) return;
    const at = ids.indexOf(cur);
    const to = e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : (at + (e.key === "ArrowRight" ? 1 : -1) + ids.length) % ids.length;
    e.preventDefault();
    act.tab(ids[to]!);
  };

  // ---- the pick list rows
  const lineOpen = (r: Row) => () => act.openLine(r.id);
  const unitPrice = (r: Row) => r.line.unitPrice;
  const rows = m.rows.map((r) => {
    const up = unitPrice(r);
    const unkLine = r.figs === null;
    const ext = extension(up, r.qty);
    const tag = r.order.source === "change_order" ? tp("change order ({1})", MODE_BY()[effMode(r.order)]) : "";
    return {
      name: r.label, aria: tp("Line events: {1}", r.label), open: lineOpen(r), unit: r.unit, sku: r.sku ?? t("SKU unset"), unk: unkLine, known: !unkLine,
      unkT: t("unknown") + (r.line.quantityUnknownReason ? `: ${r.line.quantityUnknownReason}` : ""), qtyT: qt(r.qty), adj: tag, adjOn: !!tag,
      delT: unkLine ? t("unknown") : !r.bought ? t("not ordered") : tp("{1} of {2} delivered", r.figs!.delivered.toString(), qt(r.qty)), state: lineWord(r, m),
      up: up ? (up.known ? usd(up.cents) : t("unknown")) : "", ext: up ? ext : "",
      ps: !up ? "" : !up.known ? t("No price") : r.line.paid?.known ? t("Price paid") : t("Pricebook price, date unknown"), psCls: up && up.known ? "kit-pill is-draft" : "kit-pill is-draft pg-pu",
    };
  });
  const totals = m.orders.filter((o) => o.source !== "reorder" && o.total).map((o) => ({ o, total: o.total! }));
  const totalWord = (mm: Money) => (mm.known ? usd(mm.cents) : `${t("unknown")}: ${mm.reason}`);
  const knownT = totals.map(({ o, total }) => (o.source === "change_order" ? `${t("Change order")}: ${totalWord(total)}` : totalWord(total))).join(" · ") || t("unknown");

  // ---- order and deliveries
  const delRows = m.rows.filter((r) => r.figs !== null).map((r) => ({
    name: r.label, d: r.bought ? r.figs!.delivered.toString() : t("not ordered"), open: r.figs!.open.toString(), s: r.figs!.short.toString(), c: r.figs!.cancelled.toString(), reo: r.figs!.reorderable.toString(),
    open2: lineOpen(r), aria: tp("Line events: {1}", r.label),
  }));
  const lastDelivered = m.rows.flatMap((r) => r.events).filter((e) => e.kind === "delivered").map((e) => e.occurredOn).sort().pop();
  const recNote = !exec ? t("Nothing is ordered yet.") : m.complete ? t("Everything ordered is delivered.") : !m.bought ? (m.held ? t("Nothing is ordered while the hold stands.") : t("Nothing is ordered yet.")) : !m.got ? t("No delivery recorded yet.") : stillOpen === 0 ? t("Every line is delivered in full or marked.") : "";

  // ---- returns
  const rets = m.rows.flatMap((r) => r.events.filter((e) => e.kind === "returned").map((e) => ({ day: e.occurredOn, t: `${r.label} · ${tp("{1} units returned", e.units)} · ${day(e.occurredOn)}${e.jobDocumentId ? ` · ${t("with a photo")}` : ""}${e.note ? ` · ${e.note}` : ""}` })));
  rets.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));

  // ---- costs (only where the server sent them)
  const cv = body.costViews;
  const permit = typeof i.data.schedule === "string" ? null : i.data.schedule.permit;
  const costsPermit = body.jobCosts?.permitFee;
  const permitFee = (() => {
    if (permit && permit.feeCents !== undefined) {
      const card = permit.cardFeeCents != null ? ` · ${tp("card service fee {1}", usd(permit.cardFeeCents))}` : "";
      return permit.feeCents === null ? t("not entered") : usd(permit.feeCents) + card;
    }
    if (costsPermit !== undefined) return costsPermit === null ? t("not entered") : money(costsPermit) ?? t("not entered");
    return permit === null && !scheduleRead ? t("not shown for your role") : permit === null ? t("not entered") : t("not shown for your role");
  })();
  const rowsOfCosts = costRows(m.orders, usd, day);
  const eva = m.rows.map((r) => {
    const f = r.figs;
    const act0 = f && r.bought && f.delivered > 0n ? f.delivered - f.returned : null;
    const df = act0 === null || r.qty === null ? null : act0 - r.qty;
    return {
      name: r.label, est: qt(r.qty), act: act0 === null ? (f === null ? t("unknown") : t("not delivered yet")) : act0.toString(), diff: df === null ? t("unknown") : df > 0n ? `+${df}` : df < 0n ? `−${-df}` : t("none"),
      estC: (() => {
        const up = unitPrice(r);
        return !up ? t("not shown for your role") : extension(up, r.qty);
      })(),
      actC: t("unknown"), why: [f && f.returned > 0n ? tp("{1} units returned", f.returned.toString()) : "", f && f.short > 0n ? tp("{1} units short", f.short.toString()) : "", r.order.source === "change_order" ? t("from a change order") : ""].filter(Boolean).join(" · "),
    };
  });

  // ---- supplier card
  const others = body.suppliers.filter((s) => s.active && (sup === null || sup === "withheld" || s.id !== sup.id)).map((s) => `${s.name} · ${kindWord(s.kind)}`).join("; ");
  const more = sup && sup !== "withheld" ? [sup.phone, sup.note].filter(Boolean).join(" · ") : "";

  // ---- timeline, newest first, append-only
  const tl: Array<{ key: string; t: string; meta: string }> = [];
  for (const od of m.orders) {
    const mem = od.source === "execution_draft" ? t("Draft pick list created from the agreement") : od.source === "change_order" ? t("Order created from a change order") : t("Reorder created");
    tl.push({ key: od.createdAt, t: mem, meta: momentText(od.createdAt, zone) });
    const seen = new Set<string>();
    for (const l of od.lines) {
      for (const e of l.events) {
        if (e.kind === "purchase" || e.kind === "supplier_ack") {
          const k = `${e.kind}:${e.occurredOn}`;
          if (seen.has(k)) continue;
          seen.add(k);
          const tx = e.kind === "purchase" ? [t("Purchased"), sup && sup !== "withheld" && od.id === exec?.id ? supName : "", e.purchaseRef ? `ref ${e.purchaseRef}` : ""].filter(Boolean).join(" · ") : t("Supplier acknowledged");
          tl.push({ key: e.occurredOn + "T23:59:59.999Z", t: tx, meta: day(e.occurredOn) });
        } else tl.push({ key: e.occurredOn + "T23:59:59.999Z", t: eventText(e, l.label, od), meta: day(e.occurredOn) });
      }
    }
  }
  tl.reverse();
  tl.sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));

  // ---- the line events sheet (read only)
  const row = ui.line ? m.rows.find((r) => r.id === ui.line) : undefined;
  const facts = row
    ? [[t("Ordered"), qt(row.qty)], [t("Delivered"), row.figs ? row.figs.delivered.toString() : t("unknown")], [t("Open"), row.figs ? row.figs.open.toString() : t("unknown")], [t("Short"), row.figs ? row.figs.short.toString() : t("unknown")],
      [t("Cancelled by the store"), row.figs ? row.figs.cancelled.toString() : t("unknown")], [t("Reordered"), row.figs ? row.figs.reordered.toString() : t("unknown")], [t("Delivered wrong"), row.figs ? row.figs.wrong.toString() : t("unknown")], [t("Returned"), row.figs ? row.figs.returned.toString() : t("unknown")]].map((x) => ({ k: x[0]!, v: x[1]! }))
    : [];
  const hist = row ? [...row.events].map((e, n) => ({ n, key: e.occurredOn, t: `${eventText(e, undefined, row.order)} · ${day(e.occurredOn)}` })).sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : b.n - a.n)).map((x) => ({ t: x.t })) : [];
  const flag = row && row.order.source === "change_order" ? t("Added by a change order.") : "";

  const dlBase = exec ? `/api/material-orders/${encodeURIComponent(exec.id)}` : "";
  // Record delivery is the frame's action (the design's pgFrameActs): the Owner and the General contractor, while a bought line has units open.
  const gates = gatesOf(i.role, levels, i.data.assignedToMe);
  // The frame holds two actions: with Record delivery the table link moves to the page (Materials.tsx).
  const frameActs = exec
    ? frameActions(canRecord(m, gates)
        ? [{ label: t("Record delivery"), popup: "dialog", go: () => act.open("rec") }, { label: t("Pick list (PDF)"), href: `${dlBase}/pick-list.pdf` }]
        : [{ label: t("Pick list (PDF)"), href: `${dlBase}/pick-list.pdf` }, { label: t("Pick list (table)"), href: `${dlBase}/pick-list.csv` }])
    : [];
  const holdReasons = m.held ? body.orderGate.reasons.map((r) => ({ t: HOLD_TEXT[r] ?? r })) : [];
  const word = mode === "differs" ? t("Differs by order") : mode === "pickup" ? (supName ? tp("The pickup is at {1}", supName) : t("Pickup")) : mode === "delivery" ? t("Delivery") : mode === "undecided" ? t("Not decided") : "";

  return {
    ...frameBag,
    kitFrActs: frameActs, kitFrHasActs: frameActs.length > 0,
    shPageOk: true, kitFrFull: true, pgP: head.jobNumber, pgFind: find[0], pgFindCls: "pg-find " + find[1], pgAsOf: false, pgReady: ready, pgFirst: !ready, pgFirstText: t("No pick list yet."), pgNotReady: !ready,
    pgOrPill: pill[0], pgOrPillCls: pill[1], pgBought: m.bought, pgBoughtLine: boughtLine, pgBoughtMeta: boughtMeta,
    pgHoldOn: m.held, pgHoldReasons: holdReasons,
    pgFulOn: !!exec, pgFulRead: !!exec, pgFulWord: word,
    pgDelOn: delShown || noDay, pgDelCls: "pg-ent" + (conf ? " is-confirmed" : ""), pgDelLine: dv ? tp("Delivery on {1}", day(dv.startsOn)) : noDay ? t("No delivery day is saved for this order.") : "", pgDelTag: noDay ? t("not set") : conf ? t("confirmed") : t("tentative"), pgDelTagCls: conf ? "kit-pill is-sent" : "kit-pill is-draft pg-pu",
    pgDelNote: [conf && dv?.confirmationNote ? tp("Confirmed how: {1}", dv.confirmationNote) : moved, dayless ? NO_DAY_RECORDED() : ""].filter(Boolean).join(" "),
    pgPickOn: m.bought && !m.complete && !!exec && !exec.complete && effMode(exec) === "pickup" && !noDay, pgPickLine: tp("The pickup is at {1}", supName ?? t("the store")) + ` · ${dv ? day(dv.startsOn) : t("day not set")}`,
    pgRdWord: rd[0], pgRdCls: rd[0] === t("Ready") ? "kit-pill is-sent" : "kit-pill is-failed", pgRdWhy: rd[1], pgRdHref: tabHref("production"), pgRdLink: mayOpen("production"),
    pgTilesOn: ready && m.bought, pgTilesWait: ready && !m.bought, pgTiles: tiles.map(([label, v]) => ({ label, v: real.length ? v.toString() : t("unknown") })), pgTilesNote: tilesNote,
    pgTabs: tabList.map(([id, label]) => ({ id: "pg-tab-" + id, label, sel: id === cur ? "true" : "false", ti: id === cur ? "0" : "-1", pick: () => act.tab(id) })), pgTabId: "pg-tab-" + cur, pgTabKey: tabKey,
    pgT_picklist: ready && cur === "picklist", pgT_deliveries: ready && cur === "deliveries", pgT_returns: ready && cur === "returns", pgT_costs: ready && cur === "costs" && showCosts,
    pgPrice: price, pgRows: rows, pgKnownT: knownT, pgPlMeta: t("Quantities come from the accepted version’s measured takeoff. A quantity the takeoff could not give reads unknown."),
    pgRecNote: recNote, pgRecNoteOn: !!recNote && !canRecord(m, gates), pgLastMat: tp("Last material delivery recorded: {1}.", lastDelivered ? day(lastDelivered) : t("not recorded yet")), pgDRows: delRows, pgDNone: delRows.length === 0, pgDHas: delRows.length > 0,
    pgRets: rets.map((r) => ({ t: r.t })), pgRetNone: rets.length === 0,
    pgStates: showCosts ? costStates(m, body, usd) : [], pgPermitFee: showCosts ? permitFee : "",
    pgCostRows: rowsOfCosts.map((c) => ({ t: c.t })), pgCostNone: price && rowsOfCosts.length === 0, pgEva: showCosts ? eva : [],
    pgSupOn: !!exec && sup !== "withheld", pgSupHas: !!sup && sup !== "withheld", pgSupNone: !!exec && sup === null, pgSupName: supName ?? "", pgSupKind: sup && sup !== "withheld" ? kindWord(sup.kind) : "", pgSupOther: sup && sup !== "withheld" ? others : "",
    pgSupMore: more, pgSupMoreOn: !!more, pgSupLink: price && mayOpen("pricebook"), pgTl: tl.map((x) => ({ t: x.t, meta: x.meta })),
    shp: { PGLINE: !!row && ui.sheet === "", PGACT: ui.sheet === "act", PG71: ui.sheet === "place", PGCONF: ui.sheet === "conf", PGSUP: ui.sheet === "sup", PGRCPT: ui.sheet === "rcpt", PGCOST: ui.sheet === "cost" }, shCloseBtn: act.closeSheet, shScrim: act.closeSheet,
    pgLnName: row?.label ?? "", pgLnFacts: facts, pgLnHist: hist, pgLnRead: !!row, pgLnReadT: "", pgLnFlag: flag, pgLnFlagOn: !!flag,
    // The Order card's buttons, the Supplier card's, the line sheet's actions and every sheet that records (./sheets.ts).
    ...sheetKeys({ jobNumber: head.jobNumber, gates, ui, act, m, body, exec, dv, scheduleRead, today: i.now ? todayIn(i.now, zone ?? "America/Chicago") : null, sup, usd, day, rowOf: (id) => m.rows.find((r) => r.id === id), role: i.role, showCosts, receiptDocs: i.data.receiptDocs }),
  };
}

