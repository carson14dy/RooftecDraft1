// The Pipeline's page bag (A27a): every value the generated page (app/ui/generated/_pages/Pipeline.tsx, Page and PageAfter) reads.
// Pure: no I/O, no design logic, no sample data. The stage strip, the chip counts and the jobs list come from GET /api/pipeline
// (server/pipeline.ts). A27b adds the List/Board switch and the board, the lead work list (opportunity leads from GET /api/inquiries and the jobs
// in the Leads steps), the Archive (retired jobs, GET /api/pipeline?archive=1: the Follow Up and Lost & Dead steps) and the row menu. Shapes and wording follow the design logic
// (once app/ui/legacy/Pipeline.logic.ts, now the sample board's app/sample/pipeline-design.ts, pageVals), copied here and not imported. Every date is formatted from the data; the design's own
// sample strings (day names, times, blocker lines) are not copied.
//
// The date line under the title (pgDateLine) and "As of 10:12 am" (pgAsOfText) are holes of the page (A27a re-pin). This bag fills the
// date line with dateLine(now) from ../dashboard/bag and the as-of with the time the list was fetched. Both read the clock, so both are
// empty until the page has mounted (now is null) and the as-of is empty until a list has been fetched. The as-of line itself (pgAsOf) shows
// only while the client is offline, as the design does (pgAsOf: pn.offline).
import { STEP_GROUPS, STEP_LABELS, STEPS, type Step } from "@rooftec/domain";

import { Fragment, type ReactNode, createElement } from "react";

import { type Bag, typedText } from "../../ui/runtime";
import type { GroupCount } from "../../../server/dashboard-cards";
import type { PipelineListBody, PipelineRow } from "../../../server/pipeline";
import { SampleLabel } from "../../kit/SampleLabel";
import { dateLine, whenText } from "../dashboard/bag";
import { type InquiryIn, jobLeadRow, NO_PERSON_AVATAR, oppRow } from "./leads";
import { groupOf, mayMoveFrom, mayRetire, STEP_COLOR } from "./moves";

export type PipelineRowIn = PipelineRow;
export type { InquiryIn };
export type View = "list" | "board";
/** A list the page asks for apart from the main one: still loading, cannot be read, refused (403), or the answer. */
export type Part<T> = "loading" | "unavailable" | "denied" | T;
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
  /** The List/Board switch. */
  view?: (v: View) => void;
  /** The board's drag: a card picked up, a column passed over and left, a card dropped on a column (a drop only asks; it never moves a job), the drag ended. `id` is the job's id. */
  dragStart?: (id: string) => void;
  dragOver?: (group: string) => void;
  dragLeave?: (group: string) => void;
  drop?: (group: string) => void;
  dragEnd?: () => void;
  /** File an open inquiry as a lead (POST /api/inquiries/:id/file). */
  file?: (inquiryId: string, e: unknown) => void;
  /** The row menu's trigger, and its items (Move to step…, Retire…, Restore…, Next action). `id` is the job's id. */
  rowMenu?: (id: string, e: { currentTarget: EventTarget | null }) => void;
  moveTo?: (id: string, e: unknown) => void;
  retire?: (id: string, e: unknown) => void;
  restore?: (id: string, e: unknown) => void;
  nextAction?: (id: string) => void;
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
  /** The signed-in person: "You" and their initials on a job they are accountable for. Two letters, from the real name. */
  me?: { userId: string; initials: string; name?: string };
  /** The signed-in person's role (stored value). It decides who may move, retire and restore; unset, nobody may. */
  role?: string;
  /** List or Board (default List). */
  view?: View;
  /** Retired jobs (GET /api/pipeline?archive=1): the Follow Up and Lost & Dead steps and the board's last columns. */
  archive?: Part<PipelineListBody>;
  /** Every open job (GET /api/pipeline?chip=all), for the board. */
  board?: Part<PipelineListBody>;
  /** The open inquiries (GET /api/inquiries, lead.create); "denied" for a role without it. */
  inquiries?: Part<InquiryIn[]>;
  /** The board drag in progress: the job's id and the column under the pointer. */
  drag?: { id: string; over: string };
  /** The row menu that is open: the job's id and where its button is. */
  rowMenu?: { id: string; right: number; top: number };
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
/** An address and a customer as typed, joined by " · ". With no address, `fixed` (an app word, still translated) stands in for it. */
const typedPlace = (addr: string, cust: string, fixed: string): ReactNode =>
  createElement(Fragment, null, addr ? typedText(addr) : fixed ? createElement("span", { className: "sc-interp" }, fixed) : null, cust ? " · " : null, cust ? typedText(cust) : null);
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
const GROUP_COLOR = (key: string): string => (key === "bids" ? "#C98F00" : STEP_COLOR[BADGE[key] as Step] ?? "#7C7C82");
const NEUTRAL_AVATAR = NO_PERSON_AVATAR;

