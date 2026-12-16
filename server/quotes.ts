import type express from "express";
import { recordStep } from "./steps";
import type { NextFunction, Request, Response } from "express";
import type pg from "pg";

import {
  type Cents,
  type DocumentContext,
  type DocumentLine,
  type EngineSettings,
  type Entered,
  type ExtraLine,
  type LaborOverride,
  type OverheadOverride,
  type Percent,
  type QuoteChoices,
  type Origin,
  type QuoteSnapshot,
  type QuoteVersionResult,
  type RecipeLineKey,
  type SnapshotProduct,
  type SnapshotSection,
  type SnapshotStructure,
  type SteepAddOn,
  type VersionPricing,
  type VersionState,
  QuoteInputError,
  acceptCheck,
  changeOrderFromCanonical,
  changeOrderLines,
  changeOrderUnprintable,
  customerDocument,
  declineCheck,
  customerFromCanonical,
  customerToCanonical,
  documentFromCanonical,
  documentLines,
  documentToCanonical,
  canonicalJson,
  changedPrices,
  compareVersions,
  type ComparableVersion,
  dollars,
  withoutCostAmounts,
  entered,
  formatDollars,
  formatLongDay,
  freezeQuote,
  type OutOfDateReason,
  quoteOutOfDate,
  percent,
  pinnedIds,
  quoteFromSnapshot,
  requestFingerprint,
  snapshotFromCanonical,
  snapshotToCanonical,
  unprintable,
  unprintableAdvice,
  unprintableCharacters,
} from "@rooftec/domain";

import { type Auth, resolveActor } from "./auth";
import { assertPriceable, recordPriced } from "./change-requests";
import { type DefaultsAsOf, type SettingsFor } from "./settings";
import { type Action, type Actor, authorize, can, HttpError, refuseCustomerPaper } from "./authorize";
import { jobScopeFor } from "./job-scope";
import { requireAcknowledged, type Warning } from "./warnings";
import { noticeVersionEvent } from "./notifications";
import { isUuid, withTenant } from "./db";
import { COST_WARNING_CODES, loadPricingInputs, mayReadCostWarnings, money, percentSetting, shapeDraftQuote } from "./draft-quote";
import { type Handler, headersOf, idParam, oneOf, revision, staleOrMissing, text } from "./http";
import { getProjectRef, maybeView } from "./measurements";
import {
  ANOTHER_ACCEPTED_MESSAGE,
  VERSION_ACCEPTED_MESSAGE,
  acceptChangeVersion,
  changeContract,
  changeDocumentPreview,
  changeOrderView,
  holdDays,
  insertChangeOrder,
  readChangeContract,
  registerChangeOrderRoutes,
  renderChangeDocument,
  signedDollars,
  type ChangeContract,
} from "./change-orders";
import { pdfLines } from "./pdf";
import { rawUpload } from "./raw-upload";
import { renderQuotePdf, sha256Hex } from "./quote-pdf";

/**
 * Quote versions (T12, P04). A version freezes the live inputs once, at prepare: the canonical snapshot (with
 * every measurement and price event it was priced from pinned by id), the customer view, the stored views and
 * the warnings. Nothing is re-priced on read. Owner/Admin approves every version (Dec. 15); approval renders
 * the customer PDF once, stores its bytes and binds document_sha256. Acceptance is Owner/Admin's record of
 * manual evidence bound to that hash (T13's signing replaces it). An accepted version never changes; a change
 * makes a new version (invariant 2), and the database's trigger holds every rule here as well. Each route checks
 * under the project's and then the option's advisory lock and answers 409 for a conflict; the trigger is the
 * backstop (RT409 → 409, with the trigger's own code).
 * Internal figures (VERSION_COST_KEYS) go out only with cost.read and never reach the customer document (C.2).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const HEX64 = /^[0-9a-f]{64}$/;
/** The largest amount a request may carry: $1,000,000,000.00 in cents. */
const MAX_CENTS = 100_000_000_000n;
const LIMITS = { extras: 20, workNotIncluded: 20, adjustments: 100 } as const;
/** Past this many versions in one option the prepare asks the person to acknowledge (Carson, 2026-12-16: a warning, never a wall). */
const MAX_VERSIONS = 100;
/** The options a project holds before the warning, and the ceilings no acknowledgement passes: the database's checks hold the ceilings (migration 350). */
const WARN_OPTIONS = 20;
const CEILING_OPTIONS = 200;
const CEILING_VERSIONS = 1000;

/** A raw upload has no JSON body: the fingerprints of the warnings it acknowledges travel in the header x-rooftec-acknowledge, comma separated. */
function acknowledgeHeader(req: Request): string[] | undefined {
  const h = req.headers["x-rooftec-acknowledge"];
  if (typeof h !== "string" || h.trim() === "") return undefined;
  return h.split(",").map((x) => x.trim()).filter((x) => x !== "");
}

// ---------- locks ----------
// Every prepare, approval, return, void and acceptance takes the project's quote lock, then the option's: the same
// keys, in the same order, as the database's lock_quote_chain() (re-entrant). So a check for an accepted version
// anywhere in the project, or for a successor in the option, sees every move committed before it (review F2).

/** The project's quote lock. */
export async function withProjectLock(c: pg.PoolClient, projectId: string): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended('estimate_project:' || $1::uuid::text, 0))", [projectId]);
}

/** The option's advisory lock, taken after the project's. */
export async function withOptionLock(c: pg.PoolClient, optionId: string): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended($1::uuid::text, 0))", [optionId]);
}

/** A project's option list changes one request at a time. */
async function withProjectOptionsLock(c: pg.PoolClient, projectId: string): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended('estimate_option:' || $1::uuid::text, 0))", [projectId]);
}

// ---------- request parsing ----------

/** Typed text, composed (NFC) as the PDF prints it; refused, naming the characters, when the PDF cannot print it. */
export function printable(value: string, key: string): string {
  const text = value.normalize("NFC");
  const bad = unprintableCharacters(text);
  if (bad.length > 0) {
    throw new HttpError(400, "invalid", `${key} holds ${bad.join(", ")}, which the customer PDF cannot print. Use letters, digits and ordinary punctuation.`);
  }
  return text;
}

/** Trimmed, 1 to max characters, printable. */
function line(body: unknown, key: string, max: number, label = key): string {
  const v = obj(body)[key];
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) throw new HttpError(400, "invalid", `${label} is text of 1 to ${max} characters.`);
  return printable(v.trim(), label);
}

function cents(value: unknown, key: string): Cents {
  if (typeof value !== "string") throw new HttpError(400, "invalid", `${key} is dollars as text, for example "9250.00".`);
  let parsed: Cents;
  try {
    parsed = dollars(value);
  } catch {
    throw new HttpError(400, "invalid", `${key} is dollars with at most 2 decimals; it is never rounded.`);
  }
  if (parsed > MAX_CENTS) throw new HttpError(400, "invalid", `${key} is too large.`);
  return parsed;
}

function percentText(value: unknown, key: string): Percent {
  if (typeof value !== "string") throw new HttpError(400, "invalid", `${key} is a percentage as text, for example "12.5".`);
  let parsed: Percent;
  try {
    parsed = percent(value);
  } catch {
    throw new HttpError(400, "invalid", `${key} is a percentage with at most 4 decimals.`);
  }
  if (parsed >= 10_000_000n) throw new HttpError(400, "invalid", `${key} is too large.`);
  return parsed;
}

function list(body: Record<string, unknown>, key: string, max: number): unknown[] {
  const v = body[key];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > max) throw new HttpError(400, "invalid", `${key} is a list of at most ${max} entries.`);
  return v;
}

export function idempotency(body: Record<string, unknown>, key = "idempotencyKey"): string {
  const v = body[key];
  if (typeof v !== "string" || v.length < 8 || v.length > 200) throw new HttpError(400, "invalid", `${key} must be 8 to 200 characters.`);
  if (v.startsWith("receipt:")) throw new HttpError(400, "invalid", `${key} cannot start with "receipt:": that prefix is reserved for receipts.`);
  return v;
}

function sectionRef(v: unknown, key: string): string {
  if (!isUuid(v)) throw new HttpError(400, "invalid", `${key} must be a section id.`);
  return v.toLowerCase();
}

/** The change-order block of a prepare request (T15): what the change is and the lines the customer reads. */
interface ChangeOrderRequest {
  readonly kind: "scope" | "price" | "hidden_condition" | "credit";
  readonly reason: string;
  readonly midInstall: boolean;
  readonly lines: readonly { text: string; cents: Cents }[];
  /** A36b: the change request this version prices. Present only then, so every other request keeps the fingerprint it always had. */
  readonly changeRequestId?: string;
}

const CHANGE_LINES_MAX = 50;

/** Dollars as text with an optional leading minus ("-300.00"): a change line may be a credit; never zero. */
function signedCents(value: unknown, key: string): Cents {
  if (typeof value !== "string") throw new HttpError(400, "invalid", `${key} is dollars as text, for example "1200.00" or "-300.00".`);
  const negative = value.trim().startsWith("-");
  const parsed = cents(negative ? value.trim().slice(1) : value.trim(), key);
  if (parsed === 0n) throw new HttpError(400, "invalid", `${key} is not zero: a line that changes nothing is left out.`);
  return negative ? -parsed : parsed;
}

function parseChangeOrder(raw: unknown): ChangeOrderRequest {
  const o = obj(raw);
  const kind = oneOf(o, "kind", ["scope", "price", "hidden_condition", "credit"] as const);
  const reason = line(o, "reason", 1000, "changeOrder.reason");
  if (o.midInstall !== undefined && typeof o.midInstall !== "boolean") throw new HttpError(400, "invalid", "changeOrder.midInstall is true or false.");
  const lines = list(o, "lines", CHANGE_LINES_MAX).map((l, i) => ({
    text: line(l, "text", 500, `changeOrder.lines[${i}].text`),
    cents: signedCents(obj(l).amount, `changeOrder.lines[${i}].amount`),
  }));
  if (o.changeRequestId !== undefined && !isUuid(o.changeRequestId)) throw new HttpError(400, "invalid", "changeOrder.changeRequestId must be a change request id.");
  return { kind, reason, midInstall: o.midInstall === true, lines, ...(o.changeRequestId === undefined ? {} : { changeRequestId: (o.changeRequestId as string).toLowerCase() }) };
}

