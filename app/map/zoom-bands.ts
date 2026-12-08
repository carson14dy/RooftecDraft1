/**
 * The map's three zoom levels on the live map (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md B5, T3, T7, T8,
 * K8). The pinned design has three levels, Town, District and Roof, numbered 0, 1 and 2 as its kitMapV.z is, so the
 * board's own code keeps reading them. On the live map they are zoom bands: Town below z14 (counted bubbles), District
 * from z14 to below z17 (one dot per building), Roof from z17 (footprints with the dots on top). "+" is disabled at
 * z19 and "−" at z10. Pure code.
 */

/** 0 Town, 1 District, 2 Roof: the pinned kitMapV.z values. */
export type Band = 0 | 1 | 2;

export const BANDS = [
  { band: 0, name: "Town", from: -Infinity, below: 14, entryZoom: 12 },
  { band: 1, name: "District", from: 14, below: 17, entryZoom: 14 },
  { band: 2, name: "Roof", from: 17, below: Infinity, entryZoom: 17 },
] as const satisfies ReadonlyArray<{ band: Band; name: string; from: number; below: number; entryZoom: number }>;

/** The zoom the Maps page opens at, around the device's location or the company's (constants.md MAP-1; District band). */
export const OPEN_ZOOM = 15;

/** The closest and farthest zooms (B5: the draft pack's minZoom is 10). */
export const ZOOM_LIMITS = { min: 10, max: 19 } as const;

/** The band a zoom falls in: Town z < 14, District 14 ≤ z < 17, Roof z ≥ 17. */
export function bandOf(zoom: number): Band {
  if (zoom >= BANDS[2].from) return 2;
  if (zoom >= BANDS[1].from) return 1;
  return 0;
}

/** The zoom the map eases to when a band is chosen: 12, 14 or 17. */
export function bandEntryZoom(band: Band): number {
  return BANDS[band].entryZoom;
}

/** Whether "+" and "−" are disabled at a zoom (T3), with a hair of slack for an ease that stops just short. */
export function zoomButtons(zoom: number): { maxed: boolean; minned: boolean } {
  return { maxed: zoom >= ZOOM_LIMITS.max - 1e-6, minned: zoom <= ZOOM_LIMITS.min + 1e-6 };
}

/**
 * The status line under the map for a band (T8; pinned Maps.dc.html l.8495, word for word). `n` is the number of
 * buildings drawn in view, printed as the pinned code prints it; Town names no number.
 */
export function statusLine(band: Band, n: number): string {
  if (band === 1) return "District view: " + n + " buildings drawn as dots. Tap a dot to open it.";
  if (band === 2) return "Roof view: footprints, " + n + " in view. The open building is ringed.";
  return "Town view. Zoom in to see buildings one by one.";
}

/**
 * A live count bubble's words (O3, Proposed live form): the pinned Town index bubble "{area}: {n} residential buildings
 * in the index. Zoom in" without the area, which a live cluster does not have. The bubbles are drawn on the canvas,
 * which screen readers do not see, so the screen speaks these for a bubble it picks (pickAt's cluster hit carries the
 * count), for example in the status line. n is printed as the pinned code prints it (en-US thousands).
 */
export function clusterWords(n: number): string {
  return Number(n).toLocaleString("en-US") + " residential buildings in the index. Zoom in";
}

/** T7, pinned: a tap with no building within a finger's width. */
export const NO_BUILDING_HERE = "No building here. Tap a dot, or zoom out.";
/** T7, pinned: Enter or Space before an arrow key has picked a building. */
export const PICK_A_BUILDING_FIRST = "Press an arrow key to pick a building first.";

/**
 * The map box's screen-reader label, live form (K8): the pinned label without "drawn". The arrow-key sentence shows
 * only while building dots are on.
 */
export function liveMapLabel(dotsOn: boolean): string {
  return "Map of Sioux Falls. Drag to move it. " + (dotsOn ? "Arrow keys step through the buildings in view and Enter opens one; " : "") + "Shift and an arrow key move the map; plus and minus zoom.";
}
