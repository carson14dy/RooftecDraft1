// What the Production page's permit and site sheets send (A36a-2). On the A36a-1 pattern (./save.ts): one request on one idempotency key, the server's sentence is the page's, a 409 asks for a
// new read, nothing is added that the server did not send.
//   * PG-77 records the permit: POST /api/projects/:id/permits. Each save is the whole record, so the values the sheet does not edit (the inspections already on it, the card photo, the file
//     ids, the fee for a role that sees it) are carried from the record the sheet was opened on, and `expectedCurrentPermitId` names that record. No owner, contractor, phone or email goes in it.
//   * The City lookup and the check of all open permits run only on a person's press (the caller's), save nothing, and "Use these" saves one sealed result the server made.
//   * The site review is POST /api/projects/:id/site-reviews on the head install entry.
import { acknowledgeRequired } from "../../../lib/acknowledge";
import { api, ApiError, noAnswer } from "../../../lib/api";
import { amountText, parseDay } from "../materials/actions";
import type { InspectionView, PageData, PermitRecordView } from "./data";
import { headEntry, type Outcome, type SaveEnv, withAck } from "./save";
import type { CheckRow, CheckState, LookResult, LookState } from "./ui";
import { t, tp } from "./words";

const at = (jobId: string, tail: string) => `/api/projects/${encodeURIComponent(jobId)}${tail}`;
const clean = (s: string | undefined): string => String(s ?? "").trim();

export const STATES = ["drafted", "applied", "pulled", "posted", "inspection_scheduled", "completed"] as const;
/** The name a new inspection is stored under: one neutral English word, never the page's language (the sheet has no kind field, so no inspection is stored as "Final" or "Rough"). */
export const INSPECTION_NAME = "Inspection";
export const RESULTS = ["passed", "failed", "scheduled"] as const;

/** `close`: the record moved under an open sheet, so the sheet's values are stale: say so, read again and close it (opening it again takes the new head). */
function failed(e: unknown, close = false): Outcome {
  const warnings = acknowledgeRequired(e);
  if (warnings) return { done: false, warnings, msg: warnings.find((w) => !w.acknowledged)?.text ?? warnings[0]?.text };
  if (e instanceof ApiError) return e.status === 409 && close ? moved(e.message) : { done: false, msg: e.message, reload: e.status === 409 };
  if (noAnswer(e)) return { done: false, msg: t("There was no answer from the server. Nothing was saved.") };
  return { done: false, msg: t("That could not be saved. Try again.") };
}

const moved = (sentence: string): Outcome => ({ done: false, msg: `${sentence} ${t("Open the permit again.")}`, reload: true, close: true });

/** The permit record the page has read, or null (none yet, or not read). */
export const headPermitOf = (d: PageData): PermitRecordView | null => (typeof d.permit === "string" ? null : d.permit.permit);

/**
 * Whether the fee fields are drawn and sent: the read carried the fee (it does only for a role that may see it, permit.fee), or, with no record yet, the role is one that records and
 * sees it (the Owner or an Admin, the General contractor). The Project manager and Sales never record, and the read gives them no fee.
 */
export const feeShown = (prior: PermitRecordView | null, role: string): boolean => (prior ? "feeCents" in prior : role === "owner_admin" || role === "general_contractor");

