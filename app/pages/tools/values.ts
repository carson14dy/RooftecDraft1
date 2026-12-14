// Tools, Notes and Tasks (A21): the values the generated board's Page(v) and PageAfter(v) read for the tab strip, the Notes panel and
// the Tasks panel, built from the server's own answers. A pure builder: no request, no hook, no DOM, no clock. The route fetches the
// data and supplies the actions; the sample build keeps drawing from app/sample/tools-design.ts (once app/ui/legacy/Tools.logic.ts), and nothing here reads that file's
// sample rows. Key names and item shapes follow that file's pageVals (copied here, not imported); tests/unit/tools-parity.test.ts keeps
// the two from drifting.
//
// A part with no server source sets its flag false and draws no sample rows: "As of" (no offline cache), the Checklist, the counsel
// and CPA question lists, mentions, and "shared with the team" (single user, Carson 2026-12-09).
import { STEP_LABELS, type Step } from "@rooftec/domain";
import { initials, type Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";

/** The new-task box's hint (the design's hole pgTaskPh, A21 re-pin): an example with no sample name or job number. */
export const TASK_PLACEHOLDER = "Add a task… try “Call the supplier tomorrow”";

/** The tools that are live, in tab order. Drives the tab strip, the default tool (the first) and the redirects. */
export const LIVE_TOOLS = ["cal", "notes", "tasks", "inbox", "stats"] as const;
export type LiveTool = (typeof LIVE_TOOLS)[number];

/** The design's tab labels and icons (Tools.logic.ts pgTools). Ids are "pg-tab-<tool>". */
const TAB: Record<string, { label: string; icon: string }> = {
  cal: { label: "Calendar", icon: "shg-cal" },
  notes: { label: "Notes", icon: "shg-note" },
  tasks: { label: "Tasks", icon: "shg-tasks" },
  inbox: { label: "Activity", icon: "shg-inbox" },
  stats: { label: "Website", icon: "shg-stats" },
};

/** The tool the address names, or the first live one. */
export function toolOf(name: string | null | undefined): LiveTool {
  return (LIVE_TOOLS as readonly string[]).includes(name ?? "") ? (name as LiveTool) : LIVE_TOOLS[0];
}

/** A note, as GET /api/tools/notes answers (server/tools/notes.ts view). */
export interface NoteRecord {
  id: string;
  title: string;
  body: string;
  pinned: boolean;
  projectId: string | null;
  jobNumber: string | null;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export type TaskGroupName = "overdue" | "today" | "later" | "done" | "no-date";

/** A task, as GET /api/tools/tasks answers (server/tools/tasks.ts view). */
export interface TaskRecord {
  id: string;
  title: string;
  /** YYYY-MM-DD, or null when there is none. */
  due: string | null;
  done: boolean;
  doneAt: string | null;
  group: TaskGroupName;
  listId: string;
  projectId: string | null;
  jobNumber: string | null;
  createdAt: string;
  revision: number;
}

/** A saved list, as GET /api/tools/lists answers. */
export interface ListRecord {
  id: string;
  name: string;
  isDefault: boolean;
  open: number;
  done: number;
  revision?: number;
}

/** An open job the member may link: its number and address, and its step when known (the chip's colour and name). */
export interface JobRef {
  number: string;
  address: string | null;
  /** The step's name ("Quote") and its colour, when the page knows them; absent: the neutral chip. */
  stepName?: string;
  stepColor?: string;
}

/** What each read is: arrived, still loading, or failed. A failed read is never "none" (invariant 6). */
export type LoadState = "loading" | "ready" | "unavailable";

export interface ToolsData {
  state: LoadState;
  notes: readonly NoteRecord[];
  tasks: readonly TaskRecord[];
  /** The server's today, YYYY-MM-DD (GET /tools/tasks). Empty before the tasks arrive. */
  today: string;
  defaultListId: string | null;
  lists: readonly ListRecord[];
  jobs: readonly JobRef[];
  /** The Calendar tab's reads (A22). Absent: the Calendar is still loading. */
  cal?: CalendarData;
  /** The Activity tab's read (A23). Absent: still loading. */
  activity?: ActivityData;
  /** The Website tab's read (A23). Absent: still loading. */
  website?: WebsiteData;
}

// ---- Activity and Website (A23): the engines' answers, as server/tools/activity.ts and website.ts give them
export type ActivityKind = "cust" | "team" | "appr" | "paper" | "money" | "needs";
/** The engine's filter names. */
export type ActivityFilter = "all" | "customers" | "team" | "approvals" | "paperwork" | "money" | "needs" | "audit";
export interface ActivityRow {
  id: string;
  kind: ActivityKind | string;
  /** A word key (app.activity-*, app.needs-*). The server's own English is never drawn. */
  code: string;
  /** The values after the word's markers, in order: the job first. */
  params: Readonly<Record<string, unknown>>;
  jobNumber: string | null;
  projectId: string | null;
  at: string;
  actorName: string | null;
  /** Present only for payment.read holders. */
  amountCents?: number;
}
export interface ActivityAnswer {
  filter: string | null;
  rows: readonly ActivityRow[];
  nextBefore: string | null;
  truncated?: boolean;
  today: string;
  timeZone: string;
  can: { money: boolean; audit: boolean; filters: readonly string[] };
}
/** `filter` is the engine filter the read asked for. The answer's own `filter` is its rows' kind ("cust", "appr", "paper") for some filters, so paging never uses it. */
export interface ActivityData { state: LoadState; answer: ActivityAnswer | null; filter?: string }
export interface InquiryRecord {
  id: string;
  source: string;
  state: "open" | "filed" | "dismissed";
  inquiredAt: string;
  jobNumber: string | null;
  addressLine: string | null;
  city: string | null;
  notes: string | null;
}
export interface WebsiteAnswer {
  range: string;
  today: string;
  timeZone: string;
  firstUse: boolean;
  inquiries: { count: number; truncated: boolean; bySource: readonly unknown[]; list: readonly InquiryRecord[] };
  visits?: unknown;
  revenueTotal?: unknown;
  can: { file: boolean };
}
export interface WebsiteData { state: LoadState; answer: WebsiteAnswer | null }

// ---- Calendar (A22): the engine's answers, as server/tools/calendar.ts gives them
export interface CalRights { write: boolean; office: boolean; decide: boolean; settings: boolean }
export interface CalEvent {
  source: "schedule" | "calendar" | "visit" | "booking";
  id: string;
  kind: string;
  title: string;
  startsOn: string;
  endsOn: string;
  startTime: string | null;
  endTime: string | null;
  state: string;
  cancelReason?: string | null;
  projectId: string | null;
  jobNumber: string | null;
  crewMemberId?: string | null;
  notes?: string | null;
  revision?: number;
  canEdit?: boolean;
  crewOverlap?: boolean;
  addressLine?: string | null;
  readOnly?: boolean;
}
export interface CalChip {
  kind: string;
  category: string;
  label: string;
  jobNumber: string;
  projectId: string | null;
  sourceId: string;
  day?: string;
  unknownReason?: string | null;
}
export interface CalFeed {
  from: string;
  to: string;
  today: string;
  timeZone: string;
  hasAny: boolean;
  can: CalRights;
  events: readonly CalEvent[];
  chips: readonly CalChip[];
  undated: readonly CalChip[];
}
export interface BookingRecord {
  id: string;
  eventType: "inspection" | "estimate_review";
  requestedStart: string;
  requestedEnd: string;
  addressLine: string | null;
  notes: string | null;
  state: "pending" | "accepted" | "declined";
  declineReason?: string | null;
  projectId: string | null;
  jobNumber: string | null;
  revision: number;
  outsideAvailability?: boolean;
  availabilityReasons?: readonly string[];
}
/** `seesJobs`: the viewer may read jobs, so a request with no job on it matches none (without it, a job may exist and be hidden). */
export interface BookingsAnswer { can?: CalRights; seesJobs?: boolean; bookings: readonly BookingRecord[] }
/** One day of the weekly hours: null is closed. Sunday first. */
export type WeekHours = readonly ({ open: string; close: string } | null)[];
export interface AvailabilityAnswer {
  weekly: WeekHours | null;
  noticeHours: number | null;
  dailyCap: number | null;
  allowInspection: boolean | null;
  allowEstimateReview: boolean | null;
  revision: number;
  fallbackWeekly: WeekHours | null;
}
export interface CalendarData {
  state: LoadState;
  feed: CalFeed | null;
  /** Null: not read (or refused): the Pending list is empty and the Types card shows the types as bookable. */
  bookings: BookingsAnswer | null;
  availability: AvailabilityAnswer | null;
  /** The stored booking contact text (GET /api/tools/booking-contact), or null when not read, missing, or not for this role. */
  contactText: string | null;
}

export type Pop = "PG-LISTS" | "PG-LINKJOB" | "PG-MENTION" | "PG-EV";

/** What the person has typed or picked, kept by the page between renders. */
export interface ToolsUi {
  noteId: string | null;
  noteQ: string;
  /** Titles typed and not yet saved, by note id. */
  titles: Readonly<Record<string, string>>;
  saved: "" | "saved" | "editing";
  taskDraft: string;
  /** The job number chosen in the Job menu, or "". */
  taskJob: string;
  /** The Due field's text. */
  taskDue: string;
  taskErr: string;
  taskView: "list" | "board";
  /** The saved list shown; null: the default list. */
  listId: string | null;
  pop: Pop | null;
  /** Calendar: the day picked in the Day view (0 is Sunday of the shown week); null: today, or the first day. */
  calDay?: number | null;
  calView?: "day" | "week";
  /** The Bookings card's tab. */
  bkTab?: "up" | "pend" | "past";
  /** The open event's key (eventKey), for the popover. */
  evKey?: string | null;
  /** The booking contact's copy: copied, or refused with the engine's reason. */
  copy?: { state: "" | "copied" | "refused"; reason: string };
  /** The plain answer after accept or decline. */
  bkMsg?: string;
  /** A Calendar write and its refetch are in flight: Accept, Decline and Confirm are held (drawn disabled) until it ends. */
  calBusy?: boolean;
  /** Activity: the filter chosen (an engine name) and the row open in the detail. */
  actFilter?: string;
  actSel?: string | null;
}
/**
 * The parts of the page left undrawn (single user; the engine stores plain text), found by their place in the pinned markup and
 * never by their label: in Español the word walk (app/shell/words.ts) rewrites every aria-label. The formatting bar is Bold, Italic,
 * Strikethrough, a separator, Heading, Link a job, @ Mention; only Link a job stays. The first thing in the task row is the My tasks / Team switch.
 * tests/unit/rail-tools.test.ts checks each against the pinned markup.
 */
export const TOOLS_UNDRAWN = [
  ".pg-bar > .pg-fb:nth-child(1)",
  ".pg-bar > .pg-fb:nth-child(2)",
  ".pg-bar > .pg-fb:nth-child(3)",
  ".pg-bar > .pg-bsep",
  ".pg-bar > .pg-fb:nth-child(5)",
  ".pg-bar > .pg-fb:nth-child(7)",
  ".pg-bar2 > .pg-row > .rt-seg:first-child",
] as const;

/**
 * What a note save does after it failed for a reason that may pass: try again in a few seconds while the page is here; once it has
 * gone, one more try (the browser keeps it going after the page) and then stop. `keep` is whether the try was the page-going kind.
 */
export function afterFailedSave(keep: boolean, gone: boolean): "later" | "once-more" | "stop" {
  if (keep) return "stop";
  return gone ? "once-more" : "later";
}

/** fetch keepalive refuses a body over 64 KB; stay under it with room for the headers the browser counts. */
export const KEEPALIVE_MAX_BYTES = 60_000;

/**
 * Whether a save may use fetch keepalive: only when the page-going kind is wanted and the JSON body is under the limit (UTF-8 bytes,
 * not characters). A larger body goes as a plain fetch, which a single-page navigation does not cancel.
 */
export function keepaliveFits(want: boolean, payload: unknown): boolean {
  return want && new TextEncoder().encode(JSON.stringify(payload)).length < KEEPALIVE_MAX_BYTES;
}

export const NO_TOOLS_UI: ToolsUi = { noteId: null, noteQ: "", titles: {}, saved: "", taskDraft: "", taskJob: "", taskDue: "", taskErr: "", taskView: "list", listId: null, pop: null };

type Ev = { target?: { value?: string }; key?: string; preventDefault?: () => void; currentTarget?: unknown };

/** The callbacks the page supplies. Any left out does nothing. */
export interface ToolsActions {
  go?(tool: LiveTool): void;
  retry?(): void;
  pickNote?(id: string): void;
  newNote?(): void;
  noteTitle?(id: string, value: string): void;
  noteInput?(): void;
  search?(q: string): void;
  addTask?(): void;
  toggleTask?(task: TaskRecord, done: boolean): void;
  pickJob?(jobNumber: string): void;
  dueIn?(text: string): void;
  taskInput?(text: string): void;
  pickList?(id: string): void;
  /** Calendar (A22): the page fetches the week and keeps the picks. */
  calWeek?(week: "this" | "next"): void;
  calView?(view: "day" | "week"): void;
  calDay?(index: number): void;
  openEvent?(event: CalEvent, anchor?: unknown): void;
  confirmEvent?(event: CalEvent): void;
  cancelEvent?(event: CalEvent, anchor?: unknown): void;
  bkTab?(tab: "up" | "pend" | "past"): void;
  bkAccept?(booking: BookingRecord): void;
  bkDecline?(booking: BookingRecord, anchor?: unknown): void;
  toggleType?(type: "inspection" | "estimate_review", on: boolean): void;
  copyContact?(): void;
  listsOpen?(e?: unknown): void;
  linkOpen?(e?: unknown): void;
  linkJob?(jobNumber: string): void;
  setView?(view: "list" | "board"): void;
  menuKey?(e: unknown): void;
  /** Activity (A23): the page fetches the filter's rows, the next page (nextBefore), and keeps the pick. */
  actFilter?(filter: ActivityFilter): void;
  actPick?(id: string): void;
  actMore?(): void;
  /** Website (A23): file the inquiry as a lead, through A19's file route. */
  fileInquiry?(inquiry: InquiryRecord, anchor?: unknown): void;
}

export interface ToolsInput {
  viewer: Viewer;
  tool: string | null | undefined;
  data: ToolsData;
  ui?: ToolsUi;
  actions?: ToolsActions;
  /** The shell's own values (sh* keys, kitAnch, $link). Anything missing takes a safe default. */
  office?: Bag;
  /** The IANA zone of the company, for "updated" days. Missing or unreadable: America/Chicago. */
  timeZone?: string;
}

/** The design's panel words for "the notes" and "the tasks" (Artboard panel table), one place. */
const WORDS = {
  notes: { what: "the notes", first: "No notes yet." },
  tasks: { what: "the tasks", first: "No tasks yet." },
};
function panelWords(w: { what: string; first: string }) {
  return { first: w.first, loading: "Loading " + w.what + "…", un: w.what.replace(/^the /, "").replace(/^./, (c) => c.toUpperCase()) + " cannot be shown right now. That is not the same as none." };
}

/** The server's group to the design's group heading, style and order (one mapping). */
const GROUPS: { key: "overdue" | "today" | "later" | "done"; name: string; style: string }[] = [
  { key: "overdue", name: "Overdue", style: "color:var(--alert-ink)" },
  { key: "today", name: "Today", style: "" },
  { key: "later", name: "Coming up", style: "" },
  { key: "done", name: "Done", style: "" },
];
/** A task's group heading: no-date joins "Coming up" and never reads "Today". */
export function groupKey(g: TaskGroupName): "overdue" | "today" | "later" | "done" {
  return g === "no-date" ? "later" : g;
}

const NEUTRAL = "#8A97A6";
const AVATAR = "background:#E7EEF7;color:#1F3A5F";
const noop = () => {};

const DEFAULT_ZONE = "America/Chicago";
const validZone = (z: string | undefined) => { try { if (!z) return DEFAULT_ZONE; new Intl.DateTimeFormat("en-US", { timeZone: z }); return z; } catch { return DEFAULT_ZONE; } };

const dayNum = (iso: string): number => { const [y, m, d] = iso.split("-").map(Number); return Math.round(Date.UTC(y!, m! - 1, d!) / 86_400_000); };
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const plainDay = (iso: string, today: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return MONTHS[m! - 1] + " " + d + (today && isDay(today) && today.slice(0, 4) !== iso.slice(0, 4) ? ", " + y : "");
};

/**
 * A due day in the design's words: "Today", "Tomorrow", the weekday for the next six days, otherwise "Nov 12". A task with no due day reads "".
 * Past days read as the plain date ("Nov 9"). Without the server's today (not arrived) the plain date.
 */
export function dueText(due: string | null, today: string): string {
  if (!due || !isDay(due)) return "";
  if (!isDay(today)) return plainDay(due, today);
  const diff = dayNum(due) - dayNum(today);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff > 1 && diff < 7) return WEEKDAYS[new Date(dayNum(due) * 86_400_000).getUTCDay()]!;
  return plainDay(due, today);
}

/** The day of an instant in the company's zone, as "Today", the weekday or the plain date. */
export function whenText(iso: string, today: string, zone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const p = new Map(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
  const day = p.get("year") + "-" + p.get("month") + "-" + p.get("day");
  if (!isDay(today)) return plainDay(day, today);
  const diff = dayNum(today) - dayNum(day);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return WEEKDAYS[new Date(dayNum(day) * 86_400_000).getUTCDay()]!;
  return plainDay(day, today);
}

/** The job chip's label and colour: "P-0001 · Quote" with the step's colour; with no step, the number and address on the neutral colour. */
export function jobChip(number: string, jobs: readonly JobRef[]): { label: string; color: string } {
  const j = jobs.find((x) => x.number === number);
  if (j?.stepName) return { label: number + " · " + j.stepName, color: j.stepColor || NEUTRAL };
  return { label: number + (j?.address ? " · " + j.address : ""), color: NEUTRAL };
}

/** The shell's own keys with safe defaults, then whatever the office layout passes. */
function shellKeys(office: Bag | undefined, pop: Pop | null, menuKey: (e: unknown) => void): Bag {
  return {
    shPageOk: true, shPageDenied: false, shPermTitle: "", shPermText: "", shPermLink: "", shPermHref: "",
    shx: {}, shOpen: {}, shp: { PGLISTS: pop === "PG-LISTS", PGLINKJOB: pop === "PG-LINKJOB", PGMENTION: pop === "PG-MENTION", PGEV: pop === "PG-EV" }, kitAnch: "", shMenuKey: menuKey,
    ...Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k))),
  };
}

