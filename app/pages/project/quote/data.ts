// The Quote page's data (A31a P1): one page load reads the job's head (GET /api/projects/:id), the frame's step (the Overview read, A28), the quote
// (GET /api/projects/:id/quote: the versions, what the role may do, `amountsWithheld`), the version being read (GET /api/quote-versions/:id: the view,
// `approvable`, the warnings, `changedPrices`, `customerPreview`, `signedCopy`), the job's deliveries, what the role may open (GET /api/me/access), the
// model file (A28's read) and, for a role that prepares, the live draft (its sections for the prepare sheet). On the client, as the Overview's are, so
// the loading and unavailable states can be reached. The calls that change something are functions of an injected `fetch`, so the tests run them
// without a network.
//
// The server's bodies are typed here, not imported: the quote routes' `detail()` is not exported, and every amount-bearing field is optional. A
// field that is absent was withheld (the General contractor's body, a Sales job that is not theirs: `amountsWithheld`); `{known: false}` is an
// unknown. The page never turns the first into the second, and never does money arithmetic: a total is the engine's text.
import { useCallback, useEffect, useState } from "react";

import type { VersionComparison } from "@rooftec/domain";

import type { DeliveryView } from "../../../components/agreement/view";
import type { DraftQuoteData, MaybeView, WarningView } from "../../../components/measurements/view";
import type { DocumentLineView, PricingMode, VersionState } from "../../../components/quote/view";
import { type WarningView as AckWarning, withAcknowledged } from "../../../lib/acknowledge";
import { api, ApiError, newKey } from "../../../lib/api";
import type { MemberRole } from "../../../lib/viewer";
import type { Done, JobHead, OverviewBody } from "../overview/data";
import { sha256Hex } from "../overview/data";
import { t } from "./words";

export type { Done, JobHead, MaybeView, OverviewBody, WarningView, DeliveryView, VersionComparison };

/** One read: still loading, cannot be read (error), refused (403), not there (404), or the answer. */
export type Load<T> = "loading" | "unavailable" | "denied" | "missing" | T;

export interface Person {
  userId: string;
  name: string | null;
  at: string;
}

/** A version as GET /quote lists it and GET /quote-versions/:id heads it. `total` is absent when the amount was withheld. */
export interface QuoteVersionHead {
  id: string;
  optionId: string;
  optionPosition: number;
  optionName: string;
  number: number;
  supersedesId: string | null;
  amendsId: string | null;
  state: VersionState;
  stateReason: string | null;
  withdrawn: boolean;
  superseded: boolean;
  /** Advisory: the version no longer matches the live measurements, prices or products. Null for a version that gets no flag; absent on a mutation's reply. */
  outOfDate?: { known: true; value: boolean; reasons: string[] } | null;
  expired: MaybeView<boolean>;
  pricing: { mode: PricingMode; basis: "cash" | "insurance" | null };
  total?: MaybeView<string>;
  /** "YYYY-MM-DD", or why not: "unset (CLK-10)" or "set when Owner/Admin approves". */
  validUntil: MaybeView<string>;
  documentSha256: string | null;
  snapshotSha256: string;
  pricedAt?: string;
  prepared: Person | null;
  approved: Person | null;
  issued: Person | null;
  closed: Person | null;
  accepted: Person | null;
  revision: number;
}

export interface QuotePageBody {
  project: { id: string; propertyId: string; addressLine: string | null; unit: string | null; city: string | null };
  can: { prepare: boolean; priceFinal: boolean; approve: boolean; accept: boolean; costs: boolean; send: boolean };
  options: { id: string; position: number; name: string; createdAt: string }[];
  versions: QuoteVersionHead[];
  /** Set by the server on a job whose amounts the person may not read (Sales, on a job another rep sold). */
  amountsWithheld?: true;
}

export interface ChangedPriceView {
  id: string;
  what: string;
  default?: MaybeView<string>;
  value?: string;
  by: string | null;
  at: string | null;
  isCost: boolean;
  amountHidden: boolean;
  reason?: string;
}

