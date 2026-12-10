// Maps (A41b): the values the generated board's Page(v) and PageAfter(v) read (app/ui/generated/_pages/Maps.tsx), built from the server's own
// answers. A pure builder: no request, no hook, no DOM, no clock. It never imports app/ui/legacy, fixtures/canvas or draft/. Key table:
// docs/tasks/A41-maps-keys.md. A part with no server source sets its has-flag false and draws no sample rows.
import type { Viewer } from "../../lib/viewer";
import type { MapsActions, MapsData, MapsState } from "./types";

/** The shell's own sh* and kitAnch keys come from the office layout; `office` carries them through. */
export function mapsValues(viewer: Viewer, data: MapsData, state: MapsState, actions: MapsActions, office?: Readonly<Record<string, unknown>>): Record<string, unknown> {
  void viewer; void data; void state; void actions; void office;
  throw new Error("A41b: not built");
}
