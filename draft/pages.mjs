// Writes draft/<File>.dc.html, one small page per board (SPEC 6.2). Generated at build time and git-ignored.
// The page holds no visible content of its own, so the board renders as in the canvas; links between boards
// keep the design's own <File>.dc.html names (B6). The one exception is the file name of a board whose name starts
// with "_" (the shell template, _Shell): the artifact host reserves top-level names that start with "_" (2026-11-29),
// so its page is Shell.dc.html (pageFile, draft/artifact-host.ts). Its dc-file meta keeps the board's own name.
import { readdirSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { pageFile } from "./artifact-host.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const gen = fileURLToPath(new URL("../app/ui/generated/", import.meta.url));
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

for (const f of readdirSync(here)) if (f.endsWith(".dc.html")) unlinkSync(here + f);
const files = readdirSync(gen).filter((f) => f.endsWith(".tsx")).map((f) => f.slice(0, -4)).sort();
const taken = new Map();
for (const file of files) {
  if (taken.has(pageFile(file))) throw new Error(`draft pages: ${file} and ${taken.get(pageFile(file))} would both be ${pageFile(file)}`);
  taken.set(pageFile(file), file);
}
for (const file of files) {
  const src = readFileSync(gen + file + ".tsx", "utf8");
  const m = /export const meta = \{\s*"file": "([^"]+)",\s*"title": ("(?:[^"\\]|\\.)*")/.exec(src);
  if (!m || m[1] !== file) throw new Error("draft pages: no meta in " + file);
  const title = JSON.parse(m[2]);
  writeFileSync(
    here + pageFile(file),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="dc-file" content="${esc(file)}">
<link rel="icon" href="data:,">
</head>
<body>
<div id="dc-root"></div>
<script type="module" src="./main.ts"></script>
</body>
</html>
`,
  );
}
console.log(`draft pages: ${files.length} written`);
