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

/** The part of the current area the place code reads (app/shell/current-area.ts AreaItem): its name ("Missoula, MT") and state. */
export interface AreaLike {
  id: string;
  name: string;
  state: string;
  /** The data region the area reads (server/areas.ts); "us-sd-sioux-falls" is today's Sioux Falls. */
  dataRegionKey?: string | null;
}
/** The area to read city and state from: none for the Sioux Falls area, so a Sioux Falls company gets exactly today's values on every branch. */
export const placeArea = (a?: AreaLike | null): AreaLike | null => (a && a.dataRegionKey !== "us-sd-sioux-falls" ? a : null);
const cityOfArea = (a: AreaLike) => a.name.split(",")[0]!.trim();
const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_m, b: string, c: string) => b + c.toUpperCase());

/** The city and state a Census match names in its own address ("123 MAIN ST, HAMILTON, MT, 59840"); the area's when the address does not say. */
export function censusCityState(address: string, area: AreaLike): { city: string; state: string } {
  const parts = address.split(",").map((x) => x.trim());
  const state = parts[2]?.toUpperCase() ?? "";
  if (parts.length >= 3 && parts[1] && /^[A-Z]{2}$/.test(state)) return { city: titleCase(parts[1]), state };
  return { city: cityOfArea(area), state: area.state };
}

/** The Property part of POST /api/projects for a chosen place. With no area: Sioux Falls, SD as always. */
export function propertyFor(place: Place, areaIn?: AreaLike | null): Record<string, unknown> {
  const area = placeArea(areaIn);
  const city = area ? cityOfArea(area) : "Sioux Falls";
  const state = area ? area.state : "SD";
  if (place.kind === "city") {
    // A City address record only exists for Sioux Falls.
    const p: Record<string, unknown> = { addressLine: place.candidate.address, city: "Sioux Falls", state: "SD", citySourceId: place.candidate.sourceId ?? undefined };
    if (place.census) Object.assign(p, { lat: place.census.point.lat, lng: place.census.point.lng, locationSource: "census_geocoder" });
    return p;
  }
  if (place.kind === "census") {
    const at = area ? censusCityState(place.match.address, area) : { city, state };
    return { addressLine: place.match.address.split(",")[0], city: at.city, state: at.state, lat: place.match.point.lat, lng: place.match.point.lng, locationSource: "census_geocoder" };
  }
  if (place.kind === "typed") return { addressLine: place.text.trim(), city, state };
  return { ...(place.text.trim() && !place.unnamed && place.text.trim() !== PIN_PLACEHOLDER ? { addressLine: place.text.trim(), city } : {}), lat: place.point.lat, lng: place.point.lng, locationSource: "manual_pin", ...(place.building ? { buildingId: place.building } : {}) };
}

/** The same address, as GET /api/duplicates reads it: the fields the create sends, so the two normalize alike. */
export function addressOf(place: Place | null, typed: string, areaIn?: AreaLike | null): { addressLine?: string; city?: string; lat?: number; lng?: number } {
  const area = placeArea(areaIn);
  if (!place) return typed.trim().length >= 3 ? { addressLine: typed.trim(), city: area ? cityOfArea(area) : "Sioux Falls" } : {};
  const p = propertyFor(place, area);
  return {
    ...(typeof p.addressLine === "string" ? { addressLine: p.addressLine } : {}),
    ...(typeof p.city === "string" ? { city: p.city } : {}),
    ...(typeof p.lat === "number" && typeof p.lng === "number" ? { lat: p.lat, lng: p.lng } : {}),
  };
}
