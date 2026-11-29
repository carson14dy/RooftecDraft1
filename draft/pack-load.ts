// The draft's map packs (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.5, §11.6; mount design §5 with the
// check's fixes). scripts/draft-pack.mjs writes them to .draft-pack/map (git-ignored); draft/map-assets.ts copies them
// into the build as map/*, with every outside source address left out of the copies. This module reads them from the
// page's own folder: every address here is relative to the page, so the draft never asks another host for anything.
//
// The formats are the pack script's own (app/map/pack.ts reads them): one uint32 LE index length, the JSON index
// {key: [offset, length]}, then the blobs; street.pack holds tiles/{z}/{x}/{y}, fonts/{fontstack}/{range} and
// sprites/{file}; aerial.pack holds tiles/{z}/{x}/{y} (512 px images) and dates.json; buildings.bin starts "RTB1";
// radar.json is in mm; storms.json holds the named report fields and the archived outlook. Each other packed storm day
// has the same two files as storms-YYYY-MM-DD.json and radar-YYYY-MM-DD.json, listed in the manifest's stormDays; the
// default day keeps storms.json and radar.json (spec §5.4 S1, S2, S4, 2026-11-29). The artifact host serves no
// .pack or .bin (2026-11-29), so the build writes the three binary files as base64 text, map/street.b64.txt,
// map/aerial.b64.txt and map/buildings.b64.txt; each is fetched once, decoded here, and read in the formats above.
import { flightWords, readPhotoName } from "../app/map/flight";
import { pointInRing, type Position } from "../app/map/geometry";
import { decodeBuildings, readJobs, readPack, type BuildingPoints, type Pack, type PackedJobs } from "../app/map/pack";
import { dayFacts, dayLabel, outlookFeatures, outlookValid, radarBandCells, type RadarBands, type RadarGridInput, type StormPoint } from "../app/map/storm-day";
import { textCopyName } from "./artifact-host";

export type BoxArr = [number, number, number, number];

/** A packed file's address, relative to the page (map/ beside the board pages). */
export const rel = (name: string) => new URL("map/" + name, document.baseURI).href;

interface ManifestFile {
  name: string;
  bytes: number;
  sha256?: string;
  licence?: string;
  credit_line?: string;
  credit_lines?: Record<string, string>;
  fetched?: { from?: string | null; to?: string | null };
  bounds?: unknown;
}

/**
 * One packed storm day as the manifest lists it (scripts/draft-pack.mjs stormDays), so the date picker can mark it
 * without reading its files: its file names (null for a file the pack did not write), its report counts in the
 * service area and their kinds (null when its storms file was not written: never read as no reports), its largest
 * reported hail size in inches, and whether a radar grid is stored.
 */
export interface StormDayEntry {
  date: string;
  default?: boolean;
  storms: string | null;
  radar: string | null;
  counts?: { hail: number; wind: number; tornado: number } | null;
  kinds?: string[] | null;
  largestHailIn?: number | null;
  radarStored?: boolean;
  radarMaxMm?: number | null;
}

export interface Manifest {
  /** The default storm day (storms.json and radar.json). */
  stormDay?: string;
  /** Every packed storm day, newest first. An older pack lists none: then stormDay is the only day. */
  stormDays?: StormDayEntry[];
  bounds?: { serviceArea?: BoxArr; cityBox?: BoxArr };
  files: ManifestFile[];
}

/** The sample storm day in the pinned STORMS.days shape, with its date and label from the pack. */
export interface SampleDay {
  date: string;
  label: string;
  sample: true;
  hail: number;
  largest: string;
  largestHailIn: number | null;
  wind: number;
  windNote: string | null;
  tornado: number;
  radar: string;
}

/** The outlook layer of one storm day: its categorical and hail areas, each labelled as a forecast with its valid time. */
export type OutlookFC = { type: "FeatureCollection"; features: unknown[] };

/**
 * One packed storm day in full: its row in the pinned STORMS.days shape, its reports (each with its storm day), its
 * archived outlook, and its radar grid with the grid's bands. A day whose radar file is missing reads "no radar
 * estimate stored" (radar and radarGeo null).
 */
