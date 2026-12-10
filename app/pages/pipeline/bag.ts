// The Pipeline's page bag (A27a): every value the generated page (app/ui/generated/_pages/Pipeline.tsx, Page and PageAfter) reads.
// Pure: no I/O, no design logic, no sample data. The stage strip, the chip counts and the jobs list come from GET /api/pipeline
// (server/pipeline.ts); the board and the lead work list are A27b's, so their gates are off. Shapes and wording follow the design logic
// (app/ui/legacy/Pipeline.logic.ts, pageVals), copied here and not imported. Every date is formatted from the data; the design's own
// sample strings (day names, times, blocker lines) are not copied.
//
// The date line under the title (pgDateLine) and "As of 10:12 am" (pgAsOfText) are holes of the page (A27a re-pin). This bag fills the
// date line with dateLine(now) from ../dashboard/bag and the as-of with the time the list was fetched. Both read the clock, so both are
// empty until the page has mounted (now is null) and the as-of is empty until a list has been fetched. The as-of line itself (pgAsOf) shows
// only while the client is offline, as the design does (pgAsOf: pn.offline).
import { STEP_GROUPS, STEP_LABELS, STEPS, type Step } from "@rooftec/domain";

import type { Bag } from "../../ui/runtime";
import type { GroupCount } from "../../../server/dashboard-cards";
import type { PipelineListBody, PipelineRow } from "../../../server/pipeline";
import { dateLine, whenText } from "../dashboard/bag";

export type PipelineRowIn = PipelineRow;
export type Chip = "all" | "mine" | "wait" | "overdue" | "held";
export type Sort = "due" | "last" | "step";
/** The list's data: still loading, cannot be read (error), refused (403), or the API's answer. */
export type ListData = "loading" | "unavailable" | "denied" | PipelineListBody;

/** What a press does. Every one is optional: the bag is also drawn with none (tests, the first render). */
export interface PipelineActions {
  chip?: (c: Chip) => void;
  sort?: (s: Sort) => void;
  toggleSort?: (e: { currentTarget: EventTarget | null }) => void;
  /** Show one step's jobs; "" shows them all. */
  step?: (step: string) => void;
  /** Emphasize one stage group's steps; "" clears it. */
  group?: (group: string) => void;
  retry?: () => void;
  /** The live-region message ("Showing 3 jobs in Quote."). */
  say?: (message: string) => void;
}

export interface PipelineInput {
  data: ListData;
  chip: Chip;
  sort: Sort;
  /** The step whose jobs are shown, or "" for the open list. */
  step: string;
  /** The stage group whose steps are emphasized, or "". */
  hl: string;
  /** The moment to read the clock at; null before the page has mounted (every time-dependent text is then empty). */
  now: Date | null;
  /** When the list on screen was fetched; null until one has been (and before mount). */
  fetchedAt?: Date | null;
  /** True while the client is offline (navigator.onLine === false, read after mount). The design shows "As of" only then (pgAsOf: pn.offline). */
  offline?: boolean;
  timeZone?: string;
  /** The signed-in person: "You" and their initials on a job they are accountable for. */
  me?: { userId: string; initials: string };
  /** The role of each accountable person by user id (GET /api/members, Owner/Admin only); a person not in it reads "Assigned". */
  roles?: ReadonlyMap<string, string>;
  /** The live-region message. */
  message?: string;
  sortOpen?: boolean;
  /** The sort button's edges in the page, for the menu's place. */
  sortAnchor?: { right: number; top: number };
  act?: PipelineActions;
  /** The shell's own values (sh* keys: popups, menus, the page's role check). Anything missing takes a safe default. */
  office?: Bag;
}

const noop = () => {};
/** An unknown or not-yet-known count: a dash, never a zero (invariant 6). */
const NONE = "–";
export const CHIPS: ReadonlyArray<{ key: Chip; label: string; empty: string }> = [
  { key: "all", label: "All open", empty: "No open jobs. A lead is the start of every job." },
  { key: "mine", label: "Mine", empty: "None of the open jobs are yours." },
  // The design says "Waiting on Carson"; the app says the Owner (a job waits on an Owner, Admin or Project manager approval).
  { key: "wait", label: "Waiting on the Owner", empty: "Nothing is waiting on the Owner." },
  { key: "overdue", label: "Next action overdue", empty: "No next action is overdue." },
  { key: "held", label: "Held", empty: "No job is held." },
];
export const SORTS: ReadonlyArray<{ key: Sort; label: string }> = [{ key: "due", label: "Due date" }, { key: "last", label: "Last worked" }, { key: "step", label: "Step" }];
/** The strip's group badge (the step whose picture marks the group) and the step colours, from the design's own table (the tree's ticks and bars). */
const BADGE: Record<string, string> = { leads: "leads", bids: "quote", agreement: "agreement", install: "install", closeout: "closeout", "lost-dead": "lost-dead" };
const STEP_COLOR: Record<Step, string> = {
  "opportunity-leads": "#2E6BFF", leads: "#7A1FC2", inspection: "#FF6800", quote: "#FFBA0A", proposal: "#00A0A8", agreement: "#10236C",
  materials: "#6B4A27", install: "#B3381C", closeout: "#977909", paid: "#0FA14A", "follow-up": "#FF6FB5", "lost-dead": "#7C7C82",
};
const GROUP_COLOR = (key: string): string => (key === "bids" ? "#C98F00" : STEP_COLOR[BADGE[key] as Step] ?? "#7C7C82");
const NEUTRAL_AVATAR = "background:#F1F4F7;color:#3B4A5A";