/** A version request, validated and normalised: the same request always has the same fingerprint. */
interface PrepareRequest {
  readonly projectId: string;
  readonly optionId: string | null;
  readonly expectedHeadVersionId: string | null;
  readonly pricing: { mode: "direct-rate"; basis: "cash" | "insurance" } | { mode: "cost-derived" } | { mode: "final-entered"; total: Cents };
  readonly extras: readonly { description: string; amount: Cents }[];
  readonly workNotIncluded: readonly string[];
  readonly laborOverrides: readonly { sectionId: string; amount: Cents; reason: string }[];
  readonly steepAddOns: readonly { sectionId: string; perSquare: Cents; reason: string }[];
  readonly overheadOverride: { percent: Percent; reason: string } | null;
  /** Present only for a change order, so every other request keeps the fingerprint it always had. */
  readonly changeOrder?: ChangeOrderRequest;
}

function parsePrepare(projectId: string, raw: unknown): PrepareRequest {
  const b = obj(raw);
  if (b.optionId !== undefined && b.optionId !== null && !isUuid(b.optionId)) throw new HttpError(400, "invalid", "optionId must be an option id.");
  if (!("expectedHeadVersionId" in b)) {
    throw new HttpError(400, "invalid", "expectedHeadVersionId is required: the latest version you read on this option, or null for the first.");
  }
  const head = b.expectedHeadVersionId;
  if (head !== null && !isUuid(head)) throw new HttpError(400, "invalid", "expectedHeadVersionId must be a version id or null.");
  const p = obj(b.pricing);
  const mode = oneOf(p, "mode", ["direct-rate", "cost-derived", "final-entered"] as const);
  const pricing: PrepareRequest["pricing"] =
    mode === "direct-rate"
      ? { mode, basis: oneOf(p, "basis", ["cash", "insurance"] as const) }
      : mode === "cost-derived"
        ? { mode }
        : { mode, total: cents(p.total, "pricing.total") };
  const extras = list(b, "extras", LIMITS.extras).map((e, i) => ({
    description: line(e, "description", 120, `extras[${i}].description`),
    amount: cents(obj(e).amount, `extras[${i}].amount`),
  }));
  const workNotIncluded = list(b, "workNotIncluded", LIMITS.workNotIncluded).map((w, i) => {
    if (typeof w !== "string" || !w.trim() || w.trim().length > 300) throw new HttpError(400, "invalid", `workNotIncluded[${i}] is text of 1 to 300 characters.`);
    return printable(w.trim(), `workNotIncluded[${i}]`);
  });
  const laborOverrides = list(b, "laborOverrides", LIMITS.adjustments).map((o, i) => ({
    sectionId: sectionRef(obj(o).sectionId, `laborOverrides[${i}].sectionId`),
    amount: cents(obj(o).amount, `laborOverrides[${i}].amount`),
    reason: line(o, "reason", 500, `laborOverrides[${i}].reason`),
  }));
  const steepAddOns = list(b, "steepAddOns", LIMITS.adjustments).map((a, i) => ({
    sectionId: sectionRef(obj(a).sectionId, `steepAddOns[${i}].sectionId`),
    perSquare: cents(obj(a).perSquare, `steepAddOns[${i}].perSquare`),
    reason: line(a, "reason", 500, `steepAddOns[${i}].reason`),
  }));
  let overheadOverride: PrepareRequest["overheadOverride"] = null;
  if (b.overheadOverride !== undefined && b.overheadOverride !== null) {
    const o = obj(b.overheadOverride);
    const reason = o.reason === undefined || o.reason === null ? "" : o.reason;
    if (typeof reason !== "string" || reason.trim().length > 500) throw new HttpError(400, "invalid", "overheadOverride.reason is text of at most 500 characters.");
    // A missing reason is the domain's refusal (PRC-8), named as such.
    overheadOverride = { percent: percentText(o.percent, "overheadOverride.percent"), reason: printable(reason.trim(), "overheadOverride.reason") };
  }
  const changeOrder = b.changeOrder === undefined || b.changeOrder === null ? null : parseChangeOrder(b.changeOrder);
  return {
    projectId,
    optionId: b.optionId === undefined || b.optionId === null ? null : String(b.optionId).toLowerCase(),
    expectedHeadVersionId: head === null ? null : String(head).toLowerCase(),
    pricing,
    extras,
    workNotIncluded,
    laborOverrides,
    steepAddOns,
    overheadOverride,
    ...(changeOrder === null ? {} : { changeOrder }),
  };
}

/** The request's choices as the domain takes them: every value typed by a person (entered). */
function choicesOf(r: PrepareRequest, actor: Actor, at: string): QuoteChoices {
  const typed = <T>(value: T): Entered<T> => entered(value, `typed on the quote version by ${actor.userId}`, at);
  const pricing: VersionPricing =
    r.pricing.mode === "final-entered" ? { mode: "final-entered", total: typed(r.pricing.total) } : r.pricing;
  return {
    pricing,
    laborOverrides: r.laborOverrides.map((o): LaborOverride => ({ sectionId: o.sectionId, amount: typed(o.amount), reason: o.reason })),
    steepAddOns: r.steepAddOns.map((a): SteepAddOn => ({ sectionId: a.sectionId, perSquare: typed(a.perSquare), reason: a.reason })),
    overheadOverride: r.overheadOverride === null ? null : ({ percent: typed(r.overheadOverride.percent), reason: r.overheadOverride.reason } satisfies OverheadOverride),
    extras: r.extras.map((e): ExtraLine => ({ description: typed(e.description), amount: typed(e.amount) })),
    workNotIncluded: r.workNotIncluded.map((w) => typed(w)),
  };
}

// ---------- views ----------


/** A Percent (4 decimals, signed) as text: "20.0000", "-10.0000". */
function percentValue(p: bigint): string {
  const negative = p < 0n;
  const v = negative ? -p : p;
  return `${negative ? "-" : ""}${(v / 10_000n).toString()}.${(v % 10_000n).toString().padStart(4, "0")}`;
}

/** numeric(7,4) text for a percentage column, or null. */
const percentColumn = (p: Percent | null): string | null => (p === null ? null : percentValue(p));

/**
 * The JSON view of a version, stored twice at prepare: without costs (view_estimate) and with them
 * (view_internal). Without costs every VERSION_COST_KEYS key is absent at any depth. Bigints go out as strings
 * and an unknown as {known: false, reason}: never 0, "0.00" or null.
 */
export function versionView(r: QuoteVersionResult, options: { costs: boolean; pins: { readonly measurementIds: readonly string[]; readonly priceEventIds: readonly string[] } }) {
  const { costs, pins } = options;
  const i = r.internal;
  const p = r.pricing;
  return {
    schema: "rooftec.quote-version-view/1",
    showsCosts: costs,
    pricing: p.mode === "final-entered" ? { mode: p.mode, total: formatDollars(p.total.value) } : p.mode === "direct-rate" ? { mode: p.mode, basis: p.basis } : { mode: p.mode },
    note: "one pricing mode per version, never stacked (PRC-4)",
    base: money(r.base),
    extras: r.customer.extras.map((e) => ({ description: e.description.value, amount: formatDollars(e.amount.value) })),
    extrasTotal: formatDollars(r.extrasTotal),
    total: money(r.total),
    workNotIncluded: { excluded: r.customer.excluded, typed: r.customer.workNotIncluded.map((w) => w.value) },
    approvable: r.approvable,
    warnings: r.warnings,
    draft: shapeDraftQuote(r.draft, { costs }),
    pins: { measurementIds: [...pins.measurementIds], ...(costs ? { priceEventIds: [...pins.priceEventIds] } : {}) },
    ...(costs
      ? {
          internal: {
            labor: money(i.labor),
            materials: money(i.materials),
            directCost: money(i.directCost),
            overheadPct: percentSetting(i.overhead.pct, "PRC-5"),
            overheadOverride: i.overhead.source === "override" ? { reason: i.overhead.reason } : null,
            marginPct: percentSetting(i.margin, "PRC-6"),
            costDerivedTotal: money(i.costDerivedTotal),
            impliedMargin: maybeView(i.impliedMargin, percentValue),
            excise: money(i.excise),
            impliedMarginNetOfExcise: maybeView(i.impliedMarginNetOfExcise, percentValue),
            floorCheck: maybeView(i.floor, (f) => f),
            laborOverrides: i.laborOverrides.map((o) => ({ sectionId: o.sectionId, amount: formatDollars(o.amount.value), reason: o.reason })),
            steepAddOns: i.steepAddOns.map((a) => ({ sectionId: a.sectionId, perSquare: formatDollars(a.perSquare.value), reason: a.reason })),
          },
        }
      : {}),
  };
}

export interface VersionRow {
  id: string;
  project_id: string;
  option_id: string;
  option_position: number;
  option_name: string;
  number: number;
  supersedes_id: string | null;
  amends_id: string | null;
  state: VersionState;
  state_reason: string | null;
  pricing_mode: VersionPricing["mode"];
  price_basis: "cash" | "insurance" | null;
  total_cents: string | null;
  total_unknown_reason: string | null;
  hold_days: number | null;
  valid_until: string | null;
  withdrawn: boolean;
  document_sha256: string | null;
  snapshot_sha256: string;
  constants_version: string;
  priced_at: Date;
  prepared_by: string;
  prepared_name: string | null;
  created_at: Date;
  approved_by: string | null;
  approved_name: string | null;
  approved_at: Date | null;
  /** The approval day in CLK-1, "YYYY-MM-DD"; the customer document's date. */
  approved_day: string | null;
  closed_by: string | null;
  closed_name: string | null;
  closed_at: Date | null;
  accepted_by: string | null;
  accepted_name: string | null;
  accepted_at: Date | null;
  accepted_evidence_id: string | null;
  issued_by: string | null;
  issued_name: string | null;
  issued_at: Date | null;
  issued_delivery_id: string | null;
  revision: number;
  superseded: boolean;
  today: string;
}

const VERSION_SELECT = `
  select v.id, v.project_id, v.option_id, o.position as option_position, o.name as option_name, v.number, v.supersedes_id, v.amends_id, v.state,
         v.state_reason, v.withdrawn, v.pricing_mode, v.price_basis, v.total_cents::text as total_cents, v.total_unknown_reason, v.hold_days,
         to_char(v.valid_until, 'YYYY-MM-DD') as valid_until, v.document_sha256, v.snapshot_sha256, v.constants_version, v.priced_at,
         v.prepared_by, (select n.name from company_member_names() n where n.user_id = v.prepared_by) as prepared_name, v.created_at,
         v.approved_by, (select n.name from company_member_names() n where n.user_id = v.approved_by) as approved_name, v.approved_at,
         v.closed_by, (select n.name from company_member_names() n where n.user_id = v.closed_by) as closed_name, v.closed_at,
         v.accepted_by, (select n.name from company_member_names() n where n.user_id = v.accepted_by) as accepted_name, v.accepted_at,
         v.accepted_evidence_id, v.issued_by, (select n.name from company_member_names() n where n.user_id = v.issued_by) as issued_name,
         v.issued_at, v.issued_delivery_id,
         v.revision, to_char((v.approved_at at time zone project_time_zone(v.company_id, v.project_id))::date, 'YYYY-MM-DD') as approved_day,
         version_is_superseded(v.company_id, v.id) as superseded,
         to_char((now() at time zone project_time_zone(v.company_id, v.project_id))::date, 'YYYY-MM-DD') as today
    from estimate_version v
    join estimate_option o on o.company_id = v.company_id and o.id = v.option_id`;

