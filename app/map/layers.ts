/**
 * The map's data layers (MX2): the shared building index as dots, and storms (reports and the radar estimate).
 * MapLibre circle and fill layers over tiles and GeoJSON, never one DOM marker per house.
 *
 * Colours come from the Cream tokens: dots are the accent ochre with a charcoal edge. Storm kinds each have their
 * own colour and are also named in the legend and the tap panel, so colour is never the only signal.
 */

export const BUILDINGS = "rooftec-buildings";
export const BUILDING_LAYERS = {
  clusters: "building-clusters",
  counts: "building-cluster-counts",
  dots: "building-dots",
  selected: "building-selected",
} as const;
export const STORM_REPORTS = "storm-reports";
export const STORM_RADAR = "storm-radar";
export const STORM_LAYERS = { reports: "storm-report-dots", radar: "storm-radar-fill", noCoverage: "storm-radar-nocoverage", radarEdge: "storm-radar-edge" } as const;

const OCHRE = "#C38A29";
const CHARCOAL = "#302D27";
const IVORY = "#FFFCF6";
/** Storm kinds: hail blue, wind olive, tornado red; each also named in words. */
export const STORM_COLOURS = { hail: "#1F5F8B", wind: "#5F6B23", tornado: "#B42318" } as const;
export const RADAR_FILL = "#5B3A8E";
/**
 * Canvass statuses on the dots (MX4): the company's own, set as feature state, never in the shared tiles. Each is also
 * named in words in the drawer, the list and the legend, so colour is never the only signal.
 */
export const CANVASS_COLOURS = {
  not_visited: OCHRE,
  no_answer: "#8A8172",
  not_interested: "#7A3E2E",
  interested: "#2F7D4F",
  inspection_booked: "#14706A",
  do_not_knock: CHARCOAL,
  come_back: "#3F5E8C",
} as const;

/** The building index's map tiles: the app's own address, so the session cookie goes with each request. */
export function buildingTilesUrl(origin: string) {
  return `${origin}/api/buildings/tiles/{z}/{x}/{y}`;
}

/** Adds the building dots: counted clusters to zoom 13, one dot per residential building from zoom 14. */
export function addBuildingLayers(map: any, origin: string) {
  if (map.getSource(BUILDINGS)) return;
  map.addSource(BUILDINGS, {
    type: "vector",
    tiles: [buildingTilesUrl(origin)],
    minzoom: 10,
    maxzoom: 16,
    // Each dot's id becomes its feature id, so the company's canvass status can be set on it in the browser.
    promoteId: { buildings: "id" },
    attribution: "Buildings: USA Structures, ORNL / FEMA (CC BY 4.0)",
  });
  map.addLayer({
    id: BUILDING_LAYERS.clusters,
    type: "circle",
    source: BUILDINGS,
    "source-layer": "clusters",
    maxzoom: 14,
    filter: [">", ["get", "nr"], 0],
    paint: {
      "circle-color": OCHRE,
      "circle-opacity": 0.82,
      "circle-stroke-color": IVORY,
      "circle-stroke-width": 1.5,
      "circle-radius": ["interpolate", ["linear"], ["get", "nr"], 1, 7, 25, 11, 150, 16, 600, 22, 2000, 28],
    },
  });
  map.addLayer({
    id: BUILDING_LAYERS.counts,
    type: "symbol",
    source: BUILDINGS,
    "source-layer": "clusters",
    maxzoom: 14,
    filter: [">", ["get", "nr"], 0],
    layout: { "text-field": ["to-string", ["get", "nr"]], "text-font": ["Noto Sans Bold"], "text-size": 11, "text-allow-overlap": true },
    paint: { "text-color": CHARCOAL },
  });
  map.addLayer({
    id: BUILDING_LAYERS.dots,
    type: "circle",
    source: BUILDINGS,
    "source-layer": "buildings",
    minzoom: 14,
    filter: ["==", ["get", "r"], 1],
    paint: {
      "circle-color": [
        "match",
        ["coalesce", ["feature-state", "status"], "not_visited"],
        "no_answer", CANVASS_COLOURS.no_answer,
        "not_interested", CANVASS_COLOURS.not_interested,
        "interested", CANVASS_COLOURS.interested,
        "inspection_booked", CANVASS_COLOURS.inspection_booked,
        "do_not_knock", CANVASS_COLOURS.do_not_knock,
        "come_back", CANVASS_COLOURS.come_back,
        OCHRE,
      ],
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 14, 3, 16, 5, 18, 7],
      "circle-stroke-color": ["case", ["==", ["feature-state", "status"], "do_not_knock"], IVORY, CHARCOAL],
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 14, 0.5, 17, 1.25],
    },
  });
  map.addLayer({
    id: BUILDING_LAYERS.selected,
    type: "circle",
    source: BUILDINGS,
    "source-layer": "buildings",
    minzoom: 14,
    filter: ["==", ["get", "id"], ""],
    paint: { "circle-color": OCHRE, "circle-radius": 9, "circle-stroke-color": CHARCOAL, "circle-stroke-width": 3 },
  });
}

