import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";

import {
  AERIAL_LAYER_ID,
  AERIAL_SOURCE,
  flightWords,
  NAIP_SERVICE,
  photoQueryUrl,
  readPhotoAnswer,
  readPhotoName,
  withAerial,
} from "../../app/map/aerial";
import { rooftecStreetStyle } from "../../app/map/rooftec-style";

// The aerial view (2026-11-08): USDA NAIP 2023, view only, with its flight date before anyone relies on it (Dec. 3).

describe("the aerial photo layer", () => {
  const style = withAerial(rooftecStreetStyle());
  const ids = style.layers.map((l) => l.id);

  it("keeps the style valid", () => {
    expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
  });

  it("is hidden until Aerial photo is picked", () => {
    expect(style.layers.find((l) => l.id === AERIAL_LAYER_ID)).toMatchObject({ type: "raster", layout: { visibility: "none" } });
  });

  it("covers every drawn shape, buildings included, and sits under the street names and house numbers", () => {
    const at = ids.indexOf(AERIAL_LAYER_ID);
    expect(at).toBeGreaterThan(0);
    // Found on 2026-11-08: under the first label, the photo sat below Liberty's buildings, which hid the roofs.
    expect(style.layers.slice(at + 1).filter((l) => l.type !== "symbol").map((l) => l.id)).toEqual([]);
    for (const id of ["building", "building_outline", "road_minor", "water"]) expect(ids.indexOf(id), id).toBeLessThan(at);
    for (const id of ["housenumber", "highway-name-minor", "highway-name-major", "label_city"]) expect(ids.indexOf(id), id).toBeGreaterThan(at);
  });

  it("asks only the federal NAIP 2023 service for its images, and credits USDA", () => {
    expect(NAIP_SERVICE).toBe("https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP2023_CONUS/ImageServer");
    for (const url of AERIAL_SOURCE.tiles ?? []) expect(url.startsWith(`${NAIP_SERVICE}/exportImage?`)).toBe(true);
    expect(AERIAL_SOURCE.attribution).toBe("Aerial photo: USDA NAIP 2023");
  });
});

describe("the photo's flight date", () => {
  it("is asked for with named fields only, never outFields=* (CLAUDE.md, plan §5)", () => {
    const url = new URL(photoQueryUrl({ lat: 43.546, lng: -96.729 }));
    expect(url.origin + url.pathname).toBe(`${NAIP_SERVICE}/query`);
    expect(url.searchParams.get("outFields")).toBe("name,resolution");
    expect(url.searchParams.get("returnGeometry")).toBe("false");
    expect(url.searchParams.get("geometry")).toBe("-96.729,43.546");
    expect(url.toString()).not.toContain("*");
  });

  it("is read from the photo's name: m_4309627_sw_14_060_20230919_20231127 was flown 2023-09-19 at 0.6 m", () => {
    expect(readPhotoName("m_4309627_sw_14_060_20230919_20231127")).toEqual({ date: "2023-09-19", metresPerPixel: 0.6 });
    expect(readPhotoName("m_4309627_sw_14_030_20230919")).toEqual({ date: "2023-09-19", metresPerPixel: 0.3 });
  });

  it("gives no date for a name that does not read that way, or an impossible day", () => {
    for (const name of ["CRF_SD_2023", "CRF_NAIP2023_M_v6", "m_4309627_sw_14_060_20230931_20231127", "m_4309627_sw_14_060_2023091", ""]) {
      expect(readPhotoName(name), name).toBeNull();
    }
  });

  it("reads the catalog's answer: state mosaics are skipped, and two flights read as a range", () => {
    const answer = (...names: string[]) => ({ features: names.map((name) => ({ attributes: { name, resolution: 0.6 } })) });
    expect(readPhotoAnswer(answer("CRF_SD_2023", "m_4309627_sw_14_060_20230919_20231127"))).toEqual({ dates: ["2023-09-19"], metresPerPixel: 0.6 });
    const two = readPhotoAnswer(answer("m_4309627_sw_14_060_20230919_20231127", "m_4309627_se_14_060_20230918_20231127"))!;
    expect(two.dates).toEqual(["2023-09-18", "2023-09-19"]);
    expect(flightWords(two)).toBe("September 18, 2023 to September 19, 2023");
    expect(flightWords({ dates: ["2023-09-19"], metresPerPixel: 0.6 })).toBe("September 19, 2023");
  });

  it("is unknown, never guessed, when the answer names no readable photo or is not an answer (invariant 6)", () => {
    expect(readPhotoAnswer({ features: [] })).toBeNull();
    expect(readPhotoAnswer({ features: [{ attributes: { name: "CRF_SD_2023" } }] })).toBeNull();
    expect(readPhotoAnswer({ error: { code: 500 } })).toBeNull();
    expect(readPhotoAnswer(null)).toBeNull();
  });
});
