// The property page's values (owner-map part 1, 2026-12-14): what GET /api/properties/:id sends, turned into the lines the page draws, and the bodies
// the page's forms send. Pure: no I/O, no React. Roof age is never worked out from entered years, and a value nobody gave stays unknown, never 0.
// A fact is either a fixed word (typed: false, found in the word files) or a typed value (typed: true, shown as it was entered).

export type RoofSystem = "asphalt_shingle" | "low_slope" | "metal" | "other";
export const ROOF_SYSTEMS: readonly RoofSystem[] = ["asphalt_shingle", "low_slope", "metal", "other"];
export const SYSTEM_LABELS: Record<RoofSystem, string> = { asphalt_shingle: "Asphalt shingle", low_slope: "Low slope", metal: "Metal", other: "Other" };
export const STORIES = [1, 2, 3, 4, 5, 6] as const;
export const LAYERS = [0, 1, 2, 3, 4, 5] as const;

export interface Source {
  id: string;
  kind: string;
  givenBy: string;
  claim: string | null;
  evidence: string | null;
}
export interface Entry {
  id: string;
  year: string;
  work: string;
  detail: string | null;
  selected_source_id: string | null;
  selection_reason: string | null;
  revision: number;
  sources: Source[];
}
export interface Section {
  id: string;
  name: string;
  pitch: string | null;
  pitchLow: string | null;
  pitchHigh: string | null;
  pitchHighInclusive: boolean | null;
  pitchLabel: "measured" | "entered" | null;
  pitchSource: string | null;
  stories: number | null;
  layers: number | null;
  system: RoofSystem | null;
  excluded: boolean;
  exclusionReason: string | null;
  revision: number;
}
export interface Structure {
  id: string;
  name: string;
  kind: string;
  revision: number;
  sections: Section[];
}
export interface RelatedProject {
  id: string;
  work_type: string;
  status: string;
  next_action?: string;
  next_action_due?: string;
  repeat_of?: string | null;
}
export interface Property {
  id: string;
  address_line: string | null;
  unit: string | null;
  city: string | null;
  lat: number | null;
  lng: number | null;
  location_source: string;
  location_label: string | null;
  revision: number;
  structures: Structure[];
  projects: RelatedProject[];
  history: Entry[];
}

export interface Fact {
  text: string;
  typed: boolean;
}

/** The address as typed; a pin-only property reads "Pin at lat, lng", and nothing at all reads "Unnamed property". */
export const addressOf = (p: Pick<Property, "address_line" | "unit" | "lat" | "lng">): string =>
  p.address_line ? [p.address_line, p.unit].filter(Boolean).join(", ") : p.lat !== null && p.lng !== null ? `Pin at ${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}` : "Unnamed property";

/** Where the location came from, in words: a pin the Owner placed is entered, the Census point is a draft. */
export function locationText(p: Pick<Property, "location_source">): string {
  if (p.location_source === "manual_pin") return "Manual pin (entered)";
  if (p.location_source === "census_geocoder") return "Census point (draft)";
  if (p.location_source === "city_locator") return "City address match: source id kept, location not stored";
  return "No location yet";
}

/** Roof age is never worked out from entered years: it stays unknown, and this says why. */
export const ageReason = (historyCount: number): string => (historyCount === 0 ? "No roof evidence on file" : "Entries are contractor-entered and not confirmed");

export function evidenceCounts(history: readonly Entry[]) {
  const evidence = history.reduce((n, h) => n + h.sources.length, 0);
  const multi = history.filter((h) => h.sources.length > 1);
  const chosen = multi.filter((h) => h.selected_source_id).length;
  return { evidence, several: multi.length, chosen, selected: multi.length ? `${chosen} of ${multi.length}` : "Not needed" };
}

export const structureKindText = (kind: string): string => (kind === "house" ? "House" : kind === "detached_garage" ? "Detached garage" : "Other structure");

