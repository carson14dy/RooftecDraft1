// The draft build's map assets (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.5 X1, §11.6, §11.7; mount
// design §5 and §6 with the check's fixes). A Vite plugin with four jobs:
// 1. The packs: every file .draft-pack/map/manifest.json lists (scripts/draft-pack.mjs writes them; never in git) is
//    copied into the build as map/<name>, checked against its sha256 and the host's 15 MB limit. The copies leave out
//    every outside source address (the JSON files' source and query fields, and the photo index inside aerial.pack),
//    so the built folder names no outside host; the copied manifest gives the copies' own sizes and sha256.
// 2. The MapLibre worker: maplibre-gl-worker.mjs beside the chunk that holds maplibre-gl.mjs, under the name MapLibre
//    computes from import.meta.url (X1), so it loads under any sub-path. setWorkerUrl is never called.
// 3. The dev server: /__draft/map/ serves the pack folder (npm run draft).
// 4. A guard: the build fails if a module that holds live map addresses is imported (the street style and its JSON,
//    the aerial image service, the live credit links, the app's MapView). Ids are resolved first, so a relative
//    import cannot get past it; draft/check-static.mjs's host sentinels stay the last line of defence.
// It also writes the credit lines into map-credits.html, so the page reads without scripts.
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { join, normalize, posix } from "node:path";
import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

import { creditsPage, DRAFT_CREDITS, escapeHtml } from "../app/map/credits.js";
import { readPack, writePack } from "../app/map/pack.js";

const repo = fileURLToPath(new URL("..", import.meta.url));
export const PACK_DIR = join(repo, ".draft-pack/map");
/** The artifact host's limit for one binary file (§11.6). */
export const MAX_FILE_BYTES = 15_000_000;
/** Modules that hold live map addresses: never in the draft. */
export const LIVE_SOURCES = /(?:^|\/)app\/map\/(?:rooftec-style|aerial|credits-live)\.ts$|openfreemap-liberty\.json$|(?:^|\/)app\/components\/MapView\.tsx$/;

export interface ManifestFile {
  name: string;
  bytes: number;
  sha256: string;
}

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const ADDRESS = /(?:[a-z][a-z0-9+.-]*:)?\/\/[a-z0-9.-]+\.[a-z]{2,}/i;
/**
 * A key that is a host name (draft-pack's run.hosts is keyed by host: tiles.openfreemap.org and the like). File names
 * ("storms.json", a photo's ".tif") are not: only the endings hosts use here count.
 */
const HOST_KEY = /^(?:[a-z0-9-]+\.)+(?:com|org|net|gov|edu|mil|io|us|app|dev|info)$/i;

/**
 * A JSON value with every outside address left out: strings that name one are dropped, with the key or array slot,
 * and so are keys that are host names, with their values.
 */
export function stripAddresses(x: unknown): unknown {
  if (typeof x === "string") return ADDRESS.test(x) && !/^pack:\/\//.test(x) ? undefined : x;
  if (Array.isArray(x)) return x.map(stripAddresses).filter((v) => v !== undefined);
  if (x && typeof x === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(x)) {
      if (k === "userAgent" || HOST_KEY.test(k)) continue;
      const s = stripAddresses(v);
      if (s !== undefined) out[k] = s;
    }
    return out;
  }
  return x;
}

/**
 * The manifest as the build copies it: the copies' own sizes and sha256, every outside address left out, and no `run`
 * block (the pack run's record of the hosts it fetched from, keyed by host name; it says nothing about the copies).
 */
export function manifestCopy(manifest: Record<string, unknown>, files: readonly ManifestFile[]): Record<string, unknown> {
  const { run: _run, ...rest } = manifest;
  const out = stripAddresses({ ...rest, files }) as Record<string, unknown>;
  out.copy = "This build's copy: the outside source addresses are left out, so sizes and sha256 are the copies' own.";
  return out;
}

const jsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