/** A long address would size the Job select to its longest option and push Add off a phone screen: the option shows a short form. */
const JOB_ADDR_MAX = 28;
const jobAddr = (a: string): string => (a.length > JOB_ADDR_MAX ? a.slice(0, JOB_ADDR_MAX - 1).trimEnd() + "…" : a);

/** Why a booking-type switch does nothing for this viewer (the generated switch has no disabled state, so the reason is drawn beside it). */
const NO_SWITCH = "Only the Owner or an Admin can change this";
/** The same reason, short enough for the switch row's one-line meta (the full sentence is in the aria-label). */
const NO_SWITCH_SHORT = "Owner or Admin sets this";

export function toolsValues(input: ToolsInput): Bag {
  const { viewer, data } = input;
  const ui = input.ui ?? NO_TOOLS_UI;
  const act = input.actions ?? {};
  const tool = toolOf(input.tool);
  const zone = validZone(input.timeZone ?? viewer.timeZone);
  const owner = viewer.seat === "owner";
  const gc = viewer.seat === "gc";
  const today = data.today;
  const nameOf = viewer.name;

  // ---- the panel's state (shared by both tabs, as the design's pn): ready, first use, loading, unavailable
  const cal = calendarValues(input, ui, act, zone);
  const rowsHere = tool === "notes" ? data.notes.length : tool === "tasks" ? visibleTasks().length : 0;
  const loaded = data.state === "ready";
  const ac = activityValues(input, ui, act);
  const ws = websiteValues(input, act);
  const pn = tool === "cal" ? cal.panel : tool === "inbox" ? ac.panel : tool === "stats" ? ws.panel : { ready: loaded && rowsHere > 0, first: loaded && rowsHere === 0, loading: data.state === "loading", unavailable: data.state === "unavailable" };

  // ---- the tab strip, from LIVE_TOOLS
  const pgTabs = LIVE_TOOLS.map((t, i) => ({
    id: "pg-tab-" + t, label: TAB[t]!.label, icon: TAB[t]!.icon, on: tool === t ? "true" : "false", ti: tool === t ? "0" : "-1",
    pick: () => { if (tool !== t) act.go?.(t); },
    key: (e: Ev) => {
      const n = LIVE_TOOLS.length;
      const j = ({ ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 } as Record<string, number>)[e.key ?? ""];
      if (j === undefined) return;
      e.preventDefault?.();
      const next = LIVE_TOOLS[j]!;
      act.go?.(next);
      // The tablist pattern: the arrow moves focus with the selection, so the next key press starts on the new tab (the strip is roving-tabindex).
      (e.currentTarget as { ownerDocument?: { getElementById?(id: string): { focus?(): void } | null } } | undefined)?.ownerDocument?.getElementById?.("pg-tab-" + next)?.focus?.();
    },
  }));

  const out: Bag = {
    ...shellKeys(input.office, ui.pop, act.menuKey ?? noop),
    pgAsOf: false, pgTabs, pgTabId: "pg-tab-" + tool,
    pgIsCal: tool === "cal", pgIsNotes: tool === "notes", pgIsTasks: tool === "tasks", pgIsInbox: tool === "inbox", pgIsStats: tool === "stats",
    pgMenuAnch: "left:16px;top:120px;max-width:320px",
    pgXLink: ui.pop === "PG-LINKJOB" ? "true" : "false", pgXMention: "false", pgXLists: ui.pop === "PG-LISTS" ? "true" : "false",
    pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgRetry: act.retry ?? noop,
    pgLeads: false, pgOwner: owner, pgNotGc: !gc, pgOff: false,
  };

  Object.assign(out, cal.keys, ac.keys, ws.keys);

  // ---- Notes
  const q = ui.noteQ.trim().toLowerCase();
  const titleOf = (n: NoteRecord) => (ui.titles[n.id] !== undefined ? ui.titles[n.id]! : n.title);
  const metaOf = (n: NoteRecord) => nameOf + " · " + whenText(n.updatedAt, today, zone) + (n.jobNumber ? " · " + n.jobNumber : "");
  const hit = (n: NoteRecord) => !q || (titleOf(n) + " " + n.body + " " + (n.jobNumber ?? "")).toLowerCase().includes(q);
  const sel = data.notes.find((n) => n.id === ui.noteId) ?? data.notes[0] ?? null;
  const row = (n: NoteRecord) => ({
    title: titleOf(n) || "Untitled note", meta: metaOf(n), init: viewer.initials, avs: AVATAR, on: sel && n.id === sel.id ? "true" : "false",
    pick: () => { if (sel?.id !== n.id) act.pickNote?.(n.id); },
  });
  const pinned = data.notes.filter((n) => n.pinned && hit(n)).map(row);
  const recent = data.notes.filter((n) => !n.pinned && hit(n)).map(row);
  Object.assign(out, {
    pgNotesFirst: panelWords(WORDS.notes), pgNoteQ: ui.noteQ, pgNoteSearch: (e: Ev) => act.search?.(e.target?.value ?? ""),
    pgPinned: pinned, pgRecent: recent, pgAnyPinned: pinned.length > 0, pgNoHit: !!q && !pinned.length && !recent.length, pgNoHitText: "No note matches “" + ui.noteQ.trim() + "”.",
    pgHasNote: !!sel, pgNoteTitle: sel ? titleOf(sel) : "", pgNoteMeta: sel ? metaOf(sel) : "", pgNoteIsInstall: false,
    pgSavedShow: ui.saved === "saved", pgSavedText: "Saved", pgEditing: ui.saved === "editing",
    pgNoteTitleIn: (e: Ev) => { if (sel) act.noteTitle?.(sel.id, e.target?.value ?? ""); },
    pgNoteInput: () => act.noteInput?.(),
    pgNewNote: () => act.newNote?.(),
    pgFmtKeep: (e: Ev) => { e?.preventDefault?.(); },
    pgFmtB: noop, pgFmtI: noop, pgFmtS: noop, pgFmtH: noop,
    pgFmtBOn: "false", pgFmtIOn: "false", pgFmtSOn: "false", pgFmtHOn: "false",
    pgLinkOpen: (e: Ev) => act.linkOpen?.(e?.currentTarget), pgMentionOpen: noop,
    pgLinkJobs: data.jobs.map((j) => ({ label: j.number + " · " + (j.address || "no address yet"), pick: () => act.linkJob?.(j.number) })),
    pgPeople: [], pgChecks: [],
  });

  // ---- Tasks
  const listId = ui.listId ?? data.defaultListId;
  function visibleTasks(): TaskRecord[] {
    const id = ui.listId ?? data.defaultListId;
    return id && data.lists.length ? data.tasks.filter((t) => t.listId === id) : [...data.tasks];
  }
  const vis = visibleTasks();
  const mk = (t: TaskRecord) => {
    const chip = t.jobNumber ? jobChip(t.jobNumber, data.jobs) : null;
    return {
      cbId: "pg-tk-" + t.id, title: t.title, job: chip?.label ?? "", hasJob: !!t.jobNumber, c: chip?.color ?? NEUTRAL,
      due: dueText(t.due, today), who: nameOf, init: viewer.initials, avs: AVATAR, next: false,
      done: t.done ? "true" : "false", cls: t.done ? " is-done" : "", aria: (t.done ? "Done: " : "Mark done: ") + t.title,
      toggle: () => act.toggleTask?.(t, !t.done),
    };
  };
  const groups = GROUPS.map((g) => {
    const its = vis.filter((t) => (g.key === "done" ? t.group === "done" : t.group !== "done" && groupKey(t.group) === g.key)).map(mk);
    return { name: g.name, style: g.style, any: its.length > 0, none: !its.length, n: its.length + (g.key === "done" ? " done" : " open"), items: its };
  });
  const draft = ui.taskDraft;
  const listName = (data.lists.find((l) => l.id === listId && !l.isDefault) ?? null)?.name ?? "Lists";
  const addTask = () => act.addTask?.();
  const view = ui.taskView === "board" ? "board" : "list";
  Object.assign(out, {
    pgTasksFirst: panelWords(WORDS.tasks),
    pgTkMine: "true", pgTkTeam: "false", pgTkPickMine: noop, pgTkPickTeam: noop,
    pgTvList: view === "list" ? "true" : "false", pgTvBoard: view === "board" ? "true" : "false", pgTvIsList: view === "list", pgTvIsBoard: view === "board",
    pgTvPickList: () => act.setView?.("list"), pgTvPickBoard: () => act.setView?.("board"),
    pgTaskPh: TASK_PLACEHOLDER, pgTaskDraft: draft, pgTaskTyped: !!draft.trim(), pgTaskErr: ui.taskErr, pgTaskErrOn: ui.taskErr ? "true" : "false", pgTaskAddOff: false,
    pgTaskInput: (e: Ev) => act.taskInput?.(e.target?.value ?? ""), pgTaskAdd: addTask,
    pgTaskKey: (e: Ev) => { if (e.key === "Enter") { e.preventDefault?.(); addTask(); } },
    pgTaskJob: ui.taskJob,
    pgTaskJobs: [{ v: "", label: "No job" }, ...data.jobs.map((j) => ({ v: j.number, label: j.number + " · " + jobAddr(j.address || "no address yet") }))],
    pgTaskJobPick: (e: Ev) => act.pickJob?.(e.target?.value ?? ""),
    pgTaskDue: ui.taskDue, pgTaskDueIn: (e: Ev) => act.dueIn?.(e.target?.value ?? ""),
    pgTaskGroups: groups, pgTaskNone: !vis.length, pgIsList: true, pgIsQ: false,
    pgListsLabel: listName, pgListsOpen: (e: Ev) => act.listsOpen?.(e?.currentTarget),
    pgListItems: data.lists.map((l) => ({
      label: l.name, n: l.open > 0 ? String(l.open) : "", checked: l.id === listId ? "true" : "false", on: l.id === listId,
      pick: () => act.pickList?.(l.id),
    })),
    pgQTitle: "", pgQSub: "", pgQRows: [], pgQBack: noop, pgQWho: "",
  });
  return out;
}

