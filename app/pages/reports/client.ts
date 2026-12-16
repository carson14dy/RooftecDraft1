// Reports (A48b): the one client of the engine routes the Reports page reads (server/reports.ts, server/paperwork-dates.ts, server/permissions.ts, server/export.ts,
// server/index-lists.ts). Plain async functions over app/lib/api.ts (cookies, authorize() and View as apply); nothing is cached. A read answers
// ready, denied (403: "Owner only."), or unavailable (anything else): a failed read is never "none" (invariant 6).
import { api, ApiError } from "../../lib/api";
import { withSample } from "../../lib/include-sample";
import { exportPartAction, type ExportPlan } from "../../lib/export-parts";
import { SIGNED_DOCUMENT_KINDS } from "@rooftec/domain";

import type { AgesBody, BaselineBody, Choice, DraftBody, FixesBody, Level, Load, MarginBody, PaperworkBody, QuotesBody, ReceivablesBody, RetiredBody, ReviewsBody, SourcesBody, TimersBody } from "./values";

export async function load<T>(path: string): Promise<Load<T>> {
  try {
    return { state: "ready", data: await api<T>("GET", withSample(path)) };
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? { state: "denied" } : { state: "unavailable" };
  }
}

/** The person's level on the Reports area (GET /api/me/access may.reports). A answer that does not say is "unavailable", never "none". */
export async function loadLevel(): Promise<Level> {
  try {
    const a = await api<{ may?: { reports?: unknown } }>("GET", "/api/me/access");
    const l = a?.may?.reports;
    return l === "none" || l === "read" || l === "full" ? l : "unavailable";
  } catch {
    return "unavailable";
  }
}

export const loadPaperwork = () => load<PaperworkBody>("/api/home/paperwork");
export const loadReceivables = () => load<ReceivablesBody>("/api/receivables/by-job");
export const loadAges = () => load<AgesBody>("/api/receivables/unpaid-by-age");
export const loadMargin = () => load<MarginBody>("/api/margin/by-job");
export const loadTimers = () => load<TimersBody>("/api/timers/by-job");
// A48a part 3: draft against measured roof area (measurement.read: a 403 reads as refused).
export const loadDraftMeasured = () => load<DraftBody>("/api/quality/draft-vs-measured");
// The W8 counts (server/count-reports.ts): Owner and Admin only, read for all time (the board has no period control yet).
export const loadSources = () => load<SourcesBody>("/api/counts/sources");
export const loadQuotes = () => load<QuotesBody>("/api/counts/quotes");
export const loadRetired = () => load<RetiredBody>("/api/counts/retired");

// The pilot records (server/pilot-records.ts): the full level's alone (the Owner and an Admin). A Reports Read makes none of these requests.
export const loadFixes = () => load<FixesBody>("/api/pilot/fixes");
export const loadBaseline = () => load<BaselineBody>("/api/pilot/baseline");
export const loadReviews = () => load<ReviewsBody>("/api/pilot/reviews");

/** What the fix sheet offers: the company's open jobs (GET /api/projects), each as its number and address. */
export async function loadJobChoices(): Promise<Load<Choice[]>> {
  const r = await load<Array<{ id: string; jobNumber: string; address_line?: string | null }>>("/api/projects");
  return r.state === "ready" ? { state: "ready", data: r.data.map((j) => ({ id: j.id, label: j.address_line ? `${j.jobNumber} · ${j.address_line}` : j.jobNumber })) } : r;
}
/** The signed papers of one job (GET /api/projects/:id/documents, kept to the kinds a fix line may name), each as its title and day. */
export async function loadSignedDocs(projectId: string, tz: string): Promise<Load<Choice[]>> {
  const r = await load<{ documents: Array<{ id: string; kind: string; title: string; createdAt: string }> }>(`/api/projects/${encodeURIComponent(projectId)}/documents`);
  if (r.state !== "ready") return r;
  const day = (iso: string) => new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(new Date(iso));
  return { state: "ready", data: r.data.documents.filter((d) => SIGNED_DOCUMENT_KINDS.includes(d.kind)).map((d) => ({ id: d.id, label: `${d.title} · ${day(d.createdAt)}` })) };
}

/** One write to a pilot route. The server's 400 names its field, so this reads the body itself (api() keeps the message only). */
export type Wrote = { ok: true } | { ok: false; status: number; field?: string; message: string };
export async function writePilot(path: string, body: Record<string, unknown>): Promise<Wrote> {
  let res: Response;
  try {
    res = await fetch(path, { method: "POST", credentials: "same-origin", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    return { ok: false, status: 0, message: "" };
  }
  if (res.ok) return { ok: true };
  let data: { field?: unknown; message?: unknown } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    data = {};
  }
  return { ok: false, status: res.status, ...(typeof data.field === "string" ? { field: data.field } : {}), message: typeof data.message === "string" ? data.message : "" };
}

/** A CSV the server answers with: fetched (not a plain link), so a refusal is said and not shown as a page of JSON. Saves it as the server names it. */
export async function downloadCsv(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(path, { credentials: "same-origin", headers: { accept: "text/csv" } });
  if (!res.ok) {
    let body: { error?: string; code?: string; message?: string } = {};
    try {
      body = (await res.json()) as typeof body;
    } catch {
      body = {};
    }
    throw new ApiError(res.status, body.error ?? body.code ?? "error", body.message ?? `Request failed (${res.status}).`);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const cpaPath = (from: string, to: string, basis: "cash" | "accrual" = "cash") =>
  withSample(`/api/reports/cpa-export.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}${basis === "accrual" ? "&basis=accrual" : ""}`);
export const listPath = (tab: string) => withSample(`/api/index/${encodeURIComponent(tab)}.csv`);

/** The records export (T9): plans it, then posts the first part as a form so the browser streams the zip to disk. Resolves with the plan; the other parts download from it. */
export async function exportRecords(): Promise<ExportPlan> {
  const x = await api<ExportPlan>("GET", "/api/exports/parts");
  const form = document.createElement("form");
  form.method = "post";
  form.hidden = true;
  form.action = exportPartAction(1, x.asOf);
  document.body.appendChild(form);
  form.submit();
  form.remove();
  return x;
}
