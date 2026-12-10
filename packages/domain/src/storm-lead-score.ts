/**
 * The storm walk list's score (A42a-2). Pure code: no I/O.
 *
 * ported from storm-atlas e969d5e / Storm Atlas 6a338b0 storm_leads.py:102-125 (score), :28 (tiers), :449-452 (order).
 * One difference: hail points round half up (Math.round), where Python's round() rounds half to even, so a 1.75 in report gives 53 here and
 * 52 there. Storm Atlas's radar bins never land on a half; Rooftec's quarter-inch reports can. No tier changes at today's weights.
 *
 * Rules kept with it:
 * - The weights are CNV-1 to CNV-10 of docs/spec/constants.md, read from CONSTANTS; this file holds no number of its own.
 * - Unknown is not zero (invariant 6): a part with no value has points null, and a building with any unknown part has
 *   a null total and no tier. It still lists its known parts, and sorts after every scored building.
 * - A score is a reason to knock, never proof of roof damage, and it never reaches a customer document.
 */

import { CONSTANTS } from "./constants.generated";

const num = (v: string) => Number(v);

/** CNV-1 to CNV-10, as numbers. */
export const STORM_SCORE_WEIGHTS = Object.freeze({
  pointsPerInch: num(CONSTANTS["CNV-1"].pointsPerInch),
  hailCap: num(CONSTANTS["CNV-2"].capPoints),
  permitAfter: num(CONSTANTS["CNV-3"].points),
  recentYears: num(CONSTANTS["CNV-4"].years),
  recentPoints: num(CONSTANTS["CNV-5"].points),
  oldYears: num(CONSTANTS["CNV-6"].years),
  oldPoints: num(CONSTANTS["CNV-7"].points),
  noRecord: num(CONSTANTS["CNV-8"].points),
  tierA: num(CONSTANTS["CNV-9"].floor),
  tierB: num(CONSTANTS["CNV-10"].floor),
});
export type StormScoreWeights = typeof STORM_SCORE_WEIGHTS;

/** The City's permit records begin here (Storm Atlas's `since`); the store is the searched source. */
export const CITY_ROOF_RECORDS_SINCE = 2015;

/** The hail at the building: reported (largest report within 1 km) or radar-estimated; inches null when unknown. */
export interface StormHailInput {
  inches: number | null;
  source: "reported" | "radar" | "unknown";
  /** Words for an unknown part, e.g. "wind report only". */
  why?: string;
}

/** The roof record: the latest completed Roof permit's date, none at a known address, or unknown (no or several parcels, outside the City). */
export type StormRoofInput = { kind: "permit"; date: string } | { kind: "none" } | { kind: "unknown"; why: string };

export interface StormLeadInput {
  /** The storm day, YYYY-MM-DD. */
  stormDay: string;
  hail: StormHailInput | null;
  roof: StormRoofInput;
}

export interface StormScorePart {
  id: "hail" | "roof";
  label: string;
  points: number | null;
}

export interface StormScore {
  parts: StormScorePart[];
  total: number | null;
  tier: "A" | "B" | "C" | null;
}

function hailPart(h: StormHailInput | null, w: StormScoreWeights): StormScorePart {
  if (!h || h.inches === null || !Number.isFinite(h.inches)) return { id: "hail", label: `hail size unknown${h?.why ? ` (${h.why})` : ""}`, points: null };
  const label = h.source === "radar" ? `radar estimate ${h.inches.toFixed(2)} in (not a hail report)` : `hail ${h.inches.toFixed(2)} in reported within 1 km`;
  return { id: "hail", label, points: Math.min(w.hailCap, Math.round(w.pointsPerInch * h.inches)) };
}

function roofPart(r: StormRoofInput, stormDay: string, w: StormScoreWeights): StormScorePart {
  if (r.kind === "unknown") return { id: "roof", label: `roof record unknown: ${r.why}`, points: null };
  if (r.kind === "none") return { id: "roof", label: `no City roof record since ${CITY_ROOF_RECORDS_SINCE}`, points: w.noRecord };
  const last = r.date.slice(0, 10);
  if (last > stormDay) return { id: "roof", label: `Roof permit after the storm (${last})`, points: w.permitAfter };
  const age = Number(stormDay.slice(0, 4)) - Number(last.slice(0, 4));
  if (age <= w.recentYears) return { id: "roof", label: `Roof permit ${age} yr before the storm (${last})`, points: w.recentPoints };
  if (age >= w.oldYears) return { id: "roof", label: `Last Roof permit ${age} yr before the storm (${last})`, points: w.oldPoints };
  return { id: "roof", label: `Roof permit ${age} yr before the storm (${last})`, points: 0 };
}

/** The score of one building: its parts, the total and the tier; null total and tier when any part is unknown. */
export function scoreStormLead(input: StormLeadInput, weights: StormScoreWeights = STORM_SCORE_WEIGHTS): StormScore {
  const parts = [hailPart(input.hail, weights), roofPart(input.roof, input.stormDay, weights)];
  if (parts.some((p) => p.points === null)) return { parts, total: null, tier: null };
  const total = parts.reduce((t, p) => t + (p.points as number), 0);
  return { parts, total, tier: total >= weights.tierA ? "A" : total >= weights.tierB ? "B" : "C" };
}

export interface StormLeadOrderKey {
  building: string;
  total: number | null;
  hailInches: number | null;
  addressKey: string | null;
}

const cmpText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** Null after every value. */
const cmpNullLast = <T>(a: T | null, b: T | null, f: (x: T, y: T) => number) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : f(a, b));

/** The order: score high to low, then hail inches high to low, then the address key, then the building id. Unknown scores last. */
export function compareStormLeads(a: StormLeadOrderKey, b: StormLeadOrderKey): number {
  return (
    cmpNullLast(a.total, b.total, (x, y) => y - x) ||
    cmpNullLast(a.hailInches, b.hailInches, (x, y) => y - x) ||
    cmpNullLast(a.addressKey, b.addressKey, cmpText) ||
    cmpText(a.building, b.building)
  );
}