// ======================================================================================================================================
// Calendar (A22). Words: every label drawn here is an English phrase the word files carry (the words walk, app/shell/words.ts, turns it
// into the person's language); kinds and states map to those phrases below, and the server's own English labels are never drawn. What a
// person typed (an event's title and notes, a booking's address) is theirs and stays as typed.
// ======================================================================================================================================

/** The design's kinds, by the engine's kind. */
const KIND_WORD: Record<string, string> = {
  install: "Install", delivery: "Delivery", closeout: "Closeout walk", inspection: "Roof inspection", office: "Office", visit: "First visit",
  estimate_review: "Estimate review",
};
const STATE_WORD: Record<string, string> = { confirmed: "Confirmed", tentative: "Tentative", proposed: "Proposed", cancelled: "Cancelled", pending: "Booking request", accepted: "Confirmed", declined: "Cancelled" };
/** The legal and money chips' words, by the clock's kind. */
export const CHIP_WORD: Record<string, string> = {
  sd_signing: "SD signing window ends", ftc: "FTC cancellation window ends", hold: "Order hold releases", refund: "Refund due",
};
const REASON_WORD: Record<string, string> = { window: "outside your hours", notice: "short notice", daily_cap: "daily limit reached", event_type: "type is off" };
const ZONE_NAME: Record<string, string> = {
  "America/Chicago": "Central", "America/New_York": "Eastern", "America/Denver": "Mountain", "America/Phoenix": "Mountain", "America/Los_Angeles": "Pacific",
  "America/Anchorage": "Alaska", "Pacific/Honolulu": "Hawaii",
};
/** The company's zone as a person says it ("Central"); a zone this cannot name reads as stored. */
export function zoneName(zone: string): string { return ZONE_NAME[zone] ?? zone; }