export async function runPermitSave(env: SaveEnv): Promise<Outcome> {
  const { ui, data, key, jobId } = env;
  const F = ui.f;
  if (typeof data.permit === "string") return { done: false, msg: t("The permit record was not read, so nothing was saved."), reload: true };
  const prior = data.permit.permit;
  if ((prior?.id ?? null) !== ui.permitId) return moved(t("The permit record changed since the page was read."));
  // An absent fee is stored as "not entered" (server/production.ts), so a role whose read carries no fee must not save over a record that may hold one.
  if (prior?.permitRequired === "yes" && !feeShown(prior, env.role)) return { done: false, msg: t("The permit fee is withheld from your role, so this change is not saved here. The Owner or an Admin records it.") };
  const req = F.req === "yes" || F.req === "no" || F.req === "unknown" ? F.req : null;
  const err: Record<string, string> = {};
  if (!req) err.req = t("Choose whether a permit is required.");
  else if (req === "no" && env.role !== "owner_admin") err.req = t("Only the Owner or an Admin records No permit needed.");
  const reason = clean(F.reason);
  // No reason is the server's warning (Gates 3), not the page's refusal.
  if (req === "no" && reason.length > 500) err.reason = t("The reason is at most 500 characters.");
  const status = (STATES as readonly string[]).includes(F.status ?? "") ? F.status! : null;
  const day = (k: string): string | null | undefined => {
    const raw = clean(F[k]);
    if (!raw) return undefined;
    const d = parseDay(raw, env.today);
    if (!d) err[k] = t("Enter the day, like Thu Nov 19.");
    return d ?? undefined;
  };
  const feeOf = (k: "fee" | "cardFee"): string | undefined => {
    const a = amountText(clean(F[k]), true);
    if (!a.ok) {
      err[k] = a.err;
      return undefined;
    }
    return a.value ?? undefined;
  };
  let body: Record<string, unknown> = { idempotencyKey: key, expectedCurrentPermitId: ui.permitId };
  if (req === "yes") {
    if (!status) err.status = t("Choose the status.");
    const applied = day("applied");
    const issued = day("issued");
    const finaled = day("finaled");
    const authority = clean(F.authority);
    const number = clean(F.number);
    if (authority.length > 200) err.authority = t("The authority is at most 200 characters.");
    if (number.length > 100) err.number = t("The number is at most 100 characters.");
    // The fee fields are drawn only for a role the read gave the fee to, so a role that cannot see it never sends one.
    const feeSeen = feeShown(prior, env.role);
    const fee = feeSeen ? feeOf("fee") : undefined;
    const cardFee = feeSeen ? feeOf("cardFee") : undefined;
    const typed = ["iReq", "iDay", "iWin"].some((k) => clean(F[k])) || !!F.iRes;
    const iReq = typed ? day("iReq") : undefined;
    const iDay = typed ? day("iDay") : undefined;
    const win = clean(F.iWin);
    if (typed) {
      if (!iReq && !err.iReq) err.iReq = t("Enter the day it was requested, like Thu Nov 12.");
      if (!iDay && !err.iDay) err.iDay = t("Enter the inspection day, like Mon Nov 16.");
      if (!(RESULTS as readonly string[]).includes(F.iRes ?? "")) err.iRes = t("Choose the result.");
      if (win.length > 400) err.iWin = t("The time window is at most 400 characters.");
    }
    if (Object.keys(err).length) return { done: false, err };
    // Stored as the record holds it for every language: a fixed name and a fixed note (the page words it on read, ./permit-bag.ts); the window is the person's own text.
    const note = typed ? [iReq ? `requested ${iReq}` : "", win ? `window ${win}` : ""].filter(Boolean).join("; ") : "";
    const inspections: InspectionView[] = [...(prior?.inspections ?? []), ...(typed ? [{ name: INSPECTION_NAME, on: iDay ?? null, result: F.iRes as InspectionView["result"], note: note || null }] : [])];
    body = {
      ...body, permitRequired: "yes", status,
      ...(authority ? { authority } : {}), ...(number ? { permitNumber: number } : {}),
      ...(applied ? { appliedOn: applied } : {}), ...(issued ? { issuedOn: issued } : {}), ...(finaled ? { finaledOn: finaled } : {}),
      ...(fee ? { fee } : {}), ...(cardFee ? { cardFee } : {}),
      inspections,
      ...(prior?.postedCardPhotoId ? { postedCardPhotoId: prior.postedCardPhotoId } : {}), ...(prior?.fileIds?.length ? { fileIds: prior.fileIds } : {}),
    };
  } else {
    if (Object.keys(err).length) return { done: false, err };
    body = { ...body, permitRequired: req, ...(req === "no" && reason ? { noPermitReason: reason } : {}) };
  }
  try {
    await api("POST", at(jobId, "/permits"), withAck(body, env));
    return { done: true, notice: req === "no" ? t("Recorded: no permit needed.") : tp("Permit record added: required {1}.", req === "yes" ? t("Yes") : t("Unknown")) };
  } catch (e) {
    return failed(e, true);
  }
}

