// The map data pack (2026-11-28; docs/plan/map-toolbar-spec.md §11.6, mount design §5): the pack format the pack script
// writes, read back with copies; and the building points of buildings.bin.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  buildingAt,
  buildingFeatures,
  buildingsInBox,
  countInBox,
  decodeBuildings,
  encodeBuildings,
  PackError,
  readPack,
  writePack,
} from "../../app/map/pack";

const ROOT = path.resolve(__dirname, "../..");
const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: ArrayBuffer | null) => (b ? new TextDecoder().decode(b) : null);
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;

describe("pack format", () => {
  const entries: Array<[string, Uint8Array]> = [
    ["tiles/14/3812/5915", enc("tile b")],
    ["fonts/Noto Sans Regular/0-255", enc("glyphs")],
    ["sprites/ofm.json", enc('{"a":1}')],
    ["tiles/10/238/369", enc("tile a")],
  ];

  it("lays out the index length, the sorted JSON index and the blobs, offsets counted from after the index", () => {
    const pack = writePack(entries);
    const n = new DataView(pack.buffer).getUint32(0, true);
    const index = JSON.parse(new TextDecoder().decode(pack.subarray(4, 4 + n)));
    expect(Object.keys(index)).toEqual(["fonts/Noto Sans Regular/0-255", "sprites/ofm.json", "tiles/10/238/369", "tiles/14/3812/5915"]);
    expect(index["fonts/Noto Sans Regular/0-255"]).toEqual([0, 6]);
    expect(index["sprites/ofm.json"]).toEqual([6, 7]);
    const [o, l] = index["tiles/14/3812/5915"];
    expect(new TextDecoder().decode(pack.subarray(4 + n + o, 4 + n + o + l))).toBe("tile b");
    expect(pack.byteLength).toBe(4 + n + 6 + 7 + 6 + 6);
  });

  it("reads every entry back byte for byte, and says what it holds", () => {
    const p = readPack(ab(writePack(entries)));
    expect(p.size).toBe(4);
    expect(p.keys()).toEqual(["fonts/Noto Sans Regular/0-255", "sprites/ofm.json", "tiles/10/238/369", "tiles/14/3812/5915"]);
    for (const [k, v] of entries) expect(dec(p.get(k))).toBe(new TextDecoder().decode(v));
    expect(p.has("tiles/10/238/369")).toBe(true);
    expect(p.get("tiles/9/0/0")).toBeNull();
    expect(p.has("tiles/9/0/0")).toBe(false);
  });

  it("returns a fresh copy each time, so transferring it to MapLibre's worker cannot detach the pack", () => {
    const buf = ab(writePack(entries));
    const p = readPack(buf);
    const a = p.get("tiles/10/238/369")!;
    const b = p.get("tiles/10/238/369")!;
    expect(a).not.toBe(buf);
    expect(a).not.toBe(b);
    expect(a.byteLength).toBe(6);
    new Uint8Array(a).fill(0);
    expect(dec(p.get("tiles/10/238/369"))).toBe("tile a");
    // A transfer detaches only the copy.
    structuredClone(b, { transfer: [b] });
    expect(b.byteLength).toBe(0);
    expect(buf.byteLength).toBeGreaterThan(0);
    expect(dec(p.get("tiles/10/238/369"))).toBe("tile a");
  });

  it("keeps empty entries and an empty pack", () => {
    const p = readPack(ab(writePack([["tiles/14/0/0", new Uint8Array(0)]])));
    expect(p.get("tiles/14/0/0")!.byteLength).toBe(0);
    expect(readPack(ab(writePack([]))).size).toBe(0);
  });

  it("refuses a key given twice", () => {
    expect(() => writePack([["a", enc("1")], ["a", enc("2")]])).toThrow(PackError);
  });

  it("refuses bytes that are not a whole pack", () => {
    expect(() => readPack(new ArrayBuffer(2))).toThrow(PackError);
    const short = new Uint8Array(8);
    new DataView(short.buffer).setUint32(0, 100, true);
    expect(() => readPack(short.buffer)).toThrow(/index says 100 bytes/);
    const notJson = new Uint8Array([3, 0, 0, 0, 0x7b, 0x7b, 0x7b]);
    expect(() => readPack(notJson.buffer)).toThrow(/not UTF-8 JSON/);
    const head = enc('{"a":[0,10]}');
    const past = new Uint8Array(4 + head.byteLength + 3);
    new DataView(past.buffer).setUint32(0, head.byteLength, true);
    past.set(head, 4);
    expect(() => readPack(past.buffer)).toThrow(/runs past the end/);
    const bad = enc('{"a":"x"}');
    const badPack = new Uint8Array(4 + bad.byteLength);
    new DataView(badPack.buffer).setUint32(0, bad.byteLength, true);
    badPack.set(bad, 4);
    expect(() => readPack(badPack.buffer)).toThrow(/not \[offset, length\]/);
  });

  // The pack script (scripts/draft-pack.mjs) writes the packs; its writePack and this module's must agree exactly.
  const script = path.join(ROOT, "scripts/draft-pack.mjs");
  it.skipIf(!existsSync(script))("writes the same bytes as the pack script's writePack, and reads the script's packs", () => {
    const source = readFileSync(script, "utf8");
    const fn = /\nfunction writePack\(entries\) \{[\s\S]*?\n\}\n/.exec(source)?.[0];
    expect(fn, "scripts/draft-pack.mjs still defines writePack(entries)").toBeTruthy();
    const scriptWritePack = new Function("Buffer", `${fn}; return writePack;`)(Buffer) as (e: Array<[string, Buffer]>) => { pack: Buffer };
    const theirs = scriptWritePack(entries.map(([k, v]) => [k, Buffer.from(v)]));
    const ours = writePack(entries);
    expect(Buffer.from(ours).equals(theirs.pack)).toBe(true);
    const back = readPack(ab(new Uint8Array(theirs.pack)));
    for (const [k, v] of entries) expect(dec(back.get(k))).toBe(new TextDecoder().decode(v));
  });
});