/** A section's pitch exactly as stored (never rounded), how it was taken, and its conditions (S30). A condition nobody recorded says so. */
export function sectionFacts(r: Section): Fact[] {
  const out: Fact[] = [];
  if (r.pitch !== null) out.push({ text: `${r.pitch}/12`, typed: true });
  else if (r.pitchLow !== null && r.pitchHigh !== null) {
    out.push({ text: `${r.pitchLow}–${r.pitchHigh}/12`, typed: true });
    out.push({ text: r.pitchHighInclusive === false ? "top excluded" : "top included", typed: false });
  } else out.push({ text: "Pitch unknown", typed: false });
  if (r.pitchLabel) out.push({ text: r.pitchLabel === "measured" ? "Pitch measured" : "Pitch entered", typed: false });
  if (r.pitchSource && r.pitchSource !== "entered") out.push({ text: r.pitchSource, typed: true });
  out.push({ text: r.stories === null ? "stories not recorded" : `${r.stories} ${r.stories === 1 ? "story" : "stories"}`, typed: false });
  out.push({ text: r.layers === null ? "layers not recorded" : `${r.layers} ${r.layers === 1 ? "layer" : "layers"}`, typed: false });
  out.push({ text: r.system === null ? "system not recorded" : SYSTEM_LABELS[r.system], typed: false });
  if (r.excluded) {
    out.push({ text: "Not in scope", typed: false });
    if (r.exclusionReason) out.push({ text: r.exclusionReason, typed: true });
  }
  return out;
}

// ---------- the forms' bodies ----------

const pick = <T extends number>(list: readonly T[], value: string): T | null => list.find((n) => String(n) === value) ?? null;

/** What the add-section form holds, every value as the text typed (nothing is rounded on the way: the server refuses extra precision). */
export interface SectionFields {
  name: string;
  ranged: boolean;
  pitch: string;
  pitchLow: string;
  pitchHigh: string;
  pitchHighInclusive: boolean;
  pitchLabel: string;
  stories: string;
  layers: string;
  system: string;
}

/** The body of POST /api/structures/:id/sections. A blank pitch is left out (it stays unknown); an unrecorded condition is null. */
export function sectionBody(key: string, f: SectionFields): Record<string, unknown> {
  const label = f.pitchLabel === "entered" ? "entered" : "measured";
  const source = label === "measured" ? "gauge" : "report";
  const pitch: Record<string, unknown> = {};
  if (f.ranged) {
    if (f.pitchLow.trim() || f.pitchHigh.trim())
      Object.assign(pitch, { pitchLow: f.pitchLow.trim(), pitchHigh: f.pitchHigh.trim(), pitchHighInclusive: f.pitchHighInclusive, pitchLabel: label, pitchSource: source });
  } else if (f.pitch.trim()) Object.assign(pitch, { pitch: f.pitch.trim(), pitchLabel: label, pitchSource: source });
  return {
    key,
    name: f.name.trim(),
    ...pitch,
    stories: pick(STORIES, f.stories),
    layers: pick(LAYERS, f.layers),
    system: (ROOF_SYSTEMS as readonly string[]).includes(f.system) ? f.system : null,
  };
}

const t = (v: FormDataEntryValue | null): string => String(v ?? "").trim();

/** The body of POST /api/properties/:id/history. */
export function entryBody(f: FormData) {
  return {
    year: t(f.get("year")),
    work: t(f.get("work")),
    detail: t(f.get("detail")) || undefined,
    source: { kind: t(f.get("kind")), givenBy: t(f.get("givenBy")), claim: t(f.get("claim")) || undefined },
  };
}

/** The body of POST /api/history/:id/sources. */
export function sourceBody(f: FormData) {
  return { kind: t(f.get("kind")), givenBy: t(f.get("givenBy")), claim: t(f.get("claim")) || undefined };
}

/** The body of POST /api/history/:id/select: the reason is required, and the entry's revision is quoted so a stale click is refused. */
export function selectBody(sourceId: string, revision: number, f: FormData) {
  return { sourceId, reason: t(f.get("reason")), revision };
}
