// The Lead page's writes (A29 T4): the calls that change the lead, as functions of an injected `fetch` so the tests run them without a network. Each one first asks
// the gate (`allowed`): the server's `may` flag for that write, and never while the Owner is viewing as someone else; a refused write sends nothing. The routes read no
// idempotency key (server/projects.ts, commission.ts, properties.ts), so none is sent: a write that changes a record sends the `revision` the person read (invariant 7),
// and the page keeps a press in flight once (Lead.tsx). A 409 whose code is stale_revision is the stale alert; any other 409 (cancelled, deleted, arrived) is a refusal.
// Held, each an open item in docs/briefs/a29-lead-screen.md: sending a text or an email, the visit kind and its outcomes, lifting an opt-out.
import { type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import type { MemberRole } from "../../../lib/viewer";
import type { MayV } from "./bag";
import { t } from "./words";

export type Fetch = typeof fetch;
export type Done<T = unknown> =
  | { ok: true; body: T }
  | { ok: false; status: number; code: string; message: string; details?: { changedBy?: string | null; changedAt?: string | null }; warnings?: WarningView[] };

/** Who is asking: the server's `may` for this job, whether the Owner is viewing as another person, and the role (Lead from also asks for it). */
export interface Gate {
  may: MayV | undefined;
  viewing: boolean;
  role: MemberRole;
}
export type Flag = "manage" | "consent" | "leadFrom" | "language" | "historyConfirm" | "movePin" | "dnc" | "logCall" | "bookVisit";

/** Whether this write may be sent at all. Lead from is the Owner's or an Admin's (the commission lock) as well as the server's flag. */
export function allowed(g: Gate, flag: Flag): boolean {
  if (g.viewing || !g.may) return false;
  if (flag === "leadFrom") return (g.may.leadType ?? g.may.leadFrom) === true && g.role === "owner_admin";
  if (flag === "dnc") return g.may.dnc === true && (g.may.manage === true || g.may.logCall === true); // the opt-out outcome is the visit-and-call right: Sales on a job they own have it
  return g.may[flag] === true;
}

const refuse = (message: string, code = "invalid", status = 400): Done<never> => ({ ok: false, status, code, message });
const denied = (g: Gate): Done<never> =>
  g.viewing ? refuse(t("Nothing is changed while you view as someone else."), "viewing", 403) : refuse(t("Your role does not allow this."), "forbidden", 403);
export const clean = (s: string | null | undefined): string => (s ?? "").trim();

async function send<T>(f: Fetch, method: string, path: string, json?: unknown): Promise<Done<T>> {
  let res: Response;
  try {
    res = await f(path, {
      method,
      credentials: "same-origin",
      headers: { accept: "application/json", ...(json !== undefined ? { "content-type": "application/json" } : {}) },
      body: json === undefined ? undefined : JSON.stringify(json),
    });
  } catch {
    return refuse(t("Nothing was saved. There is no connection."), "offline", 0);
  }
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { message: text };
  }
  // A 409 acknowledge_required is not a refusal: its warnings go to the page, which shows them with an Acknowledge button and sends the same request again.
  const warnings = res.status === 409 && body?.error === "acknowledge_required" && Array.isArray(body?.warnings) ? (body.warnings as WarningView[]) : undefined;
  if (!res.ok) return { ok: false, status: res.status, code: String(body?.error ?? body?.code ?? "error"), message: String(body?.message ?? `Request failed (${res.status}).`), details: body?.details, ...(warnings ? { warnings } : {}) };
  return { ok: true, body: body as T };
}

/** The record changed since it was read (the stale alert). Another 409, such as a cancelled visit, is a plain refusal. */
export const isStale = (r: Done): boolean => !r.ok && r.status === 409 && r.code === "stale_revision";

// ---------- the contact log and the visit ----------