/** Shows or hides the building layers. While a storm day is on the map the counted clusters step aside, so the reports
 * and radar shade can be read; single dots from zoom 14 stay. */
export function setBuildingsVisible(map: any, on: boolean, clusters = true) {
  for (const id of Object.values(BUILDING_LAYERS)) {
    const show = on && (clusters || (id !== BUILDING_LAYERS.clusters && id !== BUILDING_LAYERS.counts));
    if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", show ? "visible" : "none");
  }
}

/** Puts the company's canvass statuses on the dots and clears the ones no longer given. Returns the ids now set. */
export function setCanvassStatuses(map: any, statuses: Record<string, string>, previous: ReadonlySet<string>): Set<string> {
  if (!map.getSource(BUILDINGS)) return new Set(previous);
  for (const id of previous) {
    if (!(id in statuses)) map.removeFeatureState({ source: BUILDINGS, sourceLayer: "buildings", id }, "status");
  }
  for (const [id, status] of Object.entries(statuses)) map.setFeatureState({ source: BUILDINGS, sourceLayer: "buildings", id }, { status });
  return new Set(Object.keys(statuses));
}

export function setSelectedBuilding(map: any, id: string | null) {
  if (map.getLayer(BUILDING_LAYERS.selected)) map.setFilter(BUILDING_LAYERS.selected, ["==", ["get", "id"], id ?? ""]);
}

/** Adds empty storm sources and their layers; their data is set when a storm day is chosen. */
export function addStormLayers(map: any) {
  if (map.getSource(STORM_REPORTS)) return;
  const empty = { type: "FeatureCollection", features: [] };
  map.addSource(STORM_RADAR, { type: "geojson", data: empty, attribution: "Radar hail: derived from NOAA MRMS" });
  map.addSource(STORM_REPORTS, { type: "geojson", data: empty, attribution: "Storm reports: NOAA/NWS SPC" });
  map.addLayer({ id: STORM_LAYERS.radar, type: "fill", source: STORM_RADAR, filter: ["==", ["get", "kind"], "estimate"], paint: { "fill-color": RADAR_FILL, "fill-opacity": 0.32 } });
  map.addLayer({ id: STORM_LAYERS.noCoverage, type: "fill", source: STORM_RADAR, filter: ["==", ["get", "kind"], "no_coverage"], paint: { "fill-color": "#8A8172", "fill-opacity": 0.3 } });
  map.addLayer({ id: STORM_LAYERS.radarEdge, type: "line", source: STORM_RADAR, filter: ["==", ["get", "kind"], "estimate"], paint: { "line-color": RADAR_FILL, "line-opacity": 0.5, "line-width": 0.5 } });
  map.addLayer({
    id: STORM_LAYERS.reports,
    type: "circle",
    source: STORM_REPORTS,
    paint: {
      "circle-color": ["match", ["get", "kind"], "hail", STORM_COLOURS.hail, "wind", STORM_COLOURS.wind, STORM_COLOURS.tornado],
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 9, 5, 15, 8],
      "circle-stroke-color": IVORY,
      "circle-stroke-width": 2,
    },
  });
}

export function setStormVisible(map: any, which: { reports: boolean; radar: boolean }) {
  const set = (id: string, on: boolean) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
  set(STORM_LAYERS.reports, which.reports);
  set(STORM_LAYERS.radar, which.radar);
  set(STORM_LAYERS.noCoverage, which.radar);
  set(STORM_LAYERS.radarEdge, which.radar);
}

export interface RadarGrid {
  north: number;
  west: number;
  rows: number;
  cols: number;
  di: number;
  dj: number;
  values: number[];
}

/**
 * The radar grid as squares: cells with an estimate above zero, and cells outside radar coverage (−3). Cells with no
 * estimate computed (−1) and zeros are not drawn. While the size bins (WX-1) are unset, every estimate is one shade
 * that says only "above zero: any size, even a trace", with no size; W11's "hail likely" waits for a bin.
 */
export function radarCells(grid: RadarGrid) {
  const features: unknown[] = [];
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const v = grid.values[r * grid.cols + c]!;
      const kind = v > 0 ? "estimate" : v === -3 ? "no_coverage" : null;
      if (!kind) continue;
      const lat = grid.north - r * grid.dj;
      const lng = grid.west + c * grid.di;
      const hy = grid.dj / 2;
      const hx = grid.di / 2;
      features.push({
        type: "Feature",
        properties: { kind },
        geometry: { type: "Polygon", coordinates: [[[lng - hx, lat - hy], [lng + hx, lat - hy], [lng + hx, lat + hy], [lng - hx, lat + hy], [lng - hx, lat - hy]]] },
      });
    }
  }
  return { type: "FeatureCollection", features };
}

export interface ReportPoint {
  id: string;
  kind: "hail" | "wind" | "tornado";
  lat: number;
  lon: number;
  magnitude: number | null;
  fScale: string | null;
  occurredAt: string;
  place: string | null;
  preliminary: boolean;
}