export async function getVersion(c: pg.PoolClient, id: string): Promise<VersionRow> {
  const { rows } = await c.query<VersionRow>(`${VERSION_SELECT} where v.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return rows[0];
}

/** valid_until as a value, or an unknown naming why: CLK-10 unset, or not approved yet. */
function validity(r: VersionRow) {
  if (r.valid_until !== null) return { known: true as const, value: r.valid_until };
  if (r.hold_days === null) return { known: false as const, reason: "unset (CLK-10)" };
  return { known: false as const, reason: "set when Owner/Admin approves" };
}

const who = (userId: string | null, name: string | null, at: Date | null) => (userId === null || at === null ? null : { userId, name, at: at.toISOString() });

/**
 * Whether a version may carry an overhead override (PRC-8), for the Quote screen's form: refused while the company
 * maximum (PRC-8) or the overhead itself (PRC-5) is unset, as freezeQuote() refuses it. Sent only with cost.read.
 */
function overheadOverrideState(s: EngineSettings) {
  if (s.overheadOverrideMax === null) return { allowed: false as const, reason: "Company maximum unset (PRC-8): overrides are refused" };
  if (s.overhead === null) return { allowed: false as const, reason: "Overhead unset (PRC-5): nothing to override" };
  return { allowed: true as const, reason: null, max: percentValue(s.overheadOverrideMax) };
}

interface OutOfDateFlag {
  known: true;
  value: boolean;
  reasons: readonly OutOfDateReason[];
}

const FLAGGED_STATES: readonly string[] = ["draft", "approved", "issued"];

/**
 * Advisory only: whether a version a person can still act on no longer matches what a new prepare would read (a section measured
 * again, added or removed, a changed price setting or product). Read at request time and never stored. Only a draft, approved or
 * issued version that is not superseded gets a value; every other version reads null. The live inputs load once, and only when
 * some version needs them.
 */
async function outOfDateFlags(c: pg.PoolClient, rows: readonly VersionRow[], settingsFor: SettingsFor): Promise<Map<string, OutOfDateFlag>> {
  const flags = new Map<string, OutOfDateFlag>();
  const need = rows.filter((r) => FLAGGED_STATES.includes(r.state) && !r.superseded);
  if (need.length === 0) return flags;
  const { rows: stored } = await c.query<{ id: string; snapshot_json: string }>("select id, snapshot_json from estimate_version where id = any($1::uuid[])", [need.map((r) => r.id)]);
  const snapshots = new Map(stored.map((s) => [s.id, snapshotFromCanonical(s.snapshot_json)]));
  // Per project: a sample job's live settings and prices are the SAMPLE ones, a real job's never are (sample 2c).
  const liveSettingsOf = new Map<string, EngineSettings>();
  const lives = new Map<string, Awaited<ReturnType<typeof loadPricingInputs>>>();
  const nowMs = BigInt(Date.now());
  for (const r of need) {
    const snapshot = snapshots.get(r.id)!;
    let live = lives.get(r.project_id);
    if (live === undefined) {
      live = await loadPricingInputs(c, r.project_id, snapshot.meta.propertyId, nowMs);
      lives.set(r.project_id, live);
    }
    let liveSettings = liveSettingsOf.get(r.project_id);
    if (liveSettings === undefined) {
      liveSettings = await settingsFor(c, r.project_id);
      liveSettingsOf.set(r.project_id, liveSettings);
    }
    const result = quoteOutOfDate(snapshot, {
      sections: live.input.sections.map((s) => ({ id: s.id, revision: live.sectionRevisions.get(s.id) ?? 1, measurementIds: s.measurementIds })),
      structures: live.input.structures.map((s) => ({ id: s.id, revision: live.structureRevisions.get(s.id) ?? 1, measurementIds: s.measurementIds })),
      // A change order prices with its accepted root's frozen settings (A18), so a later rate change is not its news.
      settings: r.amends_id === null ? liveSettings : snapshot.settings,
      products: live.products,
    });
    flags.set(r.id, { known: true, value: result.outOfDate, reasons: result.reasons });
  }
  return flags;
}

/**
 * The advisory flags, or none when the live load fails: the flag is a hint, so a failure to compute it leaves every flag null and
 * never fails the read. A savepoint keeps the read's transaction usable after a failed query. Nothing else is caught here.
 */
async function outOfDateFlagsOrNone(c: pg.PoolClient, rows: readonly VersionRow[], settingsFor: SettingsFor): Promise<Map<string, OutOfDateFlag>> {
  await c.query("savepoint out_of_date_flags");
  try {
    // A hint never waits behind a table lock (a migration, or a test holding price_event): after 500 ms the read gives up and the
    // flags read null. The timeout is local to this savepoint: a rollback undoes it, and the success path puts the old value back.
    const { rows: prior } = await c.query<{ v: string }>("select current_setting('lock_timeout') as v");
    await c.query("select set_config('lock_timeout', '500ms', true)");
    const flags = await outOfDateFlags(c, rows, settingsFor);
    await c.query("select set_config('lock_timeout', $1, true)", [prior[0]!.v]);
    await c.query("release savepoint out_of_date_flags");
    return flags;
  } catch {
    await c.query("rollback to savepoint out_of_date_flags");
    return new Map();
  }
}

/** The version's header with its advisory out-of-date flag: null for a version that gets none. */
const withFlag = (r: VersionRow, flags: ReadonlyMap<string, OutOfDateFlag>) => ({ ...versionHeader(r), outOfDate: flags.get(r.id) ?? null });

/** The version's header: its state (with superseded and expired derived, never written), mode, total and people. */
export function versionHeader(r: VersionRow) {
  const valid = validity(r);
  return {
    id: r.id,
    optionId: r.option_id,
    optionPosition: r.option_position,
    optionName: r.option_name,
    number: r.number,
    supersedesId: r.supersedes_id,
    amendsId: r.amends_id,
    state: r.state,
    stateReason: r.state_reason,
    withdrawn: r.withdrawn,
    superseded: r.superseded,
    expired: valid.known ? { known: true as const, value: r.today > valid.value } : valid,
    pricing: { mode: r.pricing_mode, basis: r.price_basis },
    total: r.total_cents === null ? { known: false as const, reason: r.total_unknown_reason ?? "unknown" } : { known: true as const, value: formatDollars(BigInt(r.total_cents)) },
    validUntil: valid,
    documentSha256: r.document_sha256,
    snapshotSha256: r.snapshot_sha256,
    constantsVersion: r.constants_version,
    pricedAt: r.priced_at.toISOString(),
    prepared: who(r.prepared_by, r.prepared_name, r.created_at),
    approved: who(r.approved_by, r.approved_name, r.approved_at),
    issued: who(r.issued_by, r.issued_name, r.issued_at),
    closed: who(r.closed_by, r.closed_name, r.closed_at),
    accepted: who(r.accepted_by, r.accepted_name, r.accepted_at),
    revision: r.revision,
  };
}

/** The header facts the customer document prints: company name, the property's address and the primary contact. */
export async function customerContext(
  c: pg.PoolClient,
  version: { readonly id: string; readonly number: number; readonly project_id: string },
  dated: string | null,
  validUntil: string | null,
  holdDays: number | null = null,
): Promise<DocumentContext> {
  const { rows } = await c.query<{
    company_name: string;
    address_line: string | null;
    unit: string | null;
    city: string | null;
    state: string | null;
    postal_code: string | null;
    contact_name: string | null;
    sample: boolean;
  }>(
    `select p.sample, co.name as company_name, pr.address_line, pr.unit, pr.city, pr.state, pr.postal_code,
            (select ct.name from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id
              where pc.company_id = p.company_id and pc.project_id = p.id and pc.is_primary order by pc.created_at, pc.id limit 1) as contact_name
       from project p
       join property pr on pr.company_id = p.company_id and pr.id = p.property_id
       join company co on co.id = p.company_id
      where p.id = $1`,
    [version.project_id],
  );
  const r = rows[0];
  if (!r) throw new HttpError(404, "not_found", "Not found.");
  const record = <T>(value: T, source: string): Entered<T> => entered(value, source, "");
  const street = [r.address_line, r.unit].filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim());
  const region = [r.state, r.postal_code].filter((x): x is string => typeof x === "string" && x.trim() !== "").map((x) => x.trim()).join(" ");
  const address = r.address_line === null || !r.address_line.trim() ? null : [street.join(", "), r.city?.trim() ?? "", region].filter((x) => x !== "").join(", ");
  return {
    companyName: record(r.company_name, "company record"),
    propertyText: address === null ? null : record(address, "property record"),
    preparedFor: r.contact_name === null ? null : record(r.contact_name, "primary project contact"),
    versionNumber: version.number,
    ...(r.sample ? { samplePrices: true } : {}),
    reference: version.id,
    dated,
    validUntil,
    holdDays,
  };
}

/**
 * Reads the version, takes its project's and option's locks, and reads it again: every check after it sees the locked
 * state. Every route whose transaction may move a version (T12, T13) calls it before its first write.
 */
export async function lockedVersion(c: pg.PoolClient, id: string): Promise<VersionRow> {
  const before = await getVersion(c, id);
  await withProjectLock(c, before.project_id);
  await withOptionLock(c, before.option_id);
  return getVersion(c, id);
}

/**
 * F-A (Carson-delegated, 2026-11-07): whether a version of the project other than `exceptId` (null: any version) is
 * accepted. The database's own rule, project_has_accepted_version(), which every database check calls too.
 */
export async function projectHasAcceptedVersion(c: pg.PoolClient, projectId: string, exceptId: string | null): Promise<boolean> {
  const { rows } = await c.query<{ accepted: boolean }>("select project_has_accepted_version(app_company_id(), $1, $2) as accepted", [projectId, exceptId]);
  return rows[0]?.accepted === true;
}

// ---------- the routes ----------

/**
 * Who set the custom price in use on a version, and when (A31a): the latest custom_rate_visible row per line at or before the version's
 * preparation, named, and only when that row's value is the one frozen on the version (a later or unmatched row names nobody).
 */
export async function rateOrigins(c: pg.PoolClient, snapshot: QuoteSnapshot, versionId: string): Promise<Record<string, Origin>> {
  const { rows } = await c.query<{ constant_id: string; value_after: string | null; created_at: Date; name: string | null }>(
    `select r.constant_id, r.value_after, r.created_at, (select n.name from company_member_names() n where n.user_id = r.created_by) as name
       from (select distinct on (constant_id) * from custom_rate_visible where created_at <= (select created_at from estimate_version where id = $1) order by constant_id, seq desc) r`,
    [versionId],
  );
  const s = snapshot.settings;
  const band = s.laborRates.schedule.firstBandUpper;
  const matches = (id: string, v: string): boolean => {
    try {
      switch (id) {
        case "PRC-1": return dollars(v) === s.basePerSquare.cash;
        case "PRC-2": return dollars(v) === s.basePerSquare.insurance;
        case "LAB-1": return dollars(v) === s.laborRates.perSquare;
        case "LAB-3": return dollars(v) === s.laborRates.addOnPerSquare;
        case "LAB-2": return Number(v) === Number(s.laborRates.schedule.threshold);
        case "LAB-4": {
          const b = JSON.parse(v) as { rise: string; inclusive: boolean };
          return band !== null && Number(b.rise) === Number(band.rise) && b.inclusive === band.inclusive;
        }
        default: return false;
      }
    } catch {
      return false;
    }
  };
  return Object.fromEntries(rows.filter((r) => r.value_after !== null && matches(r.constant_id, r.value_after)).map((r) => [r.constant_id, { by: r.name, at: r.created_at.toISOString() }]));
}

/**
 * Every price on a version that differs from its default (P-84), as the Approve sheet reads it: the same data the quote detail carries, derived
 * from the version's frozen snapshot, the defaults as of its preparation and the custom-price history. Costs are not withheld here; the route withholds them through `changedPricesSheet`.
 */
export async function versionChangedPrices(c: pg.PoolClient, defaultsFor: DefaultsAsOf, versionId: string) {
  const v = await getVersion(c, versionId);
  const { rows } = await c.query<{ snapshot_json: string }>("select snapshot_json from estimate_version where id = $1", [versionId]);
  const snapshot = snapshotFromCanonical(rows[0]!.snapshot_json);
  return changedPrices({
    snapshot,
    defaults: await defaultsFor(c, versionId),
    rateOrigins: await rateOrigins(c, snapshot, versionId),
    prepared: { by: v.prepared_name, at: v.created_at.toISOString() },
  });
}

export function registerQuoteRoutes(api: express.Router, route: Route, options: { settingsFor: SettingsFor; defaultsFor: DefaultsAsOf; db: pg.Pool; auth: Auth }): void {
  const { settingsFor, defaultsFor, db, auth } = options;

  // The Quote page's data: the options and every version in order, with what this person may do. Always 200.
  api.get("/projects/:id/quote", route("estimate.read", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    // With an executed agreement, any change order prices with the root's frozen settings, so the page reports from them too (A18).
    const rootSnapshot = await c.query<{ snapshot_json: string }>(
      `select v.snapshot_json from agreement a join estimate_version v on v.company_id = a.company_id and v.id = a.version_id
        where a.project_id = $1 and a.state = 'executed' order by a.executed_at desc, a.id limit 1`,
      [project.id],
    );
    const settings = rootSnapshot.rows[0] ? snapshotFromCanonical(rootSnapshot.rows[0].snapshot_json).settings : await settingsFor(c, project.id);
    const { rows: opts } = await c.query<{ id: string; position: number; name: string; created_at: Date }>(
      "select id, position, name, created_at from estimate_option where project_id = $1 order by position",
      [project.id],
    );
    const { rows } = await c.query<VersionRow>(`${VERSION_SELECT} where v.project_id = $1 order by o.position, v.number`, [project.id]);
    // The General contractor sees no costs, so no rates or prices reason reaches that role: null, never a flag.
    const flags = actor.role === "general_contractor" ? new Map<string, OutOfDateFlag>() : await outOfDateFlagsOrNone(c, rows, settingsFor);
    return {
      body: {
        project: { id: project.id, propertyId: project.property_id, addressLine: project.address_line, unit: project.unit, city: project.city },
        can: {
          prepare: can(actor, "estimate.prepare"),
          priceFinal: can(actor, "estimate.price_final"),
          approve: can(actor, "estimate.approve"),
          accept: can(actor, "estimate.accept"),
          costs: can(actor, "cost.read"),
          // T13: sending the quote (a delivery handed to Carson's phone or mailbox, or in person) is Owner/Admin's.
          send: can(actor, "delivery.send"),
        },
        ...(can(actor, "cost.read") ? { adjustments: { overheadOverride: overheadOverrideState(settings) } } : {}),
        options: opts.map((o) => ({ id: o.id, position: o.position, name: o.name, createdAt: o.created_at.toISOString() })),
        versions: rows.map((r) => withFlag(r, flags)),
      },
    };
  }));

  /** The project's option 1, made by the first prepare that needs it (the screens show option 1 only, N18-4). */
  async function firstOption(c: pg.PoolClient, projectId: string): Promise<string> {
    await withProjectOptionsLock(c, projectId);
    await c.query(
      "insert into estimate_option (company_id, project_id, position, name) values (app_company_id(), $1, 1, 'Option 1') on conflict do nothing",
      [projectId],
    );
    const { rows } = await c.query<{ id: string }>("select id from estimate_option where project_id = $1 and position = 1", [projectId]);
    return rows[0]!.id;
  }

  // Another option (CG3). The next position, up to 20; a retry with the same key gets the option it made.
  api.post("/projects/:id/estimate-options", route("estimate.prepare", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    const key = idempotency(b);
    const name = line(b, "name", 80);
    await withProjectOptionsLock(c, project.id);
    const view = (o: { id: string; position: number; name: string; created_at: Date }) => ({ id: o.id, position: o.position, name: o.name, createdAt: o.created_at.toISOString() });
    const replayOption = async () => {
      const { rows } = await c.query<{ id: string; project_id: string; position: number; name: string; created_at: Date }>(
        "select id, project_id, position, name, created_at from estimate_option where idempotency_key = $1",
        [key],
      );
      const row = rows[0];
      if (!row) return null;
      if (row.project_id !== project.id || row.name !== name) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return row;
    };
    const again = await replayOption();
    if (again) return { body: { option: view(again) } };
    const { rows: next } = await c.query<{ position: number }>("select coalesce(max(position), 0) + 1 as position from estimate_option where project_id = $1", [project.id]);
    const position = next[0]!.position;
    if (position > CEILING_OPTIONS) throw new HttpError(409, "option_limit_ceiling", `A project holds at most ${CEILING_OPTIONS} options; use one of them.`);
    if (position > WARN_OPTIONS) {
      await requireAcknowledged(c, { table: "project", id: project.id, projectId: project.id }, [{
        key: "quote.option_limit",
        text: `Rule: a project usually holds at most ${WARN_OPTIONS} quote options. This project already holds ${position - 1}, so this one would be number ${position}.`,
        values: { limit: WARN_OPTIONS, position },
      }], req.body);
    }
    const { rows } = await c.query<{ id: string; position: number; name: string; created_at: Date }>(
      `insert into estimate_option (company_id, project_id, position, name, idempotency_key) values (app_company_id(), $1, $2, $3, $4)
       on conflict do nothing returning id, position, name, created_at`,
      [project.id, position, name, key],
    );
    if (rows[0]) return { status: 201, body: { option: view(rows[0]) } };
    const raced = await replayOption();
    if (raced) return { body: { option: view(raced) } };
    throw new HttpError(409, "duplicate", "That option was just taken by another request.");
  }));

  // Prepare: freeze the live inputs and the choices into a new version. One transaction; a refused choice writes
  // nothing. A version with an unknown total is still created: finalizing needs no acknowledgment (FX06).
  api.post("/projects/:id/quote-versions", route("estimate.prepare", async (req, actor, c) => {
    // A new version reads the settings as they are now; a version already made keeps the ones it froze (A18).
    const project = await getProjectRef(c, idParam(req));
    let settings = await settingsFor(c, project.id);
    const body = obj(req.body);
    const key = idempotency(body);
    let r = parsePrepare(project.id, body);
    if (r.pricing.mode === "final-entered" && !can(actor, "estimate.price_final")) {
      throw new HttpError(403, "forbidden", "A typed final price is entered by Owner/Admin (PRC-11).");
    }
    if ((r.laborOverrides.length > 0 || r.steepAddOns.length > 0 || r.overheadOverride !== null) && !can(actor, "cost.read")) {
      throw new HttpError(403, "forbidden", "Labor overrides, steep add-ons and overhead overrides need permission to see internal costs.");
    }
    // A36b: pricing a change request is the Owner's or an Admin's alone, even for the Estimator who may prepare a plain change order (T15).
    if (r.changeOrder?.changeRequestId !== undefined && actor.role !== "owner_admin") {
      throw new HttpError(403, "forbidden", "A change request is priced by the Owner or an Admin.");
    }
    let requestSha256 = sha256Hex(requestFingerprint(r));

    // (1) The option, under the project's lock and then its own.
    await withProjectLock(c, project.id);
    // A retry of a prepare that was made before a version was accepted gets the version it made, ahead of the check below (review).
    {
      const { rows } = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from estimate_version where idempotency_key = $1", [key]);
      if (rows[0] && rows[0].request_sha256 === requestSha256) return { status: 200, body: await detail(c, actor, rows[0].id) };
    }
    // An accepted version is never changed (invariant 2): a new price comes as a change order on it, in this one step. With the agreement
    // executed, the person acknowledges and the same pricing is prepared as a change order on the accepted version; without it there is
    // nothing to amend, and the answer says what to do first (Carson, 2026-12-16: "Nothing for the owner should be blocked"; exception 3).
    if (r.changeOrder === undefined && (await projectHasAcceptedVersion(c, project.id, null))) {
      let amended: Awaited<ReturnType<typeof readChangeContract>>;
      try {
        amended = await readChangeContract(c, project.id);
      } catch (error) {
        if (error instanceof HttpError && error.code === "change_needs_executed_agreement") throw new HttpError(409, "version_accepted", VERSION_ACCEPTED_MESSAGE);
        throw error;
      }
      if (r.optionId !== null && r.optionId !== amended.optionId) {
        throw new HttpError(409, "change_needs_accepted_root", "A change order goes on the option of the accepted version; prepare it there.");
      }
      if (amended.oldTotal === null) throw new HttpError(409, "contract_total_unknown", "The contract total is unknown, so a change to it cannot be priced. Set the total first.");
      await requireAcknowledged(c, { table: "project", id: project.id, projectId: project.id }, [{
        key: "quote.prepare_on_accepted",
        text: `Rule: an accepted version never changes. Version ${amended.rootNumber} is accepted and its agreement is executed, so this price is prepared as a change order on it, not as a new version of the quote.`,
        values: { acceptedVersionNumber: amended.rootNumber },
      }], req.body);
      r = { ...r, changeOrder: { kind: "scope", reason: `Prepared as a change order because version ${amended.rootNumber} is accepted.`, midInstall: false, lines: [] } };
      requestSha256 = sha256Hex(requestFingerprint(r));
    }
    let optionId: string;
    // A change order goes on the executed agreement's own option (T15): the root's option, never another.
    let contract: ChangeContract | null = null;
    if (r.changeOrder !== undefined) {
      contract = await changeContract(c, project.id);
      if (r.optionId !== null && r.optionId !== contract.optionId) {
        throw new HttpError(409, "change_needs_accepted_root", "A change order goes on the option of the accepted version.");
      }
      optionId = contract.optionId;
      // A change order prices with the settings its accepted root froze, so a custom price set after acceptance never reaches the change (A18).
      const root = await c.query<{ snapshot_json: string }>("select snapshot_json from estimate_version where id = $1", [contract.rootId]);
      settings = snapshotFromCanonical(root.rows[0]!.snapshot_json).settings;
    } else if (r.optionId === null) optionId = await firstOption(c, project.id);
    else {
      const { rows } = await c.query<{ id: string }>("select id from estimate_option where id = $1 and project_id = $2", [r.optionId, project.id]);
      if (!rows[0]) throw new HttpError(404, "not_found", "That option is not on this Project.");
      optionId = rows[0].id;
    }
    await withOptionLock(c, optionId);

    // (2) A retry with the same key and request gets the version it made; another request with that key is refused.
    const replayVersion = async (): Promise<{ status: number; body: unknown } | null> => {
      const { rows } = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from estimate_version where idempotency_key = $1", [key]);
      const row = rows[0];
      if (!row) return null;
      if (row.request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return { status: 200, body: await detail(c, actor, row.id) };
    };
    const first = await replayVersion();
    if (first) return first;
    // A36b: the request this version prices must be open, of this job, this kind and this contract's root (after the replay: a retry finds it priced).
    if (contract !== null && r.changeOrder?.changeRequestId !== undefined) {
      await assertPriceable(c, r.changeOrder.changeRequestId, { projectId: project.id, kind: r.changeOrder.kind, rootId: contract.rootId });
    }

    // (3) The head the person read, and no accepted version in the project.
    const { rows: heads } = await c.query<{ id: string; number: number }>(
      "select id, number from estimate_version where option_id = $1 order by number desc limit 1",
      [optionId],
    );
    const head = heads[0] ?? null;
    // Thrown, not returned, so the transaction rolls back: a refused first prepare leaves no option 1 behind (review F14).
    if ((head?.id ?? null) !== r.expectedHeadVersionId) {
      throw new HttpError(409, "head_moved", "A newer version of this option exists; reload and prepare from it.", { headVersionId: head?.id ?? null });
    }
    // Every version stays forever (invariant 2), so an option holds a bounded number of them (review F21).
    if ((head?.number ?? 0) >= CEILING_VERSIONS) {
      throw new HttpError(409, "version_limit_ceiling", `An option holds at most ${CEILING_VERSIONS} versions; start another option.`);
    }
    if ((head?.number ?? 0) >= MAX_VERSIONS) {
      await requireAcknowledged(c, { table: "estimate_option", id: optionId, projectId: project.id }, [{
        key: "quote.version_limit",
        text: `Rule: an option usually holds at most ${MAX_VERSIONS} versions. This option already holds ${head!.number}; another option may be easier to read.`,
        values: { limit: MAX_VERSIONS, versionNumber: head!.number + 1 },
      }], req.body);
    }

    // (4) Freeze and price from the snapshot alone.
    const nowMs = BigInt(Date.now());
    const at = new Date(Number(nowMs)).toISOString();
    const live = await loadPricingInputs(c, project.id, project.property_id, nowMs);
    const sections: SnapshotSection[] = live.input.sections.map(({ draft: _draft, ...rest }) => ({ ...rest, revision: live.sectionRevisions.get(rest.id) ?? 1 }));
    const structures: SnapshotStructure[] = live.input.structures.map((st) => ({ ...st, revision: live.structureRevisions.get(st.id) ?? 1 }));
    const products: Partial<Record<RecipeLineKey, SnapshotProduct>> = {};
    for (const [line_, p] of Object.entries(live.input.products) as [RecipeLineKey, NonNullable<(typeof live.input.products)[RecipeLineKey]>][]) {
      const pin = live.products[line_]!;
      const { events: _events, ...conversion } = p;
      products[line_] = { ...conversion, revision: pin.revision, events: pin.events };
    }
    let snapshot: QuoteSnapshot;
    let result: QuoteVersionResult;
    try {
      snapshot = freezeQuote({
        meta: { projectId: project.id, propertyId: project.property_id, optionId, number: (head?.number ?? 0) + 1, supersedesId: head?.id ?? null },
        settings,
        pricedAtMs: nowMs,
        sections,
        structures,
        products,
        choices: choicesOf(r, actor, at),
      });
      result = quoteFromSnapshot(snapshot);
    } catch (error) {
      if (error instanceof QuoteInputError || error instanceof RangeError) throw new HttpError(400, "invalid", error.message);
      throw error;
    }
    const snapshotJson = snapshotToCanonical(snapshot);
    const customerJson = customerToCanonical(result.customer);
    // The stored texts must decode strictly, or a later read could not re-derive them.
    snapshotFromCanonical(snapshotJson);
    customerFromCanonical(customerJson);
    const pins = pinnedIds(snapshot);

    const base = result.base.known && result.base.value > 0n ? result.base.value : null;
    const total = base !== null && result.total.known && result.total.value > 0n ? result.total.value : null;
    // An unknown total names the constant behind it ("customer pitch add-on unknown (PRC-3)"), so every screen that
    // shows the stored reason cites it (review F28).
    const unsetIds = [...new Set(result.warnings.filter((w) => w.code === "addon-unset" && w.constant).map((w) => w.constant!))];
    const citing = (reason: string) => {
      const missing = unsetIds.filter((id) => !reason.includes(id));
      return reason.includes("pitch add-on") && missing.length > 0 ? `${reason} (${missing.join(", ")})` : reason;
    };
    const totalReason = total !== null ? null : !result.total.known ? citing(result.total.reason) : "the roof price is not more than zero";
    if (contract !== null && r.changeOrder !== undefined) {
      // A change records a known total (its change is new total minus old total); its lines, when given, add up to it.
      if (total === null) throw new HttpError(409, "total_unknown", `A change with an unknown total cannot be recorded: ${totalReason}.`);
      if (r.changeOrder.lines.length > 0) {
        const sum = r.changeOrder.lines.reduce((acc, l) => acc + l.cents, 0n);
        const change = total - contract.oldTotal;
        if (sum !== change) {
          throw new HttpError(409, "lines_mismatch", `The change lines add up to ${signedDollars(sum)}, but the new total changes the contract by ${signedDollars(change)}.`);
        }
      }
    }
    const i = result.internal;
    const { rows } = await c.query<{ id: string }>(
      `insert into estimate_version (company_id, project_id, property_id, option_id, number, supersedes_id, idempotency_key, request_sha256,
         pricing_mode, price_basis, base_cents, extras_cents, total_cents, total_unknown_reason, overhead_pct, overhead_override_reason,
         overhead_max_pct, margin_pct, floor_check, constants_version, recipe_id, recipe_version, priced_at, hold_days, snapshot_json,
         snapshot_sha256, customer_json, view_estimate, view_internal, warnings, amends_id)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23,
               $24, $25, $26, $27, $28, $29, $30)
       on conflict (company_id, idempotency_key) do nothing returning id`,
      [
        project.id,
        project.property_id,
        optionId,
        snapshot.meta.number,
        snapshot.meta.supersedesId,
        key,
        requestSha256,
        r.pricing.mode,
        r.pricing.mode === "direct-rate" ? r.pricing.basis : null,
        base?.toString() ?? null,
        result.extrasTotal.toString(),
        total?.toString() ?? null,
        totalReason,
        percentColumn(i.overhead.pct),
        i.overhead.source === "override" ? i.overhead.reason : null,
        percentColumn(settings.overheadOverrideMax),
        percentColumn(settings.margin),
        i.floor.known ? i.floor.value : null,
        settings.version,
        snapshot.recipe.id,
        snapshot.recipe.version,
        new Date(Number(nowMs)),
        settings.priceHoldDays === null ? null : Number(settings.priceHoldDays),
        snapshotJson,
        sha256Hex(snapshotJson),
        customerJson,
        JSON.stringify(versionView(result, { costs: false, pins })),
        JSON.stringify(versionView(result, { costs: true, pins })),
        JSON.stringify(result.warnings),
        contract?.rootId ?? null,
      ],
    );
    if (!rows[0]) {
      // A concurrent request took the key (on another option): the same request gets its version back.
      const raced = await replayVersion();
      if (raced) return raced;
      throw new HttpError(409, "key_reused", "This key was already used for a different request.");
    }
    const id = rows[0].id;
    // (5) The pins, written only with their version (the database refuses them later).
    await c.query(
      "insert into estimate_version_measurement (company_id, version_id, measurement_id) select app_company_id(), $1, m from unnest($2::uuid[]) as m",
      [id, pins.measurementIds],
    );
    await c.query(
      "insert into estimate_version_price_event (company_id, version_id, price_event_id) select app_company_id(), $1, e from unnest($2::uuid[]) as e",
      [id, pins.priceEventIds],
    );
    // A change's money and reason are written with its version, in this transaction (the database checks them again).
    if (contract !== null && r.changeOrder !== undefined) {
      await insertChangeOrder(c, { projectId: project.id, optionId, versionId: id, contract, kind: r.changeOrder.kind, reason: r.changeOrder.reason, midInstall: r.changeOrder.midInstall, newTotal: total!, lines: r.changeOrder.lines });
      if (r.changeOrder.changeRequestId !== undefined) await recordPriced(c, actor, r.changeOrder.changeRequestId, id);
    }
    await recordStep(c, project.id);
    await noticeVersionEvent(c, actor, { event: "prepared", versionId: id, projectId: project.id, versionNumber: snapshot.meta.number, isChange: contract !== null, preparedBy: actor.userId });
    return { status: 201, body: await detail(c, actor, id) };
  }));

  /**
   * The General contractor loses the cost and margin warning codes from every list named "warnings" at any depth (the stored view
   * carries its own copy); every other code stays. The stored rows are untouched.
   */
  function withoutCostWarnings<T>(value: T): T {
    if (Array.isArray(value)) return value.map((x) => withoutCostWarnings(x)) as T;
    if (value && typeof value === "object") {
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          k,
          k === "warnings" && Array.isArray(v) ? v.filter((w) => !COST_WARNING_CODES.has((w as { code?: string } | null)?.code ?? "")).map((x) => withoutCostWarnings(x)) : withoutCostWarnings(v),
        ]),
      ) as T;
    }
    return value;
  }

  /** One version as GET /quote-versions/:id answers it. */
  async function detail(c: pg.PoolClient, actor: Actor, id: string) {
    const v = await getVersion(c, id);
    const costs = can(actor, "cost.read");
    const costWarnings = mayReadCostWarnings(actor);
    const { rows } = await c.query<{
      view: Record<string, unknown> & { approvable: { ok: boolean; reasons: string[] } };
      warnings: unknown[];
      snapshot_json: string;
      customer_json: string;
    }>(`select ${costs ? "view_internal" : "view_estimate"} as view, warnings, snapshot_json, customer_json from estimate_version where id = $1`, [id]);
    const row = rows[0]!;
    const { rows: docs } = await c.query<{ document_json: string; pdf: Buffer; sha256: string }>(
      "select document_json, pdf, sha256 from estimate_document where version_id = $1",
      [id],
    );
    const doc = docs[0] ?? null;
    // A draft shows what approval would print, with the frozen price-hold days (review F24). An approved version
    // shows its stored PDF, read back from the bytes its SHA-256 binds, never re-laid out by today's code (review F23).
    // A change version shows its change-order document (stored, or what approval would print); any other version its quote.
    const changeDoc = v.amends_id === null ? null : doc !== null ? changeOrderFromCanonical(doc.document_json) : await changeDocumentPreview(c, v);
    const shown = v.amends_id !== null ? null : doc !== null ? documentFromCanonical(doc.document_json) : customerDocument(customerFromCanonical(row.customer_json), await customerContext(c, v, null, null, v.hold_days));
    const lines: readonly DocumentLine[] =
      doc !== null ? pdfLines(doc.pdf) : changeDoc !== null ? changeOrderLines(changeDoc).map((l) => ({ ...l })) : shown !== null ? documentLines(shown) : [];
    const changeOrder = v.amends_id === null ? null : await changeOrderView(c, id);
    const unprintableFields = shown !== null ? unprintable(shown) : changeDoc !== null ? changeOrderUnprintable(changeDoc) : [];
    const advice = shown !== null ? unprintableAdvice(shown) : unprintableFields.length > 0 ? ["Correct the text on the change, then prepare the change again."] : [];
    const snapshot = snapshotFromCanonical(row.snapshot_json);
    const { rows: measured } = await c.query<{ id: string }>("select measurement_id as id from estimate_version_measurement where version_id = $1 order by measurement_id", [id]);
    const { rows: events } = costs
      ? await c.query<{ id: string }>("select price_event_id as id from estimate_version_price_event where version_id = $1 order by price_event_id", [id])
      : { rows: [] };
    const { rows: copies } = await c.query<{ id: string; method: string; media_type: string; byte_size: number; sha256: string; created_by: string; by_name: string | null; created_at: Date }>(
      `select f.id, f.method, f.media_type, f.byte_size, f.sha256, f.created_by, (select n.name from company_member_names() n where n.user_id = f.created_by) as by_name, f.created_at
         from quote_signed_copy f where f.version_id = $1 order by f.created_at desc, f.id limit 1`,
      [id],
    );
    const copy = copies[0];
    const totalKnown = v.total_cents !== null;
    // The Approve sheet's list: every price used that differs from its default, as of the version's preparation. A changed cost shows who and when, not its amounts, to a role without cost.read.
    const changed = changedPrices({
      snapshot,
      defaults: await defaultsFor(c, id),
      rateOrigins: await rateOrigins(c, snapshot, id),
      prepared: { by: v.prepared_name, at: v.created_at.toISOString() },
    });
    return {
      version: withFlag(v, actor.role === "general_contractor" ? new Map() : await outOfDateFlagsOrNone(c, [v], settingsFor)),
      changedPrices: costs ? changed : withoutCostAmounts(changed),
      view: costWarnings ? row.view : withoutCostWarnings(row.view),
      warnings: costWarnings ? row.warnings : withoutCostWarnings({ warnings: row.warnings }).warnings,
      approvable: {
        ok: row.view.approvable.ok && totalKnown,
        reasons: totalKnown ? row.view.approvable.reasons : row.view.approvable.reasons.length > 0 ? row.view.approvable.reasons : [v.total_unknown_reason ?? "the total is unknown"],
      },
      // What the PDF cannot print, by field, and for each what to correct and where (approval refuses it).
      customerPreview: { fromStoredDocument: doc !== null, lines, unprintable: unprintableFields, advice },
      ...(changeOrder === null ? {} : { changeOrder }),
      // A31b: whether a signed copy of the sent quote is attached, by whom and when (the file itself goes to the Owner, an Admin and the uploader).
      signedCopy:
        copy === undefined
          ? { attached: false as const }
          : { attached: true as const, id: copy.id, method: copy.method, mediaType: copy.media_type, byteSize: copy.byte_size, sha256: copy.sha256, by: { userId: copy.created_by, name: copy.by_name }, at: copy.created_at.toISOString() },
      pins: {
        measurementIds: measured.map((m) => m.id),
        sectionRevisions: Object.fromEntries(snapshot.sections.map((s) => [s.id, s.revision])),
        ...(costs ? { priceEventIds: events.map((e) => e.id) } : {}),
      },
      hashes: {
        snapshotSha256: v.snapshot_sha256,
        snapshotVerified: sha256Hex(row.snapshot_json) === v.snapshot_sha256,
        documentSha256: v.document_sha256,
        documentVerified: doc === null ? null : sha256Hex(doc.pdf) === v.document_sha256 && doc.sha256 === v.document_sha256,
      },
    };
  }

  api.get("/quote-versions/:id", route("estimate.read", async (req, actor, c) => ({ body: await detail(c, actor, idParam(req)) })));

  // Compare (A31b): two versions of one project, line by line, from their stored customer views only (never a re-price). Amounts are
  // structured fields; stripAmounts drops them for a role that may not read amounts (job-scope.ts).
  api.get("/quote-versions/:a/compare/:b", route("estimate.read", async (req, _actor, c) => {
    const aId = String(req.params.a ?? "").toLowerCase();
    const bId = String(req.params.b ?? "").toLowerCase();
    if (!isUuid(aId) || !isUuid(bId)) throw new HttpError(404, "not_found", "Not found.");
    const load = async (id: string): Promise<{ v: VersionRow; comparable: ComparableVersion }> => {
      const v = await getVersion(c, id);
      const { rows } = await c.query<{ customer_json: string }>("select customer_json from estimate_version where id = $1", [id]);
      return {
        v,
        comparable: {
          number: v.number,
          state: v.state,
          withdrawn: v.withdrawn,
          pricing: { mode: v.pricing_mode, basis: v.price_basis },
          validUntil: v.valid_until,
          customer: customerFromCanonical(rows[0]!.customer_json),
        },
      };
    };
    const a = await load(aId);
    const b = await load(bId);
    // A version on another project answers as a missing id does, so the compare never reveals that the other id exists.
    if (a.v.project_id !== b.v.project_id) throw new HttpError(404, "not_found", "Not found.");
    return { body: { compare: compareVersions(a.comparable, b.comparable) } };
  }));

  /** An optional typed valid-until: an ISO calendar date, or null when none was typed. */
  const typedValidUntil = (value: unknown): string | null => {
    if (value === undefined || value === null) return null;
    const ok = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
    if (!ok) throw new HttpError(400, "invalid", "validUntil is a date written YYYY-MM-DD.");
    return value;
  };

  // Approve: Owner/Admin only. Renders the customer PDF once, stores its bytes, binds document_sha256. Never accepts.
  api.post("/quote-versions/:id/approve", route("estimate.approve", async (req, actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const rev = revision(b);
    const snapshotSha256 = b.snapshotSha256;
    if (typeof snapshotSha256 !== "string" || !HEX64.test(snapshotSha256)) throw new HttpError(400, "invalid", "snapshotSha256 is required: the hash of the version you reviewed.");
    const v = await lockedVersion(c, id);
    // A change-order version is approved by the Owner or an Admin only (1.4a); the database says the same.
    if (v.amends_id !== null && !can(actor, "changeorder.approve")) throw new HttpError(403, "forbidden", "Only the Owner or an Admin approves a change order.");
    if (v.state !== "draft") throw new HttpError(409, "not_draft", `Version ${v.number} is ${v.state}; only a draft is approved.`);
    // Once a version of the project is accepted, no other version gets a sendable customer document (CG3, review F2); a
    // change order's own lineage is the one exception (the database's function exempts it, T15).
    if (await projectHasAcceptedVersion(c, v.project_id, v.amends_id === null ? null : id)) {
      throw new HttpError(409, "version_accepted", ANOTHER_ACCEPTED_MESSAGE);
    }
    if (v.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${v.revision}.`);
    if (snapshotSha256 !== v.snapshot_sha256) throw new HttpError(409, "snapshot_changed", "This is not the snapshot you reviewed.");
    const { rows: stored } = await c.query<{ customer_json: string; view_internal: { approvable: { reasons: string[] }; internal: Record<string, unknown> } }>(
      "select customer_json, view_internal from estimate_version where id = $1",
      [id],
    );
    const s = stored[0]!;
    // Two rules warn and never stop (Carson, 2026-12-16): approving a version that has a newer one, and approving one with an unknown total.
    // An unknown total stays unknown: the customer document prints "Total: not set", never $0.00.
    const warnings: Warning[] = [];
    if (v.superseded) {
      warnings.push({
        key: "quote.approve_superseded",
        text: `Rule: only the latest version of an option is approved. Version ${v.number} has a newer version; approving this older one leaves the newer one as it is.`,
        values: { versionNumber: v.number },
      });
    }
    if (v.total_cents === null) {
      const reasons = s.view_internal.approvable.reasons.length > 0 ? s.view_internal.approvable.reasons : [v.total_unknown_reason ?? "the total is unknown"];
      warnings.push({
        key: "quote.approve_total_unknown",
        text: `Rule: a quote is approved with a known total. Version ${v.number} has an unknown total (${reasons.join("; ")}). Its customer document will print "Total: not set".`,
        values: { versionNumber: v.number, reasons },
      });
    }
    if (warnings.length > 0) await requireAcknowledged(c, { table: "estimate_version", id, projectId: v.project_id }, warnings, req.body);
    // The approver may type the valid-until date (question 4); with none typed it is the approval day plus the frozen hold days,
    // computed in SQL (null while hold days are unset). A typed date before the approval's local day is refused.
    const { dated, validUntil: defaultValidUntil } = await holdDays(c, v.project_id, v.hold_days);
    const typed = typedValidUntil(b.validUntil);
    if (typed !== null && typed < dated) throw new HttpError(400, "invalid", `validUntil ${typed} is before the approval day ${dated}; the price cannot be valid before it is approved.`);
    const validUntil = typed ?? defaultValidUntil;
    let pdf: Uint8Array;
    let documentJson: string;
    if (v.amends_id !== null) {
      // A change order prints its own document (kind change_order): the totals, the lines and the scope, nothing internal.
      ({ pdf, documentJson } = await renderChangeDocument(c, v, validUntil));
    } else {
      const doc = customerDocument(customerFromCanonical(s.customer_json), await customerContext(c, v, dated, validUntil));
      const fields = unprintable(doc);
      if (fields.length > 0) {
        // Each field says where to correct it: a heading record, then approve again; a frozen line, then a new version.
        const advice = unprintableAdvice(doc);
        // Thrown, not returned: a returned 409 would COMMIT the warning_ack requireAcknowledged recorded above for an approval that did not happen.
        throw new HttpError(409, "unprintable_text", `The customer PDF cannot print some of this version's text. ${advice.join(" ")}`, { fields, advice });
      }
      pdf = renderQuotePdf(doc);
      documentJson = documentToCanonical(doc);
    }
    const documentSha256 = sha256Hex(pdf);
    await c.query(
      `insert into estimate_document (company_id, version_id, kind, document_json, document_json_sha256, pdf, byte_size, sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7)`,
      [id, v.amends_id === null ? "customer_quote" : "change_order", documentJson, sha256Hex(documentJson), Buffer.from(pdf), pdf.length, documentSha256],
    );
    const { rows } = await c.query(
      `update estimate_version set state = 'approved', approved_snapshot_sha256 = $1, document_sha256 = $2, valid_until = $3::date
        where id = $4 and revision = $5 returning id`,
      [v.snapshot_sha256, documentSha256, validUntil, id, rev],
    );
    if (!rows[0]) return staleOrMissing(c, "estimate_version", id);
    await recordStep(c, v.project_id);
    await noticeVersionEvent(c, actor, { event: "approved", versionId: id, projectId: v.project_id, versionNumber: v.number, isChange: v.amends_id !== null, preparedBy: v.prepared_by });
    const internal = s.view_internal.internal;
    return {
      body: {
        version: versionHeader(await getVersion(c, id)),
        documentSha256,
        validUntil: validUntil === null ? { known: false, reason: "unset (CLK-10)" } : { known: true, value: validUntil },
        // A5: the floor and the back-solved margin are a note at approval in every mode, never a block.
        ...(can(actor, "cost.read") ? { note: { floorCheck: internal.floorCheck, impliedMargin: internal.impliedMargin, nonblocking: true } } : {}),
      },
    };
  }));

  /** Return to the estimator (the Owner, an Admin or a Project manager), or void (the Owner or an Admin): a reason, the revision read. */
  const close = (to: "returned" | "voided") =>
    route(to === "returned" ? "estimate.approve" : "estimate.void", async (req, actor, c) => {
      const id = idParam(req);
      const b = obj(req.body);
      const rev = revision(b);
      const reason = text(b, "reason", 500);
      const v = await lockedVersion(c, id);
      if (v.amends_id !== null && !can(actor, "changeorder.approve")) throw new HttpError(403, "forbidden", "Only the Owner or an Admin returns or voids a change order.");
      if (v.state === "accepted") throw new HttpError(409, "already_accepted", "An accepted version never changes; changes come as change orders.");
      if (to === "returned" && v.state !== "draft") throw new HttpError(409, "not_draft", `Version ${v.number} is ${v.state}; only a draft is returned to the estimator.`);
      if (to === "voided" && v.state !== "draft" && v.state !== "approved" && v.state !== "issued") throw new HttpError(409, "not_voidable", `Version ${v.number} is ${v.state}, which is final.`);
      if (v.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${v.revision}.`);
      const { rows } = await c.query("update estimate_version set state = $1, state_reason = $2 where id = $3 and revision = $4 returning id", [to, reason, id, rev]);
      if (!rows[0]) return staleOrMissing(c, "estimate_version", id);
      await recordStep(c, v.project_id);
      if (to === "returned") await noticeVersionEvent(c, actor, { event: "returned", versionId: id, projectId: v.project_id, versionNumber: v.number, isChange: v.amends_id !== null, preparedBy: v.prepared_by });
      return { body: { version: versionHeader(await getVersion(c, id)) } };
    });
  api.post("/quote-versions/:id/return", close("returned"));

  // Withdraw (A31b): the preparer takes back a quote version still waiting for approval. Written as the returned state with the
  // withdrawn flag (the guard allows it for the preparer only, on a quote version, from a draft). No "returned" notice goes out: the
  // waiting notice closes because its version is no longer a draft.
  api.post("/quote-versions/:id/withdraw", route("estimate.prepare", async (req, actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    // A blank or whitespace reason takes the default, as an absent one does.
    const typed = b.reason === undefined || b.reason === null || (typeof b.reason === "string" && b.reason.trim() === "") ? null : line(b, "reason", 500);
    const v = await lockedVersion(c, id);
    if (v.prepared_by !== actor.userId) throw new HttpError(403, "forbidden", "Only the person who prepared a version withdraws it; the Owner or an Admin voids instead.");
    if (v.amends_id !== null) throw new HttpError(409, "not_withdrawable", "A change order is not withdrawn; the Owner or an Admin returns or voids it.");
    if (v.state !== "draft") throw new HttpError(409, "not_draft", `Version ${v.number} is ${v.state}; only a draft is withdrawn.`);
    const { rows } = await c.query(
      "update estimate_version set state = 'returned', state_reason = $1, withdrawn = true where id = $2 and revision = $3 returning id",
      [typed ?? "Withdrawn by the preparer", id, v.revision],
    );
    if (!rows[0]) return staleOrMissing(c, "estimate_version", id);
    await recordStep(c, v.project_id);
    return { body: { version: versionHeader(await getVersion(c, id)) } };
  }));
  api.post("/quote-versions/:id/void", close("voided"));

  // Accept: Owner/Admin records the customer's acceptance with manual evidence bound to the document hash. One
  // transaction: the evidence row and the move. A retry with the same key gets the same result and writes nothing.
  const METHODS = ["signed_paper", "signed_pdf_returned", "other"] as const;
  api.post("/quote-versions/:id/accept", route("estimate.accept", async (req, actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    // A change order is accepted on its returned signed file, with schedule n+1 in the same transaction (T15).
    const { rows: kindOf } = await c.query<{ change: boolean }>("select amends_id is not null as change from estimate_version where id = $1", [id]);
    if (kindOf[0]?.change === true) return acceptChangeVersion(c, actor, id, b);
    const rev = revision(b);
    const key = idempotency(b);
    const documentSha256 = b.documentSha256;
    if (typeof documentSha256 !== "string" || !HEX64.test(documentSha256)) throw new HttpError(400, "invalid", "documentSha256 is required: the hash of the document the customer accepted.");
    const method = oneOf(b, "method", METHODS);
    const note = text(b, "note", 500);
    let customerAcceptedOn: string | null = null;
    if (b.customerAcceptedOn !== undefined && b.customerAcceptedOn !== null) {
      try {
        if (typeof b.customerAcceptedOn !== "string") throw new RangeError("not text");
        formatLongDay(b.customerAcceptedOn);
      } catch {
        throw new HttpError(400, "invalid", "customerAcceptedOn is a day, YYYY-MM-DD.");
      }
      customerAcceptedOn = b.customerAcceptedOn as string;
    }
    const detailOf = { documentSha256, method, note, customerAcceptedOn };

    const v = await lockedVersion(c, id);
    const respond = async (evidenceId: string) => ({ body: { version: versionHeader(await getVersion(c, id)), evidenceId } });
    // A retry: the key already on this version, with the same detail, gets the same result.
    const { rows: keyed } = await c.query<{ id: string; accepted_evidence_id: string; detail: Record<string, unknown> }>(
      `select v.id, v.accepted_evidence_id, e.detail from estimate_version v
         left join evidence e on e.company_id = v.company_id and e.id = v.accepted_evidence_id
        where v.acceptance_key = $1`,
      [key],
    );
    if (keyed[0]) {
      const same = keyed[0].id === id && Object.entries(detailOf).every(([k, value]) => (keyed[0]!.detail[k] ?? null) === value);
      if (!same) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return respond(keyed[0].accepted_evidence_id);
    }
    if (v.state === "accepted") throw new HttpError(409, "already_accepted", `Version ${v.number} is already accepted.`);
    if (await projectHasAcceptedVersion(c, v.project_id, id)) throw new HttpError(409, "another_version_accepted", ANOTHER_ACCEPTED_MESSAGE);
    const check = acceptCheck({ state: v.state, superseded: v.superseded, validUntil: v.valid_until, today: v.today });
    // An unknown valid-until (CLK-10 unset) is a warning, not a stop: the version is accepted with valid_until left unset (never made up).
    const validityUnknown = !check.ok && check.code === "validity_unknown";
    if (!check.ok && !validityUnknown) {
      const messages = {
        not_approved: `Version ${v.number} is ${v.state}; only an approved or issued version can be accepted.`,
        superseded: `Version ${v.number} has a newer version; it cannot be accepted.`,
        validity_unknown: "Price-hold days are unset (CLK-10), so no version can be accepted yet.",
        expired: `The price was valid until ${v.valid_until ?? "unknown"}; this version has expired.`,
      } as const;
      throw new HttpError(409, check.code, messages[check.code]);
    }
    if (v.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${v.revision}.`);
    if (documentSha256 !== v.document_sha256) throw new HttpError(409, "document_mismatch", "That is not the hash of this version's customer document.");
    if (customerAcceptedOn !== null && customerAcceptedOn > v.today) throw new HttpError(400, "invalid", "customerAcceptedOn cannot be in the future.");
    // The customer accepts a document that exists: not before the day it was approved and dated (review F22).
    if (customerAcceptedOn !== null && v.approved_day !== null && customerAcceptedOn < v.approved_day) {
      throw new HttpError(400, "invalid", `customerAcceptedOn cannot be before ${v.approved_day}, the day this version was approved.`);
    }
    // Every other refusal is above and throws; the press is recorded here, in this transaction, just before the write.
    if (validityUnknown) {
      await requireAcknowledged(c, { table: "estimate_version", id, projectId: v.project_id }, [{
        key: "quote.accept_validity_unknown",
        text: `Rule: a quote is accepted while its price is still valid. Version ${v.number} has no valid-until date because the price-hold days are unset (CLK-10), so its validity is not set. It is accepted with the valid-until left as "not set".`,
        values: { versionNumber: v.number },
      }], req.body);
    }
    const { rows: ev } = await c.query<{ id: string }>(
      `insert into evidence (company_id, kind, capability_mode, captured_by, subject_table, subject_id, detail)
       values (app_company_id(), 'quote_acceptance', 'manual', $1, 'estimate_version', $2, $3) returning id`,
      [actor.userId, id, JSON.stringify(detailOf)],
    );
    const evidenceId = ev[0]!.id;
    const { rows } = await c.query(
      "update estimate_version set state = 'accepted', accepted_evidence_id = $1, acceptance_key = $2 where id = $3 and revision = $4 returning id",
      [evidenceId, key, id, rev],
    );
    if (!rows[0]) return staleOrMissing(c, "estimate_version", id);
    await recordStep(c, v.project_id);
    return respond(evidenceId);
  }));

  // Decline (T13): the customer's no, recorded by Owner/Admin with a reason, from approved or issued. The version's live
  // agreement is voided in the same transaction, so nothing more is signed or sent for it.
  api.post("/quote-versions/:id/decline", route("estimate.accept", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const rev = revision(b);
    const reason = printable(text(b, "reason", 450), "reason");
    const v = await lockedVersion(c, id);
    const check = declineCheck({ state: v.state, reason });
    if (!check.ok) throw new HttpError(409, check.code === "not_approved" ? "not_declinable" : "invalid", `Version ${v.number} is ${v.state}; only an approved or issued version is declined.`);
    if (v.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${v.revision}.`);
    await c.query("update agreement set state = 'voided', void_reason = $2 where version_id = $1 and state = 'approved'", [id, `The customer declined quote version ${v.number}: ${reason}`]);
    const { rows } = await c.query("update estimate_version set state = 'declined', state_reason = $1 where id = $2 and revision = $3 returning id", [reason, id, rev]);
    if (!rows[0]) return staleOrMissing(c, "estimate_version", id);
    await recordStep(c, v.project_id);
    return { body: { version: versionHeader(await getVersion(c, id)) } };
  }));

  // The customer PDF, as stored at approval. Approved, issued and accepted versions only; never cached (FX02).
  api.get("/quote-versions/:id/document.pdf", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "estimate.read");
      refuseCustomerPaper(actor, "amounts"); // A32: customer paper is not the General contractor's unless his Customer amounts permission is stored
      const id = idParam(req);
      const row = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
        await jobScopeFor(c, actor, "estimate.read", req); // A15: Sales open a customer document only on a job they sold
        const { rows } = await c.query<{ number: number; state: VersionState; amends_id: string | null; pdf: Buffer | null; sha256: string | null }>(
          `select v.number, v.state, v.amends_id, d.pdf, d.sha256 from estimate_version v
             left join estimate_document d on d.company_id = v.company_id and d.version_id = v.id
            where v.id = $1`,
          [id],
        );
        return rows[0];
      });
      if (!row) throw new HttpError(404, "not_found", "Not found.");
      if ((row.state !== "approved" && row.state !== "issued" && row.state !== "accepted") || row.pdf === null || row.sha256 === null) {
        throw new HttpError(404, "no_document", "No customer document until Owner/Admin approves it.");
      }
      res.status(200);
      res.setHeader("content-type", "application/pdf");
      res.setHeader("content-length", String(row.pdf.length));
      res.setHeader("content-disposition", `inline; filename="${row.amends_id === null ? "quote" : "change-order"}-v${row.number}.pdf"`);
      res.setHeader("cache-control", "private, no-store");
      res.setHeader("etag", `"${row.sha256}"`);
      res.setHeader("x-rooftec-document-sha256", row.sha256);
      res.setHeader("x-content-type-options", "nosniff");
      res.end(row.pdf);
    } catch (error) {
      next(error);
    }
  });

  // Signed copy (A31b): the customer's signed copy of an approved or issued quote version, attached by the Owner, an Admin or the member who
  // handed it over. The route asks what the 059 guard asks, so a refusal is a 403 or 409 with a plain reason, never the guard's raw error.
  const COPY_METHODS = ["pdf_returned", "field_form_photo", "paper_in_person"] as const;
  api.post(
    "/quote-versions/:id/signed-copy",
    rawUpload({ db, auth }, "delivery.handover", async (req, actor, c, file) => {
      const id = idParam(req);
      const method = String(req.headers["x-rooftec-method"] ?? "");
      if (!(COPY_METHODS as readonly string[]).includes(method)) throw new HttpError(400, "invalid", `x-rooftec-method must be one of ${COPY_METHODS.join(", ")}.`);
      await jobScopeFor(c, actor, "delivery.handover", req); // A15: Sales act on a job they sold
      const v = await lockedVersion(c, id);
      const handedOver = actor.role === "owner_admin" ? true : ((await c.query("select 1 from delivery where version_id = $1 and handed_by = $2 limit 1", [id, actor.userId])).rowCount ?? 0) > 0;
      if (!handedOver || (actor.role !== "owner_admin" && actor.role !== "estimator" && actor.role !== "project_manager")) {
        throw new HttpError(403, "forbidden", "Only the Owner, an Admin or the member who handed this quote over attaches its signed copy.");
      }
      const fileSha = sha256Hex(file.bytes);
      const requestSha256 = sha256Hex(canonicalJson({ versionId: id, method, mediaType: file.mediaType, sha256: fileSha }));
      const cols = "id, version_id, method, media_type, byte_size, sha256, document_sha256, created_by, created_at";
      type CopyRow = { id: string; version_id: string; method: string; media_type: string; byte_size: number; sha256: string; document_sha256: string; created_by: string; created_at: Date };
      const view = (r: CopyRow) => ({ id: r.id, versionId: r.version_id, method: r.method, mediaType: r.media_type, byteSize: r.byte_size, sha256: r.sha256, documentSha256: r.document_sha256, createdAt: r.created_at.toISOString() });
      const { rows: keyed } = await c.query<CopyRow & { request_sha256: string }>(`select ${cols}, request_sha256 from quote_signed_copy where idempotency_key = $1`, [file.key]);
      if (keyed[0]) {
        if (keyed[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
        return { body: { file: view(keyed[0]) } };
      }
      if (v.amends_id !== null) throw new HttpError(409, "not_quote", "A change order's signed file is its returned file; this is for a quote version.");
      if (v.document_sha256 === null) throw new HttpError(409, "version_closed", "This version has no customer document yet: approve it first, then attach the signed copy.");
      if (v.state === "accepted") throw new HttpError(409, "version_closed", `Version ${v.number} is accepted: its signed copy is attached before it is accepted, so the accepted record stays as it is.`);
      if (v.state !== "approved" && v.state !== "issued") {
        // A voided, returned or declined version still has a customer document, so the copy is kept with a warning (Carson, 2026-12-16).
        await requireAcknowledged(c, { table: "estimate_version", id, projectId: v.project_id }, [{
          key: "quote.signed_copy_closed_version",
          text: `Rule: a signed copy goes with an approved or issued quote. Version ${v.number} is ${v.withdrawn ? "withdrawn" : v.state}; the copy is kept with it.`,
          values: { versionNumber: v.number, state: v.withdrawn ? "withdrawn" : v.state },
        }], { acknowledge: acknowledgeHeader(req) });
      }
      const { rows } = await c.query<CopyRow>(
        `insert into quote_signed_copy (company_id, version_id, method, media_type, bytes, byte_size, sha256, document_sha256, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (company_id, version_id, sha256) do nothing returning ${cols}`,
        [id, method, file.mediaType, file.bytes, file.bytes.length, fileSha, v.document_sha256, file.key, requestSha256],
      );
      if (rows[0]) {
        await recordStep(c, v.project_id);
        return { status: 201, body: { file: view(rows[0]) } };
      }
      const { rows: same } = await c.query<CopyRow>(`select ${cols} from quote_signed_copy where version_id = $1 and sha256 = $2`, [id, fileSha]);
      return { body: { file: view(same[0]!) } };
    }),
  );

  // The signed copy's bytes, as stored, for the Owner, an Admin and the member who attached it; sandboxed, never cached.
  api.get("/quote-versions/:id/signed-copy", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "estimate.read");
      const id = idParam(req);
      const row = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
        await jobScopeFor(c, actor, "estimate.read", req);
        const { rows } = await c.query<{ bytes: Buffer; media_type: string; sha256: string; created_by: string }>(
          "select bytes, media_type, sha256, created_by from quote_signed_copy where version_id = $1 order by created_at desc, id limit 1",
          [id],
        );
        return rows[0];
      });
      if (!row) throw new HttpError(404, "not_found", "Not found.");
      if (actor.role !== "owner_admin" && row.created_by !== actor.userId) throw new HttpError(403, "forbidden", "Only the Owner, an Admin or the member who attached the signed copy opens it.");
      const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" }[row.media_type] ?? "bin";
      res.status(200);
      res.setHeader("content-type", row.media_type);
      res.setHeader("content-length", String(row.bytes.length));
      res.setHeader("content-disposition", `attachment; filename="signed-copy-${row.sha256.slice(0, 12)}.${ext}"`);
      res.setHeader("content-security-policy", "sandbox; default-src 'none'; frame-ancestors 'none'");
      res.setHeader("cache-control", "private, no-store");
      res.setHeader("etag", `"${row.sha256}"`);
      res.setHeader("x-rooftec-file-sha256", row.sha256);
      res.setHeader("x-content-type-options", "nosniff");
      res.end(row.bytes);
    } catch (error) {
      next(error);
    }
  });

  registerChangeOrderRoutes(api, route, { db, auth, defaultsFor });
}
