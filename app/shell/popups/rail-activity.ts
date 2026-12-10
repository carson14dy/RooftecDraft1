// The rail's Activity (P-13) and Website (P-14) mini popups and the rail's badges (A23), from the same engine answers the Tools page
// reads (GET /api/tools/activity, /website, /badges; app/pages/tools/client.ts), read by ../rail-activity.ts. Pure: the values come from the answers.
// A row's words come from its code and params through the Tools page's own word table (app/pages/tools/values.ts), never the server's
// English; an amount is drawn only from amountCents, which only payment.read holders receive. Reply and Done have no engine: Reply is not
// drawn (canReply false) and Done is left undrawn by place (live.css). "View job" shows only for a row with a job. An unread feed is never
// drawn as "Nothing new." ("unknown is not zero"), and a failed read keeps the last good answer, marked stale.
import type { Bag } from "../../ui/runtime";
import type { ActivityAnswer, ActivityRow, WebsiteAnswer } from "../../pages/tools/values";
import { say, stampOf } from "../../pages/tools/values";
import { initials } from "../../lib/viewer";
import type { ShellCounts } from "../bag";

/** One read: nothing yet, an answer (stale when a refresh failed), or never readable. */
export interface RailRead<T> {
  state: "loading" | "ready" | "unavailable";
  data: T | null;
  stale: boolean;
}
export const NO_RAIL_READ: RailRead<never> = { state: "loading", data: null, stale: false };
export type RailActivityState = RailRead<ActivityAnswer>;
export type RailWebsiteState = RailRead<WebsiteAnswer>;

/** An answer held with the person it was read for: another person, or View as another, never sees it. */
export interface RailHeld<T> {
  who: string;
  state: RailRead<T>;
}
export function noHeld<T>(): RailHeld<T> {
  return { who: "", state: NO_RAIL_READ };
}

/** What is held after a read for `who`: the new answer, else the last good one (stale), else "unavailable". */
export function afterRead<T>(held: RailHeld<T>, who: string, data: T | null): RailHeld<T> {
  if (data) return { who, state: { state: "ready", data, stale: false } };
  if (held.who === who && held.state.state === "ready") return { who, state: { ...held.state, stale: true } };
  return { who, state: { state: "unavailable", data: null, stale: false } };
}

/** Offline there is no read: nothing held is "unavailable", not "Loading" for good. */
export function whenNoRead<T>(state: RailRead<T>, offline: boolean): RailRead<T> {
  return offline && state.state === "loading" ? { state: "unavailable", data: null, stale: false } : state;
}

const NEUTRAL = "#8A97A6";
const PERSON_AVATAR = "background:#E7EEF7;color:#1F3A5F";
const MONEY_AVATAR = "background:#E7F6EC;color:#0B6B33";
const noop = () => undefined;

/** The design's filter chips this feed can serve: the first page's rows by their kind. No Mentions: no engine behind it. */
const ACT_CHIPS = [["all", "All", null], ["cust", "Customers", "cust"], ["team", "Team", "team"]] as const;

export interface RailActivityInput {
  state: RailActivityState;
  /** The chip picked (live.ts `actFilter`); one that is not offered is All. */
  filter: string;
  onFilter: (k: string) => void;
  /** The browser's zone is never read: the company's comes with the answer. */
  fallbackZone: string;
}

const rowOf = (r: ActivityRow, today: string, zone: string): Bag => {
  const title = say(r.code, r.params, today, zone, r.kind === "money" ? r.amountCents : undefined);
  const money = r.kind === "money" && r.amountCents !== undefined;
  return {
    cls: "",
    ini: money ? "$" : r.actorName ? initials(r.actorName) : "·",
    icos: money ? MONEY_AVATAR : PERSON_AVATAR,
    title,
    text: r.actorName ?? "",
    who: r.actorName ?? "",
    c: NEUTRAL,
    job: r.jobNumber ?? "",
    jobId: r.jobNumber ?? "",
    when: stampOf(r.at, today, zone),
    // The quick actions open only for a row with a job: View job is the one with an address. Reply and Done have no engine.
    open: !!r.projectId,
    canReply: false,
    reply: noop,
    done: noop,
    href: r.projectId ? "/projects/" + r.projectId : "",
    custHref: "",
    custName: "",
    replying: false,
    sent: false,
  };
};

/** The keys P-13 reads. */
export function railActivityValues(i: RailActivityInput): Bag {
  const a = i.state.state === "ready" ? i.state.data : null;
  const picked = ACT_CHIPS.some(([k]) => k === i.filter) ? i.filter : "all";
  const kindOf = (k: string) => ACT_CHIPS.find(([c]) => c === k)?.[2] ?? null;
  const pageRows = (k: string) => (a ? a.rows.filter((r) => kindOf(k) === null || r.kind === kindOf(k)) : []);
  // A chip that empties the first page while an older page waits cannot say "none": the page's rows are shown under All, not "Nothing new."
  const older = !!a && a.nextBefore !== null && a.nextBefore !== undefined;
  const chosen = picked !== "all" && older && pageRows(picked).length === 0 ? "all" : picked;
  const rows = pageRows(chosen);
  return {
    shActFilters: ACT_CHIPS.map(([k, label]) => ({ label, on: chosen === k ? "true" : "false", pick: () => i.onFilter(k) })),
    shActs: a ? rows.map((r) => rowOf(r, a.today, a.timeZone || i.fallbackZone)) : [],
    // "Nothing new." only for a feed that was read and holds nothing, with no older page waiting.
    shActNone: !!a && rows.length === 0 && (a.nextBefore === null || a.nextBefore === undefined),
  };
}

/** The keys P-14 reads: the first-use text for a read that landed. The site switcher and the figures stay undrawn (question 17). */
export function railWebsiteValues(state: RailWebsiteState): Bag {
  return { shSiteNone: state.state === "ready" && !!state.data, shSiteSome: false, shKpis: [] };
}

/** The rail's badges, as GET /api/tools/badges answers them. */
export interface RailBadges {
  bookings: number;
  siteRequests: number;
}
const count = (x: unknown): x is number => typeof x === "number" && Number.isInteger(x) && x >= 0;
/** The answer if it is the contract's, else null (a bad answer is a failed read). */
export function parseBadges(x: unknown): RailBadges | null {
  const o = x as { bookings?: unknown; siteRequests?: unknown } | null;
  return o && count(o.bookings) && count(o.siteRequests) ? { bookings: o.bookings, siteRequests: o.siteRequests } : null;
}
const badgeListeners = new Set<() => void>();
/** The rail's badge hook asks to be told when a page changed what the badges count (a booking accepted or declined). Returns the way to stop. */
export function onBadgesRefresh(fn: () => void): () => void {
  badgeListeners.add(fn);
  return () => {
    badgeListeners.delete(fn);
  };
}
/** Tell the rail to read its badges again (no timer: a page calls this after the change it made). */
export function refreshBadges(): void {
  for (const fn of [...badgeListeners]) fn();
}
/** The counts with the badges' two numbers in. No read (or a failed one) leaves the counts as they were; drafts stay as they are (0). */
export function mergeBadges(c: ShellCounts, b: RailBadges | null | undefined): ShellCounts {
  return b ? { ...c, bookings: b.bookings, siteRequests: b.siteRequests } : c;
}
