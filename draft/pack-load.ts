// The draft's map packs (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.5, §11.6; mount design §5 with the
// check's fixes). scripts/draft-pack.mjs writes them to .draft-pack/map (git-ignored); draft/map-assets.ts copies them
// into the build as map/*, with every outside source address left out of the copies. This module reads them from the
// page's own folder: every address here is relative to the page, so the draft never asks another host for anything.
//
// The formats are the pack script's own (app/map/pack.ts reads them): one uint32 LE index length, the JSON index
// {key: [offset, length]}, then the blobs; street.pack holds tiles/{z}/{x}/{y}, fonts/{fontstack}/{range} and
// sprites/{file}; aerial.pack holds tiles/{z}/{x}/{y} (512 px images) and dates.json; buildings.bin starts "RTB1";
// radar.json is in mm; storms.json holds the named report fields and the archived outlook. The artifact host serves no
// .pack or .bin (2026-11-29), so the build writes the three binary files as base64 text, map/street.b64.txt,
// map/aerial.b64.txt and map/buildings.b64.txt; each is fetched once, decoded here, and read in the formats above.
import { flightWords, readPhotoName } from "../app/map/flight";
import { pointInRing, type Position } from "../app/map/geometry";
import { decodeBuildings, readPack, type BuildingPoints, type Pack } from "../app/map/pack";
import { dayFacts, dayLabel, outlookFeatures, outlookValid, radarBandCells, type RadarBands, type StormPoint } from "../app/map/storm-day";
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

export interface Manifest {
  stormDay?: string;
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

export interface Packs {
  manifest: Manifest;
  day: SampleDay;
  reports: StormPoint[];
  radarGeo: RadarBands | null;
  radarBox: BoxArr | null;
  outlook: { type: "FeatureCollection"; features: unknown[] };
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

interface StormsFile {
  stormDay: string;
  reports: { items: Array<{ id: string; kind: string; time: string; magnitude: number | null; fScale?: string | null; place?: string | null; county?: string | null; lat: number; lon: number; preliminary?: boolean }> };
  outlook?: { layers?: Record<string, { features: Array<{ properties?: { valid?: string | null; expires?: string | null } | null }> }> };
}

interface RadarFile {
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
}

/**
 * The storms.json report rows as the shared storm-day code reads them (named fields only). `preliminary` is kept: the
 * SPC daily reports are preliminary (§5.3), and the popover line then carries the pinned note "early report" (S0b).
 */
export function stormPoints(items: StormsFile["reports"]["items"]): StormPoint[] {
  return items
    .filter((r) => r.kind === "hail" || r.kind === "wind" || r.kind === "tornado")
    .map((r) => ({ id: r.id, kind: r.kind as StormPoint["kind"], time: r.time, magnitude: r.magnitude === null || r.magnitude === undefined ? null : Number(r.magnitude), fScale: r.fScale ?? null, place: r.place ?? null, county: r.county ?? null, lat: r.lat, lon: r.lon, preliminary: r.preliminary === true }));
}

/** The sample day in the pinned day-row shape: its date and label come from the pack, never from draft source. */
export function sampleDay(date: string, reports: readonly StormPoint[], radarStored: boolean): SampleDay {
  const f = dayFacts(reports, { date, radarStored });
  return { date, label: dayLabel(date), sample: true, hail: f.hail, largest: f.largest, largestHailIn: f.largestHailIn, wind: f.wind, windNote: f.windNote, tornado: f.tornado, radar: f.radar };
}

/** Reads the pack's index files: null when this build carries no map packs (the drawn map stays, D-A). */
export async function loadPackIndex(): Promise<Omit<Packs, "hosts"> | null> {
  let manifest: Manifest;
  try {
    manifest = await json<Manifest>("manifest.json");
  } catch {
    return null;
  }
  const has = (n: string) => manifest.files.some((f) => f.name === n);
  const storms = await json<StormsFile>("storms.json");
  const radar = has("radar.json") ? await json<RadarFile>("radar.json").catch(() => null) : null;
  const reports = stormPoints(storms.reports.items);
  const date = storms.stormDay || manifest.stormDay || "";
  const radarGeo = radar ? radarBandCells(radar) : null;
  const aer = manifest.files.find((f) => f.name === PACK_TEXT.aerial);
  const ab = aer?.bounds as { z14?: BoxArr; detailTiles?: BoxArr } | undefined;
  const flown = (aer as { counts?: { dates?: unknown } } | undefined)?.counts?.dates;
  const fileOf = (n: string) => manifest.files.find((f) => f.name === n);
  return {
    manifest,
    day: sampleDay(date, reports, Boolean(radarGeo)),
    reports,
    radarGeo,
    radarBox: radar ? [radar.west - radar.dlon / 2, radar.south - radar.dlat / 2, radar.east + radar.dlon / 2, radar.north + radar.dlat / 2] : null,
    outlook: outlookFeatures((storms.outlook?.layers ?? {}) as never) as Packs["outlook"],
    outlookValid: outlookValid(storms.outlook?.layers?.categorical?.features?.find((f) => f.properties?.valid && f.properties?.expires)?.properties ?? {}),
    stored: manifest.bounds?.serviceArea ?? SERVICE_AREA,
    aerial: ab?.z14 && ab.detailTiles ? { city: ab.z14, near: ab.detailTiles } : null,
    checked: { reports: shortDate(fileOf("storms.json")?.fetched?.from), radar: shortDate(fileOf("radar.json")?.fetched?.from) },
    aerialDates: Array.isArray(flown) ? flown.filter((d): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d)).sort() : [],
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
