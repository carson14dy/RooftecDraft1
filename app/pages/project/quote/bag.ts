// The Quote page's bag (A31a P1): every value the generated page (app/ui/generated/_pages/Survey2-Quote.tsx, PageBody and PageAfter, the project frame it
// draws first, and the approve sheet P-40 from app/ui/generated/_shell/Sheets.tsx) reads in its live branch, from the job's own data. Pure: no I/O, no
// clock of its own, no design logic and no sample data. The meaning of each key follows the design's logic (once app/ui/legacy/Survey2-Quote.logic.ts, now the sample board's app/sample/quote-design.ts,
// pageVals), read and not imported; only its data-driven paths are here:
//   * `pgFull` is true (the drawn P-1041 branch is the only one that holds history, compare and accept) and `pgOther` is false (its buttons are fixed
//     disabled). A job with no version yet is still `pgFull`, with empty lists and "Prepare version 1…"; `pgEmpty` only links away.
//   * The five drawn-sample cards (the roof plan, the pitch scale, the inspection, "What the customer asked", Materials) have show keys (repin-keys.ts),
//     all false.
//   * A job whose amounts are withheld (Sales on another rep's job: the server's `amountsWithheld`; not the General contractor, whose every body says it) is the design's `pgNotOwn` panel, with no amount.
//   * The General contractor's bag is decided here by his role, not by what the server happened to leave out: it holds versions, states, each
//     section's area, pitch and "In scope" line, and the read-only Sent history; never a price, a total, the preview, the typed-price fold, a margin
//     warning or an action.
//   * Controls with no engine behind them (the warranty choice, discount lines, the excise line, back-solve, a per-version "leave a section off", the
//     Sales "submit with a note") are off; the hand-over control is the Owner's and an Admin's only (E2 is blocked; Sales and the Project manager see the
//     approved version and the Sent history).
// No money arithmetic: a total, a "known so far" figure and a section's price are the engine's text; a history change is left out. Unknown is never
// zero: an unknown is the word "unknown" with the engine's reason, and an absent (withheld) amount is not drawn.
import { grouped, money, pitchText } from "../../../components/measurements/view";
import { shortHash } from "../../../components/quote/view";
import { settingChip } from "../../../kit/SettingChip";
import type { MemberRole } from "../../../lib/viewer";
import { shellHref } from "../../../shell/links";
import { dayText, frameTab, frameValues, JOB_TABS, projectTabHref, todayIn, wordOf } from "../../../shell/ProjectFrame";
import { kitLive } from "../../../shell/kit-text";
import type { Bag } from "../../../ui/runtime";
import { momentText } from "../overview/bag";
import { asOfText } from "../../pipeline/bag";
import { headSourceWord } from "../overview/data";
import { ACCEPT_WAYS, type DeliveryView, type QuoteData, type QuoteDetail, type QuotePageBody, type QuoteVersionHead, type SectionBody, currentOf } from "./data";
import { repinKeys } from "./repin-keys";
import { t, tp } from "./words";

export type Sheet = "" | "ap" | "prep" | "tp" | "acc" | "cmp" | "hist" | "more";

/** The prepare sheet's fields: what the person typed or chose. `mode` is the sheet's own word for the pricing choice. */
export interface PrepState {
  mode: "cash" | "insurance" | "cost" | "typed";
  typed: string;
  extras: Array<{ t: string; a: string }>;
  notIncl: string;
  labSec: string;
  labA: string;
  labWhy: string;
  stA: string;
  stWhy: string;
}

/** What the person has typed or chosen on the page (React state in Quote.tsx). */
export interface UiState {
  sheet: Sheet;
  /** The typed-price fold under the approve button is open. */
  fold: boolean;
  tp: { price: string; until: string; why: string };
  tpE: { msg: string; price: string; until: string };
  /** The typed price after the fold's check: dollars text, and the day as "YYYY-MM-DD" or "" (the company's price-hold days). Set when the confirm sheet opens. */
  tpOk: { price: string; until: string; why: string } | null;
  tpConf: string;
  ap: { until: string; err: string; msg: string };
  prep: PrepState;
  prepErr: string;
  acc: { how: string; note: string };
  accE: string;
  /** A call is on its way: the sheets' buttons are off and say so. */
  busy: boolean;
}

export const NO_PREP: PrepState = { mode: "cash", typed: "", extras: [], notIncl: "", labSec: "", labA: "", labWhy: "", stA: "", stWhy: "" };
export const NO_UI: UiState = {
  sheet: "", fold: false, tp: { price: "", until: "", why: "" }, tpE: { msg: "", price: "", until: "" }, tpOk: null, tpConf: "", ap: { until: "", err: "", msg: "" },
  prep: NO_PREP, prepErr: "", acc: { how: "", note: "" }, accE: "", busy: false,
};

/** What the page's controls do (Quote.tsx wires them; the tests pass no-ops). */
export interface Actions {
  go: (href: string) => void;
  patch: (p: Partial<UiState>) => void;
  closePop: () => void;
  pickVersion: (id: string) => void;
  openApprove: () => void;
  approveGo: () => void;
  openReturn: () => void;
  openVoid: () => void;
  openDecline: () => void;
  withdraw: () => void;
  openPrepare: () => void;
  prepGo: () => void;
  openCompare: () => void;
  openHistory: () => void;
  openMore: () => void;
  openAccept: () => void;
  acceptGo: () => void;
  foldToggle: () => void;
  tpGo: () => void;
  tpApprove: () => void;
  tpReload: () => void;
  openSend: () => void;
  openSignedCopy: () => void;
  deliverySent: (d: DeliveryView) => void;
  deliveryEarlier: (d: DeliveryView) => void;
  deliveryFail: (d: DeliveryView) => void;
  openModel: () => void;
  retry: () => void;
  menuKey: (e: { key: string; currentTarget: EventTarget | null; preventDefault(): void }) => void;
}

const noop = () => {};
export const NO_ACTIONS: Actions = {
  go: noop, patch: noop, closePop: noop, pickVersion: noop, openApprove: noop, approveGo: noop, openReturn: noop, openVoid: noop, openDecline: noop, withdraw: noop, openPrepare: noop,
  prepGo: noop, openCompare: noop, openHistory: noop, openMore: noop, openAccept: noop, acceptGo: noop, foldToggle: noop, tpGo: noop, tpApprove: noop, tpReload: noop, openSend: noop,
  openSignedCopy: noop, deliverySent: noop, deliveryEarlier: noop, deliveryFail: noop, openModel: noop, retry: noop, menuKey: noop,
};

export interface QuoteInput {
  jobId: string;
  role: MemberRole;
  userId: string;
  timeZone?: string;
  data: QuoteData;
  /** The version id the person picked ("" for the newest): the page marks it pressed. */
  picked?: string;
  /** The moment to read the clock at; null before the page has mounted (the frame's due chip is then not marked overdue). */
  now: Date | null;
  offline: boolean;
  /** When the data on the page was last read; null or absent when it is not known (the "As of" line then stays off). */
  fetchedAt?: Date | null;
  ui: UiState;
  act: Actions;
  /** The shell's own values (sh* keys). */
  office?: Bag;
}

