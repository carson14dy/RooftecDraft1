/**
 * The map data pack (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.6, mount design §5). The static draft
 * can make no outside request, so scripts/draft-pack.mjs packs public map data into a few relative files, and the
 * draft reads them through MapLibre's `pack://` protocol. This module reads and writes that format, and decodes the
 * building points. Pure code: no I/O, no MapLibre, no DOM.
 *
 * The pack format, as scripts/draft-pack.mjs writes it (followed exactly):
 *   [uint32 little-endian: byte length of the index]
 *   [the index: UTF-8 JSON {key: [offset, length]}, keys in sorted order]
 *   [the blobs, one after another, in key order]
 * Offsets count from the start of the blob area, the first byte after the index.
 *
 * buildings.bin: the 4-byte magic "RTB1", a uint32 LE count, then `count` pairs of int32 LE longitude and latitude in
 * microdegrees.
 */

export class PackError extends Error {}

export interface Pack {
  /** Every key in the pack, in its stored (sorted) order. */
  keys(): string[];
  has(key: string): boolean;
  /**
   * A fresh copy of one entry, or null when the pack does not hold it. Always a copy (`buf.slice`), never a view:
   * MapLibre transfers response buffers to its worker, and transferring a view would detach the whole pack.
   */
  get(key: string): ArrayBuffer | null;
  /** The number of entries. */
  readonly size: number;
}

const toBytes = (b: ArrayBuffer | ArrayBufferView): Uint8Array =>
  b instanceof Uint8Array ? b : ArrayBuffer.isView(b) ? new Uint8Array(b.buffer, b.byteOffset, b.byteLength) : new Uint8Array(b);

/** Reads a pack. Throws PackError when the bytes are not a whole pack. */
export function readPack(buf: ArrayBuffer): Pack {
  if (!(buf instanceof ArrayBuffer)) throw new PackError("a pack must be read from an ArrayBuffer");
  if (buf.byteLength < 4) throw new PackError(`a pack needs at least 4 bytes; this one has ${buf.byteLength}`);
  const head = new DataView(buf).getUint32(0, true);
  const blobStart = 4 + head;
  if (blobStart > buf.byteLength) throw new PackError(`the pack's index says ${head} bytes, but only ${buf.byteLength - 4} follow`);
  let index: unknown;
  try {
    index = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(buf, 4, head)));
  } catch {
    throw new PackError("the pack's index is not UTF-8 JSON");
  }
  if (!index || typeof index !== "object" || Array.isArray(index)) throw new PackError("the pack's index is not a {key: [offset, length]} object");
  const blobBytes = buf.byteLength - blobStart;
  const entries = new Map<string, [number, number]>();
  for (const [key, at] of Object.entries(index as Record<string, unknown>)) {
    if (!Array.isArray(at) || at.length !== 2 || !at.every((n) => Number.isInteger(n) && n >= 0)) throw new PackError(`the pack entry ${key} is not [offset, length]`);
    const [offset, length] = at as [number, number];
    if (offset + length > blobBytes) throw new PackError(`the pack entry ${key} runs past the end of the pack`);
    entries.set(key, [blobStart + offset, length]);
  }
  return {
    keys: () => [...entries.keys()],
    has: (key) => entries.has(key),
    get(key) {
      const at = entries.get(key);
      return at ? buf.slice(at[0], at[0] + at[1]) : null;
    },
    get size() {
      return entries.size;
    },
  };
}

/**
 * Writes a pack exactly as scripts/draft-pack.mjs does: keys sorted by code unit, the index in key order, then the
 * blobs. A key given twice is refused. Used by tests, and open to the pack script.
 */
