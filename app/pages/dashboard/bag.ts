// The Dashboard's page bag (A25a): every value the generated screen (app/ui/generated/Artboard-brj7.tsx, Page and PageAfter) reads.
// Pure: no I/O, no design logic, no sample data. The pipeline strip, Projects and Opportunity leads come from /api/home/*; every other
// card shows the design's own first-use or empty state until A25b and A26 give it data. Shapes and wording follow the design logic
// (once app/ui/legacy/Artboard-brj7.logic.ts, now the sample board's app/sample/dashboard-design.ts, pageVals), copied here and not imported.
import { STEP_LABELS, type Step } from "@rooftec/domain";

import type { Bag } from "../../ui/runtime";
import type { GroupCount, LeadsBody, PipelineBody, ProductivityBody, ProjectsBody } from "../../../server/dashboard-cards";
import type { CalendarFeedBody } from "../../../server/tools/calendar";
import type { ApprovalsBody } from "../../../server/approvals";
import type { PaperworkBody } from "../../../server/paperwork-dates";
import { approvalsKeys, bannerKeys, paperworkKeys } from "./paperwork";
import { productivityKeys } from "./productivity";
import { scheduleKeys, type SchedView } from "./schedule";

/** A card's data: still loading, cannot be read (error), refused (403), or the API's answer. */
export type CardData<T> = "loading" | "unavailable" | "denied" | T;

export interface DashInput {
  pipeline: CardData<PipelineBody>;
  projects: CardData<ProjectsBody>;
  leads: CardData<LeadsBody>;
  /** A25b: the Calendar feed for the week and the productivity counts. Missing: still loading. */
  schedule?: CardData<CalendarFeedBody>;
  productivity?: CardData<ProductivityBody>;
  /** A26: what waits on the person (approvals, drafts) and the running legal and money dates. Missing: still loading. */
  approvals?: CardData<ApprovalsBody>;
  paperwork?: CardData<PaperworkBody>;
  /** The schedule's day or week view and the day picked in the strip (YYYY-MM-DD; null is today), with what changes them. */
  view?: SchedView;
  selDay?: string | null;
  onView?: (v: SchedView) => void;
  onDay?: (iso: string, index: number) => void;
  /** The moment to read the clock at; null before the page has mounted, when every time-dependent text is empty (server and first client render must match). */
  now: Date | null;
  /** The company's IANA time zone (company.time_zone, which A19's business hours read, carried on the viewer). Missing or unreadable: America/Chicago. */
  timeZone?: string;
  /** The shell's own values (sh* keys: popups, menus, the page's role check). Anything missing takes a safe default. */
  office?: Bag;
}

const noop = () => {};
/** An unknown or not-yet-known count: a dash, never a zero (invariant 6). */
const NONE = "–";

const PANEL_BASE = { ready: false, first: false, loading: false, unavailable: false, offline: false, retry: noop, firstText: "", actText: "", canAct: false, act: null as null, loadText: "", unText: "" };

/** The shell's own keys with safe defaults, then whatever the office layout passes. */
function shellKeys(office: Bag | undefined): Bag {
  return {
    shPageOk: true, shPageDenied: false, shPermTitle: "", shPermText: "", shPermLink: "", shPermHref: "",
    shx: {}, shOpen: {}, shp: {}, kitAnch: "",
    shBoardLabel: "Closing", shBoardOpen: noop, shPeriodLabel: "Current month", shPeriodOpen: noop, shScrim: noop, shCloseBtn: noop,
    ...Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k))),
  };
}

const DEFAULT_ZONE = "America/Chicago";
const validZone = (z: string | undefined) => { try { if (!z) return DEFAULT_ZONE; new Intl.DateTimeFormat("en-US", { timeZone: z }); return z; } catch { return DEFAULT_ZONE; } };
/**
 * "Last worked", in the design's words (its sample rows read "Today" and "Fri"): today as "Today", the last six days as the weekday,
 * anything older as the plain date ("Nov 12", with the year when it is not this one). In the company's time zone (Central when none is given). A time that cannot be read is "".
 */
export function whenText(iso: string | undefined, now: Date, zone?: string): string {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return "";
  const f = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-US", { timeZone: validZone(zone), ...o });
  const day = (d: Date) => f(d, { year: "numeric", month: "numeric", day: "numeric" });
  if (day(at) === day(now)) return "Today";
  const days = (now.getTime() - at.getTime()) / 86_400_000;
  if (days >= 0 && days < 6) return f(at, { weekday: "short" });
  return f(at, { month: "short", day: "numeric", ...(f(at, { year: "numeric" }) === f(now, { year: "numeric" }) ? {} : { year: "numeric" }) });
}

