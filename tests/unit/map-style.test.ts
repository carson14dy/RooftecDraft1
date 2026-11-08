import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";

import liberty from "../../app/map/openfreemap-liberty.json";
import { RULES, rooftecStreetStyle } from "../../app/map/rooftec-style";

// The street map's style (2026-11-08): OpenFreeMap's Liberty, pinned unchanged, with Rooftec's changes made in code.

const style = rooftecStreetStyle();
const layer = (id: string) => style.layers.find((l) => l.id === id);

describe("the Rooftec street map style", () => {
  it("is a valid MapLibre style", () => {
    expect(validateStyleMin(style).map((e) => e.message)).toEqual([]);
  });

  it("keeps the pinned Liberty copy byte for byte: changes go in rooftec-style.ts, and its licence covers that file", () => {
    const sha = createHash("sha256").update(readFileSync("app/map/openfreemap-liberty.json")).digest("hex");
    expect(sha).toBe("408245464e76791801a64393c403433d09e8110eb9516040f8dc2b62584eee2a");
    rooftecStreetStyle();
    expect(liberty.layers.find((l) => l.id === "building")).toHaveProperty("maxzoom", 14);
  });

  it("finds a Liberty layer for every one of its changes, so a newer Liberty cannot drop one silently", () => {
    const ids = liberty.layers.map((l) => l.id);
    for (const [pattern] of RULES) expect(ids.some((id) => pattern.test(id)), String(pattern)).toBe(true);
  });

  it("loads its tiles, sprites and fonts from OpenFreeMap only", () => {
    const urls = [style.sprite, style.glyphs, ...Object.values(style.sources).flatMap((s) => ("url" in s && s.url ? [s.url] : "tiles" in s ? (s.tiles ?? []) : []))];
    expect(urls.length).toBeGreaterThan(2);
    for (const url of urls) expect(String(url)).toMatch(/^https:\/\/tiles\.openfreemap\.org\//);
  });

  it("draws no 3D building: an OpenStreetMap height is never a measurement", () => {
    expect(style.layers.filter((l) => l.type === "fill-extrusion")).toEqual([]);
  });

  it("draws every building flat, with an outline from zoom 15", () => {
    expect(layer("building")).toMatchObject({ type: "fill", minzoom: 13 });
    expect(layer("building")).not.toHaveProperty("maxzoom");
    expect(layer("building_outline")).toMatchObject({ type: "line", "source-layer": "building", minzoom: 15 });
  });

  it("shows house numbers from zoom 17, reading only the house-number field", () => {
    const numbers = layer("housenumber");
    expect(numbers).toMatchObject({ type: "symbol", "source-layer": "housenumber", minzoom: 17 });
    expect(JSON.stringify((numbers as { layout: object }).layout["text-field" as keyof object])).toBe('["to-string",["get","housenumber"]]');
  });

  it("recolours the base: the land, roads and road names take Rooftec's palette", () => {
    expect(layer("background")).toMatchObject({ paint: { "background-color": "#f4f2ee" } });
    expect(layer("road_motorway")).toMatchObject({ paint: { "line-color": "#f3e3c5" } });
    expect(layer("road_trunk_primary")).toMatchObject({ paint: { "line-color": "#ffffff" } });
    expect(layer("highway-name-major")).toMatchObject({ paint: { "text-color": "#4b5563" } });
  });
});
