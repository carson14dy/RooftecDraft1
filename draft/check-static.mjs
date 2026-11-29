// draft:check (SPEC 6.4 lock 3 and 6.5).
//   node draft/check-static.mjs          checks .draft-dist: every board page present, every reference relative,
//                                        no outside request, fonts and logo as files; the artifact host's contract
//                                        (draft/artifact-host.ts: only the types it serves, no top-level "_" name,
//                                        its size and file-count limits); with the map packs (map toolbar), the packs
//                                        against their manifest, decoded from their base64 copies
//                                        (draft/pack-check.mjs), the MapLibre worker beside its chunk, the credits
//                                        page and the data notices.
//   node draft/check-static.mjs --prod   checks the production build (build/): no draft page, no design logic,
//                                        no sample name. Run after `npm run build`.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { creditsPage, DRAFT_CREDITS } from "../app/map/credits.ts";
import { hostProblems, pageFile } from "./artifact-host.ts";
import { ENCODED_COPY, LIVE_HOSTS, mapProblems, OUTSIDE_URL } from "./pack-check.mjs";

const repo = fileURLToPath(new URL("..", import.meta.url));
const fail = [];

// 2026-11-28 (session choice, map toolbar; docs/plan/map-toolbar-spec.md §11.7): the library strings that stay in the
// draft build's code, read from a real build. None is ever fetched: MapLibre's are a placeholder base, its own site in
// the default attribution option (the draft builds its own control without it), an error message's help page and a
// code comment's issue and licence; terra-draw's is the default image of its marker mode, which the map toolbar never
// uses (note pins use the point mode). Each is matched exactly (written here without its scheme), with its count per file.
const LIB_STRINGS = [
  { file: /^assets\/maplibre-gl-[\w-]+\.js$/, url: "maplibre.org/", n: 2 },
  { file: /^assets\/maplibre-gl-[\w-]+\.js$/, url: "maplibre.invalid/", n: 1 },
  { file: /^assets\/maplibre-gl-[\w-]+\.js$/, url: "wiki.openstreetmap.org/wiki/This_map_requires_WebGL", n: 1 },
  { file: /^assets\/maplibre-gl-[\w-]+\.js$/, url: "github.com/mapbox/mapbox-gl-js/issues/2907", n: 1 },
  { file: /^assets\/maplibre-gl-worker\.mjs$/, url: "github.com/mapbox/mapbox-gl-js/issues/2907", n: 1 },
  { file: /^assets\/maplibre-gl-worker\.mjs$/, url: "github.com/maplibre/maplibre-gl-js/blob/v6.16.0/LICENSE.txt", n: 1 },
  { file: /^assets\/terra-draw\.modern-[\w-]+\.js$/, url: "raw.githubusercontent.com/JamesLMilner/terra-draw/refs/heads/main/assets/markers/marker-blue.png", n: 1 },
];
// The live map's own hosts and the pack's sources (LIVE_HOSTS) and the outside-URL pattern live in draft/pack-check.mjs,
// with the map packs' checks.
const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));

