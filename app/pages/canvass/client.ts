// Canvass (A42b): the one client of the routes the Canvass page reads and writes. Plain async functions over app/lib/api.ts (cookies, authorize() and
// View as apply). Every read answers a CanvassLoad: a 403 is "denied", any other failure "unavailable", never an empty list (invariant 6).
// Nothing is stored in the browser; no call, text or mail is made from here.
// STUB (the contract step): the initial state only. A42b builds the reads, the writes and the hook (the app/pages/maps/client.ts pattern).
import type { CanvassData } from "./types";

const IDLE = { status: "idle" } as const;
const LOADING = { status: "loading" } as const;

export const INITIAL_CANVASS: CanvassData = {
  selection: IDLE, territories: LOADING, licences: LOADING, stormDays: LOADING, source: LOADING, building: IDLE, walkList: IDLE,
};