/** What the page reads of a section of the version's frozen draft (the engine's QuoteSection, with every amount optional). */
export interface SectionBody {
  id: string;
  name: string;
  scope: { kind: "in-scope" } | { kind: "excluded"; reason: string } | { kind: "unsupported"; system: string | null };
  pitch: { kind: "exact"; rise: string } | { kind: "range"; low: string; high: string; highInclusive: boolean } | { kind: "unknown" };
  area: { squares: MaybeView<string> };
  customer?: { cash?: { total?: MaybeView<string> }; insurance?: { total?: MaybeView<string> } } | null;
  labor?: MaybeView<string> | null;
}

export interface VersionViewBody {
  showsCosts?: boolean;
  pricing?: { mode: PricingMode; basis?: "cash" | "insurance"; total?: string };
  base?: MaybeView<string>;
  extras?: { description: string; amount?: string }[];
  total?: MaybeView<string>;
  workNotIncluded?: { excluded: { name: string; reason: string }[]; typed: string[] };
  approvable?: { ok: boolean; reasons: string[] };
  warnings?: WarningView[];
  draft?: {
    sections: SectionBody[];
    laborSquares?: { knownPart: string; total?: MaybeView<string> };
    directRate?: { billableSquares?: DraftQuoteData["directRate"]["billableSquares"]; cash?: { baseKnownPart?: string }; insurance?: { baseKnownPart?: string } };
    labor?: DraftQuoteData["labor"];
  };
  internal?: { laborOverrides: { sectionId: string; amount: string; reason: string }[]; steepAddOns: { sectionId: string; perSquare: string; reason: string }[] };
}

export type SignedCopyBody = { attached: false } | { attached: true; id: string; method: string; mediaType: string; byteSize: number; sha256: string; by: { userId: string; name: string | null }; at: string };

export interface QuoteDetail {
  version: QuoteVersionHead;
  changedPrices?: ChangedPriceView[];
  view?: VersionViewBody;
  warnings: WarningView[];
  approvable: { ok: boolean; reasons: string[] };
  /** Absent for a role that may not read amounts (a General contractor, a withheld Sales job). */
  customerPreview?: { fromStoredDocument: boolean; lines: DocumentLineView[]; unprintable: string[]; advice: string[] };
  signedCopy: SignedCopyBody;
  hashes?: { snapshotSha256: string; documentSha256: string | null };
  changeOrder?: unknown;
}

export interface ModelFileBody {
  sha256: string;
  attachedByName?: string | null;
}

export interface QuoteData {
  head: Load<JobHead>;
  /** The frame's step, accountable and next action (the Overview read). Only the frame uses it. */
  overview: Load<OverviewBody>;
  quote: Load<QuotePageBody>;
  /** The version being read: the one picked, else the newest of option 1. null: the job has no version. */
  detail: Load<QuoteDetail> | null;
  deliveries: Load<{ deliveries: DeliveryView[] }>;
  /** The live draft, read only by a role that prepares: its sections for the prepare sheet. */
  draft: DraftQuoteData | null;
  model: ModelFileBody | null;
  /** The role's level on each access area (GET /api/me/access). null until read. */
  levels: Record<string, string> | null;
  /** A General contractor only: the job's live assignment is his. null: not read yet, or not a General contractor. */
  assignedToMe: boolean | null;
  /** The comparison the person asked for. null: none asked. */
  compare: Load<VersionComparison> | null;
}

export const LOADING: QuoteData = { head: "loading", overview: "loading", quote: "loading", detail: null, deliveries: "loading", draft: null, model: null, levels: null, assignedToMe: null, compare: null };

/** The newest version of option 1: the one the page reads when none is picked. */
export function currentOf(q: QuotePageBody): QuoteVersionHead | null {
  const first = q.options.find((o) => o.position === 1)?.id ?? q.options[0]?.id ?? null;
  const own = q.versions.filter((v) => v.optionId === first && v.amendsId === null);
  return own.length ? own[own.length - 1]! : null;
}