export async function runSiteSave(env: SaveEnv): Promise<Outcome> {
  const { ui, data, key, jobId } = env;
  const F = ui.f;
  const head = headEntry(data, "install");
  if (!head || head.id !== ui.entId) return { done: false, msg: t("This entry changed since the page was read."), reload: true };
  // A cancelled install entry is the server's warning (Gates 3), not the page's refusal.
  const weatherOk = F.weather === "1";
  const siteOk = F.site === "1";
  const note = clean(F.safety);
  const name = clean(F.sign);
  const err: Record<string, string> = {};
  if ((!weatherOk || !siteOk) && !note) err.safety = t("Say what is not OK in the safety note.");
  else if (note.length > 500) err.safety = t("The safety note is at most 500 characters.");
  const first = (env.me?.name ?? "").trim().split(/\s+/)[0] ?? "";
  // The typed name is the page's own confirmation and is not sent. It is matched against the viewer's first name only when that is known; an unknown name must not make the review unsavable.
  if (!name) err.sign = t("Type your name.");
  else if (first && !name.toLowerCase().startsWith(first.toLowerCase())) err.sign = tp("Type your name as it shows: {1}", env.me?.name ?? "");
  if (Object.keys(err).length) return { done: false, err };
  try {
    await api("POST", at(jobId, "/site-reviews"), withAck({ idempotencyKey: key, scheduleEntryId: head.id, weatherOk, siteOk, ...(note ? { safetyNote: note } : {}) }, env));
    return { done: true, notice: t("Site review recorded.") };
  } catch (e) {
    return failed(e);
  }
}

// ---------- the City lookup (a person's press; saves nothing) ----------

interface LookBody {
  state?: string;
  message?: string | null;
  cityNote?: string | null;
  results?: Array<Record<string, unknown>>;
  cityDataAsOfText?: string | null;
  credit?: string | null;
}
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

export function lookResult(r: Record<string, unknown>): LookResult {
  return {
    source: r.source === "city" ? "city" : "stored",
    permitNumber: text(r.permitNumber), status: text(r.status), appliedOn: text(r.appliedOn), issuedOn: text(r.issuedOn), finalizedOn: text(r.finalizedOn),
    usable: r.usable === true, refusal: text(r.refusal), flags: Array.isArray(r.flags) ? r.flags.filter((x): x is string => typeof x === "string") : [],
    changes: Array.isArray(r.changes) ? (r.changes as Array<Record<string, unknown>>).map((c) => ({ field: String(c.field), from: text(c.from), to: String(c.to) })) : [],
    token: text(r.token),
  };
}

/** One lookup of the job's permit by a person's press: the stored copy, then the City. A typed number (even blank, which asks by the address) is the sheet's field. */
export async function runLookup(jobId: string, number: string): Promise<LookState> {
  const none = (message: string): LookState => ({ running: false, state: "error", message, cityNote: null, results: [], asOfText: null, credit: null });
  try {
    const b = await api<LookBody>("POST", at(jobId, "/permit-lookup"), { permitNumber: number });
    return {
      running: false, state: b.state ?? "none", message: text(b.message), cityNote: text(b.cityNote), results: Array.isArray(b.results) ? b.results.map(lookResult) : [],
      asOfText: text(b.cityDataAsOfText), credit: text(b.credit),
    };
  } catch (e) {
    return none(e instanceof ApiError ? e.message : noAnswer(e) ? t("There was no answer from the server. Nothing was saved.") : t("That could not be saved. Try again."));
  }
}

