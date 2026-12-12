// Reports (A48b): the values the generated Reports board's Page(v) and PageAfter(v) read, built from the server's own answers
// (GET /home/paperwork, /receivables/by-job, /receivables/unpaid-by-age, /margin/by-job, /timers/by-job and GET /me/access `may.reports`).
// A pure builder: no request, no hook, no DOM, no clock (`today` comes in). The route fetches the data and supplies the actions; the sample build
// keeps drawing from app/ui/legacy/Reports.logic.ts, and nothing here reads that file's sample rows. Key names and item shapes follow its pageVals
// (copied here, not imported); tests/unit/reports-parity.test.ts keeps them from drifting.
//
// Money comes as a Maybe: cents as a string, or null with a reason. Unknown is drawn "unknown", never $0 (invariant 6); nothing is added up here
// except the counts of the unpaid-by-age buckets. A company total (the receivables total row) is drawn only from `outstandingTotal` in the answer,
// which the server leaves out while the revenue switch is off.
//
// Parts with no source (door counts, the paperwork fix log, the baseline, review results, the other W1 measures) are off and draw no sample
// rows (the W8 counts, A48b follow-up: leads by source, quotes accepted of approved and retired jobs by reason, draw from /api/counts/*, Owner and Admin only): the tabs do not list Canvass, and every part the markup draws unconditionally is found by its place (REPORTS_UNDRAWN), never by label.
import { formatDollars } from "@rooftec/domain";

import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";

