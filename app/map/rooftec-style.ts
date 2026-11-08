import type { LayerSpecification, StyleSpecification } from "maplibre-gl";

import liberty from "./openfreemap-liberty.json";

/**
 * Rooftec's street map (2026-11-08). The base is OpenFreeMap's Liberty style, kept unchanged in
 * openfreemap-liberty.json (its licence: LICENSE-openfreemap-liberty.md). Every Rooftec change is made here, so the
 * changes read in one place and the pinned copy can be compared with a newer Liberty:
 *  - a quiet, warm-neutral palette, so colour stays on the app's own pins (design draft #1: colour on data and status);
 *  - buildings drawn flat with an outline at every zoom from 13, for finding a roof. Liberty's 3D buildings are left
 *    out: their heights are OpenStreetMap tags or a default guess, and a 3D height is never a measurement
 *    (docs/research/map-imagery-terrain.md);
 *  - house numbers from zoom 17, so a roof can be matched to its address.
 * Tiles, sprites and fonts still come from OpenFreeMap, and MapLibre shows their attribution (§18).
 */

export const PALETTE = {
  land: "#f4f2ee",
  residential: "#eeebe5",
  park: "#dce5cf",
  wood: "#d3dec6",
  grass: "#dfe7d4",
  institution: "#ece8df",
  sand: "#eee8d5",
  aeroway: "#e8e5df",
  water: "#bcd1e3",
  waterway: "#a7c2da",
  road: "#ffffff",
  minorCasing: "#d9d4cc",
  majorCasing: "#bcb4a7",
  motorway: "#f3e3c5",
  motorwayCasing: "#cdb184",
  rail: "#c3beb6",
  building: "#e3ded5",
  buildingEdge: "#c2b9aa",
  buildingLine: "#a99f8f",
  houseNumber: "#6f675c",
  halo: "#ffffff",
  placeLabel: "#1f2937",
  roadLabel: "#4b5563",
  pathLabel: "#8a8273",
  poiLabel: "#6b7280",
  waterLabel: "#4a6680",
} as const;

const P = PALETTE;
const ROAD = "(?:tunnel|road|bridge)";
const re = (source: string) => new RegExp(`^${source}$`);

/** Paint changes by Liberty layer id; the first matching rule applies. A test checks each still finds a layer. */
export const RULES: ReadonlyArray<readonly [RegExp, Record<string, unknown>]> = [
  [re("background"), { "background-color": P.land }],
  [re("park"), { "fill-color": P.park, "fill-outline-color": P.park }],
  [re("park_outline"), { "line-color": P.park }],
  [re("landuse_residential"), { "fill-color": P.residential }],
  [re("landcover_wood"), { "fill-color": P.wood }],
  [re("landcover_grass"), { "fill-color": P.grass }],
  [re("landuse_(?:pitch|track|cemetery)"), { "fill-color": P.grass }],
  [re("landuse_(?:hospital|school)"), { "fill-color": P.institution }],
  [re("landcover_sand"), { "fill-color": P.sand }],
  [re("aeroway_fill"), { "fill-color": P.aeroway }],
  [re("aeroway_(?:runway|taxiway)"), { "line-color": P.road }],
  [re("water"), { "fill-color": P.water }],
  [re("waterway_(?:tunnel|river|other)"), { "line-color": P.waterway }],
  [re(`${ROAD}_motorway(?:_link)?_casing`), { "line-color": P.motorwayCasing }],
  [re(`${ROAD}_(?:link|secondary_tertiary|trunk_primary)_casing`), { "line-color": P.majorCasing }],
  [re(`${ROAD}_(?:service_track|minor|street|path_pedestrian)_casing`), { "line-color": P.minorCasing }],
  [re(`${ROAD}_motorway(?:_link)?`), { "line-color": P.motorway }],
  [re(`${ROAD}_(?:link|secondary_tertiary|trunk_primary|service_track|minor|street|path_pedestrian)`), { "line-color": P.road }],
  [re(`${ROAD}_(?:major|transit)_rail(?:_hatching)?`), { "line-color": P.rail }],
  [re("building"), { "fill-color": P.building, "fill-outline-color": P.buildingEdge }],
  [re("waterway_line_label|water_name_(?:point|line)_label"), { "text-color": P.waterLabel, "text-halo-color": P.halo }],
  [re("poi_(?:r1|r7|r20|transit)"), { "text-color": P.poiLabel, "text-halo-color": P.halo, "icon-opacity": 0.7 }],
  [re("airport"), { "text-color": P.poiLabel, "text-halo-color": P.halo }],
  [re("highway-name-path"), { "text-color": P.pathLabel, "text-halo-color": P.halo }],
  [re("highway-name-(?:minor|major)"), { "text-color": P.roadLabel, "text-halo-color": P.halo, "text-halo-width": 1.5 }],
  [re("label_(?:village|town|city|city_capital|country_[123])"), { "text-color": P.placeLabel, "text-halo-color": P.halo }],
  [re("label_(?:other|state)"), { "text-color": P.roadLabel, "text-halo-color": P.halo }],
];

/** A thin line round each building from zoom 15, firmer as the map zooms in on a roof. */
const BUILDING_OUTLINE: LayerSpecification = {
  id: "building_outline",
  type: "line",
  source: "openmaptiles",
  "source-layer": "building",
  minzoom: 15,
  paint: { "line-color": P.buildingLine, "line-width": ["interpolate", ["linear"], ["zoom"], 15, 0.5, 18, 1.25] },
};

/** House numbers from zoom 17, reading only the OpenMapTiles `housenumber` field. */
const HOUSE_NUMBERS: LayerSpecification = {
  id: "housenumber",
  type: "symbol",
  source: "openmaptiles",
  "source-layer": "housenumber",
  minzoom: 17,
  layout: {
    "text-field": ["to-string", ["get", "housenumber"]],
    "text-font": ["Noto Sans Regular"],
    "text-size": ["interpolate", ["linear"], ["zoom"], 17, 11, 19, 13],
  },
  paint: { "text-color": P.houseNumber, "text-halo-color": P.halo, "text-halo-width": 1.5 },
};

function recolor(layer: LayerSpecification): LayerSpecification {
  const rule = RULES.find(([pattern]) => pattern.test(layer.id));
  if (!rule) return layer;
  return { ...layer, paint: { ...(layer as { paint?: object }).paint, ...rule[1] } } as LayerSpecification;
}

/** The Rooftec street style, built fresh from the pinned Liberty copy each call (the copy itself is never changed). */
export function rooftecStreetStyle(): StyleSpecification {
  const base = structuredClone(liberty) as unknown as StyleSpecification;
  const layers: LayerSpecification[] = [];
  for (const layer of base.layers) {
    if (layer.type === "fill-extrusion") continue;
    if (layer.id === "poi_r20") layers.push(HOUSE_NUMBERS);
    const next = recolor(layer);
    if (next.id === "building") {
      // Liberty stops the flat buildings at zoom 14, where its 3D buildings take over.
      const { maxzoom: _drop, ...flat } = next;
      layers.push(flat as LayerSpecification, BUILDING_OUTLINE);
      continue;
    }
    layers.push(next);
  }
  return { ...base, name: "Rooftec streets", layers };
}