if (process.argv.includes("--prod")) {
  const SENTINELS = ["Lindgren", "P-1039", "Larkspur", "DCLogic", "rooftec.story.v1", "__draft", "sc-host", "dc-file", ".dc.html", "rooftec.sample", "data-dc-mounted"];
  const dirs = ["build/client", "build/server"].map((d) => join(repo, d));
  for (const d of dirs) if (!existsSync(d)) fail.push(`missing ${relative(repo, d)}: run npm run build first`);
  let n = 0;
  for (const f of dirs.filter(existsSync).flatMap(walk)) {
    n++;
    const s = readFileSync(f, "latin1");
    for (const w of SENTINELS) if (s.includes(w)) fail.push(`${relative(repo, f)} contains "${w}"`);
  }
  report(`production build: ${n} files scanned for ${SENTINELS.length} sentinels`);
} else {
  const dist = join(repo, ".draft-dist");
  if (!existsSync(dist)) {
    fail.push("missing .draft-dist: run npm run draft:build");
    report("draft build");
  }
  const files = walk(dist);
  const gen = readdirSync(join(repo, "app/ui/generated")).filter((f) => f.endsWith(".tsx")).map((f) => f.slice(0, -4));
  for (const b of ["index", ...gen]) if (!existsSync(join(dist, b === "index" ? "index.html" : pageFile(b)))) fail.push(`missing page ${b}${b === "index" ? "" : ` (${pageFile(b)})`}`);
  const relOf = (f) => relative(dist, f).replace(/\\/g, "/");
  // The artifact host's contract (2026-11-29): every built file of a type it serves, no top-level "_" name, each file
  // within 16 MB (text) or 15 MB (other), and at most 255 files and 64 MB in all.
  fail.push(...hostProblems(files.map((f) => ({ path: relOf(f), bytes: statSync(f).size }))));
  let total = 0;
  const kinds = {};
  const libSeen = new Map();
  for (const f of files) {
    const size = statSync(f).size;
    total += size;
    const ext = f.split(".").pop();
    kinds[ext] = (kinds[ext] ?? 0) + 1;
    const rel = relOf(f);
    // A map pack's base64 copy (map/*.b64.txt) is not scanned as text: base64 can hold no address. mapProblems below
    // refuses one that is not base64 or not in the manifest, and scans its decoded bytes.
    if (ENCODED_COPY.test(rel)) continue;
    if (rel !== "THIRD_PARTY_NOTICES.txt") {
      const bin = readFileSync(f, "latin1");
      for (const host of LIVE_HOSTS) if (bin.includes(host)) fail.push(`${rel}: names the live map host ${host}`);
    }
    // The outside-URL scan reads the code, the pages, every JSON file (map/*.json among them) and any other file in map/.
    if (!/\.(html|css|m?js|json)$/.test(f) && !rel.startsWith("map/")) continue;
    const s = readFileSync(f, "utf8");
    if (f.endsWith(".html")) {
      for (const m of s.matchAll(/\s(?:src|href)="([^"]*)"/g)) {
        const v = m[1];
        if (v.startsWith("#") || v === "data:,") continue;
        if (/^(\/|[a-z][a-z0-9+.-]*:)/i.test(v)) fail.push(`${rel}: not relative: ${v}`);
      }
    }
    if (f.endsWith(".css")) {
      for (const m of s.matchAll(/url\(\s*['"]?([^'")]+)/g)) {
        const v = m[1];
        if (v.startsWith("data:") || v.startsWith("#")) continue;
        if (/^(\/|[a-z][a-z0-9+.-]*:)/i.test(v)) fail.push(`${rel}: url() not relative: ${v}`);
      }
      if (/@import\s/.test(s)) fail.push(`${rel}: @import`);
    }
    for (const m of s.matchAll(OUTSIDE_URL)) {
      const v = m[0];
      if (/^http:\/\/www\.w3\.org\//.test(v) || /^https:\/\/rooftecstudio\.com/.test(v) || /^https?:\/\/(react\.dev|reactjs\.org)\//.test(v)) continue;
      const bare = v.replace(/^https:\/\//, "");
      const lib = LIB_STRINGS.find((l) => l.file.test(rel) && l.url === bare && /^https:\/\//.test(v));
      if (lib) {
        const k = rel + " " + lib.url;
        libSeen.set(k, (libSeen.get(k) ?? 0) + 1);
        continue;
      }
      fail.push(`${rel}: outside URL ${v.slice(0, 80)}`);
    }
    if (/fonts\.googleapis|fonts\.gstatic|cdn\./.test(s)) fail.push(`${rel}: names a font host or CDN`);
    if (/support\.js|_blob\//.test(s)) fail.push(`${rel}: refers to the design tool's runtime`);
  }
  for (const [k, n] of libSeen) {
    const l = LIB_STRINGS.find((x) => x.file.test(k.split(" ")[0]) && x.url === k.split(" ")[1]);
    if (l && n !== l.n) fail.push(`${k}: ${n} times, the dated allow list says ${l.n}`);
  }
  // The map packs (map toolbar): present exactly as the copied manifest lists them, each base64 copy decoded and
  // checked (draft/pack-check.mjs), the worker beside the MapLibre chunk, the credits page with every credit line, and
  // the data and font notices.
  fail.push(...mapProblems(files.map(relOf), (p) => readFileSync(join(dist, p))));
  const mapManifest = join(dist, "map/manifest.json");
  const packs = existsSync(mapManifest) ? JSON.parse(readFileSync(mapManifest, "utf8")) : null;
  if (packs) {
    const chunk = files.find((f) => f.endsWith(".js") && readFileSync(f, "utf8").includes("maplibre-gl-worker.mjs"));
    if (!chunk) fail.push("no chunk loads maplibre-gl-worker.mjs");
    else if (!existsSync(join(dirname(chunk), "maplibre-gl-worker.mjs"))) fail.push(`${relative(dist, chunk)}: no maplibre-gl-worker.mjs beside it`);
    const credits = existsSync(join(dist, "map-credits.html")) ? readFileSync(join(dist, "map-credits.html"), "utf8") : "";
    if (!credits) fail.push("missing map-credits.html: the credits page the map's Full credits link opens");
    const items = [...credits.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    const want = [...creditsPage(DRAFT_CREDITS).map((r) => r.text), ...packs.files.flatMap((f) => (f.credit_lines ? Object.values(f.credit_lines) : f.credit_line ? [f.credit_line] : []))];
    for (const line of new Set(want)) if (!items.includes(line)) fail.push(`map-credits.html does not list the credit line "${line}"`);
    if (!/href="\.\/Maps\.dc\.html"/.test(credits)) fail.push("map-credits.html has no link back to ./Maps.dc.html");
  }
  // Third-party notices (draft/notices.ts): present, linked from the index, naming every bundled package that
  // left a mark in the folder, with its licence text, and carrying the repository's notices unchanged.
  const noticesPath = join(dist, "THIRD_PARTY_NOTICES.txt");
  if (!existsSync(noticesPath)) fail.push("missing THIRD_PARTY_NOTICES.txt: the notices for the bundled code and fonts");
  else {
    const n = readFileSync(noticesPath, "utf8");
    const repoNotices = readFileSync(join(repo, "THIRD_PARTY_NOTICES.md"), "utf8");
    if (!n.endsWith(repoNotices)) fail.push("THIRD_PARTY_NOTICES.txt does not end with the current THIRD_PARTY_NOTICES.md: run npm run draft:build");
    const fonts = new Set(files.map((f) => /(ibm-plex-sans|ibm-plex-mono|plus-jakarta-sans)-[^/]*\.woff2$/.exec(f)?.[1]).filter(Boolean));
    const js = files.filter((f) => f.endsWith(".js")).map((f) => readFileSync(f, "utf8")).join("\n");
    // A string each package leaves in minified code: React's element tag, react-dom's fiber key, the scheduler's
    // entry point, and motion's value class name.
    const MARKS = { react: "react.transitional.element", "react-dom": "__reactFiber$", scheduler: "unstable_scheduleCallback", motion: "MotionValue", "maplibre-gl": "maplibregl-ctrl", "terra-draw": "Terra Draw is not enabled", "terra-draw-maplibre-gl-adapter": "TerraDrawMapLibreGLAdapter" };
    const need = [...[...fonts].map((f) => "@fontsource/" + f), ...Object.keys(MARKS).filter((p) => js.includes(MARKS[p]))];
    for (const p of need) {
      const head = new RegExp(`^={78}\\n${p.replace(/[/.]/g, "\\$&")} \\S+ \\([^)]+\\)\\n={78}\\n\\n\\S`, "m");
      if (!head.test(n)) fail.push(`THIRD_PARTY_NOTICES.txt: no licence text for bundled ${p}`);
    }
    if (fonts.size && !/SIL OPEN FONT LICENSE/.test(n)) fail.push("THIRD_PARTY_NOTICES.txt: no SIL Open Font License text");
    if (!/MIT License/.test(n)) fail.push("THIRD_PARTY_NOTICES.txt: no MIT License text");
    if (packs) {
      const part = n.indexOf("PART 2: DATA AND FONTS IN THE MAP PACKS"), repoPart = n.lastIndexOf("THIRD_PARTY_NOTICES.md\n");
      if (part < 0) fail.push("THIRD_PARTY_NOTICES.txt: no part for the data and fonts in the map packs");
      else for (const f of packs.files) if (!n.slice(part).includes(f.name)) fail.push(`THIRD_PARTY_NOTICES.txt: the data part does not name map/${f.name}`);
      if (part >= 0 && repoPart >= 0 && part > repoPart) fail.push("THIRD_PARTY_NOTICES.txt: the data part comes after the repository's notices");
    }
  }
  const indexHtml = existsSync(join(dist, "index.html")) ? readFileSync(join(dist, "index.html"), "utf8") : "";
  if (!/href="\.\/THIRD_PARTY_NOTICES\.txt"/.test(indexHtml)) fail.push("index.html does not link to ./THIRD_PARTY_NOTICES.txt");
  if (!files.some((f) => /\.woff2$/.test(f))) fail.push("no font files in assets");
  if (!files.some((f) => /\.png$/.test(f))) fail.push("no logo file in assets");
  // Decimal megabytes, as the artifact host's limits are read (draft/artifact-host.ts).
  report(`draft build: ${files.length} files, ${(total / 1_000_000).toFixed(2)} MB, ${JSON.stringify(kinds)}`);
}

function report(what) {
  if (fail.length) {
    console.error(`draft:check FAILED (${what})`);
    for (const f of fail.slice(0, 60)) console.error("  " + f);
    if (fail.length > 60) console.error(`  ... and ${fail.length - 60} more`);
    process.exit(1);
  }
  console.log(`draft:check passed (${what})`);
  process.exit(0);
}