async function read<T>(call: Promise<T>): Promise<Load<T>> {
  try {
    const body = await call;
    return body === null || typeof body !== "object" ? "unavailable" : body;
  } catch (e) {
    return e instanceof ApiError && e.status === 403 ? "denied" : e instanceof ApiError && e.status === 404 ? "missing" : "unavailable";
  }
}

/**
 * The page's reads. `picked` is the version id the person chose ("" for the newest). The detail follows the quote: it is read once the versions are
 * known, and again when the pick changes or `reload` runs. Every read ends with the effect (an aborted one sets nothing).
 */
export function useQuoteData(jobId: string, who: { userId: string; role: MemberRole }, picked: string): { data: QuoteData; reload: () => void; loadCompare: (a: string, b: string) => void; clearCompare: () => void; fetchedAt: Date | null } {
  const [data, setData] = useState<QuoteData>(LOADING);
  /** When the quote was last read whole: the offline "As of" line says it. */
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  const [n, setN] = useState(0);
  const { userId, role } = who;
  useEffect(() => {
    const ctl = new AbortController();
    const set = (patch: Partial<QuoteData>) => !ctl.signal.aborted && setData((d) => ({ ...d, ...patch }));
    // A reload (a pick, an action) keeps what is drawn and reads the version again; a new job mounts a new page (the route keys it by the job).
    setData((d) => (d.quote === "loading" ? d : { ...d, detail: "loading", compare: null }));
    void read(api<JobHead>("GET", `/api/projects/${jobId}`, undefined, ctl.signal)).then((head) => set({ head }));
    void read(api<OverviewBody>("GET", `/api/projects/${jobId}/overview`, undefined, ctl.signal)).then((overview) => set({ overview }));
    void read(api<{ deliveries: DeliveryView[] }>("GET", `/api/projects/${jobId}/deliveries`, undefined, ctl.signal)).then((deliveries) => set({ deliveries }));
    void api<{ areas: Array<{ area: string; level: string }> }>("GET", "/api/me/access", undefined, ctl.signal)
      .then((a) => set({ levels: Object.fromEntries(a.areas.map((x) => [x.area, x.level])) }))
      .catch(() => set({ levels: null }));
    void api<{ modelFile: ModelFileBody | null }>("GET", `/api/projects/${jobId}/model-file`, undefined, ctl.signal)
      .then((m) => set({ model: m.modelFile }))
      .catch(() => set({ model: null }));
    if (role === "general_contractor") {
      void api<{ current: { generalContractor: { userId: string } } | null }>("GET", `/api/projects/${jobId}/gc-assignment`, undefined, ctl.signal)
        .then((a) => set({ assignedToMe: a.current?.generalContractor.userId === userId }))
        .catch(() => set({ assignedToMe: false }));
    }
    void read(api<QuotePageBody>("GET", `/api/projects/${jobId}/quote`, undefined, ctl.signal)).then(async (quote) => {
      set({ quote });
      if (!ctl.signal.aborted && typeof quote !== "string") setFetchedAt(new Date());
      if (typeof quote === "string") return set({ detail: null });
      if (quote.amountsWithheld && role !== "general_contractor") return set({ detail: null, draft: null });
      const pick = picked && quote.versions.some((v) => v.id === picked) ? picked : currentOf(quote)?.id ?? null;
      if (!pick) set({ detail: null });
      else set({ detail: await read(api<QuoteDetail>("GET", `/api/quote-versions/${pick}`, undefined, ctl.signal)) });
      if (quote.can.prepare) {
        try {
          set({ draft: await api<DraftQuoteData>("GET", `/api/projects/${jobId}/draft-quote`, undefined, ctl.signal) });
        } catch {
          set({ draft: null });
        }
      }
    });
    return () => ctl.abort();
  }, [jobId, userId, role, picked, n]);
  const loadCompare = useCallback((a: string, b: string) => {
    setData((d) => ({ ...d, compare: "loading" }));
    void read(api<{ compare: VersionComparison }>("GET", `/api/quote-versions/${a}/compare/${b}`)).then((r) => setData((d) => ({ ...d, compare: typeof r === "string" ? r : r.compare })));
  }, []);
  const clearCompare = useCallback(() => setData((d) => ({ ...d, compare: null })), []);
  return { data, reload: useCallback(() => setN((x) => x + 1), []), loadCompare, clearCompare, fetchedAt };
}

