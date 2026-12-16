// Canvass (A42b): the one client of the routes the Canvass page reads and writes. Plain async functions over app/lib/api.ts (cookies, authorize()
// and View as apply). Every read answers a CanvassLoad: a 403 is "denied", any other failure "unavailable", never an empty list (invariant 6).
// Nothing is stored in the browser; no call, text or mail is made from here. The pattern is app/pages/maps/client.ts.
import { useCallback, useEffect, useRef, useState } from "react";

import { api, ApiError, newKey } from "../../lib/api";
import { currentAreaId, useCurrentArea } from "../../shell/current-area";
import { fetchDrawer, fetchStormDays as fetchMapsStormDays, periodRange } from "../maps/client";
import type { DrawerBody, StormDaysBody } from "../maps/types";
import {
  CANVASS_ORDER, type BuildingCanvassBody, type BuildingSourceBody, type CanvassActions, type CanvassData, type CanvassLoad, type CanvassStatus,
  type DnkReason, type LicencesBody, type SelectionBody, type SelectionSource, type StormWalkBody, type TerritoryRow,
} from "./types";

const IDLE = { status: "idle" } as const;
const LOADING = { status: "loading" } as const;

export const INITIAL_CANVASS: CanvassData = {
  selection: IDLE, territories: LOADING, licences: LOADING, stormDays: LOADING, source: LOADING, building: IDLE, walkList: IDLE,
};

// ---- load states
/** A 403 is "denied"; a network error, a 5xx or anything else is "unavailable". */
export function toLoad<T>(run: () => Promise<T>): Promise<CanvassLoad<T>> {
  return run().then(
    (data): CanvassLoad<T> => ({ status: "ok", data }),
    (e: unknown): CanvassLoad<T> => (e instanceof ApiError && e.status === 403 ? { status: "denied" } : { status: "unavailable" }),
  );
}

const q = (params: Record<string, string | undefined>): string => {
  const s = Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return s ? `?${s}` : "";
};

// ---- the selection's address
/** The largest box the server reads, each way (server/canvass/routes.ts MAX_BOX). */
export const MAX_BOX = 0.2;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const realDay = (s: string): boolean => {
  if (!DAY.test(s)) return false;
  const t = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
};

/** A box the server will take: finite, west < east, south < north, at most 0.2 degrees each way. */
export function boxOk(b: { west: number; south: number; east: number; north: number }): boolean {
  const v = [b.west, b.south, b.east, b.north];
  return v.every(Number.isFinite) && b.west < b.east && b.south < b.north && b.east - b.west <= MAX_BOX && b.north - b.south <= MAX_BOX;
}

/**
 * The query string of GET /api/canvass/selection, or null when the source cannot be asked for: a view that is not yet known or is too wide (the board
 * says "Zoom in"), a territory that is not an id, a storm day that is not a day. The status filter goes to the server (a client filter breaks past 500 rows)
 * in the board's order, so the same filter is one key.
 */
export function selectionQuery(source: SelectionSource | null, filters: ReadonlySet<CanvassStatus> = new Set()): string | null {
  if (source === null) return null;
  const status = CANVASS_ORDER.filter((s) => filters.has(s)).join(",") || undefined;
  if (source.kind === "view") return boxOk(source) ? q({ west: String(source.west), south: String(source.south), east: String(source.east), north: String(source.north), status }) : null;
  if (source.kind === "territory") return UUID.test(source.id) ? q({ territory: source.id, status }) : null;
  return realDay(source.day) ? q({ stormDay: source.day, km: String(source.km), status }) : null;
}