export type Sec = "dates" | "receivables" | "margin" | "quality" | "exports";
/** The tabs, in the design's order; its Canvass (door counts) has no source and is not listed. */
export const SECS: ReadonlyArray<readonly [Sec, string]> = [
  ["dates", "Paperwork dates"], ["receivables", "Receivables by job"], ["margin", "Margin by job"], ["quality", "Speed and quality"], ["exports", "Exports"],
];
/** The section a hash names ("#receivables", or "#quality&fig=x"); anything else, Canvass included, is the first. */
export function secFromHash(hash: string): Sec {
  const first = hash.replace(/^#/, "").split("&")[0];
  return SECS.find((s) => s[0] === first)?.[0] ?? "dates";
}

/** The person's level on the Reports area, as GET /api/me/access answers it (may.reports). */
export type Level = "loading" | "unavailable" | "none" | "read" | "full";
/** A read: running, failed, refused (403) or the answer. */
export type Load<T> = { state: "loading" } | { state: "unavailable" } | { state: "denied" } | { state: "ready"; data: T };
export const LOADING = { state: "loading" } as const;

export interface Maybe { known: boolean; cents: string | null; reason?: string }
export interface PaperworkRow { kind: string; jobId: string; jobNumber: string; label: string; dueAt: string | null; dueDay: string | null; unknownReason?: string; href: string }
export interface PaperworkBody { rows: PaperworkRow[] }
export interface ReceivablesBody { jobs: Array<{ jobId: string; jobNumber: string; receivable: Maybe }>; outstandingTotal?: Maybe }
export interface AgesBody { buckets: Array<{ key: string; label: string; count: number }> }
export interface MarginBody { jobs: Array<{ jobId: string; jobNumber: string; contract: Maybe; direct: Maybe; excise: Maybe; overhead: Maybe; margin: Maybe }> }
export type Timer = { recorded: true; minutes: number } | { recorded: false; label: string };
export interface TimersBody { rows: Array<{ jobId: string; jobNumber: string; firstContact: Timer; arrivalToApproval: Timer }> }

/** GET /api/counts/sources: every lead source in the server's fixed order (`leads` every project received; `jobs` is not drawn: the markup has no place for it). */
export interface SourcesBody { all: { leads: number; jobs: number }; rows: Array<{ source: string; name: string; leads: number; jobs: number }> }
export interface QuoteCountRow { name: string; approved: number; accepted: number; share: string }
/** GET /api/counts/quotes: by person (the server's order), by lead source, and the All row (its own name). */
export interface QuotesBody { all: QuoteCountRow; byPerson: QuoteCountRow[]; bySource: Array<QuoteCountRow & { source: string }> }
/** GET /api/counts/retired: every reason but "completed", in the server's order. */
export interface RetiredBody { all: { count: number }; rows: Array<{ reason: string; name: string; count: number }> }

export interface ReportsUi {
  /** The dates filter: only what ends in the next 7 days. */
  soon?: boolean;
  /** The figure whose "how it is counted" is open. */
  fig?: string;
}
export interface ReportsActions {
  datesAll?(): void;
  datesSoon?(): void;
  retry?(): void;
  openFig?(id: string, e?: unknown): void;
  /** The "Export for the CPA…" button: takes the person to the From and To days. */
  cpa?(): void;
  /** The "Export records and photos…" button: the records export. */
  records?(): void;
}
export interface ReportsInput {
  viewer: Viewer;
  level: Level;
  sec: Sec;
  /** The company's local day, YYYY-MM-DD. */
  today: string;
  paperwork: Load<PaperworkBody>;
  receivables: Load<ReceivablesBody>;
  ages: Load<AgesBody>;
  margin: Load<MarginBody>;
  timers: Load<TimersBody>;
  /** The three W8 count reads (the full level only); absent is still out. */
  sources?: Load<SourcesBody>;
  quotes?: Load<QuotesBody>;
  retired?: Load<RetiredBody>;
  ui?: ReportsUi;
  actions?: ReportsActions;
  /** The shell's own values (sh* keys, kitAnch, $link). Anything missing takes a safe default. */
  office?: Bag;
}

const noop = () => {};
const UNKNOWN = "unknown";

/** Cents as "$1,234.50" ("-$3.00"), "unknown" or "unknown: <reason>" when they are not known. Never 0 for an unknown. */
export function moneyText(m: Maybe | null | undefined): string {
  if (!m || !m.known || m.cents === null) return m?.reason ? `${UNKNOWN}: ${m.reason}` : UNKNOWN;
  const c = BigInt(m.cents);
  const [whole = "0", frac = "00"] = formatDollars(c < 0n ? -c : c).split(".");
  return `${c < 0n ? "-" : ""}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac.padEnd(2, "0")}`;
}

const countText = (n: number) => (n === 0 ? "none" : n === 1 ? "1 invoice" : `${n} invoices`);

const parts = (at: Date, timeZone: string, o: Intl.DateTimeFormatOptions) => new Map(new Intl.DateTimeFormat("en-US", { timeZone, ...o }).formatToParts(at).map((x) => [x.type, x.value]));
const time = (at: Date, tz: string) => { const t = parts(at, tz, { hour: "numeric", minute: "2-digit", hour12: true }); return `${t.get("hour")}:${t.get("minute")} ${(t.get("dayPeriod") ?? "").toLowerCase()}`; };
const dayWords = (at: Date, tz: string) => { const d = parts(at, tz, { weekday: "short", month: "short", day: "numeric" }); return `${d.get("weekday")} ${d.get("month")} ${d.get("day")}`; };
const dayText = (day: string) => dayWords(new Date(`${day}T12:00:00Z`), "UTC");
const valid = (iso: string | null | undefined) => (iso && !Number.isNaN(new Date(iso).getTime()) ? new Date(iso) : null);

/** One paperwork row's date as a person reads it: an instant with its time, a day alone, or "unknown: <reason>". */
export function whenText(r: PaperworkRow, tz: string): string {
  const at = valid(r.dueAt);
  if (r.kind === "ftc" && r.dueDay) return `${dayText(r.dueDay)}, 11:59 pm`;
  if (at) return `${dayWords(at, tz)}, ${time(at, tz)}`;
  if (r.dueDay) return dayText(r.dueDay);
  return r.unknownReason ? `${UNKNOWN}: ${r.unknownReason}` : UNKNOWN;
}
/** The card each paperwork date opens: the clocks and the hold are the Agreement's, a refund and the lien the Payments', a quote's valid-until the Quote's. */
const SOURCE_LABEL: Record<string, string> = { sd_signing: "Agreement", ftc: "Agreement", hold: "Agreement", refund: "Payments", lien: "Payments", valid_until: "Quote" };

/** A day (YYYY-MM-DD) plus n days. */
function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The median of whole minutes, to one decimal; null for none. */
export function medianOf(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1, v = s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
  return Number.isInteger(v) ? v : Number(v.toFixed(1));
}

/** The header and body cells of the board's section table at these column places (the section's own table, not the sub-table under it). */
const columns = (sec: string, places: readonly number[]): string[] => places.flatMap((n) => ["th", "td"].map((t) => `[data-s="${sec}"] > .pg-tw .sv-t ${t}:nth-child(${n})`));

/**
 * Parts the Reports board draws unconditionally that have no live meaning, found by their place in the pinned markup and never by their label:
 * in Español the word walk (app/shell/words.ts) rewrites every label. tests/unit/reports-values.test.ts checks each against the pinned markup.
 * `data-s` names the board's own section; it is a place, not a word.
 */
export const REPORTS_UNDRAWN = [
  // The header's date line ("Saturday, November 14 · 10:12 am Central · Built from stored events") and its period and CSV buttons (no period, no source).
  ".pg-hd > .pg-hdt > p",
  ".pg-hd > .pg-hda",
  // The dates section's explanation names a popup this page does not open.
  '[data-s="dates"] > p.kit-p',
  // Receivables: only the Outstanding column has a source (a job's receivable); the other columns, and the total row's, are not drawn.
  ...columns("receivables", [2, 3, 4, 5, 6, 8]),
  // Margin: one realized margin per job (contract, direct cost, margin); the design's materials, labor and approved-margin columns are not drawn.
  '[data-s="margin"] > p.kit-p',
  ...columns("margin", [3, 4, 5, 6]),
  // Speed and quality: the baseline line and its three sheets; the three W8 parts (sources, accepted of approved, retired by reason) are the section's
  // 4th to 6th children and draw, the three after them (the fix log, coverage, draft against measured) have no source yet. The sources part's own sentence
  // names a sample count ("12 Opportunity Leads") and is not drawn.
  '[data-s="quality"] .pg-qbar',
  '[data-s="quality"] > .pg-sub2:nth-child(7)',
  '[data-s="quality"] > .pg-sub2:nth-child(8)',
  '[data-s="quality"] > .pg-sub2:nth-child(9)',
  '[data-s="sources"] > p.kit-p',
  // The Sales block's own sentences (their first replies have no source): only its heading is used, to say "Owner only."
  ".pg-mine > p.kit-p",
  ".pg-mine > ul.pg-log",
  // Exports: the CPA row's sentence (it says "cash or accrual"; the export is a cash ledger), the Activity record row and the list of exports.
  '[data-s="exports"] .pg-exl > li:nth-child(1) .pg-tag',
  '[data-s="exports"] .pg-exl > li:nth-child(3)',
  '[data-s="exports"] > h3.kit-h3',
] as const;

/** The three W8 parts, by the board's own section name: their table and sentence are hidden (never drawn as 0) while the part's read is out, failed or refused. */
export const COUNT_PARTS = [
  { key: "sources", name: "Leads by source", hide: ['[data-s="sources"] > .pg-tw'] },
  { key: "quotes", name: "Quotes accepted of quotes approved", hide: ['[data-s="accepted"] > .pg-tw', '[data-s="accepted"] > p.kit-p'] },
  { key: "retired", name: "Retired jobs by reason", hide: ['[data-s="retired"] > .pg-tw'] },
] as const;
export type CountKey = (typeof COUNT_PARTS)[number]["key"];

const countLoad = (i: ReportsInput, key: CountKey): Load<unknown> => i[key] ?? LOADING;
/** The selectors of the count parts whose table must not draw now: every part whose read is not an answer. */
export function countHidden(i: ReportsInput): string[] {
  return COUNT_PARTS.flatMap((p) => (countLoad(i, p.key).state === "ready" ? [] : [...p.hide]));
}
export const PART_DOWN = "{1} cannot be shown right now. That is not the same as none.";
export const PART_OWNER = "Only the Owner or an Admin reads {1}.";
/** One line per count part whose read is out, failed or refused (403), under the Speed and quality section; a failed read is never drawn as none. */
export type PartLine = NonNullable<Status> & { part: string };
export function countStatuses(i: ReportsInput): PartLine[] {
  if (i.level !== "full" || i.sec !== "quality" || i.timers.state !== "ready") return [];
  return COUNT_PARTS.flatMap((p): PartLine[] => {
    const l = countLoad(i, p.key);
    if (l.state === "ready") return [];
    if (l.state === "loading") return [{ part: p.name, kind: "loading" as const, text: LOADING_LINE, retry: false }];
    if (l.state === "denied") return [{ part: p.name, kind: "denied" as const, text: PART_OWNER.replace("{1}", p.name), retry: false }];
    return [{ part: p.name, kind: "unavailable" as const, text: PART_DOWN.replace("{1}", p.name), retry: true }];
  });
}
/** Names the server words itself (not a person's name): the By person rows with these are not user text. */
export const SELLER_WORDS: readonly string[] = ["No seller recorded", "Unnamed member"];
/** For each By person row, in order: true when the name is a person's own (user text, left as typed in Español). */
export function personRows(q: Load<QuotesBody> | undefined): boolean[] {
  return q?.state === "ready" ? q.data.byPerson.map((r) => !SELLER_WORDS.includes(r.name)) : [];
}
/** The Index list of the jobs from one source: the Index reads #tab=jobs&source=<what its Source column holds> (the stored source; "other" holds typed text, so it has none). */
export const sourceHref = (source: string): string | undefined => (source === "other" ? undefined : `/index#tab=jobs&source=${encodeURIComponent(source)}`);

/** The shell's own keys with safe defaults, then whatever the office layout passes. */
function shellKeys(office: Bag | undefined, popId: string | null | undefined): Bag {
  return {
    shPageOk: true, shPageDenied: false, shPermTitle: "", shPermText: "", shPermLink: "", shPermHref: "",
    shx: {}, shOpen: {}, shp: { PGFIG: popId === "PG-FIG" }, kitAnch: "", shMenuKey: noop, shCloseBtn: noop, shScrim: noop,
    ...Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k))),
  };
}