const FULL_DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const addDays = (iso: string, n: number): string => new Date((dayNum(iso) + n) * 86_400_000).toISOString().slice(0, 10);
const dowOf = (iso: string): number => (((dayNum(iso) + 4) % 7) + 7) % 7;
const dateWord = (iso: string): string => { const m = Number(iso.slice(5, 7)); return MONTHS[m - 1] + " " + Number(iso.slice(8, 10)); };
const dayWord = (iso: string): string => WEEKDAYS[dowOf(iso)] + " " + dateWord(iso);
/** "14:30" to "2:30 pm". */
export function clockText(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  return ((h! % 12) || 12) + ":" + String(m).padStart(2, "0") + " " + (h! < 12 ? "am" : "pm");
}
/** An instant as its day and time in the company's zone. */
function localOf(iso: string, zone: string): { day: string; time: string } | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const p = new Map(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((x) => [x.type, x.value]));
  return { day: p.get("year") + "-" + p.get("month") + "-" + p.get("day"), time: p.get("hour") + ":" + p.get("minute") };
}
const plural = (n: number, one: string, many: string) => n + " " + (n === 1 ? one : many);
const eventKey = (e: Pick<CalEvent, "source" | "id">) => e.source + ":" + e.id;

function hoursText(w: { open: string; close: string } | null | undefined): string { return w ? clockText(w.open) + " to " + clockText(w.close) : "Off"; }
/** The weekly hours (Sunday first) as rows: runs of equal days share a row ("Monday to Friday"). */
export function hoursRows(week: WeekHours | null): { d: string; t: string }[] {
  if (!week || week.length !== 7) return [];
  const rows: { d: string; t: string }[] = [];
  const order = [1, 2, 3, 4, 5, 6, 0];
  let i = 0;
  while (i < 7) {
    const t = hoursText(week[order[i]!]);
    let j = i;
    while (j + 1 < 7 && hoursText(week[order[j + 1]!]) === t) j++;
    rows.push({ d: j === i ? FULL_DAYS[order[i]!]! : FULL_DAYS[order[i]!] + " to " + FULL_DAYS[order[j]!], t });
    i = j + 1;
  }
  return rows;
}

