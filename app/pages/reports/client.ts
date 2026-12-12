// Reports (A48b): the one client of the engine routes the Reports page reads (server/reports.ts, server/paperwork-dates.ts, server/permissions.ts, server/export.ts,
// server/index-lists.ts). Plain async functions over app/lib/api.ts (cookies, authorize() and View as apply); nothing is cached. A read answers
// ready, denied (403: "Owner only."), or unavailable (anything else): a failed read is never "none" (invariant 6).
import { api, ApiError } from "../../lib/api";
import type { AgesBody, Level, Load, MarginBody, PaperworkBody, QuotesBody, ReceivablesBody, RetiredBody, SourcesBody, TimersBody } from "./values";

export async function load<T>(path: string): Promise<Load<T>> {
  try {
    return { state: "ready", data: await api<T>("GET", path) };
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
// The W8 counts (server/count-reports.ts): Owner and Admin only, read for all time (the board has no period control yet).
export const loadSources = () => load<SourcesBody>("/api/counts/sources");
export const loadQuotes = () => load<QuotesBody>("/api/counts/quotes");
export const loadRetired = () => load<RetiredBody>("/api/counts/retired");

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

export const cpaPath = (from: string, to: string) => `/api/reports/cpa-export.csv?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
export const listPath = (tab: string) => `/api/index/${encodeURIComponent(tab)}.csv`;

/** The records export (T9): plans it, then posts the first part as a form so the browser streams the zip to disk. Resolves with the number of parts. */
export async function exportRecords(): Promise<number> {
  const x = await api<{ asOf: string; parts: number }>("GET", "/api/exports/parts");
  const form = document.createElement("form");
  form.method = "post";
  form.hidden = true;
  form.action = `/api/exports?${new URLSearchParams({ part: "1", asOf: x.asOf })}`;
  document.body.appendChild(form);
  form.submit();
  form.remove();
  return x.parts;
}
