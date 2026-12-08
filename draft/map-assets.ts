// The draft build's map assets (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §11.5 X1, §11.6, §11.7; mount
// design §5 and §6 with the check's fixes). A Vite plugin with four jobs:
// 1. The packs: every file .draft-pack/map/manifest.json lists (scripts/draft-pack.mjs writes them; never in git) is
//    copied into the build under map/, checked against its sha256. The copies leave out every outside source address
//    (the JSON files' source and query fields, and the photo index inside aerial.pack), so the built folder names no
//    outside host; a pack entry that names none keeps its bytes (packCopy). The artifact host serves no .pack or .bin
//    (its refusal of 2026-11-29; draft/artifact-host.ts), so each binary copy is then written as base64 text:
//    map/street.b64.txt, map/aerial.b64.txt, map/buildings.b64.txt.
//    The source files stay binary and unchanged. The copied manifest lists the copies by their built names, with their
//    own sizes and sha256, and each encoded one's decoded bytes; a copy over the host's 16 MB text limit fails the build.
// 2. The MapLibre worker: maplibre-gl-worker.mjs beside the chunk that holds maplibre-gl.mjs, under the name MapLibre
//    computes from import.meta.url (X1), so it loads under any sub-path. setWorkerUrl is never called.
// 3. The dev server: /__draft/map/ serves the same copies under the same names (npm run draft), so the dev page and
//    the build load the packs the same way.
// 4. A guard: the build fails if a module that holds live map addresses is imported (the street style and its JSON,
//    the aerial image service, the live credit links, the app's MapView). Ids are resolved first, so a relative
//    import cannot get past it; draft/check-static.mjs's host sentinels stay the last line of defence.
// It also writes the credit lines into map-credits.html, so the page reads without scripts.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, posix } from "node:path";
import { fileURLToPath } from "node:url";

import type { Plugin } from "vite";

import { creditsPage, DRAFT_CREDITS, escapeHtml } from "../app/map/credits.js";
import { readPack, writePack } from "../app/map/pack.js";
import { hostLimit, textCopyName } from "./artifact-host.js";

const repo = fileURLToPath(new URL("..", import.meta.url));
export const PACK_DIR = join(repo, ".draft-pack/map");
/** Modules that hold live map addresses: never in the draft. */
export const LIVE_SOURCES = /(?:^|\/)app\/map\/(?:rooftec-style|aerial|credits-live)\.ts$|openfreemap-liberty\.json$|(?:^|\/)app\/components\/MapView\.tsx$/;

export interface ManifestFile {
  name: string;
  bytes: number;
  sha256: string;
}

