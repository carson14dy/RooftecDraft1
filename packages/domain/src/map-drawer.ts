import { NO_CITY_RECORD } from "./permit-match";
import { ROOF_AGE_NO_PERMIT, ROOF_AGE_WORDS } from "./roof-age";

/**
 * A41 Maps, T3: the pure parts of the building drawer (docs/briefs/a41-maps.md).
 * Shape from storm-atlas e969d5e / Storm Atlas 6a338b0 property_history.py, property-map.js; wording from permit_history.py:67-127.
 *   - property_history.py:248-257 and property-map.js:493-499: storm events newest first, one coverage line naming the archive's start and end,
 *     and an empty text that says "no matching storm observations in the available records", never "no storms";
 *   - permit_history.py:67-127: an address that cannot be matched is "unverified", which is not the same as "no record".
 * Only shapes and wordings are taken; no code and no data. Pure: no I/O, no clock, no server types.
 *
 * The three History states: "unverified" (no single parcel, or no address, is known for the building), "no_record" (an address is known and the
 * store holds no permit there) and "permits" (the list). The owner line is by tier: the role's own parcel view decides what it holds.
 */

// ---------- History: three honest states ----------

export const HISTORY_UNVERIFIED = "City records unverified for this building";
export type HistoryState = "unverified" | "no_record" | "permits";

/** Distinct parcels under a building. A parcel whose key is null counts as its own parcel (it cannot be told from another); the same key twice is one. */
export function distinctParcels(rows: readonly { readonly parcelId: string | null; readonly objectId: number }[]): number {
  return new Set(rows.map((r) => (r.parcelId === null ? `object:${r.objectId}` : `id:${r.parcelId}`))).size;
}

/**
 * Which History the drawer shows. No single parcel, or no address to match, never reads "no City record": the app does not guess (permit_history.py:
 * "unverified" is not "no record"). "no City record since 2015" needs a known address and an empty store at it.
 */
export function historyState(i: { readonly parcels: number; readonly addressKnown: boolean; readonly permits: number }): HistoryState {
  if (i.parcels !== 1 || !i.addressKnown) return "unverified";
  return i.permits > 0 ? "permits" : "no_record";
}

export const historyMessage = (s: HistoryState): string | null => (s === "unverified" ? HISTORY_UNVERIFIED : s === "no_record" ? NO_CITY_RECORD : null);

// ---------- the owner line, by tier ----------

/** What the role's own parcel view holds: "site" (address and outline), "owner" (and owner names) or "private" (and the mailing address). */
export type ParcelTier = "site" | "owner" | "private";
export interface MailingAddress {
  readonly line: string | null;
  readonly city: string | null;
  readonly state: string | null;
  readonly zip: string | null;
}
export interface ParcelOwnerFacts {
  readonly names: readonly string[];
  /** "Owner occupied" or "Not owner occupied"; null when the City's status is blank. */
  readonly occupied: "Owner occupied" | "Not owner occupied" | null;
  readonly mailing?: MailingAddress | null;
}

export interface OwnerSection {
  /** "Owner on record: <names>" or "Owner on record: unknown". */
  readonly line: string;
  readonly occupiedLine: "Owner occupied" | "Not owner occupied" | null;
  /** Present only for the private tier: "Mailing address: ..." or "Mailing address: unknown". */
  readonly mailingLine?: string;
}

export const OWNER_UNKNOWN = "Owner on record: unknown";
export const MAILING_UNKNOWN = "Mailing address: unknown";

export function mailingLine(m: MailingAddress | null | undefined): string {
  if (!m) return MAILING_UNKNOWN;
  const place = [m.city, [m.state, m.zip].filter(Boolean).join(" ")].filter((x) => x).join(", ");
  const text = [m.line, place].filter((x) => x).join(", ");
  return text ? `Mailing address: ${text}` : MAILING_UNKNOWN;
}

/**
 * The owner section for a role. A role whose tier is "site" (the General contractor) gets none: null, no key. For the owner and private tiers:
 * exactly one parcel gives its names; none or several give "unknown" (never a guess), and no occupied line.
 */
export function ownerSection(tier: ParcelTier, parcels: number, facts: ParcelOwnerFacts | null): OwnerSection | null {
  if (tier === "site") return null;
  const one = parcels === 1 && facts !== null;
  const names = one ? facts.names.filter((n) => n.trim() !== "") : [];
  const line = names.length ? `Owner on record: ${names.join(", ")}` : OWNER_UNKNOWN;
  const base = { line, occupiedLine: one && names.length ? facts.occupied : null };
  return tier === "private" ? { ...base, mailingLine: one ? mailingLine(facts.mailing) : MAILING_UNKNOWN } : base;
}

// ---------- the roof-age line: always "inferred" ----------

export interface DrawerRoofAge {
  readonly roofYear: number;
  readonly ageYears: number;
  readonly basis: "roof permit" | "marked roof-related permit" | "new home";
}

