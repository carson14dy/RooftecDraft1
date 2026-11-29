// K17, the map base (A6): the drawn town with its three zoom levels (town bubbles, district dots, roof footprints),
// Street and Aerial photo, drag and Shift with the arrow keys to move it, plus and minus to zoom, and the arrow keys
// to step through the buildings in view. The markup is the generated KIT:MAP block, unchanged
// (app/ui/generated/_shell/KitMap.tsx); the view's rules are here, ported from the shell template's kitMapZoom,
// kitMapMove and kitMapKey. The buildings, the pins and the hail path are data (A41, A42); the live map area is
// MapLibre (A41) where Carson's dated line lets it differ (plan 1.5, allowed differences).
//
// The block types two data facts in its markup, not as holes: the Aerial caption's flight date ("Aerial photo flown
// September 19, 2023 …") and the office pin's label ("Office, Sioux Falls"). The real map reads the flight date per
// place and can show a range (app/map/aerial.ts), so no production route draws this block until A41 makes both holes
// (open items, found by A6).
import { useState, type ReactNode } from "react";

import { KitMap as Block } from "../ui/generated/_shell/KitMap";
import type { Bag } from "../ui/runtime";

/** The view: the zoom level (0 town, 1 districts, 2 roofs) and the centre, in the drawing's 0 to 1,000 units. */
export interface MapView {
  z: number;
  cx: number;
  cy: number;
  cur?: string | null;
  /** The status line's message for the last press ("No building here…"); any move or zoom clears it. */
  msg?: string;
}

export const MAX_ZOOM = 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * A zoom to `z` (kept to 0 to 2), centred on (x, y) when given; at the town level no building stays picked. The status
 * message goes: the status line says the new level's words, as the design's kitMapZoom does.
 */
export function zoomTo<V extends MapView>(v: V, z: number, x?: number, y?: number): V {
  const nz = clamp(z, 0, MAX_ZOOM);
  return { ...v, z: nz, cx: x === undefined ? v.cx : clamp(x, 0, 1000), cy: y === undefined ? v.cy : clamp(y, 0, 1000), msg: "", cur: nz ? (v.cur ?? null) : null };
}

/** How far a drag moves before it is a drag and not a press (px). */
export const DRAG_PX = 5;

/** The centre after a drag of (dx, dy) pixels at `ppu` pixels per unit, from where the drag started; kept on the map. */
export function dragTo(start: { cx: number; cy: number }, dx: number, dy: number, ppu: number): { cx: number; cy: number; msg: "" } {
  return { cx: clamp(start.cx - dx / ppu, 0, 1000), cy: clamp(start.cy - dy / ppu, 0, 1000), msg: "" };
}

/** Whether a pointer that moved (dx, dy) since it went down is a drag (DRAG_PX or more), not a press. */
export function isDrag(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) >= DRAG_PX;
}

/** Shift and an arrow key: the map moves by 15 % of the view (uw by uh units) that way, kept on the map. */
export function panBy(v: { cx: number; cy: number }, key: string, uw: number, uh: number): { cx: number; cy: number; msg: "" } | null {
  const a = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[key];
  if (!a) return null;
  return { cx: clamp(v.cx + a[0] * uw * 0.15, 0, 1000), cy: clamp(v.cy + a[1] * uh * 0.15, 0, 1000), msg: "" };
}

/** The buildings in view, in the order the arrow keys step through them: top to bottom, then left to right. */
export function inViewOrder<B extends { x: number; y: number }>(list: readonly B[], view: { x0: number; y0: number; uw: number; uh: number }): B[] {
  return list.filter((b) => b.x >= view.x0 && b.x <= view.x0 + view.uw && b.y >= view.y0 && b.y <= view.y0 + view.uh).sort((a, b) => a.y - b.y || a.x - b.x);
}

/** The status line's message when Enter is pressed at a zoom with no building picked. */
export const PICK_FIRST = "Press an arrow key to pick a building first.";

/** An arrow key without Shift: the next or previous building in view (`list`, top to bottom), wrapping round. */
export function stepBuilding(list: { id: string }[], cur: string | null | undefined, key: string): string | null {
  const a = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 } as Record<string, number>)[key];
  if (!a || !list.length) return null;
  const n = list.length;
  const i = list.findIndex((b) => b.id === cur);
  return list[i < 0 ? (a > 0 ? 0 : n - 1) : (i + a + n) % n]!.id;
}

/** The map base, drawn from the bag (`kitMapShow`, `kitMap`). */
export function MapBase({ bag }: { bag: Bag }): ReactNode {
  return Block(bag);
}

/** The view for a React screen: zoom in and out, drag, and the keys (plus, minus, Shift and the arrows). */
export function useMapView(start: MapView = { z: 0, cx: 520, cy: 520, cur: null }) {
  const [v, setV] = useState<MapView>(start);
  return {
    view: v,
    zoomIn: () => setV((o) => zoomTo(o, o.z + 1)),
    zoomOut: () => setV((o) => zoomTo(o, o.z - 1)),
    zoom: (z: number, x?: number, y?: number) => setV((o) => zoomTo(o, z, x, y)),
    move: (to: { cx: number; cy: number }) => setV((o) => ({ ...o, ...to, msg: "" })),
    pick: (id: string | null) => setV((o) => ({ ...o, cur: id, msg: "" })),
    /** A message on the status line (a press that found no building); the next move or zoom clears it. */
    say: (msg: string) => setV((o) => ({ ...o, msg })),
  };
}
