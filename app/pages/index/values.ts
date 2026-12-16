// The Index (A47): the values the generated Index board's Page(v) and PageAfter(v) read, built from the server's answers (GET /api/index/:tab).
// A pure builder: no request, no hook, no DOM, no clock (the page passes `now`). The page fetches the data and supplies the actions; nothing here
// reads the design's logic or its sample rows (tests/unit/a47-index-values.test.ts checks every key the board reads, and that no sample name is in
// the output).
//
// Rules this keeps: an unknown value is "unknown" or "not on file", never 0 (invariant 6); no amount is added up across jobs; a row the person cannot
// open is drawn flat (the server says so with `canOpen`, and photos with `canOpenPhotos`); "Restorable until" is the server's date, never worked out
// here; the 90-day sentences are built from the restore window the page read (null: said without a number).
import { createElement } from "react";
import { RETIREMENT_REASONS, STEP_LABELS } from "@rooftec/domain";

import type { Viewer } from "../../lib/viewer";
import { money } from "../../components/measurements/view";
import type { Bag } from "../../ui/runtime";
import { kitLive } from "../../shell/kit-text";
import { reasonView } from "../../kit/ReasonDialog";
import type { ShownWarning } from "../../lib/acknowledge";
import { SampleLabel } from "../../kit/SampleLabel";
import { dateLine } from "../dashboard/bag";
import { mayRetire } from "../pipeline/moves";
import type { IndexRow, LoadState, TabKey, TabLoad } from "./client";

export type { TabKey } from "./client";

/** The tabs in the design's order: key, label, and what the tab's rows are called ("1 job", "3 retired jobs"). */
const TAB_LIST: ReadonlyArray<readonly [TabKey, string, string]> = [
  ["jobs", "Jobs", "jobs"], ["customers", "Customers", "customers"], ["properties", "Properties", "properties"], ["documents", "Documents", "documents"],
  ["photos", "Photos", "photos"], ["warranties", "Warranties", "warranties"], ["archive", "Archive", "retired jobs"], ["deleted", "Deleted", "deleted records"],
];

const noop = () => {};
const UNKNOWN = "unknown";
const NOT_ON_FILE = "not on file";
const NO_ADDRESS = "Property without an address";

/** The Deleted tab is for the Owner and Admins; the others read every tab (the General contractor too: no amount, no action). */
export const tabsFor = (viewer: Pick<Viewer, "seat">): TabKey[] => TAB_LIST.map((t) => t[0]).filter((t) => t !== "deleted" || viewer.seat === "owner");

export function tabOf(raw: string | null | undefined, viewer: Pick<Viewer, "seat">): TabKey {
  return tabsFor(viewer).find((t) => t === raw) ?? "jobs";
}

/** The design's fragment: #tab=jobs&q=…&source=… . A fragment that names nothing real is ignored. */
export function readHash(hash: string): { tab: string; q: string; source: string } {
  const o = new Map<string, string>();
  for (const kv of hash.replace(/^#/, "").split("&")) {
    const i = kv.indexOf("=");
    if (i <= 0) continue;
    try {
      o.set(decodeURIComponent(kv.slice(0, i)), decodeURIComponent(kv.slice(i + 1).replace(/\+/g, " ")));
    } catch {
      // a malformed pair is skipped
    }
  }
  return { tab: o.get("tab") ?? "", q: o.get("q") ?? "", source: o.get("source") ?? "" };
}

export const hashOf = (tab: TabKey, q: string, source: string): string => "#tab=" + tab + (q ? "&q=" + encodeURIComponent(q) : "") + (source ? "&source=" + encodeURIComponent(source) : "");

// ---- dates, in the company's time zone

const ZONE = "America/Chicago";
const zoneOf = (z?: string) => {
  try {
    if (!z) return ZONE;
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return z;
  } catch {
    return ZONE;
  }
};
const parts = (d: Date, tz: string, o: Intl.DateTimeFormatOptions) => new Map(new Intl.DateTimeFormat("en-US", { timeZone: tz, ...o }).formatToParts(d).map((x) => [x.type, x.value]));

/** "Fri Nov 13" (with the year when it is not this one). A time that cannot be read is "unknown". */
export function dayText(iso: string | null | undefined, now: Date | null, zone?: string): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return UNKNOWN;
  const tz = zoneOf(zone);
  const p = parts(at, tz, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const sameYear = !now || parts(now, tz, { year: "numeric" }).get("year") === p.get("year");
  return `${p.get("weekday")} ${p.get("month")} ${p.get("day")}${sameYear ? "" : ", " + p.get("year")}`;
}

/** "Today, 9:52 am" or "Fri Nov 13, 5:10 pm". */
export function whenOf(iso: string | null | undefined, now: Date | null, zone?: string): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return UNKNOWN;
  const tz = zoneOf(zone);
  const t = parts(at, tz, { hour: "numeric", minute: "2-digit", hour12: true });
  const clock = `${t.get("hour")}:${t.get("minute")} ${(t.get("dayPeriod") ?? "").toLowerCase()}`;
  const same = now && new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(now) === new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(at);
  return (same ? "Today" : dayText(iso, now, zone)) + ", " + clock;
}

