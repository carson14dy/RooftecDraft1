// The Storms tab's storm tools in the draft (spec §5.4 S1, S2, S4; Carson 2026-11-28, decisions 2, 3 and 8 (a);
// 2026-11-29): the date picker, several storm days at once and the filter by storm. Pure: no DOM, no MapLibre. The board
// (draft/live-maps.ts) keeps the state; draft/storm-tools-view.ts draws the controls.
//
// Words: S1 to S4's are accepted (decision 3). Every other word here is Proposed (2026-11-29) and kept short; most
// reuse a pinned sentence with the day named or made plural.
import { distanceMetres } from "@rooftec/domain";

import type { BuildingPoints } from "../app/map/pack";
import {
  dayLabel, dayPassesSize, KIND_WORDS, NO_REPORT_STORED, noRadarEstimateFor, radarDaysMerge, radarSpot, radarSpotLine, reportSize, reportsShown, shortDay,
  type KindTiles, type RadarBands, type RadarDaysMerge, type RadarGridInput, type StormPoint,
} from "../app/map/storm-day";
import type { BoxArr, OutlookFC, SampleDay } from "./pack-load";

// ---- Words ----------------------------------------------------------------------------------------------------------

/** S1, S2 and S4 (accepted, decision 3). */
export const PICK_A_DATE = "Pick a date…";
export const PICK_SEVERAL = "Storm days on the map (pick several)";
export const ONLY_NEAR = "Only near the chosen storm days";
/** Pinned Canvass words: the tile group and its distances (Canvass.logic.ts). */
export const DISTANCE_FROM = "Distance from the reports";
export const KM_TILES = ["0.5 km", "1 km", "3 km"] as const;
export type KmTile = (typeof KM_TILES)[number];
export const kmOf = (t: string): number => ({ "0.5 km": 0.5, "1 km": 1, "3 km": 3 } as Record<string, number>)[t] ?? 1;
/** The calendar (Proposed). */
export const CAL_TITLE = "Pick a date";
export const CAL_CLOSE = "Close the calendar";
export const CAL_KEY = { reports: "Storm reports stored", radar: "Radar estimate only", on: "On the map", out: "Not in this filter" } as const;
/** The row titles' tag for a packed day (session words of 2026-11-28, now on every packed day). */
export const SAMPLE_TAG = " (sample day)";
/** Under the Period tiles while the tile would hide a packed day (Proposed): the tile is not applied to them. */
export const PERIOD_NOTE = "Period does not filter these sample days: each is listed under its own date.";
/** On the phone, beside "Pick a date…" while a day is on: the map is above the list, out of view (Proposed). */
export const SHOW_ON_MAP = "Show on the map";
/** The pinned row and box words (Maps.logic.ts), reused. */
export const ROW_ON = "On the map. Press again to take it off.";
export const ROW_OFF = "Put it on the map";
export const CAUTION = "A reason to look, not proof that any roof was damaged.";
/** S2's Map key and Storm key words (K5, accepted). */
export const RADAR_HIGHEST = "Radar hail estimate: the highest of the days shown, each spot marked with its day";

