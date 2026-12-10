// The rail's Calendar mini popup (P-10), from the same calendar feed the Tools page reads (A22, app/pages/tools/client.ts, read by
// ../rail-cal.ts). Pure: the rows come from the feed's answer. The week, today and the times are the feed's: `today` and
// `timeZone` are the company's, and the browser clock is never read. Each row links to the Tools Calendar. No amount is drawn: a
// legal or money date is an all-day row with its words and job number only. An unread feed is never drawn as an empty day
// ("unknown is not zero"), and a company with nothing yet gets the first-use words.
import type { Bag } from "../../ui/runtime";
import type { CalChip, CalEvent, CalFeed } from "../../pages/tools/values";
import { CHIP_WORD, clockText, zoneName } from "../../pages/tools/values";

export interface RailCalState {
  state: "loading" | "ready" | "unavailable";
  feed: CalFeed | null;
  /** A refresh failed and the last good feed is kept: what is shown may be out of date. */
  stale: boolean;
}
/** Nothing read yet: the popup shows no day, no row and no "Nothing scheduled". */
export const NO_RAIL_CAL: RailCalState = { state: "loading", feed: null, stale: false };

/** The feed held with the person it was read for: another person, or View as another, never sees it. */
export interface RailCalHeld {
  who: string;
  state: RailCalState;
}
export const NO_CAL_HELD: RailCalHeld = { who: "", state: NO_RAIL_CAL };

/** What the popup holds after a read for `who`: the new feed, else the last good one (stale), else "unavailable". */
export function afterCalRead(held: RailCalHeld, who: string, feed: CalFeed | null): RailCalHeld {
  if (feed) return { who, state: { state: "ready", feed, stale: false } };
  if (held.who === who && held.state.state === "ready") return { who, state: { ...held.state, stale: true } };
  return { who, state: { state: "unavailable", feed: null, stale: false } };
}

/** A person opens the popup again: the feed held is what was read before, so it is marked out of date until the new read lands. */
export function onReopen(held: RailCalHeld, who: string): RailCalHeld {
  return held.who === who && held.state.state === "ready" && !held.state.stale ? { who, state: { ...held.state, stale: true } } : held;
}

/** What the popup shows when no read can be made (offline) or none has landed: the held feed, else "unavailable", never "Loading" for good. */
export function whenNoRead(state: RailCalState, offline: boolean): RailCalState {
  return offline && state.state === "loading" ? { state: "unavailable", feed: null, stale: false } : state;
}

export const CAL_LINK = "/tools/cal";
const NEUTRAL = "#8A97A6";
const KIND: Record<string, string> = {
  install: "Install", delivery: "Delivery", closeout: "Closeout walk", inspection: "Roof inspection", office: "Office", visit: "First visit",
  estimate_review: "Estimate review",
};
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const isDay = (s: string | undefined): s is string => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (iso: string) => Math.floor(Date.parse(iso + "T00:00:00Z") / 86_400_000);
const addDays = (iso: string, n: number) => new Date((num(iso) + n) * 86_400_000).toISOString().slice(0, 10);
const dow = (iso: string) => (((num(iso) + 4) % 7) + 7) % 7;
const dateWord = (iso: string) => MONTH[Number(iso.slice(5, 7)) - 1] + " " + Number(iso.slice(8, 10));

export interface RailCalInput {
  state: RailCalState;
  /** The picked day's index in the feed's week, Sunday 0 to Saturday 6; null is today and the days after it. */
  calDay: number | null;
  onDay: (n: number) => void;
}

/** One row of the list, with the day it belongs to and its sort time. */
interface Row {
  /** An event (counted) or a legal or money date (not an event). */
  kind: "event" | "chip";
  day: string;
  at: string;
  time: string;
  title: string;
  sub: string;
}

