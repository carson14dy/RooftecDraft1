// Notices for the draft build: a Vite plugin that writes THIRD_PARTY_NOTICES.txt into .draft-dist, beside the
// pages, so the published folder carries the licence and copyright notices of the code and fonts bundled into it.
// The file holds, in order: the packages this build bundles (found from the bundle's own modules and assets), each
// one's own licence file as shipped in node_modules, then (with the map packs, map toolbar 2026-11-28) the data and
// fonts in the packs, then the repository's THIRD_PARTY_NOTICES.md unchanged, last.
// The build fails when a bundled package has no licence file or is missing from THIRD_PARTY_NOTICES.md (that file
// lists the production packages; a package outside it means the list is stale or a development package was bundled).
// draft/check-static.mjs checks the written file.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

import { copyName } from "./map-assets.js";

export const NOTICES_FILE = "THIRD_PARTY_NOTICES.txt";

const repo = fileURLToPath(new URL("..", import.meta.url));
const nm = join(repo, "node_modules");

// "…/node_modules/@scope/name/…" or "…/node_modules/name/…" -> the package name (the last node_modules wins).
export function packageOf(id: string): string | null {
  const p = id.replace(/\\/g, "/").split("?")[0] ?? "";
  const i = p.lastIndexOf("/node_modules/");
  if (i < 0) return null;
  const [a = "", b = ""] = p.slice(i + 14).split("/");
  return a.startsWith("@") ? `${a}/${b}` : a || null;
}

function licenceText(dir: string, name: string): string | null {
  const f = readdirSync(dir).find((n) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(n));
  if (f) return readFileSync(join(dir, f), "utf8").trim();
  // A package that ships no licence file: the text read from its own repository, kept in licenses/ (licenses/README.md).
  const supplied = join(repo, "licenses", name.replace("/", "__") + ".txt");
  return existsSync(supplied) ? readFileSync(supplied, "utf8").trim() : null;
}

/** The pack manifest written by scripts/draft-pack.mjs, when this build carries map packs (map toolbar, 2026-11-28). */
export const PACK_MANIFEST = join(repo, ".draft-pack/map/manifest.json");
export const DATA_NOTICES_HEADING = "PART 2: DATA AND FONTS IN THE MAP PACKS";

/**
 * What an encoded map file holds, as draft/map-assets.ts packCopy makes it: a .pack's copy rewrites only a JSON entry
 * that names an outside source address and keeps every other entry's bytes; any other binary file is copied unchanged.
 */
export function storedAs(name: string): string {
  return name.endsWith(".pack")
    ? `the base64 text of ${name} as the build copies it: a JSON entry that names an outside source address is written without it, and every other entry is unchanged`
    : `the base64 text of ${name}, unchanged`;
}

/**
 * The data and font notices of the map packs (docs/plan/map-toolbar-spec.md §8.3), as plain facts from each packed
 * file's licence and credit line in the manifest, under the file's name in the build (a binary pack file is written as
 * base64 text, map/<name>.b64.txt: draft/map-assets.ts). Placed before the repository's notices, so the file still
 * ends with THIRD_PARTY_NOTICES.md unchanged (draft/check-static.mjs). Empty when the build carries no packs.
 */
export function dataNotices(): string[] {
  if (!existsSync(PACK_MANIFEST)) return [];
  const m = JSON.parse(readFileSync(PACK_MANIFEST, "utf8")) as { files: Array<{ name: string; kind?: string; licence?: string; credit_line?: string }> };
  const rows = m.files.flatMap((f) => [
    `${copyName(f.name)}${f.kind ? ` (${f.kind})` : ""}`,
    ...(copyName(f.name) !== f.name ? [`  Stored as: ${storedAs(f.name)}`] : []),
    ...(f.licence ? [`  Licence: ${f.licence}`] : []),
    ...(f.credit_line ? [`  Credit: ${f.credit_line}`] : []),
    "",
  ]);
  return [
    `${"=".repeat(78)}`,
    DATA_NOTICES_HEADING,
    `${"=".repeat(78)}`,
    "",
    "The Maps page reads packed copies of public map data and fonts from map/. Each file's licence and credit, as the",
    "pack records them. The credit lines also show inside the map and on map-credits.html.",
    "",
    ...rows,
  ];
}

export function notices(): Plugin {
  return {
    name: "rooftec-draft-notices",
    apply: "build",
    generateBundle(_opts, bundle) {
      const names = new Set<string>();
      for (const id of this.getModuleIds()) {
        const n = packageOf(id);
        if (n) names.add(n);
      }
      // Fonts and images reached through CSS url() are assets, not modules: read their source paths.
      for (const out of Object.values(bundle)) {
        if (out.type !== "asset") continue;
        for (const src of [...(out.originalFileNames ?? []), ...(out.names ?? [])]) {
          const n = packageOf(src);
          if (n) names.add(n);
        }
      }
      const repoNotices = readFileSync(join(repo, "THIRD_PARTY_NOTICES.md"), "utf8");
      const rows: string[] = [];
      const texts: string[] = [];
      const missing: string[] = [];
      for (const name of [...names].sort()) {
        const dir = join(nm, name);
        if (!existsSync(join(dir, "package.json"))) {
          missing.push(`${name}: not found in node_modules`);
          continue;
        }
        const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as { version: string; license?: string | { type?: string } };
        const lic = typeof pkg.license === "string" ? pkg.license : (pkg.license?.type ?? "unknown");
        if (!repoNotices.includes(`| ${name} | ${pkg.version} |`)) missing.push(`${name} ${pkg.version}: not in THIRD_PARTY_NOTICES.md (run npm run licenses)`);
        const text = licenceText(dir, name);
        if (!text) missing.push(`${name}: no licence file in its package`);
        rows.push(`  ${name} ${pkg.version} (${lic})`);
        texts.push(`${"=".repeat(78)}\n${name} ${pkg.version} (${lic})\n${"=".repeat(78)}\n\n${text ?? ""}\n`);
      }
      if (!names.size) missing.push("no bundled package found: the notices plugin could not read the bundle");
      if (missing.length) this.error("draft notices:\n  " + missing.join("\n  "));
      const data = dataNotices();
      const body = [
        "Third-party notices: Rooftec draft screens",
        "",
        "These pages bundle open-source code and fonts. Their licence and copyright notices follow.",
        "",
        `Bundled into this build (${rows.length} packages):`,
        ...rows,
        "",
        data.length
          ? "Part 1 gives each bundled package's own licence file. Part 2 lists the data and fonts in the map packs (map/)."
          : "Part 1 gives each bundled package's own licence file. Part 2 is the repository's full list of",
        data.length ? "Part 3 is the repository's full list of third-party notices (THIRD_PARTY_NOTICES.md), unchanged." : "third-party notices (THIRD_PARTY_NOTICES.md), unchanged.",
        "",
        "PART 1: LICENCES OF THE BUNDLED PACKAGES",
        "",
        ...texts,
        ...data,
        `${"=".repeat(78)}`,
        data.length ? "PART 3: THIRD_PARTY_NOTICES.md" : "PART 2: THIRD_PARTY_NOTICES.md",
        `${"=".repeat(78)}`,
        "",
        repoNotices,
      ].join("\n");
      this.emitFile({ type: "asset", fileName: NOTICES_FILE, source: body });
    },
  };
}
