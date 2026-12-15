// The current area (A60b): the company's default area, or the one this viewer chose (kept in this browser's localStorage, dropped when that area is gone).
// A company with no areas, a failed call, or the sample build (no database) has no current area: `null`, and every screen keeps today's Sioux Falls values.
import { useEffect, useSyncExternalStore } from "react";

/** One area as GET /api/areas answers (server/areas.ts AreaView), the part the client reads. */
export interface AreaItem {
  id: string;
  name: string;
  state: string;
  timeZone?: string;
  centre: { lon: number; lat: number };
  zoom: number;
  bbox?: [number, number, number, number];
  /** The data region the area reads; "us-sd-sioux-falls" is today's Sioux Falls (server/areas.ts). */
  dataRegionKey?: string | null;
  isDefault: boolean;
}

export const AREA_KEY = "rooftec.area";

/** The area in use: the stored choice when it is still in the list, else the default area, else null. */
export function chooseArea(areas: readonly AreaItem[] | null | undefined, storedId: string | null | undefined): AreaItem | null {
  if (!areas || !areas.length) return null;
  return (storedId ? areas.find((a) => a.id === storedId) : undefined) ?? areas.find((a) => a.isDefault) ?? null;
}

/** The city of an area: its name before the first comma ("Missoula, MT" is Missoula). */
export const areaCity = (a: Pick<AreaItem, "name">): string => a.name.split(",")[0]!.trim();

/** Keep only well-formed areas from an answer; anything else (an HTML page, an error body) is no areas. */
export function readAreas(body: unknown): AreaItem[] | null {
  const list = (body as { areas?: unknown } | null)?.areas;
  if (!Array.isArray(list)) return null;
  const ok = list.filter(
    (a): a is AreaItem =>
      !!a && typeof a.id === "string" && typeof a.name === "string" && typeof a.state === "string" && typeof a.zoom === "number" && typeof a.centre?.lon === "number" && typeof a.centre?.lat === "number",
  );
  return ok.length ? ok : null;
}

function stored(): string | null {
  try {
    return window.localStorage.getItem(AREA_KEY);
  } catch {
    return null;
  }
}

interface Snapshot {
  areas: AreaItem[] | null;
  area: AreaItem | null;
}
let snap: Snapshot = { areas: null, area: null };
let started = false;
/** Bumped by resetAreas: an answer that was asked for before a reset belongs to the old session and is dropped. */
let generation = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function set(areas: AreaItem[] | null) {
  snap = { areas, area: chooseArea(areas, stored()) };
  emit();
}

/** Loads GET /api/areas once. A failure (not ok, not JSON, no network) leaves the current area null and lets the next use try again. */
export function loadAreas(fetcher: typeof fetch = fetch): Promise<void> {
  if (started) return Promise.resolve();
  started = true;
  const mine = generation;
  return fetcher("/api/areas", { credentials: "same-origin", headers: { accept: "application/json" } })
    .then((r) => {
      if (!r.ok) throw new Error(`status ${r.status}`);
      return r.json();
    })
    .then((body) => {
      if (mine === generation) set(readAreas(body));
    })
    .catch(() => {
      if (mine !== generation) return;
      started = false;
      set(null);
    });
}

/** The id of the area in use, or undefined (no areas, not loaded): sent as `?area=` so the server reads that area's storm data (A60b). */
export const currentAreaId = (): string | undefined => snap.area?.id;

/** The IANA time zone of the area in use, or undefined (no area, or none given): storm times then print in America/Chicago, as before (A60e). */
export const currentAreaZone = (): string | undefined => snap.area?.timeZone || undefined;

/** The viewer picks an area: kept in this browser, and the map and the lead sheet follow. */
export function chooseCurrentArea(id: string): void {
  try {
    window.localStorage.setItem(AREA_KEY, id);
  } catch {
    // Storage refused: the choice lasts until the page reloads.
  }
  snap = { areas: snap.areas, area: snap.areas?.find((a) => a.id === id) ?? snap.area };
  emit();
}

/** Forget what was loaded, so the next use asks again: on sign-out (another company may sign in) and after an area is saved in Settings. */
export function resetAreas(): void {
  generation += 1;
  started = false;
  snap = { areas: null, area: null };
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const empty: Snapshot = { areas: null, area: null };

/** The current area and the company's areas; null until loaded, and for good when there are none. */
export function useCurrentArea(): Snapshot {
  const s = useSyncExternalStore(subscribe, () => snap, () => empty);
  useEffect(() => {
    void loadAreas();
  }, []);
  return s;
}