/** The time of day, "10:12 am" (the "As of" line). */
export function clockOf(d: Date | null, zone?: string): string {
  if (!d) return UNKNOWN;
  const t = parts(d, zoneOf(zone), { hour: "numeric", minute: "2-digit", hour12: true });
  return `${t.get("hour")}:${t.get("minute")} ${(t.get("dayPeriod") ?? "").toLowerCase()}`;
}

const yearOf = (iso: string | null | undefined, zone?: string): string => {
  const at = iso ? new Date(iso) : null;
  return at && !Number.isNaN(at.getTime()) ? (parts(at, zoneOf(zone), { year: "numeric" }).get("year") ?? "") : "";
};

// ---- the 90-day sentences, from the restore window

/**
 * The window in words: "90 days", "1 day". The sentences below are word-file patterns over the number ("… {1#} days …"), so a window that could not be
 * read ("the restore window") is not put into them as a part: each sentence has a whole-sentence variant of its own in the word files
 * (app.index-…-restore-window), and Español reads it as it reads the others.
 */
const spanWord = (days: number | null): string => (days === null ? "the restore window" : days === 1 ? "1 day" : days + " days");

export const archiveNote = (days: number | null): string => "Retired jobs stay here for " + spanWord(days) + ". Retention after " + spanWord(days) + ": ";
export const deletedNote = (days: number | null): string =>
  "Deleted jobs stay in this list for " + spanWord(days) + ". After that the Owner or an Admin can still restore one under “" + oldLabel(days) + "”. Delete for good asks for its P-number.";
export const oldLabel = (days: number | null): string => "Deleted more than " + spanWord(days) + " ago";
/** "2 deleted more than 90 days ago" and "No job was deleted more than 90 days ago." */
export const oldCount = (n: number, days: number | null): string => `${n} deleted more than ${spanWord(days)} ago`;
export const oldNone = (days: number | null): string => `No job was deleted more than ${spanWord(days)} ago.`;

// ---- what the page keeps

export interface IndexUi {
  q?: string;
  step?: string;
  src?: string;
  who?: string;
  year?: string;
  sort?: { k: string; dir: 1 | -1 } | null;
  pJob?: string;
  pStage?: string;
  pState?: string;
  old?: boolean;
  /** Delete for good: the job number being deleted, the typed confirmation, the error line, the refusal in words, and whether a request is out. */
  df?: { id: string; typed: string; err: string; blocked: string; busy: boolean } | null;
  /** The export dialog: the choice, the lines of a finished export, and whether a request is out. */
  ex?: { pick: "csv" | "all"; out: string[] | null; busy: boolean; file: string; err: string };
  /** The reason dialog (K6): Delete, or Restore of a retired job, or Restore of a deleted one. */
  reason?: ReasonUi | null;
  /** Duplicate pairs the person called "not a duplicate" this visit, and the merge just made (for Undo). */
  notDup?: string[];
  merged?: { text: string; undo: () => void; /** The pair that was merged (DupPair.key): it is not offered again while the customers read still holds it. */ key?: string } | null;
  /** The compare sheet (P-126): the pair it shows (DupPair.key), the record picked to keep (0 or 1), and whether the merge request is out. */
  cmp?: { key: string; keep: 0 | 1; busy: boolean } | null;
}

export type ReasonKind = "delete" | "restore-retired" | "restore-deleted";
export interface ReasonUi {
  kind: ReasonKind;
  job: string;
  text: string;
  err: string;
  msg: string;
  busy: boolean;
  /** Restore of a retired job reads the job's own revision when the dialog opens; null until it arrives. */
  ready: boolean;
  /** Delete of an open job: the server's warning (409 acknowledge_required), and the fingerprints pressed so far. */
  warnings?: ShownWarning[] | null;
  acked?: string[];
}

/** The ids the page acts on, from the rows' own `projectId` (server/index-lists.ts): job number to id, for the tabs named. A row without one adds nothing. */
export function jobIdsOf(tabs: Partial<Record<TabKey, TabLoad>>, from: readonly TabKey[] = ["jobs", "archive"]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of from) for (const r of tabs[t]?.rows ?? []) if (typeof r.projectId === "string" && r.projectId && typeof r.jobNumber === "string") out.set(r.jobNumber, r.projectId);
  return out;
}

