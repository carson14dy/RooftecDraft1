// A15d (plan 1.4g, 1.4i; docs/spec/permits-lead-source.md): the pure rules of the permit lookup. The address match, the City's extent, the City's
// status words mapped to the six signed states, and the difference between a job's saved permit and a City result. No I/O, no clock.
import { normalizeAddress } from "./leads";
import { type PermitState, permitDefaultByAddress } from "./permit";

export const ADDRESS_NO_MATCH = "Address does not match";
export const CITY_UNAVAILABLE = "City lookup unavailable. Enter the permit by hand.";
export const NO_CITY_RECORD = "no City record since 2015";
export const NO_PERMIT_SOURCE = "no permit source";
export const PARCEL_MISMATCH = "This permit is on another parcel than the job.";
export const OUTSIDE_EXTENT = "Point is outside the City's extent";
export const NO_FINALIZE_DATE = "No finalize date: the issue date is shown";

/**
 * The City's extent as a box (west, south, east, north), a first guard against a point that cannot be in Sioux Falls (a bad geocode, a point at 0,0).
 * It is a guess for Carson to correct (open item), never a boundary: inside it a point still has to fall in the parcel.
 */
export const CITY_EXTENT = { west: -96.95, south: 43.4, east: -96.5, north: 43.7 } as const;