const UNAVAILABLE = "The calendar cannot be shown right now. That is not the same as none.";
const NO_RIGHTS: CalRights = { write: false, office: false, decide: false, settings: false };

function calendarValues(input: ToolsInput, ui: ToolsUi, act: ToolsActions, zoneFallback: string): { keys: Bag; panel: { ready: boolean; first: boolean; loading: boolean; unavailable: boolean } } {
  const cal = input.data.cal;
  const feed = cal?.feed ?? null;
  const state: LoadState = !cal ? "loading" : cal.state;
  const loaded = state === "ready" && !!feed;
  const panel = { ready: loaded && feed!.hasAny, first: loaded && !feed!.hasAny, loading: state === "loading", unavailable: state === "unavailable" || (state === "ready" && !feed) };
  const can = feed?.can ?? NO_RIGHTS;
  const zone = validZone(feed?.timeZone ?? zoneFallback);
  const today = feed?.today ?? "";
  const from = feed?.from && isDay(feed.from) ? feed.from : "";
  const thisSunday = isDay(today) ? addDays(today, -dowOf(today)) : "";
  const wk: "this" | "next" = from && thisSunday && from === addDays(thisSunday, 7) ? "next" : "this";
  const cv = ui.calView === "day" ? "day" : "week";
  const days = from ? Array.from({ length: 7 }, (_, i) => addDays(from, i)) : [];
  const todayIx = days.indexOf(today);
  const dayIx = ui.calDay != null && ui.calDay >= 0 && ui.calDay < 7 ? ui.calDay : todayIx >= 0 ? todayIx : 0;
  const week = cal?.availability?.weekly ?? cal?.availability?.fallbackWeekly ?? null;

  const events = feed?.events ?? [];
  const timed = (e: CalEvent) => (e.startTime ? e.startTime : "99:99");
  const word = (kind: string) => KIND_WORD[kind] ?? "Office";
  const label = (e: CalEvent): string => (e.source === "calendar" ? e.title : word(e.kind) + (e.jobNumber ? " " + e.jobNumber : ""));
  const stateOf = (e: CalEvent) => STATE_WORD[e.state] ?? "Confirmed";
  const overlapNote = "Crew has another install these days";
  const toItem = (e: CalEvent) => {
    const off = e.state === "cancelled";
    const dash = e.state === "tentative" || e.state === "proposed";
    const title = label(e);
    const where = e.addressLine ?? "";
    const sub = [e.source === "calendar" ? word(e.kind) : "", e.notes ?? "", where && !(e.notes ?? "").includes(where) ? where : "", e.crewOverlap ? overlapNote : ""].filter(Boolean).join(" · ");
    const when = e.startTime ? clockText(e.startTime) : "All day";
    const past = isDay(today) && e.endsOn < today && !off;
    return {
      time: when, title, parts: title.split(/(P-\d{4,})/).filter(Boolean).map((t) => ({ t, c: /^P-\d{4,}$/.test(t) ? "pg-nb" : "" })), sub, c: NEUTRAL, state: stateOf(e),
      cls: (dash ? " is-dash" : "") + (off ? " is-off" : "") + (past ? " is-past" : ""),
      aria: title + ", " + dayWord(e.startsOn) + (e.startTime ? ", " + clockText(e.startTime) + (e.endTime ? " to " + clockText(e.endTime) : "") : ", all day") + ", " + stateOf(e) + (e.crewOverlap ? ", " + overlapNote : ""),
      open: (x?: { currentTarget?: unknown }) => act.openEvent?.(e, x?.currentTarget),
    };
  };
  const cols = days.map((d, i) => {
    const items = events.filter((e) => e.startsOn <= d && e.endsOn >= d).sort((a, b) => timed(a).localeCompare(timed(b))).map(toItem);
    const chips = (feed?.chips ?? []).filter((c) => c.day === d).map((c) => {
      const text = (CHIP_WORD[c.kind] ?? "Deadline") + (c.jobNumber ? " · " + c.jobNumber : "");
      const link = !!c.projectId;
      return { label: text, isClock: false, isLink: link, isText: !link, href: link ? "/projects/" + c.projectId : "", aria: text + ", " + FULL_DAYS[dowOf(d)] + " " + dateWord(d) + ", all day", go: noop };
    });
    const isToday = d === today;
    return {
      w: WEEKDAYS[dowOf(d)]!, n: String(Number(d.slice(8, 10))), hours: week ? hoursText(week[dowOf(d)]) : "", cls: isToday ? " is-today" : "", items, none: !items.length && !chips.length, chips, anyChip: chips.length > 0,
      label: FULL_DAYS[dowOf(d)] + ", " + dateWord(d) + (isToday ? ", today" : ""), on: i === dayIx ? "true" : "false", pick: () => { if (ui.calDay !== i) act.calDay?.(i); },
    };
  });
  const live = events.filter((e) => e.state !== "cancelled");
  const nUndated = feed?.undated.length ?? 0;
  const nChips = feed?.chips.length ?? 0;
  const range = days.length === 0 ? "" : cv === "day"
    ? (dayIx === todayIx ? "Today, " + FULL_DAYS[dowOf(days[dayIx]!)] + " " + dateWord(days[dayIx]!) : FULL_DAYS[dowOf(days[dayIx]!)] + ", " + dateWord(days[dayIx]!))
    : "Week of " + dateWord(days[0]!) + " to " + (days[0]!.slice(5, 7) === days[6]!.slice(5, 7) ? String(Number(days[6]!.slice(8, 10))) : dateWord(days[6]!));
  const count = plural(live.length, "event", "events") + (nChips ? " · " + plural(nChips, "date", "dates") : "") + (nUndated ? " · " + plural(nUndated, "date unknown", "dates unknown") : "") + " · Times are " + zoneName(zone);

  // ---- the event popover (PG-EV): only what the engine supports
  const ev = events.find((e) => eventKey(e) === ui.evKey) ?? null;
  let pgE: Bag = { acts: {} };
  if (ev) {
    const off = ev.state === "cancelled";
    const mine = ev.source === "calendar" && ev.canEdit === true && can.write;
    const future = !isDay(today) || ev.endsOn >= today;
    const acts = { confirm: mine && ev.state === "tentative" && future, cancel: mine && !off && future, arrived: false, record: false, resched: false };
    pgE = {
      title: label(ev),
      when: dayWord(ev.startsOn) + (ev.startTime ? ", " + clockText(ev.startTime) + (ev.endTime ? " to " + clockText(ev.endTime) : "") + " " + zoneName(zone) : ""),
      who: "", addr: ev.addressLine || "No address on file",
      state: off ? "Cancelled" + (ev.cancelReason ? ": " + ev.cancelReason : "") : stateOf(ev) + (ev.crewOverlap ? " · " + overlapNote : ""),
      stCls: "pg-st" + (off ? " is-off" : ev.state === "confirmed" ? " is-ok" : " is-dash"), kind: word(ev.kind),
      hasJob: !!ev.projectId && !!ev.jobNumber, job: ev.jobNumber ?? "", jc: NEUTRAL, href: ev.projectId ? "/projects/" + ev.projectId : "",
      delivery: "", arrivedLine: "", noActs: !Object.values(acts).some(Boolean), acts,
    };
  }

  // ---- event types, booking contact, availability
  // A read that failed is null, and is never drawn as an answer: no "Bookable", no "Off", no "Not set" (invariant 6).
  const av = cal?.availability ?? null;
  const TYPES = [{ type: "inspection" as const, on: av?.allowInspection !== false }, { type: "estimate_review" as const, on: av?.allowEstimateReview !== false }];
  const copy = ui.copy ?? { state: "", reason: "" };
  const copyLabel = copy.state === "copied" ? "Copied" : copy.state === "refused" ? copy.reason : "Copy booking contact";
  const rows = hoursRows(week);
  if (av) rows.push({ d: "Booking notice", t: av.noticeHours != null ? plural(av.noticeHours, "hour", "hours") : "Not set" }, { d: "Most per day", t: av.dailyCap != null ? String(av.dailyCap) : "Not set" });
  else rows.push({ d: UNAVAILABLE, t: "" });

  // ---- bookings: Upcoming and Past are the viewer's visit-like events from the feed; Pending is the requests
  const bk = ui.bkTab === "pend" || ui.bkTab === "past" ? ui.bkTab : "up";
  const visitLike = events.filter((e) => e.state !== "cancelled" && ((e.source === "calendar" && e.kind === "inspection") || e.source === "booking"));
  const line = (e: CalEvent) => ({
    t: word(e.kind) + " · " + dayWord(e.startsOn) + (e.startTime ? ", " + clockText(e.startTime) : ""),
    s: [e.jobNumber ?? "", e.addressLine ?? "", e.source === "booking" ? "Confirmed" : stateOf(e)].filter(Boolean).join(" · "), c: NEUTRAL,
  });
  const upcoming = isDay(today) ? visitLike.filter((e) => e.startsOn >= today).sort((a, b) => (a.startsOn + timed(a)).localeCompare(b.startsOn + timed(b))).map(line) : [];
  const past = isDay(today) ? visitLike.filter((e) => e.startsOn < today).sort((a, b) => (b.startsOn + timed(b)).localeCompare(a.startsOn + timed(a))).map(line) : [];
  const pending = (cal?.bookings?.bookings ?? []).filter((b) => b.state === "pending").sort((a, b) => a.requestedStart.localeCompare(b.requestedStart));
  const seesJobs = cal?.bookings?.seesJobs === true;
  const pendLine = (b: BookingRecord) => {
    const at = localOf(b.requestedStart, zone);
    return {
      t: word(b.eventType) + (at ? " · " + dayWord(at.day) + ", " + clockText(at.time) : ""),
      s: [b.addressLine ?? "", b.jobNumber ?? (seesJobs ? "matches no job" : ""), ...(b.availabilityReasons ?? []).map((r) => REASON_WORD[r] ?? "")].filter(Boolean).join(" · "), c: NEUTRAL,
    };
  };
  const list = bk === "up" ? upcoming : bk === "past" ? past : pending.map(pendLine);
  const canAnswer = can.decide && can.write;
  const target = pending[0];
  const msg = ui.bkMsg ?? "";
  const busy = ui.calBusy === true;
  const keys: Bag = {
    pgWkThis: wk === "this" ? "true" : "false", pgWkNext: wk === "next" ? "true" : "false", pgCvDay: cv === "day" ? "true" : "false", pgCvWeek: cv === "week" ? "true" : "false",
    pgPickThis: () => { if (wk !== "this") act.calWeek?.("this"); }, pgPickNext: () => { if (wk !== "next") act.calWeek?.("next"); },
    pgPickDay: () => { if (cv !== "day") act.calView?.("day"); }, pgPickWeek: () => { if (cv !== "week") act.calView?.("week"); },
    pgCols: cv === "day" && cols[dayIx] ? [cols[dayIx]] : cols, pgDays: cols, pgIsDay: cv === "day", pgWeekCls: cv === "day" ? " is-day" : "",
    pgCalRange: range, pgCalCount: count,
    pgCalFirst: { first: "No appointments yet.", loading: "Loading the calendar…", un: UNAVAILABLE },
    pgNewAppt: noop, pgCanAdd: false, pgE,
    pgEConfirm: () => { if (ev && !busy) act.confirmEvent?.(ev); },
    pgECancel: (e?: { currentTarget?: unknown }) => { if (ev && !busy) act.cancelEvent?.(ev, e?.currentTarget); },
    pgEArrived: noop, pgERecord: noop, pgEResched: noop,
    pgTypes: !av ? [] : TYPES.map((t) => ({
      name: KIND_WORD[t.type]!, meta: (t.on ? "Bookable" : "Off the booking page") + (can.settings ? "" : " · " + NO_SWITCH_SHORT), c: NEUTRAL, on: t.on ? "true" : "false",
      aria: KIND_WORD[t.type] + " bookable" + (can.settings ? "" : ", " + NO_SWITCH),
      toggle: () => { if (can.settings) act.toggleType?.(t.type, !t.on); },
    })),
    pgLink: can.decide ? cal?.contactText ?? "" : "", pgCopyLabel: copyLabel, pgCopyAria: copyLabel, pgCopy: () => act.copyContact?.(),
    pgHours: rows,
    pgBkTabs: ([["up", "Upcoming"], ["pend", "Pending"], ["past", "Past"]] as const).map(([k, l]) => ({
      label: l + (k === "pend" && pending.length ? " · " + pending.length : ""), on: bk === k ? "true" : "false", pick: () => { if (bk !== k) act.bkTab?.(k); },
    })),
    pgBkList: list, pgBkNone: list.length === 0, pgBkNoneText: bk === "pend" ? (cal?.bookings ? "No booking requests waiting." : UNAVAILABLE) : "Nothing here.",
    pgBkPend: bk === "pend", pgBkOpen: bk === "pend" && canAnswer && !!target && !msg, pgBkRo: bk === "pend" && !canAnswer, pgBkDone: bk === "pend" && !!msg, pgBkMsg: msg,
    pgBkAcc: false, pgBkFiled: "", pgBkFileShow: false, pgBkFile: noop,
    pgBkAccept: () => { if (target && !busy) act.bkAccept?.(target); },
    pgBkDecline: (e?: { currentTarget?: unknown }) => { if (target && !busy) act.bkDecline?.(target, e?.currentTarget); },
    pgBkResched: noop,
  };
  return { keys, panel };
}