const DEFAULT_ZONE = "America/Chicago";
const zoneOf = (z: string | undefined) => {
  try {
    if (!z) return DEFAULT_ZONE;
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return DEFAULT_ZONE;
  }
};
const PLAIN_AVATAR = "background:#ECEEF2;color:#3B4A5A";
/** Whole cents as the API's dollars text ("895000" to "8950.00"): placing a point, not arithmetic. */
export const dollarsOfCents = (cents: string): string => {
  const neg = cents.startsWith("-");
  const d = (neg ? cents.slice(1) : cents).padStart(3, "0");
  return `${neg ? "-" : ""}${d.slice(0, -2)}.${d.slice(-2)}`;
};

const STATE_WORD = (h: Pick<QuoteVersionHead, "state" | "superseded" | "withdrawn">): string => {
  if (h.state === "accepted") return t("Accepted, locked");
  if (h.state === "voided") return t("Voided");
  if (h.state === "declined") return t("Declined");
  if (h.superseded) return t("Superseded");
  if (h.state === "approved") return t("Approved");
  if (h.state === "issued") return t("Sent");
  if (h.state === "returned") return h.withdrawn ? t("Withdrawn") : t("Returned");
  return t("Sent for approval");
};
const PILL = (word: string): string =>
  /^(Approved|Sent|Accepted, locked)$/.test(word) ? "pg-pill is-ok" : /^(Superseded|Voided|Declined|Withdrawn)$/.test(word) ? "pg-pill is-old" : word === "Returned" ? "pg-pill is-ret" : "pg-pill";
const MODE_WORD = (h: Pick<QuoteVersionHead, "pricing">): string =>
  h.pricing.mode === "direct-rate" ? (h.pricing.basis === "insurance" ? t("Direct rate, insurance") : t("Direct rate, cash")) : h.pricing.mode === "cost-derived" ? t("Cost-derived") : t("Typed final price");

/** The compare view's pricing-mode cell, which the server writes as the stored code ("direct-rate (cash)", "final-entered"), in the words MODE_WORD uses. */
export const modeCellText = (code: string): string => {
  const m = /^(direct-rate|cost-derived|final-entered)(?: \((cash|insurance)\))?$/.exec(code);
  return m ? MODE_WORD({ pricing: m[1] === "direct-rate" ? { mode: "direct-rate", basis: m[2] === "insurance" ? "insurance" : "cash" } : m[1] === "cost-derived" ? { mode: "cost-derived", basis: null } : { mode: "final-entered", basis: null } } as Pick<QuoteVersionHead, "pricing">) : code;
};

const DELIVERY_WORD: Record<string, string> = { draft: "Draft", queued: "Approved", handed: "Handed off", sent: "Sent", failed: "Failed", suppressed: "Held back" };
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** Every key of the page with its quiet value: off, empty or a no-op. A state overrides what it draws. */
function quiet(): Bag {
  return {
    ...repinKeys(),
    shPageOk: false, kitFrFull: false, pgFull: false, pgOther: false, pgEmpty: false, pgNotOwn: false, pgTrue: true, pgOwner: false, pgSales: false, pgGc: false, pgNoGc: false, pgAmt: false,
    pgCosts: false, pgMargin: false, pgOffline: false, pgAsOf: false, pgSheetOff: false, pgNmWhat: "", pgOverHref: "",
    pgT: { qh: "", old: "", back: "", prepBtn: "", prepH: "", prepNote: "", retNext: "", apBtn: "", wdNote: "", from: "", more: "", accH: "", accBtn: "", hist: "", offH: "", noH: "", noP: "", cmpBtn: "", cmpH: "", cmpA: "", cmpB: "" },
    pgV: {
      v: 0, pills: [], old: false, showBlk: false, blkText: "", ready: false, modeText: "", hasRate: false, rate: "", lineNote: "", addUnk: false, hasGarage: false, garageLab: "", garStyle: "", rows: [], lines: [],
      adj: [], hasAdj: false, sqLine: "", totalKnown: false, totalText: "", totalLink: false, totalBare: false, blkLink: "", laborText: "", bigText: "", typedLab: false, knownLine: false, knownText: "",
      knownWhat: "", apprLine: "", storedLine: "", untilLine: false, untilFull: "", warrLine: "", retLine: "", supLine: "", endLine: "", noteLine: "", showBlocks: false, blocks: [], apActs: false,
      apOff: false, apWhy: "", tpOff: false, tpWhy: "", salesActs: false, subNot: false, subYes: false, subOff: false, subWhy: "", offLine: "",
    },
    pgO: {
      h: "", word: "", pill: "", line: "", locked: false, lockText: "", mayCo: false, coHref: "", coLine: "", hasCo: false, agrHref: "", hasAgr: false, vers: [], rows: [], extras: [], hasExtras: false, price: false,
      sqLine: "", totalText: "", big: "", draft: false, known: "", apLine: "", accLine: "", untilFull: "", blocks: [], apBtn: "", canAp: false, subBtn: "", canSub: false, subWhy: "", cv: false, cvCap: "",
      cvLines: [], cvBad: [], cvHasBad: false, cvHref: "", cvLink: false,
    },
    pgVerList: [], pgCmp: { rows: [], what: [] }, pgCmpOpen: noop, pgHist: [], pgHistOpen: noop, pgHistX: "false",
    pgCv: { lines: [], bad: [], hasBad: false, cap: "", link: false, href: "" }, pgCv0: false,
    pgBackCur: noop, pgAccLock: false, pgAccBanner: "", pgAgr: false, pgAccLine: "",
    pgPrepShow: false, pgCoShow: false, pgPrepOff: false, pgPrepWhy: "", pgPrepOpen: noop,
    pgMNone: false, pgMHas: false, pgMAria: "", pgMBg: "", pgModel: noop,
    // The drawn-sample cards' own text: empty, never drawn live.
    pgPlanAria: "", pgScaleAria: "", pgTicks: [], pgPitchLow: "", pgPitchAt: "", pgPitchSteep: "", pgGarPitch: "", pgGarWalk: "", pgPhoto: noop, pgChipPrc3: noop, pgChipPrc10: noop, pgChipMat4: noop, pgAskNote: "",
    pgHoldShow: false, pgHold: { text: "", chip: false, enter: false, rep: false }, pgApOpen: noop, pgReturn: noop,
    pgFold: false, pgFoldX: "false", pgFoldToggle: noop, pgTp: { price: "", until: "", why: "" }, pgTpE: { msg: "", price: "", until: "" }, pgTpBad: { price: "false", until: "false" },
    pgTpIn: { price: noop, until: noop, why: noop }, pgTpGo: noop, pgTpOk: { vText: "", priceT: "", until: "", costT: "", costWhat: "" }, pgTpLabel: "", pgTpConf: "", pgTpReload: noop, pgTpApprove: noop, pgUntilHelp: "",
    pgSubLabel: "", pgSubNote: "", pgSubNoteIn: noop, pgSubmit: noop, pgWithdraw: noop, pgSubMine: "",
    pgSend: { show: false, emailCls: "", open: noop, hasRec: false, rec: "", paper: false, paperText: "", wait: false, waitText: "" },
    pgAccShow: false, pgAccOff: false, pgAccWhy: "", pgAccOpen: noop, pgSignShow: false, pgSignLabel: "", pgSign: noop,
    pgMoreShow: false, pgMoreX: "false", pgMoreOpen: noop, pgMore: [],
    pgShFirst: false, pgShLoading: false, pgShUnavail: false, pgShReady: false, pgShRetry: noop, pgShFirstText: "", pgShNone: "", pgPage: [], pgSigned: [], kitDelRowsJob: [], pgDelNone: false,
    pgAcc: { v: 0, until: "", signed: "", note: "" }, pgAccE: "", pgAccHow: [], pgAccNoteIn: noop, pgAccGo: noop,
    pgOffWhy: "", pgOffE: "", pgOffBad: "false", pgOffLabel: "", pgOffIn: noop, pgOffGo: noop,
    pgPr: { mode: "", typed: "", notIncl: "", labSec: "", labA: "", labWhy: "", stA: "", stWhy: "" }, pgPrE: "", pgPrIn: { typed: noop, notIncl: noop, labSec: noop, labA: noop, labWhy: noop, stA: noop, stWhy: noop },
    pgPrModes: [], pgPrWarr: [], pgPrExtras: [], pgPrXFull: false, pgPrXAdd: noop, pgPrDisc: [], pgPrDAdd: noop, pgPrFixed: [], pgPrFixedAny: false, pgPrSecs: [], pgPrTyped: false, pgPrLabel: "", pgPrNotice: "", pgPrGo: noop,
    kitChips: {}, kitHold: { chip: undefined, link: "" },
    // The approve sheet P-40 (the shell's generic sheet): closed.
    ...kitLive(null), kitSheetS: false, kitSheetK: false, kitSheetId: "", kitSheetTitle: "", kitSheetW: "", kitCloseAria: "", kitOn: {}, kitStale: false, kitMsg: "", kitAp: { on: false }, kitF: {}, kitBad: {}, kitErr: {}, kitIn: {}, kitApGo: noop, kitOffHold: false, kitOffLine: "", kitOffB: false,
    shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", shp: {}, kitAnch: "", shCloseBtn: noop, shScrim: noop, shMenuKey: noop, shAnchRight: false,
    // The project frame's own keys.
    kitFrOn: false, kitFrCrumb: "", kitFrCrumbHref: "", kitFrCrumbJob: "", kitFrCrumbTab: "", kitFrTitle: "", kitFrSub: "", kitFrActs: [], kitFrHasMore: false, kitFrMoreX: "false",
    kitFrMoreOpen: noop, kitFrMore: [], kitFrWhoAv: PLAIN_AVATAR, kitFrWhoInit: "?", kitFrWho: "", kitFrNextText: "", kitFrDueCls: "kit-due", kitFrDue: "",
    kitFrCanStrip: false, kitFrDone: noop, kitFrChange: noop, kitFrCanReassign: false, kitFrReassign: noop, kitFrTabsList: [], kitFrStepName: "", kitFrTrack: [], kitFrEmpty: false,
    kitFrFirst: { title: "", text: "" }, kitJobId: "",
  };
}

