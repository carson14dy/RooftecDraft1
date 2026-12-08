// The draft build's copies of the map packs (map toolbar, 2026-11-28; draft/map-assets.ts): the copies name no outside
// host, the source addresses and the pack run's per-host record included. Since 2026-11-29 the binary copies are
// base64 text (map/*.b64.txt: the artifact host serves no .pack or .bin), decoded on the page by base64ToBytes
// (draft/pack-load.ts), which also fetches each copy once under its built name. Synthetic manifest blocks and packs
// only.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { decodeBuildings, encodeBuildings, readPack, writePack } from "../../app/map/pack";
import { BASE64_SOURCE_MAX_BYTES, HOST_TEXT_MAX_BYTES } from "../../draft/artifact-host";
import { base64Text, copyName, copyPacks, manifestCopy, packCopy, stripAddresses } from "../../draft/map-assets";
import { storedAs } from "../../draft/notices";
import { base64ToBytes, base64ToBytesAtob, PACK_TEXT, packText } from "../../draft/pack-load";

const ROOT = path.resolve(__dirname, "../..");

// The hosts draft-pack fetches from, as its run block records them when a run is not fully cached.
const HOSTS = ["tiles.openfreemap.org", "imagery.geoplatform.gov", "services2.arcgis.com", "www.spc.noaa.gov", "noaa-mrms-pds.s3.amazonaws.com"];
const run = { started: "2026-11-28T19:33:41.264Z", fetched: 1272, fromCache: 0, hosts: Object.fromEntries(HOSTS.map((h) => [h, { requests: 3, bytes: 1000 }])) };

describe("the map packs' copies in the draft build", () => {
  it("leaves out address strings and keys that are host names, and keeps file names", () => {
    const out = stripAddresses({
      source: ["https://tiles.openfreemap.org/planet", "pack://street/tiles/{z}/{x}/{y}"],
      userAgent: "a pack script",
      hosts: { "tiles.openfreemap.org": { requests: 1 } },
      counts: { "storms.json": 1, "m_4309601_ne_14_060_20230919.tif": 2, "14": 132, "15,16,17": "the neighbourhood only" },
      credit_line: "OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)",
    });
    expect(out).toEqual({
      source: ["pack://street/tiles/{z}/{x}/{y}"],
      hosts: {},
      counts: { "storms.json": 1, "m_4309601_ne_14_060_20230919.tif": 2, "14": 132, "15,16,17": "the neighbourhood only" },
      credit_line: "OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)",
    });
  });

  it("copies the manifest without the run block, so no fetched host reaches the build", () => {
    const manifest = { name: "draft map packs", stormDay: "2025-07-09", userAgent: "x", files: [], run, maxFileBytes: 15_000_000, maxBytes: { binary: 12_000_000, json: 16_000_000 } };
    const files = [{ name: "storms.json", bytes: 10, sha256: "a".repeat(64) }];
    const copy = manifestCopy(manifest, files);
    expect(copy.run).toBeUndefined();
    expect(copy.userAgent).toBeUndefined();
    // The pack run's own size limits bound the source files, not the copies: the copy leaves them out.
    expect(copy.maxFileBytes).toBeUndefined();
    expect(copy.maxBytes).toBeUndefined();
    expect(copy.files).toEqual(files);
    expect(copy.stormDay).toBe("2025-07-09");
    const text = JSON.stringify(copy);
    for (const h of HOSTS) expect(text).not.toContain(h);
    // Even a run block left in would lose its host-name keys.
    expect(JSON.stringify(stripAddresses({ run }))).not.toMatch(/openfreemap|geoplatform|arcgis|noaa/);
  });

  it("strips the addresses from a JSON pack file's copy", () => {
    const raw = Buffer.from(JSON.stringify({ stormDay: "2025-07-09", sources: ["https://www.spc.noaa.gov/climo/reports/250709_rpts_hail.csv"], run }));
    const copy = JSON.parse(new TextDecoder().decode(packCopy("storms.json", raw)));
    expect(copy).toEqual({ stormDay: "2025-07-09", sources: [], run: { started: run.started, fetched: 1272, fromCache: 0, hosts: {} } });
  });
});

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
const ab = (u: Uint8Array) => u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength) as ArrayBuffer;
const latin1 = (u: Uint8Array) => Buffer.from(u.buffer, u.byteOffset, u.byteLength).toString("latin1");
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

