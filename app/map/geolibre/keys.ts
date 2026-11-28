// Copied from GeoLibre (opengeos/geolibre), commit 28c9a8a0d0a1 (v3.10.1, 2026-11-26), file
// apps/geolibre-desktop/src/lib/commands.ts (isEditableTarget, lines 66 to 71). MIT License, Copyright (c) 2026
// Qiusheng Wu: see app/map/LICENSE-geolibre.md. Rooftec change (map toolbar, 2026-11-28; map-toolbar-spec.md §11.3 G7):
// one guard, so it also runs where there is no DOM (server rendering, unit tests).

/**
 * Whether a keyboard event originated from a text-entry control, where the rail's tool keys must not fire (typing in
 * the search field never switches a tool).
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}