/** "A", "A and B", "A, B and C". */
export function joinWords(xs: readonly string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** The pinned "{day} is off the map.", for one day or several. */
export function offTheMap(labels: readonly string[]): string {
  return labels.length === 1 ? `${labels[0]} is off the map.` : `${joinWords(labels)} are off the map.`;
}

/** The pinned filter message (Maps.logic.ts pgFilter), for days the tiles took off while others stay. */
export function notInFilter(labels: readonly string[]): string {
  return labels.length === 1 ? `${labels[0]} is not in this filter, so it was taken off the map.` : `${joinWords(labels)} are not in this filter, so they were taken off the map.`;
}
/** The pinned filter message with every day gone: as pinned for one day, in the plural for several. */
export function allNotInFilter(n: number): string {
  return n > 1 ? "The storm days on the map are not in this filter, so they were taken off the map." : "The storm day on the map is not in this filter, so it was taken off the map.";
}
/** A day picked in the calendar that the tiles hide: it is not put on the map, and the tiles are not changed. */
export function notInFilterPick(label: string): string {
  return `${label} is not in this filter, so it was not put on the map.`;
}
/**
 * An address names a storm day the draft does not hold (the drawn Nov 13 of the pinned links): the default packed day
 * is put on the map instead, and the line says so.
 */
export function unpackedDayLine(date: string, defaultLabel: string): string {
  return notPackedLine([date], defaultLabel);
}
/**
 * The days an address names that the draft does not hold (Proposed, 2026-11-29). With `defaultLabel`, none of the
 * asked days was packed and the default day is on the map instead; without it, the packed ones are on and these were
 * left out: "Fri Nov 13, 2026 is not packed in this draft."
 */
export function notPackedLine(dates: readonly string[], defaultLabel: string | null = null): string {
  const names = dates.map((date) => {
    try {
      return dayLabel(date);
    } catch {
      return date; // not a real date: named as written
    }
  });
  const head = `${joinWords(names)} ${names.length === 1 ? "is" : "are"} not packed in this draft`;
  return defaultLabel ? `${head}, so the sample day ${defaultLabel} is on the map instead.` : `${head}.`;
}

/** The pinned S0d line for packed days whose files did not read, with the days named: never "not packed", never no storms. */
export function unavailableLine(dates: readonly string[]): string {
  const names = dates.map((date) => {
    try {
      return dayLabel(date);
    } catch {
      return date;
    }
  });
  return `Storm data for ${joinWords(names)} is unavailable right now. That is not the same as no storms.`;
}

/**
 * The line for the days a link asks for that are not on the map (Proposed, 2026-11-29): days the draft does not hold
 * ("not packed"), and packed days whose files did not read (S0d's "unavailable" words). With `defaultLabel`, none of
 * the asked days could go on, and the default day is on the map instead.
 */
export function askedLine(unpacked: readonly string[], unavailable: readonly string[], defaultLabel: string | null = null): string {
  if (!unavailable.length) return notPackedLine(unpacked, defaultLabel);
  const parts = unpacked.length ? [notPackedLine(unpacked)] : [];
  parts.push(unavailableLine(unavailable));
  if (defaultLabel) parts.push(`The sample day ${defaultLabel} is on the map instead.`);
  return parts.join(" ");
}

/**
 * The box's sample line for the days on the map (Proposed, 2026-11-29): what each day really holds there, so a day
 * whose radar did not read, or the radar-only day, is never named with radar or reports it does not have. One day:
 * "A sample day: real reports and radar for Jul 9, 2025, packed for this draft." (the session's words).
 */
export function sampleLine(days: ReadonlyArray<{ label: string; reports: boolean; radar: boolean }>): string {
  const what = (d: { reports: boolean; radar: boolean }) => (d.reports ? (d.radar ? "real reports and radar" : "real reports") : d.radar ? "real radar" : "");
  const groups: Array<{ what: string; labels: string[] }> = [];
  for (const d of days) {
    const w = what(d);
    if (!w) continue;
    const g = groups.find((x) => x.what === w);
    if (g) g.labels.push(d.label);
    else groups.push({ what: w, labels: [d.label] });
  }
  if (!groups.length) return "";
  return `${days.length > 1 ? "Sample days: " : "A sample day: "}${groups.map((g) => `${g.what} for ${joinWords(g.labels)}`).join("; ")}, packed for this draft.`;
}

/**
 * The calendar's top on a desktop window: under "Pick a date…" (`anchor`), moved up just enough that the whole dialog
 * shows, 8 px from the window's edges; at the top when it is taller than the window (it then scrolls inside).
 */
export function calendarTop(anchor: number, height: number, windowH: number): number {
  return Math.round(Math.max(8, Math.min(anchor, windowH - height - 8)));
}

/** With several days on, the day a lead placed now gets (W10 keeps one day on a lead; Proposed). */
export function leadDayLine(label: string): string {
  return `A lead placed now gets the storm day ${label}.`;
}

/** A chosen day unknown in part of its grid (−3 or another value; S2): the cross-hatched area names it (Proposed). */
export function unknownPartLine(date: string): string {
  return `${noRadarEstimateFor(date)} where the map is cross-hatched`;
}

/** The no-report day's box line, with the day named when several days are on (the data step's NO_REPORT_LINE, Proposed). */
export function noReportLine(label: string | null): string {
  return `No storm report is stored for ${label ?? "this storm day"}. That is not the same as no storms or no hail.`;
}

// ---- The packed days ----------------------------------------------------------------------------------------------

/** One packed storm day as the board reads it (draft/pack-load.ts PackedDay). */
export interface DayPack {
  day: SampleDay;
  isDefault: boolean;
  reports: StormPoint[];
  radar: RadarGridInput | null;
  radarGeo: RadarBands | null;
  radarBox: BoxArr | null;
  outlook: OutlookFC;
  outlookValid: string;
  checked: { reports: string; radar: string };
}

/**
 * Every packed day, newest first. A pack read by an older loader (or a test) has no `days`: then its one day is the
 * default, from the one-day fields.
 */
export function packedDaysOf(P: {
  days?: DayPack[];
  day: SampleDay;
  reports: StormPoint[];
  radarGeo: RadarBands | null;
  radarBox: BoxArr | null;
  outlook: OutlookFC;
  outlookValid: string;
  checked: { reports: string; radar: string };
} | null): DayPack[] {
  if (!P) return [];
  if (Array.isArray(P.days) && P.days.length) return P.days;
  return [{ day: P.day, isDefault: true, reports: P.reports, radar: null, radarGeo: P.radarGeo, radarBox: P.radarBox, outlook: P.outlook, outlookValid: P.outlookValid, checked: P.checked }];
}

/** Whether a day holds no report of any kind (the radar-only day). */
export const noReports = (d: Pick<SampleDay, "hail" | "wind" | "tornado">) => d.hail + d.wind + d.tornado === 0;
/** Whether a day's radar grid is stored ("radar estimate stored"). */
export const radarStored = (d: Pick<SampleDay, "radar">) => !/^no /i.test(d.radar);

/**
 * Whether a day's row shows under the Kind and size tiles, as the pinned pgDayList reads them: a kind that is on with
 * reports, and hail only while the day passes the size tile. A day with no report stored but a radar estimate (a hail
 * estimate whose largest reported size is unknown) shows while Hail is on, under Any size only (Proposed, as the pinned
 * "A day whose largest hail size is unknown shows under Any size only."). The Period tile is not applied (PERIOD_NOTE).
 */
export function dayShows(d: SampleDay, kinds: KindTiles, size: string): boolean {
  const K = kinds as Record<string, boolean | undefined>;
  const hail = !!K.Hail && d.hail > 0 && dayPassesSize(d.largestHailIn, size);
  const wind = !!K.Wind && d.wind > 0;
  const torn = !!K.Tornado && d.tornado > 0;
  const radarOnly = noReports(d) && radarStored(d) && !!K.Hail && dayPassesSize(null, size);
  return hail || wind || torn || radarOnly;
}

/** The pinned Period rule (Maps.logic.ts pgDayList): a day shows when -1 ≤ age ≤ the period, in days before the clock. */
export function periodKeeps(date: string, period: string, clock: string): boolean {
  const now = Date.parse(String(clock).replace(/^\w+ /, ""));
  const max = ({ "30 days": 30, "12 months": 366, "5 years": 1827 } as Record<string, number>)[period] ?? 366;
  const age = (now - Date.parse(date + "T12:00:00")) / 864e5;
  return age >= -1 && age <= max;
}

/** What a day holds, in the row words, with every kind (the calendar names what is stored, whatever the tiles say). */
export function storedWords(d: SampleDay): string {
  const parts = [
    d.hail ? `${d.hail} hail (${d.largestHailIn === null ? "size unknown" : `largest ${d.largest} reported`})` : "",
    d.wind ? `${d.wind} wind` : "",
    d.tornado ? `${d.tornado} tornado` : "",
    noReports(d) ? NO_REPORT_STORED : "",
    d.radar,
  ].filter(Boolean);
  return parts.join(", ");
}

/**
 * The short tag that names each chosen day on the map (S2): "Jul 9", with the year when the chosen days are in more
 * than one year ("Jul 29, 2024"), so a tag never reads as another year's day.
 */
export function dayTags(dates: readonly string[]): Record<string, string> {
  const years = new Set(dates.map((d) => d.slice(0, 4)));
  return Object.fromEntries(dates.map((d) => [d, years.size > 1 ? `${shortDay(d)}, ${d.slice(0, 4)}` : shortDay(d)]));
}

// ---- The address (#storms=) -----------------------------------------------------------------------------------------

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (d: string) => {
  if (!ISO.test(d)) return false;
  try {
    dayLabel(d);
    return true;
  } catch {
    return false;
  }
};

/**
 * The storm days an address names: "#storms=2025-07-09" (the pinned form), or several, "#storms=2025-08-05,2025-07-09",
 * in the order they were put on the map (the last is the one the pinned code reads as the day on the map). `storms` is
 * whether the address names the Storms tab at all (the pinned /storms=/).
 */
export function stormsInHash(raw: string): { storms: boolean; days: string[] } {
  const m = /storms=([^&#]*)/.exec(String(raw || ""));
  if (!m) return { storms: false, days: [] };
  // A malformed escape (a cut link, "%E0%A4%A") is read as written: its bad parts are then dropped as not a day.
  let text = m[1]!;
  try {
    text = decodeURIComponent(text);
  } catch {
    // kept as written
  }
  const days: string[] = [];
  for (const d of text.split(",")) if (realDay(d) && !days.includes(d)) days.push(d);
  return { storms: true, days };
}

/** The address with its storms= part naming these days (the other parts kept in place; storms= added last when absent). */
export function hashWithStorms(raw: string, days: readonly string[]): string {
  const h = String(raw || "").replace(/^#/, "");
  const part = "storms=" + days.join(",");
  const parts = h ? h.split("&") : [];
  const i = parts.findIndex((p) => /^storms(=|$)/.test(p));
  if (i >= 0) parts[i] = part;
  else parts.push(part);
  return "#" + parts.filter(Boolean).join("&");
}

// ---- The calendar (S1) ----------------------------------------------------------------------------------------------

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const WEEKDAYS = [["S", "Sunday"], ["M", "Monday"], ["T", "Tuesday"], ["W", "Wednesday"], ["T", "Thursday"], ["F", "Friday"], ["S", "Saturday"]] as const;

/** "July 2025" for "2025-07". */
export function monthTitle(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${MONTH_NAMES[(m ?? 1) - 1]} ${y}`;
}

/** The months that hold a stored day, earliest first ("YYYY-MM"). */
export function storedMonths(dates: readonly string[]): string[] {
  return [...new Set(dates.map((d) => d.slice(0, 7)))].sort();
}

/** A month's weeks, Sunday first: each cell a YYYY-MM-DD date, or null before the 1st and after the last day. */
export function monthWeeks(month: string): Array<Array<string | null>> {
  const [y, m] = month.split("-").map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: Array<string | null> = Array.from({ length: first.getUTCDay() }, () => null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const weeks: Array<Array<string | null>> = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** The month the calendar opens on: the day on the map's, or the newest stored day's. */
export function openMonth(stored: readonly string[], onMap: string | null): string | null {
  if (onMap && stored.includes(onMap)) return onMap.slice(0, 7);
  const months = storedMonths(stored);
  return months[months.length - 1] ?? null;
}

/** Whether a day holds anything the calendar marks: a storm report, or a radar estimate. */
export const calendarHolds = (d: SampleDay) => !noReports(d) || radarStored(d);

/** One stored day in the calendar: its kind of mark (reports stored, or a radar estimate only), its label and its state. */
export interface CalDay {
  date: string;
  label: string;
  mark: "reports" | "radar";
  on: boolean;
  shows: boolean;
  aria: string;
}

/**
 * The calendar's stored days. Only these are buttons; every other date is plain text, never offered as if it had a
 * storm. The label says what is stored (storedWords), whether the day is on the map, and whether the tiles hide it.
 */
export function calDays(days: readonly DayPack[], chosen: readonly string[], shows: (d: SampleDay) => boolean): Map<string, CalDay> {
  const out = new Map<string, CalDay>();
  for (const p of days) {
    const d = p.day;
    // A day with no report and no radar estimate stored holds nothing to mark: plain text, as any other date.
    if (!calendarHolds(d)) continue;
    const on = chosen.includes(d.date);
    const ok = shows(d);
    out.set(d.date, {
      date: d.date,
      label: d.label,
      mark: noReports(d) ? "radar" : "reports",
      on,
      shows: ok,
      aria: `${d.label}: ${storedWords(d)}${on ? ", on the map" : ""}${ok ? "" : ", not in this filter"}`,
    });
  }
  return out;
}

// ---- Several days' radar (S2) -------------------------------------------------------------------------------------

/**
 * The radar to draw for the chosen days. One day: its grid's bands through radarDaysMerge (so a value that is not an
 * estimate is unknown, as with several days), or its stored bands where the raw grid is not at hand. Several days:
 * radarDaysMerge, with each band feature's dayTag naming the day or days its value came from. Null when no chosen day
 * has a grid. `missingDays` are the chosen days with no stored grid; `unknownDays` the chosen days unknown at some cell.
 */
export function radarForDays(chosen: readonly DayPack[]): { geo: RadarBands | null; merged: RadarDaysMerge | null; missingDays: string[]; unknownDays: string[] } {
  const missing = chosen.filter((d) => !d.radar && !d.radarGeo).map((d) => d.day.date);
  if (!chosen.length) return { geo: null, merged: null, missingDays: [], unknownDays: [] };
  if (chosen.length === 1 && !chosen[0]!.radar) {
    const g = chosen[0]!.radarGeo;
    // The stored bands of one day keep the plain hatch, which the pinned radar key line explains (outside coverage).
    return { geo: g, merged: null, missingDays: missing, unknownDays: [] };
  }
  const merged = radarDaysMerge(chosen.map((d) => ({ day: d.day.date, grid: d.radar })));
  const unknown = new Set<string>();
  for (const f of merged.noCoverage.features) for (const d of f.properties.days ?? []) unknown.add(d);
  if (chosen.length > 1) {
    const tags = dayTags(chosen.map((d) => d.day.date));
    // Each band area names the day its value came from, and each cross-hatched area the day unknown there.
    for (const f of [...merged.bands.features, ...merged.noCoverage.features]) (f.properties as Record<string, unknown>).dayTag = joinWords((f.properties.days ?? []).map((d) => tags[d] ?? d));
  }
  const any = merged.bands.features.length || merged.noCoverage.features.length || merged.days.some((d) => d.stored);
  return { geo: any ? merged : null, merged, missingDays: merged.missingDays, unknownDays: [...unknown].sort() };
}

// ---- The filter by storm (S4) -------------------------------------------------------------------------------------

/**
 * The building points within `km` of any of the reports, on the sphere (the existing selection rule: 0.5, 1 or 3 km of
 * a day's reports; server/canvass selection()). A box test first. A reason to look, never proof (W11).
 */
export function nearKeep(index: BuildingPoints, reports: readonly Pick<StormPoint, "lat" | "lon">[], km: number): { keep: Uint8Array; count: number } {
  const keep = new Uint8Array(index.count);
  let count = 0;
  if (!reports.length || !(km > 0)) return { keep, count };
  const m = km * 1000;
  const boxes = reports.map((r) => {
    const dLat = m / 111_000;
    const dLon = dLat / Math.max(0.1, Math.cos((r.lat * Math.PI) / 180));
    return { r, w: r.lon - dLon, e: r.lon + dLon, s: r.lat - dLat, n: r.lat + dLat };
  });
  const p = index.positions;
  for (let i = 0; i < index.count; i++) {
    const lon = p[2 * i]!, lat = p[2 * i + 1]!;
    for (const b of boxes) {
      if (lon < b.w || lon > b.e || lat < b.s || lat > b.n) continue;
      if (distanceMetres({ lat, lon }, b.r) <= m) {
        keep[i] = 1;
        count++;
        break;
      }
    }
  }
  return { keep, count };
}

const fmt = (n: number) => Number(n).toLocaleString("en-US");

/**
 * The filter's lines, in the pinned Canvass pattern: "Near the Jul 9 reports, 1 km: 2,898 residential buildings." For a
 * chosen day whose report points are not on the map (the radar-only day, or reports the tiles hide), the pinned
 * Canvass line "{day}: the report points for this day are not on the map, so no building is selected."
 */
export function nearLines(withReports: readonly string[], without: readonly string[], km: string, count: number, noReport: readonly string[] = []): string[] {
  const out: string[] = [];
  if (withReports.length) out.push(`Near the ${joinWords(withReports)} reports, ${km}: ${count ? fmt(count) + (count === 1 ? " residential building" : " residential buildings") : "no residential buildings"}.`);
  for (const label of without) out.push(`${label}: the report points for this day are not on the map, so no building is selected.`);
  // A day with no report stored at all (the radar-only day): nothing to be near, never "points not shown" (Proposed).
  for (const label of noReport) out.push(`${label}: no storm report is stored, so this filter keeps no building near it.`);
  return out;
}

/**
 * The status line's note while the filter is on (Proposed): the dots drawn are only those near the reports. With no
 * report point on the map, why: `noReport` names the chosen days when none of them has a report stored at all.
 */
export function nearStatNote(km: string, any: boolean, noReport: readonly string[] = []): string {
  if (any) return `Only buildings within ${km} of these reports are drawn as dots.`;
  return noReport.length ? `No building is drawn as a dot: no storm report is stored for ${joinWords(noReport)}.` : "No building is drawn as a dot: the report points for these days are not on the map.";
}

// ---- The building card's storm lines (S0g, S2) -----------------------------------------------------------------------

/**
 * "Storms near here" for one building and the chosen days (S0g, in the pinned forms): the reports within 3 km, nearest
 * first ("Wed Jul 9, 2025 · Hail, 1.00 in reported · within 1 km"), or "No storm report within 3 km."; then each
 * chosen day's radar at the spot, its band or that day's own line (radarSpotLine: "No radar estimate for {day}." when
 * the day is unknown there, or the map could not draw it); then the pinned caution. Days are counted, never damage.
 */
export function cardStormLines(at: readonly [number, number], chosen: readonly DayPack[], kinds: KindTiles, size: string, unknownDays: readonly string[] = []): string[] {
  const [lon, lat] = at;
  const rows: Array<{ d: number; t: string }> = [];
  for (const p of chosen) {
    for (const r of reportsShown(p.reports, kinds, size, { largestHailIn: p.day.largestHailIn })) {
      const d = distanceMetres({ lat, lon }, r);
      if (d > 3000) continue;
      rows.push({ d, t: `${p.day.label} · ${KIND_WORDS[r.kind]}, ${reportSize(r)} · ${d <= 1000 ? "within 1 km" : "within 3 km"}` });
    }
  }
  rows.sort((a, b) => a.d - b.d);
  const lines = rows.length ? rows.map((x) => x.t) : ["No storm report within 3 km."];
  // A day whose raw grid is not at hand reads as unknown at the spot ("No radar estimate for {day}."), never as no hail;
  // so does a day the map could not draw (`unknownDays`: grids that do not line up), so the card says what the map says.
  for (const p of chosen) lines.push(radarSpotLine(p.day.date, radarSpot(unknownDays.includes(p.day.date) ? null : p.radar, lat, lon)));
  lines.push(CAUTION);
  return lines;
}
