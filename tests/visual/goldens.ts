// The reference pictures and the two files that govern them (A3; plan 1.5):
//   tests/visual/goldens/<case>.png     one picture per case (capture.ts, CASES), rendered from the pinned design
//   tests/visual/goldens/manifest.json  what made each picture: the browser, the image, the design file, the runtime
//   tests/visual/allowed-differences.md the regions Carson allows to differ, each with his dated line
// Pure functions over file text and bytes; the unit test (tests/unit/visual-gate.test.ts) and the gate both use them.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { Box } from "./png";

export const GOLDENS_DIR = fileURLToPath(new URL("./goldens/", import.meta.url));
export const MANIFEST = join(GOLDENS_DIR, "manifest.json");
export const ALLOWED = fileURLToPath(new URL("./allowed-differences.md", import.meta.url));

/** Plan 1.5: the reference pictures are capped at 60 MB in total (raised from 40 MB by Carson, 2026-12-08). */
export const SIZE_CAP = 60 * 1024 * 1024;

export const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

/** width and height are the case's viewport; pictureHeight is the full-page picture's height (the whole page). */
export type ManifestEntry = { file: string; board: string; width: number; height: number; pictureHeight: number; sha256: string; bytes: number; design: string };
export type Manifest = {
  about: string;
  made: string;
  image: string;
  playwright: string;
  browser: string;
  runtime: { "support.js": string; motion: string };
  pictures: Record<string, ManifestEntry>;
};

export function readManifest(path = MANIFEST): Manifest {
  return JSON.parse(readFileSync(path, "utf8")) as Manifest;
}

/**
 * Every file in the goldens folder and its subfolders, named by its path under the folder ("a.png", "sub/b.png"),
 * with its size in bytes. A file in a subfolder counts toward the cap, and is not one of the manifest's pictures, so
 * the unit test fails on it by name.
 */
export function goldenFiles(dir = GOLDENS_DIR, under = ""): { name: string; bytes: number }[] {
  return readdirSync(join(dir, under))
    .sort()
    .flatMap((n) => {
      const rel = under ? `${under}/${n}` : n;
      const st = statSync(join(dir, rel));
      return st.isDirectory() ? goldenFiles(dir, rel) : st.isFile() ? [{ name: rel, bytes: st.size }] : [];
    });
}

/** The size check: the total, and the refusal when it is over the cap. */
export function sizeCheck(files: { name: string; bytes: number }[], cap = SIZE_CAP): { total: number; ok: boolean; message: string } {
  const total = files.reduce((s, f) => s + f.bytes, 0);
  const mb = (n: number) => (n / 1024 / 1024).toFixed(2) + " MB";
  return total <= cap
    ? { total, ok: true, message: `reference pictures: ${files.length} files, ${mb(total)} of the ${mb(cap)} cap` }
    : { total, ok: false, message: `reference pictures are ${mb(total)}, over the ${mb(cap)} cap (plan 1.5): remove or shrink pictures before adding more` };
}

export type AllowedLine = { case: string; box: Box; why: string; date: string; words: string };

/**
 * One line of allowed-differences.md, under "## Lines":
 *   - `<case id>` <x>,<y>,<w>,<h>: <what and why>. Carson, <YYYY-MM-DD>: "<his words>"
 * The box is in CSS pixels of that case's picture. A line without Carson's dated words is refused.
 */
const LINE = /^- `([a-z0-9-]+x[0-9]+)` (\d+),(\d+),(\d+),(\d+): (.+?)\s+Carson, (\d{4}-\d{2}-\d{2}): "([^"]+)"$/;

export function parseAllowed(text: string): { lines: AllowedLine[]; errors: string[] } {
  const lines: AllowedLine[] = [];
  const errors: string[] = [];
  const at = text.indexOf("\n## Lines");
  if (at === -1) return { lines, errors: ['no "## Lines" section'] };
  const body = text.slice(at + "\n## Lines".length);
  const end = body.search(/\n## /);
  for (const raw of (end === -1 ? body : body.slice(0, end)).split("\n")) {
    const l = raw.trim();
    if (!l.startsWith("- ")) continue;
    const m = LINE.exec(l);
    if (!m) {
      errors.push(`not a readable line (it needs the case, the box, the reason and Carson's dated words): ${l}`);
      continue;
    }
    const [, id, x, y, w, h, why, date, words] = m;
    lines.push({ case: id!, box: { x: +x!, y: +y!, w: +w!, h: +h! }, why: why!, date: date!, words: words! });
  }
  return { lines, errors };
}

export function masksFor(lines: AllowedLine[], caseId: string): Box[] {
  return lines.filter((l) => l.case === caseId).map((l) => l.box);
}