/**
 * The roof-age line. Both branches carry the word "inferred" (R8: it keeps the line off every customer document) and, when known, the source:
 * "from a re-shingle permit", "from a reviewed repair permit" or "original roof, built <year>". Unknown keeps its reason and is never zero.
 */
export function roofAgeLine(age: DrawerRoofAge | null, reason: string = ROOF_AGE_NO_PERMIT): string {
  if (age === null) return `${ROOF_AGE_WORDS}: unknown, ${reason}`;
  const source = age.basis === "roof permit" ? "from a re-shingle permit" : age.basis === "marked roof-related permit" ? "from a reviewed repair permit" : `original roof, built ${age.roofYear}`;
  return `${ROOF_AGE_WORDS}: ${age.roofYear}, ${age.ageYears} years, ${source}`;
}

// ---------- W17: the pin's distance to the nearest building outline ----------

export function pinDistanceWords(metres: number | null): string {
  return metres === null || !Number.isFinite(metres) || metres < 0 ? "unknown" : `${Math.round(metres)} m from the nearest building outline`;
}

// ---------- W15: the storm days at the building ----------

export const STORM_EMPTY = "no matching storm observations in the available records";

export interface DrawerStormDay {
  /** The storm day (12:00 UTC to 12:00 UTC, named by the day it starts), YYYY-MM-DD. */
  readonly day: string;
  readonly hail: number;
  readonly wind: number;
  readonly tornado: number;
  /** The largest hail size in inches among the day's hail reports; null when none has a size (unknown is not zero). */
  readonly largestHailIn: number | null;
  /** Hail reports whose size the source did not give. */
  readonly hailSizeUnknown: number;
  /** Any report of the day is preliminary (SPC daily files are; SPC database years are final). */
  readonly preliminary: boolean;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar date written YYYY-MM-DD. Date.parse rolls "2026-02-31" over to March, so the date must read back as the same text. */
export const isStormDay = (s: unknown): s is string => {
  if (typeof s !== "string" || !DAY.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
};

/**
 * A hail size in inches, typed by a person (STM-6): a decimal ("1.75", "1.5 inches") or a simple fraction ("3/4 in", "1 1/4"), with an optional
 * unit of inches. Anything else, a zero or another unit reads as null (unset): the text never reads as a wrong number.
 */
export function hailInches(text: string | null | undefined): number | null {
  const m = /^\s*(?:(\d+)\s+(\d+)\/(\d+)|(\d+)\/(\d+)|(\d+(?:\.\d+)?))\s*(?:in\.?|inch|inches|")?\s*$/i.exec(text ?? "");
  if (!m) return null;
  let n: number;
  if (m[6] !== undefined) n = Number(m[6]);
  else {
    const [whole, top, bottom] = m[1] !== undefined ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, Number(m[4]), Number(m[5])];
    if (bottom === 0) return null;
    n = whole + top! / bottom!;
  }
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * The City's owner-occupied status in words: yes and no are read, anything else (a blank, "Pending", "Vacant") is unknown (null). Unknown is not
 * "Not owner occupied".
 */
export function occupiedWords(status: string | null | undefined): "Owner occupied" | "Not owner occupied" | null {
  const s = (status ?? "").trim().toLowerCase();
  if (/^(not?|non)\b/.test(s)) return "Not owner occupied";
  if (/^(owner|yes|y)\b/.test(s)) return "Owner occupied";
  return null;
}

/** The storm days inside [from, to] (a null end is open), newest first (property_history.py:248, by day). Unknown sizes stay as they are. */
export function stormDaysInRange(days: readonly DrawerStormDay[], from: string | null, to: string | null): DrawerStormDay[] {
  return days
    .filter((d) => (from === null || d.day >= from) && (to === null || d.day <= to))
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

/** "Storm records from <start> to <end>", the coverage of the storm tables (property_history.py:255-257); unknown when the tables hold nothing. */
export function stormCoverageLine(start: string | null, end: string | null): string {
  return start !== null && end !== null ? `Storm records from ${start} to ${end}` : "Storm records: coverage unknown";
}

/** One day in words: counts by kind, and the largest hail with its size or "size unknown". */
export function drawerStormDayWords(d: DrawerStormDay): string {
  const parts: string[] = [];
  if (d.hail > 0) {
    const size = d.largestHailIn === null ? "size unknown" : `largest ${d.largestHailIn} in${d.hailSizeUnknown > 0 ? `, ${d.hailSizeUnknown} without a size` : ""}`;
    parts.push(`hail ${d.hail} (${size})`);
  }
  if (d.wind > 0) parts.push(`wind ${d.wind}`);
  if (d.tornado > 0) parts.push(`tornado ${d.tornado}`);
  return `${d.day}: ${parts.join(", ") || "report"}${d.preliminary ? " (preliminary)" : ""}`;
}

// ---------- the "Watched since..." spot (T2's watchOf() is wired by the coordinator) ----------

export interface DrawerWatched {
  readonly since: string;
  readonly by: string | null;
}
