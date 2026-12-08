// The map data pack for "Rooftec Draft 1" (map-toolbar spec §11.5, §11.6 E8, §8.2, §8.3; Carson's answers of
// 2026-11-28 in §13). The draft can make no outside request, so this script fetches real public map data once and
// writes it as a few relative files the draft reads through MapLibre's `pack://` protocol.
//
//   npm run draft:pack          (node scripts/draft-pack.mjs)
//
// Downloads go to .draft-pack/cache/; a re-run reads the cache and fetches only what it does not hold (delete the
// cache to fetch afresh). The output goes to .draft-pack/map/:
//   street.pack     OpenFreeMap vector tiles for the service area, z10 to z14, uncompressed; Noto Sans glyphs; sprites
//   style.json      the Rooftec street style with every address on pack://, no Natural Earth relief
//   buildings.bin   USA Structures residential points ("RTB1", count, then int32 microdegree longitude, latitude pairs)
//   aerial.pack     NAIP 2023: z14 over the city box, z15 to z17 over one 1 km² neighbourhood, and dates.json
//   storms.json     SPC reports for the default storm day and the archived SPC day-1 outlook issued at 1300 UTC
//   radar.json      the MRMS MESH 24-hour maximum for the default storm day, cropped to the service area
//   storms-YYYY-MM-DD.json, radar-YYYY-MM-DD.json   the same two files for each other packed storm day (S1, S2, S4)
//   jobs.json       each sample job of the Pipeline and Index (fixtures/canvas/registry.ts JOBS) placed on a real Sioux
//                   Falls building at or near its address (Carson, 2026-11-29, decision register part G): the US Census
//                   Bureau geocoder first, Nominatim only where Census finds nothing, then a marked approximate spot
//   manifest.json   every file with its size, SHA-256, source, licence fact, credit line, fetch dates and bounds
// Both folders are git-ignored: packed public map data is never committed.
//
// The repo's own code is reused through Node's type stripping: the service area and the SPC and MRMS addresses
// (server/storm/import.ts), the building index address and fields (server/buildings/import.ts), the SPC parser and
// the MESH window (packages/domain/src/storm.ts), the GRIB2 reader (server/storm/grib2.ts), the NAIP address, fields
// and photo-name reader (app/map/aerial.ts) and the Rooftec street style (app/map/rooftec-style.ts). Two module hooks
// let Node load them: an import without an extension gets ".ts", and a JSON import without `with { type: "json" }`
// is read as JSON.
//
// Rules: named fields only, never outFields=*; no City of Sioux Falls data; no owner or contact data, and no address
// but the sample jobs' own street lines in jobs.json (part G, 2026-11-29: real job data may go into the private draft;
// still never into git: the folder is git-ignored); a User-Agent naming the app and its address and no person (the two
// geocoders get the generic "rooftec-draft-pack", and only the address text is sent to them); at most 4 requests at once to any host; every request
// times out and is retried up to 3 times with a growing pause. A source that refuses stops its own file only: the
// script says which, writes the rest, lists the problem in the manifest and exits with code 1. Nothing is invented in
// a refused source's place.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

import { BASE64_SOURCE_MAX_BYTES, HOST_TEXT_MAX_BYTES } from "../draft/artifact-host.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ROOT_URL = pathToFileURL(ROOT).href;
const OUT = join(ROOT, ".draft-pack");
const CACHE = join(OUT, "cache");
const MAP = join(OUT, "map");

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? "";
    if (parent.startsWith(ROOT_URL) && parent.endsWith(".ts") && /^\.{1,2}\//.test(specifier) && !/\.(?:[cm]?[jt]s|json)$/.test(specifier)) {
      const url = new URL(`${specifier}.ts`, parent);
      if (existsSync(fileURLToPath(url))) return { url: url.href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(ROOT_URL) && url.endsWith(".json") && context.importAttributes?.type !== "json") {
      return { format: "module", source: `export default ${readFileSync(fileURLToPath(url), "utf8")};`, shortCircuit: true };
    }
    return nextLoad(url, context);
  },
});

const { SERVICE_AREA, SPC_DAILY, MESH_DAILY_KEY, MRMS_BUCKET, USER_AGENT: STORM_USER_AGENT } = await import("../server/storm/import.ts");
const { USA_STRUCTURES, STRUCTURE_FIELDS } = await import("../server/buildings/import.ts");
const { parseSpcDaily, meshWindow } = await import("../packages/domain/src/storm.ts");
const { readMrmsGrib2 } = await import("../server/storm/grib2.ts");
const { NAIP_SERVICE, PHOTO_FIELDS, AERIAL_SOURCE, readPhotoName } = await import("../app/map/aerial.ts");
const { rooftecStreetStyle } = await import("../app/map/rooftec-style.ts");
const { normalizeAddress } = await import("../packages/domain/src/leads.ts");
const { jobFallback, snapChoice } = await import("../app/map/pack.ts");

// ---- Settings ---------------------------------------------------------------------------------------------------

/**
 * The default storm day of the sample: SPC's report day from 1200 UTC on this date to 1159 UTC the next. Its files keep
 * the names storms.json and radar.json, and the aerial sample is centred on one of its hail reports.
 */
const STORM_DAY = "2025-07-09";
/**
 * More real storm days for the Storms tab's date picker, several days at once and the storm filter (spec §5.4 S1, S2,
 * S4), screened 2026-11-29 from the SPC daily reports and MRMS MESH near Sioux Falls. 2025-04-28 has a radar estimate
 * and no report in the service area. Each day adds about 20 to 30 KB.
 */
const MORE_STORM_DAYS = ["2025-09-16", "2025-08-05", "2025-07-28", "2025-07-23", "2025-04-28", "2024-07-29", "2024-05-06"];
/** Every packed storm day, newest first. */
const STORM_DAYS = [STORM_DAY, ...MORE_STORM_DAYS].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
if (new Set(STORM_DAYS).size !== STORM_DAYS.length || !STORM_DAYS.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) throw new Error("the storm days must be distinct YYYY-MM-DD dates");
/** A day's file names: the default day keeps storms.json and radar.json. */
const stormsName = (day) => (day === STORM_DAY ? "storms.json" : `storms-${day}.json`);
const radarName = (day) => (day === STORM_DAY ? "radar.json" : `radar-${day}.json`);
/** The Sioux Falls city box (spec §11.6): the aerial sample stays inside it. */
const CITY_BOX = { west: -96.85, south: 43.46, east: -96.6, north: 43.62 };
/** Used only when no hail report of the storm day falls inside the city box ("else the east side"). */
const EAST_SIDE = { lat: 43.54, lon: -96.66 };
const STREET_ZOOMS = { min: 10, max: 14 };
/** OpenFreeMap's offline cap (spec P11): under 3,000 tiles a download. */
const STREET_TILE_CAP = 3000;
const FONTS = ["Noto Sans Regular", "Noto Sans Bold", "Noto Sans Italic"];
const GLYPH_RANGES = ["0-255", "256-511", "1024-1279", "8192-8447"];
const SPRITE_FILES = ["ofm.json", "ofm.png", "ofm@2x.json", "ofm@2x.png"];
const AERIAL_CITY_ZOOM = 14;
const AERIAL_DETAIL_ZOOMS = [15, 16, 17];
const NEIGHBOURHOOD_METRES = 1000;
/**
 * JPEG quality steps for the aerial pack: first the exact URL the live map uses (the service's own quality), then
 * lower qualities only if the pack would pass the size limit.
 */
const AERIAL_QUALITIES = [null, 75, 60];
/**
 * The size limits (draft/artifact-host.ts). A binary file (.pack, .bin) may be at most 12,000,000 bytes: the largest
 * binary pack whose base64 copy (draft/map-assets.ts) fits the artifact host's 16,000,000-byte text limit. A JSON file
 * is served as text, so it may be up to that text limit.
 */
const MAX_BINARY_BYTES = BASE64_SOURCE_MAX_BYTES;
const MAX_JSON_BYTES = HOST_TEXT_MAX_BYTES;
const maxBytes = (name) => (name.endsWith(".json") ? MAX_JSON_BYTES : MAX_BINARY_BYTES);
const PER_HOST = 4;
const RETRIES = 3;
/** USA Structures residential structures in the service area, measured 2026-11-28 with returnCountOnly (spec O2). */
const PINNED_RESIDENTIAL = 90_313;
const RESIDENTIAL = "OCC_CLS='Residential'";
const BUILDING_FIELDS = ["LATITUDE", "LONGITUDE"];

/** The same form as the storm import's label: the app and its address, no person. */
const ADDRESS = /\(([^()\s]+)\)$/.exec(STORM_USER_AGENT)?.[1];
if (!ADDRESS) throw new Error("server/storm/import.ts USER_AGENT no longer ends with the app's address in brackets");
const USER_AGENT = `Rooftec draft pack (${ADDRESS})`;

