/**
 * Address search (T6, F1, A23). F1 needs Carson's decision and is built as written:
 *   * the City of Sioux Falls address-point locator goes first; its coordinates are a display value only,
 *     and only its source id (MatchID) and time may be stored (W10, G14);
 *   * the Census Geocoder is the fallback; its point is stored as a draft, and the Census notice is shown;
 *   * named fields only, never outFields=* (§5, CLAUDE.md); neither service needs a key or an account;
 *   * an outage answers "unavailable" within a few seconds, so a manual pin always works (A23).
 */

export const CITY_LOCATOR =
  "https://gis.siouxfalls.gov/arcgis/rest/services/AddressLocators/cityofsf_addresspointlocator/GeocodeServer/findAddressCandidates";
export const CENSUS_GEOCODER = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";
/** The only fields requested from the City locator. */
export const CITY_FIELDS = ["Score", "Match_addr", "Addr_type", "MatchID"] as const;
export const CENSUS_NOTICE = "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.";

export type ServiceStatus = "ok" | "no_match" | "unavailable";

export interface CityCandidate {
  address: string;
  score: number;
  type: string | null;
  sourceId: string | null;
  /** For display only: never stored (W10, G14). */
  display: { lat: number; lng: number };
}

export interface GeocodeResult {
  query: string;
  city: { status: ServiceStatus; candidates: CityCandidate[] };
  census: { status: ServiceStatus; match: { address: string; point: { lat: number; lng: number }; sourceId: string | null } | null };
  notice: string;
}

/** The area a search is held to (A60b). Only Sioux Falls has the City locator; every other area uses the Census geocoder alone. */
export interface GeocodeArea {
  name: string;
  state: string;
  bbox: [number, number, number, number];
  dataRegionKey: string | null;
}

const SIOUX_FALLS_REGION = "us-sd-sioux-falls";

const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska",
  NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
  OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/** The Census query for a search held to a (non-Sioux Falls) area: as typed when it names the area's state after a comma; with the state added when it names a city; with the area's city and state added when it names neither. */
export function areaQuery(q: string, area: Pick<GeocodeArea, "name" | "state">): string {
  const st = area.state.trim().toUpperCase();
  const full = STATE_NAMES[st];
  const names = new RegExp(`,\\s*(${st}${full ? `|${full}` : ""})\\b`, "i");
  if (names.test(q)) return q;
  if (q.includes(",")) return `${q}, ${st}`;
  return `${q}, ${area.name.split(",")[0]!.trim()}, ${st}`;
}

type Fetch = typeof fetch;

async function getJson(fetchImpl: Fetch, url: URL, timeoutMs: number): Promise<any> {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.json();
}

export async function geocode(query: string, options: { fetchImpl?: Fetch; timeoutMs?: number; area?: GeocodeArea } = {}): Promise<GeocodeResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 4000;
  const q = query.trim().slice(0, 200);

  const cityUrl = new URL(CITY_LOCATOR);
  cityUrl.search = new URLSearchParams({
    SingleLine: q,
    outFields: CITY_FIELDS.join(","),
    outSR: "4326",
    maxLocations: "3",
    f: "json",
  }).toString();
  const area = options.area && options.area.dataRegionKey !== SIOUX_FALLS_REGION ? options.area : null;
  const censusUrl = new URL(CENSUS_GEOCODER);
  censusUrl.search = new URLSearchParams({
    address: area ? areaQuery(q, area) : /sioux falls|,\s*sd\b/i.test(q) ? q : `${q}, Sioux Falls, SD`,
    benchmark: "Public_AR_Current",
    format: "json",
  }).toString();

  const [cityRaw, censusRaw] = await Promise.allSettled([area ? Promise.reject(new Error("no City locator for this area")) : getJson(fetchImpl, cityUrl, timeoutMs), getJson(fetchImpl, censusUrl, timeoutMs)]);

  let city: GeocodeResult["city"] = { status: "unavailable", candidates: [] };
  if (cityRaw.status === "fulfilled" && Array.isArray(cityRaw.value?.candidates)) {
    const candidates: CityCandidate[] = cityRaw.value.candidates
      .filter((c: any) => typeof c?.location?.x === "number" && typeof c?.location?.y === "number" && (c.score ?? 0) >= 80)
      .map((c: any) => ({
        address: String(c.attributes?.Match_addr ?? c.address ?? ""),
        score: Number(c.score),
        type: c.attributes?.Addr_type ?? null,
        sourceId: c.attributes?.MatchID === undefined || c.attributes?.MatchID === null || c.attributes?.MatchID === "" ? null : String(c.attributes.MatchID),
        display: { lat: c.location.y, lng: c.location.x },
      }));
    city = { status: candidates.length ? "ok" : "no_match", candidates };
  }

  let census: GeocodeResult["census"] = { status: "unavailable", match: null };
  if (censusRaw.status === "fulfilled" && Array.isArray(censusRaw.value?.result?.addressMatches)) {
    const m = censusRaw.value.result.addressMatches[0];
    const inside = (x: number, y: number) => !area || (x >= area.bbox[0] && x <= area.bbox[2] && y >= area.bbox[1] && y <= area.bbox[3]);
    census =
      m && typeof m.coordinates?.x === "number" && typeof m.coordinates?.y === "number" && inside(m.coordinates.x, m.coordinates.y)
        ? {
            status: "ok",
            match: {
              address: String(m.matchedAddress ?? ""),
              point: { lat: m.coordinates.y, lng: m.coordinates.x },
              sourceId: m.tigerLine?.tigerLineId ? `tiger:${m.tigerLine.tigerLineId}:${m.tigerLine.side ?? ""}` : null,
            },
          }
        : { status: "no_match", match: null };
  }

  return { query: q, city, census, notice: CENSUS_NOTICE };
}
