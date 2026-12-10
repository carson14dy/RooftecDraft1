// The Dashboard's schedule card and week agenda (A25b): A22's Calendar feed (GET /api/tools/calendar) mapped to the design's rows.
// Pure: no I/O, no clock of its own (the bag gives it the week's days, today and the current hour). Days are YYYY-MM-DD strings throughout and
// are formatted in UTC, never through a zone (a plain date read as a time would slip a day). Times in the feed are already company-local HH:MM.
//
// Mapping (the A25b plan state, 2026-12-10):
//   - an entry with no start time is an all-day row, listed above the day's timed rows and never placed on the grid;
//   - the feed's clock chips are all-day rows on their day; `undated` is left off (the Calendar shows it);
//   - a multi-day entry is an all-day row on every day it spans ("Day 2 of 3");
//   - a cancelled or declined entry is not shown;
//   - the grid runs 8 am to 6 pm, widened to the day's earliest start and latest end, and for today to the current hour.
import { STEP_LABELS, type Step } from "@rooftec/domain";

import type { CalendarFeedBody, CalendarFeedChip, CalendarFeedEvent } from "../../../server/tools/calendar";
import type { Bag } from "../../ui/runtime";
import type { CardData } from "./bag";

export type SchedView = "day" | "week";

export interface ScheduleInput {
  feed: CardData<CalendarFeedBody>;
  /** The week's seven days, first day first (YYYY-MM-DD); empty before the page has a clock. */
  days: string[];
  today: string;
  /** The company-local time as hours (10.2 is 10:12); null before the page has a clock. */
  nowHour: number | null;
  view: SchedView;
  /** The day picked in the strip; null (or a day outside the week) is today. */
  selDay: string | null;
  onView: (v: SchedView) => void;
  onDay: (iso: string, index: number) => void;
}

const HOUR = 80;
const PAD = 10;
const HIDDEN = new Set(["cancelled", "declined"]);
const noop = () => {};
const PANEL_BASE = { ready: false, first: false, loading: false, unavailable: false, offline: false, retry: noop, firstText: "", actText: "", canAct: false, act: null as null, loadText: "", unText: "" };

const utc = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y!, m! - 1, d!)); };
const fmt = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(utc(iso));
const daysBetween = (a: string, b: string) => Math.round((utc(b).getTime() - utc(a).getTime()) / 86_400_000);

const hourOf = (hhmm: string): number => { const [h, m] = hhmm.split(":").map(Number); return h! + m! / 60; };
const ap = (h: number) => (Math.floor(h) % 24 < 12 ? " am" : " pm");
const clock = (h: number) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return `${hh % 12 || 12}:${mm < 10 ? "0" : ""}${mm}`; };
const tm = (h: number) => { const hh = Math.floor(h), mm = Math.round((h - hh) * 60); return `${hh % 12 || 12}${mm ? `:${mm < 10 ? "0" : ""}${mm}` : ""}`; };
const range = (a: number, b: number) => (ap(a) === ap(b) ? `${tm(a)}–${tm(b)}${ap(b)}` : `${tm(a)}${ap(a)} – ${tm(b)}${ap(b)}`);

/** What a feed kind is in the design's terms: the step whose badge it wears (null: the plain badge) and the word for it. */
function kindOf(kind: string): { step: Step | null; stage: string } {
  const steps: Record<string, Step> = { install: "install", delivery: "materials", closeout: "closeout", inspection: "inspection", estimate_review: "quote" };
  const step = steps[kind] ?? null;
  const words: Record<string, string> = { delivery: "Delivery", estimate_review: "Estimate review", visit: "Visit" };
  return { step, stage: step ? words[kind] ?? STEP_LABELS[step] : words[kind] ?? "Office" };
}
const chipStep = (c: CalendarFeedChip): Step => (c.kind === "hold" ? "materials" : c.category === "money" ? "paid" : "agreement");

interface Row { all: boolean; a: number; b: number; aid: string; sym: string; stage: string; title: string; sub: string; href: string }

const hrefOf = (projectId: string | null) => (projectId ? `/projects/${projectId}` : "/tools#tool-cal");

/** One day's rows from the feed, all-day first, then timed rows in time order. */
function rowsOf(iso: string, idx: number, feed: CalendarFeedBody): Row[] {
  const all: Row[] = [], timed: Row[] = [];
  for (const e of feed.events as CalendarFeedEvent[]) {
    if (HIDDEN.has(e.state) || iso < e.startsOn || iso > e.endsOn) continue;
    const { step, stage } = kindOf(e.kind);
    const multi = e.startsOn !== e.endsOn;
    const sub = [stage, e.state === "tentative" ? "Tentative" : "", multi ? `Day ${daysBetween(e.startsOn, iso) + 1} of ${daysBetween(e.startsOn, e.endsOn) + 1}` : ""].filter(Boolean).join(", ");
    const base = { aid: `ev-${e.source}-${e.id}-${idx}`, sym: `rts-${step ?? "none"}`, stage, title: e.title, sub, href: hrefOf(e.projectId) };
    if (!e.startTime || multi) { all.push({ ...base, all: true, a: -1, b: -1 }); continue; }
    const a = hourOf(e.startTime);
    const end = e.endTime ? hourOf(e.endTime) : a + 1;
    timed.push({ ...base, all: false, a, b: Math.min(24, end > a ? end : a + 1) });
  }
  for (const c of feed.chips) {
    if (c.day !== iso) continue;
    const step = chipStep(c);
    all.push({ all: true, a: -1, b: -1, aid: `chip-${c.sourceId}-${idx}`, sym: `rts-${step}`, stage: STEP_LABELS[step], title: `${c.jobNumber} ${c.label}`, sub: STEP_LABELS[step], href: hrefOf(c.projectId) });
  }
  return [...all, ...timed.sort((x, y) => x.a - y.a)];
}