const eventRow = (e: CalEvent, day: string, showDay: boolean): Row => {
  const title = e.source === "calendar" ? e.title : (KIND[e.kind] ?? "Office") + (e.jobNumber ? " " + e.jobNumber : "");
  const sub = [showDay ? WEEKDAY[dow(day)]!.slice(0, 3) + " " + dateWord(day) : "", e.state === "tentative" ? "Tentative" : "", e.addressLine ?? ""].filter(Boolean).join(" · ");
  return { kind: "event", day, at: e.startTime ?? "99:99", time: e.startTime ? clockText(e.startTime) : "All day", title, sub };
};
const chipRow = (c: CalChip, day: string, showDay: boolean): Row => ({
  kind: "chip", day, at: "99:99", time: "All day", title: (CHIP_WORD[c.kind] ?? "Deadline") + (c.jobNumber ? " · " + c.jobNumber : ""),
  sub: showDay ? WEEKDAY[dow(day)]!.slice(0, 3) + " " + dateWord(day) : "",
});

/** The keys P-10 reads. */
export function railCalValues(i: RailCalInput): Bag {
  const { state } = i;
  const feed = state.state === "ready" ? state.feed : null;
  const from = feed && isDay(feed.from) ? feed.from : "";
  const today = feed && isDay(feed.today) ? feed.today : "";
  const days = from ? Array.from({ length: 7 }, (_, n) => addDays(from, n)) : [];
  const todayAt = days.indexOf(today);
  const pickedDay = i.calDay != null && i.calDay >= 0 && i.calDay < 7 ? i.calDay : null;
  const strip = days.map((d, n) => {
    const isToday = d === today;
    return {
      w: WEEKDAY[dow(d)]![0],
      n: String(Number(d.slice(8, 10))),
      on: (pickedDay ?? todayAt) === n ? "true" : "false",
      cls: isToday ? " is-today" : "",
      label: WEEKDAY[dow(d)] + ", " + dateWord(d) + (isToday ? ", today" : ""),
      pick: () => i.onDay(n),
    };
  });

  let head = "";
  let rows: Row[] = [];
  if (feed && days.length) {
    const live = feed.events.filter((e) => e.state !== "cancelled");
    if (pickedDay != null) {
      const d = days[pickedDay]!;
      head = (d === today ? "Today · " : "") + WEEKDAY[dow(d)] + ", " + dateWord(d);
      rows = [
        ...live.filter((e) => e.startsOn <= d && e.endsOn >= d).map((e) => eventRow(e, d, false)),
        ...feed.chips.filter((c) => c.day === d).map((c) => chipRow(c, d, false)),
      ];
    } else if (today) {
      // Today and the days after it in the week: a running event counts on today.
      head = "Today · " + WEEKDAY[dow(today)] + ", " + dateWord(today);
      rows = [
        ...live.filter((e) => e.endsOn >= today).map((e) => { const d = e.startsOn > today ? e.startsOn : today; return eventRow(e, d, d !== today); }),
        ...feed.chips.filter((c) => isDay(c.day) && c.day >= today).map((c) => chipRow(c, c.day!, c.day !== today)),
      ];
    }
    rows.sort((a, b) => (a.day + a.at).localeCompare(b.day + b.at));
  }
  const events = feed ? rows.filter((r) => r.kind === "event").length : 0;
  const first = !!feed && !feed.hasAny;
  const count =
    state.state === "loading" ? "Loading the calendar…"
    : state.state === "unavailable" ? "The calendar cannot be shown right now. That is not the same as none."
    : first ? "No appointments yet."
    : state.stale ? "The calendar could not be refreshed. What is shown may be out of date."
    : events === 0 ? ""
    : (events === 1 ? "1 event · Times are " : events + " events · Times are ") + zoneName(feed!.timeZone);

  return {
    shCalDays: strip,
    shCalHead: head,
    shCalCount: count,
    // "Nothing scheduled." only for a feed that was read and holds nothing for the day.
    shCalNone: !!feed && !first && rows.length === 0,
    shCalItems: rows.map((r) => ({ time: r.time, title: r.title, sub: r.sub, c: NEUTRAL, href: CAL_LINK })),
    shBookShow: false,
  };
}
