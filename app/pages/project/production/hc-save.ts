// What PG-HC (add what the crew found) sends (A36b, PR 4): POST /api/projects/:id/inspection/hidden-condition (hidden.report: the Owner, an Admin, and the General contractor on a job assigned to him).
// A hidden condition is recorded with a photo of the job, and the route takes only photos that already exist: this page does not take photos (the crew phone does), so the sheet lists the
// job's own uploaded photos of the inspection and the exposed-decking stages, newest first, and the person chooses which show it (./hc-photos.tsx; none is chosen for him). Only the chosen ids
// are sent, 1 to 20 (the route's limit); with none uploaded the sheet says so and sends nothing. No price is entered or derived here: the hidden-condition prices (PRC-10) and the
// pre-authorized cap (C14) are unset, and the record holds none.
import { acknowledgeRequired, withAcknowledged } from "../../../lib/acknowledge";
import { api } from "../../../lib/api";
import type { PageData } from "./data";
import { failed, type Outcome, type SaveEnv } from "./save";
import { t } from "./words";

export const HC_FOCUS: Record<string, string> = { hc: "pg-f-what" };
export const HC_WHAT: Record<string, () => string> = { hc: () => t("Recording what the crew found") };
export const HC_WHATS: ReadonlyArray<readonly [string, string]> = [["soft_decking", t("Soft decking")], ["extra_layer", t("Extra layer")], ["other", t("Other")]];

/** The stages whose photos can be what the crew found: the inspection and the exposed decking. */
const STAGES = ["inspection", "decking_repairs"];

export interface HcPhoto {
  id: string;
  stage: string;
  /** When it was taken (the overview's `at`). */
  at: string;
}

/** The job's uploaded photos a hidden condition can be recorded with, newest first. A photo still on a phone is not on the server and is left out. */
export function eligiblePhotos(overview: PageData["overview"]): HcPhoto[] {
  if (typeof overview === "string") return [];
  return [...(overview.photos ?? [])]
    .filter((p) => p.state === "uploaded" && STAGES.includes(p.stage))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .map((p) => ({ id: p.id, stage: p.stage, at: p.at }));
}

/** The ids the person chose, as the sheet keeps them in its field (one string, comma between ids). */
export const chosenIds = (f: string | undefined): string[] => (f ?? "").split(",").filter(Boolean);

/** The fingerprints of the warnings the server asked about, by the sheet's key: the next press on the same sheet text sends them as acknowledged (the key changes when a field does). */
const ASKED = new Map<string, string[]>();

const clean = (s: string | undefined): string => String(s ?? "").trim();

export async function runHcSave(env: SaveEnv): Promise<Outcome> {
  const { ui, data } = env;
  const F = ui.f;
  const sections = typeof data.overview === "string" ? [] : data.overview.sections;
  const err: Record<string, string> = {};
  const what = HC_WHATS.some(([k]) => k === F.what) ? F.what! : null;
  const other = clean(F.other);
  const n = clean(F.n);
  const sheets = /^\d{1,6}$/.test(n) && Number(n) > 0 && Number(n) <= 100_000 ? Number(n) : null;
  const where = sections.find((s) => s.id === F.where) ?? null;
  if (!what) err.what = t("Choose what was found.");
  if (what === "other" && !other) err.other = t("Say what it is.");
  else if (other.length > 1000) err.other = t("Say it in 1,000 characters or fewer.");
  if (sheets === null) err.n = t("Enter how many sheets, as a whole number like 2.");
  if (sections.length > 0 && !where) err.where = t("Choose where.");
  // Only what is chosen and still on the job's list is sent, in the list's order; a chosen photo that is no longer there is dropped.
  const eligible = eligiblePhotos(data.overview);
  const picked = new Set(chosenIds(F.photos));
  const photoIds = eligible.filter((p) => picked.has(p.id)).map((p) => p.id);
  // No photo is a warning from the server, not a stop here: the first press shows its sentence, the next press on the same text acknowledges it.
  if (photoIds.length > 20) err.photos = t("Choose 20 photos or fewer.");
  if (Object.keys(err).length) return { done: false, err };
  const path = `/api/projects/${encodeURIComponent(env.jobId)}/inspection/hidden-condition`;
  const body = { what, sheets, ...(where ? { sectionId: where.id } : {}), ...(what === "other" ? { note: other } : {}), photoIds };
  const asked = ASKED.get(env.key);
  try {
    await api("POST", path, asked ? withAcknowledged(body, asked) : body);
    ASKED.delete(env.key);
    return { done: true, notice: t("What the crew found is recorded.") };
  } catch (e) {
    const warnings = acknowledgeRequired(e);
    if (warnings) {
      ASKED.set(env.key, warnings.map((w) => w.fingerprint));
      return { done: false, msg: `${warnings.map((w) => w.text).join(" ")} ${t("Press Record again to record it as it is.")}` };
    }
    return failed(e);
  }
}