/** Credit lines, word for word. The draft allows no links, so every line is plain text (spec §8.2). */
const CREDIT = {
  street: "OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)", // D3, draft
  buildings: "Buildings: USA Structures, ORNL / FEMA (CC BY 4.0)", // D5 short line, app/map/layers.ts
  aerial: AERIAL_SOURCE.attribution, // D4, app/map/aerial.ts
  reports: "Storm reports: NOAA/NWS SPC", // D6 as built, app/map/layers.ts
  outlook: "Source: NOAA/NWS Storm Prediction Center. Not endorsed by NOAA.", // D8b, Proposed
  radar: "Radar hail: derived from NOAA MRMS. Not endorsed by NOAA.", // D7, the Proposed single line
};

/** Licence facts for a packed copy (spec §8.3), recorded as plain facts. */
const LICENCE = {
  street:
    "OpenStreetMap data in the vector tiles: ODbL 1.0. OpenMapTiles schema and design: CC BY 4.0. Noto Sans glyphs: SIL OFL-1.1. Maki icons in the sprites: CC0 1.0.",
  style:
    "OpenFreeMap styles: MIT. OSM Liberty and OSM Bright style code: BSD 3-Clause; design: CC BY 4.0. Texts in app/map/LICENSE-openfreemap-liberty.md. Rooftec's changes come from app/map/rooftec-style.ts.",
  buildings:
    "USA Structures: the ArcGIS item 0ec8512ad21e4bb987d7e848d14e7e24 lists Creative Commons by Attribution (CC BY 4.0); the FEMA data.gov record lists U.S. Government Works, public domain (spec §8.2 D5). Credit: Oak Ridge National Laboratory (ORNL); Federal Emergency Management Agency (FEMA) Geospatial Response Office.",
  aerial: "USDA NAIP: public domain (Use Constraints: None), credit to USDA.",
  noaa: "NOAA data: public domain (U.S. Government work). MRMS through NOAA Open Data Dissemination: can be used as desired.",
};

// ---- Fetching: a cache, at most 4 requests per host, timeouts and retries ------------------------------------------

class FetchError extends Error {}
const stats = { fetched: 0, fromCache: 0, bytes: 0, retries: 0, hosts: new Map() };

function hostQueue(host) {
  let q = stats.hosts.get(host);
  if (!q) stats.hosts.set(host, (q = { active: 0, peak: 0, requests: 0, waiting: [] }));
  return q;
}

/** Waits for one of the host's 4 slots. The release hands the slot straight to the next waiter, so 4 is never passed. */
async function takeSlot(host) {
  const q = hostQueue(host);
  if (q.active < PER_HOST) q.active++;
  else await new Promise((resolve) => q.waiting.push(resolve));
  q.peak = Math.max(q.peak, q.active);
  q.requests++;
  return () => {
    const next = q.waiting.shift();
    if (next) next();
    else q.active--;
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchOnce(url, timeoutMs, userAgent = USER_AGENT) {
  const release = await takeSlot(new URL(url).host);
  try {
    const res = await fetch(url, { headers: { "user-agent": userAgent }, signal: AbortSignal.timeout(timeoutMs) });
    const body = Buffer.from(await res.arrayBuffer());
    return { ok: res.ok, status: res.status, type: res.headers.get("content-type") ?? "", body };
  } finally {
    release();
  }
}

/** One request with up to 3 retries after 1, 2 and 4 seconds. A refusal (a 4xx other than 408 or 429) is not retried. */
async function fetchRetry(url, { timeoutMs = 60_000, check, userAgent, before } = {}) {
  for (let attempt = 1; ; attempt++) {
    let reason;
    let retry;
    try {
      await before?.();
      const r = await fetchOnce(url, timeoutMs, userAgent);
      if (r.ok) {
        const bad = check?.(r.body, r.type);
        if (!bad) return r;
        reason = bad;
        retry = true;
      } else {
        reason = `answered HTTP ${r.status}`;
        retry = r.status === 408 || r.status === 429 || r.status >= 500;
      }
    } catch (error) {
      reason = error?.name === "TimeoutError" ? `timed out after ${timeoutMs / 1000} s` : `failed (${error?.cause?.code ?? error?.message})`;
      retry = true;
    }
    if (!retry || attempt > RETRIES) throw new FetchError(`${url} ${reason}${attempt > 1 ? ` (after ${attempt} tries)` : ""}`);
    stats.retries++;
    await sleep(1000 * 2 ** (attempt - 1));
  }
}

/** A cached download: the body and a small note of where and when it was fetched. A missing note means fetch again. */
async function cached(url, rel, options) {
  const file = join(CACHE, rel);
  const note = `${file}.meta.json`;
  if (existsSync(file) && existsSync(note)) {
    stats.fromCache++;
    return { body: readFileSync(file), meta: JSON.parse(readFileSync(note, "utf8")) };
  }
  const r = await fetchRetry(url, options);
  stats.fetched++;
  stats.bytes += r.body.length;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, r.body);
  const meta = { url, fetchedAt: new Date().toISOString(), contentType: r.type, bytes: r.body.length };
  writeFileSync(note, JSON.stringify(meta));
  return { body: r.body, meta };
}

const shortHash = (text) => createHash("sha256").update(text).digest("hex").slice(0, 16);
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const isGzip = (b) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
const isPng = (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47;

/** ArcGIS answers some errors with HTTP 200 and an error body: that counts as a failure, never as data. */
function arcgisJson(body) {
  try {
    const json = JSON.parse(body.toString("utf8"));
    return json?.error ? `answered an error: ${JSON.stringify(json.error).slice(0, 200)}` : null;
  } catch {
    return "answered something that is not JSON";
  }
}
const jsonBody = (body) => {
  try {
    JSON.parse(body.toString("utf8"));
    return null;
  } catch {
    return "answered something that is not JSON";
  }
};

/** Every source and fetch time behind one output file. */
class Sources {
  constructor() {
    this.items = [];
  }
  add(meta) {
    this.items.push(meta);
    return meta;
  }
  span() {
    const times = this.items.map((m) => m.fetchedAt).sort();
    return { from: times[0] ?? null, to: times.at(-1) ?? null, requests: this.items.length };
  }
}

// ---- Tiles ------------------------------------------------------------------------------------------------------

const lon2x = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};
const x2lon = (x, z) => (x / 2 ** z) * 360 - 180;
const y2lat = (y, z) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
const round6 = (v) => Math.round(v * 1e6) / 1e6;

/** Every tile at zoom z that touches the box. */
function tilesFor(box, z) {
  const out = [];
  for (let x = lon2x(box.west, z); x <= lon2x(box.east, z); x++) {
    for (let y = lat2y(box.north, z); y <= lat2y(box.south, z); y++) out.push({ z, x, y });
  }
  return out;
}

/** The box the tiles cover, edge to edge. */
function tileBounds(tiles) {
  const z = tiles[0].z;
  const xs = tiles.map((t) => t.x);
  const ys = tiles.map((t) => t.y);
  return {
    west: round6(x2lon(Math.min(...xs), z)),
    south: round6(y2lat(Math.max(...ys) + 1, z)),
    east: round6(x2lon(Math.max(...xs) + 1, z)),
    north: round6(y2lat(Math.min(...ys), z)),
  };
}

/** MapLibre 6.16's `{bbox-epsg-3857}` for a tile: the same numbers, so the URL is the one the live map asks for. */
function tileBBox3857(x, y, z) {
  const extent = 2 * Math.PI * 6378137;
  const tiles = 2 ** z;
  const size = extent / tiles;
  const minX = -Math.PI * 6378137;
  const minY = Math.PI * 6378137 - extent;
  const fromBottom = tiles - y - 1;
  return `${minX + x * size},${minY + fromBottom * size},${minX + (x + 1) * size},${minY + (fromBottom + 1) * size}`;
}

const asArray = (box) => [box.west, box.south, box.east, box.north];
const inBox = (box) => (p) => p.lat >= box.south && p.lat <= box.north && p.lon >= box.west && p.lon <= box.east;

// ---- Pack files -------------------------------------------------------------------------------------------------

/** The spike's pack format: uint32 LE index length, the UTF-8 JSON index {key: [offset, length]}, then the blobs. */
function writePack(entries) {
  const sorted = [...entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const index = {};
  let offset = 0;
  for (const [key, blob] of sorted) {
    if (key in index) throw new Error(`the pack key ${key} appears twice`);
    index[key] = [offset, blob.length];
    offset += blob.length;
  }
  const head = Buffer.from(JSON.stringify(index), "utf8");
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  const pack = Buffer.concat([size, head, ...sorted.map(([, blob]) => blob)]);
  // Read it back: every entry must come out byte for byte.
  const n = pack.readUInt32LE(0);
  const back = JSON.parse(pack.subarray(4, 4 + n).toString("utf8"));
  for (const [key, blob] of sorted) {
    const [o, l] = back[key];
    if (!pack.subarray(4 + n + o, 4 + n + o + l).equals(blob)) throw new Error(`the pack entry ${key} does not read back`);
  }
  return { pack, entries: sorted.length, indexBytes: head.length };
}

const outputs = new Map();
const problems = [];

/** Writes one output file, or refuses it when it passes the size limit. */
function emit(name, data, entry) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === "string" ? data : `${JSON.stringify(data)}\n`, "utf8");
  const max = maxBytes(name);
  if (buf.length > max) throw new Error(`${name} is ${buf.length.toLocaleString("en-US")} bytes, over the ${max.toLocaleString("en-US")}-byte limit`);
  const tmp = join(MAP, `${name}.tmp`);
  writeFileSync(tmp, buf);
  renameSync(tmp, join(MAP, name));
  outputs.set(name, { name, bytes: buf.length, sha256: sha256(buf), ...entry });
  console.log(`  wrote ${name}: ${buf.length.toLocaleString("en-US")} bytes`);
}

