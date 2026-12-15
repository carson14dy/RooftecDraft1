// Maps, the "Storm day" popup (areas 6; Carson, 2026-12-15: recommended answer approved). The board's sentence names Sioux Falls time
// ("about 6 am to 6 am Sioux Falls time"). An area outside Sioux Falls reads its own zone instead: Missoula reads "Mountain time". The
// generated board and the design are not edited: the page swaps that one text in the board's element tree, the way dropBlankQuotes
// (./unquote.ts) drops a pair of quotes. With no area, or the Sioux Falls region, nothing is swapped and the tree comes back as it came,
// so the drawn page is the board's own (pixel references stay at 0 different pixels).
//
// A storm day runs from 12:00 UTC to 12:00 UTC (app/map/storm-day.ts, stormDayOf). The hour is that instant in the zone's standard time,
// as the Sioux Falls words read it (6 am CST): 5 am for Mountain, 7 am for Eastern. The set of sentences is finite, and each has an
// English and a Spanish row in the word files (public/words/*.json, "app.storm-day-runs-*"), so the shell's lookup turns it into Español.
// A zone with no row (or no zone at all) reads the UTC sentence, which is always true. Pure: no request, no hook, no DOM.
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

/** The board's own sentence (design/canvas/v1/Maps.dc.html, PG-DAYDEF). */
export const STORM_DAY_SIOUX_FALLS = "A storm day runs from about 6 am to 6 am Sioux Falls time and is named for the day it starts.";
/** The sentence for an area whose zone is not known or has no row of its own. */
export const STORM_DAY_UTC = "A storm day runs from 12:00 to 12:00 UTC and is named for the day it starts.";
/** The Sioux Falls data region (server/areas.ts). */
export const SIOUX_FALLS_REGION = "us-sd-sioux-falls";

/** The zone names that have a sentence (the US zones an area can be in), by the plain name the zone's standard time carries. */
export const STORM_DAY_ZONES = ["Eastern", "Central", "Mountain", "Pacific", "Alaska", "Hawaii-Aleutian"] as const;

const sentence = (hour: number, name: string) => `A storm day runs from about ${hour} am to ${hour} am ${name} time and is named for the day it starts.`;

/** A January noon UTC: the zone's standard time, the hour the storm day starts there. */
const STANDARD = new Date("2026-01-15T12:00:00Z");

/** The storm day's start in the zone's standard time and the zone's plain name ("Mountain"), or null when the zone is not a valid IANA zone. */
export function zoneStart(timeZone: string): { hour: number; name: string } | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", hour12: false, timeZoneName: "long" }).formatToParts(STANDARD);
    const hour = Number(parts.find((p) => p.type === "hour")?.value);
    const name = (parts.find((p) => p.type === "timeZoneName")?.value ?? "").replace(/ Standard Time$/, "");
    return Number.isInteger(hour) && name ? { hour: hour % 24, name } : null;
  } catch {
    return null;
  }
}

/** Every sentence this file can give for an area outside Sioux Falls (the word files hold a row for each). */
export function stormDaySentences(): string[] {
  const out = [STORM_DAY_UTC];
  for (const z of ["America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Anchorage", "Pacific/Honolulu"]) {
    const s = zoneStart(z)!;
    out.push(sentence(s.hour, s.name));
  }
  return out;
}

export interface DayWordsArea {
  timeZone?: string | null;
  dataRegionKey?: string | null;
}

/** The popup's sentence for the area in use: the board's own for no area or Sioux Falls, else the area's zone (or the UTC sentence). */
export function stormDayWords(area: DayWordsArea | null | undefined): string {
  if (!area || area.dataRegionKey === SIOUX_FALLS_REGION) return STORM_DAY_SIOUX_FALLS;
  const z = area.timeZone ? zoneStart(area.timeZone) : null;
  return z && (STORM_DAY_ZONES as readonly string[]).includes(z.name) && z.hour >= 1 && z.hour <= 11 ? sentence(z.hour, z.name) : STORM_DAY_UTC;
}

/** The board's tree with every text child that reads `from` reading `to`. Unchanged parts (and the whole tree, when nothing matches) keep their identity. */
export function swapText(node: ReactNode, from: string, to: string): ReactNode {
  if (from === to) return node;
  if (Array.isArray(node)) {
    const out = node.map((n) => swapText(n, from, to));
    return out.every((n, i) => n === node[i]) ? node : out;
  }
  if (!isValidElement(node)) return node;
  const el = node as ReactElement<{ children?: ReactNode }>;
  const children = el.props.children;
  if (children === undefined || children === null) return node;
  if (typeof children === "string") return children === from ? cloneElement(el, undefined, to) : node;
  if (typeof children !== "object") return node;
  const list = Array.isArray(children) ? children : [children];
  const next = list.map((k) => (k === from ? to : swapText(k, from, to)));
  const same = next.every((n, i) => n === list[i]);
  return same ? node : cloneElement(el, undefined, ...next);
}

/** The board's tree with the storm-day sentence for the area in use (the same tree, untouched, for no area or Sioux Falls). */
export function areaDayWords(node: ReactNode, area: DayWordsArea | null | undefined): ReactNode {
  return swapText(node, STORM_DAY_SIOUX_FALLS, stormDayWords(area));
}
