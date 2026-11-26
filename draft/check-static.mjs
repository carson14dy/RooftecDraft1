// draft:check (SPEC 6.4 lock 3 and 6.5).
//   node draft/check-static.mjs          checks .draft-dist: every board page present, every reference relative,
//                                        no outside request, fonts and logo as files, size and file-count limits.
//   node draft/check-static.mjs --prod   checks the production build (build/): no draft page, no design logic,
//                                        no sample name. Run after `npm run build`.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const fail = [];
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
  for (const b of ["index", ...gen]) if (!existsSync(join(dist, b === "index" ? "index.html" : b + ".dc.html"))) fail.push(`missing page ${b}`);
  let total = 0;
  const kinds = {};
  for (const f of files) {
    const size = statSync(f).size;
    total += size;
    const ext = f.split(".").pop();
    kinds[ext] = (kinds[ext] ?? 0) + 1;
    if (size > 16 * 1024 * 1024) fail.push(`${relative(dist, f)} is over 16 MB`);
    if (!/\.(html|css|js)$/.test(f)) continue;
    const s = readFileSync(f, "utf8");
    const rel = relative(dist, f);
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
    for (const m of s.matchAll(/https?:\/\/[^\s"'`)<>\\]+/g)) {
      const v = m[0];
      if (/^http:\/\/www\.w3\.org\//.test(v) || /^https:\/\/rooftecstudio\.com/.test(v) || /^https?:\/\/(react\.dev|reactjs\.org)\//.test(v)) continue;
      fail.push(`${rel}: outside URL ${v.slice(0, 80)}`);
    }
    if (/fonts\.googleapis|fonts\.gstatic|cdn\./.test(s)) fail.push(`${rel}: names a font host or CDN`);
    if (/support\.js|_blob\//.test(s)) fail.push(`${rel}: refers to the design tool's runtime`);
  }
  if (!files.some((f) => /\.woff2$/.test(f))) fail.push("no font files in assets");
  if (!files.some((f) => /\.png$/.test(f))) fail.push("no logo file in assets");
  if (total > 64 * 1024 * 1024) fail.push(`folder is ${total} bytes, over 64 MB`);
  if (files.length > 255) fail.push(`folder has ${files.length} files, over 255`);
  report(`draft build: ${files.length} files, ${(total / 1048576).toFixed(2)} MB, ${JSON.stringify(kinds)}`);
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