export const CALL_OUTCOMES = ["answered", "no_answer", "left_message", "wrong_number", "call_back_requested"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

/** Log a call (P-17): one outcome and an optional note. */
export async function logCall(f: Fetch, g: Gate, jobId: string, v: { outcome: string; note?: string }): Promise<Done> {
  if (!allowed(g, "logCall")) return denied(g);
  if (!(CALL_OUTCOMES as readonly string[]).includes(v.outcome)) return refuse(t("Choose how the call went."));
  const note = clean(v.note);
  if (note.length > 1000) return refuse(t("The note is too long."));
  return send(f, "POST", `/api/projects/${jobId}/calls`, { outcome: v.outcome, ...(note ? { note } : {}) });
}

const isoOf = (s: string | undefined): string | null => {
  const d = s ? new Date(s) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
};
/** A start (and an end after it) as the server reads them; null with the reason when they cannot be sent. */
function times(startsAt: string, endsAt?: string | null): { startsAt: string; endsAt?: string } | string {
  const s = isoOf(startsAt);
  if (!s) return t("Choose the day and time of the visit.");
  if (!endsAt) return { startsAt: s };
  const e = isoOf(endsAt);
  if (!e || e <= s) return t("The visit ends after it starts.");
  return { startsAt: s, endsAt: e };
}

/** Book a visit (P-20): it starts as proposed. */
export async function bookVisit(f: Fetch, g: Gate, jobId: string, v: { startsAt: string; endsAt?: string | null }): Promise<Done> {
  if (!allowed(g, "bookVisit")) return denied(g);
  const at = times(v.startsAt, v.endsAt);
  if (typeof at === "string") return refuse(at);
  return send(f, "POST", `/api/projects/${jobId}/appointments`, at);
}

/** What a visit write needs of the visit: its id and the revision the person read. */
export interface VisitRef {
  id: string;
  revision?: number;
}
const noRevision = () => refuse(t("This visit could not be read. Reload the page."));

export const CONFIRM_HOWS = ["By phone", "By text", "By email", "In person"] as const;
/** The server keeps one note on a confirmed visit, so how they confirmed leads it: "By text: she wrote back Friday". */
export const confirmNote = (how: string, note?: string): string => (clean(note) ? `${how}: ${clean(note)}` : how);

/** Confirm the visit (PG-CONF): how they confirmed is required, and rides in the visit's note. */
export async function confirmVisit(f: Fetch, g: Gate, visit: VisitRef, v: { how: string; note?: string }): Promise<Done> {
  if (!allowed(g, "bookVisit")) return denied(g);
  if (!(CONFIRM_HOWS as readonly string[]).includes(v.how)) return refuse(t("Choose how they confirmed."));
  if (visit.revision === undefined) return noRevision();
  const note = confirmNote(v.how, v.note);
  if (note.length > 500) return refuse(t("The note is too long."));
  return send(f, "POST", `/api/appointments/${visit.id}/confirm`, { revision: visit.revision, note });
}

/** Arrived: one press. The time is the server's. A second press changes nothing. No revision is sent: the server's answer cannot differ, and a stale one would only refuse the press. */
export async function markArrived(f: Fetch, g: Gate, visit: VisitRef, acknowledge: readonly string[] = []): Promise<Done> {
  if (!allowed(g, "bookVisit")) return denied(g);
  // A visit that was cancelled asks first (409 acknowledge_required: arriving at it books it again); the fingerprints the person pressed ride in `acknowledge`.
  return send(f, "POST", `/api/appointments/${visit.id}/arrived`, acknowledge.length ? withAcknowledged({}, acknowledge) : {});
}

/** Cancel the visit: a reason is required. */
export async function cancelVisit(f: Fetch, g: Gate, visit: VisitRef, reason: string, acknowledge: readonly string[] = []): Promise<Done> {
  if (!allowed(g, "bookVisit")) return denied(g);
  if (!clean(reason)) return refuse(t("Say why the visit is cancelled."));
  if (clean(reason).length > 500) return refuse(t("The reason is too long."));
  if (visit.revision === undefined) return noRevision();
  const body = { revision: visit.revision, reason: clean(reason) };
  return send(f, "POST", `/api/appointments/${visit.id}/cancel`, acknowledge.length ? withAcknowledged(body, acknowledge) : body);
}

/** Reschedule: the old time is cancelled and the new one is linked to it. */
export async function rescheduleVisit(f: Fetch, g: Gate, visit: VisitRef, v: { startsAt: string; endsAt?: string | null }, acknowledge: readonly string[] = []): Promise<Done> {
  if (!allowed(g, "bookVisit")) return denied(g);
  const at = times(v.startsAt, v.endsAt);
  if (typeof at === "string") return refuse(at);
  if (visit.revision === undefined) return noRevision();
  const body = { revision: visit.revision, ...at };
  return send(f, "POST", `/api/appointments/${visit.id}/reschedule`, acknowledge.length ? withAcknowledged(body, acknowledge) : body);
}

/** Do not contact: an opt_out outcome on the job (the do-not-contact stop on a whole customer is customers.ts, not this page). It needs the dnc flag and the right to record an outcome on the job (manage, or logCall for Sales on their own job). */
export async function doNotContact(f: Fetch, g: Gate, jobId: string, v: { note?: string }): Promise<Done> {
  if (!allowed(g, "dnc")) return denied(g);
  const note = clean(v.note);
  if (note.length > 1000) return refuse(t("The note is too long."));
  return send(f, "POST", `/api/projects/${jobId}/outcomes`, { kind: "opt_out", ...(note ? { note } : {}) });
}

// ---------- consent, language, lead from, restore ----------

export type Channel = "call" | "text" | "email";
/** What a consent write needs of the contact point. */
export interface PointRef {
  id: string;
  kind: string;
  revision?: number;
}
const CONSENT_KEY: Record<Channel, string> = { call: "consentCall", text: "consentText", email: "consentEmail" };

/** Record one channel's answer (Owner or Admin). The server holds yes or no only: "unknown" is never sent, and a phone holds call and text, an email holds email. */
export async function recordConsent(f: Fetch, g: Gate, point: PointRef, channel: Channel, value: boolean | "unknown"): Promise<Done> {
  if (!allowed(g, "consent")) return denied(g);
  if (typeof value !== "boolean") return refuse(t("Choose yes or no. A recorded answer is not set back to unknown."));
  if ((point.kind === "email") !== (channel === "email")) return refuse(t("That number or address does not hold this choice."));
  if (point.revision === undefined) return refuse(t("This contact could not be read. Reload the page."));
  return send(f, "POST", `/api/contact-points/${point.id}/consent`, { [CONSENT_KEY[channel]]: value, revision: point.revision });
}

/** What the contact write needs of the primary contact: the contact's id-less revision and each point the person read. */
export interface ContactRef {
  revision?: number;
  phone: { revision?: number } | null;
  email: { revision?: number } | null;
}
export interface ContactEdit {
  name: string;
  phone: string;
  email: string;
}
export interface ContactSaved {
  consentReset: string[];
}
const PHONE_RE = /^\d{10}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phoneDigits = (s: string) => {
  const d = s.replace(/\D/g, "");
  return d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
};
/** What is wrong with the typed contact, per field, in the design's own words ({} when nothing is). A phone or email may be cleared: the server warns that the consent goes with it. */
export function contactProblems(v: ContactEdit, _has?: { phone: boolean; email: boolean }): Record<string, string> {
  const E: Record<string, string> = {};
  if (!clean(v.name)) E.name = t("Enter the name.");
  if (clean(v.phone) && !PHONE_RE.test(phoneDigits(clean(v.phone)))) E.phone = t("Enter a 10-digit phone, like (605) 555-0129.");
  if (clean(v.email) && !EMAIL_RE.test(clean(v.email))) E.email = t("Enter an email like name@example.com.");
  return E;
}

/** Edit the primary contact (Owner or Admin): only what changed is sent, each with the revision the person read. A changed or added phone or email starts with no consent. */
export async function editContact(f: Fetch, g: Gate, jobId: string, cur: ContactRef & { name: string; phoneValue: string; emailValue: string }, v: ContactEdit, acknowledge: readonly string[] = []): Promise<Done<ContactSaved>> {
  if (!allowed(g, "consent")) return denied(g);
  const E = contactProblems(v);
  const first = Object.values(E)[0];
  if (first) return refuse(first);
  const body: Record<string, unknown> = {};
  if (clean(v.name) !== cur.name) Object.assign(body, { name: clean(v.name), revision: cur.revision });
  // An emptied field clears the value (an empty string): the server asks for an Acknowledge first, because the consent is cleared with it.
  if (clean(v.phone) ? clean(v.phone) !== cur.phoneValue : cur.phone && cur.phoneValue) Object.assign(body, { phone: clean(v.phone), ...(cur.phone ? { phoneRevision: cur.phone.revision } : {}) });
  if (clean(v.email) ? clean(v.email) !== cur.emailValue : cur.email && cur.emailValue) Object.assign(body, { email: clean(v.email), ...(cur.email ? { emailRevision: cur.email.revision } : {}) });
  if (!Object.keys(body).length) return { ok: true, body: { consentReset: [] } };
  if (("name" in body && cur.revision === undefined) || ("phoneRevision" in body && body.phoneRevision === undefined) || ("emailRevision" in body && body.emailRevision === undefined)) return refuse(t("This contact could not be read. Reload the page."));
  return send(f, "POST", `/api/projects/${jobId}/contact`, acknowledge.length ? withAcknowledged(body, acknowledge) : body);
}

/** The sales language (W40): a note is required, and the change is kept in the history. */
export async function setSalesLanguage(f: Fetch, g: Gate, job: { id: string; revision: number }, language: "en" | "es", note: string): Promise<Done> {
  if (!allowed(g, "language")) return denied(g);
  if (language !== "en" && language !== "es") return refuse(t("Choose the other language to make a change."));
  if (!clean(note)) return refuse(t("Enter a short note."));
  if (clean(note).length > 300) return refuse(t("The note is too long."));
  return send(f, "POST", `/api/projects/${job.id}/sales-language`, { salesLanguage: language, note: clean(note), revision: job.revision });
}

/** Lead from: the Owner or an Admin only, with a reason. The route reads no revision. */
export async function setLeadFrom(f: Fetch, g: Gate, jobId: string, leadType: "company" | "found", reason: string): Promise<Done> {
  if (!allowed(g, "leadFrom")) return denied(g);
  if (leadType !== "company" && leadType !== "found") return refuse(t("Choose the other value to make a change."));
  if (!clean(reason)) return refuse(t("Enter the reason."));
  if (clean(reason).length > 300) return refuse(t("The reason is too long."));
  return send(f, "POST", `/api/projects/${jobId}/lead-type`, { leadType, reason: clean(reason) });
}

/** Put a retired lead back in the pipeline, with a reason. */
export async function restoreJob(f: Fetch, g: Gate, job: { id: string; revision: number }, reason: string): Promise<Done> {
  if (!allowed(g, "manage")) return denied(g);
  if (!clean(reason)) return refuse(t("Say why the lead is restored."));
  if (clean(reason).length > 500) return refuse(t("The reason is too long."));
  return send(f, "POST", `/api/projects/${job.id}/restore`, { reason: clean(reason), revision: job.revision });
}

// ---------- the roof history (server/properties.ts) ----------

export interface HistorySourceIn {
  kind: string;
  givenBy: string;
  claim?: string;
  evidence?: string;
}
const sourceBody = (s: HistorySourceIn) => ({ kind: clean(s.kind), givenBy: clean(s.givenBy), ...(clean(s.claim) ? { claim: clean(s.claim) } : {}), ...(clean(s.evidence) ? { evidence: clean(s.evidence) } : {}) });
const sourceProblem = (s: HistorySourceIn): string | null => (!clean(s.kind) ? t("Choose the kind of source.") : !clean(s.givenBy) ? t("Say who gave it.") : null);

/** A roof history entry with its first source. */
export async function addHistoryEntry(f: Fetch, g: Gate, propertyId: string, v: { year: string; work: string; detail?: string; source: HistorySourceIn }): Promise<Done> {
  if (!allowed(g, "movePin")) return denied(g);
  if (!/^\d{4}$/.test(clean(v.year))) return refuse(t("Enter a four-digit year, like 2011."));
  if (!clean(v.work)) return refuse(t("Enter the work, like Full replacement."));
  const bad = sourceProblem(v.source);
  if (bad) return refuse(bad);
  return send(f, "POST", `/api/properties/${propertyId}/history`, { year: clean(v.year), work: clean(v.work), ...(clean(v.detail) ? { detail: clean(v.detail) } : {}), source: sourceBody(v.source) });
}

/** Another source for an entry: two that disagree make a conflict the Owner or an Admin settles. */
export async function addHistorySource(f: Fetch, g: Gate, entryId: string, source: HistorySourceIn): Promise<Done> {
  if (!allowed(g, "movePin")) return denied(g);
  const bad = sourceProblem(source);
  if (bad) return refuse(bad);
  return send(f, "POST", `/api/history/${entryId}/sources`, sourceBody(source));
}

/** Choose which source the entry stands on (Owner or Admin), with a reason. */
export async function chooseHistorySource(f: Fetch, g: Gate, entry: { id: string; revision?: number }, sourceId: string, reason: string): Promise<Done> {
  if (!allowed(g, "historyConfirm")) return denied(g);
  if (!sourceId) return refuse(t("Choose a source."));
  if (!clean(reason)) return refuse(t("Say why this source is the one."));
  if (entry.revision === undefined) return refuse(t("This entry could not be read. Reload the page."));
  return send(f, "POST", `/api/history/${entry.id}/select`, { sourceId, reason: clean(reason), revision: entry.revision });
}