/** The request's query: a step lists its jobs whatever the chip was, so it asks for every chip. The sort is always sent (the design's default is Last worked, the API's is Due date). */
export const queryOf = (chip: Chip, sort: Sort, step: string): string => `chip=${step ? "all" : chip}&sort=${sort}${step ? `&step=${encodeURIComponent(step)}` : ""}`;

/** "As of 10:12 am": the time the data was fetched, in the company's zone, as the design words it. "" when there is none. */
export const asOfText = (at: Date | null | undefined, zone?: string): string => {
  const t = at ? /\d{1,2}:\d{2} [ap]m/.exec(dateLine(at, zone))?.[0] : undefined;
  return t ? `As of ${t}` : "";
};

const plural = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;
const label = (s: string) => STEP_LABELS[s as Step] ?? s;
const groupOf = (step: string) => STEP_GROUPS.find((g) => (g.steps as readonly string[]).includes(step))?.key ?? "";

/** The shell's own keys with safe defaults, then whatever the office layout passes. */
function shellKeys(office: Bag | undefined): Bag {
  return {
    shPageOk: true, shPageDenied: false, shPermTitle: "", shPermText: "", shPermLink: "", shPermHref: "",
    shx: {}, shOpen: {}, shp: {}, kitAnch: "", shAnchRight: "", shMenuKey: noop,
    shBoardLabel: "Closing", shBoardOpen: noop, shPeriodLabel: "Current month", shPeriodOpen: noop, shScrim: noop, shCloseBtn: noop,
    ...Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k))),
  };
}

/** A stored date (YYYY-MM-DD) as "Dec 20" ("Dec 20, 2027" when it is not the year of `today`), read in UTC so no zone moves it. "" when it is not a date. */
export function dayText(ymd: string | null, today: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd ?? "");
  if (!m) return "";
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (Number.isNaN(d.getTime())) return "";
  const year = m[1] === today.slice(0, 4) ? {} : { year: "numeric" as const };
  return d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...year });
}

interface Counts { group: (key: string) => GroupCount | undefined; step: (step: string) => number | undefined }
function countsOf(data: ListData): Counts {
  const groups = typeof data === "string" ? [] : data.steps.groups;
  return { group: (k) => groups.find((g) => g.key === k), step: (s) => groups.flatMap((g) => g.steps).find((x) => x.step === s)?.jobs };
}

/** The stage strip, the tree and its twelve steps (legacy pgTops, kid). `up` (entered this period) is A17's log, not read here: a dash. */
function stripKeys(i: PipelineInput, counts: Counts): Bag {
  const act = i.act ?? {};
  const known = typeof i.data !== "string";
  const note = i.data === "loading" ? "loading" : "cannot be shown right now";
  const upSr = "Entered this period: unknown";
  const pgTops = STEP_GROUPS.map((g) => {
    const c = counts.group(g.key);
    const now: number | string = known && c ? c.now : NONE;
    const kids = g.steps;
    const hl = i.hl === g.key;
    return {
      slug: g.key, name: g.label, sym: BADGE[g.key]!, c: GROUP_COLOR(g.key), n: kids.length, pct: (100 / kids.length).toFixed(4), now, up: NONE, upStyle: "", upSr,
      cls: g.key === "lost-dead" ? "sv-p5x" : "", cur: hl ? "true" : "false", hlCls: hl ? " is-hl" : "",
      aria: `${g.label}: ${typeof now === "number" ? plural(now) : note}, ${upSr}`,
      treeAria: `${g.label} stage, ${typeof now === "number" ? plural(now) : note}. Emphasize its steps`,
      pick: () => act.group?.(g.key), toggle: () => act.group?.(i.hl === g.key ? "" : g.key),
      ticks: kids.map((_k, t) => ({ left: `calc(${((t * 100) / kids.length).toFixed(4)}% + 24.25px)` })),
    };
  });
  const kid = (step: Step, index: number) => {
    const n = counts.step(step);
    const now: number | string = known && n !== undefined ? n : NONE;
    const group = groupOf(step);
    const on = i.step === step;
    return {
      id: step, name: STEP_LABELS[step], now, up: NONE, upStyle: "", upSr, kcls: (step === "lost-dead" ? "sv-tx" : "") + (i.hl && group === i.hl ? " is-hl" : ""),
      anchor: step === "lost-dead" ? "stage-lost-dead" : `kid-${index}`, on: on ? "true" : "false",
      aria: `${STEP_LABELS[step]}: ${typeof now === "number" ? plural(now) : note}. Show these jobs`,
      pick: () => {
        act.step?.(on ? "" : step);
        act.say?.(on ? "Showing all jobs." : typeof now === "number" ? `Showing ${plural(now)} in ${STEP_LABELS[step]}.` : `Showing ${STEP_LABELS[step]}.`);
      },
    };
  };
  return {
    pgTreeOn: true, pgTops, pgTreeF: pgTops.slice(0, 3), pgTreeB: pgTops.slice(3, 5), pgTreeCls: i.hl ? " has-hl" : "",
    pgKidsF: STEPS.slice(0, 6).map((s, k) => kid(s, k)), pgKidsB: STEPS.slice(6, 12).map((s, k) => kid(s, k + 6)),
  };
}

