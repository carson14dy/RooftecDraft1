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