/** An encoded copy's bytes once decoded: the pack folder's file name, and the size and sha256 of the stripped copy. */
export interface Decoded {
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
 * The manifest as the build copies it: the copies' own sizes and sha256, every outside address left out, no `run`
 * block (the pack run's record of the hosts it fetched from, keyed by host name; it says nothing about the copies),
 * and none of the pack run's own size limits (`maxFileBytes`, `maxBytes`: they bound the source files, not the
 * copies, which the build holds to the artifact host's limits).
 */
export function manifestCopy(manifest: Record<string, unknown>, files: readonly ManifestFile[]): Record<string, unknown> {
  const { run: _run, maxFileBytes: _max, maxBytes: _maxBytes, ...rest } = manifest;
  const out = stripAddresses({ ...rest, files }) as Record<string, unknown>;
  out.copy = "This build's copy: the outside source addresses are left out, so sizes and sha256 are the copies' own.";
  return out;
}

const jsonBytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

/** A pack's JSON entry without outside addresses: its own bytes when it names none, else rewritten without them. */
function packJson(raw: Uint8Array): Uint8Array {
  const value: unknown = JSON.parse(new TextDecoder().decode(raw));
  const kept = stripAddresses(value);
  return JSON.stringify(kept) === JSON.stringify(value) ? raw : jsonBytes(kept);
}

/**
 * One pack file as the build copies it. A JSON file is written again without its outside addresses. In a .pack, only
 * a JSON entry that names an outside address is rewritten (aerial.pack's photo index, dates.json); every other entry
 * keeps its bytes, and a pack where no entry changes is copied byte for byte (street.pack: its sprite JSON names no
 * address). Any other file (buildings.bin) is copied unchanged.
 */
export function packCopy(name: string, raw: Buffer): Uint8Array {
  if (name.endsWith(".json")) return jsonBytes(stripAddresses(JSON.parse(raw.toString("utf8"))));
  if (name.endsWith(".pack")) {
    const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    const p = readPack(buf);
    let changed = false;
    const entries = p.keys().map((k) => {
      const b = new Uint8Array(p.get(k)!);
      const c = k.endsWith(".json") ? packJson(b) : b;
      if (c !== b) changed = true;
      return [k, c] as const;
    });
    return changed ? writePack(entries) : new Uint8Array(raw);
  }
  return new Uint8Array(raw);
}

/** A pack file's name in the build: a JSON file keeps its name; a binary one is written as base64 text (.b64.txt). */
export function copyName(name: string): string {
  return name.endsWith(".json") ? name : textCopyName(name);
}

/** Standard base64 of the bytes, with no line breaks and no prefix, as ASCII bytes. */
export function base64Text(b: Uint8Array): Uint8Array {
  return Buffer.from(Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("base64"), "ascii");
}

export interface PackCopies {
  /** Each file as the build writes it into map/, by its built name. */
  copies: Array<{ name: string; data: Uint8Array }>;
  /** The copied manifest (map/manifest.json). */
  manifest: string;
}

/**
 * Every pack file the manifest lists, as the build writes it into map/, and the copied manifest. Each source file is
 * checked against its sha256 and copied without outside addresses (packCopy); a binary copy is then written as base64
 * text under its .b64.txt name, so the address stripping always comes first. `read` gives a source file's bytes, or
 * null when the pack folder lacks it. Throws when a file is missing or does not match, or a copy is over the host's
 * limit for its type (16 MB for text).
 */
export function copyPacks(manifest: { files: ManifestFile[] } & Record<string, unknown>, read: (name: string) => Buffer | null): PackCopies {
  const copies: PackCopies["copies"] = [];
  const files: Array<ManifestFile & { encoding?: "base64"; decoded?: Decoded }> = [];
  for (const f of manifest.files) {
    const raw = read(f.name);
    if (!raw) throw new Error(`draft map: ${f.name} is in the manifest but not in .draft-pack/map (run npm run draft:pack)`);
    if (sha256(raw) !== f.sha256) throw new Error(`draft map: ${f.name} does not match its sha256 in the manifest (run npm run draft:pack)`);
    const copy = packCopy(f.name, raw);
    const name = copyName(f.name);
    const data = name === f.name ? copy : base64Text(copy);
    const max = hostLimit(name);
    if (data.byteLength > max) throw new Error(`draft map: map/${name} (the copy of ${f.name}) is ${data.byteLength} bytes, over the artifact host's ${max} byte limit`);
    copies.push({ name, data });
    files.push({ ...f, name, bytes: data.byteLength, sha256: sha256(data), ...(name === f.name ? {} : { encoding: "base64" as const, decoded: { name: f.name, bytes: copy.byteLength, sha256: sha256(copy) } }) });
  }
  return { copies, manifest: JSON.stringify(manifestCopy(manifest, files), null, 1) };
}

const readManifest = (path: string) => JSON.parse(readFileSync(path, "utf8")) as { files: ManifestFile[] } & Record<string, unknown>;
const readSource = (name: string) => {
  const path = join(PACK_DIR, name);
  return existsSync(path) && statSync(path).isFile() ? readFileSync(path) : null;
};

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
      // The build's copies, made once per pack run (the manifest's time) and kept for the session.
      let made: { stamp: number; files: Map<string, Uint8Array> } | null = null;
      server.middlewares.use("/__draft/map/", (req, res, next) => {
        if (!existsSync(manifestPath)) return next();
        try {
          const stamp = statSync(manifestPath).mtimeMs;
          if (!made || made.stamp !== stamp) {
            const r = copyPacks(readManifest(manifestPath), readSource);
            made = { stamp, files: new Map([...r.copies.map((c) => [c.name, c.data] as const), ["manifest.json", Buffer.from(r.manifest, "utf8")] as const]) };
          }
        } catch (e) {
          res.statusCode = 500;
          res.setHeader("content-type", "text/plain; charset=utf-8");
          return res.end(String((e as Error)?.message ?? e));
        }
        const name = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "").replace(/^\/+/, "");
        const data = made.files.get(name);
        if (!data) return next();
        res.setHeader("content-type", name.endsWith(".json") ? "application/json" : "text/plain; charset=utf-8");
        res.end(data);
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
        let r: PackCopies | null = null;
        try {
          r = copyPacks(readManifest(manifestPath), readSource);
        } catch (e) {
          this.error(String((e as Error)?.message ?? e));
        }
        if (r) {
          for (const c of r.copies) this.emitFile({ type: "asset", fileName: "map/" + c.name, source: c.data });
          this.emitFile({ type: "asset", fileName: "map/manifest.json", source: r.manifest });
        }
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
