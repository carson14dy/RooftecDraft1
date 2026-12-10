// Maps (A41b): the map area, a mount of createLiveMap (app/map/live-map.ts) with withAerial(rooftecStreetStyle()), the server's building tiles
// and the credit lines inside the map area. Replaces the board's KitMap(v) in production; the sample build keeps the design's KitMap.
import type { ReactNode } from "react";

import type { CreditLine, MapFailure } from "./types";

export interface MapHostProps {
  /** A tap on a building: its building_index uuid (tap, then nearestFeature). */
  onBuilding(id: string): void;
  /** The credit lines drawn inside the map area; the link goes to /maps/credits. */
  credits: readonly CreditLine[];
  /** The engine could not start: the page shows the design's "unavailable" state. */
  onFail(reason: Exclude<MapFailure, null>): void;
}

export function MapHost(props: MapHostProps): ReactNode {
  void props;
  throw new Error("A41b: not built");
}