/** A pair of customer records that may be the same person: the same name on two records (the Owner's rail). */
export interface DupPair {
  key: string;
  why: string;
  /** The two customer records: the one kept (first) and the one merged into it, with the revision each was read at, and their names. */
  ids: [string, string];
  revisions: [number, number];
  names: [string, string];
  recs: Array<{ id: string; href: string; name: string; where: string; phone: string; step: string }>;
}

/** The A45 merge a compare-sheet pick asks for: the picked record is kept (`into`), the other is merged away, sent with its own revision. */
export function mergeArgs(pair: DupPair, pick: 0 | 1): { gone: string; keep: string; revision: number; names: [string, string] } {
  const other = pick === 0 ? 1 : 0;
  return { gone: pair.ids[other], keep: pair.ids[pick], revision: pair.revisions[other], names: [pair.names[pick], pair.names[other]] };
}

export interface IndexActions {
  retry?(): void;
  pickTab?(t: TabKey): void;
  q?(q: string): void;
  patch?(p: Partial<IndexUi>): void;
  sort?(k: string): void;
  openReason?(kind: ReasonKind, jobNumber: string, e?: unknown): void;
  openPurge?(jobNumber: string, e?: unknown): void;
  purgeType?(t: string): void;
  purgeGo?(): void;
  exOpen?(e?: unknown): void;
  exPick?(p: "csv" | "all"): void;
  exGo?(): void;
  reasonType?(t: string): void;
  reasonGo?(): void;
  dupCompare?(pair: DupPair, e?: unknown): void;
  dupPick?(keep: 0 | 1): void;
  dupMerge?(pair: DupPair, keep: 0 | 1): void;
  dupNot?(pair: DupPair): void;
  dupUndo?(): void;
  settings?(): void;
}

export interface IndexInput {
  viewer: Viewer;
  office?: Bag;
  tab: TabKey;
  tabs: Partial<Record<TabKey, TabLoad>>;
  /** Job number to the job's id (the lists the job routes answer), for the open links of a row that carries no `projectId` of its own. */
  jobIds: ReadonlyMap<string, string>;
  ui?: IndexUi;
  actions?: IndexActions;
  online?: boolean;
  now?: Date | null;
  /** When the lists were read last (the offline "As of" line). */
  fetchedAt?: Date | null;
  /** The restore window in days, as the server holds it (IDX-1); null when it could not be read. */
  windowDays: number | null;
  dups?: readonly DupPair[];
  /** The Duplicates rail's own read: its state (the customers list). */
  dupState?: LoadState;
  /** The Labor warranty setting reads set when a warranty record holds its years. */
  openSetting?(): void;
}

const str = (x: unknown): string => (x === null || x === undefined ? "" : String(x));
const orWord = (x: unknown, word = NOT_ON_FILE): string => (str(x).trim() ? str(x) : word);
const humanize = (s: string): string => str(s).replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const jobNo = (id: string): number => Number(id.replace(/\D/g, "")) || 0;
const uniq = (xs: string[]): string[] => xs.filter((x, i) => x && xs.indexOf(x) === i);
const opt = (all: string, list: Array<string | [string, string]>) => [{ v: "", label: all }, ...list.map((x) => (Array.isArray(x) ? { v: x[0], label: x[1] } : { v: x, label: x }))];

/** The design's search: a text match in any field, or three or more digits found in the digits of a field (a phone, a P-number). */
export function matcher(q: string): (fields: unknown[]) => boolean {
  const ql = q.trim().toLowerCase();
  const qd = ql.replace(/\D/g, "");
  return (fields) => !ql || fields.some((f) => { const t = str(f).toLowerCase(); return t.includes(ql) || (qd.length >= 3 && t.replace(/\D/g, "").includes(qd)); });
}

const STEP_KEY: Record<string, string> = Object.fromEntries(Object.entries(STEP_LABELS).map(([k, l]) => [l, k]));
const REASON_LABEL = RETIREMENT_REASONS as Record<string, string>;

/** The word for a balance and its class: Paid green, Outstanding and Not paid due, anything else (unknown, no contract) plain. */
const balanceOf = (word: string): { bal: string; cls: string } => ({ bal: orWord(word, UNKNOWN), cls: "pg-word " + (word === "Paid" ? "is-paid" : word === "Outstanding" || word === "Not paid" ? "is-due" : "is-none") });

