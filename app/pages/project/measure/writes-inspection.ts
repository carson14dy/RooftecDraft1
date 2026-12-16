// The Measure page's inspection writes (A30 T4b): the calls that record an INSPECTION fact (a checklist answer or note, a finding, a hidden condition) and link
// an existing photo to one. Functions of an injected `fetch`, as writes-measure.ts is, so the tests run them without a network. The request shapes are PR 120's
// (server/inspection.ts): an answer is a whole row (line, answer and note) that names the row it supersedes; only a finding reads an idempotency `key`; a hidden
// condition is reported with at least one photo that already exists on the job; a photo link names exactly one target. The page does not upload a photo (A28's
// reading: the phone view takes them), so a photo here is always one the job already holds.
import { clean, type Done, type Fetch, keyOf, refuse, send, steps, type Ticket } from "./writes-measure";
import { momentText } from "../overview/bag";
import { t } from "./words";

export type { Done, Fetch };

/** PG-ANSWER: a checklist line's answer, with the note that goes with it (an answer row holds both). `supersedesId` is the line's current answer, or null the first time. */
export async function recordAnswer(f: Fetch, projectId: string, v: { line: string; answer: string; note: string | null; supersedesId: string | null }): Promise<Done> {
  const note = clean(v.note);
  return send(f, "POST", `/api/projects/${projectId}/inspection/answers`, { line: v.line, answer: v.answer, ...(note ? { note } : {}), ...(v.supersedesId ? { supersedesId: v.supersedesId } : {}) });
}

/** PG-FIND: add a finding. The key is bound to what is typed, so a retry of the same finding meets its own key and an edited one gets a fresh key (never `key_reused`). */
export async function recordFinding(f: Fetch, projectId: string, v: { kind: string; note: string }, k: Ticket): Promise<Done> {
  const note = clean(v.note);
  if (!v.kind) return refuse(t("Choose the kind of finding."));
  if (!note) return refuse(t("Say what was found."));
  const step = `finding:${v.kind}:${note}`;
  return steps(k, [[step, () => send(f, "POST", `/api/projects/${projectId}/inspection/findings`, { key: keyOf(k, step), kind: v.kind, note })]]);
}

export type LinkTarget = { line: string } | { findingId: string } | { hiddenConditionId: string };

/** Link a photo the job already holds to a checklist line, a finding or the hidden condition. */
export async function linkPhoto(f: Fetch, projectId: string, photoId: string, target: LinkTarget): Promise<Done> {
  return send(f, "POST", `/api/projects/${projectId}/inspection/photos`, { photoId, target });
}

export interface HiddenIn {
  what: string;
  /** null is the whole roof. */
  sectionId: string | null;
  sheets: number | null;
  note: string | null;
  photoIds: string[];
  /** The hidden condition on file, when this replaces it. */
  supersedesId: string | null;
}

/** PG-HC: report a hidden condition. At least one photo of the job goes with it (the server writes them in the same transaction). Sheets is a whole number. */
export async function reportHidden(f: Fetch, projectId: string, v: HiddenIn, acknowledge: readonly string[] = []): Promise<Done> {
  if (!v.what) return refuse(t("Choose what you found."));
  // No photo is a warning from the server (Acknowledge records it without one), not a stop here.
  if (v.sheets !== null && (!Number.isInteger(v.sheets) || v.sheets < 0)) return refuse(t("Enter how many sheets, as a whole number like 2."));
  const note = clean(v.note);
  return send(f, "POST", `/api/projects/${projectId}/inspection/hidden-condition`, {
    what: v.what, sectionId: v.sectionId, ...(v.sheets === null ? {} : { sheets: v.sheets }), ...(note ? { note } : {}), photoIds: [...new Set(v.photoIds)], ...(v.supersedesId ? { supersedesId: v.supersedesId } : {}),
    ...(acknowledge.length ? { acknowledge: [...acknowledge] } : {}),
  });
}

/** A photo of the job, as GET /api/projects/:id/photos gives it (the original's bytes are the Owner's: the page lists words, not pictures). */
export interface JobPhoto {
  id: string;
  stage: string;
  state: string;
  capturedAt: string;
  capturedBy: string | null;
  sectionId: string | null;
}

/** The job's photos that are synced (a photo still on a phone cannot be linked), oldest first. */
export async function listPhotos(f: Fetch, projectId: string): Promise<Done<JobPhoto[]>> {
  const r = await send<JobPhoto[]>(f, "GET", `/api/projects/${projectId}/photos`);
  if (!r.ok) return r.status === 403 ? { ...r, message: t("Your role cannot list this job's photos here.") } : r;
  return { ok: true, body: (Array.isArray(r.body) ? r.body : []).filter((p) => p.state === "synced").sort((a, b) => (a.capturedAt < b.capturedAt ? -1 : a.capturedAt > b.capturedAt ? 1 : 0)) };
}

const STAGE_WORD: Record<string, string> = {
  before_work: t("Before work"),
  decking_repairs: t("Decking and repairs"),
  underlayment_flashing: t("Underlayment and flashing"),
  finished_cleanup: t("Finished roof and cleanup"),
  inspection: t("Inspection"),
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A photo of the job as one line of words for the picker: the stage as the page words it (not the stored key), when, and by whom. A name or nothing, never an id. */
export function photoLine(p: Pick<JobPhoto, "stage" | "capturedAt" | "capturedBy">, zone: string): string {
  const stage = STAGE_WORD[p.stage] ?? p.stage.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
  const by = p.capturedBy && !UUID.test(p.capturedBy.trim()) ? p.capturedBy : "";
  return [stage, momentText(p.capturedAt, zone), by].filter(Boolean).join(" · ");
}
