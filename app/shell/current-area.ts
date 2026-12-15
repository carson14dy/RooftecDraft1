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
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function set(areas: AreaItem[] | null) {
  snap = { areas, area: chooseArea(areas, stored()) };
  emit();
}

/** Loads GET /api/areas once. Any failure leaves the current area null. */
export function loadAreas(fetcher: typeof fetch = fetch): Promise<void> {
  if (started) return Promise.resolve();
  started = true;
  return fetcher("/api/areas", { credentials: "same-origin", headers: { accept: "application/json" } })
    .then((r) => (r.ok ? r.json() : null))
    .then((body) => set(readAreas(body)))
    .catch(() => set(null));
}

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

/** Test seam: forget what was loaded. */
export function resetAreas(): void {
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