/** The part's state as the page words it, for the section named: what the status line says. null: nothing to say (the section draws). */
export type Status = { kind: "loading" | "unavailable" | "denied"; text: string; retry: boolean } | null;
export const LOADING_LINE = "Loading the figures…";
export const DOWN_LINE = "The figures cannot be shown right now. That is not the same as none.";
export const OWNER_ONLY = "Owner only.";
export const AGES_DOWN_LINE = "The unpaid invoices by age cannot be shown right now. That is not the same as none.";
export const DENIED_TITLE = "Reports are for the Owner.";
export const DENIED_TEXT = "Your own work is on the Dashboard.";
export const DENIED_LINK = "Back to the Dashboard";

/** The words this page's own export parts and messages say (the page's text, with a row in each word file: tests/unit/reports-values.test.ts). */
export const LINES = {
  offline: "Exporting needs a connection. Nothing was saved.",
  cpaOff: "Company totals are off for your role. The Owner or an Admin turns them on in Settings.",
  cpaDone: "The CPA export was downloaded.",
  cpaDays: "Choose both days, From and To.",
  cpaOrder: "From is on or before To.",
  cpaFailed: "The export could not be made. Try again.",
  listDone: "The list was downloaded.",
  listFailed: "The list could not be exported. Try again.",
  recordsFailed: "The export could not be planned. Try again.",
  recordsParts: "The export comes in {1} parts; part 1 is downloading.",
  cpaH: "Export for the CPA",
  cpaNote: "Every payment and credit memo dated in the days you choose, one row each, as a cash ledger. Excise is unknown until the CPA sets the excise factor, so no excise line is included.",
  from: "From",
  to: "To",
  csv: "Export CSV",
  lists: "Lists as CSV",
  listAria: "Export the {1} list as CSV",
  retry: "Retry",
} as const;

