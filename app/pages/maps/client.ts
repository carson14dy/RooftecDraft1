// Maps (A41b): the one client of the routes the Maps page reads and writes. Plain async functions over app/lib/api.ts (cookies, authorize()
// and View as apply). Every read answers a MapsLoad: a 403 is "denied", any other failure "unavailable", never an empty list (invariant 6).
// Nothing is stored in the browser; no call, text or mail is made from here.
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError } from "../../lib/api";
import { currentAreaId, useCurrentArea } from "../../shell/current-area";
import type {
  CreditLine, DrawerBody, LayerListing, MapsData, MapsLoad, MapsProperty, PipelineBody, PipelineRowLite, StormDaysBody, StormReportsBody,
  StormSourcesBody, WatchedRing,
} from "./types";

// ---- load states
/** A 403 is "denied"; a network error, a 5xx or anything else is "unavailable". */
export function toLoad<T>(run: () => Promise<T>): Promise<MapsLoad<T>> {
  return run().then(
    (data): MapsLoad<T> => ({ status: "ok", data }),
    (e: unknown): MapsLoad<T> => (e instanceof ApiError && e.status === 403 ? { status: "denied" } : { status: "unavailable" }),
  );
}

const q = (params: Record<string, string | undefined>): string => {
  const s = Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return s ? `?${s}` : "";
};

// ---- reads
/** GET /api/properties */
export const fetchProperties = (): Promise<MapsLoad<MapsProperty[]>> => toLoad(() => api<MapsProperty[]>("GET", "/api/properties"));
/** GET /api/storms/days?from=&to= for the period tile */
export const fetchStormDays = (from: string, to: string): Promise<MapsLoad<StormDaysBody>> => toLoad(() => api<StormDaysBody>("GET", `/api/storms/days${q({ from, to, area: currentAreaId() })}`));
/** GET /api/storms/reports for one storm day (from = to = the day) */
export const fetchStormReports = (day: string): Promise<MapsLoad<StormReportsBody>> => toLoad(() => api<StormReportsBody>("GET", `/api/storms/reports${q({ from: day, to: day, area: currentAreaId() })}`));
/** GET /api/storms/sources */
export const fetchStormSources = (): Promise<MapsLoad<StormSourcesBody>> => toLoad(() => api<StormSourcesBody>("GET", `/api/storms/sources${q({ area: currentAreaId() })}`));
/** The radar estimate grid of GET /api/storms/radar (evidence "radar_estimated"; the caller says so, it is never a report). */
export interface RadarGrid {
  evidence: "radar_estimated";
  validAt: string;
  stormDay: string;
  north: number;
  west: number;
  rows: number;
  cols: number;
  di: number;
  dj: number;
  values: number[];
  maxMm: number | null;
  credit: string;
  [k: string]: unknown;
}
/** GET /api/storms/radar?validAt= (the day row's radarValidAt) */
export const fetchRadar = (validAt: string): Promise<MapsLoad<RadarGrid>> => toLoad(() => api<RadarGrid>("GET", `/api/storms/radar${q({ validAt, area: currentAreaId() })}`));
/** GET /api/maps/credits */
export const fetchCredits = (): Promise<MapsLoad<CreditLine[]>> => toLoad(async () => (await api<{ credits: CreditLine[] }>("GET", "/api/maps/credits")).credits);
/** GET /api/maps/layers */
export const fetchLayers = (): Promise<MapsLoad<LayerListing[]>> => toLoad(async () => (await api<{ layers: LayerListing[] }>("GET", "/api/maps/layers")).layers);
/** GET /api/maps/watched?day= (lead.create: the General contractor gets "denied") */
export const fetchWatched = (day: string): Promise<MapsLoad<WatchedRing>> => toLoad(() => api<WatchedRing>("GET", `/api/maps/watched${q({ day, area: currentAreaId() })}`));
/** GET /api/maps/buildings/:id/drawer?from=&to= */
export const fetchDrawer = (buildingId: string, range?: { from?: string; to?: string }): Promise<MapsLoad<DrawerBody>> =>
  toLoad(() => api<DrawerBody>("GET", `/api/maps/buildings/${encodeURIComponent(buildingId)}/drawer${q({ from: range?.from, to: range?.to })}`));
/** GET /api/pipeline (project.read) */
export const fetchPipeline = (): Promise<MapsLoad<PipelineBody>> => toLoad(() => api<PipelineBody>("GET", "/api/pipeline"));

