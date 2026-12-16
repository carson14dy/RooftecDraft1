// The Overview's data (A28): one page load reads the job's head (GET /api/projects/:id), the Overview (server/project-overview.ts), the
// history (server/project-history.ts), what the role may do (GET /api/me/access, for the Retire item) and, for a General contractor, whether
// the job is assigned to him (GET /api/projects/:id/gc-assignment). On the client, as the Dashboard's cards are, so the loading and unavailable
// states can be reached. The calls that change something (attach the model, add a file, retire, export) are functions of an injected `fetch`,
// so the tests run them without a network.
import { LEAD_SOURCES } from "@rooftec/domain";
import { useCallback, useEffect, useState } from "react";

import type { HistoryRow } from "../../../../server/project-history";
import type { overviewOf } from "../../../../server/project-overview";
import { api, ApiError, newKey } from "../../../lib/api";
import type { MemberRole } from "../../../lib/viewer";
import { t } from "./words";

export type OverviewBody = Awaited<ReturnType<typeof overviewOf>>;
export type { HistoryRow };

/** The job's own row: what the frame needs and the Overview does not carry. */
export interface JobHead {
  id: string;
  jobNumber: string;
  status: string;
  revision: number;
  work_type: string;
  lead_source: string;
  /** The company's own key and words for the source (an added or renamed one); absent on an older server. */
  leadSourceKey?: string;
  leadSourceLabel?: string;
  address_line: string | null;
  unit: string | null;
  city: string | null;
  /** The job's time zone (A60c): its area's, else the company's. Absent on an older read. */
  time_zone?: string;
  /** Sample 2: this is the fictional sample job. */
  sample?: boolean;
}

/**
 * The lead source as words, one rule for the frame's sub line on every job tab and the Lead page: an added source by the company's
 * label; Other by the name typed with it; a built-in the Owner renamed by its new label; any other built-in by its list label
 * ("Neighbor of a Rooftec job", never the key's title case "Neighbor of rooftec job", found by sample 4 on 2026-12-15); "" when none.
 * `word` only words a key no list knows (an older server's value).
 */
export function headSourceWord(h: Pick<JobHead, "lead_source" | "leadSourceKey" | "leadSourceLabel"> & { lead_source_other?: string | null }, word: (s: string) => string): string {
  const code = h.lead_source;
  if (!code) return "";
  if (!Object.hasOwn(LEAD_SOURCES, code) && h.leadSourceLabel) return h.leadSourceLabel;
  if (code === "other" && h.lead_source_other) return h.lead_source_other;
  const builtIn = (LEAD_SOURCES as Record<string, string>)[code];
  return h.leadSourceLabel && builtIn && h.leadSourceLabel !== builtIn ? h.leadSourceLabel : builtIn ?? word(code);
}

/** One read: still loading, cannot be read (error), refused (403), not there (404), or the answer. */
export type Load<T> = "loading" | "unavailable" | "denied" | "missing" | T;

export interface OverviewData {
  head: Load<JobHead>;
  overview: Load<OverviewBody>;
  history: Load<{ history: HistoryRow[]; truncated: boolean }>;
  /** Whether the role holds the Pipeline's Full cell (project.manage): the Retire item. Unknown until read: false. */
  mayManage: boolean;
  /** The role's level on each access area (GET /api/me/access): "none", "read" or "full". null until read; a tab whose area reads "none" is not drawn. */
  levels?: Record<string, string> | null;
  /** A General contractor only: the job's live assignment is his. null: not read yet, or not a General contractor. */
  assignedToMe: boolean | null;
}

export const LOADING: OverviewData = { head: "loading", overview: "loading", history: "loading", mayManage: false, levels: null, assignedToMe: null };

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

export function useOverviewData(jobId: string, who: { userId: string; role: MemberRole }): { data: OverviewData; reload: () => void } {
  const [data, setData] = useState<OverviewData>(LOADING);
  const [n, setN] = useState(0);
  const { userId, role } = who;
  useEffect(() => {
    const ctl = new AbortController();
    const set = (patch: Partial<OverviewData>) => !ctl.signal.aborted && setData((d) => ({ ...d, ...patch }));
    setData(LOADING);
    void read(api<JobHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => set({ head }));
    void read(api<OverviewBody>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal)).then((overview) => set({ overview }));
    void read(api<{ history: HistoryRow[]; truncated: boolean }>("GET", `/api/projects/${jobId}/history`, undefined, ctl.signal)).then((history) => set({ history }));
    void api<{ areas: Array<{ area: string; level: string }> }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => set({ mayManage: a.areas.some((x) => x.area === "pipeline" && x.level === "full"), levels: Object.fromEntries(a.areas.map((x) => [x.area, x.level])) }))
      .catch(() => set({ mayManage: false, levels: null }));
    if (role === "general_contractor") {
      void api<{ current: { generalContractor: { userId: string } } | null }>("GET", `/api/projects/${jobId}/gc-assignment`, undefined, ctl.signal)
        .then((a) => set({ assignedToMe: a.current?.generalContractor.userId === userId }))
        .catch(() => set({ assignedToMe: false }));
    }
    return () => ctl.abort();
  }, [jobId, userId, role, n]);
  return { data, reload: useCallback(() => setN((x) => x + 1), []) };
}

// ---------- calls that change something ----------

