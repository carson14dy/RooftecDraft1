// Maps (A41b): the production map host, following app/components/MapView.tsx:139-153 (not the draft engine). Mount spec: types.ts, MapHostMount.
// The sample build keeps the design's KitMap.
import type { ReactNode } from "react";

import type { MapHostProps } from "./types";

export function MapHost(props: MapHostProps): ReactNode {
  void props;
  throw new Error("A41b: not built");
}