/** The request's query: a step lists its jobs whatever the chip was, so it asks for every chip. The sort is always sent (the design's default is Last worked, the API's is Due date). */
export const queryOf = (chip: Chip, sort: Sort, step: string): string => `chip=${step ? "all" : chip}&sort=${sort}${step ? `&step=${encodeURIComponent(step)}` : ""}`;

/** "As of 10:12 am": the time the data was fetched, in the company's zone, as the design words it. "" when there is none. */
export const asOfText = (at: Date | null | undefined, zone?: string): string => {
  const t = at ? /\d{1,2}:\d{2} [ap]m/.exec(dateLine(at, zone))?.[0] : undefined;
  return t ? `As of ${t}` : "";
};

const plural = (n: number) => `${n} ${n === 1 ? "job" : "jobs"}`;
const label = (s: string) => STEP_LABELS[s as Step] ?? s;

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

/** Up to two initials from a real name (the first letter of its first two words), upper case; "" when there is no name. */
export function initialsOf(name: string | undefined | null): string {
  return String(name ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join("");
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

/** Where a row comes from: the open list, or the Archive (a retired job: it has Restore, no menu and no next action). */
type Origin = "open" | "archive";
const whoOf = (r: PipelineRow, i: PipelineInput): { who: string; ini: string } => {
  if (!r.accountableUserId) return { who: "Needs a person", ini: "?" };
  if (i.me && r.accountableUserId === i.me.userId) return { who: "You", ini: initialsOf(i.me.name) || i.me.initials || "Y" };
  // GET /api/members names no person, only a role: a person whose name is not known has no letters to show (never a letter of the role).
  return { who: i.roles?.get(r.accountableUserId) ?? "Assigned", ini: NONE };
};

/** Sample 2: a sample job's place carries the SAMPLE label; any other job's is unchanged. */
const sampled = (r: { sample?: boolean }, n: ReactNode): ReactNode => (r.sample === true ? createElement(Fragment, null, createElement(SampleLabel), " ", n) : n);

/** One row of the jobs list (legacy row()). A withheld amount shows nothing: not "unknown", not a zero. */
function rowOf(r: PipelineRow, i: PipelineInput, today: string, origin: Origin = "open"): Bag {
  const addr = r.address ? (r.unit ? `${r.address}, ${r.unit}` : r.address) : "";
  // A withheld name (the viewer may not read this customer) shows nothing, even if a name came with the row.
  const cust = r.customerWithheld ? "" : r.customer ?? "";
  const stage = label(r.step);
  const when = i.now ? whenText(r.lastActivityAt, i.now, i.timeZone) : "";
  const retired = origin === "archive";
  const hasMoney = !r.amountsWithheld && !retired;
  const money = hasMoney ? r.contractWord ?? "unknown" : "";
  const next = retired ? "Retired" : r.nextAction || "No next action set";
  // The next action as typed stays as typed in Español; "Retired" and "No next action set" are the app's words (and `next` stays text for the aria line below).
  const nextShown = !retired && r.nextAction ? typedText(r.nextAction) : next;
  const date = dayText(r.nextActionDue, today);
  const due = date ? (r.flags.overdue ? `Overdue ${date}` : date) : "unknown";
  const dueCls = "pg-due" + (!date ? " is-none" : r.flags.overdue ? " is-ov" : "");
  const { who, ini } = whoOf(r, i);
  // One blocker chip per job, as the design shows one: the active filter's fact first, else held, waiting, overdue.
  const facts = [
    { k: "held", t: "Held" },
    { k: "wait", t: "Waiting on the Owner" },
    { k: "overdue", t: "Next action overdue" },
  ].filter((f) => r.flags[f.k as "held" | "wait" | "overdue"]);
  const b = retired ? undefined : facts.find((f) => f.k === i.chip) ?? facts[0];
  const go = `/projects/${r.id}`;
  const act = i.act ?? {};
  // A retired job can be moved too: the server warns that it is restored first, and the Owner acknowledges.
  const canMove = mayMoveFrom(i.role, r.step);
  const menu = !retired && (canMove || mayRetire(i.role));
  const open = i.rowMenu?.id === r.id;
  return {
    id: r.jobNumber, addr, addrT: sampled(r, typedPlace(addr, cust, "")), cust, act: false, noAddr: !addr, where: "no address yet",
    place: sampled(r, typedPlace(addr, cust, "No address yet")), when, go, sid: r.step, stage, money, hasMoney, next: nextShown,
    model: false, noModel: true, mid: r.jobNumber.replace(/^P-/, ""), alt: "",
    ini, avs: NEUTRAL_AVATAR, accWho: who,
    due, dueCls, canNext: false, noNext: !retired, live: !retired, nextAria: `Next action for ${r.jobNumber}: ${next}, due ${due}.`, nextGo: noop,
    blk: !!b, blkT: b?.t ?? "", blkHref: go, blkCls: b?.k === "wait" ? "pg-blk is-wait" : "pg-blk",
    // A retired job: its reason and date are not on the list's row, so the line says where they are.
    lost: retired, why: retired ? "The reason is on the job's page." : "", restoreOn: retired && mayRetire(i.role), restore: (e: unknown) => act.restore?.(r.id, e),
    menu, menuX: open ? "true" : "false", menuAria: `More actions for ${r.jobNumber}`, menuGo: (e: { currentTarget: EventTarget | null }) => act.rowMenu?.(r.id, e),
    aria: `${r.jobNumber}${cust ? `, ${cust}` : ""}${addr ? `, ${addr}` : ", no address yet"}, ${stage}. ${[money, next].filter(Boolean).join(". ")}. Accountable: ${who}.${when ? ` Last worked ${when}.` : ""}`,
    // The board card's own keys.
    canMove, drag: canMove ? "true" : "false",
    dragStart: (e: { dataTransfer?: DataTransfer }) => {
      try { if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.jobNumber); } } catch { /* a browser without a data transfer */ }
      act.dragStart?.(r.id);
    },
    moveGo: (e: unknown) => act.moveTo?.(r.id, e),
  };
}

