// draft:check's map pack checks (draft/pack-check.mjs, run by draft/check-static.mjs) over synthetic builds: the copies
// the build writes pass, and each way a built map folder can be wrong fails with its own line. CI has no packs and
// never runs draft:check on a draft build, so these tests are what pin the checks. Synthetic packs only.
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { encodeBuildings, writePack } from "../../app/map/pack";
import { hostProblems } from "../../draft/artifact-host";
import { copyPacks } from "../../draft/map-assets";
// @ts-expect-error: plain JavaScript module without type declarations
import { ENCODED_COPY, LIVE_HOSTS, mapProblems, packProblems } from "../../draft/pack-check.mjs";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const enc = (v: unknown, space?: number) => new TextEncoder().encode(JSON.stringify(v, null, space));
const b64 = (b: Uint8Array) => Buffer.from(Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("base64"), "ascii");

type Entry = { name: string; bytes: number; sha256: string; encoding?: string; decoded?: { name: string; bytes: number; sha256: string }; counts?: Record<string, unknown> };
type Dist = Record<string, Buffer>;

// The pack folder: a street pack (a sprite index and a tile), an aerial pack whose photo index names its outside
// source (the build leaves it out), building points and a storm file.
const tile = new Uint8Array([0x1a, 0x05, 0x77, 0x61, 0x74, 0x65, 0x72]);
const photo = new Uint8Array([0xff, 0xd8, 0, 1, 2, 0x80, 0xff]);
const street = (t: Uint8Array = tile) => writePack([["sprites/ofm.json", enc({ dot: { x: 0, y: 0, width: 8, height: 8, pixelRatio: 1 } }, 1)], ["tiles/14/3/5", t]]);
const dates = (extra: Record<string, unknown> = {}) => ({ area: { west: -96.8, south: 43.5, east: -96.7, north: 43.6 }, photos: [{ name: "m_4309601_ne_14_060_20230919.tif", date: "2023-09-19" }], ...extra });
const aerial = (d: unknown = dates({ source: "https://imagery.geoplatform.gov/iipp/rest/services/NAIP" })) => writePack([["dates.json", enc(d)], ["tiles/14/3/5", photo]]);
const points: Array<[number, number]> = [[-96.79, 43.54], [-96.7, 43.5], [-96.6, 43.61]];
const src: Record<string, Buffer> = {
  "street.pack": Buffer.from(street()),
  "aerial.pack": Buffer.from(aerial()),
  "buildings.bin": Buffer.from(encodeBuildings(points)),
  "storms.json": Buffer.from(JSON.stringify({ stormDay: "2025-07-09", sources: ["https://www.spc.noaa.gov/climo/reports/250709_rpts_hail.csv"] })),
};
const counts: Record<string, Record<string, unknown>> = { "street.pack": { entries: 2 }, "aerial.pack": { entries: 2 }, "buildings.bin": { points: 3 } };
const sourceManifest = { name: "draft map packs", stormDay: "2025-07-09", files: Object.entries(src).map(([name, b]) => ({ name, bytes: b.length, sha256: sha(b), ...(counts[name] ? { counts: counts[name] } : {}) })) };

/** A built folder as the draft build writes it: the pages and the map copies. */
function build(): Dist {
  const out = copyPacks(sourceManifest, (n) => src[n] ?? null);
  const dist: Dist = { "index.html": Buffer.from("<!doctype html>"), "Maps.dc.html": Buffer.from("<!doctype html>"), "Shell.dc.html": Buffer.from("<!doctype html>") };
  for (const c of out.copies) dist["map/" + c.name] = Buffer.from(c.data);
  dist["map/manifest.json"] = Buffer.from(out.manifest);
  return dist;
}
const manifestOf = (d: Dist) => JSON.parse(d["map/manifest.json"]!.toString("utf8")) as { files: Entry[] };
const check = (d: Dist) => mapProblems(Object.keys(d), (p: string) => d[p]!);
/** Changes one manifest entry with `edit`, and writes the manifest back. */
function editEntry(d: Dist, name: string, edit: (f: Entry) => void): void {
  const m = manifestOf(d);
  edit(m.files.find((f) => f.name === name)!);
  d["map/manifest.json"] = Buffer.from(JSON.stringify(m));
}
/** Writes a copy's text and gives the manifest its own size and sha256, so only the checks of what it holds can fail. */
function setText(d: Dist, name: string, text: Buffer): void {
  d["map/" + name] = text;
  editEntry(d, name, (f) => Object.assign(f, { bytes: text.length, sha256: sha(text) }));
}
/** Writes a copy that decodes to `bytes`, with every size and sha256 in the manifest its own. */
function setDecoded(d: Dist, name: string, bytes: Uint8Array): void {
  setText(d, name, b64(bytes));
  editEntry(d, name, (f) => Object.assign(f.decoded!, { bytes: bytes.byteLength, sha256: sha(bytes) }));
}