/** The lists the Index offers as CSV (server/index-lists.ts TABS), with the name each is drawn under. */
export const LIST_TABS = [["jobs", "Jobs"], ["properties", "Properties"], ["documents", "Documents"], ["photos", "Photos"], ["archive", "Archive"], ["deleted", "Deleted"]] as const;
export const LIST_NAMES: readonly string[] = LIST_TABS.map((t) => t[1]);

const readOf = (i: ReportsInput): Load<unknown> => {
  switch (i.sec) {
    case "dates": return i.paperwork;
    case "receivables": return i.receivables;
    case "margin": return i.margin;
    case "quality": return i.timers;
    default: return { state: "ready", data: null };
  }
};

/** The line under the section while its data is out, failed, refused or (receivables) its second read failed. A failed read is never drawn as none. */
export function statusOf(i: ReportsInput): Status {
  if (i.level === "loading") return { kind: "loading", text: LOADING_LINE, retry: false };
  if (i.level === "unavailable") return { kind: "unavailable", text: DOWN_LINE, retry: true };
  if (i.level === "none") return null;
  // A person with Reports Read (the Sales board) sees the dates; every other section says "Owner only." in its own place.
  if (i.level === "read" && i.sec !== "dates") return null;
  const r = readOf(i);
  if (r.state === "loading") return { kind: "loading", text: LOADING_LINE, retry: false };
  if (r.state === "unavailable") return { kind: "unavailable", text: DOWN_LINE, retry: true };
  if (r.state === "denied") return i.sec === "dates" ? { kind: "denied", text: OWNER_ONLY, retry: false } : null;
  if (i.sec === "receivables") {
    // A second read that failed or was refused (403) while by-job answered is said in words, never drawn as no unpaid invoices.
    if (i.ages.state === "unavailable" || i.ages.state === "denied") return { kind: "unavailable", text: AGES_DOWN_LINE, retry: true };
    if (i.ages.state === "loading") return { kind: "loading", text: LOADING_LINE, retry: false };
  }
  return null;
}

