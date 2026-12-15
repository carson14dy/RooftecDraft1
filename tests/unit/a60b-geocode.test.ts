import { describe, expect, it } from "vitest";

import { areaQuery, geocode, type GeocodeArea } from "../../server/geocode";

// A60b part 1: the search follows the area. Synthetic coordinates only.
const missoula: GeocodeArea = { name: "Missoula, MT", state: "MT", bbox: [-114.75, 45.95, -113.65, 48.45], dataRegionKey: "us-mt-missoula" };
const siouxFalls: GeocodeArea = { name: "Sioux Falls, SD", state: "SD", bbox: [-97.05, 43.35, -96.45, 43.75], dataRegionKey: "us-sd-sioux-falls" };

const census = (x: number, y: number) => ({ result: { addressMatches: [{ matchedAddress: "123 MAIN ST", coordinates: { x, y } }] } });
function fakeFetch(body: unknown) {
  const urls: URL[] = [];
  const impl = (async (input: URL | string) => {
    const url = new URL(String(input));
    urls.push(url);
    if (url.hostname === "gis.siouxfalls.gov") return new Response(JSON.stringify({ candidates: [] }), { status: 200 });
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  return { impl, urls };
}

describe("geocode follows the area (A60b)", () => {
  it("no area and the Sioux Falls area make the same two requests as before", async () => {
    for (const area of [undefined, siouxFalls]) {
      const f = fakeFetch(census(-96.7, 43.5));
      const r = await geocode("123 Main St", { fetchImpl: f.impl, area });
      expect(f.urls.map((u) => u.hostname).sort()).toEqual(["geocoding.geo.census.gov", "gis.siouxfalls.gov"]);
      expect(f.urls.find((u) => u.hostname !== "gis.siouxfalls.gov")!.searchParams.get("address")).toBe("123 Main St, Sioux Falls, SD");
      expect(r.city.status).toBe("no_match");
    }
  });

  it("Missoula: no City locator, the Census query names the area's city and state", async () => {
    const f = fakeFetch(census(-114.0, 46.87));
    const r = await geocode("123 Main St", { fetchImpl: f.impl, area: missoula });
    expect(f.urls).toHaveLength(1);
    expect(f.urls[0]!.hostname).toBe("geocoding.geo.census.gov");
    expect(f.urls[0]!.searchParams.get("address")).toBe("123 Main St, Missoula, MT");
    expect(r.city).toEqual({ status: "unavailable", candidates: [] });
    expect(r.census.match?.point).toEqual({ lat: 46.87, lng: -114.0 });
  });

  it("sends the query as typed only when it names the area's state after a comma", async () => {
    for (const q of ["123 Main St, MT", "123 Main St, Missoula, Montana", "123 Main St, Hamilton, mt 59840"]) {
      const f = fakeFetch(census(-114.0, 46.87));
      await geocode(q, { fetchImpl: f.impl, area: missoula });
      expect(f.urls[0]!.searchParams.get("address")).toBe(q);
    }
  });

  it("areaQuery: a city after a comma gets the state, a bare street gets city and state, a look-alike is not the state", () => {
    expect(areaQuery("123 Main St, Hamilton", missoula)).toBe("123 Main St, Hamilton, MT");
    expect(areaQuery("123 Main St, Montana", missoula)).toBe("123 Main St, Montana");
    expect(areaQuery("123 Main St, Mtn View", missoula)).toBe("123 Main St, Mtn View, MT");
    expect(areaQuery("123 Main St", missoula)).toBe("123 Main St, Missoula, MT");
    expect(areaQuery("123 Main St Missoula", missoula)).toBe("123 Main St Missoula, Missoula, MT");
  });

  it("a Census match outside the area's box is no match", async () => {
    const f = fakeFetch(census(-96.7, 43.5));
    const r = await geocode("123 Main St", { fetchImpl: f.impl, area: missoula });
    expect(r.census).toEqual({ status: "no_match", match: null });
  });
});