describe("the binary pack copies as base64 text (2026-11-29)", () => {
  it("names each binary copy .b64.txt and keeps each JSON file's name; the page reads the same names", () => {
    expect(["street.pack", "aerial.pack", "buildings.bin", "storms.json", "radar.json", "style.json"].map(copyName)).toEqual([
      "street.b64.txt",
      "aerial.b64.txt",
      "buildings.b64.txt",
      "storms.json",
      "radar.json",
      "style.json",
    ]);
    expect(PACK_TEXT).toEqual({ street: copyName("street.pack"), aerial: copyName("aerial.pack"), buildings: copyName("buildings.bin") });
    // The pack:// protocol's packs: the same built names, and no other pack.
    expect(["street", "aerial"].map(packText)).toEqual([copyName("street.pack"), copyName("aerial.pack")]);
    expect(() => packText("buildings")).toThrow(/no pack named buildings/);
  });

  // A synthetic pack folder: an aerial pack whose photo index names its outside source, building points, a storm file.
  const dates = { area: { west: -96.8, south: 43.5, east: -96.7, north: 43.6 }, source: "https://imagery.geoplatform.gov/iipp/rest/services/NAIP", photos: [{ name: "m_4309601_ne_14_060_20230919.tif", date: "2023-09-19", url: "https://imagery.geoplatform.gov/x.tif" }] };
  const tile = new Uint8Array([0xff, 0xd8, 0, 1, 2, 0x80, 0xff]);
  const src: Record<string, Buffer> = {
    "aerial.pack": Buffer.from(writePack([["dates.json", enc(dates)], ["tiles/14/3/5", tile]])),
    "buildings.bin": Buffer.from(encodeBuildings([[-96.79, 43.54], [-96.7, 43.5], [-96.6, 43.61]])),
    "storms.json": Buffer.from(JSON.stringify({ stormDay: "2025-07-09", sources: ["https://www.spc.noaa.gov/climo/reports/250709_rpts_hail.csv"] })),
  };
  const manifest = { name: "draft map packs", stormDay: "2025-07-09", files: Object.entries(src).map(([name, b]) => ({ name, bytes: b.length, sha256: sha(b), counts: { entries: 2 } })), run };

  it("strips the addresses first, then writes the binary copies as one-line base64 and lists them by their built names", () => {
    const out = copyPacks(manifest, (n) => src[n] ?? null);
    expect(out.copies.map((c) => c.name)).toEqual(["aerial.b64.txt", "buildings.b64.txt", "storms.json"]);
    const data = (n: string) => out.copies.find((c) => c.name === n)!.data;
    // The aerial copy: base64 text of the stripped pack; its photo index has no outside address, its tile is unchanged.
    const aerialText = latin1(data("aerial.b64.txt"));
    expect(aerialText).toMatch(BASE64);
    const aerial = base64ToBytes(aerialText);
    expect(Buffer.from(aerial).equals(Buffer.from(packCopy("aerial.pack", src["aerial.pack"]!)))).toBe(true);
    const p = readPack(ab(aerial));
    const index = new TextDecoder().decode(p.get("dates.json")!);
    expect(index).not.toMatch(/https?:|geoplatform/);
    expect(JSON.parse(index).photos[0].date).toBe("2023-09-19");
    expect(new Uint8Array(p.get("tiles/14/3/5")!)).toEqual(tile);
    // The building points: the same bytes, decoded.
    const pts = base64ToBytes(latin1(data("buildings.b64.txt")));
    expect(Buffer.from(pts).equals(src["buildings.bin"]!)).toBe(true);
    expect(decodeBuildings(ab(pts)).count).toBe(3);
    // The copied manifest: each copy's own bytes and sha256, and each encoded one's decoded bytes.
    const m = JSON.parse(out.manifest) as { files: Array<{ name: string; bytes: number; sha256: string; encoding?: string; decoded?: { name: string; bytes: number; sha256: string } }> };
    expect(m.files.map((f) => f.name)).toEqual(["aerial.b64.txt", "buildings.b64.txt", "storms.json"]);
    for (const f of m.files) {
      expect(f.bytes, f.name).toBe(data(f.name).byteLength);
      expect(f.sha256, f.name).toBe(sha(data(f.name)));
    }
    expect(m.files[0]!.decoded).toEqual({ name: "aerial.pack", bytes: aerial.byteLength, sha256: sha(aerial) });
    expect(m.files[1]!.decoded).toEqual({ name: "buildings.bin", bytes: src["buildings.bin"]!.length, sha256: sha(src["buildings.bin"]!) });
    expect(m.files.map((f) => f.encoding)).toEqual(["base64", "base64", undefined]);
    expect(m.files[2]!.decoded).toBeUndefined();
    expect(out.manifest).not.toMatch(/https?:|geoplatform|noaa|openfreemap|arcgis/);
  });

  it("copies a pack byte for byte when no JSON entry names an address, and rewrites only an entry that names one", () => {
    // A street pack: its sprite index is written with spaces (as the sprite source is) and names no address.
    const sprite = new TextEncoder().encode(JSON.stringify({ dot: { x: 0, y: 0, width: 8, height: 8, pixelRatio: 1 } }, null, 2));
    const street = Buffer.from(writePack([["sprites/ofm.json", sprite], ["sprites/ofm.png", tile], ["tiles/14/3/5", tile]]));
    expect(Buffer.from(packCopy("street.pack", street)).equals(street)).toBe(true);
    // An aerial pack: dates.json names its source and is rewritten without it; the other JSON entry and the tile keep
    // their bytes.
    const notes = new TextEncoder().encode(JSON.stringify({ note: "no address here" }, null, 2));
    const src2 = Buffer.from(writePack([["dates.json", enc(dates)], ["notes.json", notes], ["tiles/14/3/5", tile]]));
    const copy = packCopy("aerial.pack", src2);
    expect(Buffer.from(copy).equals(src2)).toBe(false);
    const p = readPack(ab(copy));
    expect(p.keys()).toEqual(["dates.json", "notes.json", "tiles/14/3/5"]);
    expect(new TextDecoder().decode(p.get("dates.json")!)).not.toMatch(/https?:|geoplatform/);
    expect(new Uint8Array(p.get("notes.json")!)).toEqual(notes);
    expect(new Uint8Array(p.get("tiles/14/3/5")!)).toEqual(tile);
    // A pack with no JSON entry, and a file that is not a pack, are copied unchanged.
    const tiles = Buffer.from(writePack([["tiles/14/3/5", tile]]));
    expect(Buffer.from(packCopy("street.pack", tiles)).equals(tiles)).toBe(true);
    expect(Buffer.from(packCopy("buildings.bin", src["buildings.bin"]!)).equals(src["buildings.bin"]!)).toBe(true);
    // The notices say what each base64 copy holds.
    expect(storedAs("street.pack")).toBe("the base64 text of street.pack as the build copies it: a JSON entry that names an outside source address is written without it, and every other entry is unchanged");
    expect(storedAs("buildings.bin")).toBe("the base64 text of buildings.bin, unchanged");
  });

  it("refuses a source file that is missing or does not match its sha256", () => {
    expect(() => copyPacks(manifest, (n) => (n === "buildings.bin" ? null : src[n]!))).toThrow(/buildings\.bin is in the manifest but not in \.draft-pack\/map/);
    expect(() => copyPacks(manifest, (n) => (n === "storms.json" ? Buffer.from("{}") : src[n]!))).toThrow(/storms\.json does not match its sha256/);
  });

  it("fails the build when a text copy is over the host's 16 MB limit, and takes one at the limit", () => {
    const one = (bytes: number) => {
      const b = Buffer.alloc(bytes, 7);
      return copyPacks({ files: [{ name: "buildings.bin", bytes, sha256: sha(b) }] }, () => b);
    };
    // 11,999,999 bytes encode to exactly 16,000,000 characters; 12,000,003 bytes to 16,000,004.
    expect(one(11_999_999).copies[0]!.data.byteLength).toBe(16_000_000);
    expect(() => one(12_000_003)).toThrow(/map\/buildings\.b64\.txt \(the copy of buildings\.bin\) is 16000004 bytes, over the artifact host's 16000000 byte limit/);
  });

  it("holds the pack script's binary files to 12,000,000 bytes, the most whose base64 copy fits the host", () => {
    expect(BASE64_SOURCE_MAX_BYTES).toBe(12_000_000);
    expect(one64(BASE64_SOURCE_MAX_BYTES)).toBe(HOST_TEXT_MAX_BYTES);
    expect(one64(BASE64_SOURCE_MAX_BYTES + 1)).toBeGreaterThan(HOST_TEXT_MAX_BYTES);
    // scripts/draft-pack.mjs (never run in a test: it fetches from outside hosts) reads the same budget: emit() and the
    // aerial JPEG quality step-down use it for a .pack or .bin, and a JSON file keeps the 16 MB text limit.
    const script = readFileSync(path.join(ROOT, "scripts/draft-pack.mjs"), "utf8");
    expect(script).toContain('import { BASE64_SOURCE_MAX_BYTES, HOST_TEXT_MAX_BYTES } from "../draft/artifact-host.ts";');
    expect(script).toContain("const MAX_BINARY_BYTES = BASE64_SOURCE_MAX_BYTES;");
    expect(script).toContain("const MAX_JSON_BYTES = HOST_TEXT_MAX_BYTES;");
    const fn = /\nconst maxBytes = (\(name\) => [^\n]+);\n/.exec(script)?.[1];
    expect(fn, "scripts/draft-pack.mjs still defines maxBytes(name)").toBeTruthy();
    const maxBytes = new Function("MAX_BINARY_BYTES", "MAX_JSON_BYTES", `return ${fn};`)(BASE64_SOURCE_MAX_BYTES, HOST_TEXT_MAX_BYTES) as (n: string) => number;
    expect(["street.pack", "aerial.pack", "buildings.bin", "storms.json", "radar.json", "style.json"].map(maxBytes)).toEqual([12e6, 12e6, 12e6, 16e6, 16e6, 16e6]);
    expect(script).toMatch(/\nfunction emit\(name, data, entry\) \{\n[^\n]*\n  const max = maxBytes\(name\);\n  if \(buf\.length > max\) throw /);
    expect(script).toContain("if (pack.length <= MAX_BINARY_BYTES) {");
    expect(script).not.toMatch(/15_000_000|MAX_FILE_BYTES|maxFileBytes/);
  });
});

/** The length of the base64 text of `n` bytes: 4 characters for every 3 bytes, the last group padded. */
const one64 = (n: number) => 4 * Math.ceil(n / 3);

/** mulberry32: a small seeded generator, so the samples below are the same on every run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("base64ToBytes: the page's decode of the base64 pack copies", () => {
  // Seeded random bytes (seed 20261129), every byte value among them once a sample is 256 long, at lengths 0 to 5 mod 3.
  const random = mulberry32(20261129);
  const samples = [0, 1, 2, 3, 4, 5, 256, 257, 258, 259, 260, 261, 4099].map((n) => {
    const b = new Uint8Array(n);
    for (let i = 0; i < n; i++) b[i] = i < 256 && n >= 256 ? i : Math.floor(random() * 256);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [b[i], b[j]] = [b[j]!, b[i]!];
    }
    return b;
  });
  const text = (b: Uint8Array) => latin1(base64Text(b));
  const U = Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array };
  const native = Object.getOwnPropertyDescriptor(Uint8Array, "fromBase64");

  afterEach(() => {
    if (native) Object.defineProperty(Uint8Array, "fromBase64", native);
    vi.restoreAllMocks();
  });

  it("round-trips every sample through the build's encoder and both decode paths, with every byte value", () => {
    expect(new Set(samples.find((b) => b.length === 256)).size).toBe(256);
    expect(new Set(samples.map((b) => b.length % 3))).toEqual(new Set([0, 1, 2]));
    for (const b of samples) {
      expect(text(b)).toBe(Buffer.from(b).toString("base64"));
      expect(text(b)).toMatch(BASE64);
      expect(base64ToBytesAtob(text(b)), `atob, ${b.length} bytes`).toEqual(b);
      expect(base64ToBytes(text(b)), `${b.length} bytes`).toEqual(b);
      expect(base64ToBytes(`  ${text(b)}\n`), `${b.length} bytes, with whitespace round it`).toEqual(b);
    }
  });

  it("uses Uint8Array.fromBase64 where the runtime has it", () => {
    if (!native) return; // this runtime lacks it: the fallback test below covers the page's path
    const spy = vi.spyOn(U as { fromBase64: (s: string) => Uint8Array }, "fromBase64");
    const b = samples.at(-1)!;
    expect(base64ToBytes(` ${text(b)} `)).toEqual(b);
    expect(spy).toHaveBeenCalledWith(text(b));
  });

  it("falls back to atob when Uint8Array.fromBase64 is missing", () => {
    Object.defineProperty(Uint8Array, "fromBase64", { value: undefined, configurable: true, writable: true });
    expect(U.fromBase64).toBeUndefined();
    const atob = vi.spyOn(globalThis, "atob");
    for (const b of samples) expect(base64ToBytes(`\n${text(b)}\n`), `${b.length} bytes`).toEqual(b);
    expect(atob).toHaveBeenCalledTimes(samples.length);
    expect(() => base64ToBytes("not base64!")).toThrow();
  });

  it("refuses text that is not base64 on the native path too", () => {
    expect(() => base64ToBytes("not base64!")).toThrow();
  });
});

describe("the page's reads of the base64 copies (draft/pack-load.ts)", () => {
  // The page at …/__draft/Maps.dc.html with a stubbed fetch over a synthetic built map folder.
  const BASE = "http://127.0.0.1:5179/__draft/";
  const streetPack = writePack([["sprites/ofm.json", enc({ dot: { x: 0, y: 0, width: 8, height: 8, pixelRatio: 1 } })], ["tiles/14/1/2", new Uint8Array([1, 2, 3])]]);
  const aerialPack = writePack([["dates.json", enc({ area: { west: -96.8, south: 43.5, east: -96.7, north: 43.6 }, photos: [{ name: "m_4309601_ne_14_060_20230919.tif", date: "2023-09-19", footprint: { coordinates: [[[-96.8, 43.5], [-96.7, 43.5], [-96.7, 43.6], [-96.8, 43.6], [-96.8, 43.5]]] } }] })], ["tiles/14/3/5", new Uint8Array([0xff, 0xd8, 9])]]);
  const buildings = new Uint8Array(encodeBuildings([[-96.79, 43.54], [-96.7, 43.5]]));
  const b64 = (u: Uint8Array) => Buffer.from(u).toString("base64");
  const manifest = (aerialName: string) => ({
    stormDay: "2025-07-09",
    files: [
      { name: "street.b64.txt", bytes: 1 },
      { name: aerialName, bytes: 1, bounds: { z14: [-96.85, 43.46, -96.6, 43.62], detailTiles: [-96.75, 43.53, -96.74, 43.54] }, counts: { dates: ["2023-09-19", "2023-08-01", "not a date"] } },
      { name: "buildings.b64.txt", bytes: 1 },
      { name: "storms.json", bytes: 1, fetched: { from: "2026-11-28T19:33:41Z" } },
    ],
  });
  const storms = { stormDay: "2025-07-09", reports: { items: [{ id: "h1", kind: "hail", time: "2025-07-10T05:42:00Z", magnitude: 1, lat: 43.53, lon: -96.75 }] } };
  let files: Record<string, string> = {};
  let fetched: string[] = [];

  async function page(aerialName = "aerial.b64.txt") {
    files = {
      "map/manifest.json": JSON.stringify(manifest(aerialName)),
      "map/storms.json": JSON.stringify(storms),
      "map/street.b64.txt": b64(streetPack),
      "map/aerial.b64.txt": b64(aerialPack),
      "map/buildings.b64.txt": b64(buildings),
    };
    fetched = [];
    vi.stubGlobal("document", { baseURI: BASE + "Maps.dc.html" });
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      const body = url.startsWith(BASE) ? files[url.slice(BASE.length)] : undefined;
      return body === undefined ? new Response("not found", { status: 404 }) : new Response(body, { status: 200 });
    });
    vi.resetModules();
    return import("../../draft/pack-load");
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("fetches each pack's base64 copy once under its built name, and the aerial one only when it is asked for", async () => {
    const L = await page();
    const [a, b] = await Promise.all([L.openPack("street"), L.openPack("street")]);
    expect(a).toBe(b);
    expect(await L.openPack("street")).toBe(a);
    expect(new Uint8Array(a.get("tiles/14/1/2")!)).toEqual(new Uint8Array([1, 2, 3]));
    expect(fetched).toEqual([BASE + "map/street.b64.txt"]);
    const aerial = await L.openPack("aerial");
    expect(new Uint8Array(aerial.get("tiles/14/3/5")!)).toEqual(new Uint8Array([0xff, 0xd8, 9]));
    expect(fetched).toEqual([BASE + "map/street.b64.txt", BASE + "map/aerial.b64.txt"]);
    await expect(L.openPack("buildings")).rejects.toThrow(/no pack named buildings/);
    expect(fetched).toHaveLength(2);
  });

  it("does not keep a failed read: the next request fetches again", async () => {
    const L = await page();
    delete files["map/street.b64.txt"];
    await expect(L.openPack("street")).rejects.toThrow("map/street.b64.txt: 404");
    files["map/street.b64.txt"] = b64(streetPack);
    expect((await L.openPack("street")).size).toBe(2);
    expect(fetched).toEqual([BASE + "map/street.b64.txt", BASE + "map/street.b64.txt"]);
  });

  it("serves pack:// tiles, sprites and aerial images from the copies", async () => {
    const L = await page();
    let handler: ((p: { url: string; type?: string }, a: AbortController) => Promise<{ data: unknown }>) | null = null;
    L.registerPackProtocol({ addProtocol: (name, fn) => (handler = name === "pack" ? fn : handler) });
    const ask = (url: string, type?: string) => handler!({ url, type }, new AbortController());
    expect(new Uint8Array((await ask("pack://street/tiles/14/1/2.pbf")).data as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect(((await ask("pack://street/tiles/14/9/9.pbf")).data as ArrayBuffer).byteLength).toBe(0);
    expect((await ask("pack://street/sprites/ofm.json", "json")).data).toEqual({ dot: { x: 0, y: 0, width: 8, height: 8, pixelRatio: 1 } });
    expect(new Uint8Array((await ask("pack://aerial/tiles/14/3/5")).data as ArrayBuffer)).toEqual(new Uint8Array([0xff, 0xd8, 9]));
    // An aerial tile outside the sample is a clear PNG.
    expect([...new Uint8Array((await ask("pack://aerial/tiles/14/0/0")).data as ArrayBuffer).slice(1, 4)]).toEqual([0x50, 0x4e, 0x47]);
    expect(fetched).toEqual([BASE + "map/street.b64.txt", BASE + "map/aerial.b64.txt"]);
    // The photo index comes from the aerial copy already read.
    await L.loadPhotoIndex();
    expect(L.photoIndexRead()).toBe(true);
    expect(L.flightAt([-96.75, 43.55])?.when).toBe("September 19, 2023");
    expect(fetched).toHaveLength(2);
  });

  it("reads the building points from buildings.b64.txt", async () => {
    const L = await page();
    const pts = await L.loadBuildings();
    expect(pts.count).toBe(2);
    expect(fetched).toEqual([BASE + "map/buildings.b64.txt"]);
  });

  it("finds the aerial sample in the manifest under its built name", async () => {
    const L = await page();
    const idx = await L.loadPackIndex();
    expect(idx?.aerial).toEqual({ city: [-96.85, 43.46, -96.6, 43.62], near: [-96.75, 43.53, -96.74, 43.54] });
    expect(idx?.aerialDates).toEqual(["2023-08-01", "2023-09-19"]);
    expect(idx?.checked.reports).toBe("Nov 28, 2026");
    expect(idx?.day.date).toBe("2025-07-09");
    // No pack is fetched to read the index.
    expect(fetched).toEqual([BASE + "map/manifest.json", BASE + "map/storms.json"]);
    // A manifest that lists the aerial pack under its source name gives no aerial sample.
    const old = await (await page("aerial.pack")).loadPackIndex();
    expect(old?.aerial).toBeNull();
    expect(old?.aerialDates).toEqual([]);
  });
});
