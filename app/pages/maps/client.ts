// Maps (A41b): the one client of the routes the Maps page reads and writes. Plain async functions over app/lib/api.ts (cookies, authorize()
// and View as apply). Every read answers a MapsLoad: a 403 is "denied", any other failure "unavailable", never an empty list (invariant 6).
import type { CreditLine, DrawerBody, MapsData, MapsLoad, MapsProperty, StormDaysBody, StormReportsBody, WatchedRing } from "./types";

const stub = (): never => {
  throw new Error("A41b: not built");
};

/** GET /api/properties */
export async function fetchProperties(): Promise<MapsLoad<MapsProperty[]>> { return stub(); }
/** GET /api/storms/days?from=&to= for the period tile */
export async function fetchStormDays(from: string, to: string): Promise<MapsLoad<StormDaysBody>> { void from; void to; return stub(); }
/** GET /api/storms/reports?from=&to=&kinds=&minHail= for one storm day */
export async function fetchStormReports(day: string): Promise<MapsLoad<StormReportsBody>> { void day; return stub(); }
/** GET /api/maps/credits */
export async function fetchCredits(): Promise<MapsLoad<CreditLine[]>> { return stub(); }
/** GET /api/maps/watched?day= */
export async function fetchWatched(day: string): Promise<MapsLoad<WatchedRing>> { void day; return stub(); }
/** GET /api/maps/buildings/:id/drawer?from=&to= */
export async function fetchDrawer(buildingId: string, range?: { from?: string; to?: string }): Promise<MapsLoad<DrawerBody>> { void buildingId; void range; return stub(); }
/** POST /api/maps/watched { propertyId } */
export async function startWatching(propertyId: string): Promise<void> { void propertyId; return stub(); }
/** POST /api/maps/watched/:id/stop */
export async function stopWatching(watchedId: string, reason?: string): Promise<void> { void watchedId; void reason; return stub(); }

/** The page's data hook: reads what the state needs (the day's reports and ring once a day is chosen, the drawer once a building is) and refetches on retry. */
export function useMapsData(selection: { stormDay: string | null; buildingId: string | null; period: string }): { data: MapsData; retry: () => void; reload: () => void } {
  void selection;
  return stub();
}