/** Runs one file's step. A failure stops that file only: its old copy is removed so the folder and manifest agree. */
async function step(names, run) {
  try {
    return await run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    for (const name of names) {
      rmSync(join(MAP, name), { force: true });
      outputs.delete(name);
    }
    problems.push(`${names.join(" and ")}: not written. ${message}`);
    console.error(`  ${names.join(", ")} not written: ${message}`);
    return null;
  }
}

/** Every string in a JSON value. */
function strings(value, out = []) {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) strings(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) strings(v, out);
  return out;
}

// ---- 1. Storm reports and the outlook (storms.json, storms-YYYY-MM-DD.json) ---------------------------------------

/** Each packed day's largest reported hail size in inches (null when no hail report gives one), for the manifest's stormDays. */
const stormFacts = new Map();
const largestHailIn = (items) => {
  const sizes = items.filter((r) => r.kind === "hail" && typeof r.magnitude === "number" && Number.isFinite(r.magnitude)).map((r) => r.magnitude);
  return sizes.length ? Math.max(...sizes) : null;
};

const OUTLOOK_LAYERS = [
  ["categorical", "cat"],
  ["hail", "hail"],
  ["wind", "wind"],
  ["tornado", "torn"],
];
/** The SPC outlook archive: one GeoJSON file per layer of each issued outlook. */
const SPC_OUTLOOK = (day, issue, layer) =>
  `https://www.spc.noaa.gov/products/outlook/archive/${day.slice(0, 4)}/day1otlk_${day.replaceAll("-", "")}_${issue}_${layer}.lyr.geojson`;