export function writePack(entries: Iterable<readonly [string, ArrayBuffer | ArrayBufferView]>): Uint8Array {
  const sorted = [...entries].map(([k, b]) => [k, toBytes(b)] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const index: Record<string, [number, number]> = Object.create(null);
  let offset = 0;
  for (const [key, blob] of sorted) {
    if (Object.prototype.hasOwnProperty.call(index, key)) throw new PackError(`the pack key ${key} appears twice`);
    index[key] = [offset, blob.byteLength];
    offset += blob.byteLength;
  }
  const head = new TextEncoder().encode(JSON.stringify(index));
  const out = new Uint8Array(4 + head.byteLength + offset);
  new DataView(out.buffer).setUint32(0, head.byteLength, true);
  out.set(head, 4);
  let at = 4 + head.byteLength;
  for (const [, blob] of sorted) {
    out.set(blob, at);
    at += blob.byteLength;
  }
  return out;
}

// ---- Building points (buildings.bin) ------------------------------------------------------------------------------

export const BUILDINGS_MAGIC = "RTB1";

export interface BuildingPoints {
  /** The number of points. Their ids are 0 to count - 1, in file order. */
  count: number;
  /** Longitude and latitude in degrees, interleaved: point i is [positions[2i], positions[2i + 1]]. */
  positions: Float64Array;
}

/** Decodes buildings.bin. Throws PackError on a wrong magic or a length that does not match the count. */
export function decodeBuildings(buf: ArrayBuffer): BuildingPoints {
  if (!(buf instanceof ArrayBuffer)) throw new PackError("buildings.bin must be read from an ArrayBuffer");
  if (buf.byteLength < 8) throw new PackError(`buildings.bin needs at least 8 bytes; this one has ${buf.byteLength}`);
  const view = new DataView(buf);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== BUILDINGS_MAGIC) throw new PackError(`buildings.bin starts with "${magic}", not "${BUILDINGS_MAGIC}"`);
  const count = view.getUint32(4, true);
  if (buf.byteLength !== 8 + count * 8) throw new PackError(`buildings.bin says ${count} points (${8 + count * 8} bytes) but has ${buf.byteLength} bytes`);
  const positions = new Float64Array(count * 2);
  for (let i = 0; i < count; i++) {
    positions[2 * i] = view.getInt32(8 + i * 8, true) / 1e6;
    positions[2 * i + 1] = view.getInt32(12 + i * 8, true) / 1e6;
  }
  return { count, positions };
}

/** Encodes points as buildings.bin, rounding to whole microdegrees as the pack script does. For tests. */
export function encodeBuildings(points: readonly (readonly [number, number])[]): ArrayBuffer {
  const buf = new ArrayBuffer(8 + points.length * 8);
  const view = new DataView(buf);
  for (let i = 0; i < 4; i++) view.setUint8(i, BUILDINGS_MAGIC.charCodeAt(i));
  view.setUint32(4, points.length, true);
  points.forEach(([lng, lat], i) => {
    view.setInt32(8 + i * 8, Math.round(lng * 1e6), true);
    view.setInt32(12 + i * 8, Math.round(lat * 1e6), true);
  });
  return buf;
}

/** Point i as [lng, lat]. */
export function buildingAt(points: BuildingPoints, i: number): [number, number] {
  return [points.positions[2 * i]!, points.positions[2 * i + 1]!];
}

/**
 * Which points a filter keeps (the storm filter S4, 2026-11-29): a value per point, non-zero to keep it. No mask keeps
 * every point.
 */
export type PointMask = ArrayLike<number> | null | undefined;
const kept = (keep: PointMask, i: number) => !keep || keep[i] !== 0;

/**
 * The points as a GeoJSON FeatureCollection for a MapLibre source, each feature's id its index (0 to n - 1), with no
 * properties: the index holds positions only, no address and no owner. With `keep`, only the points it keeps, each
 * still with its own index as its id.
 */
export function buildingFeatures(points: BuildingPoints, keep?: PointMask) {
  const features: unknown[] = [];
  for (let i = 0; i < points.count; i++) {
    if (!kept(keep, i)) continue;
    features.push({ type: "Feature" as const, id: i, properties: {}, geometry: { type: "Point" as const, coordinates: buildingAt(points, i) } });
  }
  return { type: "FeatureCollection" as const, features: features as Array<{ type: "Feature"; id: number; properties: Record<string, never>; geometry: { type: "Point"; coordinates: [number, number] } }> };
}