/** The shell's own keys (popups, menus, the page's role check): what the office layout passes, else safe defaults. */
function shellKeys(office: Bag | undefined): Bag {
  return Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k)));
}

function denied(title: string, text: string, link: string, href: string): Bag {
  return { shPageDenied: true, shPermTitle: title, shPermText: text, shPermHref: href, shPermLink: link };
}

/** The page's bag. While the job is read it draws nothing (the page says it is loading); a job that cannot be opened draws the permission panel. */
export function quoteBag(i: QuoteInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const { head, quote, detail } = i.data;
  const back = projectTabHref("overview", i.jobId);
  if (i.role === "crew") return { ...base, ...denied(t("Permission needed"), t("Your role does not open this job."), t("Back to Pipeline"), "/pipeline") };
  if (head === "denied" || quote === "denied") return { ...base, ...denied(t("Permission needed"), t("Your role does not open this job."), t("Back to Pipeline"), "/pipeline") };
  if (head === "missing" || quote === "missing") return { ...base, ...denied(t("Job not found"), t("This job does not exist, or it belongs to another company."), t("Back to Pipeline"), "/pipeline") };
  if (head === "unavailable" || quote === "unavailable") return { ...base, ...denied(t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline."), t("Back to Pipeline"), "/pipeline") };
  if (head === "loading" || quote === "loading") return base;
  if (typeof detail === "string" && detail !== "loading") return { ...base, ...denied(t("Could not load this version"), t("Try again in a moment, or go back to the job."), t("Back to Overview"), back) };
  // The General contractor's body always says amountsWithheld (the server strips his amounts): he reads the versions, so only Sales on another rep's job gets the panel.
  if (quote.amountsWithheld && i.role !== "general_contractor") return { ...base, ...withheld(i, head, quote) };
  return { ...base, ...loaded(i, head, quote, typeof detail === "string" ? null : detail) };
}

/** The frame (the project's header, track and tabs) on the Quote tab. */
function frame(i: QuoteInput, head: Exclude<QuoteData["head"], string>): Bag {
  const ov = typeof i.data.overview === "string" ? null : i.data.overview;
  const zone = zoneOf(i.timeZone);
  const address = head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null;
  const retired = head.status === "retired";
  const f = frameValues({
    sample: head.sample === true, jobId: i.jobId, jobNumber: head.jobNumber, address,
    sub: [head.jobNumber, wordOf(head.work_type), ov?.funding ? `Funding: ${ov.funding}` : "", head.lead_source ? `Source: ${headSourceWord(head, wordOf)}` : ""],
    step: { id: retired ? "lost-dead" : ov?.step.id ?? "quote", label: retired ? "Lost & Dead" : ov?.step.label ?? "Quote" },
    accountable: ov?.step.accountable?.name ?? null,
    next: ov?.step.due?.text ?? null,
    due: ov?.step.due?.on ?? null,
    today: i.now ? todayIn(i.now, zone) : null,
    mayOpen: () => true,
    moreOpen: false, moreToggle: noop, menuKey: i.act.menuKey, moreItems: [],
  });
  return { ...f, kitFrCrumbTab: t("Quote"), kitFrTabsList: JOB_TABS.map(([k, label]) => frameTab({ id: k, label, href: projectTabHref(k, i.jobId) }, "quote", [])) };
}

/** A job whose amounts the person may not read: the design's panel, with no amount, no version and no action. */
function withheld(i: QuoteInput, head: Exclude<QuoteData["head"], string>, _q: QuotePageBody): Bag {
  return {
    ...frame(i, head),
    shPageOk: true, kitFrFull: true, pgFull: false, pgNotOwn: true, pgSales: i.role === "estimator", pgNoGc: i.role !== "general_contractor", pgGc: i.role === "general_contractor",
    pgOverHref: projectTabHref("overview", i.jobId),
    pgT: { ...(quiet().pgT as Bag), noH: t("This quote is on another person’s job"), noP: t("Quote amounts and quote controls show only on your own jobs.") },
    shCloseBtn: i.act.closePop, shScrim: i.act.closePop,
  };
}

function loaded(i: QuoteInput, head: Exclude<QuoteData["head"], string>, q: QuotePageBody, detail: QuoteDetail | null): Bag {
  const { role, ui, act, jobId } = i;
  const owner = role === "owner_admin";
  const pm = role === "project_manager";
  const sales = role === "estimator";
  const gc = role === "general_contractor";
  const zone = zoneOf(i.timeZone);
  const offline = i.offline;
  const busy = ui.busy;
  const can = q.can;
  const costs = can.costs && !gc;
  const jobNumber = head.jobNumber;
  const tabHref = (k: string) => projectTabHref(k, jobId);

  // ---- the versions of option 1, oldest first
  const all = q.versions.filter((v) => v.amendsId === null);
  const first = q.options.find((o) => o.position === 1)?.id ?? q.options[0]?.id ?? null;
  const vers = all.filter((v) => v.optionId === first);
  const cur = currentOf(q);
  const x: QuoteVersionHead | null = detail ? detail.version : cur;
  const next = (v: QuoteVersionHead) => vers.find((y) => y.number === v.number + 1) ?? null;
  const prev = (v: QuoteVersionHead) => vers.find((y) => y.number === v.number - 1) ?? null;
  const acceptedAny = vers.find((v) => v.state === "accepted") ?? null;
  const isCur = !!x && !!cur && x.id === cur.id;
  const state = x ? STATE_WORD(x) : "";
  const waiting = !!x && x.state === "draft" && !x.superseded;
  const editable = !gc && isCur && waiting;
  // A draft with a newer version is still approved on a press of Acknowledge (2026-12-16): the server warns, the page asks.
  const supDraft = !gc && !!x && !isCur && x.state === "draft" && x.superseded;
  const mine = !!x && x.prepared?.userId === i.userId;
  const view = detail?.view;
  const basis = x?.pricing.basis ?? null;
  const totalKnown = !gc && !!x?.total && x.total.known;
  const nextN = (cur?.number ?? 0) + 1;

  // ---- the chips (settings): never a number, always "unknown" until the setting is read as set
  const toSettings = () => act.go("/settings");
  const holdUnset = !!x && !x.validUntil.known && x.validUntil.reason === "unset (CLK-10)";
  // A General contractor sees no setting code or price in a chip: his chips are the same keys, with nothing in them (the branches that draw them are off for him).
  const chip = (id: string, name: string, who: string, isSet = false, status = "Unset") => (gc ? { word: "unknown", name: "", id: "", hasId: false, who: "", label: "", cls: "", aria: "", open: noop } : settingChip({ id, name, who, status }, isSet, toSettings));
  const owners = t("the Owner or an Admin");
  const kitChips: Bag = {
    CLK10: chip("CLK-10", t("Price-hold days"), owners, !holdUnset && !!x), LAB2: chip("LAB-2", t("Steep pitch threshold"), owners), LAB4: chip("LAB-4", t("First labor band"), owners),
    MAT4: chip("MAT-4", t("Shingle price"), owners), PRC8: chip("PRC-8", t("Per-job overhead cap"), owners), PRC10: chip("PRC-10", t("Soft decking"), owners), PRC11: chip("PRC-11", t("Typed final price"), owners, false, "Provisional"),
    PRC3: chip("PRC-3", t("Customer pitch add-on"), owners), PRC7: chip("PRC-7", t("Margin floor"), owners), QTY3: chip("QTY-3", t("Waste"), owners),
  };
  const warnCodes = new Set((detail?.warnings ?? []).map((w) => w.code as string));
  // The margin-floor warning shows at approval to every role that reads the quote but the General contractor (c-asphalt.md:51), whatever the role reads of costs.
  const marginWarn = !gc && ["floor-not-checked", "margin-unset", "overhead-unset"].some((c) => warnCodes.has(c));

  // A sample job's prices are SAMPLE prices (sample 2c, Carson, 2026-12-16): said beside every total; a real job adds nothing.
  const sampleTag = head.sample === true ? " (SAMPLE prices)" : "";

  // ---- the version list, newest first
  const metaOf = (v: QuoteVersionHead) =>
    [
      v.prepared ? tp("Prepared {1} by {2}", momentText(v.prepared.at, zone), v.prepared.name ?? t("a former member")) : "",
      MODE_WORD(v),
      // Unknown is not zero and not silent: a cost-derived version with no total yet (margin unset) says so in its row.
      gc ? "" : v.total?.known ? tp("Total {1}", money(v.total.value)) + sampleTag : t("Total unknown"),
      v.state === "returned" && v.stateReason ? tp("{1}: {2}", (v.withdrawn ? t("Withdrawn") : t("Returned")).toLowerCase(), v.stateReason) : "",
    ].filter(Boolean).join(" · ");
  const verList = vers.slice().reverse().map((v) => {
    const word = STATE_WORD(v);
    const on = !!x && v.id === x.id;
    return { v: v.number, vl: `v${v.number}`, word, cls: PILL(word), pressed: on ? "true" : "false", aria: tp(on ? "Version {1}, {2}, showing" : "Version {1}, {2}, show it read-only", v.number, word), meta: metaOf(v), pick: () => act.pickVersion(v.id === cur?.id ? "" : v.id) };
  });

  // ---- the version being read: its figures, from its stored view
  const sections: SectionBody[] = view?.draft?.sections ?? [];
  const rows = sections.map((s) => {
    const left = s.scope.kind === "excluded" ? s.scope.reason : s.scope.kind === "unsupported" ? t("roof system not supported") : "";
    const sq = s.area.squares.known ? grouped(s.area.squares.value) : "not measured";
    const pitch = s.pitch.kind === "unknown" ? "not measured" : pitchText(s.pitch);
    const measured = s.area.squares.known && s.pitch.kind !== "unknown";
    const price = !gc && !left && basis ? s.customer?.[basis]?.total : undefined;
    const labor = costs && s.labor ? (s.labor.known ? money(s.labor.value) : "unknown") : "";
    return {
      label: s.name, sq, pitch,
      on: left ? tp("left off version {1}", x?.number ?? "") : measured ? t("measured") : !s.area.squares.known ? t("not measured: no area yet") : t("not measured: no pitch yet"),
      known: !!price && price.known, priceT: price && price.known ? money(price.value) : "", addon: false, baseT: "", chip: noop,
      nm: !left && !s.area.squares.known, nmG: false, nmO: !left && !s.area.squares.known,
      unk: !gc && !left && measured && !!price && !price.known, unkText: price && !price.known ? price.reason : t("Unknown").toLowerCase(),
      left: !!left, leftText: tp("Excluded: {1}", left), canBack: false, back: noop,
      gcText: left ? tp("Excluded: {1}", left) : measured ? t("In scope") : t("In scope, not measured"),
      laborT: left ? t("not in scope") : labor || t("Unknown").toLowerCase(), hand: false,
    };
  });
  const lines = gc || !view ? [] : (view.extras ?? []).filter((e) => e.amount !== undefined).map((e) => ({ kind: t("Extra"), t: e.description, amt: money(e.amount!) }));
  const adj = !costs || !view?.internal ? [] : [
    ...view.internal.laborOverrides.map((o) => ({ t: `${t("Labor entered by hand")} · ${o.reason}`, amt: money(o.amount) })),
    ...view.internal.steepAddOns.map((o) => ({ t: `${t("Steep add-on, per square")} · ${o.reason}`, amt: money(o.perSquare) })),
  ];
  const known = basis && !gc ? view?.draft?.directRate?.[basis]?.baseKnownPart : undefined;
  const reasons = detail && !gc ? detail.approvable.reasons : [];
  const approvable = !!detail && detail.approvable.ok && totalKnown;
  const untilDay = x?.validUntil.known ? dayText(x.validUntil.value) : "";
  const expired = !!x && x.expired.known && x.expired.value;
  const approvedPill = x?.approved ? tp("Approved by {1}, {2}", x.approved.name ?? t("a former member"), momentText(x.approved.at, zone)) : "";
  const pills = !x ? [] : [
    { cls: PILL(state), text: x.state === "returned" && x.stateReason ? tp("{1}: {2}", state, x.stateReason) : state },
    ...(waiting && x.prepared ? [{ cls: "pg-pill", text: owner || pm ? tp("Waiting for approval · prepared {1}", momentText(x.prepared.at, zone)) : tp("Sent for approval · {1}", momentText(x.prepared.at, zone)) }] : []),
    ...(approvedPill && ["approved", "issued", "accepted"].includes(x.state) ? [{ cls: "pg-pill is-ok", text: approvedPill }] : []),
  ];
  const blocks = reasons.map((r) => ({ pitch: true, text: ` ${r}` }));
  const apWhy = supDraft ? tp("Version {1} has a newer version. Approving it asks you to acknowledge that.", x!.number) : !approvable && editable ? (reasons[0] ?? t("The total is unknown. Approving asks you to acknowledge it.")) : offline && editable ? t("Approving needs a connection. Nothing was saved.") : "";
  const sup = x ? next(x) : null;

  const doc = x?.documentSha256 ?? null;
  const preview = !gc ? detail?.customerPreview : undefined;
  const signed = detail?.signedCopy ?? { attached: false as const };
  const jobDeliveries = typeof i.data.deliveries === "string" ? null : i.data.deliveries.deliveries.filter((d) => d.purpose === "quote");
  const numberOf = (versionId: string) => q.versions.find((v) => v.id === versionId)?.number;
  const sentRec = jobDeliveries?.filter((d) => x && d.versionId === x.id && d.status === "sent").at(-1);

  // ---- the hold banner and the approve sheet
  const noDate = !!x && isCur && ["approved", "issued"].includes(x.state) && !x.validUntil.known;
  const holdShow = !gc && isCur && ((holdUnset && editable) || noDate);
  const untilHelp = gc ? "" : holdUnset ? t("Required, because the price-hold days are not set (CLK-10).") : t("Left empty, the price is valid for the company’s price-hold days from the approval day. Type a date to change it for this version.");
  const chg = (gc ? [] : detail?.changedPrices ?? []).map((c) => {
    const by = tp("changed by {1}, {2}", c.by ?? t("Unknown").toLowerCase(), c.at ? momentText(c.at, zone) : t("time unknown"));
    const amounts = c.amountHidden || c.value === undefined ? t("price not shown") : `${t("default")} ${!c.default ? t("Unknown").toLowerCase() : c.default.known ? c.default.value : tp("unknown ({1})", c.default.reason)}, ${t("used")} ${c.value}`;
    return { t: `${c.what} (${c.id}): ${amounts}, ${by}` };
  });
  const apOpen = ui.sheet === "ap" && !!x && (editable || supDraft) && can.approve;
  const apDone = false;
  // An unknown total no longer disables Approve (Carson, 2026-12-16): the server asks for an Acknowledge and the page shows it.
  const apOff = !detail || offline || busy || apDone;
  const kitAp = {
    on: apOpen, isCo: false, version: tp("Quote v{1} · {2}", x?.number ?? "", jobNumber), totalLabel: t("Total") + sampleTag, total: gc ? t("not shown") : !totalKnown ? t("Unknown").toLowerCase() : money((x!.total as { value: string }).value), after: "", unknown: !totalKnown,
    untilLabel: t("Price valid until"), untilHelp, chg, hasChg: chg.length > 0, noChg: chg.length === 0,
    why: !can.approve ? t("An Owner, an Admin or a Project manager approves a quote version.") : offline ? t("Needs a connection") : "",
    off: apOff, label: busy ? t("Approving…") : t("Approve"),
  };

  // ---- the typed price: the fold, its check and the confirm sheet
  const tpOk = ui.tpOk;
  const tpCost = costs && view?.draft?.labor ? (view.draft.labor.total.known ? money(view.draft.labor.total.value) : t("Unknown").toLowerCase()) : "";

  // ---- hand-over, acceptance and the signed copy
  const handedState = !!x && ["approved", "issued"].includes(x.state);
  const sendShow = owner && can.send && isCur && handedState && !!doc && !gc;
  const accShow = can.accept && isCur && handedState;
  // No valid-until date (CLK-10 unset) no longer disables the button (Carson, 2026-12-16): the server asks for an Acknowledge and the page shows it.
  const accOff = expired || offline || busy;
  const accWhy = !x?.validUntil.known ? t("This version has no valid-until date. Recording its acceptance asks you to acknowledge that.") : expired ? t("This version has expired.") : offline ? t("Recording acceptance needs a connection. Nothing was saved.") : "";
  const accBy = x?.accepted ? tp("Accepted · recorded {1} by {2}", momentText(x.accepted.at, zone), x.accepted.name ?? t("a former member")) : "";

  // ---- history (P-46): who prepared, approved, sent, closed and accepted each version, with the stored document's fingerprint
  const hist = vers.slice().reverse().map((v) => {
    const w = STATE_WORD(v);
    const by = (p: { name: string | null; at: string } | null) => (p ? `${p.name ?? t("a former member")}, ${momentText(p.at, zone)}` : "");
    const ls = [
      v.prepared ? tp("Prepared {1}", by(v.prepared)) : t("Prepared: who and when are not on file"),
      v.approved ? tp("Approved by {1}", by(v.approved)) : "",
      v.issued ? tp("Sent, confirmed by {1}", by(v.issued)) : "",
      v.state === "returned" ? tp("{1}: {2}", v.withdrawn ? t("Withdrawn") : t("Returned"), v.stateReason ?? t("no reason recorded")) : "",
      v.state === "voided" ? tp("Voided: {1}", v.stateReason ?? t("no reason recorded")) : "",
      v.state === "declined" ? tp("Declined: {1}", v.stateReason ?? t("no reason recorded")) : "",
      v.accepted ? tp("Accepted · recorded {1}", by(v.accepted)) : "",
      v.documentSha256 ? tp("Fingerprint {1}…{2}", shortHash(v.documentSha256).slice(0, 4), v.documentSha256.slice(-4)) : t("Not stored yet: a version is stored when it is approved"),
    ].filter(Boolean);
    const here = !!x && v.id === x.id;
    return { vl: tp("Version {1}", v.number), word: w, cls: PILL(w), lines: ls.map((l) => ({ t: l })), cmp: "", openLabel: tp(here ? "Showing version {1}" : "Open version {1}", v.number), cur: here, open: () => { act.pickVersion(v.id === cur?.id ? "" : v.id); act.closePop(); } };
  });

  // ---- compare (A31b): the one being read against the one before it (the first against the second)
  const cmpB = x && vers.length > 1 ? (prev(x) ? x : next(x)!) : null;
  const cmpA = cmpB ? prev(cmpB) : null;
  const cellText = (c: { known: true; text: string } | { known: false; reason: string } | null | undefined) => (!c ? t("not in this version") : c.known ? c.text : tp("unknown ({1})", c.reason));
  const amountText = (c: { known: true; cents: string } | { known: false; reason: string } | null | undefined) => (!c ? t("not in this version") : c.known ? money(dollarsOfCents(c.cents)) : tp("unknown ({1})", c.reason));
  const cmpData = typeof i.data.compare === "object" && i.data.compare ? i.data.compare : null;
  const cmpRows = (cmpData?.rows ?? []).map((r) => {
    const a = "amountA" in r && r.amountA !== undefined ? amountText(r.amountA) : cellText(r.a);
    const b = "amountB" in r && r.amountB !== undefined ? amountText(r.amountB) : cellText(r.b);
    if (r.key === "pricing") return { label: r.label, a: modeCellText(a), b: modeCellText(b), chg: r.diff !== "same", cls: r.diff !== "same" ? "is-chg" : "" };
    return { label: r.label, a, b, chg: r.diff !== "same", cls: r.diff !== "same" ? "is-chg" : "" };
  });
  const cmpWhat = cmpRows.filter((r) => r.chg).map((r) => ({ t: `${r.label}: ${r.a} → ${r.b}` }));
  const cmpNote = i.data.compare === "loading" ? t("Reading the two versions…") : typeof i.data.compare === "string" ? t("The comparison could not be read. Close this and try again.") : !cmpA ? t("This job has one version, so there is nothing to compare yet.") : t("Nothing changed between these versions.");

  // ---- Sent history (K2): the job's quote deliveries, read only except the Owner's and Admins' own steps
  const delRows = (jobDeliveries ?? []).map((d) => {
    const status = DELIVERY_WORD[d.status] ?? cap(d.status);
    const step2 = owner && can.send && d.status === "handed" && !gc;
    return {
      label: tp("Quote v{1}, {2} to {3}", numberOf(d.versionId) ?? "", jobNumber, d.contactName), status, pill: `kit-pill is-${status.toLowerCase().replace(/\s+/g, "-")}`, channel: d.channelText,
      note: d.status === "sent" && d.sentAt ? tp("Sent {1}", momentText(d.sentAt, zone)) : d.status === "failed" ? d.failedReason ?? "" : d.status === "suppressed" ? d.suppressedReason ?? "" : "",
      step1: false, shown: false, body: "", offline, openIt: noop, openLabel: "", copy: noop, copied: false, notShown: false, prepare: noop, prep: "",
      step2, sent: () => act.deliverySent(d), earlier: () => act.deliveryEarlier(d), fail: () => act.deliveryFail(d), failed: false, again: noop, canWithdraw: false, withdraw: noop, notDelivered: false, mine: noop,
    };
  });
  const signedLine = signed.attached && !gc ? [{ t: tp("Signed copy from {1} · {2} · {3}", signed.by.name ?? t("a former member"), signed.method.replaceAll("_", " "), momentText(signed.at, zone)) }] : [];
  const dels = i.data.deliveries;

  // ---- the prepare sheet
  const pr = ui.prep;
  const prSet = (p: Partial<PrepState>) => act.patch({ prep: { ...ui.prep, ...p }, prepErr: "" });
  const val = (e: { target?: { value?: string } }) => e?.target?.value ?? "";
  const draftSecs = i.data.draft?.sections ?? [];
  const modes: Array<[PrepState["mode"], string]> = [["cash", t("Direct rate, cash")], ["insurance", t("Direct rate, insurance")], ...(costs ? [["cost", t("Cost-derived")] as [PrepState["mode"], string]] : []), ...(can.priceFinal ? [["typed", t("Typed final price")] as [PrepState["mode"], string]] : [])];
  const fixed = (i.data.draft?.workNotIncluded ?? []).map((w) => ({ t: tp("{1}: {2} · printed from the excluded section", w.name, w.reason) }));
  const waitingCur = !!cur && cur.state === "draft" && !cur.superseded;

  const showVersion = !!x;
  // The re-pin's holes (the sample job's own texts and links used to fill them): the job's own words and addresses, "" where the branch is not drawn.
  const link = (file: string, hash: string): string => {
    const f = i.office?.$link;
    return typeof f === "function" ? (f as (file: string, hash: string) => string)(file, hash) : shellHref(file, hash);
  };
  const asOf = offline ? asOfText(i.fetchedAt, i.timeZone) : "";
  // The steep add-on goes on the chosen section (Quote.tsx: the picked one, else the first in scope), so its label names that section's own pitch.
  const stSec = draftSecs.find((s) => s.id === pr.labSec) ?? draftSecs.find((s) => s.scope.kind === "in-scope");
  const holes = {
    pgPrStLab: stSec && stSec.pitch.kind !== "unknown" ? tp("Steep add-on for the {1} section, dollars", pitchText(stSec.pitch)) : t("Steep add-on for the chosen section, dollars"),
    // The typed-price fold says only what holds on every job. The Margin floor row shows only when this version's own warnings say the floor was not checked.
    pgFoldText: t("The typed price replaces the computed total."), pgTpFloorShow: !gc && warnCodes.has("floor-not-checked"), pgTpFloorText: !gc && warnCodes.has("floor-not-checked") ? t("not checked · PRC-7") : "",
    pgHrefTotal: "#pg-tot-h", pgHrefAgr: link("Project-Agreement", `#job=${jobId}&from=accepted`), pgHrefCo: link("Project-Production", `#job=${jobId}&s=changes`),
    pgHrefGar: link("Project-Measure", `#job=${jobId}&s=garage`), pgHrefMeas: link("Project-Measure", `#job=${jobId}`), pgHrefChk: link("Project-Measure", `#job=${jobId}&s=checklist`),
    pgReturnLabel: x?.prepared?.name ? `${t("Return to")} ${x.prepared.name}…` : `${t("Return to the estimator")}…`,
    pgSubSentText: x?.prepared ? tp("Sent for approval · {1}", momentText(x.prepared.at, zone)) : t("Sent for approval"),
    pgAsOfText: asOf, pgOhChip: (kitChips.PRC8 as { label: string }).label, pgAccVer: tp("Quote v{1} · {2}", x?.number ?? "", jobNumber),
  };
  return {
    ...frame(i, head),
    shPageOk: true, kitFrFull: true, pgFull: true, pgOther: false, pgNotOwn: false, pgEmpty: false,
    pgOwner: owner, pgSales: sales, pgGc: gc, pgNoGc: !gc, pgAmt: !gc, pgCosts: costs, pgMargin: marginWarn, pgOffline: offline, pgAsOf: offline && !!asOf, pgSheetOff: offline || busy, pgOverHref: tabHref("overview"),
    pgNmWhat: costs ? t("Pitch, customer price and labor") : t("Pitch and customer price"),
    pgT: {
      qh: x ? tp("Quote, version {1}", x.number) : t("Quote"), old: x ? tp("Version {1} is {2}. You are reading it as it was; nothing on it changes.", x.number, state.toLowerCase()) : "", back: cur ? tp("Back to version {1}", cur.number) : "",
      prepBtn: tp("Prepare version {1}…", nextN), prepH: tp("Prepare version {1}", nextN), prepNote: tp("Prepare version {1} freezes today’s inputs. An Owner, an Admin or a Project manager approves it before it goes to the customer.", nextN),
      retNext: t("The preparer prepares a new version with the change. A returned version is never approved."), apBtn: x ? tp("Approve version {1}…", x.number) : "",
      wdNote: x ? tp("Withdrawing takes version {1} back from approval. Prepare a new version to change it.", x.number) : "",
      from: cur ? tp("Starts from version {1}: the measurements and prices as they are today.", cur.number) : t("Starts from the measurements and prices as they are today."), more: x ? tp("More actions for version {1}", x.number) : "",
      accH: x ? tp("Record acceptance of version {1}", x.number) : "", accBtn: busy ? t("Recording…") : t("Record acceptance"), hist: tp("Version history, {1}", jobNumber), offH: "", noH: "", noP: "",
      cmpBtn: cmpA && cmpB ? tp("Compare v{1} and v{2}…", cmpA.number, cmpB.number) : t("Compare versions…"), cmpH: cmpA && cmpB ? tp("Compare version {1} and version {2}", cmpA.number, cmpB.number) : t("Compare versions"),
      cmpA: cmpA ? tp("Version {1}", cmpA.number) : "", cmpB: cmpB ? tp("Version {1}", cmpB.number) : "",
    },
    pgV: !showVersion ? (quiet().pgV as Bag) : {
      v: x!.number, pills, old: !isCur, showBlk: editable && !approvable && reasons.length > 0, blkText: tp(reasons.length === 1 ? "Blocked, {1} reason" : "Blocked, {1} reasons", reasons.length), ready: editable && approvable,
      modeText: MODE_WORD(x!), hasRate: false, rate: "", lineNote: sup && !isCur ? tp("· superseded by v{1}", sup.number) : isCur && vers.length > 1 ? tp("· v{1} superseded", x!.number - 1) : "",
      addUnk: false, hasGarage: false, garageLab: "", garStyle: "", rows, lines, adj, hasAdj: adj.length > 0,
      sqLine: view?.draft?.laborSquares?.total ? (view.draft.laborSquares.total.known ? tp("{1} squares", grouped(view.draft.laborSquares.total.value)) : tp("{1} squares known", grouped(view.draft.laborSquares.knownPart))) : "",
      totalKnown, totalText: totalKnown ? money((x!.total as { value: string }).value) + sampleTag : "", totalLink: false, totalBare: !gc && !totalKnown, blkLink: "",
      laborText: costs && view?.draft?.labor ? (view.draft.labor.total.known ? money(view.draft.labor.total.value) : tp("unknown ({1})", view.draft.labor.total.reason)) : "",
      bigText: gc ? "" : totalKnown ? money((x!.total as { value: string }).value) + sampleTag : t("Unknown"), typedLab: totalKnown && x!.pricing.mode === "final-entered",
      knownLine: !gc && !totalKnown && !!known, knownText: known ? money(known) : "", knownWhat: t(" base on measured squares."),
      apprLine: approvedPill && ["approved", "issued", "accepted"].includes(x!.state) ? approvedPill : "",
      storedLine: doc ? t("The customer document is stored with its fingerprint. It never changes.") : "",
      untilLine: !gc && !!untilDay, untilFull: tp(" Price valid until {1}.", untilDay), warrLine: "",
      retLine: x!.state === "returned" ? tp("{1}: {2}", x!.withdrawn ? t("Withdrawn by the preparer") : t("Returned"), x!.stateReason ?? t("no reason recorded")) : "",
      supLine: x!.superseded && !!sup && !["accepted", "voided", "declined"].includes(x!.state) ? (x!.state === "draft" ? tp("Superseded by version {1}. Approving it asks you to acknowledge that, and it can no longer be accepted.", sup.number) : tp("Superseded by version {1}. It can no longer be approved or accepted.", sup.number)) : "",
      endLine: x!.state === "voided" ? tp("Voided: {1}. It can no longer be sent or accepted.", x!.stateReason ?? t("no reason recorded")) : x!.state === "declined" ? tp("Declined by the customer: {1}.", x!.stateReason ?? t("no reason recorded")) : "",
      noteLine: !gc && x!.outOfDate?.value === true ? tp("Measurements or prices changed after version {1} was prepared. Prepare version {2} to price the change.", x!.number, x!.number + 1) : "", showBlocks: editable && (blocks.length > 0 || marginWarn), blocks,
      apActs: can.approve && (editable || supDraft), apOff: !detail || offline || busy, apWhy,
      tpOff: offline || busy, tpWhy: offline ? t("Approving needs a connection. Nothing was saved.") : "",
      salesActs: sales && editable && mine && can.prepare, subNot: false, subYes: true, subOff: true, subWhy: "", offLine: t("Withdrawing needs a connection. Nothing was saved."),
    },
    pgVerList: verList, pgBackCur: () => act.pickVersion(""),
    pgCmpOpen: act.openCompare, pgCmp: { rows: cmpRows, what: cmpWhat.length ? cmpWhat : [{ t: cmpNote }] },
    pgHistOpen: act.openHistory, pgHistX: ui.sheet === "hist" ? "true" : "false", pgHist: hist,
    pgCv0: !gc && !!preview, pgCv: {
      lines: (preview?.lines ?? []).map((l) => ({ t: l.text })), bad: (preview?.advice ?? []).map((a) => ({ t: a })), hasBad: (preview?.advice.length ?? 0) > 0,
      cap: doc ? tp("Stored copy. Fingerprint {1}…{2} is bound to version {3}.", doc.slice(0, 4), doc.slice(-4), x!.number) : t("Exactly what will print. Draft values, costs and setting codes never print."),
      link: !!doc && !gc, href: x && doc ? `/api/quote-versions/${x.id}/document.pdf` : "",
    },
    pgAccLock: !!x && x.state === "accepted", pgAccBanner: acceptedAny ? tp("Version {1} was accepted. It never changes. Later changes are change orders.", acceptedAny.number) : "",
    pgAgr: !gc && !!x && x.state === "accepted", pgAccLine: accBy,
    pgPrepShow: !gc && can.prepare && !acceptedAny, pgCoShow: !gc && !!acceptedAny, pgPrepOff: sales && waitingCur, pgPrepWhy: sales && waitingCur ? t("Withdraw the request to change the quote.") : "", pgPrepOpen: act.openPrepare,
    pgMNone: !i.data.model, pgMHas: !!i.data.model, pgMAria: tp("Model of the house at {1}", head.address_line ?? jobNumber),
    pgMBg: i.data.model ? `display:block;flex:1 1 auto;width:100%;height:150px;background:center/contain no-repeat url(/api/projects/${jobId}/model-file/content?v=${i.data.model.sha256.slice(0, 12)})` : "", pgModel: act.openModel,
    pgHoldShow: holdShow, pgHold: { text: gc ? "" : noDate ? t("This version has no valid-until date. Recording its acceptance asks you to acknowledge that.") : t("The price-hold days are not set (CLK-10), so each approval needs a valid-until date typed on it."), chip: false, enter: !noDate && can.approve, rep: false },
    kitHold: { chip: kitChips.CLK10, link: t("Enter the date when approving…") }, kitChips,
    pgApOpen: act.openApprove, pgReturn: act.openReturn,
    pgFold: ui.fold, pgFoldX: ui.fold ? "true" : "false", pgFoldToggle: act.foldToggle, pgTp: ui.tp, pgTpE: ui.tpE, pgTpBad: { price: ui.tpE.price ? "true" : "false", until: ui.tpE.until ? "true" : "false" },
    pgTpIn: Object.fromEntries((["price", "until", "why"] as const).map((k) => [k, (e: { target?: { value?: string } }) => act.patch({ tp: { ...ui.tp, [k]: val(e) }, tpE: { msg: "", price: "", until: "" }, tpOk: null })])),
    pgTpGo: act.tpGo, pgUntilHelp: untilHelp, pgTpLabel: busy ? t("Approving…") : t("Approve"), pgTpConf: ui.tpConf, pgTpReload: act.tpReload, pgTpApprove: act.tpApprove,
    pgTpOk: {
      v: x?.number ?? 0, vText: tp("Quote version {1} · {2}", x?.number ?? "", jobNumber), price: tpOk?.price ?? "", priceT: tpOk ? money(tpOk.price) : "", until: tpOk?.until ? dayText(tpOk.until) : t("the company’s price-hold days"),
      why: tpOk?.why ?? "", costT: tpCost, costWhat: tpCost ? t("labor on the measured sections; materials are unknown until the supplier price is set") : "",
    },
    pgSubLabel: busy ? t("Submitting…") : t("Submit for approval"), pgSubNote: "", pgSubNoteIn: noop, pgSubmit: noop, pgWithdraw: act.withdraw, pgSubMine: "",
    pgSend: {
      show: sendShow, emailCls: accShow ? "sv-btn sv-f" : "sv-btn sv-pri sv-f", open: act.openSend, hasRec: !!sentRec && !gc, rec: sentRec?.sentAt ? tp("Sent {1}", momentText(sentRec.sentAt, zone)) : "",
      paper: false, paperText: "", wait: !gc && isCur && waiting, waitText: t("An Owner, an Admin or a Project manager approves a version before it goes to a customer."),
    },
    pgAccShow: accShow, pgAccOff: accOff, pgAccWhy: accWhy, pgAccOpen: act.openAccept,
    pgSignShow: owner && can.send && handedState && !signed.attached, pgSignLabel: t("Attach a signed copy…"), pgSign: act.openSignedCopy,
    pgMoreShow: owner && isCur && !!x && ["draft", "approved", "issued"].includes(x.state) && !x.superseded, pgMoreX: ui.sheet === "more" ? "true" : "false", pgMoreOpen: act.openMore,
    pgMore: x ? [{ label: tp("Void version {1}…", x.number), go: act.openVoid }, ...(handedState && can.accept ? [{ label: t("Mark declined…"), go: act.openDecline }] : [])] : [],
    pgShFirst: false, pgShLoading: dels === "loading", pgShUnavail: dels === "unavailable", pgShRetry: act.retry, pgShReady: dels !== "loading" && dels !== "unavailable", pgShFirstText: t("Nothing sent yet."),
    pgShNone: t("Nothing sent yet."), pgPage: [], pgSigned: signedLine, kitDelRowsJob: delRows, pgDelNone: dels !== "loading" && dels !== "unavailable" && delRows.length === 0 && signedLine.length === 0,
    pgAcc: {
      v: x?.number ?? 0, until: untilDay || t("not set"),
      signed: signed.attached ? tp("Signed copy from {1} · {2} · {3}", signed.by.name ?? t("a former member"), signed.method.replaceAll("_", " "), momentText(signed.at, zone)) : t("No signed copy is attached. One can be attached with “Attach a signed copy…” before recording."),
      note: ui.acc.note,
    },
    pgAccE: ui.accE, pgAccHow: ACCEPT_WAYS.map((h) => ({ label: t(h), pressed: ui.acc.how === h ? "true" : "false", pick: () => act.patch({ acc: { ...ui.acc, how: h }, accE: "" }) })),
    pgAccNoteIn: (e: { target?: { value?: string } }) => act.patch({ acc: { ...ui.acc, note: val(e) } }), pgAccGo: act.acceptGo,
    pgPr: pr, pgPrE: ui.prepErr, pgPrTyped: pr.mode === "typed", pgPrLabel: busy ? t("Preparing…") : tp("Prepare version {1}", nextN),
    pgPrNotice: cur && ["approved", "issued"].includes(cur.state) ? tp("Preparing version {1} means version {2} can no longer be accepted.", nextN, cur.number) : "",
    pgPrIn: Object.fromEntries((["typed", "notIncl", "labSec", "labA", "labWhy", "stA", "stWhy"] as const).map((k) => [k, (e: { target?: { value?: string } }) => prSet({ [k]: val(e) })])),
    pgPrModes: modes.map(([m, label]) => ({ label, note: "", off: false, pressed: pr.mode === m ? "true" : "false", pick: () => pr.mode !== m && prSet({ mode: m }) })),
    pgPrWarr: [], pgPrDisc: [], pgPrDAdd: noop,
    pgPrExtras: pr.extras.map((e, n) => ({
      n: n + 1, lab: tp("Extra {1}, description", n + 1), t: e.t, a: e.a, idT: `pg-f-x${n}`,
      inT: (ev: { target?: { value?: string } }) => prSet({ extras: pr.extras.map((q, j) => (j === n ? { ...q, t: val(ev) } : q)) }),
      inA: (ev: { target?: { value?: string } }) => prSet({ extras: pr.extras.map((q, j) => (j === n ? { ...q, a: val(ev) } : q)) }),
      rm: () => prSet({ extras: pr.extras.filter((_q, j) => j !== n) }),
    })),
    pgPrXFull: pr.extras.length >= 20, pgPrXAdd: () => prSet({ extras: [...pr.extras, { t: "", a: "" }] }),
    pgPrFixed: fixed, pgPrFixedAny: fixed.length > 0, pgPrSecs: costs ? draftSecs.filter((s) => s.scope.kind === "in-scope").map((s) => ({ v: s.id, t: s.name })) : [], pgPrGo: act.prepGo,
    // The approve sheet P-40, drawn by the shell's generic sheet.
    ...(apOpen ? { kitSheetS: true, kitSheetId: "P-40", kitSheetTitle: tp("Approve quote v{1}, {2}?", x!.number, jobNumber), kitSheetW: "width:440px", kitCloseAria: t("Close approve quote") } : {}),
    ...kitLive(i.now ? todayIn(i.now, zone) : null), kitAp, kitF: { until: ui.ap.until }, kitBad: { until: ui.ap.err ? "true" : "false" }, kitErr: { until: ui.ap.err }, kitMsg: apOpen ? ui.ap.msg : "",
    kitIn: { until: (e: { target?: { value?: string } }) => act.patch({ ap: { until: val(e), err: "", msg: "" } }) }, kitApGo: act.approveGo, kitOffHold: busy || offline,
    shp: { PGPREP: ui.sheet === "prep", PGTP: ui.sheet === "tp", PGACC: ui.sheet === "acc", PGCMP: ui.sheet === "cmp", PGHIST: ui.sheet === "hist", PGMORE: ui.sheet === "more", PGOFF: false },
    shCloseBtn: act.closePop, shScrim: act.closePop,
    ...holes,
  };
}