/** `#territory=<id>` or `#storm=<YYYY-MM-DD>&km=<0.5|1|3>`; anything else is ignored (null), never guessed. */
export function parseCanvassHash(hash: string): { territoryId: string | null; stormDay: string | null; km: 0.5 | 1 | 3 | null } {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const t = p.get("territory");
  const d = p.get("storm");
  const km = Number(p.get("km"));
  return { territoryId: t !== null && UUID.test(t) ? t : null, stormDay: d !== null && realDay(d) ? d : null, km: km === 0.5 || km === 1 || km === 3 ? km : null };
}
/** The hash of a chosen territory or storm day; "" for the map view. */
export function canvassHash(s: { mode: "view" | "territory" | "storm"; territoryId: string | null; stormDay: string | null; km: 0.5 | 1 | 3 }): string {
  if (s.mode === "territory" && s.territoryId) return `#territory=${s.territoryId}`;
  if (s.mode === "storm" && s.stormDay) return `#storm=${s.stormDay}&km=${s.km}`;
  return "";
}

// ---- reads
/** GET /api/canvass/selection */
export const fetchSelection = (query: string): Promise<CanvassLoad<SelectionBody>> => toLoad(() => api<SelectionBody>("GET", `/api/canvass/selection${query}`));
/** GET /api/territories (active ones; a stormDay on each when it was made from a storm day) */
export const fetchTerritories = (): Promise<CanvassLoad<TerritoryRow[]>> => toLoad(async () => (await api<{ territories: TerritoryRow[] }>("GET", "/api/territories")).territories);
/** GET /api/canvass/licences (canvass.manage: anyone else is "denied", which the board does not draw as an error) */
export const fetchLicences = (): Promise<CanvassLoad<LicencesBody>> => toLoad(() => api<LicencesBody>("GET", "/api/canvass/licences"));
/** GET /api/storms/days for the day picker: the last five years, ending today (the Maps read). */
export const fetchStormDays = (now: Date = new Date()): Promise<CanvassLoad<StormDaysBody>> => {
  const { from, to } = periodRange("5 years", now);
  return fetchMapsStormDays(from, to);
};
/** GET /api/buildings-source (property.read) for the index line */
export const fetchBuildingSource = (): Promise<CanvassLoad<BuildingSourceBody>> => toLoad(() => api<BuildingSourceBody>("GET", "/api/buildings-source"));
/** GET /api/canvass/buildings/:id */
export const fetchBuildingCanvass = (id: string): Promise<CanvassLoad<BuildingCanvassBody>> => toLoad(() => api<BuildingCanvassBody>("GET", `/api/canvass/buildings/${encodeURIComponent(id)}`));
/** GET /api/maps/buildings/:id/drawer (A41): the owner line, the City data and the storms, each as the server gives it to this role. Never derived here. */
export const fetchBuildingDrawer = (id: string): Promise<CanvassLoad<DrawerBody>> => fetchDrawer(id);
/** GET /api/canvass/storm-walk-list?day= (canvass.manage) */
export const fetchWalkList = (day: string): Promise<CanvassLoad<StormWalkBody>> => toLoad(() => api<StormWalkBody>("GET", `/api/canvass/storm-walk-list${q({ day, area: currentAreaId() })}`));
/** GET /api/canvass?west&south&east&north: building id to door result, for the map's dots (null when the box is too wide to ask for). */
export async function fetchCanvassDots(box: { west: number; south: number; east: number; north: number }): Promise<CanvassLoad<Record<string, string>>> {
  if (!boxOk(box)) return { status: "unavailable" };
  return toLoad(async () => {
    const r = await api<{ buildings: Array<{ id: string; status: string | null }> }>("GET", `/api/canvass${q({ west: String(box.west), south: String(box.south), east: String(box.east), north: String(box.north) })}`);
    return Object.fromEntries(r.buildings.filter((b) => b.status !== null).map((b) => [b.id, b.status as string]));
  });
}