// ======================================================================================================================================
// Activity and Website (A23). A row's words come from its code and params through the table below (the same English the word files
// carry, so the words walk turns it into the person's language); the server's own English is never drawn. An amount is drawn only from
// amountCents, which only payment.read holders receive. Times are the feed's own zone and today, never the browser's.
// ======================================================================================================================================

/** The English of each word key an Activity row can carry. tests/unit/tools-values.test.ts holds the entries that are in public/words/en.json to it. */
export const ACTIVITY_WORD: Readonly<Record<string, string>> = {
  "app.activity-payment-settled": "Payment recorded · {1}",
  "app.activity-payment-failed": "Payment failed · {1}",
  "app.activity-payment-reversal": "Payment reversed · {1}",
  "app.activity-version-approved": "Version {2} approved · {1}",
  "app.activity-agreement-executed": "Agreement executed · {1}",
  "app.activity-agreement-voided": "Agreement voided · {1}",
  "app.activity-agreement-cancelled": "Agreement cancelled · {1}",
  "app.activity-delivery-sent": "Documents sent · {1}",
  "app.activity-delivery-handed": "Documents handed over · {1}",
  "app.activity-step-entered": "Job {1} moved to step {2}",
  "app.activity-schedule-added": "Schedule entry added ({2}) · {1}",
  "app.needs-photo-pending": "Photo waiting to upload · {1} · since {2}",
  "app.needs-delivery-failed": "Hand-over failed · {1} · {2}",
  "app.needs-backup-failed": "Backup failed · {1}",
};
/** Phrases for a payment row whose amount the viewer may see: {1} is the amount, {2} the job. New words (not in the word files yet). */
export const ACTIVITY_AMOUNT_WORD: Readonly<Record<string, string>> = {
  "app.activity-payment-settled": "Payment recorded · {1} · {2}",
  "app.activity-payment-failed": "Payment failed · {1} · {2}",
  "app.activity-payment-reversal": "Payment reversed · {1} · {2}",
};
/** The other phrases Activity and Website draw that no word file row is known to carry. */
export const TOOLS_A23_PHRASES = [
  "Show older activity", "Older rows are waiting.", "Nothing new.", "Nothing needs attention.", "Loading the activity…", "Owner of this: {1}",
  "Website form", "Not filed", "Dismissed", "Filed", "Filed as {1}", "Address not shown", "Notes not shown", "No address sent", "No notes sent",
  "Loading the requests…", "No website requests yet.",
] as const;