export function reportFeatures(reports: ReportPoint[]) {
  return {
    type: "FeatureCollection",
    features: reports.map((r) => ({ type: "Feature", properties: { id: r.id, kind: r.kind }, geometry: { type: "Point", coordinates: [r.lon, r.lat] } })),
  };
}

/** The nearest feature to a tap among the given layers, within a finger's width: dots are small, fingers are not. */
export function nearestFeature(map: any, point: { x: number; y: number }, layers: string[], radius = 22) {
  const present = layers.filter((id) => map.getLayer(id));
  if (!present.length) return null;
  const hits = map.queryRenderedFeatures([[point.x - radius, point.y - radius], [point.x + radius, point.y + radius]], { layers: present });
  let best: { feature: any; d: number } | null = null;
  for (const f of hits) {
    if (f.geometry?.type !== "Point") continue;
    const p = map.project(f.geometry.coordinates);
    const d = Math.hypot(p.x - point.x, p.y - point.y);
    if (!best || d < best.d) best = { feature: f, d };
  }
  return best?.feature ?? null;
}

// ---- Job pins by pipeline step and storm opportunity leads (Carson, 2026-11-29, decision register part G) ----------

/**
 * The twelve pipeline steps as the pin badges show them: the pinned names and colours (design/canvas/v1/DESIGN.md:16-28,
 * fixtures/canvas/registry.ts STEPS) and the badge symbol rts-<id> (app/ui/StageSprite.tsx). Each badge carries its own
 * glyph and every pin its P-number digits, so colour is never the only signal. Red stays for alerts, never a step.
 */
export const STEP_PINS = {
  "opportunity-leads": { name: "Opportunity Leads", colour: "#2E6BFF" },
  leads: { name: "Leads", colour: "#7A1FC2" },
  inspection: { name: "Inspection", colour: "#FF6800" },
  quote: { name: "Quote", colour: "#FFBA0A" },
  proposal: { name: "Proposal", colour: "#00A0A8" },
  agreement: { name: "Agreement", colour: "#10236C" },
  materials: { name: "Materials", colour: "#6B4A27" },
  install: { name: "Install", colour: "#B3381C" },
  closeout: { name: "Closeout", colour: "#977909" },
  paid: { name: "Paid", colour: "#0FA14A" },
  "follow-up": { name: "Follow Up", colour: "#FF6FB5" },
  "lost-dead": { name: "Lost & Dead", colour: "#7C7C82" },
} as const;
export type StepId = keyof typeof STEP_PINS;

/** The badge symbol of a step (the pinned rts-<id>), or the pinned no-step badge rts-none. */
export const stepBadge = (step: string | null | undefined): string => (step && step in STEP_PINS ? `rts-${step}` : "rts-none");
/** A step's pinned name, or "Callback" for a job counted in no step (the pinned pin's aria name). */
export const stepName = (step: string | null | undefined): string => (step && step in STEP_PINS ? STEP_PINS[step as StepId].name : "Callback");

/** The words an approximate pin carries in its name and card (part G). */
export const APPROXIMATE_PLACE = "Approximate place: address not found on the map";

/** A job pin's spoken name, in the pinned pattern "{P-number}, {step}, {address}" (_shell.logic.ts:2260). */
export function jobPinLabel(p: { id: string; step: string | null; address: string; approximate: boolean; action?: string }): string {
  return `${p.id}, ${stepName(p.step)}, ${p.address}${p.approximate ? `. ${APPROXIMATE_PLACE}` : ""}. ${p.action ?? "Open its card"}`;
}

/** The pinned Opportunity Leads blue (step 1, #2E6BFF), and the letter of a storm opportunity on its mark. */
export const OPPORTUNITY_COLOUR = STEP_PINS["opportunity-leads"].colour;
export const STORM_LETTER = "S";

/**
 * Storm opportunity leads as map features: one point per building, with the storm days it qualified on (a building can
 * qualify on several of the days shown), and its building id as the feature id. No address, owner or contact.
 */
export function opportunityFeatures(rows: ReadonlyArray<{ building: number; at: readonly [number, number]; day: string }>) {
  const by = new Map<number, { at: readonly [number, number]; days: string[] }>();
  for (const r of rows) {
    const x = by.get(r.building);
    if (x) {
      if (!x.days.includes(r.day)) x.days.push(r.day);
    } else by.set(r.building, { at: r.at, days: [r.day] });
  }
  const features = [...by.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([b, x]) => ({ type: "Feature" as const, id: b, properties: { b, days: [...x.days].sort().join(","), s: STORM_LETTER }, geometry: { type: "Point" as const, coordinates: [x.at[0], x.at[1]] as [number, number] } }));
  return { type: "FeatureCollection" as const, features };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Storm day Jul 9, 2025": a storm day is named by the day it starts. */
export function stormDayWords(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return `Storm day ${MONTHS[(m ?? 1) - 1]} ${d}, ${y}`;
}