// ---- writes (a failed write throws the ApiError; the page words it with refusalWords)
/** POST /api/canvass/buildings/:id/events: a door result, with the reason for Do not knock only. A new key for each intent (invariant 4). */
export async function postResult(buildingId: string, status: CanvassStatus, dnkReason?: DnkReason, acknowledge?: readonly string[]): Promise<void> {
  await api("POST", `/api/canvass/buildings/${encodeURIComponent(buildingId)}/events`, {
    idempotencyKey: newKey(), kind: "status", status, ...(status === "do_not_knock" && dnkReason ? { dnkReason } : {}),
    ...(acknowledge?.length ? { acknowledge: [...acknowledge] } : {}), // Gates 3: the fingerprints of the warnings the person acknowledged
  });
}
export async function postNote(buildingId: string, note: string): Promise<void> {
  await api("POST", `/api/canvass/buildings/${encodeURIComponent(buildingId)}/events`, { idempotencyKey: newKey(), kind: "note", note });
}
/** One building's assignee (null clears). */
export async function postAssignOne(buildingId: string, assignedTo: string | null): Promise<void> {
  await api("POST", `/api/canvass/buildings/${encodeURIComponent(buildingId)}/events`, { idempotencyKey: newKey(), kind: "assign", assignedTo });
}
/** POST /api/canvass/assign: sent whole, so a list over 500 is refused by the server in its own words and shown as it is. */
export async function postAssignSelection(buildingIds: readonly string[], assignedTo: string | null): Promise<void> {
  await api("POST", "/api/canvass/assign", { idempotencyKey: newKey(), buildingIds, assignedTo });
}
/** POST /api/territories */
export async function postTerritory(input: { name: string; box: { west: number; south: number; east: number; north: number }; assignedTo: string | null; stormDay?: string }): Promise<void> {
  await api("POST", "/api/territories", { name: input.name, ...input.box, assignedTo: input.assignedTo, ...(input.stormDay ? { stormDay: input.stormDay } : {}) });
}
/** PATCH /api/territories/:id with the revision that was read */
export async function patchTerritory(id: string, revision: number, change: { name?: string; retired?: boolean }): Promise<void> {
  await api("PATCH", `/api/territories/${encodeURIComponent(id)}`, { revision, ...change });
}
/** POST /api/canvass/licences: a null number withdraws it. */
export async function postLicence(membershipId: string, licenceNumber: string | null, expiresOn: string | null): Promise<void> {
  await api("POST", "/api/canvass/licences", { membershipId, licenceNumber, ...(licenceNumber === null ? {} : { expiresOn }) });
}

/** The company's whole canvass file (not the selection). The server writes an audit row for each download. */
export const EXPORT_HREF = "/api/canvass/export.csv";
/** The file name when the server names none. */
export const EXPORT_FILE = "rooftec-canvass.csv";
export const EXPORT_OFFLINE = "No answer from the server. The canvass file was not downloaded. Try again when you are online.";

/** The file name in a Content-Disposition header, or null. */
export function exportFileName(disposition: string | null): string | null {
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition ?? "");
  const name = m?.[1]?.trim();
  return name ? name.replace(/[\\/]/g, "_") : null;
}

/**
 * GET /api/canvass/export.csv, read whole. A refusal (403), a server failure or no answer throws (an ApiError, worded by refusalWords) and nothing is saved;
 * the file comes back only when the server sent it.
 */
export async function fetchExport(): Promise<{ blob: Blob; filename: string }> {
  let res: Response;
  try {
    res = await fetch(EXPORT_HREF, { credentials: "same-origin", headers: { accept: "text/csv" } });
  } catch {
    throw new ApiError(0, "offline", EXPORT_OFFLINE);
  }
  if (!res.ok) {
    type Refusal = { error?: string; code?: string; message?: string };
    const data: Refusal | null = await (res.json() as Promise<Refusal>).catch(() => null);
    throw new ApiError(res.status, data?.error ?? data?.code ?? "error", data?.message ?? `Request failed (${res.status}).`);
  }
  let blob: Blob;
  try {
    blob = await res.blob();
  } catch {
    throw new ApiError(0, "offline", EXPORT_OFFLINE);
  }
  return { blob, filename: exportFileName(res.headers.get("content-disposition")) ?? EXPORT_FILE };
}