describe("draft:check's map pack checks (draft/pack-check.mjs)", () => {
  it("passes the copies the build writes", () => {
    const d = build();
    expect(Object.keys(d).filter((p) => p.startsWith("map/")).sort()).toEqual(["map/aerial.b64.txt", "map/buildings.b64.txt", "map/manifest.json", "map/storms.json", "map/street.b64.txt"]);
    expect(check(d)).toEqual([]);
    expect(hostProblems(Object.entries(d).map(([path, b]) => ({ path, bytes: b.length })))).toEqual([]);
    for (const p of ["map/street.b64.txt", "map/aerial.b64.txt", "map/buildings.b64.txt"]) expect(ENCODED_COPY.test(p), p).toBe(true);
    for (const p of ["map/storms.json", "map/manifest.json", "map/sub/x.b64.txt", "THIRD_PARTY_NOTICES.txt", "x.b64.txt"]) expect(ENCODED_COPY.test(p), p).toBe(false);
  });

  it("refuses a stale binary copy and the old shell page, through the map checks and the host guard", () => {
    const d = build();
    d["map/buildings.bin"] = src["buildings.bin"]!;
    d["map/street.pack"] = src["street.pack"]!;
    d["_Shell.dc.html"] = Buffer.from("<!doctype html>");
    expect(check(d)).toEqual(["map/buildings.bin: not in the manifest", "map/street.pack: not in the manifest"]);
    const host = hostProblems(Object.entries(d).map(([path, b]) => ({ path, bytes: b.length })));
    expect(host).toEqual([
      "map/buildings.bin: the artifact host does not serve .bin files",
      "map/street.pack: the artifact host does not serve .pack files",
      '_Shell.dc.html: the artifact host reserves top-level names that start with "_"',
    ]);
  });

  it("refuses map files with no manifest, and a manifest entry with no file", () => {
    const d = build();
    const none = { ...d };
    delete none["map/manifest.json"];
    expect(check(none)).toEqual(["street.b64.txt", "aerial.b64.txt", "buildings.b64.txt", "storms.json"].map((n) => `map/${n}: no map/manifest.json lists it`));
    const gone = { ...d };
    delete gone["map/street.b64.txt"];
    expect(check(gone)).toEqual(["map/street.b64.txt: in the manifest, not in the build"]);
    expect(mapProblems(["index.html"], () => Buffer.alloc(0))).toEqual([]);
  });

  it("refuses a copy whose size or sha256 is not the manifest's", () => {
    const d = build();
    const built = d["map/storms.json"]!.length;
    d["map/storms.json"] = Buffer.from('{"stormDay":"2025-07-10"}');
    expect(check(d)).toEqual([`map/storms.json: ${d["map/storms.json"]!.length} bytes, the manifest says ${built}`, "map/storms.json: sha256 does not match the manifest"]);
  });

  it("finds a live map host inside a decoded street tile", () => {
    const d = build();
    setDecoded(d, "street.b64.txt", street(new TextEncoder().encode("\x1a\x15tiles.openfreemap.org")));
    expect(check(d)).toEqual(["map/street.b64.txt (decoded street.pack): names the live map host tiles.openfreemap.org"]);
  });

  it("finds an outside URL or a live host in a decoded JSON entry, also behind JSON escapes", () => {
    const d = build();
    setDecoded(d, "aerial.b64.txt", aerial(dates({ source: "https://example.com/naip" })));
    expect(check(d)).toEqual(["map/aerial.b64.txt (decoded aerial.pack), dates.json: outside URL https://example.com/naip"]);
    // The same address written with JSON escapes: "https:\/\/example.com" reads as https://example.com.
    const escaped = (raw: string) => writePack([["dates.json", new TextEncoder().encode(raw)], ["tiles/14/3/5", photo]]);
    setDecoded(d, "aerial.b64.txt", escaped('{"source":"https:\\/\\/example.com\\/naip"}'));
    expect(check(d)).toEqual(["map/aerial.b64.txt (decoded aerial.pack), dates.json: outside URL https://example.com/naip"]);
    setDecoded(d, "aerial.b64.txt", escaped('{"from":"imagery\\u002egeoplatform\\u002egov"}'));
    expect(check(d)).toEqual(["map/aerial.b64.txt (decoded aerial.pack), dates.json: names the live map host imagery.geoplatform.gov"]);
    expect(LIVE_HOSTS).toContain("imagery.geoplatform.gov");
  });

  it("refuses building points with the wrong magic or a short copy", () => {
    const d = build();
    const bad = new Uint8Array(src["buildings.bin"]!);
    bad.set(new TextEncoder().encode("RTB2"), 0);
    setDecoded(d, "buildings.b64.txt", bad);
    expect(check(d)).toEqual(['map/buildings.b64.txt (decoded buildings.bin): buildings.bin starts with "RTB2", not "RTB1"']);
    // Eight bytes short, with the manifest left as built: the decoded size and sha256 no longer match, nor do the points.
    const e = build();
    const short = src["buildings.bin"]!.subarray(0, src["buildings.bin"]!.length - 8);
    setText(e, "buildings.b64.txt", b64(short));
    expect(check(e)).toEqual([
      `map/buildings.b64.txt: decodes to ${short.length} bytes, the manifest says ${short.length + 8}`,
      "map/buildings.b64.txt: the decoded sha256 does not match the manifest",
      "map/buildings.b64.txt (decoded buildings.bin): buildings.bin says 3 points (32 bytes) but has 24 bytes",
    ]);
    // A whole file with fewer points than the manifest's count.
    const f = build();
    setDecoded(f, "buildings.b64.txt", new Uint8Array(encodeBuildings(points.slice(0, 2))));
    expect(check(f)).toEqual(["map/buildings.b64.txt: 2 building points decoded, the manifest says 3"]);
  });

  it("refuses base64 wrapped onto lines, or text that is not base64", () => {
    const d = build();
    const text = d["map/street.b64.txt"]!.toString("latin1");
    setText(d, "street.b64.txt", Buffer.from(text.replace(/.{76}/g, "$&\n"), "latin1"));
    expect(check(d)).toEqual(["map/street.b64.txt: not standard base64 on one line"]);
    setText(d, "street.b64.txt", Buffer.from("https://tiles.openfreemap.org/planet"));
    expect(check(d)).toEqual(["map/street.b64.txt: not standard base64 on one line"]);
    setText(d, "street.b64.txt", Buffer.from(text.slice(0, -1)));
    expect(check(d)).toEqual(["map/street.b64.txt: not standard base64 on one line"]);
  });

  it("refuses a copy whose decoded sha256 or decoded block is not in the manifest", () => {
    const d = build();
    editEntry(d, "aerial.b64.txt", (f) => (f.decoded!.sha256 = "0".repeat(64)));
    expect(check(d)).toEqual(["map/aerial.b64.txt: the decoded sha256 does not match the manifest"]);
    const e = build();
    editEntry(e, "aerial.b64.txt", (f) => delete f.decoded);
    expect(check(e)).toEqual(["map/aerial.b64.txt: the manifest gives no decoded bytes for it"]);
    const g = build();
    editEntry(g, "street.b64.txt", (f) => delete f.encoding);
    expect(check(g)).toEqual(["map/street.b64.txt: the manifest gives no decoded bytes for it"]);
  });

  it("refuses a decoded pack that does not read, or holds another entry count than the manifest's", () => {
    const d = build();
    setDecoded(d, "street.b64.txt", new Uint8Array([200, 0, 0, 0, 1, 2]));
    expect(check(d)).toEqual(["map/street.b64.txt (decoded street.pack): the pack's index says 200 bytes, but only 2 follow"]);
    const e = build();
    setDecoded(e, "street.b64.txt", writePack([["tiles/14/3/5", tile]]));
    expect(check(e)).toEqual(["map/street.b64.txt: the decoded pack holds 1 entries, the manifest says 2"]);
    const f = build();
    editEntry(f, "street.b64.txt", (x) => (x.decoded!.name = "street.zip"));
    expect(check(f)).toEqual(["map/street.b64.txt: decodes to street.zip, a format draft:check does not know"]);
  });

  it("checks one copy on its own (packProblems)", () => {
    const d = build();
    const f = manifestOf(d).files.find((x) => x.name === "aerial.b64.txt")!;
    expect(packProblems(f, d["map/aerial.b64.txt"]!)).toEqual([]);
    expect(packProblems(f, Buffer.from("x"))).toEqual(["map/aerial.b64.txt: not standard base64 on one line"]);
  });
});