/**
 * The ids of the points inside a box, ordered north to south, then west to east (spec T7: the arrow keys step through
 * the buildings in view in that order).
 */
export function buildingsInBox(points: BuildingPoints, box: { west: number; south: number; east: number; north: number }, keep?: PointMask): number[] {
  const ids: number[] = [];
  const p = points.positions;
  for (let i = 0; i < points.count; i++) {
    if (!kept(keep, i)) continue;
    const lng = p[2 * i]!;
    const lat = p[2 * i + 1]!;
    if (lng >= box.west && lng <= box.east && lat >= box.south && lat <= box.north) ids.push(i);
  }
  return ids.sort((a, b) => p[2 * b + 1]! - p[2 * a + 1]! || p[2 * a]! - p[2 * b]! || a - b);
}

/** How many points lie inside a box (no ordering, so it is cheap enough for every move); with `keep`, only the points it keeps. */
export function countInBox(points: BuildingPoints, box: { west: number; south: number; east: number; north: number }, keep?: PointMask): number {
  let n = 0;
  const p = points.positions;
  for (let i = 0; i < points.count; i++) {
    if (!kept(keep, i)) continue;
    const lng = p[2 * i]!;
    const lat = p[2 * i + 1]!;
    if (lng >= box.west && lng <= box.east && lat >= box.south && lat <= box.north) n++;
  }
  return n;
}

// ---- The sample jobs on real buildings (jobs.json; Carson, 2026-11-29, decision register part G) -------------------

/** The twelve pipeline steps a job pin can show (design/canvas/v1/DESIGN.md:16-28, the rts-<id> badges). */
export const PIN_STEPS = ["opportunity-leads", "leads", "inspection", "quote", "proposal", "agreement", "materials", "install", "closeout", "paid", "follow-up", "lost-dead"] as const;
export type PinStep = (typeof PIN_STEPS)[number];

/** How a job was placed: a geocoder's match of its address, or a marked approximate spot. */
export type JobPlacement = "census" | "nominatim" | "nominatim-town" | "direction" | "side";

/** One job of jobs.json, as scripts/draft-pack.mjs writes it. */
export interface PackedJob {
  id: string;
  /** The job's sample step when packed; the map shows the step the board holds now. */
  step: PinStep;
  at: [number, number];
  /** True for a spot that is not the job's address ("Approximate place: address not found on the map"). */
  approximate: boolean;
  /** The index building the pin stands on, or null. */
  building: number | null;
  how: JobPlacement;
  /** The geocoder's matched address, where one was used. */
  matched: string | null;
  /** How far the found point was moved to the building, in metres. */
  snapM: number | null;
  /** Why an approximate spot is where it is, in words. */
  note: string | null;
}

export interface PackedJobs {
  jobs: PackedJob[];
  notPinned: Array<{ id: string; why: string }>;
}

const HOW: readonly JobPlacement[] = ["census", "nominatim", "nominatim-town", "direction", "side"];
/**
 * The only fields a job row may carry (code review 1, 2026-11-29): no query text and no refused geocoder answer, so no
 * address but the job's own (its matched address on an accepted match) is ever written or copied.
 */
export const JOB_FIELDS: readonly string[] = ["id", "step", "at", "approximate", "building", "how", "matched", "snapM", "note"];
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/**
 * The problems of a jobs.json value, one line each (none: it reads). `buildings` is the index's point count, when known:
 * a building id must be one of its points. An exact pin (not approximate) must name how its address was matched.
 */
