// Tools, Notes and Tasks (A21): the values the generated board's Page(v) and PageAfter(v) read for the tab strip, the Notes panel and
// the Tasks panel, built from the server's own answers. A pure builder: no request, no hook, no DOM, no clock. The route fetches the
// data and supplies the actions; the sample build keeps drawing from app/ui/legacy/Tools.logic.ts, and nothing here reads that file's
// sample rows. Key names and item shapes follow that file's pageVals (copied here, not imported); tests/unit/tools-parity.test.ts keeps
// the two from drifting.
//
// A part with no server source sets its flag false and draws no sample rows: "As of" (no offline cache), the Checklist, the counsel
// and CPA question lists, mentions, and "shared with the team" (single user, Carson 2026-12-09).
import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";

/** The tools that are live, in tab order. A22 prepends "cal". Drives the tab strip, the default tool and the redirects. */
/** The new-task box's hint (the design's hole pgTaskPh, A21 re-pin): an example with no sample name or job number. */
export const TASK_PLACEHOLDER = "Add a task… try “Call the supplier tomorrow”";

export const LIVE_TOOLS = ["notes", "tasks"] as const;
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
}

export type Pop = "PG-LISTS" | "PG-LINKJOB" | "PG-MENTION";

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
  listsOpen?(e?: unknown): void;
  linkOpen?(e?: unknown): void;
  linkJob?(jobNumber: string): void;
  setView?(view: "list" | "board"): void;
  menuKey?(e: unknown): void;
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
    shx: {}, shOpen: {}, shp: { PGLISTS: pop === "PG-LISTS", PGLINKJOB: pop === "PG-LINKJOB", PGMENTION: pop === "PG-MENTION" }, kitAnch: "", shMenuKey: menuKey,
    ...Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k))),
  };
}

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
  const rowsHere = tool === "notes" ? data.notes.length : visibleTasks().length;
  const loaded = data.state === "ready";
  const pn = { ready: loaded && rowsHere > 0, first: loaded && rowsHere === 0, loading: data.state === "loading", unavailable: data.state === "unavailable" };

  // ---- the tab strip, from LIVE_TOOLS
  const pgTabs = LIVE_TOOLS.map((t, i) => ({
    id: "pg-tab-" + t, label: TAB[t]!.label, icon: TAB[t]!.icon, on: tool === t ? "true" : "false", ti: tool === t ? "0" : "-1",
    pick: () => { if (tool !== t) act.go?.(t); },
    key: (e: Ev) => {
      const n = LIVE_TOOLS.length;
      const j = ({ ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 } as Record<string, number>)[e.key ?? ""];
      if (j === undefined) return;
      e.preventDefault?.();
      act.go?.(LIVE_TOOLS[j]!);
    },
  }));

  const out: Bag = {
    ...shellKeys(input.office, ui.pop, act.menuKey ?? noop),
    pgAsOf: false, pgTabs, pgTabId: "pg-tab-" + tool,
    pgIsCal: false, pgIsNotes: tool === "notes", pgIsTasks: tool === "tasks", pgIsInbox: false, pgIsStats: false,
    pgMenuAnch: "left:16px;top:120px;max-width:320px",
    pgXLink: ui.pop === "PG-LINKJOB" ? "true" : "false", pgXMention: "false", pgXLists: ui.pop === "PG-LISTS" ? "true" : "false",
    pgReady: pn.ready, pgFirst: pn.first, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgRetry: act.retry ?? noop,
    pgLeads: false, pgOwner: owner, pgNotGc: !gc, pgOff: false,
  };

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
    pgTaskJobs: [{ v: "", label: "No job" }, ...data.jobs.map((j) => ({ v: j.number, label: j.number + " · " + (j.address || "no address yet") }))],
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