/** "202507091300" as an ISO instant. */
const spcTime = (t) => (/^\d{12}$/.test(t ?? "") ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(8, 10)}:${t.slice(10, 12)}:00Z` : null);

async function packStorms(day, name) {
  console.log(`${name}: SPC reports and the day-1 outlook for ${day}`);
  const sources = new Sources();
  const yymmdd = day.slice(2).replaceAll("-", "");
  const files = [];
  const items = [];
  for (const kind of ["hail", "wind", "tornado"]) {
    const url = SPC_DAILY(yymmdd, kind);
    const { body, meta } = await cached(url, `spc/reports/${url.split("/").at(-1)}`, {
      check: (b) => (/^time,/i.test(b.toString("utf8").trimStart()) ? null : "answered something that is not an SPC report file"),
    });
    sources.add(meta);
    const all = parseSpcDaily(kind, day, body.toString("utf8"));
    const inside = all.filter(inBox(SERVICE_AREA));
    files.push({ kind, url, fetchedAt: meta.fetchedAt, rowsInFile: all.length, inServiceArea: inside.length });
    for (const r of inside) {
      items.push({
        id: r.sourceKey,
        kind: r.kind,
        time: r.occurredAt,
        magnitude: r.magnitude,
        unit: r.unit,
        fScale: r.fScale,
        place: r.place,
        county: r.county,
        state: r.state,
        office: r.office,
        lat: r.lat,
        lon: r.lon,
        // The daily files give a tornado's start only; its end stays unknown (null), never guessed.
        end: r.kind === "tornado" ? (r.endLat !== null && r.endLon !== null ? { lat: r.endLat, lon: r.endLon } : null) : undefined,
        preliminary: r.preliminary,
      });
    }
  }
  items.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));

  const layers = {};
  for (const [name, layer] of OUTLOOK_LAYERS) {
    const url = SPC_OUTLOOK(day, "1300", layer);
    const { body, meta } = await cached(url, `spc/outlook/${url.split("/").at(-1)}`, {
      check: (b) => {
        try {
          return Array.isArray(JSON.parse(b.toString("utf8")).features) ? null : "answered GeoJSON with no features list";
        } catch {
          return "answered something that is not GeoJSON";
        }
      },
    });
    sources.add(meta);
    const features = JSON.parse(body.toString("utf8")).features;
    const props = features[0]?.properties ?? {};
    layers[name] = {
      url,
      fetchedAt: meta.fetchedAt,
      issued: spcTime(props.ISSUE),
      valid: spcTime(props.VALID),
      expires: spcTime(props.EXPIRE),
      features: features.map((f) => ({
        type: "Feature",
        properties: {
          label: f.properties?.LABEL ?? null,
          words: f.properties?.LABEL2 ?? null,
          dn: f.properties?.DN ?? null,
          issued: spcTime(f.properties?.ISSUE),
          valid: spcTime(f.properties?.VALID),
          expires: spcTime(f.properties?.EXPIRE),
          stroke: f.properties?.stroke ?? null,
          fill: f.properties?.fill ?? null,
        },
        geometry: f.geometry,
      })),
    };
  }

  const counts = { hail: 0, wind: 0, tornado: 0 };
  for (const r of items) counts[r.kind]++;
  const next = new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000 - 60_000).toISOString();
  const storms = {
    sample: `A dated sample: the real storm day ${day}. Reports are preliminary; the outlook is a forecast.`,
    stormDay: day,
    reportWindow: { from: `${day}T12:00:00Z`, to: next.replace(".000Z", "Z") },
    area: { name: "service area", ...SERVICE_AREA },
    reports: {
      evidence: "reported",
      preliminary: true,
      credit: CREDIT.reports,
      note: "Named fields only, parsed by packages/domain parseSpcDaily: a magnitude of UNK is null; hail in inches, wind in mph, a tornado's strength in fScale. Comments are left out.",
      files,
      counts,
      items,
    },
    outlook: {
      evidence: "forecast",
      product: "SPC day 1 convective outlook issued 1300 UTC",
      credit: CREDIT.outlook,
      layers,
    },
  };
  const outlookFeatures = Object.values(layers).reduce((n, l) => n + l.features.length, 0);
  console.log(`  reports in the service area: ${counts.hail} hail, ${counts.wind} wind, ${counts.tornado} tornado; outlook features: ${outlookFeatures}`);
  emit(name, storms, {
    kind: "storm reports and outlook",
    source: [...files.map((f) => f.url), ...Object.values(layers).map((l) => l.url)],
    licence: LICENCE.noaa,
    credit_line: `${CREDIT.reports} · ${CREDIT.outlook}`,
    credit_lines: { reports: CREDIT.reports, outlook: CREDIT.outlook },
    fetched: sources.span(),
    bounds: { reports: asArray(SERVICE_AREA), outlook: "the whole outlook as SPC published it (national polygons)" },
    counts: { ...counts, outlookFeatures },
  });
  stormFacts.set(day, { largestHailIn: largestHailIn(items) });
  return storms;
}

// ---- 2. The radar crop (radar.json, radar-YYYY-MM-DD.json) -----------------------------------------------------------

async function packRadar(day, name) {
  // SPC's report day runs from 1200 UTC on the day to 1159 UTC the next. MESH_DAILY_KEY(d) names the 24-hour maximum
  // ending 1200 UTC on d (importMeshDay), so the file that covers the storm day is the one keyed the day after.
  const after = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const key = MESH_DAILY_KEY(after);
  const url = `${MRMS_BUCKET}/${key}`;
  console.log(`${name}: MRMS ${key}`);
  const { body, meta } = await cached(url, `mrms/${key}`, {
    timeoutMs: 120_000,
    check: (b) => (isGzip(b) || b.toString("ascii", 0, 4) === "GRIB" ? null : "answered something that is not a GRIB2 file"),
  });
  const grib = isGzip(body) ? gunzipSync(body) : body;
  const field = readMrmsGrib2(grib, SERVICE_AREA);
  const window = meshWindow(field.validAt);
  if (window.from !== `${day}T12:00:00.000Z`) throw new Error(`the MRMS file covers ${window.from} to ${window.to}, not the storm day ${day}`);
  // Rounded to 0.1 mm as the storm import stores them; -1 and -3 stay as written.
  const values = Array.from(field.crop.values, (v) => Math.round(v * 10) / 10);
  const { rows, cols, di, dj } = field.crop;
  let max = -Infinity;
  let maxAt = null;
  const tally = { aboveZero: 0, zero: 0, noMesh: 0, noCoverage: 0, other: 0 };
  values.forEach((v, i) => {
    if (v > 0) tally.aboveZero++;
    else if (v === 0) tally.zero++;
    else if (v === -1) tally.noMesh++;
    else if (v === -3) tally.noCoverage++;
    else tally.other++;
    // The largest estimate above zero only: a grid with none has no maximum (null), never -1 or -3 as a size.
    if (v > 0 && v > max) {
      max = v;
      maxAt = { lat: round6(field.crop.north - Math.floor(i / cols) * dj), lon: round6(field.crop.west + (i % cols) * di) };
    }
  });
  if (max === -Infinity) max = null;
  const radar = {
    product: "NOAA MRMS MESH_Max_1440min_00.50: the 24-hour maximum of the maximum estimated size of hail (MESH)",
    source: url,
    fetchedAt: meta.fetchedAt,
    validTime: field.validAt,
    window,
    stormDay: day,
    evidence: "radar_estimated",
    units: "mm",
    west: round6(field.crop.west),
    south: round6(field.crop.north - (rows - 1) * dj),
    east: round6(field.crop.west + (cols - 1) * di),
    north: round6(field.crop.north),
    nx: cols,
    ny: rows,
    dlon: round6(di),
    dlat: round6(dj),
    grid: "west, south, east and north are the outer cell centres; each value is one cell of dlon by dlat degrees around its centre",
    values,
    note: "Values in mm, row-major from the north-west cell, north to south. -1 means MRMS computed no MESH there (no estimate; not a gap in coverage); -3 means outside radar coverage (unknown). Neither is ever read as no hail. 0 is an estimate of no hail. A value above zero is an estimate, not a report and not a sign that any roof was hit.",
    summary: { maxMm: max, maxAt, cells: tally },
    credit: CREDIT.radar,
  };
  console.log(`  ${cols} × ${rows} cells at ${di}°; max ${max} mm at ${maxAt?.lat}, ${maxAt?.lon}; above zero ${tally.aboveZero}, -1 ${tally.noMesh}, -3 ${tally.noCoverage}`);
  emit(name, radar, {
    kind: "radar hail estimate",
    source: [url],
    licence: LICENCE.noaa,
    credit_line: CREDIT.radar,
    fetched: { from: meta.fetchedAt, to: meta.fetchedAt, requests: 1 },
    bounds: [radar.west, radar.south, radar.east, radar.north],
    counts: { nx: cols, ny: rows, ...tally, maxMm: max },
  });
  return radar;
}

// ---- 3. Building points (buildings.bin) ---------------------------------------------------------------------------

async function packBuildings() {
  console.log("buildings.bin: USA Structures residential points in the service area");
  for (const f of BUILDING_FIELDS) if (!STRUCTURE_FIELDS.includes(f)) throw new Error(`${f} is not among server/buildings/import.ts STRUCTURE_FIELDS`);
  const sources = new Sources();
  const area = {
    where: RESIDENTIAL,
    geometry: JSON.stringify({ xmin: SERVICE_AREA.west, ymin: SERVICE_AREA.south, xmax: SERVICE_AREA.east, ymax: SERVICE_AREA.north, spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
  };
  const layerUrl = `${USA_STRUCTURES}?f=json`;
  const layerHit = await cached(layerUrl, `usa-structures/layer-${shortHash(layerUrl)}.json`, { check: arcgisJson });
  sources.add(layerHit.meta);
  const layerInfo = JSON.parse(layerHit.body.toString("utf8"));
  const pageSize = Math.min(2000, Number(layerInfo.maxRecordCount) || 2000);
  const countUrl = `${USA_STRUCTURES}/query?${new URLSearchParams({ ...area, returnCountOnly: "true", f: "json" })}`;
  const countHit = await cached(countUrl, `usa-structures/count-${shortHash(countUrl)}.json`, { check: arcgisJson });
  sources.add(countHit.meta);
  const count = JSON.parse(countHit.body.toString("utf8")).count;
  if (!Number.isInteger(count)) throw new Error("the count query gave no count");
  const pageUrl = (offset) =>
    `${USA_STRUCTURES}/query?${new URLSearchParams({
      ...area,
      outFields: BUILDING_FIELDS.join(","),
      returnGeometry: "false",
      orderByFields: "OBJECTID",
      resultOffset: String(offset),
      resultRecordCount: String(pageSize),
      f: "json",
    })}`;
  const offsets = [];
  for (let o = 0; o < count; o += pageSize) offsets.push(o);
  const pages = await Promise.all(
    offsets.map(async (offset) => {
      const url = pageUrl(offset);
      if (new URL(url).searchParams.get("outFields")?.includes("*")) throw new Error("outFields=* is never asked for");
      const hit = await cached(url, `usa-structures/page-${String(offset).padStart(6, "0")}-${shortHash(url)}.json`, { timeoutMs: 120_000, check: arcgisJson });
      sources.add(hit.meta);
      const body = JSON.parse(hit.body.toString("utf8"));
      if (!Array.isArray(body.features)) throw new Error(`the page at ${offset} held no features`);
      return { offset, features: body.features, more: Boolean(body.exceededTransferLimit) };
    }),
  );
  const last = pages.at(-1);
  if (last && last.more) throw new Error(`the last page (offset ${last.offset}) says more rows follow: the count changed while paging`);
  const points = [];
  let refused = 0;
  for (const page of pages) {
    for (const f of page.features) {
      const a = f.attributes ?? {};
      // A missing coordinate is refused, as server/buildings/import.ts does: Number(null) is 0, the equator.
      if (typeof a.LATITUDE !== "number" || typeof a.LONGITUDE !== "number" || !a.LATITUDE || !a.LONGITUDE || Math.abs(a.LATITUDE) > 90 || Math.abs(a.LONGITUDE) > 180) {
        refused++;
        continue;
      }
      // The service may add its own row id (OBJECTID); it is not kept.
      const extra = Object.keys(a).filter((k) => !BUILDING_FIELDS.includes(k) && k !== "OBJECTID");
      if (extra.length) throw new Error(`the service answered fields not asked for: ${extra.join(", ")}`);
      points.push([Math.round(a.LONGITUDE * 1e6), Math.round(a.LATITUDE * 1e6)]);
    }
  }
  const read = pages.reduce((n, p) => n + p.features.length, 0);
  if (read !== count) throw new Error(`the pages held ${read} rows where the count query said ${count}`);
  const buf = Buffer.alloc(8 + points.length * 8);
  buf.write("RTB1", 0, "ascii");
  buf.writeUInt32LE(points.length, 4);
  points.forEach(([lon, lat], i) => {
    buf.writeInt32LE(lon, 8 + i * 8);
    buf.writeInt32LE(lat, 12 + i * 8);
  });
  const outside = points.filter(([lon, lat]) => !inBox(SERVICE_AREA)({ lon: lon / 1e6, lat: lat / 1e6 })).length;
  const inCity = points.filter(([lon, lat]) => inBox(CITY_BOX)({ lon: lon / 1e6, lat: lat / 1e6 })).length;
  console.log(`  count query ${count}; pages ${pages.length}; points ${points.length}; refused ${refused}; centre outside the service area ${outside}; in the city box ${inCity}`);
  emit("buildings.bin", buf, {
    kind: "building points",
    layout: '4-byte magic "RTB1", uint32 LE count, then count pairs of int32 LE (longitude, latitude) in microdegrees',
    source: [USA_STRUCTURES],
    query: { where: RESIDENTIAL, outFields: BUILDING_FIELDS.join(","), geometry: "the service area envelope, EPSG:4326, intersects", orderBy: "OBJECTID", pageSize },
    licence: LICENCE.buildings,
    credit_line: CREDIT.buildings,
    source_copyright: layerInfo.copyrightText ?? null,
    data_last_edit: typeof layerInfo.editingInfo?.dataLastEditDate === "number" ? new Date(layerInfo.editingInfo.dataLastEditDate).toISOString() : null,
    fetched: sources.span(),
    bounds: asArray(SERVICE_AREA),
    counts: { points: points.length, countQuery: count, pinned: PINNED_RESIDENTIAL, differenceFromPinned: points.length - PINNED_RESIDENTIAL, refused, centreOutsideArea: outside, inCityBox: inCity },
  });
  return { points: points.map(([lon, lat]) => ({ lon: lon / 1e6, lat: lat / 1e6 })), count };
}

// ---- 4. The street map (street.pack and style.json) ----------------------------------------------------------------

/** The draft's street style: Rooftec's style with every address on pack:// and the Natural Earth relief dropped. */
function draftStyle() {
  // rooftecStreetStyle() is app/map/rooftec-style.ts itself, imported with Node's type stripping: its RULES, building
  // outline and house numbers applied to the pinned Liberty copy, exactly as the live app builds it.
  const style = structuredClone(rooftecStreetStyle());
  const relief = Object.entries(style.sources).filter(([, s]) => s.type === "raster" && strings(s).some((v) => v.includes("natural_earth")));
  if (relief.length !== 1) throw new Error(`expected one Natural Earth relief source in the Liberty style, found ${relief.length}`);
  const [reliefId] = relief[0];
  delete style.sources[reliefId];
  const dropped = style.layers.filter((l) => l.source === reliefId).map((l) => l.id);
  style.layers = style.layers.filter((l) => l.source !== reliefId);
  const live = { tilejson: style.sources.openmaptiles?.url, glyphs: style.glyphs, sprite: style.sprite };
  if (typeof live.tilejson !== "string" || typeof live.glyphs !== "string" || typeof live.sprite !== "string") throw new Error("the Liberty style no longer names its TileJSON, glyphs and sprite as single URLs");
  style.sources.openmaptiles = {
    type: "vector",
    tiles: ["pack://street/tiles/{z}/{x}/{y}"],
    minzoom: 0,
    maxzoom: 14,
    bounds: asArray(SERVICE_AREA),
    attribution: CREDIT.street,
  };
  style.glyphs = "pack://street/fonts/{fontstack}/{range}";
  style.sprite = "pack://street/sprites/ofm";
  for (const l of style.layers) if (l.source && !style.sources[l.source]) throw new Error(`layer ${l.id} uses the missing source ${l.source}`);
  const outside = strings(style).filter((v) => /^http/i.test(v));
  if (outside.length) throw new Error(`style.json still holds outside addresses: ${outside.slice(0, 3).join(", ")}`);
  // Every font stack the style draws with must be packed, one font a stack.
  const stacks = new Set();
  for (const l of style.layers) {
    const f = l.layout?.["text-font"];
    if (f === undefined) continue;
    if (!Array.isArray(f) || !f.every((s) => typeof s === "string")) throw new Error(`layer ${l.id} has a text-font this script cannot read`);
    stacks.add(f.join(","));
  }
  for (const s of stacks) if (!FONTS.includes(s)) throw new Error(`the style draws with the font stack "${s}", which is not packed`);
  return { style, live, droppedLayers: dropped, reliefId, stacks: [...stacks] };
}

async function packStreets(made) {
  console.log("street.pack: OpenFreeMap tiles, glyphs and sprites for the service area");
  const sources = new Sources();
  const tj = await cached(made.live.tilejson, `openfreemap/${new URL(made.live.tilejson).pathname.split("/").filter(Boolean).join("_")}.tilejson`, { check: jsonBody });
  sources.add(tj.meta);
  const tilejson = JSON.parse(tj.body.toString("utf8"));
  const template = tilejson.tiles?.[0];
  if (typeof template !== "string" || !template.includes("{z}/{x}/{y}")) throw new Error("the TileJSON names no {z}/{x}/{y} tile address");
  if (!(tilejson.maxzoom >= STREET_ZOOMS.max)) throw new Error(`the TileJSON stops at zoom ${tilejson.maxzoom}`);
  const build = new URL(template).pathname.split("/").filter(Boolean).slice(0, -3).join("/");
  const tiles = [];
  for (let z = STREET_ZOOMS.min; z <= STREET_ZOOMS.max; z++) tiles.push(...tilesFor(SERVICE_AREA, z));
  if (tiles.length >= STREET_TILE_CAP) throw new Error(`${tiles.length} tiles is over OpenFreeMap's offline cap of ${STREET_TILE_CAP}`);
  console.log(`  build ${build}: ${tiles.length} tiles at z${STREET_ZOOMS.min}-${STREET_ZOOMS.max}`);
  const entries = [];
  let tileBytes = 0;
  let empty = 0;
  const perZoom = {};
  await Promise.all(
    tiles.map(async ({ z, x, y }) => {
      const url = template.replace("{z}", z).replace("{x}", x).replace("{y}", y);
      const hit = await cached(url, `openfreemap/${build}/${z}/${x}/${y}.pbf`, { timeoutMs: 60_000 });
      sources.add(hit.meta);
      const raw = isGzip(hit.body) ? gunzipSync(hit.body) : hit.body;
      if (raw.length === 0) empty++;
      tileBytes += raw.length;
      perZoom[z] = (perZoom[z] ?? 0) + 1;
      entries.push([`tiles/${z}/${x}/${y}`, raw]);
    }),
  );
  let glyphBytes = 0;
  await Promise.all(
    FONTS.flatMap((font) =>
      GLYPH_RANGES.map(async (range) => {
        const url = made.live.glyphs.replace("{fontstack}", encodeURIComponent(font)).replace("{range}", range);
        const hit = await cached(url, `openfreemap/fonts/${font}/${range}.pbf`);
        sources.add(hit.meta);
        const raw = isGzip(hit.body) ? gunzipSync(hit.body) : hit.body;
        if (raw.length === 0) throw new Error(`the glyph range ${font} ${range} is empty`);
        glyphBytes += raw.length;
        entries.push([`fonts/${font}/${range}`, raw]);
      }),
    ),
  );
  let spriteBytes = 0;
  const spriteBase = made.live.sprite;
  if (!spriteBase.endsWith("/ofm")) throw new Error(`the style's sprite ${spriteBase} is no longer named ofm`);
  const spriteDir = new URL(spriteBase).pathname.split("/").filter(Boolean).slice(0, -1).join("/");
  await Promise.all(
    SPRITE_FILES.map(async (file) => {
      const url = `${spriteBase}${file.slice("ofm".length)}`;
      const hit = await cached(url, `openfreemap/${spriteDir}/${file}`, {
        check: (b) => (file.endsWith(".png") ? (isPng(b) ? null : "answered something that is not a PNG") : jsonBody(b)),
      });
      sources.add(hit.meta);
      spriteBytes += hit.body.length;
      entries.push([`sprites/${file}`, hit.body]);
    }),
  );
  const { pack, entries: n, indexBytes } = writePack(entries);
  console.log(`  tiles ${tileBytes.toLocaleString("en-US")} B (${empty} empty), glyphs ${glyphBytes.toLocaleString("en-US")} B, sprites ${spriteBytes.toLocaleString("en-US")} B, index ${indexBytes.toLocaleString("en-US")} B`);
  emit("street.pack", pack, {
    kind: "street map pack",
    layout: "uint32 LE index length, UTF-8 JSON index {key: [offset, length]}, then the blobs; keys tiles/{z}/{x}/{y}, fonts/{fontstack}/{range}, sprites/{file}",
    source: [made.live.tilejson, template, made.live.glyphs, `${spriteBase}.json`],
    tile_build: build,
    licence: LICENCE.street,
    credit_line: CREDIT.street,
    fetched: sources.span(),
    bounds: asArray(SERVICE_AREA),
    counts: { entries: n, tiles: tiles.length, tilesPerZoom: perZoom, emptyTiles: empty, glyphRanges: FONTS.length * GLYPH_RANGES.length, sprites: SPRITE_FILES.length, tileBytes, glyphBytes, spriteBytes, indexBytes },
    tiles_stored: "uncompressed (gzip inflated)",
    tile_bounds_z14: asArray(tileBounds(tilesFor(SERVICE_AREA, 14))),
  });
}