// The job pins (Carson, 2026-11-29, decision register part G): jobs.json, when the manifest lists it, must read, and the
// geocoders the pack's job step asks are live hosts no copied file may name.
describe("draft:check's job pins (jobs.json)", () => {
  const job = (x: Record<string, unknown> = {}) => ({ id: "P-9001", step: "quote", at: [-96.7, 43.5], approximate: false, building: 1, how: "census", matched: "1 SYNTHETIC ST", snapM: 4.2, note: null, ...x });
  /** A build with a jobs.json copy (the build copies it as it copies every JSON file the manifest lists). */
  function withJobs(file: unknown): Dist {
    const text = Buffer.from(JSON.stringify(file));
    const s: Record<string, Buffer> = { ...src, "jobs.json": text };
    const m = { ...sourceManifest, files: [...sourceManifest.files, { name: "jobs.json", bytes: text.length, sha256: sha(text) }] };
    const out = copyPacks(m, (n) => s[n] ?? null);
    const dist: Dist = { "index.html": Buffer.from("<!doctype html>") };
    for (const c of out.copies) dist["map/" + c.name] = Buffer.from(c.data);
    dist["map/manifest.json"] = Buffer.from(out.manifest);
    return dist;
  }

  it("passes a jobs.json whose rows read, against the copied index's point count", () => {
    expect(check(withJobs({ jobs: [job(), job({ id: "P-9002", step: "lost-dead", approximate: true, how: "side", building: 2, matched: null, snapM: null, note: "a building in the south of the city, chosen by the job number" })], notPinned: [] }))).toEqual([]);
  });

  it("refuses a row with no P-number, step, point or way of placing, a building the index does not hold, and an exact pin with no address match", () => {
    const d = withJobs({ jobs: [job({ id: "X-1" }), job({ id: "P-9003", step: "pending" }), job({ id: "P-9004", at: [1] }), job({ id: "P-9005", building: 3 }), job({ id: "P-9006", how: "side" }), job({ id: "P-9006" })] });
    expect(check(d)).toEqual([
      'map/jobs.json job 1: the id "X-1" is not a P-number',
      'map/jobs.json job 2: the step "pending" is not one of the twelve',
      "map/jobs.json job 3: no point",
      "map/jobs.json job 4: the building 3 is not in the index",
      "map/jobs.json job 5: an exact pin must come from an address match",
      "map/jobs.json job 5: a matched address on a spot no geocoder matched",
      "map/jobs.json job 6: P-9006 appears twice",
    ]);
    expect(check(withJobs({ pins: [] }))).toEqual(["map/jobs.json: no jobs list"]);
  });

  // Code review 1 (2026-11-29): a refused Census answer, a stranger's real address, was written in "near" and copied.
  it("refuses a row that keeps its query or a refused geocoder answer", () => {
    const d = withJobs({ jobs: [job({ near: "Census's nearest match, 1 SYNTHETIC AVE, SIOUX FALLS, SD, 57100, is another street line" }), job({ id: "P-9002", query: "1 Synthetic St, Sioux Falls, SD" })] });
    expect(check(d)).toEqual(['map/jobs.json job 1: carries "near", not a job field (no query or refused match is kept)', 'map/jobs.json job 2: carries "query", not a job field (no query or refused match is kept)']);
  });

  it("names the two geocoders as live hosts, so no copied file may name them", () => {
    expect(LIVE_HOSTS).toEqual(expect.arrayContaining(["geocoding.geo.census.gov", "nominatim.openstreetmap.org"]));
    const d = withJobs({ jobs: [job()], geocoders: { census: "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress" } });
    // The build leaves the address out of its copy.
    expect(d["map/jobs.json"]!.toString("utf8")).not.toContain("geocoding.geo.census.gov");
    expect(check(d)).toEqual([]);
  });
});
