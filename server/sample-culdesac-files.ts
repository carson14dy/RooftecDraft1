/**
 * The Sample Court homes, bundled into the server build like the sample house (server/sample-house-files.ts). The production image copies only
 * build/, so the cul-de-sac's files ride inside build/server through Vite (.dockerignore lets in fixtures/sample-missoula/culdesac/).
 * The manifest and each lot's studio file are text and load with the module; each lot's front photo and rig photos are NON-eager globs, so its bytes load
 * only while Add runs, never at server start. Nothing in app/ imports this module.
 */
const manifestFiles = import.meta.glob("../fixtures/sample-missoula/culdesac/manifest.json", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const studioFiles = import.meta.glob("../fixtures/sample-missoula/culdesac/lot-*/house.rooftec.json", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
const frontFiles = import.meta.glob("../fixtures/sample-missoula/culdesac/lot-*/front.jpg", { query: "?inline", import: "default" }) as Record<string, () => Promise<string>>;

const rigFiles = import.meta.glob("../fixtures/sample-missoula/culdesac/lot-*/photos/*.jpg", { query: "?inline", import: "default" }) as Record<string, () => Promise<string>>;

/** One rig photo as the manifest lists it: the stage it is uploaded under (checked by the caller against the app's UPLOAD_STAGES), the shot and its file. */
export interface CuldesacRigPhoto {
  shot: string;
  stage: string;
  group: string;
  /** Path inside the culdesac folder, e.g. lot-04/photos/front.jpg. */
  file: string;
  captureDay: number | null;
}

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
  photos?: { front?: string; rig?: Array<Partial<CuldesacRigPhoto>> };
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

/** A lot's rig photos from the manifest, in the manifest's order. An entry with no file or stage is kept with an empty value so the caller can hold it. */
export function culdesacRigList(lot: CuldesacLot): CuldesacRigPhoto[] {
  return (lot.photos?.rig ?? []).map((r) => ({ shot: String(r.shot ?? ""), stage: String(r.stage ?? ""), group: String(r.group ?? ""), file: String(r.file ?? ""), captureDay: typeof r.captureDay === "number" ? r.captureDay : null }));
}

/** A rig photo's bytes by its manifest path: loaded now (not at start-up), decoded from the inlined base64. Null when the build does not carry the file. */
export async function culdesacRigPhoto(file: string): Promise<Buffer | null> {
  const entry = Object.entries(rigFiles).find(([key]) => key.endsWith(`/${file}`));
  if (!entry) return null;
  const m = /^data:[^,]*;base64,(.*)$/s.exec(await entry[1]());
  if (!m) throw new Error("the sample rig photo was not inlined as base64");
  return Buffer.from(m[1]!, "base64");
}

// ---------- the phase photos (fixtures/sample-missoula/culdesac-phases, sample 6): each home through a roof replacement ----------
// Bundled the same way as the cul-de-sac above (.dockerignore lets in fixtures/sample-missoula/culdesac-phases/). Both globs are lazy: a lot's manifest and a photo's
// bytes load only while Add runs, never at server start. Nothing in app/ imports this module.
const phaseManifestFiles = import.meta.glob("../fixtures/sample-missoula/culdesac-phases/lot-*/manifest.json", { query: "?raw", import: "default" }) as Record<string, () => Promise<string>>;
const phasePhotoFiles = import.meta.glob("../fixtures/sample-missoula/culdesac-phases/lot-*/*/*.jpg", { query: "?inline", import: "default" }) as Record<string, () => Promise<string>>;

export type PhotoPhase = "before" | "during" | "after";
/** One phase photo as the lot's manifest lists it; `stage` is the app's upload stage (checked by the caller against UPLOAD_STAGES). */
export interface PhasePhoto {
  phase: PhotoPhase;
  shot: string;
  stage: string;
  /** Path inside the lot's folder, e.g. before/side-front.jpg. */
  file: string;
  captureDay: number | null;
}
export interface PhaseLot {
  beforeColour: string;
  afterColour: string;
  photos: PhasePhoto[];
}

/** A lot's phase manifest, read now. Null when the build does not carry it or it is not readable (nothing is guessed: the caller holds the step). */
export async function culdesacPhases(lot: number): Promise<PhaseLot | null> {
  const entry = Object.entries(phaseManifestFiles).find(([key]) => lotOf(key) === lot);
  if (!entry) return null;
  try {
    const parsed = JSON.parse(await entry[1]()) as { beforeColour?: unknown; afterColour?: unknown; photos?: Array<Record<string, unknown>> };
    const photos = (Array.isArray(parsed.photos) ? parsed.photos : []).map((p) => ({
      phase: String(p.phase ?? "") as PhotoPhase,
      shot: String(p.shot ?? ""),
      stage: String(p.stage ?? ""),
      file: String(p.file ?? ""),
      captureDay: typeof p.captureDay === "number" ? p.captureDay : null,
    }));
    return { beforeColour: String(parsed.beforeColour ?? ""), afterColour: String(parsed.afterColour ?? ""), photos };
  } catch {
    return null;
  }
}

/** A phase photo's bytes by lot and manifest path: loaded now, decoded from the inlined base64. Null when the build does not carry the file. */
export async function culdesacPhasePhoto(lot: number, file: string): Promise<Buffer | null> {
  const entry = Object.entries(phasePhotoFiles).find(([key]) => lotOf(key) === lot && key.endsWith(`/${file}`));
  if (!entry) return null;
  const m = /^data:[^,]*;base64,(.*)$/s.exec(await entry[1]());
  if (!m) throw new Error("the sample phase photo was not inlined as base64");
  return Buffer.from(m[1]!, "base64");
}