type Fetch = typeof fetch;
export type Done<T = unknown> = { ok: true; body: T } | { ok: false; status: number; code: string; message: string; details?: { changedBy?: string | null; changedAt?: string | null } };

async function send<T>(f: Fetch, method: string, path: string, init: { json?: unknown; bytes?: BodyInit; headers?: Record<string, string> } = {}): Promise<Done<T>> {
  let res: Response;
  try {
    res = await f(path, {
      method,
      credentials: "same-origin",
      headers: { accept: "application/json", ...(init.json !== undefined ? { "content-type": "application/json" } : {}), ...init.headers },
      body: init.bytes ?? (init.json === undefined ? undefined : JSON.stringify(init.json)),
    });
  } catch {
    return { ok: false, status: 0, code: "offline", message: t("Nothing was saved. There is no connection.") };
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text };
  }
  if (!res.ok) return { ok: false, status: res.status, code: String(body?.error ?? body?.code ?? "error"), message: String(body?.message ?? `Request failed (${res.status}).`), details: body?.details };
  return { ok: true, body: body as T };
}

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const MODEL_TYPES = ["image/png", "image/jpeg", "image/webp"];

/**
 * Attach a model file (the Owner or an Admin; server/project-model.ts). The client does not know which store the server writes to, so it asks the
 * S3 way first (a JSON request that is answered with an upload link): `upload` in the answer means the S3 store (PUT the file to the link, then
 * confirm); a 400 that says the server wants the bytes means the disk store (send the bytes in the POST). Assumption (A28 P1): that 400's message
 * begins "Send the model file's bytes", as the route words it today.
 */
export async function attachModel(file: { name: string; type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }, projectId: string, f: Fetch): Promise<Done> {
  if (!MODEL_TYPES.includes(file.type)) return { ok: false, status: 400, code: "invalid", message: t("A PNG, JPEG or WebP still of the job’s measured model.") };
  const bytes = await file.arrayBuffer();
  const meta = { mime: file.type, sizeBytes: bytes.byteLength, sha256: await sha256Hex(bytes), fileName: file.name };
  const path = `/api/projects/${projectId}/model-file`;
  const first = await send<{ modelFile?: unknown; upload?: { url: string; headers: Record<string, string>; method: string } }>(f, "POST", path, { json: meta });
  if (first.ok) {
    if (first.body.modelFile || !first.body.upload) return first;
    const up = first.body.upload;
    let put: Response;
    try {
      put = await f(up.url, { method: "PUT", headers: up.headers, body: bytes });
    } catch {
      return { ok: false, status: 0, code: "offline", message: t("Nothing was saved. There is no connection.") };
    }
    if (!put.ok) return { ok: false, status: put.status, code: "upload_failed", message: t("The file did not reach the store. Try again.") };
    return send(f, "POST", `${path}/confirm`, { json: meta });
  }
  if (first.status === 400 && /^Send the model file's bytes/.test(first.message)) {
    return send(f, "POST", path, { bytes: bytes, headers: { "content-type": file.type, "x-rooftec-sha256": meta.sha256, "x-rooftec-file-name": encodeURIComponent(file.name) } });
  }
  return first;
}

export const FILE_KINDS = ["permit", "insurance_paper", "supplier_file", "other"] as const;
export type FileKind = (typeof FILE_KINDS)[number];
const DOC_TYPES = ["application/pdf", "image/jpeg", "image/png"];

/** Add a file to the job file (POST /projects/:id/job-documents; the kind rides in x-rooftec-kind, the typed name in x-rooftec-file-name, URL-encoded). The server's own answer is shown when it refuses. */
export async function addJobFile(file: { name: string; type: string; arrayBuffer(): Promise<ArrayBuffer> }, kind: FileKind, projectId: string, f: Fetch): Promise<Done> {
  if (!DOC_TYPES.includes(file.type)) return { ok: false, status: 400, code: "invalid", message: t("A PDF, JPEG or PNG.") };
  const bytes = await file.arrayBuffer();
  return send(f, "POST", `/api/projects/${projectId}/job-documents`, {
    bytes,
    headers: { "content-type": file.type, "x-rooftec-kind": kind, "x-rooftec-file-name": encodeURIComponent(file.name), "x-rooftec-sha256": await sha256Hex(bytes), "x-rooftec-idempotency-key": newKey() },
  });
}

/** Retire the job with a reason (the route reads only the reason's key and the revision). */
export async function retireJob(projectId: string, reason: string, revision: number, f: Fetch): Promise<Done> {
  return send(f, "POST", `/api/projects/${projectId}/retire`, { json: { reason, revision } });
}

/** The job's records as a zip (Owner or Admin): the bytes, to be saved by the page. */
export async function exportJob(projectId: string, f: Fetch): Promise<{ ok: true; blob: Blob; name: string } | { ok: false; message: string }> {
  let res: Response;
  try {
    res = await f(`/api/projects/${projectId}/export`, { method: "POST", credentials: "same-origin", headers: { accept: "application/zip" } });
  } catch {
    return { ok: false, message: t("Nothing was exported. There is no connection.") };
  }
  if (!res.ok) {
    let message = `Request failed (${res.status}).`;
    try {
      message = String((await res.json())?.message ?? message);
    } catch {
      /* not JSON */
    }
    return { ok: false, message };
  }
  return { ok: true, blob: await res.blob(), name: `rooftec-job-${projectId}.zip` };
}