describe("building points (buildings.bin)", () => {
  const points: Array<[number, number]> = [
    [-96.731234, 43.551111],
    [-96.70001, 43.6],
    [-96.8, 43.6],
    [-96.75, 43.5],
  ];

  it("decodes the magic, the count and the microdegree pairs", () => {
    const b = decodeBuildings(encodeBuildings(points));
    expect(b.count).toBe(4);
    expect(b.positions).toBeInstanceOf(Float64Array);
    expect(buildingAt(b, 0)).toEqual([-96.731234, 43.551111]);
    expect(buildingAt(b, 3)).toEqual([-96.75, 43.5]);
  });

  it("reads the layout the pack script writes: 'RTB1', uint32 LE count, int32 LE lon then lat", () => {
    const buf = new ArrayBuffer(8 + 16);
    const v = new DataView(buf);
    [0x52, 0x54, 0x42, 0x31].forEach((c, i) => v.setUint8(i, c));
    v.setUint32(4, 2, true);
    v.setInt32(8, -96_730_000, true);
    v.setInt32(12, 43_550_000, true);
    v.setInt32(16, -97_000_001, true);
    v.setInt32(20, 43_350_000, true);
    const b = decodeBuildings(buf);
    expect(b.count).toBe(2);
    expect(buildingAt(b, 1)).toEqual([-97.000001, 43.35]);
  });

  it("refuses a wrong magic or a length that does not match the count", () => {
    const buf = encodeBuildings(points);
    const wrong = buf.slice(0);
    new DataView(wrong).setUint8(0, 0x58);
    expect(() => decodeBuildings(wrong)).toThrow(/not "RTB1"/);
    expect(() => decodeBuildings(buf.slice(0, buf.byteLength - 4))).toThrow(/says 4 points/);
    expect(() => decodeBuildings(new ArrayBuffer(4))).toThrow(PackError);
  });

  it("builds a FeatureCollection with ids 0 to n-1 and no properties", () => {
    const fc = buildingFeatures(decodeBuildings(encodeBuildings(points)));
    expect(fc.type).toBe("FeatureCollection");
    expect(fc.features.map((f) => f.id)).toEqual([0, 1, 2, 3]);
    expect(fc.features[1]!.geometry).toEqual({ type: "Point", coordinates: [-96.70001, 43.6] });
    expect(fc.features.every((f) => Object.keys(f.properties).length === 0)).toBe(true);
  });

  it("lists the points in a box north to south, then west to east, and counts them", () => {
    const b = decodeBuildings(encodeBuildings(points));
    const box = { west: -96.85, south: 43.45, east: -96.6, north: 43.65 };
    expect(buildingsInBox(b, box)).toEqual([2, 1, 0, 3]);
    expect(countInBox(b, box)).toBe(4);
    expect(buildingsInBox(b, { west: -96.74, south: 43.5, east: -96.7, north: 43.56 })).toEqual([0]);
    expect(countInBox(b, { west: 0, south: 0, east: 1, north: 1 })).toBe(0);
  });
});