/** One row of the jobs list (legacy row()). A withheld amount shows nothing: not "unknown", not a zero. */
function rowOf(r: PipelineRow, i: PipelineInput, today: string): Bag {
  const addr = r.address ? (r.unit ? `${r.address}, ${r.unit}` : r.address) : "";
  // A withheld name (the viewer may not read this customer) shows nothing, even if a name came with the row.
  const cust = r.customerWithheld ? "" : r.customer ?? "";
  const stage = label(r.step);
  const when = i.now ? whenText(r.lastActivityAt, i.now, i.timeZone) : "";
  const hasMoney = !r.amountsWithheld;
  const money = hasMoney ? r.contractWord ?? "unknown" : "";
  const next = r.nextAction || "No next action set";
  const date = dayText(r.nextActionDue, today);
  const due = date ? (r.flags.overdue ? `Overdue ${date}` : date) : "unknown";
  const dueCls = "pg-due" + (!date ? " is-none" : r.flags.overdue ? " is-ov" : "");
  const who = !r.accountableUserId ? "Needs a person" : i.me && r.accountableUserId === i.me.userId ? "You" : i.roles?.get(r.accountableUserId) ?? "Assigned";
  const ini = !r.accountableUserId ? "?" : i.me && r.accountableUserId === i.me.userId ? i.me.initials || "Y" : who.charAt(0).toUpperCase();
  // One blocker chip per job, as the design shows one: the active filter's fact first, else held, waiting, overdue.
  const facts = [
    { k: "held", t: "Held" },
    { k: "wait", t: "Waiting on the Owner" },
    { k: "overdue", t: "Next action overdue" },
  ].filter((f) => r.flags[f.k as "held" | "wait" | "overdue"]);
  const b = facts.find((f) => f.k === i.chip) ?? facts[0];
  const go = `/projects/${r.id}`;
  return {
    id: r.jobNumber, addr, addrT: addr + (cust ? ` · ${cust}` : ""), cust, act: false, noAddr: !addr, where: "no address yet",
    place: (addr || "No address yet") + (cust ? ` · ${cust}` : ""), when, go, sid: r.step, stage, money, hasMoney, next,
    model: false, noModel: true, mid: r.jobNumber.replace(/^P-/, ""), alt: "",
    ini, avs: NEUTRAL_AVATAR, accWho: who,
    due, dueCls, canNext: false, noNext: true, live: true, nextAria: `Next action for ${r.jobNumber}: ${next}, due ${due}.`, nextGo: noop,
    blk: !!b, blkT: b?.t ?? "", blkHref: go, blkCls: b?.k === "wait" ? "pg-blk is-wait" : "pg-blk",
    lost: false, why: "", restoreOn: false, restore: noop, menu: false, menuX: "false", menuAria: `More actions for ${r.jobNumber}`, menuGo: noop,
    aria: `${r.jobNumber}${cust ? `, ${cust}` : ""}${addr ? `, ${addr}` : ", no address yet"}, ${stage}. ${[money, next].filter(Boolean).join(". ")}. Accountable: ${who}.${when ? ` Last worked ${when}.` : ""}`,
  };
}

/**
 * Every v.* key Page and PageAfter read. The board, the lead work list, the segmented List/Board control, New lead, Archive and the row menu
 * are off (A27b and later): the page's gates for them are false, and their values are the empty ones.
 */
