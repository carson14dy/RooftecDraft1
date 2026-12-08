// The map packs' part of draft:check (draft/check-static.mjs; map toolbar 2026-11-28, base64 copies 2026-11-29), kept
// apart so the unit tests run it on synthetic copies (tests/unit/draft-pack-check.test.ts). Plain Node: it imports
// app/map/pack.ts and draft/artifact-host.ts, which Node loads with its type stripping. Every function returns its
// problems as one line each (none means the files pass).
import { createHash } from "node:crypto";

import { decodeBuildings, jobsProblems, readPack } from "../app/map/pack.ts";
import { hostLimit } from "./artifact-host.ts";

// The live map's own hosts and the pack's sources: none may appear anywhere in the build but the notices (which name
// sources as text). The pack's sources are here too, so a pack run that records the hosts it fetched from (draft-pack's
// run.hosts) can never reach the build through a copied file.
// The two geocoders the pack's job step asks (2026-11-29) are here too: the draft never asks them, and no copied file
// may name them.
export const LIVE_HOSTS = ["tiles.openfreemap.org", "imagery.geoplatform.gov", "api.weather.gov", "services2.arcgis.com", "spc.noaa.gov", "noaa-mrms-pds.s3.amazonaws.com", "geocoding.geo.census.gov", "nominatim.openstreetmap.org"];
export const OUTSIDE_URL = /https?:\/\/[^\s"'`)<>\\]+/g;
/**
 * A binary pack file as the build writes it: base64 text directly in map/ (draft/map-assets.ts). Its text can hold no
 * address (the base64 alphabet has no ":" or "."), so draft:check scans its decoded bytes (packProblems), not the text.
 */
export const ENCODED_COPY = /^map\/[^/]+\.b64\.txt$/;
const BASE64_LINE = /^[A-Za-z0-9+/]*={0,2}$/;
const sha = (b) => createHash("sha256").update(b).digest("hex");

/**
 * The map folder of a build (map/, beside the pages): every file exactly as the copied manifest lists it (present,
 * its size and sha256, within the artifact host's limit for its type), each base64 copy decoded and checked
 * (packProblems), and no file in map/ that the manifest does not list (or any file there when there is no manifest).
 * @param {string[]} paths every built file's published path: relative to the build folder, with "/" separators
 * @param {(path: string) => Buffer} read the bytes of a built file, by its published path
 * @returns {string[]}
 */
export function mapProblems(paths, read) {
  const out = [];
  const inMap = paths.filter((p) => p.startsWith("map/"));
  if (!paths.includes("map/manifest.json")) {
    for (const p of inMap) out.push(`${p}: no map/manifest.json lists it`);
    return out;
  }
  let manifest;
  try {
    manifest = JSON.parse(read("map/manifest.json").toString("utf8"));
  } catch (e) {
    return [`map/manifest.json: not JSON (${String(e?.message ?? e).slice(0, 120)})`];
  }
  const files = Array.isArray(manifest?.files) ? manifest.files : [];
  if (!files.length) out.push("map/manifest.json: lists no files");
  for (const f of files) {
    const at = `map/${f.name}`;
    if (!paths.includes(at)) {
      out.push(`${at}: in the manifest, not in the build`);
      continue;
    }
    const b = read(at);
    if (b.length !== f.bytes) out.push(`${at}: ${b.length} bytes, the manifest says ${f.bytes}`);
    if (sha(b) !== f.sha256) out.push(`${at}: sha256 does not match the manifest`);
    if (b.length > hostLimit(f.name)) out.push(`${at}: over the artifact host's ${hostLimit(f.name) / 1_000_000} MB limit for its type`);
    if (ENCODED_COPY.test(at)) out.push(...packProblems(f, b));
  }
  for (const p of inMap) {
    const n = p.slice("map/".length);
    if (n !== "manifest.json" && !files.some((x) => x.name === n)) out.push(`${p}: not in the manifest`);
  }
  out.push(...gridProblems(manifest, paths, read));
  out.push(...jobFileProblems(files, paths, read));
  return out;
}

/**
 * The job pins (jobs.json, Carson's part G of 2026-11-29), when the manifest lists them: the file reads, every job has
 * a P-number, one of the twelve steps, a point, an approximate flag and a known way it was placed, an exact pin comes
 * from an address match, and each building id is a point of the copied index.
 */
function jobFileProblems(files, paths, read) {
  const f = files.find((x) => x?.name === "jobs.json");
  if (!f || !paths.includes("map/jobs.json")) return [];
  let x;
  try {
    x = JSON.parse(read("map/jobs.json").toString("utf8"));
  } catch (e) {
    return [`map/jobs.json: not JSON (${String(e?.message ?? e).slice(0, 120)})`];
  }
  const b = files.find((y) => y?.decoded?.name === "buildings.bin" || y?.name === "buildings.bin");
  const count = typeof b?.counts?.points === "number" ? b.counts.points : undefined;
  return jobsProblems(x, count).map((p) => `map/${p}`);
}

const FRAME = ["west", "north", "nx", "ny", "dlon", "dlat"];

/**
 * Several storm days' radar is merged cell by cell and never resampled (S2): every packed day's grid must line up with
 * the default day's (the same corner, size and cell). A grid that does not read is left to the page, which reads it as
 * "no radar estimate stored".
 */
function gridProblems(manifest, paths, read) {
  const days = Array.isArray(manifest?.stormDays) ? manifest.stormDays.filter((d) => d && typeof d === "object") : [];
  const frameOf = (name) => {
    if (typeof name !== "string" || !paths.includes(`map/${name}`)) return null;
    try {
      const g = JSON.parse(read(`map/${name}`).toString("utf8"));
      return FRAME.every((k) => typeof g?.[k] === "number" && Number.isFinite(g[k])) ? FRAME.map((k) => g[k]) : null;
    } catch {
      return null;
    }
  };
  const def = days.find((d) => d.default === true) ?? { radar: "radar.json" };
  const base = frameOf(def.radar);
  if (!base) return [];
  const out = [];
  for (const d of days) {
    if (d === def || d.radar === def.radar) continue;
    const g = frameOf(d.radar);
    if (g && g.some((v, i) => Math.abs(v - base[i]) > 1e-9)) out.push(`map/${d.radar}: its radar grid does not line up with ${def.radar}'s (several days are never resampled)`);
  }
  return out;
}

/**
 * A binary pack file the build writes as base64 text (map/*.b64.txt: draft/map-assets.ts): the text is standard base64
 * with no line breaks, and its decoded bytes pass the checks the binary copy had: the manifest's decoded size and
 * sha256, no live map host, and the format (a pack's index reads, with the manifest's entry count and every JSON entry
 * free of outside URLs and live hosts, read as written and with its escapes resolved; the building points start "RTB1"
 * and hold the manifest's point count).
 * @param {{ name: string, encoding?: string, decoded?: { name: string, bytes: number, sha256: string }, counts?: Record<string, unknown> }} f the file's manifest entry
 * @param {Buffer} b the file's bytes as built
 * @returns {string[]}
 */
export function packProblems(f, b) {
  const at = `map/${f.name}`;
  const text = b.toString("latin1");
  if (!BASE64_LINE.test(text) || text.length % 4 !== 0) return [`${at}: not standard base64 on one line`];
  if (!f.decoded || f.encoding !== "base64") return [`${at}: the manifest gives no decoded bytes for it`];
  const out = [];
  const d = Buffer.from(text, "base64");
  const of = `${at} (decoded ${f.decoded.name})`;
  if (d.length !== f.decoded.bytes) out.push(`${at}: decodes to ${d.length} bytes, the manifest says ${f.decoded.bytes}`);
  if (sha(d) !== f.decoded.sha256) out.push(`${at}: the decoded sha256 does not match the manifest`);
  const bin = d.toString("latin1");
  for (const host of LIVE_HOSTS) if (bin.includes(host)) out.push(`${of}: names the live map host ${host}`);
  const ab = d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);
  try {
    if (f.decoded.name.endsWith(".pack")) {
      const pack = readPack(ab);
      if (!pack.size) out.push(`${at}: the decoded pack holds no entries`);
      if (typeof f.counts?.entries === "number" && pack.size !== f.counts.entries) out.push(`${at}: the decoded pack holds ${pack.size} entries, the manifest says ${f.counts.entries}`);
      for (const k of pack.keys().filter((k) => k.endsWith(".json"))) {
        const s = new TextDecoder("utf-8", { fatal: true }).decode(pack.get(k));
        // The entry as written and as its JSON reads (escapes such as \/ or . resolved).
        const forms = [s, JSON.stringify(JSON.parse(s))];
        for (const v of new Set(forms.flatMap((x) => [...x.matchAll(OUTSIDE_URL)].map((m) => m[0])))) out.push(`${of}, ${k}: outside URL ${v.slice(0, 80)}`);
        for (const host of LIVE_HOSTS) if (!bin.includes(host) && forms[1].includes(host)) out.push(`${of}, ${k}: names the live map host ${host}`);
      }
    } else if (f.decoded.name === "buildings.bin") {
      const pts = decodeBuildings(ab);
      if (!pts.count) out.push(`${at}: the decoded building points hold none`);
      if (typeof f.counts?.points === "number" && pts.count !== f.counts.points) out.push(`${at}: ${pts.count} building points decoded, the manifest says ${f.counts.points}`);
    } else out.push(`${at}: decodes to ${f.decoded.name}, a format draft:check does not know`);
  } catch (e) {
    out.push(`${of}: ${String(e?.message ?? e).slice(0, 160)}`);
  }
  return out;
}