/** One pack file as the build copies it: JSON stripped of addresses; aerial.pack with its photo index stripped. */
export function packCopy(name: string, raw: Buffer): Uint8Array {
  if (name.endsWith(".json")) return jsonBytes(stripAddresses(JSON.parse(raw.toString("utf8"))));
  if (name.endsWith(".pack")) {
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    const p = readPack(buf);
    const keys = p.keys();
    if (!keys.some((k) => k.endsWith(".json"))) return new Uint8Array(raw);
    return writePack(keys.map((k) => [k, k.endsWith(".json") ? jsonBytes(stripAddresses(JSON.parse(new TextDecoder().decode(p.get(k)!)))) : new Uint8Array(p.get(k)!)] as const));
  }
  return new Uint8Array(raw);
}

export function mapAssets(): Plugin {
  const manifestPath = join(PACK_DIR, "manifest.json");
  return {
    name: "rooftec-draft-map-assets",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (source.startsWith("\0")) return null;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      const id = (r?.id ?? source).replace(/\\/g, "/").split("?")[0] ?? "";
      if (LIVE_SOURCES.test(id)) this.error(`draft: ${source} (from ${importer ?? "the entry"}) holds live map addresses; the draft reads the packs (draft/pack-load.ts)`);
      return r;
    },
    configureServer(server) {
      server.middlewares.use("/__draft/map/", (req, res, next) => {
        const f = normalize(join(PACK_DIR, decodeURIComponent((req.url ?? "/").split("?")[0] ?? "")));
        if (!f.startsWith(PACK_DIR) || !existsSync(f) || !statSync(f).isFile()) return next();
        res.setHeader("content-type", f.endsWith(".json") ? "application/json" : "application/octet-stream");
        createReadStream(f).pipe(res);
      });
    },
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (!/map-credits\.html$/.test(ctx.filename)) return html;
        return html.replace("<!--credits-->", creditsPage(DRAFT_CREDITS).map((r) => `<li>${escapeHtml(r.text)}</li>`).join(""));
      },
    },
    generateBundle(_out, bundle) {
      // 1. The packs.
      if (existsSync(manifestPath)) {
        const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as { files: ManifestFile[] } & Record<string, unknown>;
        const files: ManifestFile[] = [];
        for (const f of manifest.files) {
          const path = join(PACK_DIR, f.name);
          if (!existsSync(path)) this.error(`draft map: ${f.name} is in the manifest but not in .draft-pack/map (run npm run draft:pack)`);
          const raw = readFileSync(path);
          if (sha256(raw) !== f.sha256) this.error(`draft map: ${f.name} does not match its sha256 in the manifest (run npm run draft:pack)`);
          const copy = packCopy(f.name, raw);
          if (copy.byteLength > MAX_FILE_BYTES) this.error(`draft map: ${f.name} is ${copy.byteLength} bytes, over the ${MAX_FILE_BYTES} limit`);
          this.emitFile({ type: "asset", fileName: "map/" + f.name, source: copy });
          files.push({ ...f, bytes: copy.byteLength, sha256: sha256(copy) });
        }
        this.emitFile({ type: "asset", fileName: "map/manifest.json", source: JSON.stringify(manifestCopy(manifest, files), null, 1) });
      }
      // 2. The MapLibre worker beside the MapLibre chunk (X1).
      const chunk = Object.values(bundle).find((c) => c.type === "chunk" && c.moduleIds.some((id) => /node_modules\/maplibre-gl\/dist\/maplibre-gl\.mjs$/.test(id.replace(/\\/g, "/"))));
      if (chunk) {
        this.emitFile({
          type: "asset",
          fileName: posix.join(posix.dirname(chunk.fileName), "maplibre-gl-worker.mjs"),
          source: readFileSync(join(repo, "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs")),
        });
      } else if (existsSync(manifestPath)) this.error("draft map: no chunk holds maplibre-gl.mjs, so the worker has no place");
    },
  };
}