const feedOk = (f: CardData<CalendarFeedBody>): f is CalendarFeedBody => typeof f !== "string" && Array.isArray(f.events) && Array.isArray(f.chips);

export function scheduleKeys(i: ScheduleInput, fallbackAria: string): Bag {
  const feed = i.feed;
  const ready = feedOk(feed) && i.days.length === 7;
  const bad = feed === "unavailable" || feed === "denied" || (typeof feed !== "string" && !feedOk(feed));
  const pn = {
    ...PANEL_BASE, ready, loading: !ready && !bad, unavailable: bad,
    loadText: !ready && !bad ? "Loading the schedule…" : "",
    unText: bad ? "The schedule cannot be shown right now. That is not the same as nothing scheduled." : "",
  };
  const week = i.view === "week";
  const base: Bag = {
    pgSchedPn: pn, pgStrip: [], pgDays: [], pgCalCls: week ? " is-week" : "", pgCalAria: fallbackAria,
    pgDayPressed: week ? "false" : "true", pgWeekPressed: week ? "true" : "false",
    pgShowDay: () => { if (i.view !== "day") i.onView("day"); }, pgShowWeek: () => { if (i.view !== "week") i.onView("week"); },
  };
  if (!ready) return base;

  const todayIdx = i.days.indexOf(i.today);
  const picked = i.days.indexOf(i.selDay ?? "");
  const sel = picked >= 0 ? picked : todayIdx >= 0 ? todayIdx : 0;
  const nowH = i.nowHour;

  const days = i.days.map((iso, idx) => {
    const today = idx === todayIdx;
    const head = `${fmt(iso, { weekday: "long" })}, ${fmt(iso, { month: "short", day: "numeric" })}`;
    const rows = rowsOf(iso, idx, feed);
    const timed = rows.filter((r) => !r.all), allDay = rows.filter((r) => r.all);
    let start = 8, end = 18;
    if (timed.length) { start = Math.min(start, Math.floor(Math.min(...timed.map((r) => r.a)))); end = Math.max(end, Math.ceil(Math.max(...timed.map((r) => r.b)))); }
    if (today && nowH !== null) { start = Math.min(start, Math.floor(nowH)); end = Math.max(end, Math.floor(nowH) + 1); }
    end = Math.min(24, end);
    const y = (h: number) => Math.round((h - start) * HOUR) + PAD;
    const hours = [];
    for (let h = start; h <= end; h++) hours.push({ top: `${y(h)}px`, half: `${HOUR / 2}px`, hb: h < end ? "1px solid #E3E8EE" : "0", t: `${h % 12 || 12}${h % 24 < 12 ? " am" : " pm"}` });
    const item = (r: Row): Bag => ({
      a: r.a, aid: r.aid, sym: r.sym, stage: r.stage, when: r.all ? "All day" : clock(r.a) + ap(r.a), title: r.title, sub: r.sub, href: r.href, isItem: true, agLink: true,
      isBtn: false, busy: false, onAct: null, ov: false, ovText: "", done: false, agCls: "",
      top: r.all ? "0px" : `${y(r.a) + 1}px`, h: r.all ? "0px" : `${Math.max(22, y(r.b) - y(r.a) - 2)}px`, isEv: !r.all, t: r.title, span: r.all ? "All day" : range(r.a, r.b),
    });
    const all = rows.map(item);
    const grid = all.filter((x) => x.isEv);
    const showNow = today && nowH !== null;
    // The agenda lists the day's rows in order; today's marker sits before the first timed row after the current time.
    const agenda: Bag[] = week ? all.slice() : all.filter((x) => !x.isEv);
    if (week && showNow) agenda.splice(all.filter((x) => (x.a as number) < nowH!).length, 0, { isNow: true });
    const n = all.length;
    return {
      idx, sid: `sv-day-${idx}`, head, today, banner: today, overdue: [] as Bag[], hasOverdue: false,
      items: showNow && !week ? [{ isNow: true }, ...grid] : grid, agenda, starts: timed.map((r) => r.a),
      selCls: idx === sel ? " is-sel" : "", marks: [] as Bag[], count: n ? `${n} ${n === 1 ? "item" : "items"}` : "", empty: !n,
      showGrid: !week && grid.length > 0, weekView: agenda.some((x) => x.isItem), hours, calH: `${y(end) + PAD}px`,
      nowTop: showNow ? `${y(nowH!)}px` : "0px", nowLine: showNow ? `${y(nowH!) - 1}px` : "0px", all,
    };
  });

  const first = i.days[0]!, last = i.days[6]!;
  return {
    ...base, pgSchedPn: pn,
    pgStrip: i.days.map((iso, idx) => ({
      w: fmt(iso, { weekday: "short" }), n: String(utc(iso).getUTCDate()), on: idx === sel ? "true" : "false", cls: idx === todayIdx ? " is-today" : "",
      label: `${days[idx]!.head}${idx === todayIdx ? ", today" : ""}. Show this day`, pick: () => i.onDay(iso, idx),
    })),
    pgDays: week ? days : [days[sel]!],
    pgCalAria: week
      ? `This week, ${fmt(first, { weekday: "long" })} ${fmt(first, { month: "short", day: "numeric" })} to ${fmt(last, { weekday: "long" })} ${fmt(last, { month: "short", day: "numeric" })}, as a list, one day after another.`
      : `${days[sel]!.head}${sel === todayIdx ? ", today" : ""}, by the hour.`,
  };
}
