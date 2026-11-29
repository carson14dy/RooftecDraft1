// Static server for the draft build (SPEC 6.1): serves ../.draft-dist at / and at /__draft/ on 127.0.0.1 only.
// No app server and no database: this is the static copy. The app's own test build, with the plan 1.2 addresses on
// the app's server and router, is scripts/sample.mjs (npm run sample:build, npm run sample:start).
// Usage: node draft/serve.mjs [--port=5174] [--dir=.draft-dist]
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const root = resolve(arg("dir", fileURLToPath(new URL("../.draft-dist", import.meta.url))));
const port = Number(arg("port", "5174"));
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".svg": "image/svg+xml", ".json": "application/json", ".txt": "text/plain; charset=utf-8",
  // The live map (map toolbar): the MapLibre module worker needs a JavaScript type. The packs are base64 text in .txt
  // files (map/*.b64.txt, 2026-11-29: the artifact host serves no .pack or .bin), served as text above.
  ".mjs": "text/javascript", ".jpg": "image/jpeg", ".webp": "image/webp" };

export function serve(dir = root, p = port) {
  const srv = createServer((req, res) => {
    let u = decodeURIComponent((req.url ?? "/").split("?")[0].split("#")[0]);
    if (u.startsWith("/__draft/")) u = u.slice(8);
    else if (u === "/__draft") u = "/";
    if (u.endsWith("/")) u += "index.html";
    const f = normalize(join(dir, u));
    if (!f.startsWith(dir) || !existsSync(f) || !statSync(f).isFile()) {
      res.writeHead(404, { "content-type": "text/plain" });
      return res.end("not found");
    }
    res.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream", "cache-control": "no-store" });
    createReadStream(f).pipe(res);
  });
  return new Promise((ok) => srv.listen(p, "127.0.0.1", () => ok(srv)));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await serve();
  console.log(`draft: http://127.0.0.1:${port}/__draft/ (serving ${root})`);
}