export interface PackedDay {
  day: SampleDay;
  /** The pack's default day (storms.json and radar.json). */
  isDefault: boolean;
  reports: StormPoint[];
  /** The stored grid with its values (mm), for several days' maximum and the drawer's band at a spot (S2); null when none is stored. */
  radar: RadarFile | null;
  radarGeo: RadarBands | null;
  /** The radar grid's outer edge, [west, south, east, north]; null when no grid is stored. */
  radarBox: BoxArr | null;
  outlook: OutlookFC;
  /** The outlook's class and valid time in words ("forecast, valid … to …", or "forecast, valid time unknown"). */
  outlookValid: string;
  /** When the day's reports and radar were fetched for the pack, as "Nov 28, 2026" ("date not on file" when unknown). */
  checked: { reports: string; radar: string };
}

/**
 * The map packs. `day`, `reports`, `radarGeo`, `radarBox`, `outlook`, `outlookValid` and `checked` are the default
 * day's (the one-day API the board reads); `days` holds every packed day, the default among them.
 */
export interface Packs {
  manifest: Manifest;
  day: SampleDay;
  reports: StormPoint[];
  radarGeo: RadarBands | null;
  radarBox: BoxArr | null;
  outlook: OutlookFC;
  /** The outlook's class and valid time in words ("forecast, valid … to …", or "forecast, valid time unknown"). */
  outlookValid: string;
  /** The stored storm area and the street and building packs' area (the service area). */
  stored: BoxArr;
  /** The aerial sample: the city at z14 and one neighbourhood at z15 to z17. */
  aerial: { city: BoxArr; near: BoxArr } | null;
  /** When each kind of storm data was fetched for the pack, as "Nov 28, 2026". */
  checked: { reports: string; radar: string };
  /** The aerial sample's flight dates (YYYY-MM-DD, earliest first), from the manifest; empty when it names none. */
  aerialDates: string[];
  /** Every packed storm day that read, newest first, the default day among them (S1, S2, S4). */
  days: PackedDay[];
  /**
   * Storm days the manifest lists whose storms file is missing or did not read, newest first. Such a day is
   * "unavailable", never "no storms": it has no row, no facts and no reports.
   */
  unavailableDays: string[];
  /**
   * The sample jobs on real buildings (jobs.json, Carson's part G of 2026-11-29), or null when this pack holds none:
   * then no job is pinned. A row that does not read is left out, never guessed.
   */
  jobs: PackedJobs | null;
  hosts: { mapHost: HTMLDivElement; uiHost: HTMLDivElement };
}

const SERVICE_AREA: BoxArr = [-97.05, 43.35, -96.45, 43.75];

async function json<T>(name: string): Promise<T> {
  const r = await fetch(rel(name));
  if (!r.ok) throw new Error(`map/${name}: ${r.status}`);
  return (await r.json()) as T;
}

/** The built names of the binary pack files (base64 text: draft/map-assets.ts). Every fetch of one reads this. */
export const PACK_TEXT = { street: textCopyName("street.pack"), aerial: textCopyName("aerial.pack"), buildings: textCopyName("buildings.bin") } as const;

/** The built name of a pack the pack:// protocol reads ("street", "aerial"); throws for any other name. */
export function packText(pack: string): string {
  if (pack !== "street" && pack !== "aerial") throw new Error(`pack: no pack named ${pack}`);
  return PACK_TEXT[pack];
}

/** Base64 text to bytes with atob, one byte per character: the path for a browser without Uint8Array.fromBase64. */
export function base64ToBytesAtob(text: string): Uint8Array {
  const s = atob(text.trim());
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/**
 * Standard base64 text (no line breaks, no prefix; surrounding whitespace is trimmed) to its bytes: with
 * Uint8Array.fromBase64 where the browser has it, otherwise with atob. Throws on text that is not base64.
 */
export function base64ToBytes(text: string): Uint8Array {
  const U = Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array };
  return typeof U.fromBase64 === "function" ? U.fromBase64(text.trim()) : base64ToBytesAtob(text);
}

