// Adapted from GeoLibre (opengeos/geolibre), commit 28c9a8a0d0a1 (v3.10.1, 2026-11-26): heatmapColorRampExpression,
// heatmapPaint's weight and clusterCirclePaint's count steps from packages/map/src/style-mapper.ts, used by
// packages/map/src/layer-sync-vector-render.ts. MIT License, Copyright (c) 2026 Qiusheng Wu: see
// app/map/LICENSE-geolibre.md.
// Rooftec changes (map toolbar, 2026-11-28; map-toolbar-spec.md §11.3 G6): no LayerStyle object; the colours are the
// pinned design's (the count bubbles' gray and blue, O3) and the heatmap ramp is Rooftec's; the weight is scaled by the
// field maximum, as GeoLibre does, so a busy cell does not paint the whole map one colour.

/** A heatmap colour ramp: transparent at zero density, then the colours in equal steps to full density. */
export function heatmapColorRampExpression(colors: readonly string[]): unknown[] {
  const expression: unknown[] = ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(0,0,0,0)"];
  colors.forEach((color, index) => expression.push((index + 1) / colors.length, color));
  return expression;
}

/** Rooftec's door-knock ramp: pale to deep slate blue, never red (activity is not damage). */
export const KNOCK_RAMP = ["#DCE7F5", "#9DB8DE", "#5E86C2", "#2E6BFF", "#1E3F8F"] as const;

/** The heatmap layer paint. With a weight property, each weight is divided by the field's maximum so it falls in 0..1. */
export function heatmapPaint(opts: { radius?: number; intensity?: number; opacity?: number; weightProperty?: string; weightMax?: number | null } = {}) {
  const weight = opts.weightProperty ? ["max", 0, ["to-number", ["get", opts.weightProperty], 0]] : 1;
  return {
    "heatmap-radius": opts.radius ?? 18,
    "heatmap-intensity": opts.intensity ?? 1,
    "heatmap-weight": weight !== 1 && opts.weightMax && Number.isFinite(opts.weightMax) && opts.weightMax > 0 ? ["/", weight, opts.weightMax] : weight,
    "heatmap-opacity": opts.opacity ?? 0.8,
    "heatmap-color": heatmapColorRampExpression(KNOCK_RAMP),
  };
}

/** Count bubbles: GeoLibre's size steps by count (16, 22, 30 px radius at 1, 50 and 200), in the pinned colours. */
export function clusterCirclePaint(fill: string, stroke = "#FFFFFF") {
  return {
    "circle-color": fill,
    "circle-radius": ["step", ["get", "point_count"], 16, 50, 22, 200, 30],
    "circle-opacity": 0.92,
    "circle-stroke-color": stroke,
    "circle-stroke-width": 2,
  };
}