/** The design's filter chips (Tools.logic.ts FL) by the engine's names. Mentions and Audit are not here: no engine, and no words. */
const FILTER_LABEL: ReadonlyArray<readonly [ActivityFilter, string]> = [
  ["all", "All"], ["customers", "Customers"], ["team", "Team"], ["approvals", "Approvals"], ["paperwork", "Paperwork"], ["money", "Money"], ["needs", "Needs attention"],
];
const PERSON_AVATAR = "background:#E7EEF7;color:#1F3A5F";
const MONEY_AVATAR = "background:#E7F6EC;color:#0B6B33";

/** Cents as dollars, "$1,234.50". Only called with a number the server sent (amountCents). */
export function usdText(cents: number): string {
  const abs = Math.abs(Math.trunc(cents));
  return (cents < 0 ? "-$" : "$") + Math.floor(abs / 100).toLocaleString("en-US") + "." + String(abs % 100).padStart(2, "0");
}

/** An instant as "Thu 7:05 pm" in the company's zone ("Today 9:40 am", or "Dec 3 9:40 am"). */
export function stampOf(iso: string, today: string, zone: string): string {
  const at = localOf(iso, zone);
  return at ? whenText(iso, today, zone) + " " + clockText(at.time) : "";
}

/** A word's English with its values put in. A value that is missing drops its own " · " part; nothing is ever drawn as 0 or "null". */
export function say(code: string, params: Readonly<Record<string, unknown>>, today: string, zone: string, amountCents?: number): string {
  const amount = amountCents !== undefined && ACTIVITY_AMOUNT_WORD[code] ? usdText(amountCents) : null;
  const phrase = amount !== null ? ACTIVITY_AMOUNT_WORD[code]! : ACTIVITY_WORD[code];
  if (!phrase) return "Activity";
  const entries = Object.entries(params ?? {});
  const vals = entries.map(([k, v]) => {
    if (v === null || v === undefined || v === "") return "";
    if (k === "since" && typeof v === "string") return stampOf(v, today, zone);
    if (k === "kind" && typeof v === "string") return (KIND_WORD[v] ?? v).toLowerCase();
    if (k === "step" && typeof v === "string") return STEP_LABELS[v as Step] ?? v;
    return String(v);
  });
  const list = amount !== null ? [amount, vals[0] ?? ""] : vals;
  return phrase.split(" · ").map((part) => {
    const marks = [...part.matchAll(/\{(\d)\}/g)].map((m) => Number(m[1]));
    return marks.some((n) => !list[n - 1]) ? null : part.replace(/\{(\d)\}/g, (_m, n) => list[Number(n) - 1]!);
  }).filter((x): x is string => x !== null).join(" · ");
}