export function jobsProblems(x: unknown, buildings?: number): string[] {
  const out: string[] = [];
  const o = x as { jobs?: unknown; notPinned?: unknown } | null;
  if (!o || typeof o !== "object" || !Array.isArray(o.jobs)) return ["jobs.json: no jobs list"];
  const seen = new Set<string>();
  o.jobs.forEach((j: any, i: number) => {
    const at = `jobs.json job ${i + 1}`;
    if (!j || typeof j !== "object") return void out.push(`${at}: not an object`);
    if (typeof j.id !== "string" || !/^P-\d{4}$/.test(j.id)) out.push(`${at}: the id ${JSON.stringify(j.id)} is not a P-number`);
    else if (seen.has(j.id)) out.push(`${at}: ${j.id} appears twice`);
    else seen.add(j.id);
    if (!PIN_STEPS.includes(j.step)) out.push(`${at}: the step ${JSON.stringify(j.step)} is not one of the twelve`);
    if (!Array.isArray(j.at) || j.at.length !== 2 || !isNum(j.at[0]) || !isNum(j.at[1]) || Math.abs(j.at[0]) > 180 || Math.abs(j.at[1]) > 90) out.push(`${at}: no point`);
    if (typeof j.approximate !== "boolean") out.push(`${at}: approximate is not true or false`);
    if (!HOW.includes(j.how)) out.push(`${at}: placed by ${JSON.stringify(j.how)}, not a known way`);
    else if (j.approximate === false && j.how !== "census" && j.how !== "nominatim") out.push(`${at}: an exact pin must come from an address match`);
    if (j.building !== null && (!Number.isInteger(j.building) || j.building < 0 || (buildings !== undefined && j.building >= buildings))) out.push(`${at}: the building ${JSON.stringify(j.building)} is not in the index`);
    for (const k of Object.keys(j)) if (!JOB_FIELDS.includes(k)) out.push(`${at}: carries ${JSON.stringify(k)}, not a job field (no query or refused match is kept)`);
    if (j.matched !== null && j.matched !== undefined && (typeof j.matched !== "string" || !["census", "nominatim", "nominatim-town"].includes(j.how))) out.push(`${at}: a matched address on a spot no geocoder matched`);
  });
  if (o.notPinned !== undefined && !Array.isArray(o.notPinned)) out.push("jobs.json: notPinned is not a list");
  return out;
}

/**
 * jobs.json, read: the jobs that pass (a row with a problem is left out, never guessed; of a P-number that appears
 * twice, only the first row is kept: one pin and one card per job), and those not pinned.
 */
export function readJobs(x: unknown, buildings?: number): PackedJobs {
  const o = x as { jobs?: unknown[]; notPinned?: unknown[] } | null;
  const seen = new Set<string>();
  const jobs = (Array.isArray(o?.jobs) ? o!.jobs : []).filter((j: any) => {
    if (jobsProblems({ jobs: [j] }, buildings).length || seen.has(j.id)) return false;
    seen.add(j.id);
    return true;
  }) as PackedJob[];
  const notPinned = (Array.isArray(o?.notPinned) ? o!.notPinned : []).filter((n: any) => n && typeof n.id === "string" && typeof n.why === "string") as PackedJobs["notPinned"];
  return {
    jobs: jobs.map((j) => ({ id: j.id, step: j.step, at: [j.at[0], j.at[1]], approximate: j.approximate, building: j.building ?? null, how: j.how, matched: j.matched ?? null, snapM: j.snapM ?? null, note: j.note ?? null })),
    notPinned,
  };
}

/**
 * When a found point is taken to stand on an index building (adversarial check L1, 2026-11-29; session choice): a
 * geocoder's point is placed along the street's address range and the index holds residential buildings only, so the
 * nearest building within 60 m is the job's only when it is clearly the one: at most SNAP_SURE_M away, and the next
 * at least SNAP_APART times as far. Never for the company's own building, which the residential index does not hold.
 */
export const SNAP_SURE_M = 15;
export const SNAP_APART = 1.5;

/**
 * The building a found point stands on, from the index buildings within 60 m nearest first (`near`), and why none is
 * taken when none is. Pure.
 */
export function snapChoice(near: ReadonlyArray<{ i: number; d: number }>, opts: { own?: boolean } = {}): { pick: { i: number; d: number } | null; why: string | null } {
  if (opts.own) return { pick: null, why: "the company's own building, which the residential index does not hold" };
  const [a, b] = near;
  if (!a) return { pick: null, why: "no building of the index within 60 m" };
  if (a.d > SNAP_SURE_M) return { pick: null, why: `the nearest building of the index is ${Math.round(a.d)} m away, more than ${SNAP_SURE_M} m, so it is not taken as the job's` };
  if (b && b.d < SNAP_APART * a.d) return { pick: null, why: `the nearest buildings of the index are ${Math.round(a.d)} m and ${Math.round(b.d)} m away, too close together to tell which is the job's` };
  return { pick: { i: a.i, d: a.d }, why: null };
}

