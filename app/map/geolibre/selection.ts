// Adapted from GeoLibre (opengeos/geolibre), commit 28c9a8a0d0a1 (v3.10.1, 2026-11-26), file
// packages/map/src/feature-selection.ts (selectionModeFromModifiers, the camera handler list and suspendedCameraHandlers)
// and the pattern of packages/map/src/map-feature-selection.ts. MIT License, Copyright (c) 2026 Qiusheng Wu: see
// app/map/LICENSE-geolibre.md.
// Rooftec changes (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.3 G2, G3): no zustand store and no
// window event; the shapes are Rooftec's (the lasso as a freehand or tapped ring); dots are tested with Rooftec's
// pointsInRing (app/map/geometry.ts), not @turf/boolean-intersects, so a dot exactly on the edge counts as outside; the
// scan is capped as GeoLibre caps it.

import { pointsInRing, type Position } from "../geometry";

/** How a new lasso combines with the buildings already selected. */
export type SelectionMode = "new" | "add" | "remove" | "intersect";

/** The MapLibre camera interactions a drawing gesture suspends. */
export const CAMERA_HANDLERS = ["dragPan", "boxZoom", "doubleClickZoom", "scrollZoom", "keyboard", "dragRotate", "touchZoomRotate", "touchPitch"] as const;
export type CameraHandlerName = (typeof CAMERA_HANDLERS)[number];

/**
 * The camera interactions a tool suspends while it is active. A drawn shape freezes the camera outright, as GeoLibre
 * does: a scroll-wheel zoom between two taps would leave the earlier corners pointing at different ground. Select keeps
 * the camera live, all but box zoom, which claims Shift+drag and would swallow a Shift+tap.
 */
export function suspendedCameraHandlers(drawing: boolean): readonly CameraHandlerName[] {
  return drawing ? CAMERA_HANDLERS : ["boxZoom"];
}

/** GeoLibre's keyboard modifiers for a selection gesture: Shift adds, Alt removes, Shift and Alt keep the overlap. */
export function selectionModeFromModifiers(shiftKey: boolean, altKey: boolean, fallback: SelectionMode = "new"): SelectionMode {
  if (shiftKey && altKey) return "intersect";
  if (shiftKey) return "add";
  if (altKey) return "remove";
  return fallback;
}

/** Most dots scanned for one lasso, as GeoLibre caps its scan (MAX_SELECTION_SCAN_FEATURES). */
export const MAX_SELECTION_SCAN = 250_000;

export interface SelectionResult {
  /** The ids selected after the gesture, in the order of `items`. */
  ids: string[];
  /** True when the scan stopped at MAX_SELECTION_SCAN, so the count covers only part of the shape. */
  partial: boolean;
}

/** Combines a lasso ring with the current selection, by mode. */
export function applySelection<T extends { id: string; position: Position }>(
  items: readonly T[],
  ring: readonly Position[],
  mode: SelectionMode,
  current: ReadonlySet<string>,
): SelectionResult {
  const partial = items.length > MAX_SELECTION_SCAN;
  const inside = new Set(pointsInRing(partial ? items.slice(0, MAX_SELECTION_SCAN) : items, ring).map((i) => i.id));
  const keep = (id: string) => {
    if (mode === "new") return inside.has(id);
    if (mode === "add") return current.has(id) || inside.has(id);
    if (mode === "remove") return current.has(id) && !inside.has(id);
    return current.has(id) && inside.has(id);
  };
  return { ids: items.filter((i) => keep(i.id)).map((i) => i.id), partial };
}
