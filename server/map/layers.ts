import { MAP_LAYER_SOURCES, MAP_STORM_COMBINED_CREDIT, type MapLayerSource } from "@rooftec/domain";
import type express from "express";

import { type Action, can } from "../authorize";
import type { Handler } from "../http";

/**
 * A41 Maps, T1: the layer-source seam and the credits (docs/briefs/a41-maps.md).
 * Shape from storm-atlas e969d5e / Storm Atlas 6a338b0 data/property-map-sources.txt and data/map-credits.txt (layer list with credits);
 * it is a shape, not copied code.
 *
 * A thin registry over what exists. The sources (packages/domain/src/map-layers.ts) are plain data; here each is paired with the action that
 * reads it today (the building, storm, City and property routes, left as they are because map.tsx still calls them), and the list shows the
 * viewer only the layers whose action the viewer's role holds. A layer never carries an owner name, mailing address or contractor name:
 * those stay behind the City views by role (A15c). The Storm Atlas source is a placeholder, listed as "not imported", and reads nothing.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** What the list says of one layer. */
export interface LayerListing {
  id: string;
  title: string;
  kind: MapLayerSource["kind"];
  fields: readonly string[];
  credit: string;
  status: MapLayerSource["status"];
}

const listing = (s: MapLayerSource): LayerListing => ({ id: s.id, title: s.title, kind: s.kind, fields: s.fields, credit: s.credit, status: s.status });

/** The layers this viewer may see: the source's own read action must hold (Crew's and the General contractor's rights decide). */
export const layersFor = (actor: Parameters<typeof can>[0]): LayerListing[] => MAP_LAYER_SOURCES.filter((s) => can(actor, s.rights)).map(listing);

/** Every credit line of the registry, each once, then the storm layers' combined line (for the credits page). */
export function creditLines(): Array<{ id: string; title: string; credit: string }> {
  const lines = MAP_LAYER_SOURCES.filter((s) => s.status === "live").map((s) => ({ id: s.id, title: s.title, credit: s.credit }));
  return [...lines, { id: "storms", title: "Storm layers, combined", credit: MAP_STORM_COMBINED_CREDIT }];
}

export function registerLayerRoutes(api: express.Router, route: Route): void {
  api.get("/maps/layers", route("property.read", async (_req, actor) => ({ body: { layers: layersFor(actor) } })));
  api.get("/maps/credits", route("property.read", async () => ({ body: { credits: creditLines() } })));
}