/** One base64 pack copy, fetched and decoded to a whole ArrayBuffer, as readPack and decodeBuildings take it. */
async function packBytes(name: string): Promise<ArrayBuffer> {
  const r = await fetch(rel(name));
  if (!r.ok) throw new Error(`map/${name}: ${r.status}`);
  const b = base64ToBytes(await r.text());
  return b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? (b.buffer as ArrayBuffer) : (b.slice().buffer as ArrayBuffer);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Nov 28, 2026" for an ISO instant, or "date not on file". */
export function shortDate(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return "date not on file";
  const d = new Date(t);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}

export interface StormsFile {
  stormDay: string;
  reports: { items: Array<{ id: string; kind: string; time: string; magnitude: number | null; fScale?: string | null; place?: string | null; county?: string | null; lat: number; lon: number; preliminary?: boolean }> };
  outlook?: { layers?: Record<string, { features: Array<{ properties?: { valid?: string | null; expires?: string | null } | null }> }> };
}

/** A stored MESH grid as the pack's radar files hold it: values in mm, row by row from the north-west cell. */
export interface RadarFile extends RadarGridInput {
  west: number;
  south: number;
  east: number;
  north: number;
  nx: number;
  ny: number;
  dlon: number;
  dlat: number;
  units: string;
  values: number[];
  /** The storm day the grid covers (YYYY-MM-DD). */
  stormDay?: string;
  /** When the 24-hour maximum ends (12:00 UTC the day after the storm day): the grid's valid time, not the hail's time. */
  validTime?: string;
  window?: { from: string; to: string };
}

/**
 * The storms.json report rows as the shared storm-day code reads them (named fields only). `preliminary` is kept: the
 * SPC daily reports are preliminary (§5.3), and the popover line then carries the pinned note "early report" (S0b).
 * With `day`, each point carries the storm day it belongs to, so the marks of several days can be labelled by date.
 */
export function stormPoints(items: StormsFile["reports"]["items"], day?: string): StormPoint[] {
  return items
    .filter((r) => r.kind === "hail" || r.kind === "wind" || r.kind === "tornado")
    .map((r) => ({ id: r.id, kind: r.kind as StormPoint["kind"], time: r.time, magnitude: r.magnitude === null || r.magnitude === undefined ? null : Number(r.magnitude), fScale: r.fScale ?? null, place: r.place ?? null, county: r.county ?? null, lat: r.lat, lon: r.lon, preliminary: r.preliminary === true, ...(day ? { day } : {}) }));
}

/** The sample day in the pinned day-row shape: its date and label come from the pack, never from draft source. */
export function sampleDay(date: string, reports: readonly StormPoint[], radarStored: boolean): SampleDay {
  const f = dayFacts(reports, { date, radarStored });
  return { date, label: dayLabel(date), sample: true, hail: f.hail, largest: f.largest, largestHailIn: f.largestHailIn, wind: f.wind, windNote: f.windNote, tornado: f.tornado, radar: f.radar };
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const newestFirst = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);

/**
 * The packed storm days the manifest lists, each once, newest first. An older pack lists none (no stormDays): then its
 * one stormDay is the default day, in storms.json and radar.json. Rows that are not YYYY-MM-DD dates are left out.
 */
export function stormDayEntries(manifest: Pick<Manifest, "stormDay" | "stormDays">): StormDayEntry[] {
  const seen = new Set<string>();
  const list = (Array.isArray(manifest.stormDays) ? manifest.stormDays : []).filter((d) => d && typeof d.date === "string" && ISO_DAY.test(d.date) && !seen.has(d.date) && (seen.add(d.date), true));
  if (list.length) return [...list].sort((a, b) => newestFirst(a.date, b.date));
  return manifest.stormDay && ISO_DAY.test(manifest.stormDay) ? [{ date: manifest.stormDay, default: true, storms: "storms.json", radar: "radar.json" }] : [];
}

/** A radar grid's outer edge, [west, south, east, north]: the outer cell centres and half a step. */
const gridBox = (r: RadarFile): BoxArr => [r.west - r.dlon / 2, r.south - r.dlat / 2, r.east + r.dlon / 2, r.north + r.dlat / 2];

/** A grid's bands, or null for a grid that cannot be read (no size, values that do not fill it, a unit other than mm). */
function bandsOf(radar: RadarFile | null): RadarBands | null {
  if (!radar) return null;
  try {
    return radarBandCells(radar);
  } catch {
    return null;
  }
}

/**
 * One storm day from its files: its row in the pinned shape, its reports (each with the day), its outlook and its
 * radar. A radar file for another day, or one that cannot be read, is not taken as this day's: the day then has no
 * radar estimate stored. Throws on a date that is not a real YYYY-MM-DD day.
 */
export function packedDay(date: string, storms: StormsFile, radarFile: RadarFile | null, checked: PackedDay["checked"], isDefault: boolean): PackedDay {
  const radar = radarFile && (radarFile.stormDay === undefined || radarFile.stormDay === date) ? radarFile : null;
  const reports = stormPoints(storms.reports.items, date);
  const radarGeo = bandsOf(radar);
  return {
    day: sampleDay(date, reports, Boolean(radarGeo)),
    isDefault,
    reports,
    radar: radarGeo ? radar : null,
    radarGeo,
    radarBox: radar && radarGeo ? gridBox(radar) : null,
    outlook: outlookFeatures((storms.outlook?.layers ?? {}) as never) as OutlookFC,
    outlookValid: outlookValid(storms.outlook?.layers?.categorical?.features?.find((f) => f.properties?.valid && f.properties?.expires)?.properties ?? {}),
    checked,
  };
}

/**
 * Reads the pack's index files: null when this build carries no map packs (the drawn map stays, D-A). The default day
 * (storms.json, then radar.json when the manifest lists it) is read first, as before; every other day the manifest
 * lists is then read at once. Each is a small relative file. A day whose storms file is missing or does not read is
 * listed in unavailableDays, never as a day with no storms; a missing or unreadable radar file gives "no radar
 * estimate stored", and makes a day with no report stored unavailable too (it then holds nothing to show).
 */
export async function loadPackIndex(): Promise<Omit<Packs, "hosts"> | null> {
  let manifest: Manifest;
  try {
    manifest = await json<Manifest>("manifest.json");
  } catch {
    return null;
  }
  const has = (n: string | null | undefined): n is string => typeof n === "string" && manifest.files.some((f) => f.name === n);
  const fileOf = (n: string | null | undefined) => manifest.files.find((f) => f.name === n);
  const checkedOf = (s: string | null | undefined, r: string | null | undefined) => ({ reports: shortDate(fileOf(s)?.fetched?.from), radar: shortDate(fileOf(r)?.fetched?.from) });
  const storms = await json<StormsFile>("storms.json");
  const radar = has("radar.json") ? await json<RadarFile>("radar.json").catch(() => null) : null;
  const date = storms.stormDay || manifest.stormDay || "";
  const first = packedDay(date, storms, radar, checkedOf("storms.json", "radar.json"), true);
  const others = stormDayEntries(manifest).filter((e) => e.date !== date);
  const read = await Promise.all(
    others.map(async (e): Promise<PackedDay | string> => {
      if (!has(e.storms)) return e.date;
      const s = await json<StormsFile>(e.storms).catch(() => null);
      if (!s || s.stormDay !== e.date || !Array.isArray(s.reports?.items)) return e.date;
      const r = has(e.radar) ? await json<RadarFile>(e.radar).catch(() => null) : null;
      try {
        const d = packedDay(e.date, s, r, checkedOf(e.storms, e.radar), false);
        // No report stored and no radar grid that reads (the radar-only day with its file refused): the day holds
        // nothing to show, so it is unavailable, never a day with no storms (S0d).
        return d.reports.length || d.radar ? d : e.date;
      } catch {
        return e.date;
      }
    }),
  );
  const days = [first, ...read.filter((d): d is PackedDay => typeof d !== "string")].sort((a, b) => newestFirst(a.day.date, b.day.date));
  // The job pins: optional, and only as the manifest lists them; one that does not read pins no job (never a guess).
  const bfile = manifest.files.find((f) => f.name === PACK_TEXT.buildings) as { counts?: { points?: unknown } } | undefined;
  const points = typeof bfile?.counts?.points === "number" ? bfile.counts.points : undefined;
  const jobs = has("jobs.json") ? await json<unknown>("jobs.json").then((x) => readJobs(x, points), () => null) : null;
  const aer = manifest.files.find((f) => f.name === PACK_TEXT.aerial);
  const ab = aer?.bounds as { z14?: BoxArr; detailTiles?: BoxArr } | undefined;
  const flown = (aer as { counts?: { dates?: unknown } } | undefined)?.counts?.dates;
  return {
    manifest,
    day: first.day,
    reports: first.reports,
    radarGeo: first.radarGeo,
    radarBox: first.radarBox,
    outlook: first.outlook,
    outlookValid: first.outlookValid,
    stored: manifest.bounds?.serviceArea ?? SERVICE_AREA,
    aerial: ab?.z14 && ab.detailTiles ? { city: ab.z14, near: ab.detailTiles } : null,
    checked: first.checked,
    aerialDates: Array.isArray(flown) ? flown.filter((d): d is string => typeof d === "string" && ISO_DAY.test(d)).sort() : [],
    days,
    unavailableDays: read.filter((d): d is string => typeof d === "string").sort(newestFirst),
    jobs,
  };
}

// ---- The pack protocol -------------------------------------------------------------------------------------------

const open = new Map<string, Promise<Pack>>();
/**
 * One pack, its base64 copy (packText) fetched whole once (the aerial one only on the first aerial tile or date
 * request). A failed read is not kept, so the next request fetches again.
 */
export function openPack(name: string): Promise<Pack> {
  let p = open.get(name);
  if (!p) {
    p = (async () => readPack(await packBytes(packText(name))))();
    p.catch(() => open.delete(name));
    open.set(name, p);
  }
  return p;
}

/** A 1 x 1 clear PNG, for an aerial tile the sample does not hold (outside its area). */
const CLEAR_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const clearPng = () => Uint8Array.from(atob(CLEAR_PNG), (c) => c.charCodeAt(0)).buffer;

let registered = false;
/**
 * pack://{pack}/{key}: tiles, glyphs, sprites and aerial images read from the packs. Requests MapLibre makes in its
 * worker are relayed to this handler on the page, so they resolve against the page, never the worker's folder (X3);
 * pack:// counts as absolute for the sprite (X2). Each answer is a fresh copy (pack.get slices), because MapLibre
 * hands it to its worker.
 */
export function registerPackProtocol(maplibre: { addProtocol: (name: string, fn: (p: { url: string; type?: string }, a: AbortController) => Promise<{ data: unknown }>) => void }): void {
  if (registered) return;
  registered = true;
  maplibre.addProtocol("pack", async (params) => {
    const m = /^pack:\/\/([a-z]+)\/(.+)$/.exec(params.url);
    if (!m) throw new Error("pack: bad address " + params.url);
    const name = m[1]!;
    const key = decodeURIComponent(m[2]!).replace(/\.pbf$/, "");
    const p = await openPack(name);
    const data = p.get(key);
    if (!data) {
      // A street tile or glyph range outside the pack is empty, not an error; an aerial tile outside the sample is clear.
      if (name === "street") return { data: new ArrayBuffer(0) };
      if (name === "aerial") return { data: clearPng() };
      throw new Error("pack: not packed " + params.url);
    }
    return { data: params.type === "json" ? JSON.parse(new TextDecoder().decode(data)) : data };
  });
}

/** The building points (buildings.b64.txt decoded): "RTB1", the count, then int32 microdegree pairs. */
export async function loadBuildings(): Promise<BuildingPoints> {
  return decodeBuildings(await packBytes(PACK_TEXT.buildings));
}

// ---- The style, with the aerial sample -----------------------------------------------------------------------------

export const AERIAL_CITY = "rt-aerial-city";
export const AERIAL_NEAR = "rt-aerial-near";

/**
 * The pack style (scripts/draft-pack.mjs: Rooftec's street style on pack://, no aerial source), with the aerial sample
 * added as two photo layers over every drawn shape and under the labels, as app/map/aerial.ts withAerial places the
 * live one. The sample holds z14 for the city and z15 to z17 for one neighbourhood, so it takes two sources: the city
 * at z14 only, drawn over its 64 px tile size so z14 serves the whole zoom range, and the neighbourhood at z15 to z17
 * with its own bounds. Neither source names a credit: the engine's control shows "Aerial photo: USDA NAIP 2023" while
 * the photo shows.
 */
export async function loadStyle(aerial: Packs["aerial"]): Promise<Record<string, any>> {
  const style = await json<Record<string, any>>("style.json");
  if (!aerial) return style;
  const layers: Array<{ id: string; type: string }> = [...style.layers];
  let last = -1;
  layers.forEach((l, i) => {
    if (l.type !== "symbol") last = i;
  });
  layers.splice(
    last + 1,
    0,
    { id: AERIAL_CITY, type: "raster", source: AERIAL_CITY, layout: { visibility: "none" } } as never,
    { id: AERIAL_NEAR, type: "raster", source: AERIAL_NEAR, layout: { visibility: "none" } } as never,
  );
  return {
    ...style,
    sources: {
      ...style.sources,
      [AERIAL_CITY]: { type: "raster", tiles: ["pack://aerial/tiles/{z}/{x}/{y}"], tileSize: 64, minzoom: 14, maxzoom: 14, bounds: aerial.city },
      [AERIAL_NEAR]: { type: "raster", tiles: ["pack://aerial/tiles/{z}/{x}/{y}"], tileSize: 256, minzoom: 15, maxzoom: 17, bounds: aerial.near },
    },
    layers,
  };
}

// ---- The aerial caption's flight date -----------------------------------------------------------------------------

interface Photo {
  date: string | null;
  metresPerPixel: number | null;
  ring: Position[];
}
let photos: Photo[] | null = null;
let photoArea: BoxArr | null = null;

/** Reads the aerial sample's photo index (dates.json in the aerial pack). Resolves once it is read. */
export async function loadPhotoIndex(): Promise<void> {
  if (photos) return;
  const p = await openPack("aerial");
  const raw = p.get("dates.json");
  if (!raw) {
    photos = [];
    return;
  }
  const d = JSON.parse(new TextDecoder().decode(raw)) as { area?: { west: number; south: number; east: number; north: number }; photos?: Array<{ name: string; date?: string | null; resolution?: number | null; footprint?: { coordinates?: Position[][] } }> };
  photoArea = d.area ? [d.area.west, d.area.south, d.area.east, d.area.north] : null;
  photos = (d.photos ?? []).map((ph) => {
    const named = readPhotoName(ph.name);
    return { date: named?.date ?? ph.date ?? null, metresPerPixel: named?.metresPerPixel ?? ph.resolution ?? null, ring: ph.footprint?.coordinates?.[0] ?? [] };
  });
}

/** Whether the photo index has been read. */
export const photoIndexRead = () => photos !== null;

/**
 * The flight under a point, in the caption's words: {when, ftPerPixel} or null where the sample holds no photo (the
 * caption then reads "unknown", never a guess). Several photos under the point give both dates; a single size gives
 * "1" (0.3 m) or "2" (0.6 m) ft per pixel, mixed sizes "1 to 2".
 */
export function flightAt(at: Position): { when: string; ftPerPixel: string } | null {
  if (!photos || !photoArea) return null;
  const [w, s, e, n] = photoArea;
  if (at[0] < w || at[0] > e || at[1] < s || at[1] > n) return null;
  const under = photos.filter((p) => p.date && p.ring.length > 3 && pointInRing(at, p.ring));
  if (!under.length) return null;
  const dates = [...new Set(under.map((p) => p.date!))].sort();
  const sizes = [...new Set(under.map((p) => (p.metresPerPixel !== null && p.metresPerPixel <= 0.45 ? "1" : "2")))].sort();
  return { when: flightWords({ dates, metresPerPixel: null }), ftPerPixel: sizes.length === 1 ? sizes[0]! : "1 to 2" };
}
