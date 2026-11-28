/**
 * The live map's credit lines, for the AWS app only (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §8.1,
 * §8.2 D3, §11.7). The street line links to its sources, as the street map's TileJSON serves it; every other line is
 * the same plain text as the draft's.
 *
 * Only the AWS app imports this module. It holds the street line's outside addresses, and the static draft allows
 * none (draft:check fails any http(s) string in the built files), so no shared module under app/map imports it
 * (tests/unit/live-map.test.ts) and the draft's live-source guard should refuse it too.
 */

import { DRAFT_CREDITS, type CreditTable } from "./credits";

/** D3, live form: the OpenFreeMap TileJSON's attribution, with its links. */
export const STREET_CREDIT_LIVE =
  '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';

/** The live form: the street line with its links, the other lines as in the draft. */
export const LIVE_CREDITS: CreditTable = Object.freeze({ ...DRAFT_CREDITS, street: STREET_CREDIT_LIVE });
