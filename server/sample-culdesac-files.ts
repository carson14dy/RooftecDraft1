/**
 * The Sample Court homes, bundled into the server build like the sample house (server/sample-house-files.ts). The production image copies only
 * build/, so the cul-de-sac's files ride inside build/server through Vite (.dockerignore lets in fixtures/sample-missoula/culdesac/).
 * The manifest and each lot's studio file are text and load with the module; each lot's front photo is a NON-eager glob, so its bytes load
 * only while Add runs, never at server start. Nothing in app/ imports this module.
 */
const manifestFiles = import.meta.glob("../fixtures/sample-missoula/culdesac/manifest.json", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const studioFiles = import.meta.glob("../fixtures/sample-missoula/culdesac/lot-*/house.rooftec.json", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const frontFiles = import.meta.glob("../fixtures/sample-missoula/culdesac/lot-*/front.jpg", { query: "?inline", import: "default" }) as Record<string, () => Promise<string>>;

export interface CuldesacLot {
  lot: number;
  style: string;
  stories: number;
  builtAbout: number;
  roofShape: string;
  mainPitchIn12: number;
  roofColour: string;
  roofCondition: string;
  sampleHouse: boolean;
  sceneMetres: { x: number; y: number };
  facingDegrees: number;
}

const lotOf = (key: string): number | null => {
  const m = /lot-(\d+)\//.exec(key);
  return m ? Number(m[1]) : null;
};

/** The twelve lots from the manifest, by lot number. An unreadable manifest gives none (Add then holds the neighbours; nothing is guessed). */
export function culdesacLots(): CuldesacLot[] {
  const text = Object.values(manifestFiles)[0];
  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as { lots?: CuldesacLot[] };
    return Array.isArray(parsed.lots) ? [...parsed.lots].sort((a, b) => a.lot - b.lot) : [];
  } catch {
    return [];
  }
}

/** A lot's Roof Layer Studio file (house.rooftec.json) as text, or null. */
export function culdesacStudio(lot: number): Buffer | null {
  const entry = Object.entries(studioFiles).find(([key]) => lotOf(key) === lot);
  return entry ? Buffer.from(entry[1], "utf8") : null;
}

/** A lot's front photo: loaded now (not at start-up) and decoded from the inlined base64, so the bytes are the file's own. Null when absent. */
export async function culdesacFront(lot: number): Promise<Buffer | null> {
  const entry = Object.entries(frontFiles).find(([key]) => lotOf(key) === lot);
  if (!entry) return null;
  const url = await entry[1]();
  const m = /^data:[^,]*;base64,(.*)$/s.exec(url);
  if (!m) throw new Error("the sample front photo was not inlined as base64");
  return Buffer.from(m[1]!, "base64");
}