function activityValues(input: ToolsInput, ui: ToolsUi, act: ToolsActions): { keys: Bag; panel: { ready: boolean; first: boolean; loading: boolean; unavailable: boolean } } {
  const a = input.data.activity;
  const answer = a?.answer ?? null;
  const state: LoadState = !a ? "loading" : a.state;
  const loaded = state === "ready" && !!answer;
  const needsMode = loaded && answer!.filter === "needs";
  const zone = validZone(answer?.timeZone ?? input.timeZone ?? input.viewer.timeZone);
  const today = answer?.today ?? "";
  const more = loaded && answer!.nextBefore !== null && answer!.nextBefore !== undefined;
  const rows = loaded ? answer!.rows : [];

  const offered = answer ? FILTER_LABEL.filter(([f]) => answer.can.filters.includes(f)) : [];
  const chosen = offered.some(([f]) => f === ui.actFilter) ? ui.actFilter! : offered[0]?.[0] ?? "all";
  const pgActFilters = offered.map(([f, label]) => ({ label, on: chosen === f ? "true" : "false", pick: () => { if (chosen !== f) act.actFilter?.(f); } }));

  const stamp = (r: ActivityRow) => stampOf(r.at, today, zone);
  const title = (r: ActivityRow) => say(r.code, r.params, today, zone, r.kind === "money" ? r.amountCents : undefined);
  const tone = (r: ActivityRow) => (r.kind === "money" && r.amountCents !== undefined ? { ini: "$", icos: MONEY_AVATAR } : { ini: r.actorName ? initials(r.actorName) : "·", icos: PERSON_AVATAR });
  const href = (r: ActivityRow) => (r.projectId ? "/projects/" + r.projectId : "");

  const feedRows = needsMode ? [] : rows;
  const sel = feedRows.find((r) => r.id === ui.actSel) ?? null;
  const items: Bag[] = feedRows.map((r) => {
    const t = title(r);
    return {
      ...tone(r), title: t, meta: [stamp(r), r.actorName ?? ""].filter(Boolean).join(" · "), sel: sel?.id === r.id ? "true" : "false", cls: "",
      aria: t + ", " + stamp(r), pick: () => { if (sel?.id !== r.id) act.actPick?.(r.id); },
    };
  });
  if (more && !needsMode) items.push({ ini: "…", icos: PERSON_AVATAR, title: "Show older activity", meta: "Older rows are waiting.", sel: "false", cls: "", aria: "Show older activity", pick: () => act.actMore?.() });

  const needRows = needsMode ? rows.map((r) => ({
    what: title(r), job: r.jobNumber ?? "", hasJob: !!r.jobNumber, owner: r.actorName ? "Owner of this: " + r.actorName : "", step: "", href: href(r), tried: "", resolved: false, open: true, resLine: "",
    canAssign: false, canResolve: false, retryLabel: "Retry", retryOff: true, offLine: false, assignAria: "", whoOpts: [], whoV: "", assign: noop, retry: noop, resolve: noop,
  })) : [];

  const listReady = needsMode || (loaded && (feedRows.length > 0 || more));
  const panel = { ready: listReady, first: loaded && !listReady, loading: state === "loading", unavailable: state === "unavailable" || (state === "ready" && !answer) };
  const detail: Bag = sel ? {
    title: title(sel), when: stamp(sel), who: sel.actorName ?? "", ini: tone(sel).ini, icos: tone(sel).icos, job: sel.jobNumber ?? "", c: NEUTRAL, text: title(sel), href: href(sel),
    done: false, notDone: false, inline: false, p30: false, sent: false, draft: "", noSend: true, approve: false, clock: false, replyAria: "",
  } : {};
  const keys: Bag = {
    pgActFirst: { first: needsMode || chosen === "needs" ? "Nothing needs attention." : "Nothing new.", loading: "Loading the activity…", un: "The activity cannot be shown right now. That is not the same as none." },
    pgActFilters, pgActFeed: !needsMode, pgActNeed: needsMode, pgActAudit: false, pgActRows: items, pgActNone: false,
    pgNeedRows: needRows, pgNeedNone: needsMode && needRows.length === 0, pgAuditRows: [], pgAuditNote: "",
    pgAd: !!sel, pgAdNone: !sel && !needsMode, pgA: detail,
    pgAMark: noop, pgAInput: noop, pgASend: noop, pgAKey: noop, pgAP30: noop, pgAApprove: noop, pgAClock: noop,
  };
  return { keys, panel };
}

function websiteValues(input: ToolsInput, act: ToolsActions): { keys: Bag; panel: { ready: boolean; first: boolean; loading: boolean; unavailable: boolean } } {
  const w = input.data.website;
  const answer = w?.answer ?? null;
  const state: LoadState = !w ? "loading" : w.state;
  const loaded = state === "ready" && !!answer;
  const zone = validZone(answer?.timeZone ?? input.timeZone ?? input.viewer.timeZone);
  const today = answer?.today ?? "";
  const canFile = loaded && answer!.can.file === true;
  const canDo = canFile && !!act.fileInquiry; // no filing action is wired (the route needs a work type and a next action no one entered), so File is not drawn

  const reqs = loaded ? answer!.inquiries.list.map((q) => {
    const open = q.state === "open";
    const where = canFile ? [q.addressLine, q.city].filter(Boolean).join(", ") || "No address sent" : "Address not shown";
    const asked = canFile ? q.notes || "No notes sent" : "Notes not shown";
    return {
      when: stampOf(q.inquiredAt, today, zone), site: "Website form", where, asked, wait: "", late: false, waitCls: "pg-wait",
      state: q.state === "filed" ? (q.jobNumber ? "Filed as " + q.jobNumber : "Filed") : q.state === "dismissed" ? "Dismissed" : "Not filed",
      stCls: q.state === "filed" ? "pg-st is-ok" : "pg-st is-dash",
      canFile: canDo && open, canReply: false, canHandle: false, handleLabel: "",
      file: (e?: { currentTarget?: unknown }) => { if (canDo && open) act.fileInquiry?.(q, e?.currentTarget); }, reply: noop, handle: noop,
    };
  }) : [];
  // No website is connected until a visit row is written (question 17): the first-use card shows (the answer's firstUse), and no figure, chart or revenue line is drawn.
  const panel = { ready: loaded, first: loaded && answer!.firstUse === true, loading: state === "loading", unavailable: state === "unavailable" || (state === "ready" && !answer) };
  const keys: Bag = {
    pgSiteOn: false, pgSiteName: "", pgSiteLive: "", pgSiteNext: noop, pgRanges: [], pgKpis: [],
    pgChartWeek: false, pgChartToday: false, pgChart30: false, pgBars: [], pgHourBars: [], pgChartAria: "",
    pgReqShow: false, pgReqFile: noop, pgReqFiled: "", pgFunnel: [], pgRevShow: false, pgRevOn: false, pgRevOff: false, pgRevPill: "", pgRevLineOn: "", pgRevLineOff: "",
    pgPages: [], pgRefs: [], pgDevices: [], pgLocs: [], pgGoals: [],
    pgReqs: reqs, pgReqNone: loaded && reqs.length === 0,
    pgReqFirst: { first: "No website requests yet.", loading: "Loading the requests…", un: "Requests cannot be shown right now. That is not the same as none." },
  };
  return { keys, panel };
}
