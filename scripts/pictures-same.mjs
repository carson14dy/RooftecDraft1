// pictures-same: proves two folders of pictures hold the same pixels (Carson, 2026-11-29: "confirm ... that no pixel changed").
//
//   node scripts/pictures-same.mjs <oldFolder> <newFolder>
//
// Every PNG in either folder is decoded (tests/visual/png.ts, the pixel gate's own reader) and compared by width,
// height and every RGBA value. Prints the differing pixels per file; exits 1 if any file differs or is missing.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { decodePng } from "../tests/visual/png.ts";

/** Compares two PNG files' bytes by decoded pixels: { sizeDiffers, different } (different = pixels that differ). */
export function comparePngBytes(a, b) {
  const x = decodePng(a);
  const y = decodePng(b);
  if (x.width !== y.width || x.height !== y.height) return { sizeDiffers: true, different: Math.max(x.width * x.height, y.width * y.height) };
  let different = 0;
  for (let i = 0; i < x.data.length; i += 4) {
    if (x.data[i] !== y.data[i] || x.data[i + 1] !== y.data[i + 1] || x.data[i + 2] !== y.data[i + 2] || x.data[i + 3] !== y.data[i + 3]) different++;
  }
  return { sizeDiffers: false, different };
}

export function main(oldDir, newDir) {
  if (!oldDir || !newDir) {
    console.error("usage: node scripts/pictures-same.mjs <oldFolder> <newFolder>");
    return 2;
  }
  const list = (d) => readdirSync(d).filter((n) => n.endsWith(".png"));
  if (list(oldDir).length === 0) {
    console.error(`pictures-same: no PNG files in the old folder (${oldDir}); nothing to compare, so this is not a pass.`);
    return 1;
  }
  const names = [...new Set([...list(oldDir), ...list(newDir)])].sort();
  let bad = 0;
  let total = 0;
  let compared = 0;
  for (const n of names) {
    let line;
    try {
      const r = comparePngBytes(readFileSync(join(oldDir, n)), readFileSync(join(newDir, n)));
      total += r.different;
      compared++;
      line = r.sizeDiffers ? "SIZE DIFFERS" : `${r.different} differing pixels`;
      if (r.sizeDiffers || r.different) bad++;
    } catch (e) {
      line = `MISSING OR UNREADABLE (${e.message})`;
      bad++;
    }
    console.log(`${n}: ${line}`);
  }
  console.log(`pictures-same: ${names.length} files compared, ${total} differing pixels, ${bad} files differ or are missing.`);
  if (compared === 0) {
    console.error("pictures-same: no file could be compared, so this is not a pass.");
    return 1;
  }
  return bad ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv[2], process.argv[3]));
