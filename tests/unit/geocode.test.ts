import { describe, expect, it } from "vitest";

import { CENSUS_NOTICE, CITY_FIELDS, geocode } from "../../server/geocode";

// T6, F1, A23. Fixtures copy the two services' response shapes with synthetic coordinates: the City's own
// coordinates are a display value and are not kept anywhere, including test fixtures (W10, G14).
const cityResponse = {
  spatialReference: { wkid: 4326 },
  candidates: [
    { address: "100 EXAMPLE AVE", location: { x: -96.7, y: 43.5 }, score: 100, attributes: { Score: 100, Match_addr: "100 EXAMPLE AVE", Addr_type: "PointAddress", MatchID: "12345" } },
    { address: "100 EXAMPLE CT", location: { x: -96.71, y: 43.51 }, score: 62, attributes: { Score: 62, Match_addr: "100 EXAMPLE CT", Addr_type: "StreetAddress" } },
  ],
};
const censusResponse = {
  result: { addressMatches: [{ matchedAddress: "100 EXAMPLE AVE, SIOUX FALLS, SD, 57105", coordinates: { x: -96.7004, y: 43.4997 }, tigerLine: { tigerLineId: "999", side: "R" } }] },
};

function fakeFetch(handlers: { city?: () => unknown; census?: () => unknown }) {
  const urls: URL[] = [];
  const impl = (async (input: URL | string) => {
    const url = new URL(String(input));
    urls.push(url);
    const handler = url.hostname === "gis.siouxfalls.gov" ? handlers.city : handlers.census;
    if (!handler) throw new Error("network down");
    const body = handler();
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { impl, urls };
}

describe("geocode (F1)", () => {
  it("asks the City for named fields only, never all of them", async () => {
    const f = fakeFetch({ city: () => cityResponse, census: () => censusResponse });
    await geocode("100 Example Ave", { fetchImpl: f.impl });
    const city = f.urls.find((u) => u.hostname === "gis.siouxfalls.gov")!;
    expect(city.searchParams.get("outFields")).toBe(CITY_FIELDS.join(","));
    expect(city.searchParams.get("outFields")).not.toContain("*");
    expect(city.searchParams.get("outSR")).toBe("4326");
  });

  it("returns the City match for display and the Census point as a storable draft", async () => {
    const f = fakeFetch({ city: () => cityResponse, census: () => censusResponse });
    const r = await geocode("100 Example Ave", { fetchImpl: f.impl });
    expect(r.city.status).toBe("ok");
    expect(r.city.candidates).toEqual([
      { address: "100 EXAMPLE AVE", score: 100, type: "PointAddress", sourceId: "12345", display: { lat: 43.5, lng: -96.7 } },
    ]);
    expect(r.census).toEqual({
      status: "ok",
      match: { address: "100 EXAMPLE AVE, SIOUX FALLS, SD, 57105", point: { lat: 43.4997, lng: -96.7004 }, sourceId: "tiger:999:R" },
    });
    expect(r.notice).toBe(CENSUS_NOTICE);
  });

  it("adds the city to a Census query only when it is missing", async () => {
    const f = fakeFetch({ city: () => cityResponse, census: () => censusResponse });
    await geocode("100 Example Ave", { fetchImpl: f.impl });
    expect(f.urls.find((u) => u.hostname !== "gis.siouxfalls.gov")!.searchParams.get("address")).toBe("100 Example Ave, Sioux Falls, SD");
  });

  it("falls back to the Census point when the City is down", async () => {
    const f = fakeFetch({ census: () => censusResponse });
    const r = await geocode("100 Example Ave", { fetchImpl: f.impl });
    expect(r.city).toEqual({ status: "unavailable", candidates: [] });
    expect(r.census.status).toBe("ok");
  });

  it("answers unavailable for both when the network is down, so a manual pin still works (A23)", async () => {
    const f = fakeFetch({});
    const r = await geocode("100 Example Ave", { fetchImpl: f.impl });
    expect(r.city.status).toBe("unavailable");
    expect(r.census.status).toBe("unavailable");
  });

  it("gives up on a slow service within the timeout", async () => {
    const slow = (async (_: URL | string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("timeout"))))) as typeof fetch;
    const started = Date.now();
    const r = await geocode("100 Example Ave", { fetchImpl: slow, timeoutMs: 100 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(r.city.status).toBe("unavailable");
  });

  it("reports no match when the services find nothing", async () => {
    const f = fakeFetch({ city: () => ({ candidates: [] }), census: () => ({ result: { addressMatches: [] } }) });
    const r = await geocode("nowhere", { fetchImpl: f.impl });
    expect(r.city.status).toBe("no_match");
    expect(r.census.status).toBe("no_match");
  });
});
