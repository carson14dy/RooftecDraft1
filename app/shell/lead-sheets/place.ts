// The place a New lead is for (P-15 "Where"): a City address record, a Census match, the address as typed, or a pin from the map. Pure: no I/O. The address search
// is GET /api/geocode (F1, A23): the City locator first, the Census Geocoder second; the City's coordinates are a display value and are never sent for storing.
export interface CityCandidate {
  address: string;
  score: number;
  sourceId: string | null;
  display: { lat: number; lng: number };
}
export interface CensusMatch {
  address: string;
  point: { lat: number; lng: number };
  sourceId: string | null;
}
export interface Geocode {
  city: { status: "ok" | "no_match" | "unavailable"; candidates: CityCandidate[] };
  census: { status: "ok" | "no_match" | "unavailable"; match: CensusMatch | null };
  notice: string;
}

/** The words a pin carries when no address came with it (new-lead.ts says them through `t`); only these exact words, or the `unnamed` mark, are no address. */
export const PIN_PLACEHOLDER = "Pin set on the map";

export type Place =
  | { kind: "city"; text: string; candidate: CityCandidate; census: CensusMatch | null }
  | { kind: "census"; text: string; match: CensusMatch }
  | { kind: "typed"; text: string }
  | { kind: "pin"; text: string; point: { lat: number; lng: number }; building: string | null; unnamed?: boolean };

/** The Property part of POST /api/projects for a chosen place. */
export function propertyFor(place: Place): Record<string, unknown> {
  if (place.kind === "city") {
    const p: Record<string, unknown> = { addressLine: place.candidate.address, city: "Sioux Falls", state: "SD", citySourceId: place.candidate.sourceId ?? undefined };
    if (place.census) Object.assign(p, { lat: place.census.point.lat, lng: place.census.point.lng, locationSource: "census_geocoder" });
    return p;
  }
  if (place.kind === "census") return { addressLine: place.match.address.split(",")[0], city: "Sioux Falls", state: "SD", lat: place.match.point.lat, lng: place.match.point.lng, locationSource: "census_geocoder" };
  if (place.kind === "typed") return { addressLine: place.text.trim(), city: "Sioux Falls", state: "SD" };
  return { ...(place.text.trim() && !place.unnamed && place.text.trim() !== PIN_PLACEHOLDER ? { addressLine: place.text.trim(), city: "Sioux Falls" } : {}), lat: place.point.lat, lng: place.point.lng, locationSource: "manual_pin", ...(place.building ? { buildingId: place.building } : {}) };
}

/** The same address, as GET /api/duplicates reads it: the fields the create sends, so the two normalize alike. */
export function addressOf(place: Place | null, typed: string): { addressLine?: string; city?: string; lat?: number; lng?: number } {
  if (!place) return typed.trim().length >= 3 ? { addressLine: typed.trim(), city: "Sioux Falls" } : {};
  const p = propertyFor(place);
  return {
    ...(typeof p.addressLine === "string" ? { addressLine: p.addressLine } : {}),
    ...(typeof p.city === "string" ? { city: p.city } : {}),
    ...(typeof p.lat === "number" && typeof p.lng === "number" ? { lat: p.lat, lng: p.lng } : {}),
  };
}