// ---- writes (a failed write throws the ApiError; the page words it)
/** POST /api/maps/watched { propertyId } */
export async function startWatching(propertyId: string): Promise<void> {
  await api("POST", "/api/maps/watched", { propertyId });
}
/** POST /api/maps/watched/:id/stop */
export async function stopWatching(watchedId: string, reason?: string): Promise<void> {
  await api("POST", `/api/maps/watched/${encodeURIComponent(watchedId)}/stop`, reason === undefined ? {} : { reason });
}

/** Run a write, then reload the reads whether it worked or not (a failed write leaves the screen unsure what the server holds); the write's error still reaches the caller. */
export async function afterAction<T>(act: () => Promise<T>, reload: () => void): Promise<T> {
  try {
    return await act();
  } finally {
    reload();
  }
}

// ---- the step on a card
const norm = (s: string | null | undefined): string => (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
const addressKey = (a: { address: string | null; unit?: string | null; city?: string | null }): string | null => {
  const line = norm(a.address);
  return line ? `${line}|${norm(a.unit)}|${norm(a.city)}` : null;
};

/**
 * The step to show on a property's card, or null (the page reads "unknown"; never a guess).
 * 1. The drawer gave jobs: join by job id. Each job's step is read from the pipeline; one step across them is the answer, none found or
 *    two different steps is unknown.
 * 2. No jobs: join by address, only when it is one-to-one: exactly one open job at that address (line, unit, city) and exactly one property
 *    of the company at it. Two candidates on either side, or none, is unknown.
 */
export function joinStep(
  property: Pick<MapsProperty, "id" | "address_line" | "unit" | "city">,
  drawerJobs: readonly { id: string }[] | null | undefined,
  rows: readonly PipelineRowLite[],
  allProperties: readonly Pick<MapsProperty, "id" | "address_line" | "unit" | "city">[],
): string | null {
  if (drawerJobs && drawerJobs.length > 0) {
    const ids = new Set(drawerJobs.map((j) => j.id));
    const steps = new Set(rows.filter((r) => ids.has(r.id)).map((r) => r.step));
    return steps.size === 1 ? [...steps][0]! : null;
  }
  const key = addressKey({ address: property.address_line, unit: property.unit, city: property.city });
  if (!key) return null;
  const jobs = rows.filter((r) => addressKey({ address: r.address, unit: r.unit, city: r.city }) === key);
  if (jobs.length !== 1) return null;
  const same = allProperties.filter((p) => addressKey({ address: p.address_line, unit: p.unit, city: p.city }) === key);
  if (same.length !== 1 || same[0]!.id !== property.id) return null;
  return jobs[0]!.step;
}

// ---- the page address (map-toolbar spec T24)
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const realDay = (s: string): boolean => {
  if (!DAY.test(s)) return false;
  const t = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
};

/** `#storms=<YYYY-MM-DD>`, `#property=<id>` and `#building=<id>` (a building_index id: opens that building's drawer). A bad date or a value that is not an id is ignored (null), never guessed. */
export function parseHash(hash: string): { stormDay: string | null; propertyId: string | null; buildingId: string | null } {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const day = params.get("storms");
  const id = params.get("property");
  const building = params.get("building");
  return { stormDay: day !== null && realDay(day) ? day : null, propertyId: id !== null && UUID.test(id) ? id : null, buildingId: building !== null && UUID.test(building) ? building : null };
}
/** The hash read once on the client at load; all null on the server. */
export function readInitialHash(): { stormDay: string | null; propertyId: string | null; buildingId: string | null } {
  return typeof window === "undefined" ? { stormDay: null, propertyId: null, buildingId: null } : parseHash(window.location.hash);
}

// ---- the period tile
const ymd = (d: Date): string => d.toISOString().slice(0, 10);
/** The storm-day range of a period tile, ending today (UTC date of `now`). */
export function periodRange(period: string, now: Date): { from: string; to: string } {
  const from = new Date(now);
  if (period === "30 days") from.setUTCDate(from.getUTCDate() - 30);
  else if (period === "5 years") from.setUTCFullYear(from.getUTCFullYear() - 5);
  else from.setUTCFullYear(from.getUTCFullYear() - 1);
  return { from: ymd(from), to: ymd(now) };
}

// ---- the hook
const LOADING = { status: "loading" } as const;
/** Not asked for yet: no storm day or building is chosen. */
const IDLE = { status: "idle" } as const;
const INITIAL: MapsData = {
  properties: LOADING, stormDays: LOADING, stormReports: IDLE, stormSources: LOADING, credits: LOADING, layers: LOADING, watched: IDLE, drawer: IDLE, pipeline: LOADING,
};

/**
 * The page's data hook. The page holds the selection; this reads what it needs: the lists once and again on reload or a new period, the
 * day's reports, radar and ring once a day is chosen, the drawer once a building is. Before a day or a building is chosen those parts
 * read "idle". A reload of the same building or day keeps the last answer on screen until the new one comes; another building or day starts "loading". `reload` re-reads everything; `retry` is the same for the shell's retry button.
 * watch and unwatch write, then reload. (New lead opens the A29 sheet on /maps itself: ?new=lead.)
 */
export function useMapsData(selection: { stormDay: string | null; buildingId: string | null; period: string }): {
  data: MapsData;
  radar: MapsLoad<RadarGrid>;
  retry: () => void;
  reload: () => void;
  watch: (propertyId: string) => Promise<void>;
  unwatch: (watchedId: string, reason?: string) => Promise<void>;
} {
  const [data, setData] = useState<MapsData>(INITIAL);
  const [radar, setRadar] = useState<MapsLoad<RadarGrid>>(LOADING);
  const [tick, setTick] = useState(0);
  const { stormDay, buildingId, period } = selection;
  // The storm reads follow the area in use (A60b): another area picked, or /api/areas answering after mount, reads them again. undefined (no areas) never changes anything.
  const areaId = useCurrentArea().area?.id;
  const reload = useCallback(() => setTick((n) => n + 1), []);
  // Which building and day the held answers belong to: only a reload of the same one keeps its answer while it is read again.
  const drawerOf = useRef<string | null>(null);
  const dayOf = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    const { from, to } = periodRange(period, new Date());
    const put = <K extends keyof MapsData>(k: K) => (v: MapsData[K]) => { if (live) setData((d) => ({ ...d, [k]: v })); };
    void fetchProperties().then(put("properties"));
    void fetchStormDays(from, to).then(put("stormDays"));
    void fetchStormSources().then(put("stormSources"));
    void fetchCredits().then(put("credits"));
    void fetchLayers().then(put("layers"));
    void fetchPipeline().then(put("pipeline"));
    return () => { live = false; };
  }, [period, tick, areaId]);

  const radarAt = data.stormDays.status === "ok" ? data.stormDays.data.days.find((d) => d.day === stormDay)?.radarValidAt ?? null : null;
  useEffect(() => {
    let live = true;
    if (stormDay === null) {
      dayOf.current = null;
      setData((d) => ({ ...d, stormReports: IDLE, watched: IDLE }));
      return;
    }
    if (dayOf.current !== stormDay) setData((d) => ({ ...d, stormReports: LOADING, watched: LOADING }));
    void fetchStormReports(stormDay).then((v) => { if (live) { dayOf.current = stormDay; setData((d) => ({ ...d, stormReports: v })); } });
    void fetchWatched(stormDay).then((v) => { if (live) setData((d) => ({ ...d, watched: v })); });
    return () => { live = false; };
  }, [stormDay, tick, areaId]);

  useEffect(() => {
    let live = true;
    setRadar(LOADING);
    if (radarAt) void fetchRadar(radarAt).then((v) => { if (live) setRadar(v); });
    return () => { live = false; };
  }, [radarAt, tick, areaId]);

  useEffect(() => {
    let live = true;
    if (buildingId === null) {
      drawerOf.current = null;
      setData((d) => ({ ...d, drawer: IDLE }));
    } else {
      if (drawerOf.current !== buildingId) setData((d) => ({ ...d, drawer: LOADING }));
      void fetchDrawer(buildingId).then((v) => { if (live) { drawerOf.current = buildingId; setData((d) => ({ ...d, drawer: v })); } });
    }
    return () => { live = false; };
  }, [buildingId, tick]);

  return {
    data,
    radar,
    retry: reload,
    reload,
    watch: (id) => afterAction(() => startWatching(id), reload),
    unwatch: (id, reason) => afterAction(() => stopWatching(id, reason), reload),
  };
}