/** The reason dialog's own values (K6): the Kit block draws it. */
function reasonBag(r: ReasonUi, a: IndexActions): Bag {
  const del = r.kind === "delete";
  const ask = del
    ? { title: `Delete the job ${r.job}`, label: "Why is it deleted", confirm: "Delete", list: null, hint: "The job leaves the Archive and goes to Deleted. The Owner or an Admin can restore it." }
    : r.kind === "restore-retired"
      ? { title: `Restore the job ${r.job}`, label: "Why is it coming back", confirm: "Restore", list: null, hint: "The job goes back to the open list at the step its records show." }
      : { title: `Restore the job ${r.job}`, label: "Note (optional)", confirm: "Restore", list: null, hint: "The job goes back to the Archive, still retired. Words typed here are not kept yet." };
  const view = reasonView(ask, { list: "", text: r.text }, () => noop);
  return {
    kitSheetK: true, kitSheetId: "K6", kitSheetTitle: ask.title, kitSheetW: "width:420px", kitCloseAria: del ? "Close delete" : "Close restore",
    kitOn: { K6: true }, kitR: view, kitF: { text: r.text }, kitBad: { text: r.err ? "true" : "false" }, kitErr: { list: "", text: r.err },
    kitIn: { text: (e: { target?: { value?: string } }) => a.reasonType?.(e?.target?.value ?? "") }, kitMsg: r.msg, kitStale: false, kitOffHold: r.busy || !r.ready, kitOffLine: "",
    kitRConfirm: () => a.reasonGo?.(),
  };
}

/** The compare sheet's own values (P-126, the shared Sheets block): both records, the one to keep picked, and Merge, which asks the page to merge. */
function mergeBag(pair: DupPair, cmp: NonNullable<IndexUi["cmp"]>, owner: boolean, online: boolean, a: IndexActions): Bag {
  return {
    kitSheetS: true, ...kitLive(null), kitSheetId: "P-126", kitSheetTitle: "Merge two records", kitSheetW: "width:600px", kitCloseAria: "Close merge two records", kitOn: { P126: true },
    kitStale: false, kitBusy: cmp.busy || !online,
    kitG: {
      recs: pair.recs.map((r, i) => ({
        id: r.id, name: r.name, job: uniq([r.id, r.where, r.step]).join(" · "), phone: r.phone, email: r.step, on: cmp.keep === i, pressed: cmp.keep === i ? "true" : "false",
        pick: () => a.dupPick?.(i as 0 | 1),
      })),
      canMerge: owner, noMerge: !owner, label: cmp.busy ? "Merging…" : "Merge",
    },
    kitGSave: () => {
      if (owner) a.dupMerge?.(pair, cmp.keep);
    },
  };
}

