// pictures-compress: shrinks the pixel gate's reference pictures with oxipng, losslessly (Carson, 2026-11-29).
//
//   node scripts/pictures-compress.mjs [folder]   default tests/visual/goldens; prints bytes before and after
//
// Lossless only: no pixel and no alpha value changes. The flags are fixed below; there is no way to pass others.
// The colour-type reduction oxipng does by default stays on (an RGBA picture with every pixel opaque becomes RGB, the
// same pixels). Bit-depth, palette and grayscale reductions are off so the output stays 8-bit truecolour, which is the
// only kind tests/visual/png.ts reads. Never --alpha or --scale16 (they change pixels).
// `node scripts/pictures-same.mjs <old> <new>` proves the pixels are the same. This tool also refreshes the
// manifest's sha256 and bytes for each picture (nothing else in the manifest changes).
// oxipng is a development tool (THIRD_PARTY_NOTICES.md), found through the OXIPNG variable or PATH; never installed by npm.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
export const GOLDENS = join(repo, "tests/visual/goldens");

/** The only flags used: maximum effort, safe metadata stripping, 8-bit truecolour kept. All lossless. */
export const FLAGS = ["-q", "-o", "max", "--strip", "safe", "--nb", "--np", "--ng"];

/** The oxipng program: $OXIPNG, else the first one on PATH; null when there is none. */
export function findOxipng(env = process.env) {
  if (env.OXIPNG) return existsSync(env.OXIPNG) ? env.OXIPNG : null;
  for (const dir of (env.PATH ?? "").split(delimiter).filter(Boolean)) {
    for (const name of ["oxipng", "oxipng.exe"]) if (existsSync(join(dir, name))) return join(dir, name);
  }
  return null;
}

/** Stops with a plain sentence when oxipng is not there; returns its path. */
export function requireOxipng(who) {
  const bin = findOxipng();
  if (!bin) {
    console.error(`${who}: oxipng was not found. Set OXIPNG to its path or put it on PATH (it is a development tool; the version is in THIRD_PARTY_NOTICES.md). Nothing was written.`);
    process.exit(1);
  }
  return bin;
}

/** Compresses PNG bytes losslessly and returns the smaller bytes (the input when oxipng finds nothing smaller). */
export function compressPng(bytes, bin) {
  const dir = mkdtempSync(join(tmpdir(), "rooftec-oxipng-"));
  try {
    const file = join(dir, "p.png");
    writeFileSync(file, bytes);
    const r = spawnSync(bin, [...FLAGS, file], { encoding: "utf8" });
    if (r.error || r.status !== 0) throw new Error(`oxipng failed: ${r.error?.message ?? r.stderr}`);
    const out = readFileSync(file);
    return out.length < bytes.length ? out : bytes;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** True only for a plain picture file name: no path separator, no "..", ending in .png. */
export function isPlainPngName(file) {
  return typeof file === "string" && file.endsWith(".png") && !/[\\/]/.test(file) && !file.includes("..");
}

function main(folder) {
  const bin = requireOxipng("pictures-compress");
  const names = readdirSync(folder).filter((n) => n.endsWith(".png")).sort();
  const before = names.reduce((s, n) => s + statSync(join(folder, n)).size, 0);
  const r = spawnSync(bin, [...FLAGS, ...names.map((n) => join(folder, n))], { stdio: "inherit" });
  if (r.status !== 0) {
    console.error("pictures-compress: oxipng failed.");
    return 1;
  }
  const after = names.reduce((s, n) => s + statSync(join(folder, n)).size, 0);
  console.log(`pictures-compress: ${names.length} pictures, ${before} -> ${after} bytes`);
  // The manifest records each picture's sha256 and size; nothing else in it changes.
  const path = join(folder, "manifest.json");
  if (existsSync(path)) {
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    for (const e of Object.values(manifest.pictures)) {
      if (!isPlainPngName(e.file)) {
        console.error(`pictures-compress: refused. The manifest names "${e.file}", which is not a plain .png file name in the pictures folder. The manifest was not written.`);
        return 1;
      }
      const b = readFileSync(join(folder, e.file));
      e.sha256 = createHash("sha256").update(b).digest("hex");
      e.bytes = b.length;
    }
    writeFileSync(path, JSON.stringify(manifest, null, 1) + "\n");
    console.log("pictures-compress: manifest.json sha256 and bytes updated.");
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv[2] ?? GOLDENS));