export interface Extent {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

/** Whether a point is inside an extent: the Sioux Falls box unless a region's own box is given (A60e). */
export function inCityExtent(point: { readonly lat: number; readonly lon: number } | null, extent: Extent = CITY_EXTENT): boolean | null {
  if (point === null || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return null;
  return point.lon >= extent.west && point.lon <= extent.east && point.lat >= extent.south && point.lat <= extent.north;
}

/** Whether the job's address is one the City's permit layer covers: a Sioux Falls address. Elsewhere the answer is "no permit source", not "no permit". */
export const hasPermitSource = (a: { readonly city: string | null; readonly state: string | null }, regionHasPermits = false): boolean => regionHasPermits || permitDefaultByAddress(a).authority !== null;

/**
 * The job's street line against the permit's address, by the normalized form (case, punctuation, Avenue/AVE, North/N). The permit's address may carry
 * a unit or the town after the street, so it matches when it equals the job's street or starts with it and a space. Blank never matches.
 */
export function addressMatches(jobLine: string | null, permitAddress: string | null): boolean {
  const job = normalizeAddress(jobLine);
  const permit = normalizeAddress(permitAddress);
  if (!job || !permit) return false;
  return permit === job || permit.startsWith(`${job} `);
}

/**
 * The City's status words to the signed states. Only the words the repo records map: Issued is Pulled and Finaled is Completed (docs/research/city-permits.md
 * MR-07, MR-10; permits-lead-source.md "Matching"). Every other word, recorded or not (Cancelled, Withdrawn, Expired, Void, Denied, and the layer's other
 * words), maps to null and is entered by hand, because a guessed word could pass readiness line 4 or the close gate. Posted is never a City status. The
 * layer has 11 status words and the repo records seven; the mapping is extended with Carson after the first refresh shows them all.
 */
const STATE_OF: ReadonlyArray<readonly [PermitState, readonly string[]]> = [
  ["pulled", ["issued"]],
  ["completed", ["finaled"]],
];
export function cityStatusToState(word: string | null): PermitState | null {
  const w = (word ?? "").normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
  if (w === "") return null;
  for (const [state, words] of STATE_OF) if (words.includes(w)) return state;
  return null;
}

const DIRECTIONS = new Set(["N", "S", "E", "W", "NE", "NW", "SE", "SW"]);
const SUFFIXES = new Set(["AVE", "ST", "DR", "LN", "CT", "PL", "CIR", "RD", "BLVD", "PKWY", "TER", "TRL", "HWY", "WAY", "LOOP", "PT", "CV", "PASS", "RUN", "XING"]);

/**
 * The street's name word: the first word of the normalized line after the house number that is neither a direction nor a street suffix
 * ("460 South Synthetic Avenue" gives SYNTHETIC). Null when there is none. It is what the City is asked to contain, because the City's own
 * spelling of a direction or a suffix ("SOUTH", "S.", "AVENUE") cannot be known.
 */
export function streetNameWord(line: string | null): string | null {
  const n = normalizeAddress(line);
  if (n === null) return null;
  const words = n.split(" ").filter(Boolean);
  if (words.length > 0 && /^\d/.test(words[0]!)) words.shift();
  return words.find((w) => !DIRECTIONS.has(w) && !SUFFIXES.has(w)) ?? null;
}

/**
 * The word to ask the City for when the street has no name word of its own ("1200 S West Ave" normalizes to "S W AVE", "5 Circle Dr" to "CIR DR"):
 * the name word if there is one, else the raw upper-case word just before the street suffix (WEST, CIRCLE, K). The house number narrows the question.
 */
export function streetAskWord(line: string | null): string | null {
  const primary = streetNameWord(line);
  if (primary !== null) return primary;
  const raw = (line ?? "").toUpperCase().replace(/[.,#]/g, " ").split(/\s+/).filter(Boolean);
  if (raw.length > 0 && /^\d/.test(raw[0]!)) raw.shift();
  const norm = normalizeAddress(raw.join(" "))?.split(" ") ?? [];
  let at = -1;
  norm.forEach((w, i) => { if (SUFFIXES.has(w)) at = i; });
  return at > 0 ? (raw[at - 1] ?? null) : null;
}

const STATE_ORDER = ["drafted", "applied", "pulled", "posted", "inspection_scheduled", "completed"] as const;
/** A City status that is behind the saved one (Pulled < Posted < Inspection scheduled < Completed): a lookup never moves a permit backwards. */
export function statusBehind(saved: string | null, proposed: string | null): boolean {
  const a = STATE_ORDER.indexOf(saved as never);
  const b = STATE_ORDER.indexOf(proposed as never);
  return a >= 0 && b >= 0 && b < a;
}

export type ParcelCheck = "same" | "different" | "unknown";

export interface CandidateFacts {
  readonly jobAddress: string | null;
  readonly permitAddress: string | null;
  readonly permitPoint: { readonly lat: number; readonly lon: number } | null;
  /** The database's answer: the permit's point and the job's point sit on one parcel, on two, or the job's point is on no stored parcel. */
  readonly parcel: ParcelCheck;
  readonly status: string | null;
  /** The extent the point must fall in: the Sioux Falls box when absent, a region's own box for another region (A60e). */
  readonly extent?: Extent;
}

export interface CandidateJudgement {
  readonly usable: boolean;
  /** Why it cannot be used ("Address does not match", ...), or null when it can. */
  readonly refusal: string | null;
  readonly flags: readonly string[];
}

/**
 * Whether a City row may be used on this job. The address must match; a point outside the City's extent is flagged and never matched; a point on
 * another parcel than the job's is a mismatch; a parcel that cannot be checked is flagged, not refused; a status that is no signed state cannot be saved.
 */
export function judgeCandidate(f: CandidateFacts): CandidateJudgement {
  const flags: string[] = [];
  if (inCityExtent(f.permitPoint, f.extent) === false) return { usable: false, refusal: OUTSIDE_EXTENT, flags: [OUTSIDE_EXTENT] };
  if (!addressMatches(f.jobAddress, f.permitAddress)) return { usable: false, refusal: ADDRESS_NO_MATCH, flags };
  if (f.parcel === "different") return { usable: false, refusal: PARCEL_MISMATCH, flags: ["The permit's point is not on this job's parcel"] };
  if (f.parcel === "unknown") flags.push("Parcel not checked: no stored parcel at this address");
  if (f.permitPoint === null) flags.push("The permit has no point");
  if (cityStatusToState(f.status) === null) return { usable: false, refusal: `The City's status "${f.status ?? ""}" is not one of the six permit states. Enter it by hand.`, flags };
  return { usable: true, refusal: null, flags };
}

export interface SavedPermitFields {
  readonly permitNumber: string | null;
  readonly status: string | null;
  readonly appliedOn: string | null;
  readonly issuedOn: string | null;
  readonly finaledOn: string | null;
}
export type PermitDifference = { readonly field: keyof SavedPermitFields; readonly from: string | null; readonly to: string };

/** What a result would change on the saved record: each field the result holds a value for that differs. A field the City leaves blank changes nothing (unknown is not zero). */
export function permitDifferences(saved: SavedPermitFields, proposed: SavedPermitFields): PermitDifference[] {
  const out: PermitDifference[] = [];
  for (const field of ["permitNumber", "status", "appliedOn", "issuedOn", "finaledOn"] as const) {
    const to = proposed[field];
    if (field === "status" && statusBehind(saved.status, to)) continue;
    if (to !== null && to !== saved[field]) out.push({ field, from: saved[field], to });
  }
  return out;
}