const partsOf = (now: Date, timeZone: string, o: Intl.DateTimeFormatOptions) => new Map(new Intl.DateTimeFormat("en-US", { timeZone, ...o }).formatToParts(now).map((x) => [x.type, x.value]));

/** The company's zone as a person says it ("Central": the zone's long name with no "Standard" or "Daylight"). */
export function zoneName(now: Date, zone?: string): string {
  return (partsOf(now, validZone(zone), { timeZoneName: "long" }).get("timeZoneName") ?? "").replace(/ (Standard|Daylight) Time$/, "");
}

/** The design's date line: "Saturday, November 14 · 10:12 am Central" (the zone's plain name, with no "Standard" or "Daylight"). */
export function dateLine(now: Date, zone?: string): string {
  const tz = validZone(zone);
  const d = partsOf(now, tz, { weekday: "long", month: "long", day: "numeric" });
  const t = partsOf(now, tz, { hour: "numeric", minute: "2-digit", hour12: true });
  const name = zoneName(now, zone);
  return `${d.get("weekday")}, ${d.get("month")} ${d.get("day")} · ${t.get("hour")}:${t.get("minute")} ${(t.get("dayPeriod") ?? "").toLowerCase()} ${name}`.trimEnd();
}

const monthName = (i: number, style: "short" | "long") => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: style }).format(new Date(Date.UTC(2001, ((i % 12) + 12) % 12, 15)));

/** This month so far and last month, in the company's zone: the one source of every period, month and week wording on the page. */
function periodOf(now: Date, zone?: string) {
  const tz = validZone(zone);
  const p = partsOf(now, tz, { year: "numeric", month: "numeric", day: "numeric", weekday: "short" });
  const m = Number(p.get("month"));
  const day = Number(p.get("day"));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.get("weekday") ?? "");
  return { tz, m, day, year: Number(p.get("year")), weekday, short: monthName(m - 1, "short"), long: monthName(m - 1, "long"), lastLong: monthName(m - 2, "long") };
}

/** Today in the company's zone as YYYY-MM-DD, and the week holding it, Sunday to Saturday (the week the design's strip and the rail's calendar show). */
export function todayIso(now: Date, zone?: string): string {
  const q = periodOf(now, zone);
  return new Date(Date.UTC(q.year, q.m - 1, q.day)).toISOString().slice(0, 10);
}
export function weekDays(now: Date, zone?: string): string[] {
  const q = periodOf(now, zone);
  return [0, 1, 2, 3, 4, 5, 6].map((i) => new Date(Date.UTC(q.year, q.m - 1, q.day - q.weekday + i)).toISOString().slice(0, 10));
}
/** The company-local time as hours (10:12 is 10.2). */
export function hourNow(now: Date, zone?: string): number {
  const t = partsOf(now, validZone(zone), { hour: "numeric", minute: "2-digit", hour12: false });
  return (Number(t.get("hour")) % 24) + Number(t.get("minute")) / 60;
}

/** The Productivity period: this month so far against all of last month ("Dec 1–9 vs all of November"). */
export function prodPeriod(now: Date, zone?: string): string {
  const q = periodOf(now, zone);
  return `${q.short} 1–${q.day} vs all of ${q.lastLong}`;
}

/** The same period for the stats list's label ("Work done, December 1 to 9, against all of November"): it names what prodPeriod shows. */
export function statsAria(now: Date, zone?: string): string {
  const q = periodOf(now, zone);
  return `Work done, ${q.long} 1 to ${q.day}, against all of ${q.lastLong}`;
}

/** The calendar week (Sunday to Saturday) holding today ("Week of Dec 6 to Dec 12. The bold date is the day shown."). */
export function weekAria(now: Date, zone?: string): string {
  const q = periodOf(now, zone);
  const edge = (plus: number) => { const d = new Date(Date.UTC(q.year, q.m - 1, q.day - q.weekday + plus)); return `${monthName(d.getUTCMonth(), "short")} ${d.getUTCDate()}`; };
  return `Week of ${edge(0)} to ${edge(6)}. The bold date is the day shown.`;
}