function packStyle(made) {
  console.log("style.json: the Rooftec street style on pack://");
  emit("style.json", made.style, {
    kind: "street style",
    source: ["app/map/openfreemap-liberty.json", "app/map/rooftec-style.ts (rooftecStreetStyle, imported with Node's type stripping)"],
    licence: LICENCE.style,
    credit_line: CREDIT.street,
    fetched: { from: null, to: null, requests: 0, note: "built from files in the repo; nothing fetched" },
    bounds: asArray(SERVICE_AREA),
    counts: { layers: made.style.layers.length, droppedLayers: made.droppedLayers, droppedSource: made.reliefId, fontStacks: made.stacks },
  });
}

// ---- 5. The aerial sample (aerial.pack) -----------------------------------------------------------------------------

/** A square of about `metres` on a side around a point. */
function squareAround(p, metres) {
  const dLat = metres / 2 / 111_320;
  const dLon = metres / 2 / (111_320 * Math.cos((p.lat * Math.PI) / 180));
  return { west: round6(p.lon - dLon), south: round6(p.lat - dLat), east: round6(p.lon + dLon), north: round6(p.lat + dLat) };
}

/** The neighbourhood: near a hail report of the storm day inside the city box, the one with most building points. */
function chooseNeighbourhood(storms, buildings) {
  const hail = (storms?.reports.items ?? []).filter((r) => r.kind === "hail" && inBox(CITY_BOX)(r));
  if (!hail.length) return { centre: EAST_SIDE, box: squareAround(EAST_SIDE, NEIGHBOURHOOD_METRES), why: storms ? "no hail report of the storm day falls inside the city box: the east side" : "storms.json failed: the east side" };
  const scored = hail.map((r) => {
    const box = squareAround(r, NEIGHBOURHOOD_METRES);
    return { r, box, homes: buildings ? buildings.points.filter(inBox(box)).length : null };
  });
  scored.sort((a, b) => (b.homes ?? 0) - (a.homes ?? 0) || (a.r.time < b.r.time ? -1 : 1));
  const best = scored[0];
  return {
    centre: { lat: best.r.lat, lon: best.r.lon },
    box: best.box,
    report: { id: best.r.id, time: best.r.time, place: best.r.place, magnitude: best.r.magnitude, unit: best.r.unit },
    residentialPoints: best.homes,
    why: `centred on the ${best.r.place} hail report (${best.r.magnitude ?? "unknown"} in, ${best.r.time}), the hail report inside the city box with the most residential points within ${NEIGHBOURHOOD_METRES} m${buildings ? "" : " (building points unavailable: the earliest report)"}`,
    candidates: scored.map((s) => ({ place: s.r.place, time: s.r.time, residentialPoints: s.homes })),
  };
}