export function reportsValues(i: ReportsInput): Bag {
  const ui = i.ui ?? {};
  const act = i.actions ?? {};
  const tz = i.viewer.timeZone ?? "America/Chicago";
  const full = i.level === "full";
  const read = i.level === "read";
  const sec = i.sec;
  const r = readOf(i);
  // The one section on show is "Owner only." when the person's level is not Full, or its own route refused (403). Dates are the Sales board's.
  const ownerOnly = sec !== "dates" && (!full || r.state === "denied");
  // The Owner's content of the section on show draws only once its read answered; until then, or after a failure, the heading and the status line stand alone.
  const drawn = full && r.state === "ready";
  const denied = i.level === "none";
  const is = Object.fromEntries(SECS.map((s) => [s[0], s[0] === sec]));

  // ---- Paperwork dates: every running or coming date, soonest first, as /home/paperwork sends them
  const dated = i.paperwork.state === "ready" ? i.paperwork.data.rows : [];
  const horizon = addDays(i.today, 7);
  const soon = (d: PaperworkRow) => d.dueDay !== null && d.dueDay >= i.today && d.dueDay <= horizon;
  const shown = (ui.soon ? dated.filter(soon) : dated).map((d) => {
    const when = whenText(d, tz);
    return { job: d.jobNumber, what: d.label, when, soon: soon(d), src: d.href, srcLabel: SOURCE_LABEL[d.kind] ?? "Agreement", isBtn: false, isText: when !== "", hasChip: false, chip: {}, open: undefined };
  });
  const datesReady = sec === "dates" && i.paperwork.state === "ready" && (full || read);

  // ---- Receivables by job: a job's receivable (its unpaid balance), and the company total only when the answer carries it
  const rec = i.receivables.state === "ready" ? i.receivables.data : null;
  const recRows = (rec?.jobs ?? []).map((j) => ({
    id: j.jobNumber, addr: "", href: `/projects/${encodeURIComponent(j.jobId)}/payments`,
    contract: "", invoiced: "", collected: "", pending: "", held: "", outstanding: moneyText(j.receivable), left: "",
  }));
  const total = rec?.outstandingTotal;
  const recTot = total ? [{ label: "All jobs", contract: "", invoiced: "", collected: "", pending: "", held: "", outstanding: moneyText(total), left: "" }] : [];

  // ---- Unpaid invoices by age: counts only (the answer holds no dollars and no names); the total row is the sum of the buckets' counts
  const bk = i.ages.state === "ready" ? i.ages.data.buckets : null;
  const ageCount = (n: number) => countText(n);
  const buckets = bk ? [0, 1, 2, 3].map((n) => bk[n]?.count ?? 0) : [];
  const ageAny = !!bk && buckets.some((n) => n > 0);
  const ageTot = bk && ageAny ? [{ label: "All jobs", b1: ageCount(buckets[0]!), b2: ageCount(buckets[1]!), b3: ageCount(buckets[2]!), b4: ageCount(buckets[3]!) }] : [];

  // ---- Margin by job: the contract and the realized margin (unknown with its reason); the direct cost beside it. No company total.
  const mar = i.margin.state === "ready" ? i.margin.data.jobs : [];
  const marRows = mar.map((j) => ({
    id: j.jobNumber, addr: `Direct cost ${moneyText(j.direct)} · Margin ${moneyText(j.margin)}`, href: `/projects/${encodeURIComponent(j.jobId)}`,
    contract: moneyText(j.contract), mat: "", matNote: "", labor: "", laborNote: "", matKnown: false, matChip: false,
  }));

  // ---- Speed and quality: the two timers, from stored events; the median of the recorded ones, never 0 for one not recorded
  const trows = i.timers.state === "ready" ? i.timers.data.rows : [];
  const mins = (pick: (r: TimersBody["rows"][number]) => Timer) => trows.map(pick).flatMap((t) => (t.recorded ? [t.minutes] : []));
  const fc = mins((r) => r.firstContact), ap = mins((r) => r.arrivalToApproval);
  const fcMed = medianOf(fc), apMed = medianOf(ap);
  const NO = "unknown: no events yet";
  const figs = [
    {
      id: "first-contact", group: "Speed to lead", figure: "Median inquiry to first contact", how: "median of the jobs with both times stored",
      pass: "shown, not graded; red over 30", value: fcMed === null ? NO : `${fcMed} min (${fc.length} ${fc.length === 1 ? "lead" : "leads"})${fcMed > 30 ? ", over 30" : ""}`, grade: "free" as const,
      evText: fc.length ? `${fc.length} of ${trows.length} jobs` : "none",
    },
    {
      id: "arrival-pdf", group: "Quote", figure: "Arrival on site to approved document", how: "“Mark arrived” to approval", pass: "at or below the baseline",
      value: apMed === null ? NO : `${apMed} min (${ap.length} ${ap.length === 1 ? "quote" : "quotes"})`, grade: "unknown" as const,
      evText: ap.length ? `${ap.length} of ${trows.length} jobs` : "none",
    },
  ];
  const figRow = (f: (typeof figs)[number]) => ({
    ...f, pass: f.grade === "free" ? f.pass.replace(/^shown, not graded;?\s*/, "") : f.pass, gradeCls: "pg-grade is-" + (f.grade === "free" ? "free" : "unk"), grade: f.grade === "free" ? "shown, not graded" : "unknown",
    isMet: false, isNot: false, isUnk: f.grade === "unknown", isFree: f.grade === "free", chip: false,
    aria: `${f.figure}: ${f.value}. Open how it is counted`, open: (e: unknown) => act.openFig?.(f.id, e),
  });
  const groups: Array<{ name: string; rows: ReturnType<typeof figRow>[] }> = [];
  for (const f of figs) {
    let g = groups.find((x) => x.name === f.group);
    if (!g) groups.push((g = { name: f.group, rows: [] }));
    g.rows.push(figRow(f));
  }
  const fd = figs.find((f) => f.id === ui.fig);
  const fdRow = fd ? figRow(fd) : null;

  // ---- the W8 counts (full level, Speed and quality, each part once its own read answered): counts and the server's words only, in the server's order
  const wl = full && sec === "quality";
  const srcs = wl && i.sources?.state === "ready" ? i.sources.data : null;
  const qts = wl && i.quotes?.state === "ready" ? i.quotes.data : null;
  const ret = wl && i.retired?.state === "ready" ? i.retired.data : null;
  const accRow = (r: QuoteCountRow) => ({ name: r.name, appr: String(r.approved), acc: String(r.accepted), share: r.share });
  const pgSources = (srcs?.rows ?? []).map((r) => {
    const href = sourceHref(r.source);
    return { name: r.name, n: String(r.leads), href, aria: href ? (r.leads === 1 ? `${r.name}, 1 lead. Open the jobs from this source` : `${r.name}, ${r.leads} leads. Open the jobs from this source`) : undefined };
  });

  const out: Bag = {
    ...shellKeys(i.office, ui.fig ? "PG-FIG" : null),
    ...(denied ? { shPageOk: false, shPageDenied: true, shPermTitle: DENIED_TITLE, shPermText: DENIED_TEXT, shPermLink: DENIED_LINK, shPermHref: "/" } : {}),
    // Until the person's level is known (or when it cannot be read) nothing of the board is drawn but the status line.
    ...(i.level === "loading" || i.level === "unavailable" ? { shPageOk: false } : {}),
    pgOwner: drawn && sec !== "dates", pgSales: ownerOnly && sec === "quality", pgDeny: ownerOnly && sec !== "quality", pgIs: is,
    pgAsOf: false, pgOffline: false, pgRetry: act.retry ?? noop, pgPeriodLabel: "All time",
    pgTabs: SECS.map((s) => ({ label: s[1], href: "#" + s[0], cur: s[0] === sec ? "page" : null })),
    pgPeriodOpen: noop, pgPeriods: [], pgCsvHold: true, pgCsvOff: false, pgCsvLabel: "", pgCsv: noop,
    // Dates
    pgDates: datesReady ? shown : [], pgDAll: ui.soon ? "false" : "true", pgDSoon: ui.soon ? "true" : "false",
    pgDatesAny: datesReady && shown.length > 0, pgDatesNone: datesReady && shown.length === 0,
    pgDatesAll: act.datesAll ?? noop, pgDatesSoon: act.datesSoon ?? noop,
    // Receivables
    pgRec: drawn ? recRows : [], pgRecTot: drawn ? recTot : [], pgRecOff: drawn && sec === "receivables" && !total,
    pgAge: [], pgAgeTot: drawn ? ageTot : [], pgAgeAny: drawn && ageAny, pgAgeNone: drawn && !!bk && !ageAny,
    // Margin
    pgMar: drawn ? marRows : [], kitChips: {},
    // Speed and quality: the figures and the empty first-use table the design draws before any event; neither the baseline nor the sources are used
    pgQReady: drawn && sec === "quality", pgQFirst: false, pgQLoading: false, pgQUnavailable: false, pgFigGroups: groups, pgFigFirst: [],
    pgFd: fdRow ? { figure: fdRow.figure, how: fdRow.how, pass: fdRow.pass, value: fdRow.value, grade: fdRow.grade, ev: [], hasEv: false, noEv: true } : { figure: "", how: "", pass: "", value: "", grade: "", ev: [], hasEv: false, noEv: true },
    pgBaseLine: "", pgBaseLabel: "", pgFixOpen: noop, pgBaseOpen: noop, pgRevOpen: noop, pgSources, pgSourcesN: srcs ? String(srcs.all.leads) : "0",
    pgAcc: qts ? [{ name: "By person", rows: qts.byPerson.map(accRow) }, { name: "By lead source", rows: qts.bySource.map(accRow) }] : [], pgAccAll: qts ? accRow(qts.all) : {},
    pgRet: (ret?.rows ?? []).map((r) => ({ r: r.name, n: String(r.count) })), pgRetN: ret ? String(ret.all.count) : "0",
    pgFixRows: [], pgCov: [], pgDraft: [],
    pgMine: { title: OWNER_ONLY, rows: [] },
    // Exports
    pgCpaOpen: act.cpa ?? noop, pgRecordsOpen: act.records ?? noop, pgActHold: true, pgActLabel: "", pgActExport: noop, pgExpRows: [], pgExpAny: false, pgExpNone: false,
    pgStaleReload: noop, pgF: {}, pgIn: {}, pgErr: {}, pgBad: {}, pgMsg: "", pgHold: true, pgSaveLabel: "", pgCpaLabel: "", pgCpaGo: noop, pgCpaPeriods: [], pgBases: [],
    pgFixJobs: [], pgFixDocs: [], pgNoDocs: true, pgDocPrompt: "", pgFixSave: noop, pgBaseFields: [], pgBaseSave: noop, pgRevFigs: [], pgResults: [], pgRevSave: noop,
  };
  return out;
}