/** The clock time without am or pm ("10:12"), as the design's "Now" marker shows it. */
export function nowTime(now: Date, zone?: string): string {
  const t = partsOf(now, validZone(zone), { hour: "numeric", minute: "2-digit", hour12: true });
  return `${t.get("hour")}:${t.get("minute")}`;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
const andList = (a: string[]) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
const label = (s: string) => STEP_LABELS[s as Step] ?? s;

/** One group of the strip (legacy pgTops): the jobs in its steps now. `up` (entered this period) is A17's log, not read here. */
function topOf(g: GroupCount | { key: string; label: string; now: number | string; steps: Array<{ step: string; jobs: number | string }> }, note: string): Bag {
  const kids = g.steps.map((s) => ({ name: label(s.step), now: s.jobs, showN: g.steps.length > 1 }));
  const known = typeof g.now === "number";
  const n = (step: string) => Number(g.steps.find((s) => s.step === step)?.jobs ?? 0);
  // The Closeout group reads as one line: "Closeout 8 · 1 closing, 2 paid, 5 following up".
  const strip = known && g.key === "closeout" ? `Closeout ${g.now} · ${n("closeout")} closing, ${n("paid")} paid, ${n("follow-up")} following up` : null;
  const multi = kids.length > 1;
  const what = strip ?? (known
    ? `${andList(kids.map((k) => k.name))}: ${g.now} ${plural(g.now as number, "job", "jobs")} now${multi ? ` (${kids.map((k) => `${k.name} ${k.now}`).join(", ")})` : ""}`
    : `${andList(kids.map((k) => k.name))}: ${note}`);
  return {
    slug: g.key, sym: g.key === "leads" ? "opportunity-leads" : g.key === "bids" ? "quote" : g.key, now: g.now, up: NONE, upStyle: "", cls: g.key === "lost-dead" ? "sv-p5x" : "",
    kids: strip ? [{ name: g.label, showN: false }, { name: strip.split(" · ")[1], showN: false }] : kids,
    aria: `${what}. Open in the Pipeline tab`, tip: "",
  };
}

function pipelineKeys(p: CardData<PipelineBody>): Bag {
  if (typeof p === "string") {
    const note = p === "loading" ? "loading" : "cannot be shown right now";
    // The design has no loading or unavailable state for the strip: the groups keep their places, with a dash for each count.
    const groups = (["leads", "bids", "agreement", "install", "closeout", "lost-dead"] as const).map((key) => ({
      key, label: key === "lost-dead" ? "Lost & Dead" : key[0]!.toUpperCase() + key.slice(1),
      now: NONE, steps: (key === "leads" ? ["opportunity-leads", "leads", "inspection"] : key === "bids" ? ["quote", "proposal"] : key === "install" ? ["materials", "install"] : key === "closeout" ? ["closeout", "paid", "follow-up"] : [key]).map((step) => ({ step, jobs: NONE })),
    }));
    return { pgTops: groups.map((g) => topOf(g, note)) };
  }
  return { pgTops: p.groups.map((g) => topOf(g, "")) };
}

function projectsKeys(p: CardData<ProjectsBody>, now: Date | null, zone?: string): Bag {
  const rows = typeof p === "string" ? [] : p.projects.map((j, i) => {
    const addr = j.address ? (j.unit ? `${j.address}, ${j.unit}` : j.address) : "";
    const cust = j.customer ?? "";
    const stage = label(j.step);
    // A job whose amounts are withheld shows its step, as the design does for a role with no amount; an unknown figure says "unknown".
    const money = j.amountsWithheld ? stage : j.contractWord ?? "unknown";
    const when = now ? whenText(j.lastWorkedAt, now, zone) : "";
    return {
      i, id: j.jobNumber, cust, addr, noAddr: !addr, when, go: `/projects/${j.id}`, blk: "", next: "", sid: j.step, stage, money, model: false, noModel: true, mid: j.jobNumber.replace(/^P-/, ""), alt: "",
      aria: `${j.jobNumber}${cust ? `, ${cust}` : ""}${addr ? `, ${addr}` : ", no address yet"}, ${stage}. ${money}.${when ? ` Last worked ${when}.` : ""}`,
    };
  });
  const ready = typeof p !== "string" && rows.length > 0;
  const first = typeof p !== "string" && rows.length === 0;
  const unavailable = p === "unavailable" || p === "denied";
  const pn = {
    ...PANEL_BASE, ready, first, loading: p === "loading", unavailable,
    firstText: first ? "No projects yet." : "", loadText: p === "loading" ? "Loading your projects…" : "",
    unText: unavailable ? "Your projects cannot be shown right now. That is not the same as none." : "",
  };
  return { pgProjPn: pn, pgProjects: rows, pgProjSub: ready ? `Your last ${rows.length}` : "Your projects", pgSortLabel: "Last worked", pgSortMsg: "", pgSortGo: noop };
}

function leadsKeys(l: CardData<LeadsBody>): Bag {
  const known = typeof l !== "string";
  return {
    // A person who may not create leads does not see the card (a 403 is the denied state).
    pgMapOn: l !== "denied",
    pgOppOpen: known ? l.opportunities : l === "unavailable" ? "unknown" : NONE,
    pgLeadsNow: known ? l.inLeads : l === "unavailable" ? "unknown" : NONE,
    kitMapShow: false, // the map itself is not on this page yet
    pgLegend: [], pgRefOn: false, pgRefNote: "",
  };
}

/**
 * Every v.* key Page and PageAfter read. Cards with no data yet take the design's own empty state (its first-use or empty panel), with no
 * zero standing in for an unknown and the revenue totals off.
 */
export function dashBag(input: DashInput): Bag {
  const { now, timeZone } = input;
  // Every text that reads the clock, in one place: empty until the page has a clock (null).
  const at = (f: (d: Date, z?: string) => string) => (now ? f(now, timeZone) : "");
  const day = at((d, z) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: validZone(z) }));
  return {
    ...shellKeys(input.office),
    ...pipelineKeys(input.pipeline),
    ...projectsKeys(input.projects, now, timeZone),
    ...leadsKeys(input.leads),
    // Schedule (A25b): the Calendar feed's rows; loading, unavailable and denied are the card's own states, never "Nothing scheduled".
    ...scheduleKeys({
      feed: input.schedule ?? "loading", days: now ? weekDays(now, timeZone) : [], today: now ? todayIso(now, timeZone) : "", nowHour: now ? hourNow(now, timeZone) : null,
      view: input.view ?? "day", selDay: input.selDay ?? null, onView: input.onView ?? noop, onDay: input.onDay ?? noop,
    }, day ? `${day}, by the hour.` : ""),
    pgOvOpen: false, pgOvText: "", pgOvAria: "", pgOvGo: noop,
    // Productivity (A25b): the six counts against last month; the report link and the revenue totals stay off (the totals switch is off).
    pgDateLine: at(dateLine), pgProdPeriod: at(prodPeriod), pgStatsAria: at(statsAria),
    pgWeekAria: at(weekAria), pgNowTime: at(nowTime), pgNowLabel: at((d, z) => `Now ${nowTime(d, z)}`), pgNowMark: at((d, z) => `Now ${nowTime(d, z)}`),
    pgRevHead: at((d, z) => `Company totals, ${periodOf(d, z).long}: `), pgBoardHead: at((d, z) => `Leaderboard, ${periodOf(d, z).long}`),
    // The clock banner (A26): the running SD or FTC clock that ends soonest, from the Paperwork dates.
    ...bannerKeys(input.paperwork, validZone(timeZone)),
    pgReportsOn: false, ...productivityKeys(input.productivity ?? "loading"),
    pgRevOn: false, pgRevHint: false, pgRevPlain: false, pgRevPaid: "", pgRevOwed: "", pgRevPaidAria: "", pgRevOwedAria: "",
    // Approvals and Paperwork dates (A26): the server's groups and rows; loading and unavailable are never "Nothing waits".
    ...approvalsKeys(input.approvals, now, validZone(timeZone)), ...paperworkKeys(input.paperwork, validZone(timeZone)),
    pgDatesSub: at((d, z) => `Soonest first · times are ${zoneName(d, z)}`),
    // Team Hub: no crew, board or chats.
    pgCrew: [], pgBoardCols: [], pgBoardRows: [], pgBoardCaption: "", pgChats: [], pgUnread: NONE,
    // The booking match dialog and the two map popovers are closed.
    pgPin: { id: "", stage: "", addr: "", dist: "", href: "" }, pgOpp: { title: "", text: "", wait: "", waitCls: "", canFile: false, canMatch: false },
    pgFileWeb: noop, pgMatchOpen: noop, pgMatchQ: "", pgMatchIn: noop, pgMatchRows: [], pgMatchNone: false, pgMatchOff: true, pgMatchLabel: "Match",
    pgMatchWhat: "", pgMatchBooking: "", pgMatchWhy: "Choose a job first.", pgMatchGo: noop, pgMatchLead: noop,
    kitPaperShow: false,
  };
}