// ---------- calls that change something ----------

type Fetch = typeof fetch;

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
  if (!res.ok) {
    const failed = { ok: false as const, status: res.status, code: String(body?.error ?? body?.code ?? "error"), message: String(body?.message ?? `Request failed (${res.status}).`), details: body?.details };
    // A warning the person may acknowledge (docs/spec/acknowledge.md) rides along with its list.
    return (failed.code === "acknowledge_required" && Array.isArray(body?.warnings) ? { ...failed, warnings: body.warnings } : failed) as Done<T>;
  }
  return { ok: true, body: body as T };
}

/** The money a person typed ("8,950.00", "$8950") as the API's dollars text ("8950.00"), or the reason it is refused. Text in, text out: never a number. */
export function typedDollars(typed: string): { ok: true; text: string } | { ok: false; message: string } {
  const s = String(typed ?? "").trim().replace(/^\$/, "").replace(/\s/g, "");
  if (!s) return { ok: false, message: t("Enter the amount.") };
  if (/^\d+,\d{1,2}$/.test(s) || /\.\d{3},\d{1,2}$/.test(s)) return { ok: false, message: t("Use a point: 8,950.00") };
  if (!/^(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/.test(s)) return { ok: false, message: t("Enter dollars like 8,950.00") };
  const text = s.replace(/,/g, "");
  if (!/[1-9]/.test(text)) return { ok: false, message: t("Enter an amount above $0.00.") };
  return { ok: true, text };
}

export { typedDay } from "@rooftec/domain";

export type PricingChoice = { mode: "direct-rate"; basis: "cash" | "insurance" } | { mode: "cost-derived" } | { mode: "final-entered"; total: string };

export interface PrepareInput {
  idempotencyKey: string;
  /** The newest version of the option the person read, or null for the first. */
  expectedHeadVersionId: string | null;
  pricing: PricingChoice;
  extras: { description: string; amount: string }[];
  workNotIncluded: string[];
  laborOverrides: { sectionId: string; amount: string; reason: string }[];
  steepAddOns: { sectionId: string; perSquare: string; reason: string }[];
  /** Fingerprints of the warnings the person pressed Acknowledge on (docs/spec/acknowledge.md); absent on the first ask. */
  acknowledge?: readonly string[];
}

/** A body with the fingerprints the person acknowledged; with none it is left exactly as it was. */
const ackedBody = <T extends Record<string, unknown>>(body: T, fingerprints: readonly string[] | undefined): T => (fingerprints && fingerprints.length > 0 ? withAcknowledged(body, fingerprints) : body);

/** The prepare request's body, as the route takes it. */
export const prepareBody = (i: PrepareInput): Record<string, unknown> => ackedBody({
  idempotencyKey: i.idempotencyKey,
  expectedHeadVersionId: i.expectedHeadVersionId,
  pricing: i.pricing,
  extras: i.extras,
  workNotIncluded: i.workNotIncluded,
  laborOverrides: i.laborOverrides,
  steepAddOns: i.steepAddOns,
}, i.acknowledge);

/** What approving a version needs: the id, the revision and the snapshot hash the person reviewed. */
export interface VersionRef {
  id: string;
  revision: number;
  snapshotSha256: string;
}

/** Prepare a version (the Owner, an Admin, the Project manager, Sales): the created version's body is returned. A retry with the same key and request gets the same version. */
export async function prepareVersion(projectId: string, i: PrepareInput, f: Fetch): Promise<Done<QuoteDetail>> {
  const r = await send<QuoteDetail>(f, "POST", `/api/projects/${projectId}/quote-versions`, { json: prepareBody(i) });
  // The request may have reached the server before the answer was lost, so "nothing was saved" would be a guess: say what is known, and that the retry is safe.
  return !r.ok && r.code === "offline" ? { ...r, message: t("The answer did not arrive, so the version may have been made. Reload the page to see; trying again uses the same request and makes no second version.") } : r;
}

export const refOf = (d: QuoteDetail): VersionRef => ({ id: d.version.id, revision: d.version.revision, snapshotSha256: d.version.snapshotSha256 });

/** Approve a version with the date typed on the sheet ("YYYY-MM-DD"; null leaves the company's price-hold days to the server). */
export async function approveVersion(v: VersionRef, validUntil: string | null, f: Fetch, acknowledged: readonly string[] = []): Promise<Done<{ version: QuoteVersionHead; documentSha256: string }>> {
  return send(f, "POST", `/api/quote-versions/${v.id}/approve`, {
    json: { revision: v.revision, snapshotSha256: v.snapshotSha256, ...(validUntil ? { validUntil } : {}), ...(acknowledged.length > 0 ? withAcknowledged({}, acknowledged) : {}) },
  });
}

/** The warnings a refused write asks the person to acknowledge, or null when the answer is anything else (see app/lib/acknowledge.ts). */
export function warningsOf(r: Done<unknown>): AckWarning[] | null {
  return !r.ok && r.code === "acknowledge_required" ? ((r as { warnings?: AckWarning[] }).warnings ?? null) : null;
}

/**
 * The typed work-not-included lines of the newest version (the head), which a new version starts from: the server freezes exactly what a request sends and
 * never copies the head forward, so a version prepared without them prints "None listed." The page's own read is used when it is the head; otherwise the head is read.
 * Extras are not carried: they add to a typed total (quote.ts: base + extrasTotal), so carrying them would change the price the person typed.
 */
export async function headTypedLines(headId: string | null, shown: QuoteDetail | null, f: Fetch): Promise<Done<string[]>> {
  if (!headId) return { ok: true, body: [] };
  const d: Done<QuoteDetail> = shown?.version.id === headId && shown.view ? { ok: true, body: shown } : await send<QuoteDetail>(f, "GET", `/api/quote-versions/${headId}`);
  if (!d.ok) return { ...d, message: LINES_UNREAD() };
  return { ok: true, body: d.body.view?.workNotIncluded?.typed ?? [] };
}

/** Whether the Prepare sheet has the head's typed lines: "pending" while the read runs, "unread" when it failed, "read" once it came back. */
export type PrepLines = "pending" | "unread" | "read";
const LINES_UNREAD = () => t("The work-not-included lines of the current version could not be read, so nothing was prepared. Reload the page and try again.");
/** What a finished read does to the Prepare sheet: its state, the box (an already typed box is kept) and the message. Only a read that came back opens the gate. */
export function prepLinesFrom(r: Done<string[]>, box: string): { state: PrepLines; box: string; error: string } {
  if (!r.ok) return { state: "unread", box, error: r.message };
  return { state: "read", box: box.trim() ? box : r.body.join("\n"), error: "" };
}
/** The message that stops "Prepare version N" while the head's lines are not read (an empty box would then be sent as an empty list); null when it may go. A box the person clears after a read is theirs: it sends []. */
export function prepLinesGate(state: PrepLines): string | null {
  return state === "read" ? null : LINES_UNREAD();
}

/** The typed lines of the "Work not included" box: one per line, trimmed, blanks dropped. A box the person cleared is []. */
export function notInclLines(box: string): string[] {
  return box.split("\n").map((l) => l.trim()).filter(Boolean);
}

/**
 * The typed price from one head: the head id read once by the caller is the one the lines are read from, the one the prepare expects and the one in the key.
 * A draft already prepared is only approved, so its lines are not read again.
 */
export async function typedPriceFromHead(
  a: { projectId: string; head: string | null; shown: QuoteDetail | null; total: string; validUntil: string | null; key: string; prepared?: VersionRef | null },
  f: Fetch,
): Promise<{ prepared: VersionRef | null; done: Done<unknown> }> {
  let lines: string[] = [];
  if (!a.prepared) {
    const r = await headTypedLines(a.head, a.shown, f);
    if (!r.ok) return { prepared: null, done: r };
    lines = r.body;
  }
  return typedFinalPrice({ projectId: a.projectId, headId: a.head, total: a.total, validUntil: a.validUntil, key: a.key, workNotIncluded: lines, prepared: a.prepared ?? null }, f);
}

/**
 * The typed final price: prepare a final-entered version, then approve it. When prepare succeeds and approve does not, `prepared` still comes back so
 * the page shows that draft with the approve error on it; a retry passes it as `prepared` and only approves: it never prepares a second version.
 */
export async function typedFinalPrice(
  a: { projectId: string; headId: string | null; total: string; validUntil: string | null; key: string; workNotIncluded: string[]; prepared?: VersionRef | null; reason?: string },
  f: Fetch,
): Promise<{ prepared: VersionRef | null; done: Done<unknown> }> {
  let ref = a.prepared ?? null;
  if (!ref) {
    const made = await prepareVersion(
      a.projectId,
      { idempotencyKey: a.key, expectedHeadVersionId: a.headId, pricing: { mode: "final-entered", total: a.total }, extras: [], workNotIncluded: a.workNotIncluded, laborOverrides: [], steepAddOns: [] },
      f,
    );
    if (!made.ok) return { prepared: null, done: made };
    ref = refOf(made.body);
  }
  return { prepared: ref, done: await approveVersion(ref, a.validUntil, f) };
}

/** Return a version to its preparer (the Owner, an Admin, the Project manager), or void it (the Owner or an Admin), with the reason typed. */
export async function returnVersion(v: Pick<VersionRef, "id" | "revision">, reason: string, f: Fetch): Promise<Done> {
  return send(f, "POST", `/api/quote-versions/${v.id}/return`, { json: { reason, revision: v.revision } });
}
export async function voidVersion(v: Pick<VersionRef, "id" | "revision">, reason: string, f: Fetch): Promise<Done> {
  return send(f, "POST", `/api/quote-versions/${v.id}/void`, { json: { reason, revision: v.revision } });
}
/** The customer's no, with what they said (the Owner or an Admin; an approved or issued version). */
export async function declineVersion(v: Pick<VersionRef, "id" | "revision">, reason: string, f: Fetch): Promise<Done> {
  return send(f, "POST", `/api/quote-versions/${v.id}/decline`, { json: { reason, revision: v.revision } });
}
/** The preparer takes back a version still waiting for approval. */
export async function withdrawVersion(id: string, f: Fetch, reason?: string): Promise<Done> {
  return send(f, "POST", `/api/quote-versions/${id}/withdraw`, { json: reason?.trim() ? { reason: reason.trim() } : {} });
}

/** The design's four ways a customer accepts, in the order it draws them. */
export const ACCEPT_WAYS = ["Signed paper", "Email reply", "Text reply", "In person"] as const;
export type AcceptWay = (typeof ACCEPT_WAYS)[number];

/** The longest acceptance note the accept route takes. */
export const ACCEPT_NOTE_MAX = 500;

/**
 * The design's four ways onto the engine's three methods (A31a dated reading, for Carson): signed paper is `signed_paper`; `signed_pdf_returned` only
 * when a signed PDF file is attached to the version; an email or text reply, or in person, is `other`, with the way kept in the note (the route
 * needs a note: the typed one, else the way's own words).
 */
export function acceptMethod(way: string, note: string, signed: SignedCopyBody): { method: "signed_paper" | "signed_pdf_returned" | "other"; note: string } {
  const typed = note.trim();
  if (way === "Signed paper") return { method: signed.attached && signed.mediaType === "application/pdf" ? "signed_pdf_returned" : "signed_paper", note: typed.slice(0, ACCEPT_NOTE_MAX) || way };
  // The route holds a note to 500 characters: the way's prefix counts, so the typed part is cut to what is left.
  const prefix = `${way}: `;
  return { method: "other", note: typed ? `${prefix}${typed.slice(0, ACCEPT_NOTE_MAX - prefix.length)}` : way };
}

/** Record the customer's acceptance of an approved or sent version, bound to the document hash on the version. */
export async function acceptVersion(
  v: VersionRef & { documentSha256: string },
  a: { way: string; note: string; signed: SignedCopyBody; key: string; customerAcceptedOn?: string | null; acknowledged?: readonly string[] },
  f: Fetch,
): Promise<Done> {
  const m = acceptMethod(a.way, a.note, a.signed);
  return send(f, "POST", `/api/quote-versions/${v.id}/accept`, {
    json: ackedBody(
      { revision: v.revision, idempotencyKey: a.key, documentSha256: v.documentSha256, method: m.method, note: m.note, ...(a.customerAcceptedOn ? { customerAcceptedOn: a.customerAcceptedOn } : {}) },
      a.acknowledged,
    ),
  });
}

const COPY_TYPES = ["application/pdf", "image/jpeg", "image/png"];
export const COPY_METHODS = { pdf_returned: "A signed PDF the customer sent back", field_form_photo: "A photo of the signed form", paper_in_person: "Signed paper, in person" } as const;
export type CopyMethod = keyof typeof COPY_METHODS;

/** Attach the customer's signed copy of a sent quote (the Owner, an Admin or the member who handed it over). */
export async function uploadSignedCopy(id: string, file: { name: string; type: string; arrayBuffer(): Promise<ArrayBuffer> }, method: CopyMethod, key: string, f: Fetch, acknowledged: readonly string[] = []): Promise<Done> {
  if (!COPY_TYPES.includes(file.type)) return { ok: false, status: 400, code: "invalid", message: t("A PDF, JPEG or PNG.") };
  const bytes = await file.arrayBuffer();
  return send(f, "POST", `/api/quote-versions/${id}/signed-copy`, {
    bytes,
    headers: { "content-type": file.type, "x-rooftec-method": method, "x-rooftec-sha256": await sha256Hex(bytes), "x-rooftec-idempotency-key": key, ...(acknowledged.length > 0 ? { "x-rooftec-acknowledge": acknowledged.join(",") } : {}) },
  });
}

/** The hand-over's three steps on a delivery (the Owner or an Admin; E2 opens them to others): approve the draft, hand it off, record the outcome. */
export const approveDelivery = (id: string, f: Fetch): Promise<Done> => send(f, "POST", `/api/deliveries/${id}/approve`, { json: {} });
export const handoffDelivery = (id: string, f: Fetch): Promise<Done<{ status: string; reason?: string; message?: string | null; uri?: string | null }>> => send(f, "POST", `/api/deliveries/${id}/handoff`, { json: {} });
export const sentDelivery = (d: { id: string; revision: number }, sentAt: string | null, f: Fetch): Promise<Done> =>
  send(f, "POST", `/api/deliveries/${d.id}/outcome`, { json: { outcome: "sent", revision: d.revision, ...(sentAt ? { sentAt } : {}) } });
export const failedDelivery = (d: { id: string; revision: number }, reason: string, f: Fetch): Promise<Done> => send(f, "POST", `/api/deliveries/${d.id}/outcome`, { json: { outcome: "failed", revision: d.revision, reason } });

export { newKey };
