// Serves a render folder of the pinned design on 127.0.0.1 for the re-make (A3; README.md). The folder is a temporary
// copy outside the repository that tools/port/render-canvas.mjs makes: the pinned design files, the design tool's
// runtime from design-ref/ beside them, and its two inline blobs (the logo and the Motion script). The design's font
// link is answered with the app's own bundled faces (capture.ts, designFontCss), served from node_modules.
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, resolve } from "node:path";

import { designFontCss } from "./capture";

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".png": "image/png", ".json": "application/json" };

export type DesignServer = { base: string; fontCss: string; close: () => Promise<void> };

export async function serveDesign(dir: string): Promise<DesignServer> {
  const root = resolve(dir);
  let fonts = new Map<string, string>();
  const srv: Server = createServer((q, r) => {
    const u = decodeURIComponent((q.url ?? "/").split("?")[0]!.split("#")[0]!);
    const font = fonts.get(u);
    const f = font ?? normalize(join(root, u));
    if ((!font && !f.startsWith(root + "/")) || !existsSync(f) || !statSync(f).isFile()) {
      r.writeHead(404);
      r.end();
      return;
    }
    // A blob has no extension: the logo is a PNG, the Motion blob is a script.
    const type = u.startsWith("/_blob/") ? (u === "/_blob/4a5ddff1fc643e250a559e7b463dcc22" ? "image/png" : "text/javascript") : (TYPES[extname(f)] ?? "application/octet-stream");
    r.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    createReadStream(f).pipe(r);
  });
  await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  const made = designFontCss(base);
  fonts = made.files;
  return { base, fontCss: made.css, close: () => new Promise<void>((ok) => srv.close(() => ok())) };
}