function aerialUrl(t, quality) {
  const base = AERIAL_SOURCE.tiles[0].replace("{bbox-epsg-3857}", tileBBox3857(t.x, t.y, t.z));
  return quality === null ? base : `${base.replace("format=jpgpng", "format=jpg")}&compressionQuality=${quality}`;
}

async function packAerial(storms, buildings) {
  console.log("aerial.pack: NAIP 2023 over the city box and one neighbourhood");
  const hood = chooseNeighbourhood(storms, buildings);
  console.log(`  neighbourhood: ${hood.why}`);
  const city = tilesFor(CITY_BOX, AERIAL_CITY_ZOOM);
  const detail = AERIAL_DETAIL_ZOOMS.flatMap((z) => tilesFor(hood.box, z));
  const all = [...city, ...detail];

  // The flight-date index: the photo footprints under the z14 tiles, named fields only.
  const cover = tileBounds(city);
  const catalogUrl = `${NAIP_SERVICE}/query?${new URLSearchParams({
    where: "category=1",
    geometry: JSON.stringify({ xmin: cover.west, ymin: cover.south, xmax: cover.east, ymax: cover.north, spatialReference: { wkid: 4326 } }),
    geometryType: "esriGeometryEnvelope",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    outFields: PHOTO_FIELDS.join(","),
    returnGeometry: "true",
    outSR: "4326",
    f: "json",
  })}`;
  const catalog = await cached(catalogUrl, `naip/2023/catalog-${shortHash(catalogUrl)}.json`, { check: arcgisJson });
  const answer = JSON.parse(catalog.body.toString("utf8"));
  if (!Array.isArray(answer.features)) throw new Error("the photo catalog answered no features list");
  if (answer.exceededTransferLimit) throw new Error("the photo catalog has more photos than one answer holds");
  const photos = answer.features
    .map((f) => {
      const name = typeof f.attributes?.name === "string" ? f.attributes.name : null;
      const flight = name ? readPhotoName(name) : null;
      const rings = (f.geometry?.rings ?? []).map((ring) => ring.map(([x, y]) => [round6(x), round6(y)]));
      return {
        name,
        // The catalog has no date field: the flight date is read from the photo's name (aerial.ts readPhotoName).
        date: flight?.date ?? null,
        resolution: typeof f.attributes?.resolution === "number" ? Math.round(f.attributes.resolution * 1000) / 1000 : null,
        metresPerPixelFromName: flight?.metresPerPixel ?? null,
        footprint: { type: "Polygon", coordinates: rings },
      };
    })
    .sort((a, b) => ((a.name ?? "") < (b.name ?? "") ? -1 : 1));
  const dates = [...new Set(photos.map((p) => p.date).filter(Boolean))].sort();
  const datesJson = {
    service: NAIP_SERVICE,
    query: catalogUrl,
    fetchedAt: catalog.meta.fetchedAt,
    fields: [...PHOTO_FIELDS],
    dateFrom: "the photo name: the catalog has no date field, so the flight date is read from each name as app/map/aerial.ts readPhotoName does; a name that does not read that way gives no date (null)",
    area: cover,
    photos,
    dates,
  };
  const datesBuf = Buffer.from(JSON.stringify(datesJson), "utf8");

  let chosen = null;
  for (const quality of AERIAL_QUALITIES) {
    const sources = new Sources();
    sources.add(catalog.meta);
    const entries = [["dates.json", datesBuf]];
    const kinds = { jpeg: 0, png: 0 };
    await Promise.all(
      all.map(async (t) => {
        const url = aerialUrl(t, quality);
        const hit = await cached(url, `naip/2023/${quality === null ? "service-quality" : `q${quality}`}/${t.z}/${t.x}/${t.y}.img`, {
          timeoutMs: 90_000,
          check: (b) => (isJpeg(b) || isPng(b) ? null : "answered something that is not an image"),
        });
        sources.add(hit.meta);
        kinds[isJpeg(hit.body) ? "jpeg" : "png"]++;
        entries.push([`tiles/${t.z}/${t.x}/${t.y}`, hit.body]);
      }),
    );
    const { pack, entries: n, indexBytes } = writePack(entries);
    console.log(`  quality ${quality ?? "of the service (the live URL)"}: ${pack.length.toLocaleString("en-US")} bytes, ${kinds.jpeg} JPEG and ${kinds.png} PNG tiles`);
    if (pack.length <= MAX_BINARY_BYTES) {
      chosen = { quality, pack, n, indexBytes, kinds, sources };
      break;
    }
  }
  if (!chosen) throw new Error(`aerial.pack stays over ${MAX_BINARY_BYTES.toLocaleString("en-US")} bytes at JPEG quality ${AERIAL_QUALITIES.at(-1)}`);
  const perZoom = {};
  for (const t of all) perZoom[t.z] = (perZoom[t.z] ?? 0) + 1;
  const tileBytes = chosen.pack.length - 4 - chosen.indexBytes - datesBuf.length;
  console.log(`  ${all.length} tiles (${Object.entries(perZoom).map(([z, c]) => `z${z} ${c}`).join(", ")}); ${photos.length} photos, dates ${dates.join(", ")}`);
  emit("aerial.pack", chosen.pack, {
    kind: "aerial photo sample",
    layout: "uint32 LE index length, UTF-8 JSON index {key: [offset, length]}, then the blobs; keys tiles/{z}/{x}/{y} (512 px images) and dates.json",
    source: [NAIP_SERVICE, AERIAL_SOURCE.tiles[0]],
    url_pattern: chosen.quality === null ? "app/map/aerial.ts AERIAL_SOURCE, unchanged: exportImage, bbox in EPSG:3857, size 512,512, format jpgpng" : `app/map/aerial.ts AERIAL_SOURCE with format=jpg and compressionQuality=${chosen.quality}`,
    jpeg_quality: chosen.quality === null ? "the service's own (no compressionQuality asked)" : chosen.quality,
    licence: LICENCE.aerial,
    credit_line: CREDIT.aerial,
    fetched: chosen.sources.span(),
    bounds: { cityBox: asArray(CITY_BOX), z14: asArray(cover), neighbourhood: asArray(hood.box), detailTiles: asArray(tileBounds(tilesFor(hood.box, 17))) },
    zooms: { [AERIAL_CITY_ZOOM]: "the city box", [AERIAL_DETAIL_ZOOMS.join(",")]: "the neighbourhood only" },
    neighbourhood: hood,
    counts: { entries: chosen.n, tiles: all.length, tilesPerZoom: perZoom, jpeg: chosen.kinds.jpeg, png: chosen.kinds.png, tileBytes, photos: photos.length, dates, datesBytes: datesBuf.length, indexBytes: chosen.indexBytes },
  });
}

// ---- 6. The sample jobs on real buildings (jobs.json) ----------------------------------------------------------------

/**
 * Carson, 2026-11-29 (decision register part G, "App's jobs on real houses"): each job of the app's Pipeline and Index
 * is pinned on a real Sioux Falls house at or near its address, and an address not found gets a marked approximate
 * spot. The jobs and their addresses are the sample registry's (fixtures/canvas/registry.ts, imported with Node's type
 * stripping); only the address text is sent, to the US Census Bureau geocoder first (free, public domain) and, only
 * where Census finds nothing, to Nominatim (OpenStreetMap; at most one request a second, a generic User-Agent). A
 * found point is moved to the nearest index building within 60 m only when that building is clearly the job's (pack.ts
 * snapChoice: at most 15 m away, the next at least 1.5 times as far, never the company's own building), else kept on
 * the street at the address with no building, and the card says so. Not found: a real residential building
 * of the index in the address's own quarter of the city (N, S, E or W), chosen by the job number, flagged approximate.
 */
const GEOCODE_AGENT = "rooftec-draft-pack";
const CENSUS_GEOCODER = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress";
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
const NOMINATIM_GAP_MS = 1100;
const SNAP_M = 60;
/** Downtown Sioux Falls, where the city's N/S and E/W address halves meet (approximately). */
const CITY_CENTRE = { lat: 43.5446, lon: -96.7311 };
const DIRECTIONS = { north: 0, northeast: 45, east: 90, southeast: 135, south: 180, southwest: 225, west: 270, northwest: 315 };

