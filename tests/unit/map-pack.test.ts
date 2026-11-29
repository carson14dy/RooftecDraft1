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
import { addressHalf, jobFallback, jobsProblems, PIN_STEPS, placeHint, readJobs, snapChoice, SNAP_APART, SNAP_SURE_M, townOf } from "../../app/map/pack";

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

// The job pins file (Carson, 2026-11-29, decision register part G): read row by row, a row with a problem left out.

describe("jobs.json (the sample jobs on real buildings)", () => {
  const job = (x: Record<string, unknown> = {}) => ({ id: "P-9001", step: "install", at: [-96.7, 43.5], approximate: true, building: 0, how: "side", matched: null, snapM: null, note: "a building in the east of the city, chosen by the job number", ...x });

  it("knows the twelve pinned steps", () => {
    expect(PIN_STEPS).toEqual(["opportunity-leads", "leads", "inspection", "quote", "proposal", "agreement", "materials", "install", "closeout", "paid", "follow-up", "lost-dead"]);
  });

  it("reads the rows that pass and leaves out the rest, never guessing", () => {
    const r = readJobs({ jobs: [job(), job({ id: "P-9002", step: "nope" }), job({ id: "P-9003", building: 7 })], notPinned: [{ id: "P-9004", why: "counted in no step" }, { id: 4 }] }, 5);
    expect(r.jobs.map((j) => j.id)).toEqual(["P-9001"]);
    expect(r.jobs[0]).toEqual({ id: "P-9001", step: "install", at: [-96.7, 43.5], approximate: true, building: 0, how: "side", matched: null, snapM: null, note: "a building in the east of the city, chosen by the job number" });
    expect(r.notPinned).toEqual([{ id: "P-9004", why: "counted in no step" }]);
    expect(readJobs(null).jobs).toEqual([]);
  });

  it("says what is wrong with each row", () => {
    expect(jobsProblems({ jobs: [job({ approximate: "yes" }), job({ id: "P-9002", how: "guess" })] })).toEqual(["jobs.json job 1: approximate is not true or false", 'jobs.json job 2: placed by "guess", not a known way']);
    expect(jobsProblems({ jobs: [job({ approximate: false, how: "nominatim" })] })).toEqual([]);
  });

  // Code review 11: each row was checked alone, so a P-number twice made two pins and two cards with one id.
  it("keeps only the first row of a P-number that appears twice", () => {
    const r = readJobs({ jobs: [job(), job({ at: [-96.6, 43.6] }), job({ id: "P-9002" })] });
    expect(r.jobs.map((j) => j.id)).toEqual(["P-9001", "P-9002"]);
    expect(r.jobs[0]!.at).toEqual([-96.7, 43.5]);
    expect(jobsProblems({ jobs: [job(), job()] })).toEqual(["jobs.json job 2: P-9001 appears twice"]);
  });

  // Code review 1: a refused geocoder answer (a stranger's real address) was written in "near", and the query in "query".
  it("refuses any field but a job's own: no query, no refused match, no matched address on a spot no geocoder matched", () => {
    expect(jobsProblems({ jobs: [job({ near: "Census's nearest match, 1 SYNTHETIC AVE, is another street line" })] })).toEqual(['jobs.json job 1: carries "near", not a job field (no query or refused match is kept)']);
    expect(jobsProblems({ jobs: [job({ query: "1 Synthetic St, Sioux Falls, SD" })] })).toEqual(['jobs.json job 1: carries "query", not a job field (no query or refused match is kept)']);
    expect(jobsProblems({ jobs: [job({ matched: "1 SYNTHETIC AVE" })] })).toEqual(["jobs.json job 1: a matched address on a spot no geocoder matched"]);
    expect(jobsProblems({ jobs: [job({ approximate: false, how: "census", matched: "1 SYNTHETIC ST, SIOUX FALLS, SD, 57100" })] })).toEqual([]);
    expect(readJobs({ jobs: [job({ near: "x" })] }).jobs).toEqual([]);
  });

  // Code review 2: "67 Prairie Wind Rd, Brandon" fell back to a building in Sioux Falls, about 20 km from Brandon.
  // Adversarial check L1 (2026-11-29): a Census point is placed along the street's address range, and the index holds
  // residential buildings only, so the nearest building within 60 m is not reliably the job's: P-1001 (the company's own
  // building) stood on a neighbour's house 25 m away and took that house's storm opportunity away.
  it("takes the nearest building as the job's only when it is clearly the one, and never for the company's own building", () => {
    expect(SNAP_SURE_M).toBe(15);
    expect(SNAP_APART).toBe(1.5);
    expect(snapChoice([{ i: 4, d: 6 }, { i: 9, d: 20 }]).pick).toEqual({ i: 4, d: 6 });
    expect(snapChoice([{ i: 4, d: 6 }]).pick).toEqual({ i: 4, d: 6 });
    // 25 m away, the next 36 m: not clearly the one.
    const far = snapChoice([{ i: 4, d: 24.8 }, { i: 9, d: 36 }, { i: 2, d: 52.9 }]);
    expect(far.pick).toBeNull();
    expect(far.why).toBe("the nearest building of the index is 25 m away, more than 15 m, so it is not taken as the job's");
    // Close, but a second as close: not clearly the one.
    const twin = snapChoice([{ i: 4, d: 8 }, { i: 9, d: 11 }]);
    expect(twin.pick).toBeNull();
    expect(twin.why).toBe("the nearest buildings of the index are 8 m and 11 m away, too close together to tell which is the job's");
    // The company's own building is not a residential building of the index.
    const own = snapChoice([{ i: 4, d: 3 }], { own: true });
    expect(own.pick).toBeNull();
    expect(own.why).toBe("the company's own building, which the residential index does not hold");
    expect(snapChoice([]).pick).toBeNull();
    expect(snapChoice([]).why).toBe("no building of the index within 60 m");
  });

  it("falls back to the town a street line names, never to a Sioux Falls building", () => {
    expect(townOf("67 Synthetic Wind Rd, Brandon")).toBe("Brandon");
    expect(townOf("67 Synthetic Wind Rd, Harrisburg, SD")).toBe("Harrisburg");
    expect(townOf("67 Synthetic Wind Rd, Sioux Falls")).toBeNull();
    expect(townOf("3310 S Synthetic Ln")).toBeNull();
    expect(jobFallback({ addr: "67 Synthetic Wind Rd, Brandon", where: "Brandon, east of Sioux Falls" })).toEqual({ kind: "town", town: "Brandon" });
    expect(jobFallback({ addr: "6120 S Synthetic Rd", where: "6 miles south" })).toEqual({ kind: "direction", miles: 6, direction: "south" });
    expect(jobFallback({ addr: null, where: "pin only, northwest of town" })).toEqual({ kind: "side", direction: "northwest" });
    expect(jobFallback({ addr: null, where: "Canton" })).toEqual({ kind: "town", town: "Canton" });
    expect(jobFallback({ addr: "3310 S Synthetic Ln", where: "" })).toEqual({ kind: "half", half: "south" });
    expect(jobFallback({ addr: "1408 Synthetic Way", where: "" })).toEqual({ kind: "half", half: null });
    expect(addressHalf("915 N Synthetic Dr")).toBe("north");
    expect(placeHint("No address yet (pin, 9 miles northwest)")).toEqual({ kind: "direction", miles: 9, direction: "northwest" });
  });
});