export function pipelineBag(i: PipelineInput): Bag {
  const act = i.act ?? {};
  const data = i.data;
  const known = typeof data !== "string";
  const counts = countsOf(data);
  const rows = known ? data.rows : [];
  const today = known ? data.today : "";
  const stepName = i.step ? label(i.step) : "";
  const first = known && data.chips.all === 0 && !i.step;
  const ready = known && !first;
  const stepCount = i.step ? counts.step(i.step) ?? 0 : 0;
  const chipMeta = CHIPS.find((c) => c.key === i.chip) ?? CHIPS[0]!;
  const sortMeta = SORTS.find((s) => s.key === i.sort) ?? SORTS[1]!;
  const denied = data === "denied";
  const listRows = rows.map((r) => rowOf(r, i, today));
  // A step the strip counts but the list does not hold (retired jobs, storm inquiries) is not "empty".
  const unlisted = !!i.step && rows.length === 0 && stepCount > 0;
  const emptyText = i.step ? (unlisted ? `The jobs in ${stepName} are not listed here yet.` : `No jobs in ${stepName} right now.`) : chipMeta.empty;
  const menuOpen = !!i.sortOpen;
  const shell = shellKeys(i.office);
  const anchor = i.sortAnchor ?? { right: 200, top: 120 };
  return {
    ...shell,
    ...(denied ? { shPageOk: false, shPageDenied: true, shPermTitle: "This view is for the Owner", shPermText: "Your own work is on the Dashboard.", shPermLink: "Back to the Dashboard", shPermHref: "/" } : {}),
    ...(menuOpen ? { shp: { ...(shell.shp as object), PGSORT: true }, shAnchRight: `left:${Math.round(anchor.right)}px;top:${Math.round(anchor.top)}px;transform:translateX(-100%)` } : {}),
    ...stripKeys(i, counts),
    pgTitle: "Pipeline", pgMsg: i.message ?? "",
    pgJobsTitle: i.step ? `Jobs in ${stepName}` : "Jobs",
    pgJobsSub: !ready ? "" : i.step ? `${plural(rows.length)} in ${stepName}` : `${rows.length} open`,
    pgDateLine: i.now ? dateLine(i.now, i.timeZone) : "",
    pgAsOf: known && !!i.now && !!i.fetchedAt && !!i.offline, pgAsOfText: i.now ? asOfText(i.fetchedAt, i.timeZone) : "",
    pgStepOn: !!i.step, pgClearStep: () => { act.step?.(""); act.group?.(""); act.say?.("Showing all jobs."); }, pgLostOn: i.step === "lost-dead",
    pgNewOn: false, pgNewLead: noop,
    pgBarOn: !i.step, pgChipsOn: ready,
    pgChips: CHIPS.map((c) => {
      const n = known ? data.chips[c.key] : undefined;
      return {
        label: c.label, n: n ?? NONE, on: i.chip === c.key ? "true" : "false", aria: `${c.label}, ${n === undefined ? "unknown" : plural(n)}`,
        pick: () => { if (i.chip === c.key) return; act.chip?.(c.key); act.say?.(`${c.label}: ${n === undefined ? "unknown" : plural(n)}.`); },
      };
    }),
    pgSegOn: false, pgListOn: "true", pgBoardOn: "false", pgBoardShow: false, pgShowList: noop, pgShowBoard: noop,
    pgSortLabel: sortMeta.label, pgSortX: menuOpen ? "true" : "false", pgSortOpen: act.toggleSort ?? noop,
    pgSorts: SORTS.map((s) => ({ label: s.label, on: s.key === sortMeta.key, checked: s.key === sortMeta.key ? "true" : "false", pick: () => { act.sort?.(s.key); act.say?.(`Jobs sorted by ${s.label.toLowerCase()}.`); } })),
    pgArchOn: false,
    pgReady: ready, pgFirst: first, pgLoading: data === "loading", pgUnavailable: data === "unavailable", pgRetry: act.retry ?? noop,
    pgFirstTitle: "No jobs yet. A lead is the start of every job.",
    pgListCls: "", pgPlainOn: true, pgRows: listRows, pgEmpty: ready && listRows.length === 0,
    pgEmptyText: emptyText, pgEmptyAct: !i.step && i.chip !== "all" ? "Show all open jobs" : "",
    pgEmptyGo: () => { act.chip?.("all"); act.say?.(`All open: ${known ? plural(data.chips.all) : "unknown"}.`); },
    pgLeadOn: false, pgLeadRows: [], pgLeadEmpty: false, pgCols: [], pgDragEnd: noop,
    pgRowAnch: "", pgRm: { id: "", title: "", go: "", canLog: false, retire: false, cancel: false, cancelHref: "", label26: "" },
    pgRmNext: noop, pgRmMove: noop, pgRmCall: noop, pgRmRetire: noop,
  };
}
