// Canvass (A42b): the values the generated board's Page(v) and PageAfter(v) read (app/ui/generated/_pages/Canvass.tsx, with the KitMap box it embeds),
// built from the server's own answers. A pure builder: no request, no hook, no DOM, no clock of its own (the page passes `state.now`). It never imports
// app/ui/legacy, fixtures/canvas or draft/. The key table is docs/tasks/A42-canvass-keys.md; the shapes are types.ts.
// STUB (the contract step): it returns no key yet. A42b builds it.
import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import type { CanvassActions, CanvassData, CanvassState } from "./types";

export function canvassValues(_viewer: Viewer, _data: CanvassData, _state: CanvassState, _actions: CanvassActions, _office?: Readonly<Record<string, unknown>>): Bag {
  return {};
}
