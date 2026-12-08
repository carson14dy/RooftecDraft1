/**
 * Business minutes between two instants (A19): the time a lead has waited, counting only the company's open hours in its own
 * time zone. Time outside the hours counts from the next opening. Pure: no I/O.
 */

/** One weekday's hours as local "HH:MM" times, or null when the company is closed that day. */
export type DayHours = { open: string; close: string } | null;
/** Index 0 is Sunday, as Date.getUTCDay(). */
export type WeekHours = readonly [DayHours, DayHours, DayHours, DayHours, DayHours, DayHours, DayHours];

const DAY = { open: "08:00", close: "17:00" };
/** Default reading, 2026-12-08, for Carson to overrule: Monday to Friday 08:00 to 17:00, closed on weekends (constants.md holds no hours line). */
export const DEFAULT_BUSINESS_HOURS: WeekHours = [null, DAY, DAY, DAY, DAY, DAY, null];

const MINUTE = 60_000;

const formats = new Map<string, Intl.DateTimeFormat>();
const formatOf = (timeZone: string) => {
  let f = formats.get(timeZone);
  if (!f) formats.set(timeZone, (f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" })));
  return f;
};

/** The zone's offset from UTC, in ms, at an instant. Throws on a zone Intl does not know. */
function offsetMs(at: number, timeZone: string): number {
  const p = Object.fromEntries(
    formatOf(timeZone)
      .formatToParts(new Date(at)).map((x) => [x.type, Number(x.value)]),
  );
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - Math.floor(at / 1000) * 1000;
}

/**
 * The instant of a local wall-clock time. Known limit: an opening that falls inside a spring-forward gap (a 02:30 open on the
 * change night) lands an hour off; ordinary 08:00 hours never meet it. Upgrade when a company sets hours in the small hours.
 */
function localToInstant(y: number, mo: number, d: number, minutes: number, timeZone: string): number {
  const wall = Date.UTC(y, mo, d, 0, minutes);
  let at = wall - offsetMs(wall, timeZone);
  at = wall - offsetMs(at, timeZone);
  return at;
}

const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Whole business minutes from `from` to `to` (0 when `to` is not after `from`). */
export function businessMinutesBetween(from: Date, to: Date, week: WeekHours, timeZone: string): number {
  if (!(to > from)) return 0;
  const local = (t: Date) => new Date(t.getTime() + offsetMs(t.getTime(), timeZone));
  const first = local(from);
  const last = local(to);
  let day = Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), first.getUTCDate());
  const lastDay = Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate());
  let ms = 0;
  for (; day <= lastDay; day += 86_400_000) {
    const d = new Date(day);
    const hours = week[d.getUTCDay()];
    if (!hours) continue;
    const open = localToInstant(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), minutesOf(hours.open), timeZone);
    const close = localToInstant(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), minutesOf(hours.close), timeZone);
    ms += Math.max(0, Math.min(close, to.getTime()) - Math.max(open, from.getTime()));
  }
  return Math.floor(ms / MINUTE);
}

/** True when `week` is seven days, each closed or an "HH:MM" open strictly before an "HH:MM" close. */
export function validWeekHours(week: unknown): week is WeekHours {
  const t = /^([01]\d|2[0-3]):[0-5]\d$/;
  return Array.isArray(week) && week.length === 7 && week.every((d) =>
    d === null || (d && typeof d.open === "string" && typeof d.close === "string" && t.test(d.open) && t.test(d.close) && d.open < d.close));
}