export function indexValues(input: IndexInput): Bag {
  const { viewer, tab } = input;
  const ui = input.ui ?? {};
  const act = input.actions ?? {};
  const online = input.online !== false;
  const now = input.now ?? null;
  const tz = viewer.timeZone;
  const owner = viewer.seat === "owner";
  const gc = viewer.seat === "gc";
  const tabs = tabsFor(viewer);
  const cur = tabs.includes(tab) ? tab : "jobs";
  const row0 = TAB_LIST.find((t) => t[0] === cur)!;
  const oldOn = owner && !!ui.old;
  const LOADING: TabLoad = { state: "loading", rows: [], amountsWithheld: false, canOpenPhotos: null };
  // The Deleted tab holds one read at a time: the jobs inside the window, or with the chip on the ones past it. Rows of the other read, held while the
  // chip's own read is under way, are not drawn under its label.
  const load = (t: TabKey): TabLoad => {
    const l = input.tabs[t] ?? LOADING;
    return t === "deleted" && l.state === "ready" && !!l.older !== oldOn ? LOADING : l;
  };
  const hit = matcher(ui.q ?? "");
  const q = (ui.q ?? "").trim();
  // A job's id is the one on its own row; the other tabs name a job by its number, and the lists the job routes answer give that.
  const idOf = (r: IndexRow) => (typeof r.projectId === "string" && r.projectId ? r.projectId : input.jobIds.get(str(r.jobNumber)));
  const hrefOf = (id: string | undefined) => (id ? `/projects/${encodeURIComponent(id)}` : undefined);
  const jobHref = (jobNumber: string) => hrefOf(input.jobIds.get(jobNumber));
  const days = input.windowDays;

  // ---- the rows of every tab, as the board's lists read them (before the search and the filters)
  const jobsAll = load("jobs").rows.map((r) => {
    const step = str(r.step);
    const sid = STEP_KEY[step] ?? "";
    const b = balanceOf(str(r.balance));
    const hasContract = r.contract !== null && r.contract !== undefined;
    return {
      n: jobNo(str(r.jobNumber)), id: str(r.jobNumber), href: hrefOf(idOf(r)), addr: orWord(r.address, NO_ADDRESS), where: r.sample === true ? createElement(SampleLabel) : "", customer: str(r.customer),
      sid, sym: !!sid, step: orWord(step, UNKNOWN), who: orWord(r.accountable), last: whenOf(str(r.lastWorked), now, tz), lastK: str(r.lastWorked),
      source: orWord(r.source), year: yearOf(str(r.lastWorked), tz), contract: hasContract ? (/^-?\d+\.\d\d$/.test(str(r.contract)) ? money(str(r.contract)) : str(r.contract)) : "none yet", cCls: hasContract ? "sv-r sv-num" : "sv-r",
      bal: b.bal, balCls: b.cls, stepIx: Object.keys(STEP_LABELS).indexOf(sid),
    };
  });
  const jobsShown = (() => {
    let rows = jobsAll.filter((r) => (!ui.src || r.source === ui.src) && (!ui.who || r.who === ui.who) && (!ui.step || r.step === ui.step) && (!ui.year || r.year === ui.year) && hit([r.id, r.addr, r.customer, r.step, r.source, r.who]));
    const so = ui.sort;
    if (so) {
      const key: Record<string, (r: (typeof jobsAll)[number]) => string | number> = { id: (r) => r.n, addr: (r) => r.addr, customer: (r) => r.customer, step: (r) => r.stepIx, who: (r) => r.who, last: (r) => r.lastK };
      const f = key[so.k];
      if (f) rows = rows.slice().sort((a, b) => (f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0) * so.dir);
    }
    return rows;
  })();
  const jobCols = [["id", "P-number"], ["addr", "Address"], ["customer", "Customer"], ["step", "Step"], ["who", "Accountable"], ["last", "Last worked"]].map(([k, label]) => {
    const on = ui.sort?.k === k;
    return { label, sort: on ? (ui.sort!.dir > 0 ? "ascending" : "descending") : "none", asc: on && ui.sort!.dir > 0, desc: on && ui.sort!.dir < 0, none: !on, pick: () => act.sort?.(k!) };
  });

  const customersAll = load("customers").rows.map((r) => ({
    name: orWord(r.name), phone: "", jobs: str(r.jobs).split("; ").filter(Boolean).join(" · ") || "no job yet", consent: "",
    href: r.canOpen && r.id ? `/team/customers?customer=${encodeURIComponent(str(r.id))}` : undefined, note: "", id: str(r.id),
  }));
  const customersShown = customersAll.filter((c) => hit([c.name, c.jobs]));

  const propertiesAll = load("properties").rows.map((r) => {
    const loc = str(r.location);
    const jobs = str(r.jobs).split("; ").filter(Boolean);
    return {
      addr: r.address ? str(r.address) : loc === "Street address" ? NO_ADDRESS : NO_ADDRESS, where: r.address ? "" : loc, loc: orWord(loc, UNKNOWN), structs: "not recorded", draft: false,
      jobs: jobs.map((id) => ({ id, href: jobHref(id), step: "" })), repeat: jobs.length > 1, again: noop,
    };
  });
  const propertiesShown = propertiesAll.filter((p) => hit([p.addr, p.where, ...p.jobs.map((j) => j.id)]));

  const docsAll = load("documents").rows.map((r) => ({
    kind: orWord(r.kind), job: str(r.jobNumber), v: r.version ? str(r.version) : "—", state: "Stored", fp: r.fingerprint ? str(r.fingerprint) : "", date: dayText(str(r.date), now, tz),
    href: r.canOpen && r.href ? str(r.href) : undefined,
  }));
  const docsShown = docsAll.filter((d) => hit([d.kind, d.job, d.state, d.fp, d.date]));

  const photosLoad = load("photos");
  const photosAll = photosLoad.rows.map((r) => ({
    job: str(r.jobNumber), addr: orWord(r.address, NO_ADDRESS), stage: humanize(str(r.stage)), phone: str(r.state) !== "Uploaded", at: whenOf(str(r.capturedAt), now, tz),
    href: photosLoad.canOpenPhotos && r.canOpen && r.href ? str(r.href) : undefined,
  }));
  const photosShown = photosAll.filter((p) => (!ui.pJob || p.job === ui.pJob) && (!ui.pStage || p.stage === ui.pStage) && (!ui.pState || (ui.pState === "phone" ? p.phone : !p.phone)) && hit([p.job, p.stage, p.addr, p.phone ? "not backed up yet" : "uploaded"]));
  const photoGroups: Array<{ k: string; title: string; tiles: Bag[]; n: string }> = [];
  for (const p of photosShown) {
    const k = p.job + " · " + p.stage;
    let g = photoGroups.find((x) => x.k === k);
    if (!g) photoGroups.push((g = { k, title: p.job + " · " + p.addr + " · " + p.stage, tiles: [], n: "" }));
    const word = p.phone ? "Not backed up yet" : "Uploaded";
    g.tiles.push({
      subject: p.at, word, icon: p.phone ? "kitg-phone" : "kitg-cloud", cls: "kit-tile " + (p.phone ? "is-phone" : "is-uploaded"), isBtn: false, isLink: !!p.href, href: p.href,
      aria: "Photo, " + p.job + ", " + p.at + ". " + word + (p.href ? ". Open the photo" : ""),
    });
  }
  for (const g of photoGroups) g.n = g.tiles.length === 1 ? "1 photo" : g.tiles.length + " photos";

  const warrantiesAll = load("warranties").rows.map((r) => ({
    id: str(r.jobNumber), addr: orWord(r.address, NO_ADDRESS), done: r.startsOn ? dayText(str(r.startsOn) + "T12:00:00Z", now, "UTC") : UNKNOWN, reg: orWord(r.registrationNumber, "Not entered"),
    cb: UNKNOWN, href: r.canOpen ? jobHref(str(r.jobNumber)) : undefined, callback: noop, years: r.laborYears,
  }));
  const warrantiesShown = warrantiesAll.filter((w) => hit([w.id, w.addr, w.done, w.reg]));

  const canRestoreRetired = mayRetire(viewer.role);
  const archiveAll = load("archive").rows.map((r) => ({
    id: str(r.jobNumber), href: hrefOf(idOf(r)), addr: orWord(r.address, NO_ADDRESS), customer: str(r.customer), why: orWord(REASON_LABEL[str(r.reason)] ?? humanize(str(r.reason)), UNKNOWN),
    who: NOT_ON_FILE, on: dayText(str(r.retiredAt), now, tz), until: UNKNOWN, canRestore: canRestoreRetired,
    restore: (e: unknown) => act.openReason?.("restore-retired", str(r.jobNumber), e), del: (e: unknown) => act.openReason?.("delete", str(r.jobNumber), e), purge: noop,
  }));
  const archiveShown = archiveAll.filter((a) => hit([a.id, a.addr, a.why, a.on, a.customer]));

  const deletedAll = owner
    ? load("deleted").rows.map((r) => ({
        id: str(r.jobNumber), what: orWord(r.what, UNKNOWN), who: orWord(r.deletedBy), on: dayText(str(r.deletedAt), now, tz), until: dayText(str(r.restorableUntil), now, tz),
        restore: (e: unknown) => act.openReason?.("restore-deleted", str(r.jobNumber), e), purge: (e: unknown) => act.openPurge?.(str(r.jobNumber), e),
      }))
    : [];
  const deletedShown = deletedAll.filter((d) => hit([d.id, d.what, d.on]));

  const lists: Record<TabKey, { all: number; shown: number }> = {
    jobs: { all: jobsAll.length, shown: jobsShown.length },
    customers: { all: customersAll.length, shown: customersShown.length },
    properties: { all: propertiesAll.length, shown: propertiesShown.length },
    documents: { all: docsAll.length, shown: docsShown.length },
    photos: { all: photosAll.length, shown: photosShown.length },
    warranties: { all: warrantiesAll.length, shown: warrantiesShown.length },
    archive: { all: archiveAll.length, shown: archiveShown.length },
    deleted: { all: deletedAll.length, shown: deletedShown.length },
  };

  // ---- the open tab
  const state = load(cur).state;
  const ready = state === "ready";
  const { all: total, shown } = lists[cur];
  const pFiltOn = !!(ui.pJob || ui.pStage || ui.pState);
  const filtOn = !!(ui.step || ui.src || ui.who || ui.year);
  const narrowed = !!q || (cur === "jobs" && filtOn) || (cur === "photos" && pFiltOn);
  const noun0 = row0[2];
  const noun = total === 1 ? noun0.replace(/ies\b/, "y").replace(/(job|customer|document|photo|record)s\b/, "$1") : noun0;
  const what = noun0;
  const count = !ready
    ? ""
    : cur === "deleted" && oldOn
      ? oldCount(shown, days)
      : narrowed
        ? `${shown} of ${total} ${noun}` + (q ? (shown === 1 ? " matches “" : " match “") + q + "”" : " shown")
        : `${total} ${noun}`;
  const emptyText = cur === "deleted" && oldOn ? oldNone(days) : total === 0 && !narrowed ? (cur === "archive" ? "Nothing retired." : cur === "deleted" ? "Nothing deleted." : "Nothing on file yet.") : "Nothing matches. Check the spelling or try the address.";
  const tabHref = (t: TabKey) => hashOf(t, ui.q ?? "", ui.src ?? "");

  const sel = (k: keyof IndexUi) => (e: { target?: { value?: string } }) => act.patch?.({ [k]: e?.target?.value ?? "" } as Partial<IndexUi>);
  const clearJobFilters = () => act.patch?.({ step: "", src: "", who: "", year: "" });

  // ---- chips: the labor warranty and the record retention settings (the design's setting chips)
  const warrantySet = warrantiesAll.some((w) => w.years !== null && w.years !== undefined);
  const chip = (name: string, who: string, isSet: boolean) => {
    const word = isSet ? "set" : "unknown";
    return {
      word, name, id: "", hasId: false, who, label: `${word} · ${name} · ${who}`, cls: "kit-chip sv-f" + (isSet ? " is-set" : ""),
      aria: `${name}, ${word}. ${who.replace(/^./, (c) => c.toUpperCase())} sets it. Open the setting`, open: () => input.openSetting?.(),
    };
  };

  // ---- delete for good (P-125): the dialog reads the job typed, and the refusal as the server worded it
  const df = ui.df ?? null;
  const dfRow = df ? deletedAll.find((d) => d.id === df.id) : undefined;
  const pgDf = df
    ? {
        id: df.id, blocked: !!df.blocked, free: !df.blocked, why: df.blocked, what: dfRow ? `${df.id} · ${dfRow.what}` : df.id,
        bad: df.err ? "true" : "false", off: !online || df.busy, label: df.busy ? "Deleting…" : "Delete for good",
      }
    : { id: "", blocked: false, free: false, why: "", what: "", bad: "false", off: true, label: "Delete for good" };

  // ---- export (P-124): this list as CSV, or everything on file (the Settings page holds that one)
  const ex = ui.ex ?? { pick: "csv" as const, out: null, busy: false, file: "", err: "" };
  const pgEx = {
    form: !ex.out, done: !!ex.out, lines: (ex.out ?? []).map((t) => ({ t })), file: ex.file, off: !online || ex.busy, popup: ex.pick === "all" ? "dialog" : null,
    label: ex.busy ? "Exporting…" : ex.pick === "all" ? "Continue…" : "Export",
    opts: [
      ["csv", "This list as CSV", `${row0[1]}, the whole list as the server holds it`],
      ["all", "Everything on file", "Records and photos, in parts if large"],
    ].map(([k, label, sub]) => ({ label, sub, pressed: ex.pick === k ? "true" : "false", pick: () => act.exPick?.(k as "csv" | "all") })),
  };

  // ---- the duplicates rail (Owner): the same name on two customer records
  const dups = input.dups ?? [];
  // The pair just merged is still in the customers read until it is read again: it is not offered again. The rail's Undo shows when no other pair is
  // left (the toast carries Undo otherwise).
  const dupLive = dups.find((d) => !(ui.notDup ?? []).includes(d.key) && d.key !== ui.merged?.key);
  // A customers read that has not arrived or failed draws no rail: "no possible duplicates" is only said when the read answered.
  const dupOk = input.dupState === "ready";
  const pgDup = {
    open: dupOk && !!dupLive, merged: !!ui.merged && !(dupOk && dupLive), none: dupOk && !ui.merged && !dupLive, why: dupLive?.why ?? "",
    recs: (dupLive?.recs ?? []).map((d) => ({ ...d })), mergedText: ui.merged?.text ?? "",
  };

  const pn = { ready, loading: state === "loading", unavailable: state === "unavailable" };
  const out: Bag = {
    ...Object.fromEntries(Object.entries(input.office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k))),
    shPageOk: true, shPageDenied: false, shPermTitle: "", shPermText: "", shPermLink: "", shPermHref: "",
    shp: { ...(input.office?.shp ?? {}) }, shScrim: input.office?.shScrim ?? noop, shCloseBtn: input.office?.shCloseBtn ?? noop,
    pgOwner: owner, pgOffline: !online, pgTab: cur, pgTabWord: what, pgQ: ui.q ?? "", pgQOn: !!q, pgNextP: "",
    pgQIn: (e: { target?: { value?: string } }) => act.q?.(e?.target?.value ?? ""),
    pgQClear: () => act.q?.(""),
    pgTabs: tabs.map((t) => {
      const l = load(t);
      const n = l.state !== "ready" ? "" : q ? lists[t].shown : lists[t].all;
      return { label: TAB_LIST.find((x) => x[0] === t)![1], n, cur: t === cur ? "page" : null, href: tabHref(t) };
    }),
    pgSecTitle: row0[1], pgIs: { [cur]: true }, pgAny: shown > 0, pgNone: ready && shown === 0, pgNoneText: emptyText, pgNoneAct: narrowed && !(cur === "deleted" && oldOn),
    pgOldP: oldOn ? "true" : "false", pgOldTog: () => act.patch?.({ old: !ui.old }),
    pgClearAll: () => act.patch?.({ q: "", step: "", src: "", who: "", year: "", pJob: "", pStage: "", pState: "" }),
    pgCount: count,
    pgDateLine: (now ? dateLine(now, tz) + " · " : "") + "Everything on file",
    pgAsOfText: "As of " + clockOf(input.fetchedAt ?? null, tz),
    pgArchiveNote: archiveNote(days), pgDeletedNote: deletedNote(days), pgOldLabel: oldLabel(days),
    pgReady: pn.ready, pgFirst: false, pgLoading: pn.loading, pgUnavailable: pn.unavailable, pgAsOf: !online, pgRetry: act.retry ?? noop, pgFirstText: "", pgWhat: what,
    pgUnavailText: what.charAt(0).toUpperCase() + what.slice(1) + " cannot be shown right now. That is not the same as none.",
    // Jobs
    pgJobFilters: true, pgStep: ui.step ?? "", pgSrc: ui.src ?? "", pgWho: ui.who ?? "", pgYear: ui.year ?? "",
    pgStepOpts: opt("All steps", uniq(jobsAll.map((r) => r.step))), pgSrcOpts: opt("All sources", uniq(jobsAll.map((r) => r.source))),
    pgWhoOpts: opt("Everyone", uniq(jobsAll.map((r) => r.who))), pgYearOpts: opt("All years", uniq(jobsAll.map((r) => r.year)).sort().reverse()),
    pgStepIn: sel("step"), pgSrcIn: sel("src"), pgWhoIn: sel("who"), pgYearIn: sel("year"),
    // No source says which jobs run a legal clock or are complete but unpaid, and no source lists leads not yet filed: those parts draw nothing.
    pgChips: [], pgFiltOn: filtOn, pgFiltClear: clearJobFilters,
    pgJobsShow: jobsShown.length > 0, pgLeadsShow: false, pgJCols: jobCols, pgJRows: jobsShown, pgLRows: [],
    pgAmtCol: !gc && !load("jobs").amountsWithheld, pgCanFile: false,
    pgSortCap: ui.sort ? ", sorted by " + jobCols.find((_c, i) => ["id", "addr", "customer", "step", "who", "last"][i] === ui.sort!.k)?.label + (ui.sort.dir > 0 ? ", ascending" : ", descending") : "",
    pgCRows: customersShown, pgPRows: propertiesShown, pgDRows: docsShown, pgFpCol: !gc,
    // Photos
    pgPJob: ui.pJob ?? "", pgPStage: ui.pStage ?? "", pgPState: ui.pState ?? "", pgPJobIn: sel("pJob"), pgPStageIn: sel("pStage"), pgPStateIn: sel("pState"),
    pgPJobOpts: opt("All jobs", uniq(photosAll.map((p) => p.job))), pgPStageOpts: opt("All stages", uniq(photosAll.map((p) => p.stage))),
    pgPStateOpts: opt("All states", [["phone", "Not backed up yet"], ["uploaded", "Uploaded"]]),
    pgPFiltOn: pFiltOn, pgPFiltClear: () => act.patch?.({ pJob: "", pStage: "", pState: "" }), pgPhGroups: photoGroups,
    // Warranties, archive, deleted
    pgWRows: warrantiesShown, pgARows: archiveShown, pgArchActs: archiveAll.some((a) => a.canRestore) || owner, pgXRows: deletedShown,
    kitChips: { WARRANTY: chip("Labor warranty years", "Carson", warrantySet), RETJOBS: chip("Record retention (jobs)", "counsel", false) },
    // The duplicates rail
    pgDup,
    pgDupCompare: (e?: unknown) => dupLive && act.dupCompare?.(dupLive, e),
    pgDupNot: () => dupLive && act.dupNot?.(dupLive),
    pgDupUndo: () => act.dupUndo?.(),
    // Delete for good
    pgDf, pgDfT: df?.typed ?? "", pgDfErr: df?.err ?? "", pgDfIn: (e: { target?: { value?: string } }) => act.purgeType?.(e?.target?.value ?? ""), pgDfGo: () => act.purgeGo?.(),
    // Export
    pgExOpen: (e: unknown) => act.exOpen?.(e), pgEx, pgExGo: () => act.exGo?.(),
  };
  if (ui.reason) Object.assign(out, reasonBag(ui.reason, act));
  const cmpPair = ui.cmp ? dups.find((d) => d.key === ui.cmp!.key) : undefined;
  if (ui.cmp && cmpPair) Object.assign(out, mergeBag(cmpPair, ui.cmp, owner, online, act));
  return out;
}

/** The three parts of the board that have no live meaning (no source for them), found by place, never by label: in Español the words walk rewrites every label. */
export function indexUndrawn(viewer: Pick<Viewer, "seat">, tab: TabKey): string[] {
  const sel: string[] = [];
  const sec = `.pg-sec[data-s="${tab}"]`;
  // Customers: the phone and the contact consent have no source here (no role reads a phone on the Index).
  if (tab === "customers") sel.push(`${sec} table tr > :nth-child(2)`, `${sec} table tr > :nth-child(4)`);
  // Warranties: the callbacks and "Create a callback…" have no source or sheet; Archive: Delete for good needs a deleted job (it lives on the Deleted tab): the Owner always has Restore, Delete and Delete for good, in that order.
  if (tab === "warranties") sel.push(`${sec} table tr > :nth-child(6)`, `${sec} table tr > :nth-child(7)`);
  if (tab === "archive" && viewer.seat === "owner") sel.push(`${sec} td .pg-acts > button:nth-child(3)`);
  if (tab === "properties") sel.push(`${sec} table tr > :nth-child(3)`);
  return sel;
}