/** The steps of the lead work list: the lead table replaces the jobs list there. */
const LEAD_TABLE = new Set<string>(["opportunity-leads", "leads", "inspection"]);

/** What to say where a part of the page cannot show its list. */
const partNote = (part: "loading" | "unavailable" | "denied", what: string): string =>
  part === "loading" ? `Loading ${what}…` : part === "denied" ? `${what.charAt(0).toUpperCase()}${what.slice(1)} are not shown for your role.` : `${what.charAt(0).toUpperCase()}${what.slice(1)} cannot be shown right now. That is not the same as none.`;

/**
 * Every v.* key Page and PageAfter read. New lead and the Archive link are off (A29 owns the New lead sheet; the Archive is the Lost & Dead step, whose
 * jobs are listed here); the row menu's Log a call is off (P-17 draws channel, direction and time inputs the call route does not store).
 */
export function pipelineBag(i: PipelineInput): Bag {
  const act = i.act ?? {};
  const data = i.data;
  const known = typeof data !== "string";
  const counts = countsOf(data);
  const rows = known ? data.rows : [];
  const today = known ? data.today : "";
  const board = i.view === "board";
  const stepName = i.step ? label(i.step) : "";
  const first = known && data.chips.all === 0 && !i.step;
  const boardOpen = i.board ?? "loading";
  const archive = i.archive ?? "loading";
  const boardReady = board && typeof boardOpen === "object" && typeof archive === "object";
  const boardNote: "loading" | "unavailable" | "denied" | null = !board || boardReady ? null : [boardOpen, archive].includes("unavailable") ? "unavailable" : [boardOpen, archive].includes("denied") ? "denied" : "loading";
  const ready = known && !first && (!board || boardReady);
  const stepCount = i.step ? counts.step(i.step) ?? 0 : 0;
  const chipMeta = CHIPS.find((c) => c.key === i.chip) ?? CHIPS[0]!;
  const sortMeta = SORTS.find((s) => s.key === i.sort) ?? SORTS[1]!;
  const denied = data === "denied";
  const inArchive = i.step === "follow-up" || i.step === "lost-dead";
  const retiredHere = inArchive && typeof archive === "object" ? archive.rows.filter((r) => r.step === i.step) : [];
  const leadTable = !board && LEAD_TABLE.has(i.step);
  const inquiries = i.inquiries ?? "loading";

  // The jobs list: the step's open jobs, and for Follow Up and Lost & Dead the retired ones as well.
  const listRows: Bag[] = leadTable ? [] : [...rows.map((r) => rowOf(r, i, today)), ...retiredHere.map((r) => rowOf(r, i, today, "archive"))];
  // A part the page could not read is not "empty": the step says why.
  const archiveNote = inArchive && typeof archive === "string" ? partNote(archive, "the retired jobs") : "";
  const oppNote = !board && i.step === "opportunity-leads" && typeof inquiries === "string" ? partNote(inquiries, "the opportunity leads") : "";
  const oppOn = !board && i.step === "opportunity-leads" && typeof inquiries === "object";
  const fileOf = (q: InquiryIn) => (typeof inquiries === "object" ? (e: unknown) => act.file?.(q.id, e) : null);

  // The lead work list (legacy pgLeadRows): opportunity leads, or the jobs in a Leads step.
  const leadJobs: Bag[] = leadTable && i.step !== "opportunity-leads"
    ? rows.map((r) => {
        const addr = r.address ? (r.unit ? `${r.address}, ${r.unit}` : r.address) : "No address yet";
        const cust = r.customerWithheld ? "" : r.customer ?? "";
        const w = whoOf(r, i);
        return jobLeadRow(r, { now: i.now, zone: i.timeZone, go: `/projects/${r.id}`, lead: sampled(r, typedPlace(r.address ? addr : "", cust, "No address yet")), acc: w.who, ini: w.ini, avs: NEUTRAL_AVATAR });
      })
    : [];
  const leadRows: Bag[] = oppOn ? (inquiries as InquiryIn[]).map((q) => oppRow(q, fileOf(q))) : leadJobs;
  const leadOn = leadTable && (i.step === "opportunity-leads" ? oppOn : true);

  // A step the strip counts but the list does not hold is not "empty": retired jobs not yet read, storm inquiries.
  const unlisted = !!i.step && !leadTable && listRows.length === 0 && stepCount > 0 && !archiveNote;
  const emptyText = oppNote || archiveNote || (i.step ? (unlisted ? `The jobs in ${stepName} are not listed here yet.` : `No jobs in ${stepName} right now.`) : chipMeta.empty);
  const plainEmpty = !leadOn && listRows.length === 0;
  const menuOpen = !!i.sortOpen;
  const shell = shellKeys(i.office);
  const anchor = i.sortAnchor ?? { right: 200, top: 120 };
  const rowMenu = i.rowMenu;
  const menuRow = rowMenu ? [...rows, ...(typeof boardOpen === "object" ? boardOpen.rows : []), ...retiredHere].find((r) => r.id === rowMenu.id) : undefined;
  const sub = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const listN = leadTable ? (leadOn ? leadRows.length : 0) : listRows.length;

  // The board: six columns by stage group. Open jobs and retired jobs fall by their step; the opportunity leads sit in the first column.
  const cards = boardReady ? [...(boardOpen as PipelineListBody).rows.map((r) => rowOf(r, i, (boardOpen as PipelineListBody).today)), ...(archive as PipelineListBody).rows.map((r) => rowOf(r, i, today, "archive"))] : [];
  const oppsKnown = typeof inquiries === "object";
  const cols = boardReady
    ? STEP_GROUPS.map((g) => {
        const mine = cards.filter((c) => groupOf(String(c.sid)) === g.key);
        const opps = g.key === "leads" && oppsKnown ? (inquiries as InquiryIn[]).map((q) => oppRow(q, fileOf(q))) : [];
        const n = mine.length + opps.length;
        return {
          id: g.key, name: g.label, sym: BADGE[g.key]!, n: g.key === "leads" && !oppsKnown && inquiries !== "denied" ? NONE : n, none: n === 0 && (g.key !== "leads" || oppsKnown || inquiries === "denied"), cards: mine, opps,
          over: i.drag?.over === g.key ? " is-over" : "",
          dragOver: (e: { preventDefault(): void }) => { if (!i.drag) return; e.preventDefault(); if (i.drag.over !== g.key) act.dragOver?.(g.key); },
          dragLeave: (e: { currentTarget: EventTarget | null; relatedTarget: EventTarget | null }) => { try { if ((e.currentTarget as Node).contains(e.relatedTarget as Node)) return; } catch { /* no node */ } if (i.drag?.over === g.key) act.dragLeave?.(g.key); },
          drop: (e: { preventDefault(): void }) => { e.preventDefault(); act.drop?.(g.key); },
        };
      })
    : [];

  return {
    ...shell,
    ...(denied ? { shPageOk: false, shPageDenied: true, shPermTitle: "This view is for the Owner", shPermText: "Your own work is on the Dashboard.", shPermLink: "Back to the Dashboard", shPermHref: "/" } : {}),
    ...(menuOpen || rowMenu ? { shp: { ...(shell.shp as object), ...(menuOpen ? { PGSORT: true } : {}), ...(rowMenu ? { PGROW: true } : {}) } } : {}),
    ...(menuOpen ? { shAnchRight: `left:${Math.round(anchor.right)}px;top:${Math.round(anchor.top)}px;transform:translateX(-100%)` } : {}),
    ...stripKeys(i, counts),
    pgTitle: "Pipeline", pgMsg: i.message ?? "",
    pgJobsTitle: i.step ? `Jobs in ${stepName}` : board ? "Jobs by stage" : "Jobs",
    pgJobsSub: !ready ? "" : i.step ? (i.step === "lost-dead" && !archiveNote ? `${listN} retired` : leadTable ? sub(listN, "lead", "leads") + ` in ${stepName}` : `${plural(listN)} in ${stepName}`) : board ? "" : `${listN} open`,
    pgDateLine: i.now ? dateLine(i.now, i.timeZone) : "",
    pgAsOf: known && !!i.now && !!i.fetchedAt && !!i.offline, pgAsOfText: i.now ? asOfText(i.fetchedAt, i.timeZone) : "",
    pgStepOn: !!i.step, pgClearStep: () => { act.step?.(""); act.group?.(""); act.say?.("Showing all jobs."); }, pgLostOn: i.step === "lost-dead",
    pgNewOn: false, pgNewLead: noop,
    pgBarOn: !i.step, pgChipsOn: ready && !board,
    pgChips: CHIPS.map((c) => {
      const n = known ? data.chips[c.key] : undefined;
      return {
        label: c.label, n: n ?? NONE, on: i.chip === c.key ? "true" : "false", aria: `${c.label}, ${n === undefined ? "unknown" : plural(n)}`,
        pick: () => { if (i.chip === c.key) return; act.chip?.(c.key); act.say?.(`${c.label}: ${n === undefined ? "unknown" : plural(n)}.`); },
      };
    }),
    pgSegOn: known, pgListOn: board ? "false" : "true", pgBoardOn: board ? "true" : "false", pgBoardShow: boardReady,
    pgShowList: () => { if (!board) return; act.view?.("list"); act.say?.("Showing the list."); },
    pgShowBoard: () => { if (board) return; act.view?.("board"); act.say?.("Showing the board: six columns by stage."); },
    pgSortLabel: sortMeta.label, pgSortX: menuOpen ? "true" : "false", pgSortOpen: act.toggleSort ?? noop,
    pgSorts: SORTS.map((s) => ({ label: s.label, on: s.key === sortMeta.key, checked: s.key === sortMeta.key ? "true" : "false", pick: () => { act.sort?.(s.key); act.say?.(`Jobs sorted by ${s.label.toLowerCase()}.`); } })),
    pgArchOn: false,
    pgReady: ready, pgFirst: first, pgLoading: data === "loading" || boardNote === "loading", pgUnavailable: data === "unavailable" || boardNote === "unavailable" || boardNote === "denied", pgRetry: act.retry ?? noop,
    pgFirstTitle: "No jobs yet. A lead is the start of every job.",
    pgListCls: board ? " is-boardon" : "", pgPlainOn: !leadOn, pgRows: listRows, pgEmpty: ready && plainEmpty,
    pgEmptyText: emptyText, pgEmptyAct: !i.step && i.chip !== "all" ? "Show all open jobs" : "",
    pgEmptyGo: () => { act.chip?.("all"); act.say?.(`All open: ${known ? plural(data.chips.all) : "unknown"}.`); },
    pgLeadOn: leadOn, pgLeadRows: leadRows, pgLeadEmpty: leadOn && leadRows.length === 0, pgCols: cols, pgDragEnd: () => act.dragEnd?.(),
    pgRowAnch: rowMenu ? `left:${Math.round(Math.max(rowMenu.right, 256))}px;top:${Math.round(rowMenu.top)}px;transform:translateX(-100%)` : "",
    pgRm: {
      id: menuRow?.jobNumber ?? "", title: menuRow ? `Actions for ${menuRow.jobNumber}` : "", go: menuRow ? `/projects/${menuRow.id}` : "",
      canLog: false, retire: !!menuRow && menuRow.step !== "lost-dead" && mayRetire(i.role), cancel: false, cancelHref: "",
      // The next action is changed on the job's own page: the design's P-26 draws sample text, so this item opens the job.
      label26: "Change the next action on the job page",
    },
    pgRmNext: () => { if (rowMenu) act.nextAction?.(rowMenu.id); }, pgRmMove: (e: unknown) => { if (rowMenu) act.moveTo?.(rowMenu.id, e); }, pgRmCall: noop,
    pgRmRetire: (e: unknown) => { if (rowMenu) act.retire?.(rowMenu.id, e); },
  };
}
