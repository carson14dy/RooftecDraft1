// Notices for the draft build: a Vite plugin that writes THIRD_PARTY_NOTICES.txt into .draft-dist, beside the
// pages, so the published folder carries the licence and copyright notices of the code and fonts bundled into it.
// The file holds, in order: the packages this build bundles (found from the bundle's own modules and assets), each
// one's own licence file as shipped in node_modules, then the repository's THIRD_PARTY_NOTICES.md unchanged.
// The build fails when a bundled package has no licence file or is missing from THIRD_PARTY_NOTICES.md (that file
// lists the production packages; a package outside it means the list is stale or a development package was bundled).
// draft/check-static.mjs checks the written file.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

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
      const body = [
        "Third-party notices: Rooftec draft screens",
        "",
        "These pages bundle open-source code and fonts. Their licence and copyright notices follow.",
        "",
        `Bundled into this build (${rows.length} packages):`,
        ...rows,
        "",
        "Part 1 gives each bundled package's own licence file. Part 2 is the repository's full list of",
        "third-party notices (THIRD_PARTY_NOTICES.md), unchanged.",
        "",
        "PART 1: LICENCES OF THE BUNDLED PACKAGES",
        "",
        ...texts,
        `${"=".repeat(78)}`,
        "PART 2: THIRD_PARTY_NOTICES.md",
        `${"=".repeat(78)}`,
        "",
        repoNotices,
      ].join("\n");
      this.emitFile({ type: "asset", fileName: NOTICES_FILE, source: body });
    },
  };
}