const metresApart = (a, b) => {
  const r = (d) => (d * Math.PI) / 180;
  const dLat = r(b.lat - a.lat);
  const dLon = r(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
};
/** The point `m` metres from `p` on a compass bearing (flat-earth step, fine at city distances). */
const stepFrom = (p, bearingDeg, m) => {
  const t = (bearingDeg * Math.PI) / 180;
  return { lat: round6(p.lat + (m * Math.cos(t)) / 111_320), lon: round6(p.lon + (m * Math.sin(t)) / (111_320 * Math.cos((p.lat * Math.PI) / 180))) };
};
/** The index buildings within `max` metres of a point, nearest first: each one's id and distance. */
function buildingsNear(points, p, max) {
  const dLat = max / 111_000;
  const dLon = dLat / Math.cos((p.lat * Math.PI) / 180);
  const out = [];
  points.forEach((b, i) => {
    if (Math.abs(b.lat - p.lat) > dLat || Math.abs(b.lon - p.lon) > dLon) return;
    const d = metresApart(p, b);
    if (d <= max) out.push({ i, d });
  });
  return out.sort((a, b) => a.d - b.d || a.i - b.i);
}
/** The nearest index building to a point within `max` metres: its id and distance, or null. */
function nearestBuilding(points, p, max) {
  const dLat = max / 111_000;
  const dLon = dLat / Math.cos((p.lat * Math.PI) / 180);
  let best = null;
  points.forEach((b, i) => {
    if (Math.abs(b.lat - p.lat) > dLat || Math.abs(b.lon - p.lon) > dLon) return;
    const d = metresApart(p, b);
    if (d <= max && (!best || d < best.d)) best = { i, d };
  });
  return best;
}
/** A number from a job number, the same on every run. */
const seedOf = (id) => parseInt(createHash("sha256").update(id).digest("hex").slice(0, 8), 16);
/** The address text sent to the geocoders: the street line, the town (Sioux Falls unless the line names one) and SD. */
function geocodeQuery(addr) {
  return /,/.test(addr) ? `${addr}, SD` : `${addr}, Sioux Falls, SD`;
}
/**
 * Whether a geocoder's matched address is the asked street line (domain normalizeAddress: case, punctuation and street
 * words such as AVENUE/AVE made alike): the Census geocoder can answer with a near street ("1408 Synthetic Way" with
 * "1408 S SYNTHETIC AVE"), and such a match is not the job's address.
 */
function sameStreetLine(asked, matched) {
  const a = normalizeAddress(String(asked ?? "").split(",")[0]);
  const m = normalizeAddress(String(matched ?? "").split(",")[0]);
  return Boolean(a && m && a === m);
}
/** Whether a point lies in a part of the city named by a compass direction, seen from the centre. */
const inSide = (p, dir) => {
  const n = p.lat - CITY_CENTRE.lat;
  const e = (p.lon - CITY_CENTRE.lon) * Math.cos((CITY_CENTRE.lat * Math.PI) / 180);
  if (!dir) return true;
  const want = DIRECTIONS[dir];
  const bearing = ((Math.atan2(e, n) * 180) / Math.PI + 360) % 360;
  const gap = Math.abs(((bearing - want + 540) % 360) - 180);
  return gap <= 45;
};
/** A real residential building of the index in a part of the city, chosen by the job number (approximate spot). */
function sideBuilding(points, id, dir) {
  const list = [];
  points.forEach((b, i) => {
    if (!inBox(CITY_BOX)(b)) return;
    const d = metresApart(CITY_CENTRE, b);
    if (d < 1500 || d > 7000 || !inSide(b, dir)) return;
    list.push(i);
  });
  if (!list.length) return null;
  return list[seedOf(id) % list.length];
}

async function census(query) {
  const url = `${CENSUS_GEOCODER}?${new URLSearchParams({ address: query, benchmark: "Public_AR_Current", format: "json" })}`;
  const { body, meta } = await cached(url, `geocode/census-${shortHash(url)}.json`, {
    userAgent: GEOCODE_AGENT,
    check: (b) => {
      try {
        return Array.isArray(JSON.parse(b.toString("utf8"))?.result?.addressMatches) ? null : "answered no addressMatches list";
      } catch {
        return "answered something that is not JSON";
      }
    },
  });
  const m = JSON.parse(body.toString("utf8")).result.addressMatches[0];
  const x = m?.coordinates?.x;
  const y = m?.coordinates?.y;
  return { meta, found: typeof x === "number" && typeof y === "number" ? { lat: round6(y), lon: round6(x), matched: typeof m.matchedAddress === "string" ? m.matchedAddress : null } : null };
}

let nominatimLast = 0;
async function nominatim(query) {
  const url = `${NOMINATIM}?${new URLSearchParams({ q: query, format: "jsonv2", limit: "1", countrycodes: "us" })}`;
  const { body, meta } = await cached(url, `geocode/nominatim-${shortHash(url)}.json`, {
    userAgent: GEOCODE_AGENT,
    // Nominatim's usage policy: at most one request a second, from one process.
    before: async () => {
      const wait = nominatimLast + NOMINATIM_GAP_MS - Date.now();
      if (wait > 0) await sleep(wait);
      nominatimLast = Date.now();
    },
    check: (b) => {
      try {
        return Array.isArray(JSON.parse(b.toString("utf8"))) ? null : "answered something that is not a result list";
      } catch {
        return "answered something that is not JSON";
      }
    },
  });
  const r = JSON.parse(body.toString("utf8"))[0];
  const lat = Number(r?.lat);
  const lon = Number(r?.lon);
  if (!r || !Number.isFinite(lat) || !Number.isFinite(lon)) return { meta, found: null };
  // A house-number match, or only the street or the town (then the spot is approximate).
  const house = r.type === "house" || r.addresstype === "building" || r.addresstype === "house";
  return { meta, found: { lat: round6(lat), lon: round6(lon), matched: typeof r.display_name === "string" ? r.display_name : null, house, what: r.addresstype ?? r.type ?? null } };
}

async function packJobs(buildings) {
  console.log("jobs.json: the sample jobs on real buildings (US Census Bureau geocoder, then Nominatim)");
  if (!buildings) throw new Error("the building points were not packed, so no job can be put on a building");
  const { JOBS, JOB_ORDER, STEPS } = await import("../fixtures/canvas/registry.ts");
  const steps = new Set(STEPS.map((x) => x.id));
  const sources = new Sources();
  const points = buildings.points;
  const camera = { west: SERVICE_AREA.west - 0.3, south: SERVICE_AREA.south - 0.3, east: SERVICE_AREA.east + 0.3, north: SERVICE_AREA.north + 0.3 };
  const jobs = [];
  const notPinned = [];
  const trouble = [];
  const tally = { census: 0, nominatim: 0, approximate: 0, snapped: 0 };
  // A geocoder that fails (an error, not an empty answer) is not "found nothing" (code review 12): the job is not sent to
  // the next geocoder; it gets an approximate spot that says the geocoder did not answer, and the run lists a problem.
  const tryGeocoder = async (name, run, query) => {
    try {
      const r = await run(query);
      sources.add(r.meta);
      return { found: r.found, failed: false };
    } catch (error) {
      trouble.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
      return { found: null, failed: true };
    }
  };
  /** The building nearest a spot within 2 km (a place given by distance and direction), or the spot. */
  const nearSpot = (p) => {
    const near = nearestBuilding(points, p, 2000);
    return near ? { at: [points[near.i].lon, points[near.i].lat], building: near.i } : { at: [p.lon, p.lat], building: null };
  };
  for (const id of JOB_ORDER) {
    const j = JOBS[id];
    if (!j) continue;
    if (!j.step || !steps.has(j.step)) {
      const same = JOB_ORDER.find((o) => o !== id && JOBS[o]?.step && JOBS[o].addr && JOBS[o].addr === j.addr);
      notPinned.push({ id, why: same ? `counted in no step (${j.callbackOf ? `a callback of ${j.callbackOf}` : "no step"}); its house carries ${same}'s pin` : "counted in no step" });
      continue;
    }
    // Only the job's own fields are written (code review 1): no query text, and never a refused match's address.
    const row = { id, step: j.step, at: null, approximate: false, building: null, how: null, matched: null, snapM: null, note: null };
    let found = null;
    let why = "";
    if (j.addr) {
      const query = geocodeQuery(j.addr);
      const c = await tryGeocoder("Census", census, query);
      if (c.found && inBox(camera)(c.found) && sameStreetLine(j.addr, c.found.matched)) {
        found = c.found;
        row.how = "census";
      } else if (c.failed) why = "the Census geocoder did not answer";
      else {
        if (c.found) console.log(`  ${id}: Census answered another street line; refused (its answer is not kept)`);
        const n = await tryGeocoder("Nominatim", nominatim, query);
        if (n.found && inBox(camera)(n.found) && (!n.found.house || sameStreetLine(j.addr, n.found.matched?.replace(/^(\d+), /, "$1 ")))) {
          found = n.found;
          row.how = "nominatim";
          if (!found.house) row.approximate = true;
        } else if (n.failed) why = "Nominatim did not answer";
      }
    }
    if (found) {
      row.matched = found.matched;
      // Only a building that is clearly the job's (pack.ts snapChoice; adversarial check L1): else the pin stays on the
      // street at the address and stands for no index building, so it leaves no building out of a storm day.
      const { pick, why: notSnapped } = snapChoice(buildingsNear(points, found, SNAP_M), { own: Boolean(j.ownBuilding) });
      if (pick && !row.approximate) {
        row.at = [points[pick.i].lon, points[pick.i].lat];
        row.building = pick.i;
        row.snapM = Math.round(pick.d * 10) / 10;
        tally.snapped++;
      } else {
        row.at = [found.lon, found.lat];
        if (!row.approximate && notSnapped) row.note = notSnapped;
      }
      if (row.how === "census") tally.census++;
      if (row.how === "nominatim") tally.nominatim++;
      if (row.how === "nominatim" && row.approximate) row.note = `OpenStreetMap's nearest match, ${found.what ? `a ${found.what}` : "not a house"}, not the house`;
    } else {
      // Not found: the job's own words say where (pack.ts jobFallback). A street line that names a town goes to that
      // town, never to a Sioux Falls building (code review 2).
      const fb = jobFallback(j);
      const lead = j.addr ? "address not found" : "no street line";
      const said = why ? `${why}; ` : "";
      if (fb.kind === "town") {
        const t = await tryGeocoder("Nominatim", nominatim, `${fb.town}, SD`);
        if (t.found && inBox(camera)(t.found)) {
          row.at = [t.found.lon, t.found.lat];
          row.how = "nominatim-town";
          row.matched = t.found.matched;
          row.approximate = true;
          row.note = `${said}the middle of ${fb.town}, the town only (${lead})`;
        } else {
          notPinned.push({ id, why: `${said}${lead}, and the town ${fb.town} was not found either` });
          continue;
        }
      } else if (fb.kind === "direction") {
        Object.assign(row, nearSpot(stepFrom(CITY_CENTRE, DIRECTIONS[fb.direction], fb.miles * 1609.344)));
        row.how = "direction";
        row.approximate = true;
        row.note = `${said}${fb.miles} miles ${fb.direction} of downtown, as the job's place says (${lead})`;
      } else {
        const dir = fb.kind === "side" ? fb.direction : fb.half;
        const i = sideBuilding(points, id, dir);
        if (i === null) {
          notPinned.push({ id, why: `${said}${lead}, and no building of the index to stand in for it` });
          continue;
        }
        row.at = [points[i].lon, points[i].lat];
        row.building = i;
        row.how = "side";
        row.approximate = true;
        row.note = `${said}${fb.kind === "side" ? `a building ${dir} of downtown` : dir ? `a building in the ${dir} of the city` : "a building in the city"}, chosen by the job number (${lead})`;
      }
    }
    if (row.approximate) tally.approximate++;
    jobs.push(row);
    console.log(`  ${id} ${row.step}: ${row.how}${row.approximate ? " (approximate)" : ""}${row.snapM !== null ? `, on the building ${row.snapM} m away` : ""}`);
  }
  for (const n of notPinned) console.log(`  ${n.id}: not pinned, ${n.why}`);
  const file = {
    note: "The sample jobs of the app's Pipeline and Index on real Sioux Falls buildings (Carson, 2026-11-29, decision register part G). Private draft only, never in git. A job's step here is its sample step; the map shows the step the board holds now. An approximate spot is marked: Approximate place: address not found on the map.",
    geocoders: { census: `${CENSUS_GEOCODER} (benchmark Public_AR_Current)`, nominatim: `${NOMINATIM} (only where Census found nothing; at most one request a second)`, userAgent: GEOCODE_AGENT, sent: "the address text only" },
    snapMetres: SNAP_M,
    buildings: buildings.count,
    jobs,
    notPinned,
  };
  emit("jobs.json", file, {
    kind: "job pins",
    source: ["fixtures/canvas/registry.ts JOBS (the sample jobs and their addresses)", CENSUS_GEOCODER, NOMINATIM],
    licence:
      "The US Census Bureau geocoder's results: public domain (U.S. Government work). Nominatim's results: OpenStreetMap data, ODbL 1.0 (© OpenStreetMap contributors). The building points: USA Structures (see buildings.bin).",
    // The pins stand on index buildings (its credit line); Nominatim's answers are OpenStreetMap data, whose line the
    // street map always shows; the Census geocoder's are public domain.
    credit_line: CREDIT.buildings,
    credit_note: "Geocoding: U.S. Census Bureau (public domain); OpenStreetMap contributors through Nominatim (ODbL), covered by the street map's credit line.",
    fetched: sources.span(),
    bounds: asArray(SERVICE_AREA),
    counts: { jobs: jobs.length, notPinned: notPinned.length, ...tally },
    geocoder_trouble: trouble,
  });
  // A geocoder that refused or failed leaves its jobs approximate: the file is written, and the run says so.
  if (trouble.length) problems.push(`jobs.json: written, but ${trouble.length} geocoder request(s) failed, so those jobs fell back to an approximate spot. First: ${trouble[0]}`);
  return file;
}

// ---- Run --------------------------------------------------------------------------------------------------------

const started = new Date();
mkdirSync(MAP, { recursive: true });
mkdirSync(CACHE, { recursive: true });
rmSync(join(MAP, "manifest.json"), { force: true });
console.log(`draft:pack into ${MAP} (User-Agent "${USER_AGENT}")`);

// The default day first: the aerial step below centres its neighbourhood on one of its hail reports.
const storms = await step([stormsName(STORM_DAY)], () => packStorms(STORM_DAY, stormsName(STORM_DAY)));
await step([radarName(STORM_DAY)], () => packRadar(STORM_DAY, radarName(STORM_DAY)));
// Each other day's two files are their own steps: a refused source stops only that file.
for (const day of STORM_DAYS.filter((d) => d !== STORM_DAY)) {
  await step([stormsName(day)], () => packStorms(day, stormsName(day)));
  await step([radarName(day)], () => packRadar(day, radarName(day)));
}
const buildings = await step(["buildings.bin"], packBuildings);
const made = await step(["style.json", "street.pack"], async () => draftStyle());
if (made) {
  // style.json points at pack://street, so it is written only when street.pack was.
  const street = await step(["street.pack"], async () => (await packStreets(made), true));
  if (street) await step(["style.json"], async () => packStyle(made));
  else problems.push("style.json: not written, because street.pack was not.");
}
await step(["aerial.pack"], () => packAerial(storms, buildings));
await step(["jobs.json"], () => packJobs(buildings));

const order = ["street.pack", "style.json", "buildings.bin", "aerial.pack", ...STORM_DAYS.flatMap((d) => [stormsName(d), radarName(d)]), "jobs.json"];

/**
 * The packed storm days, newest first, so the date picker can mark each day without reading its files (S1): its file
 * names (null for a file not written), its report counts in the service area and the kinds among them (null when its
 * storms file was not written: never read as no reports), its largest reported hail size, and whether a radar grid is
 * stored. File names only: no address or host name.
 */
function stormDayEntry(day) {
  const s = outputs.get(stormsName(day));
  const r = outputs.get(radarName(day));
  const counts = s ? { hail: s.counts.hail, wind: s.counts.wind, tornado: s.counts.tornado } : null;
  return {
    date: day,
    default: day === STORM_DAY,
    storms: s ? s.name : null,
    radar: r ? r.name : null,
    counts,
    kinds: counts ? ["hail", "wind", "tornado"].filter((k) => counts[k] > 0) : null,
    largestHailIn: s ? (stormFacts.get(day)?.largestHailIn ?? null) : null,
    radarStored: Boolean(r),
    radarMaxMm: r ? r.counts.maxMm : null,
  };
}
const manifest = {
  name: "Rooftec Draft 1 map data pack",
  made: new Date().toISOString(),
  script: "scripts/draft-pack.mjs (npm run draft:pack)",
  userAgent: USER_AGENT,
  note: "Packed public map data for the static draft only; never committed. Every reference is relative: the draft reads these files through pack://.",
  bounds: { serviceArea: asArray(SERVICE_AREA), cityBox: asArray(CITY_BOX) },
  stormDay: STORM_DAY,
  stormDays: STORM_DAYS.map(stormDayEntry),
  maxBytes: { binary: MAX_BINARY_BYTES, json: MAX_JSON_BYTES },
  files: order.filter((n) => outputs.has(n)).map((n) => outputs.get(n)),
  missing: order.filter((n) => !outputs.has(n)),
  problems,
  run: {
    started: started.toISOString(),
    seconds: Math.round((Date.now() - started.getTime()) / 1000),
    fetched: stats.fetched,
    fromCache: stats.fromCache,
    bytesDownloaded: stats.bytes,
    retries: stats.retries,
    hosts: Object.fromEntries([...stats.hosts].map(([h, q]) => [h, { requests: q.requests, peakParallel: q.peak }])),
  },
};
writeFileSync(join(MAP, "manifest.json"), `${JSON.stringify(manifest, null, 1)}\n`);

console.log("");
const pad = Math.max(...manifest.files.map((f) => f.name.length));
for (const f of manifest.files) console.log(`${f.name.padEnd(pad)} ${String(f.bytes.toLocaleString("en-US")).padStart(12)} bytes  sha256 ${f.sha256.slice(0, 16)}…`);
for (const d of manifest.stormDays) console.log(`  storm day ${d.date}${d.default ? " (default)" : ""}: ${d.counts ? `${d.counts.hail} hail, ${d.counts.wind} wind, ${d.counts.tornado} tornado` : "storms file not written"}; ${d.radarStored ? `radar max ${d.radarMaxMm} mm` : "no radar grid"}`);
console.log(`manifest.json written. Requests: ${stats.fetched} fetched (${stats.bytes.toLocaleString("en-US")} bytes), ${stats.fromCache} from the cache, ${stats.retries} retries.`);
for (const [h, q] of stats.hosts) console.log(`  ${h}: ${q.requests} requests, at most ${q.peak} at once`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exitCode = 1;
}
