// The Index (A47): the one client of the engine's routes under /api/index (server/index-lists.ts, server/index-delete.ts). Plain async functions
// over app/lib/api.ts (cookies, authorize() and View as apply); nothing is cached. A read that fails is "unavailable", never "none" (invariant 6).
import { api, ApiError, newKey } from "../../lib/api";
import { withAcknowledged } from "../../lib/acknowledge";
import { withSample } from "../../lib/include-sample";

export const TABS = ["jobs", "customers", "properties", "documents", "photos", "warranties", "archive", "deleted"] as const;
export type TabKey = (typeof TABS)[number];

/** One row of a tab, as the server sends it: the fields differ by tab (server/index-lists.ts). A missing value is null, never 0. */
export type IndexRow = Record<string, string | number | boolean | null | undefined>;

export type LoadState = "loading" | "ready" | "unavailable";

export interface TabLoad {
  state: LoadState;
  rows: IndexRow[];
  /** True when the server left an amount out for this role. */
  amountsWithheld: boolean;
  /** Photos: whether this role may open an original at all. */
  canOpenPhotos: boolean | null;
  /** The Deleted tab: whether this read was the one for jobs past the restore window (`?older=true`). */
  older?: boolean;
}

export const NOT_LOADED: TabLoad = { state: "loading", rows: [], amountsWithheld: false, canOpenPhotos: null };

interface TabBody {
  rows: IndexRow[];
  amountsWithheld?: boolean;
  canOpenPhotos?: boolean;
}

/** A tab's rows. `older` asks the Deleted tab for the jobs past the restore window. */
export async function loadTab(tab: TabKey, older = false): Promise<TabLoad> {
  try {
    const b = await api<TabBody>("GET", `/api/index/${tab}${older ? "?older=true" : ""}`);
    return { state: "ready", rows: b.rows, amountsWithheld: !!b.amountsWithheld, canOpenPhotos: b.canOpenPhotos ?? null, older };
  } catch {
    return { state: "unavailable", rows: [], amountsWithheld: false, canOpenPhotos: null, older };
  }
}

interface ProjectRow {
  id: string;
  jobNumber: string;
}

/**
 * Job number to the job's id, from the lists the job routes answer (open and retired jobs). The Index's own Jobs, Archive and Deleted rows carry
 * `projectId` (the page takes the ids it acts on from them); this read adds the ids the other tabs' job links need (Properties and Warranties name a
 * job by its number only). A list that fails gives what the other gave.
 */
export async function loadJobIds(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const reads = await Promise.allSettled([api<ProjectRow[]>("GET", "/api/projects?status=open"), api<ProjectRow[]>("GET", "/api/projects?status=retired")]);
  for (const r of reads) if (r.status === "fulfilled" && Array.isArray(r.value)) for (const p of r.value) out.set(p.jobNumber, p.id);
  return out;
}

/** The restore window in whole days, from the Settings list (IDX-1), when this person may read it; null when it cannot be read. */
export async function loadWindowDays(): Promise<number | null> {
  try {
    const r = await api<{ settings: Array<{ id: string; value?: { restoreWindowDays?: string } | string | null }> }>("GET", "/api/settings");
    const v = r.settings.find((s) => s.id === "IDX-1")?.value;
    const n = Number(typeof v === "object" && v ? v.restoreWindowDays : NaN);
    return Number.isInteger(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

export interface RetiredJob {
  revision: number;
}

/** A job's own revision, read when a dialog opens (a retire or restore sends it). */
export async function loadRevision(projectId: string): Promise<number> {
  return (await api<RetiredJob>("GET", `/api/projects/${encodeURIComponent(projectId)}`)).revision;
}

const job = (id: string) => `/api/index/jobs/${encodeURIComponent(id)}`;

/**
 * Deletes a job from the lists, with the note. One key stands for one attempt. An open job is answered 409 acknowledge_required (deleting it retires it
 * first); the page sends the same request again with the fingerprints the person acknowledged.
 */
export function deleteJob(id: string, note: string, key: string, acknowledged: readonly string[] = []) {
  const body = { idempotencyKey: key, note };
  return api("POST", `${job(id)}/delete`, acknowledged.length ? withAcknowledged(body, acknowledged) : body);
}

/** Brings a deleted job back to the Archive, inside the restore window or after it (Owner or Admin). */
export function restoreDeleted(id: string, key: string) {
  return api("POST", `${job(id)}/restore`, { idempotencyKey: key });
}

/** Deletes a deleted job for good; the server refuses a job that holds a quote, an agreement, a payment or anything else, with the reason in words. */
export function purgeJob(id: string, jobNumber: string, key: string) {
  return api("POST", `${job(id)}/purge`, { idempotencyKey: key, jobNumber });
}

/** Restores a retired job to the open list (A27: POST /projects/:id/restore, with the words and the job's own revision). */
export function restoreRetired(id: string, reason: string, revision: number) {
  return api("POST", `/api/projects/${encodeURIComponent(id)}/restore`, { reason, revision });
}

/** The CSV of a tab, as the server writes it (Owner or Admin). Resolves with the bytes and the file's name. */
export async function loadCsv(tab: TabKey, older = false): Promise<{ blob: Blob; file: string }> {
  const res = await fetch(withSample(`/api/index/${tab}.csv${older ? "?older=true" : ""}`), { credentials: "same-origin" });
  if (!res.ok) throw new ApiError(res.status, "error", "The file could not be made. Nothing was saved.");
  return { blob: await res.blob(), file: `index-${tab}.csv` };
}

export { ApiError, newKey };