/** Hands a fetched file to the browser's download; nothing is stored here. */
export function saveFile(file: { blob: Blob; filename: string }): void {
  if (typeof document === "undefined") return;
  const url = URL.createObjectURL(file.blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Fetches the export, and only when the server gave it, saves it. Throws what fetchExport throws. */
export async function downloadExport(): Promise<void> {
  saveFile(await fetchExport());
}

/** The words for a refused write or read: the server's own, except where the board has its own sentence. */
export function refusalWords(e: unknown, fallback = "That could not be saved. Try again."): string {
  if (!(e instanceof ApiError)) return "No answer from the server. Nothing was saved. Try again when you are online.";
  switch (e.code) {
    case "stale_revision": return "This territory changed since you read it. The list is reloaded; check it and try again.";
    case "peddler_licence_required": return "A door result needs your peddler license on file.";
    case "do_not_knock_permanent": return "This building is marked Do not knock. No later result can replace it.";
    case "dnk_reason_required": return "Pick why: Sign posted or Asked not to return.";
    case "name_taken": return "A territory with that name already exists.";
    default: return e.message || fallback;
  }
}

/** A warning the canvass status route asked about, in the page's words: the key picks a fixed sentence (a row of both word files); a key not known here shows the server's own sentence. */
export function canvassWarningText(w: { key: string; text: string }): string {
  switch (w.key) {
    case "legal.canvass.peddler_licence": return "A door result needs your peddler license on file first. The Owner or an Admin records it under Canvass.";
    default: return w.text;
  }
}

/** Run a write, then reload the reads whether it worked or not (a failed write leaves the screen unsure what the server holds); the write's error still reaches the caller. */
export async function afterAction<T>(act: () => Promise<T>, reload: () => void): Promise<T> {
  try {
    return await act();
  } finally {
    reload();
  }
}

// ---- the hook
export interface CanvassSelectionIn {
  source: SelectionSource | null;
  filters: ReadonlySet<CanvassStatus>;
  /** The building whose record and drawer are open. */
  buildingId: string | null;
  /** canvass.manage (Owner/Admin): the licences are read only for them; everyone else reads "denied" with no request. */
  canManage: boolean;
  /** The map's box, for the dots; null before the map has a view. */
  dotsBox: { west: number; south: number; east: number; north: number } | null;
}

export type CanvassWrites = Pick<CanvassActions, "recordResult" | "addNote" | "assignOne" | "assignSelection" | "createTerritory" | "renameTerritory" | "retireTerritory" | "saveLicence" | "loadWalkList" | "exportCsv">;

/**
 * The page's data hook. The page holds the selection; this reads what it needs: the lists once and again on reload, the selection when its query changes,
 * the building's record and drawer when one is opened. A reload of the same selection or building keeps the last answer on screen until the new one
 * comes; another one starts "loading". Every write reloads whether or not it worked.
 */
export function useCanvassData(sel: CanvassSelectionIn): {
  data: CanvassData;
  /** The A41 drawer of the open building: owner, City data and storms as the server gives them to this role. */
  drawer: CanvassLoad<DrawerBody>;
  /** building id to door result, for the dots. */
  dots: Record<string, string>;
  retry: () => void;
  reload: () => void;
  writes: CanvassWrites;
} {
  const [data, setData] = useState<CanvassData>(INITIAL_CANVASS);
  const [drawer, setDrawer] = useState<CanvassLoad<DrawerBody>>(IDLE);
  const [dots, setDots] = useState<Record<string, string>>({});
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  const query = selectionQuery(sel.source, sel.filters);
  const { buildingId, canManage, dotsBox } = sel;
  // The storm reads (day picker, walk list) follow the area in use (A60b): another area picked, or /api/areas answering after mount, reads them again.
  const areaId = useCurrentArea().area?.id;
  const selOf = useRef<string | null>(null);
  const bldOf = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    const put = <K extends keyof CanvassData>(k: K) => (v: CanvassData[K]) => { if (live) setData((d) => ({ ...d, [k]: v })); };
    void fetchTerritories().then(put("territories"));
    void fetchStormDays().then(put("stormDays"));
    void fetchBuildingSource().then(put("source"));
    if (canManage) void fetchLicences().then(put("licences"));
    else put("licences")({ status: "denied" });
    return () => { live = false; };
  }, [canManage, tick, areaId]);

  useEffect(() => {
    let live = true;
    if (query === null) {
      selOf.current = null;
      setData((d) => ({ ...d, selection: IDLE }));
      return;
    }
    if (selOf.current !== query) setData((d) => ({ ...d, selection: LOADING }));
    void fetchSelection(query).then((v) => { if (live) { selOf.current = query; setData((d) => ({ ...d, selection: v })); } });
    return () => { live = false; };
  }, [query, tick]);

  useEffect(() => {
    let live = true;
    if (buildingId === null) {
      bldOf.current = null;
      setData((d) => ({ ...d, building: IDLE }));
      setDrawer(IDLE);
      return;
    }
    if (bldOf.current !== buildingId) {
      setData((d) => ({ ...d, building: LOADING }));
      setDrawer(LOADING);
    }
    void fetchBuildingCanvass(buildingId).then((v) => { if (live) { bldOf.current = buildingId; setData((d) => ({ ...d, building: v })); } });
    void fetchBuildingDrawer(buildingId).then((v) => { if (live) setDrawer(v); });
    return () => { live = false; };
  }, [buildingId, tick]);

  const dotsKey = dotsBox && boxOk(dotsBox) ? `${dotsBox.west},${dotsBox.south},${dotsBox.east},${dotsBox.north}` : null;
  useEffect(() => {
    let live = true;
    if (dotsKey === null || dotsBox === null) return;
    void fetchCanvassDots(dotsBox).then((v) => { if (live && v.status === "ok") setDots(v.data); });
    return () => { live = false; };
    // dotsBox is read through dotsKey: the same four numbers are one box.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dotsKey, tick]);

  const walk = useRef<string | null>(null);
  // Each walk-list read takes the next number; an answer is drawn only while its number is the latest, so an older area's or day's answer that comes late is dropped.
  const walkSeq = useRef(0);
  const askWalkList = (day: string) => {
    const n = ++walkSeq.current;
    void fetchWalkList(day).then((v) => { if (walkSeq.current === n && walk.current === day) setData((d) => ({ ...d, walkList: v })); });
  };
  // A walk list already asked for is the old area's: show "loading", not that list, and ask for the day again in the new area (nothing when none was asked for).
  useEffect(() => {
    const day = walk.current;
    if (day === null) return;
    setData((d) => ({ ...d, walkList: LOADING }));
    askWalkList(day);
    // askWalkList only reads refs and the state setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areaId]);
  const writes: CanvassWrites = {
    recordResult: (id, status, reason, acknowledge) => afterAction(() => postResult(id, status, reason, acknowledge), reload),
    addNote: (id, note) => afterAction(() => postNote(id, note), reload),
    assignOne: (id, to) => afterAction(() => postAssignOne(id, to), reload),
    assignSelection: (ids, to) => afterAction(() => postAssignSelection(ids, to), reload),
    createTerritory: (input) => afterAction(() => postTerritory(input), reload),
    renameTerritory: (id, revision, name) => afterAction(() => patchTerritory(id, revision, { name }), reload),
    retireTerritory: (id, revision) => afterAction(() => patchTerritory(id, revision, { retired: true }), reload),
    saveLicence: (id, number, expiresOn) => afterAction(() => postLicence(id, number, expiresOn), reload),
    loadWalkList: (day) => {
      walk.current = day;
      setData((d) => ({ ...d, walkList: LOADING }));
      askWalkList(day);
    },
    exportCsv: downloadExport,
  };

  // The record of a building opened a moment ago is never drawn for the one opened now: an answer is kept only when it is for the building asked about.
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  const building: CanvassData["building"] =
    buildingId === null ? IDLE : data.building.status === "ok" && !same(data.building.data.buildingId, buildingId) ? LOADING : data.building;
  const shownDrawer: CanvassLoad<DrawerBody> =
    buildingId === null ? IDLE : drawer.status === "ok" && !same(drawer.data.building.id, buildingId) ? LOADING : drawer;

  return { data: building === data.building ? data : { ...data, building }, drawer: shownDrawer, dots, retry: reload, reload, writes };
}