/**
 * Where a job goes when no geocoder found its address (code review 2, 2026-11-29), from the job's own words: a street
 * line that names a town other than Sioux Falls ("67 Prairie Wind Rd, Brandon") goes to that town, never to a Sioux
 * Falls building; a place with a distance and direction ("6 miles south") to that spot; "northwest of town" to a
 * building in that part of the city; a town named alone to that town; else a building in the address's own half of
 * the city (its N/S/E/W word), or anywhere in the city when it names none. Pure.
 */
export type JobFallback =
  | { kind: "town"; town: string }
  | { kind: "direction"; miles: number; direction: string }
  | { kind: "side"; direction: string }
  | { kind: "half"; half: "north" | "south" | "east" | "west" | null };

const COMPASS = "northwest|northeast|southwest|southeast|north|south|east|west";
const HALF_OF: Record<string, "north" | "south" | "east" | "west"> = { N: "north", S: "south", E: "east", W: "west" };

/** The town and state a pack treats as home: its own town is not "another town". Sioux Falls, SD unless the caller names another (A60e). */
export interface PackHome {
  town: string;
  /** The two-letter code and the full name, as an address may spell the state after the town ("Missoula, MT"). */
  state: { code: string; name: string };
}
const SIOUX_FALLS_HOME: PackHome = { town: "Sioux Falls", state: { code: "SD", name: "South Dakota" } };

/** The town a street line names after its comma ("67 Prairie Wind Rd, Brandon": Brandon), or null (the home town too). */
export function townOf(addr: string | null | undefined, home: PackHome = SIOUX_FALLS_HOME): string | null {
  const parts = String(addr ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const t = parts.length > 1 ? parts[1]!.replace(new RegExp(`\\s+(${esc(home.state.code)}|${esc(home.state.name)})$`, "i"), "") : "";
  return t && /^[A-Za-z][A-Za-z .'-]*$/.test(t) && t.toLowerCase() !== home.town.toLowerCase() ? t : null;
}

/** The half of the city a street line names by its direction word ("3310 S Juniper Ln": south), or null. */
export function addressHalf(addr: string | null | undefined): "north" | "south" | "east" | "west" | null {
  const m = /^\s*\d+[A-Z]?\s+([NSEW])\.?\s/i.exec(addr ?? "");
  return m ? HALF_OF[m[1]!.toUpperCase()]! : null;
}

/** What a job's place words say ("9 miles northwest", "northwest of town", a town's name), or null. */
export function placeHint(where: string | null | undefined): Exclude<JobFallback, { kind: "half" }> | null {
  const w = String(where ?? "");
  const miles = new RegExp(`(\\d+(?:\\.\\d+)?)\\s+miles?\\s+(${COMPASS})\\b`, "i").exec(w);
  if (miles) return { kind: "direction", miles: Number(miles[1]), direction: miles[2]!.toLowerCase() };
  const side = new RegExp(`\\b(${COMPASS})\\s+of\\s+town\\b`, "i").exec(w);
  if (side) return { kind: "side", direction: side[1]!.toLowerCase() };
  const town = /^([A-Z][a-z]+(?: [A-Z][a-z]+)*)\s*(?:,|$)/.exec(w.trim());
  if (town && !/^(No|Sioux)$/.test(town[1]!)) return { kind: "town", town: town[1]! };
  return null;
}

/** The fallback for a job no geocoder found (see JobFallback). */
export function jobFallback(job: { addr?: string | null; where?: string | null }, home: PackHome = SIOUX_FALLS_HOME): JobFallback {
  const town = townOf(job.addr, home);
  if (town) return { kind: "town", town };
  const hint = placeHint(job.where);
  if (hint) return hint;
  return { kind: "half", half: addressHalf(job.addr) };
}
