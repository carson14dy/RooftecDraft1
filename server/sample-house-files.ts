/**
 * The sample Missoula house, bundled into the server build (sample 2). The production image copies only build/, so the house's files ride inside
 * build/server through Vite instead of being read from fixtures/ at run time (.dockerignore lets only this folder into the build stage).
 * The studio file is text; each render (the loose ones and those in the before, during and after folders) is inlined by Vite as a base64 data URL and decoded here, so the bytes are the file's own.
 * Nothing in app/ imports this module: the house names stay in the server bundle.
 */
const studioFiles = import.meta.glob("../fixtures/sample-missoula/house/*.rooftec.json", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const renderFiles = import.meta.glob("../fixtures/sample-missoula/house/renders/**/*.{jpg,jpeg,png}", { eager: true, query: "?inline", import: "default" }) as Record<string, string>;
const manifestFiles = import.meta.glob("../fixtures/sample-missoula/house/renders/manifest.json", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;

const HOUSE_PREFIX = "../fixtures/sample-missoula/house/";
const baseName = (key: string) => key.slice(key.lastIndexOf("/") + 1);
/** A glob key's path inside the house folder ("renders/before/side-front.jpg"). */
const housePath = (key: string) => (key.startsWith(HOUSE_PREFIX) ? key.slice(HOUSE_PREFIX.length) : baseName(key));
const byName = <T>(files: Record<string, T>) => Object.entries(files).sort(([a], [b]) => (housePath(a) < housePath(b) ? -1 : 1));

function decode(url: string): Buffer {
  const m = /^data:[^,]*;base64,(.*)$/s.exec(url);
  if (!m) throw new Error("the sample house's render was not inlined as base64");
  return Buffer.from(m[1]!, "base64");
}

export interface BundledHouse {
  studioFile: { name: string; text: string } | null;
  /** Each render by its path inside the house folder ("renders/before/side-front.jpg"), sorted by that path. */
  renders: Array<{ name: string; bytes: Buffer }>;
  /** The parsed renders/manifest.json, or null when the house has none. Text that is not JSON comes back as the string itself. */
  manifest: unknown | null;
  /** The manifest's raw text, for the same reading as a manifest on disk. */
  manifestText: string | null;
}

export function bundledSampleHouse(): BundledHouse {
  const studio = byName(studioFiles)[0];
  const manifestText = Object.values(manifestFiles)[0] ?? null;
  let manifest: unknown | null = null;
  if (manifestText !== null) {
    try {
      manifest = JSON.parse(manifestText);
    } catch {
      manifest = manifestText;
    }
  }
  return {
    studioFile: studio ? { name: baseName(studio[0]), text: studio[1] } : null,
    renders: byName(renderFiles).map(([key, url]) => ({ name: housePath(key), bytes: decode(url) })),
    manifest,
    manifestText,
  };
}
