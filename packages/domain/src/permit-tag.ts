// A15c (plan 1.4i, docs/spec/permits-lead-source.md "Matching" and "Dates"): the City permit tagger and the layer's date rule. Pure: no I/O, no clock.
//
// A permit row is tagged from its work class and its description: Roof, Roof related, Not roof or Unclear. A row with no description reads
// Unclear and never counts toward roof age until Owner/Admin marks it (a tag change, which keeps who and when). The tagger is a first guess
// for a person to review, never a fact about the roof.

export const PERMIT_TAGS = ["Roof", "Roof related", "Not roof", "Unclear"] as const;
export type PermitTag = (typeof PERMIT_TAGS)[number];

export interface TaggerInput {
  /** The layer's WORKCLASS, as published ("Reshingle", "Repair", "Remodel", "New", and so on). */
  readonly workClass: string | null;
  /** The description joined from the City's export; null when no export row matched. */
  readonly description: string | null;
}

export interface Tagged {
  readonly tag: PermitTag;
  /** Why: one short phrase the screens may show beside the tag. */
  readonly reason: string;
}

const flat = (s: string | null): string => (s ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();

/** Words that say the work is the roof itself. A bare "roof" or "shingle" is not enough: "roof-mounted solar" and "shingle siding" are other work. */
const ROOF =
  /\b(re[- ]?roof\w*|roofing|roof (replacement|replace|repair|install\w*|covering|leak\w*|deck\w*|tear[- ]?off|shingles?)|re[- ]?shingle\w*|tear[- ]?off|new roof|(replace|remove|install) (the )?(a |an )?(new )?(asphalt |roof )?shingles?(?! siding))\b/;
/** Words that say the work touches the roof's edges or what sits on it. */
const ROOF_RELATED = /\b(gutters?|downspouts?|fascia|soffits?|eaves?|flashing|chimney|skylights?|solar|photovoltaic|pv (system|array|panels?)|roof[- ]?mount\w*|attic vent\w*|ridge vent\w*|vents?)\b/;
/** Words that name another kind of work. */
const NOT_ROOF = /\b(kitchen|bath(room)?|basement|deck|fence|window\w*|door\w*|siding|furnace|hvac|a\/c|air condition\w*|plumbing|electrical|water heater|sewer|driveway|sidewalk|pool|sign|finish\w*|remodel (of )?(the )?(interior|inside)|interior|garage door|demolition|egress|retaining wall|carport|shed)\b/;
/** "no roof work", "without re-roofing", "roof untouched", "roof not included": the roof is named to say it is left alone. */
const ROOF_LEFT_ALONE = [
  /\b(no|without|not|non|excluding|except)[\s-]+(?:(?:any|including|includes?|included|the|new)\s+)*(re[- ]?)?roof\w*(\s+(work|repairs?|replacement|replace|install\w*|changes?|involved))?/g,
  /\b(re[- ]?)?roof\w*\s+(is\s+|are\s+|will\s+be\s+)?(untouched|unchanged|unaffected|not\s+(included|involved|part\s+of|affected|touched)|excluded|remains?|stays?)/g,
];

/**
 * The tag for one row. WORKCLASS = 'Reshingle' is Roof whatever the description says. Otherwise the description decides, in this order: a roof
 * named only to be left alone is dropped first; clear roofing words are Roof; a roof-edge or roof-mounted word is Roof related; another kind of
 * work is Not roof; a description that names none of them is Unclear; no description is Unclear.
 */
export function tagPermit(input: TaggerInput): Tagged {
  if (flat(input.workClass) === "reshingle") return { tag: "Roof", reason: "work class Reshingle" };
  let d = flat(input.description);
  if (d === "") return { tag: "Unclear", reason: "no description" };
  for (const left of ROOF_LEFT_ALONE) d = d.replace(left, " ");
  if (ROOF.test(d)) return { tag: "Roof", reason: "the description names roofing" };
  if (ROOF_RELATED.test(d)) return { tag: "Roof related", reason: "the description names gutters, solar or another roof-side part" };
  if (NOT_ROOF.test(d)) return { tag: "Not roof", reason: "the description names other work" };
  return { tag: "Unclear", reason: "the description names no clear work" };
}

// ---------- statuses ----------

/** Statuses that never show as completed work (permits-lead-source.md, "Matching"). */
export const NOT_COMPLETED_STATUSES = ["Issued", "Cancelled", "Withdrawn", "Expired", "Void", "Denied"] as const;

/** Only a Finaled permit is completed work. Issued, Cancelled, Withdrawn, Expired, Void, Denied and anything unrecognised are not. */
export function isCompletedWork(status: string | null): boolean {
  return flat(status) === "finaled";
}

// ---------- the City of Missoula's rows (areas 6b) ----------
//
// Carson, 2026-12-15 (recommended answer approved, relayed by the coordinator): a City of Missoula row counts toward roof age when its status
// is exactly "Final" (the City's own word) or "Finaled"; "Issued" is read but never sets roof age; every other word is refused. Choices made
// for Carson with the recommended option (A60d): such a row's day is RecordStatusDate (the day its status was set), and a row of permit type
// "Roofing" (the only type the store asks for) tags Roof. Sioux Falls rows keep the rules above, unchanged. "Exactly" is the word itself, with
// letter case and surrounding spaces ignored, as everywhere here. The job permit lookup's state words are not changed (cityStatusToState).

/** The City of Missoula's data region (server/public-sources.ts MISSOULA_REGION). */
export const MISSOULA_PERMIT_REGION = "us-mt-missoula";
const MISSOULA_COMPLETED = ["final", "finaled"];

/** Completed work, by the row's region: Missoula's "Final" or "Finaled"; every other region isCompletedWork (Finaled only). */
export function isCompletedWorkIn(status: string | null, regionKey: string | null | undefined): boolean {
  return regionKey === MISSOULA_PERMIT_REGION ? MISSOULA_COMPLETED.includes(flat(status)) : isCompletedWork(status);
}

/** The automatic tag, by the row's region: a Missoula row of permit type "Roofing" is Roof; every other row is tagPermit's. */
export function tagPermitIn(input: TaggerInput & { readonly permitType?: string | null }, regionKey: string | null | undefined): Tagged {
  if (regionKey === MISSOULA_PERMIT_REGION && flat(input.permitType ?? null) === "roofing") return { tag: "Roof", reason: "City of Missoula permit type Roofing" };
  return tagPermit(input);
}

/**
 * The finalize instant, by the row's region: the stored one when there is one; for a completed Missoula row with none, its RecordStatusDate
 * (kept as the layer sent it, epoch milliseconds). Anything that is not a whole number of milliseconds stays unknown (null), never zero.
 */
export function finalizedMsIn(
  row: { readonly finalizedMs: number | null; readonly status: string | null; readonly rawDates?: Readonly<Record<string, unknown>> | null },
  regionKey: string | null | undefined,
): number | null {
  if (row.finalizedMs !== null) return row.finalizedMs;
  if (regionKey !== MISSOULA_PERMIT_REGION || !isCompletedWorkIn(row.status, regionKey)) return null;
  const v = row.rawDates?.RecordStatusDate;
  const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+$/.test(v.trim()) ? Number(v.trim()) : NaN;
  // A whole number of milliseconds a date can hold (±8.64e15); anything else stays unknown rather than failing the page.
  return Number.isSafeInteger(n) && Math.abs(n) <= 8.64e15 ? n : null;
}

// ---------- dates (the signed dates rule) ----------

const DAY_MS = 86_400_000;
/** The layer's fixed reference: UTC-6, never shifted to reconcile counts. */
export const LAYER_UTC_OFFSET_HOURS = -6;

/**
 * A layer date as the day to show. The raw epoch is kept as sent. A value at exactly 00:00 UTC is a date-only value and shows as that
 * date; any other value shows in UTC-6. Null stays null (unknown, never a date).
 */
export function layerDay(epochMs: number | null, timeZone?: string): { readonly day: string; readonly dateOnly: boolean } | null {
  if (epochMs === null || !Number.isFinite(epochMs)) return null;
  const dateOnly = ((epochMs % DAY_MS) + DAY_MS) % DAY_MS === 0;
  // A60e: a region other than Sioux Falls names its own IANA zone; a date-only value still shows as that date. With no zone the signed UTC-6 rule below is untouched.
  if (timeZone !== undefined && !dateOnly) return { day: dayInZone(epochMs, timeZone), dateOnly };
  const shown = dateOnly ? epochMs : epochMs + LAYER_UTC_OFFSET_HOURS * 3_600_000;
  return { day: new Date(shown).toISOString().slice(0, 10), dateOnly };
}

const dayInZone = (epochMs: number, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(epochMs));
  const at = (t: string): string => parts.find((x) => x.type === t)?.value ?? "";
  return `${at("year")}-${at("month")}-${at("day")}`;
};

/** What the screens read beside every City answer (1.4i): "City data as of <date>" and the credit. */
export const CITY_CREDIT = "City of Sioux Falls, CC BY 4.0. Data changed by Rooftec: matched to addresses and tagged.";
export const cityAsOf = (day: string | null): string => (day ? `City data as of ${day}` : "City data as of: unknown");

/** The same line for a source that is not the City of Sioux Falls (A60e): "Data as of <date>", with that source's own credit printed beside it. */
export const dataAsOf = (day: string | null): string => (day ? `Data as of ${day}` : "Data as of: unknown");