/** "Use these": the server saves the sealed result it made, each City value with its source line. */
export async function runLookUse(jobId: string, token: string, key: string): Promise<Outcome> {
  try {
    await api("POST", at(jobId, "/permit-lookup/use"), { idempotencyKey: key, token });
    return { done: true, notice: t("Saved from the City.") };
  } catch (e) {
    return failed(e);
  }
}

// ---------- the check of all open permits ----------

interface CheckBody {
  changes?: Array<{ jobNumber?: number | string; permitNumber?: string | null; result?: Record<string, unknown>; cityNote?: string | null }>;
  unchanged?: Array<{ jobNumber?: number | string; permitNumber?: string }>;
  notes?: Array<{ jobNumber?: number | string; permitNumber?: string | null; message?: string }>;
  unavailable?: boolean;
  credit?: string | null;
}
/** The server's job number as the page prints a job's ("P-2001"): a number gets the P- the job head carries. */
const jobLabel = (n: number | string | undefined): string => (typeof n === "number" ? `P-${n}` : String(n ?? ""));

/** The check of every open job with a permit number (permit.record; a General contractor's own jobs only). A person's press; it saves nothing. */
export async function runCheck(): Promise<CheckState> {
  try {
    const b = await api<CheckBody>("POST", "/api/permit-checks", {});
    const rows: CheckRow[] = [];
    for (const c of b.changes ?? []) {
      const r = lookResult(c.result ?? {});
      rows.push({ head: `${jobLabel(c.jobNumber)} · No. ${c.permitNumber ?? ""}`, src: c.cityNote ?? "", changes: r.changes.map((x) => changeLine(x)), token: r.token, used: false });
    }
    for (const u of b.unchanged ?? []) rows.push({ head: `${jobLabel(u.jobNumber)} · No. ${u.permitNumber ?? ""}`, src: "", changes: [], token: null, used: false });
    return {
      running: false, unavailable: b.unavailable === true && rows.length === 0, rows, credit: text(b.credit),
      noted: (b.notes ?? []).map((n) => `${jobLabel(n.jobNumber)}${n.permitNumber ? ` · No. ${n.permitNumber}` : ""}: ${n.message ?? ""}`),
    };
  } catch (e) {
    return { running: false, unavailable: false, rows: [], noted: [e instanceof ApiError ? e.message : t("That could not be saved. Try again.")], credit: null };
  }
}

const FIELD: Record<string, () => string> = { permitNumber: () => t("Number"), status: () => t("Status"), appliedOn: () => t("Applied on"), issuedOn: () => t("Issued on"), finaledOn: () => t("Finaled on") };
const STATE_WORD: Record<string, () => string> = {
  drafted: () => t("Drafted"), applied: () => t("Applied"), pulled: () => t("Pulled"), posted: () => t("Posted"), inspection_scheduled: () => t("Inspection scheduled"), completed: () => t("Completed"),
};
/** One change a result would make: "Status: Applied → Pulled". A value not on the record reads "not entered". */
export function changeLine(c: { field: string; from: string | null; to: string }): string {
  const word = (v: string | null): string => (v === null ? t("not entered") : (STATE_WORD[v]?.() ?? v));
  return `${FIELD[c.field]?.() ?? c.field}: ${word(c.from)} → ${word(c.to)}`;
}

/** "Use all" or one row: the server saves each sealed result as its own permit record; one that cannot be saved is listed and the rest go on. */
export async function runCheckUse(tokens: string[], key: string): Promise<{ saved: number; skipped: Array<{ n: number; reason: string }>; failed?: Outcome }> {
  try {
    const r = await api<{ saved?: unknown[]; skipped?: Array<{ n: number; reason: string }> }>("POST", "/api/permit-checks/use-all", { idempotencyKey: key, tokens });
    return { saved: Array.isArray(r.saved) ? r.saved.length : 0, skipped: Array.isArray(r.skipped) ? r.skipped : [] };
  } catch (e) {
    return { saved: 0, skipped: [], failed: failed(e) };
  }
}
