import express, { type NextFunction, type Request, type Response } from "express";
import { recordStep } from "./steps";
import type pg from "pg";

import {
  type ChangeOrderDocument,
  type Cents,
  type ImpactInput,
  type ImpactItem,
  type ImpactSchedule,
  type InstallmentAmounts,
  type InstallmentKind,
  type Maybe,
  type ReadinessStatus,
  ChangeOrderDocumentError,
  READINESS_LINES,
  acceptCheck,
  buildChangeOrder,
  canonicalJson,
  changeImpact,
  changedPricesSheet,
  changeOrderToCanonical,
  changeOrderUnprintable,
  customerFromCanonical,
  entered,
  formatDollars,
  formatLongDay,
  known,
  quoteFromSnapshot,
  rescheduleForChange,
  snapshotFromCanonical,
  unknown,
} from "@rooftec/domain";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, can, HttpError } from "./authorize";
import { isUuid, withTenant } from "./db";
import { type Handler, headersOf, idParam, revision, staleOrMissing } from "./http";
import { rawUpload } from "./raw-upload";
import { requireAcknowledged, type Warning } from "./warnings";
import { getProjectRef } from "./measurements";
import { renderChangeOrderPdf } from "./change-order-pdf";
import { SAMPLE_PRICES_NOTE, versionIsSample } from "./sample-prices";
import { agreementPropertyText, customerDocumentFacts } from "./payment-documents";
import { CONTRACT_TOTAL_UNKNOWN, currentSchedule, lockPayments, writeChangeSchedule } from "./payment-ledger";
import { sha256Hex } from "./quote-pdf";
import type { DefaultsAsOf } from "./settings";
import { getVersion, idempotency, lockedVersion, printable, projectHasAcceptedVersion, versionChangedPrices, versionHeader, type VersionRow } from "./quotes";

/**
 * Change orders (T15, P05; D1 and D2 signed 2026-11-16). A change is a new version of the accepted option that amends its
 * root (amends_id) and carries a change_order row with the money and the reason. It is priced by the ordinary prepare path
 * (re-frozen from live inputs, FX07, or a typed final total, FX10), approved with its own customer document (the change
 * order), accepted only on the customer's returned signed file, and the final installment absorbs it in the acceptance
 * transaction (schedule n+1). The root, its documents, its agreement, work order and material order never change. The
 * database's guards (migrations 026 and 027) are the backstop; each route checks first and answers 409.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** The version_accepted answer for a prepare on an accepted version whose agreement is not executed yet (nothing to amend: it says what to do). */
export const VERSION_ACCEPTED_MESSAGE = "This version is accepted: execute its agreement, then changes come as a change order.";

/** Another version is accepted (CG3, one accepted version per project): the answer says what to do instead (exception 3, nothing to acknowledge). */
export const ANOTHER_ACCEPTED_MESSAGE =
  "Another version of this project is accepted, so this one cannot be approved or accepted. To change the price, start a change order on the accepted version.";

/** Cents as signed dollars text: "1200.00", "-300.00". */
export function signedDollars(c: Cents): string {
  return c < 0n ? `-${formatDollars(-c)}` : formatDollars(c);
}

const money = (cents: string) => ({ cents, dollars: signedDollars(BigInt(cents)) });

// ---------- the executed agreement and its contract ----------

export interface ChangeContract {
  agreementId: string;
  rootId: string;
  optionId: string;
  rootNumber: number;
  baseId: string;
  oldTotal: Cents;
}

/** The project's executed agreement, its root version and the contract version now in force; 409 when no agreement is executed or its total is unknown (a write needs the arithmetic). */
export async function changeContract(c: pg.PoolClient, projectId: string): Promise<ChangeContract> {
  const r = await readChangeContract(c, projectId);
  if (r.oldTotal === null) throw new HttpError(409, "contract_total_unknown", CONTRACT_TOTAL_UNKNOWN);
  return { ...r, oldTotal: r.oldTotal };
}

/** The read form of changeContract: the contract total stays null (unknown) instead of refusing; still 409 when no agreement is executed. */
export async function readChangeContract(c: pg.PoolClient, projectId: string): Promise<Omit<ChangeContract, "oldTotal"> & { oldTotal: Cents | null }> {
  const { rows } = await c.query<{ agreement_id: string; root_id: string; option_id: string; version_number: number; base_id: string; old_total: string | null }>(
    `select a.id as agreement_id, a.version_id as root_id, v.option_id, a.version_number, b.id as base_id, b.total_cents::text as old_total
       from agreement a
       join estimate_version v on v.company_id = a.company_id and v.id = a.version_id
       join estimate_version b on b.company_id = a.company_id and b.id = agreement_contract_version(a.company_id, a.id)
      where a.project_id = $1 and a.state = 'executed'
      order by a.executed_at desc, a.id limit 1`,
    [projectId],
  );
  const r = rows[0];
  if (!r) throw new HttpError(409, "change_needs_executed_agreement", "A change order needs the executed agreement.");
  return { agreementId: r.agreement_id, rootId: r.root_id, optionId: r.option_id, rootNumber: r.version_number, baseId: r.base_id, oldTotal: r.old_total === null ? null : BigInt(r.old_total) };
}

export interface ChangeLineInput {
  readonly text: string;
  readonly cents: Cents;
}

/** The change_order row, written in the change version's own transaction (the database checks every figure again). */
export async function insertChangeOrder(
  c: pg.PoolClient,
  r: {
    projectId: string;
    optionId: string;
    versionId: string;
    contract: ChangeContract;
    kind: string;
    reason: string;
    midInstall: boolean;
    newTotal: Cents;
    lines: readonly ChangeLineInput[];
  },
): Promise<void> {
  const lines = r.lines.map((l) => ({ text: l.text, cents: l.cents.toString() }));
  await c.query(
    `insert into change_order (company_id, project_id, option_id, version_id, root_version_id, base_version_id, kind, reason, mid_install,
                               old_total_cents, new_total_cents, change_cents, change_lines)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9::bigint, $10::bigint, $11::bigint, $12::jsonb)`,
    [
      r.projectId, r.optionId, r.versionId, r.contract.rootId, r.contract.baseId, r.kind, r.reason, r.midInstall,
      r.contract.oldTotal.toString(), r.newTotal.toString(), (r.newTotal - r.contract.oldTotal).toString(), JSON.stringify(lines),
    ],
  );
}

interface ChangeRow {
  version_id: string;
  root_version_id: string;
  base_version_id: string;
  kind: string;
  reason: string;
  mid_install: boolean;
  old_total_cents: string;
  new_total_cents: string;
  change_cents: string;
  change_lines: { text: string; cents: string }[];
}

const CHANGE_COLS = `version_id, root_version_id, base_version_id, kind, reason, mid_install, old_total_cents::text, new_total_cents::text,
  change_cents::text, change_lines`;

async function changeRow(c: pg.PoolClient, versionId: string): Promise<ChangeRow | null> {
  const { rows } = await c.query<ChangeRow>(`select ${CHANGE_COLS} from change_order where version_id = $1`, [versionId]);
  return rows[0] ?? null;
}

/** The change's money and reason as the version's detail shows them; null for a version that is not a change. */
export async function changeOrderView(c: pg.PoolClient, versionId: string) {
  const r = await changeRow(c, versionId);
  if (!r) return null;
  return {
    kind: r.kind,
    reason: r.reason,
    midInstall: r.mid_install,
    baseVersionId: r.base_version_id,
    oldTotal: money(r.old_total_cents),
    change: money(r.change_cents),
    newTotal: money(r.new_total_cents),
    lines: r.change_lines.map((l) => ({ text: l.text, cents: l.cents, amount: signedDollars(BigInt(l.cents)) })),
  };
}

// ---------- the change-order document ----------

/** The approval day and the day the price hold ends, in the job's time zone (its area's, else the company's; A60e). "Valid until" is null while CLK-10 is unset. */
export async function holdDays(c: pg.PoolClient, projectId: string, hold: number | null): Promise<{ dated: string; validUntil: string | null }> {
  const { rows } = await c.query<{ dated: string; valid_until: string | null }>(
    `select to_char(d, 'YYYY-MM-DD') as dated, case when $1::int is null then null else to_char(d + $1::int, 'YYYY-MM-DD') end as valid_until
       from (select (now() at time zone project_time_zone(app_company_id(), $2))::date as d) x`,
    [hold, projectId],
  );
  return { dated: rows[0]!.dated, validUntil: rows[0]!.valid_until };
}

/**
 * The change order document of a change version, from entered and measured values only: the S49 block and the customer's names
 * from the agreement, the entered reason and lines, the scope and work not included from the version's frozen customer view,
 * and the old and new totals from the change_order row. 409 required_fields, internal_figure or lines_mismatch from the domain.
 */
export async function buildChangeDocument(c: pg.PoolClient, v: { id: string; amends_id: string | null }, validUntil: string | null): Promise<ChangeOrderDocument> {
  if (v.amends_id === null) throw new TypeError("not a change version");
  const { rows: ag } = await c.query<{ id: string; version_number: number; executed_day: string }>(
    `select a.id, a.version_number, to_char((a.executed_at at time zone co.time_zone)::date, 'YYYY-MM-DD') as executed_day
       from agreement a join company co on co.id = a.company_id
      where a.version_id = $1 and a.state = 'executed' limit 1`,
    [v.amends_id],
  );
  if (!ag[0]) throw new HttpError(409, "change_needs_executed_agreement", "A change order needs the executed agreement.");
  const agreement = ag[0];
  const { s49, customer } = await customerDocumentFacts(c, agreement.id);
  const property = await agreementPropertyText(c, agreement.id);
  const change = await changeRow(c, v.id);
  if (!change) throw new HttpError(409, "change_order_missing", "This change version has no change order record.");
  const { rows: stored } = await c.query<{ customer_json: string }>("select customer_json from estimate_version where id = $1", [v.id]);
  const view = customerFromCanonical(stored[0]!.customer_json);
  const typed = <T>(value: T, what: string) => entered(value, what, "");
  try {
    return buildChangeOrder({
      s49,
      customer,
      property,
      agreementOn: agreement.executed_day,
      versionNumber: agreement.version_number,
      reason: typed(change.reason, "change order reason"),
      lines: change.change_lines.map((l) => ({ text: typed(l.text, "change order line"), cents: typed(BigInt(l.cents), "change order line amount") })),
      scope: view.sections.map((s) => `${s.structureName}, ${s.name}`),
      totals: { old: BigInt(change.old_total_cents), next: BigInt(change.new_total_cents) },
      workNotIncluded: [...view.excluded.map((e) => typed(`${e.name}: ${e.reason}`, "section exclusion")), ...view.workNotIncluded],
      validUntil,
    });
  } catch (error) {
    if (error instanceof ChangeOrderDocumentError) {
      const message =
        error.code === "required_fields"
          ? "A change order needs the contractor's legal name and address (S49) on the company record."
          : error.code === "lines_mismatch"
            ? "The change lines do not add up to the change."
            : "The change order would print an internal figure; correct the text and prepare it again.";
      throw new HttpError(409, error.code, message, error.code === "required_fields" ? { missing: error.detail } : { fields: error.detail });
    }
    if (error instanceof RangeError) throw new HttpError(409, "unprintable_text", `The change order cannot print its text: ${error.message}.`);
    throw error;
  }
}

/** Renders the document at approval: the canonical JSON and the PDF bytes; 409 unprintable_text naming the fields when the PDF cannot print it. */
export async function renderChangeDocument(c: pg.PoolClient, v: { id: string; amends_id: string | null }, validUntil: string | null): Promise<{ documentJson: string; pdf: Uint8Array }> {
  const doc = await buildChangeDocument(c, v, validUntil);
  const fields = changeOrderUnprintable(doc);
  if (fields.length > 0) {
    throw new HttpError(409, "unprintable_text", `The change order PDF cannot print some of this change's text: ${[...new Set(fields)].join(", ")}. Correct it and prepare the change again.`, { fields });
  }
  return { documentJson: changeOrderToCanonical(doc), pdf: renderChangeOrderPdf(doc, (await versionIsSample(c, v.id)) ? SAMPLE_PRICES_NOTE : undefined) };
}

/** What approval would print for a draft change, or null when it cannot be built yet (the reason is the approval's own 409). */
export async function changeDocumentPreview(c: pg.PoolClient, v: { id: string; project_id: string; amends_id: string | null; hold_days: number | null }): Promise<ChangeOrderDocument | null> {
  try {
    const { validUntil } = await holdDays(c, v.project_id, v.hold_days);
    return await buildChangeDocument(c, v, validUntil);
  } catch (error) {
    if (error instanceof HttpError) return null;
    throw error;
  }
}

// ---------- acceptance ----------

const FILE_COLS = "id, version_id, method, media_type, byte_size, sha256, document_sha256, created_at";

interface FileRow {
  id: string;
  version_id: string;
  method: string;
  media_type: string;
  byte_size: number;
  sha256: string;
  document_sha256: string | null;
  created_at: Date;
}

const fileView = (r: FileRow) => ({
  id: r.id,
  versionId: r.version_id,
  method: r.method,
  mediaType: r.media_type,
  byteSize: r.byte_size,
  sha256: r.sha256,
  documentSha256: r.document_sha256,
  createdAt: r.created_at.toISOString(),
});

/** The evidence method of an acceptance the Owner acknowledged with no returned signed copy on file (migration 351 reads it). */
const NO_SIGNED_COPY = "acknowledged_no_signed_copy";

/** A raw upload has no JSON body: the fingerprints of the warnings it acknowledges travel in the header x-rooftec-acknowledge, comma separated (as server/quotes.ts reads it). */
function acknowledgeHeader(req: Request): string[] | undefined {
  const h = req.headers["x-rooftec-acknowledge"];
  if (typeof h !== "string" || h.trim() === "") return undefined;
  return h.split(",").map((x) => x.trim()).filter((x) => x !== "");
}

/** The schedule a change's acceptance wrote (by its own key), or null when the agreement had none. */
async function scheduleOfChange(c: pg.PoolClient, agreementId: string, versionId: string): Promise<{ id: string; number: number } | null> {
  const { rows } = await c.query<{ id: string; schedule_number: number }>("select id, schedule_number from payment_schedule where agreement_id = $1 and idempotency_key = $2", [agreementId, `change-schedule:${versionId}`]);
  return rows[0] ? { id: rows[0].id, number: rows[0].schedule_number } : null;
}

const CHANGE_ACCEPT_MESSAGES = (v: VersionRow) =>
  ({
    not_approved: `Version ${v.number} is ${v.state}; only an approved or issued change order can be accepted.`,
    superseded: `Version ${v.number} has a newer version; it cannot be accepted.`,
    validity_unknown: "Price-hold days are unset (CLK-10), so no change order can be accepted yet.",
    expired: `The price was valid until ${v.valid_until ?? "unknown"}; this change order has expired.`,
  }) as const;

/**
 * Accept a change version (POST /quote-versions/:id/accept for a version with amends_id): one transaction under the version's
 * locks and then the agreement's payment lock. The evidence is manual, bound to the change document's hash and to the returned
 * signed file; the version moves to accepted; schedule n+1 is written after the move (the money guard and the commit check
 * hold the two together). A retry with the same key and request gets the same result and writes nothing.
 */
export async function acceptChangeVersion(c: pg.PoolClient, actor: Actor, id: string, b: Record<string, unknown>): Promise<{ status?: number; body: unknown }> {
  const rev = revision(b);
  const key = idempotency(b);
  const claimedSha = b.documentSha256;
  if (claimedSha !== undefined && claimedSha !== null && (typeof claimedSha !== "string" || !/^[0-9a-f]{64}$/.test(claimedSha))) {
    throw new HttpError(400, "invalid", "documentSha256, when sent, is the hash of the change order document.");
  }
  let note: string | null = null;
  if (b.note !== undefined && b.note !== null) {
    if (typeof b.note !== "string" || !b.note.trim() || b.note.trim().length > 500) throw new HttpError(400, "invalid", "note is text of 1 to 500 characters.");
    note = printable(b.note.trim(), "note");
  }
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
  const returnFileId = typeof b.returnFileId === "string" && isUuid(b.returnFileId) ? b.returnFileId.toLowerCase() : null;

  const v = await lockedVersion(c, id);
  // Close takes this lock too: a change accepted while the job closes waits for it, then meets the closed record.
  await c.query("select pg_advisory_xact_lock(hashtextextended('closeout:' || $1::text, 0))", [v.project_id]);
  const sentFile = { documentSha256: v.document_sha256, returnFileId, method: "change_order_returned", note, customerAcceptedOn };
  const { rows: keyed } = await c.query<{ id: string; accepted_evidence_id: string; detail: Record<string, unknown> }>(
    `select v.id, v.accepted_evidence_id, e.detail from estimate_version v
       left join evidence e on e.company_id = v.company_id and e.id = v.accepted_evidence_id
      where v.acceptance_key = $1`,
    [key],
  );
  if (keyed[0]) {
    // An acceptance recorded without a signed copy (acknowledged) names no file; one that names a file is compared with the file the retry sends.
    const noCopy = keyed[0].detail.method === NO_SIGNED_COPY;
    const same = keyed[0].id === id && Object.entries(sentFile).every(([k, value]) => (k === "method" || (noCopy && k === "returnFileId")) || (keyed[0]!.detail[k] ?? null) === value);
    if (!same) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
    const agreementId = (await c.query<{ id: string }>("select id from agreement where version_id = $1 and state = 'executed' limit 1", [v.amends_id])).rows[0]?.id;
    return { body: { version: versionHeader(await getVersion(c, id)), evidenceId: keyed[0].accepted_evidence_id, schedule: agreementId ? await scheduleOfChange(c, agreementId, id) : null } };
  }
  if (v.state === "accepted") throw new HttpError(409, "already_accepted", `Version ${v.number} is already accepted.`);
  const jobClosed = (await c.query("select 1 from completion_record where project_id = $1 and kind = 'closed'", [v.project_id])).rowCount! > 0;
  const check = acceptCheck({ state: v.state, superseded: v.superseded, validUntil: v.valid_until, today: v.today });
  // An unknown valid-until (CLK-10 unset) is a warning below, not a stop; the change order is accepted with valid_until left unset.
  const validityUnknown = !check.ok && check.code === "validity_unknown";
  if (!check.ok && !validityUnknown) throw new HttpError(409, check.code, CHANGE_ACCEPT_MESSAGES(v)[check.code]);
  if (await projectHasAcceptedVersion(c, v.project_id, id)) throw new HttpError(409, "another_version_accepted", ANOTHER_ACCEPTED_MESSAGE);
  if (v.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${v.revision}.`);
  // The customer's signed copy: the returned file this request names, when it is this version's own and was returned for this document.
  const { rows: file } = returnFileId === null ? { rows: [] } : await c.query<{ id: string; document_sha256: string | null }>("select id, document_sha256 from change_order_return_file where id = $1 and version_id = $2", [returnFileId, id]);
  const hasSignedCopy = file[0] !== undefined && v.document_sha256 !== null && file[0].document_sha256 === v.document_sha256;
  if (claimedSha !== undefined && claimedSha !== null && claimedSha !== v.document_sha256) {
    throw new HttpError(409, "document_mismatch", "That is not the hash of this change order's document.");
  }
  if (customerAcceptedOn !== null && customerAcceptedOn > v.today) throw new HttpError(400, "invalid", "customerAcceptedOn cannot be in the future.");
  if (customerAcceptedOn !== null && v.approved_day !== null && customerAcceptedOn < v.approved_day) {
    throw new HttpError(400, "invalid", `customerAcceptedOn cannot be before ${v.approved_day}, the day this change order was approved.`);
  }
  const { rows: ag } = await c.query<{ id: string }>("select id from agreement where version_id = $1 and state = 'executed' limit 1", [v.amends_id]);
  if (!ag[0]) throw new HttpError(409, "change_needs_executed_agreement", "A change order needs the executed agreement.");
  const agreementId = ag[0].id;
  await lockPayments(c, agreementId);

  // Rules that warn and never stop (Carson, 2026-12-16; docs/spec/acknowledge.md). Every refusal above and below this call throws, so a refused
  // request rolls the recorded acknowledgement back with everything else.
  const warnings: Warning[] = [];
  if (validityUnknown) {
    warnings.push({
      key: "quote.accept_validity_unknown",
      text: `Rule: a quote is accepted while its price is still valid. Change order v${v.number} has no valid-until date because the price-hold days are unset (CLK-10), so its validity is not set. It is accepted with the valid-until left as "not set".`,
      values: { versionNumber: v.number },
    });
  }
  if (jobClosed) {
    warnings.push({
      key: "change_order.accept_job_closed",
      text: `Rule: a change order is accepted while the job is open. The job is closed, and change order v${v.number} is accepted on it all the same.`,
      values: { versionNumber: v.number },
    });
  }
  if (!hasSignedCopy) {
    warnings.push({
      key: "change_order.accept_without_signed_copy",
      text: `Rule: a change order is accepted on the customer's returned signed copy. No signed copy of change order v${v.number} is on file. It is accepted without one, and the record says none was on file.`,
      values: { versionNumber: v.number, documentSha256: v.document_sha256 },
    });
  }
  if (warnings.length > 0) await requireAcknowledged(c, { table: "estimate_version", id, projectId: v.project_id }, warnings, b);
  const detailOf = hasSignedCopy ? sentFile : { ...sentFile, returnFileId: null, method: NO_SIGNED_COPY };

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
  const schedule = await writeChangeSchedule(c, agreementId, id);
  return { body: { version: versionHeader(await getVersion(c, id)), evidenceId, schedule: schedule ? { id: schedule.id, number: schedule.number } : null } };
}

// ---------- the impact of a change ----------

const maybeView = (m: Maybe<bigint> | null) => (m === null ? null : m.known ? { known: true as const, value: m.value.toString() } : { known: false as const, reason: m.reason });

const itemView = (i: ImpactItem) => ({ area: i.area, code: i.code, subject: i.subject, delta: maybeView(i.delta), owner: i.owner, nextAction: i.nextAction });

/** The whole units of a version's measured take-off, by line key, re-derived from its snapshot alone (unknown names its constant). */
function takeoffUnits(snapshotJson: string): { lineKey: string; label: string; units: Maybe<bigint> }[] {
  const result = quoteFromSnapshot(snapshotFromCanonical(snapshotJson));
  return result.draft.takeoff.lines.map((l) => ({ lineKey: l.key as string, label: l.label, units: l.quantity.known ? known(l.quantity.value.units) : unknown(l.quantity.reason) }));
}

/** What an unaccepted change would touch, from the agreement's live records: materials, crew, dates, readiness and the invoices. */
async function impactOf(c: pg.PoolClient, project: { id: string }, contract: ChangeContract, change: { id: string; number: number; total: Cents; snapshotJson: string }, base: { number: number }): Promise<readonly ImpactItem[]> {
  const { rows: lines } = await c.query<{ line_key: string; label: string; ordered: string; fulfilled: string; outstanding: string }>(
    `select l.line_key, min(l.label) as label, sum(l.ordered_units)::text as ordered, sum(f.fulfilled)::text as fulfilled, sum(f.outstanding)::text as outstanding
       from material_order o
       join material_order_line l on l.company_id = o.company_id and l.order_id = o.id
       cross join lateral line_fulfilment(l.company_id, l.id) f
      where o.agreement_id = $1 and l.reorder_of_line_id is null and l.ordered_units is not null
      group by l.line_key order by l.line_key`,
    [contract.agreementId],
  );
  // A line whose ordered quantity is unknown stays unknown (never zero, never dropped): the impact reads quantity_unknown for it.
  const { rows: unknownLines } = await c.query<{ line_key: string; label: string; reason: string | null }>(
    `select l.line_key, min(l.label) as label, min(l.quantity_unknown_reason) as reason
       from material_order o join material_order_line l on l.company_id = o.company_id and l.order_id = o.id
      where o.agreement_id = $1 and l.reorder_of_line_id is null and l.ordered_units is null
      group by l.line_key order by l.line_key`,
    [contract.agreementId],
  );
  const { rows: wo } = await c.query<{ id: string; number: number; accepted: boolean }>(
    `select w.id, w.number, exists (select 1 from work_order_acceptance a where a.company_id = w.company_id and a.work_order_version_id = w.id and a.decision = 'accepted') as accepted
       from work_order_version w where w.project_id = $1 order by w.number desc limit 1`,
    [project.id],
  );
  const { rows: se } = await c.query<{ id: string; starts_on: string; status: "tentative" | "confirmed" | "cancelled" }>(
    `select e.id, to_char(e.starts_on, 'YYYY-MM-DD') as starts_on, e.status from schedule_entry e
      where e.project_id = $1 and e.kind = 'install' and not exists (select 1 from schedule_entry n where n.company_id = e.company_id and n.supersedes_id = e.id)
      order by e.created_at desc, e.id limit 1`,
    [project.id],
  );
  const { rows: blockers } = await c.query<{ line: string; status: ReadinessStatus }>("select line, status from readiness_blockers(app_company_id(), $1)", [project.id]);
  const facts = READINESS_LINES.map((line) => ({ line, status: blockers.find((b) => b.line === line)?.status ?? ("ready" as ReadinessStatus) }));

  const current = await currentSchedule(c, contract.agreementId);
  let schedule: ImpactSchedule = { kind: "none" };
  if (current) {
    const old: InstallmentAmounts = { deposit: current.installments.deposit.amountCents, progress: current.installments.progress.amountCents, final: current.installments.final.amountCents };
    const finalInvoiced = ((await c.query("select 1 from payment_document where agreement_id = $1 and kind = 'invoice' and installment_kind = 'final' limit 1", [contract.agreementId])).rowCount ?? 0) > 0;
    const credits = BigInt((await c.query<{ v: string }>("select coalesce(sum(amount_cents), 0)::text as v from payment_document where agreement_id = $1 and kind = 'credit_memo'", [contract.agreementId])).rows[0]!.v);
    const finalPaid = BigInt((await c.query<{ v: string }>("select installment_paid_cents(app_company_id(), $1, 'final'::installment_kind)::text as v", [current.id])).rows[0]!.v);
    const result = rescheduleForChange(old, change.total - current.contractCents, { finalInvoiced, credits, finalPaid });
    schedule = result.ok ? { kind: "next", old, next: result.installments } : { kind: "refused", code: result.code };
  }
  const input: ImpactInput = {
    base: { versionId: contract.baseId, number: base.number, total: contract.oldTotal },
    next: { versionId: change.id, number: change.number, total: change.total },
    orderLines: [
      ...lines.filter((l) => !unknownLines.some((u) => u.line_key === l.line_key)).map((l) => ({ lineKey: l.line_key, label: l.label, ordered: BigInt(l.ordered), fulfilled: BigInt(l.fulfilled), outstanding: BigInt(l.outstanding) })),
      ...unknownLines.map((u) => ({ lineKey: u.line_key, label: u.label, ordered: 0n, fulfilled: 0n, outstanding: 0n, orderedUnknown: u.reason ?? "quantity not known" })),
    ],
    nextUnits: takeoffUnits(change.snapshotJson),
    workOrder: wo[0] ? { versionId: wo[0].id, number: wo[0].number, accepted: wo[0].accepted } : null,
    schedule: se[0] && se[0].status !== "cancelled" ? { entryId: se[0].id, startsOn: se[0].starts_on, status: se[0].status } : null,
    facts,
    invoices: { schedule },
  };
  return changeImpact(input);
}

// ---------- the routes ----------

export function registerChangeOrderRoutes(api: express.Router, route: Route, deps: { db: pg.Pool; auth: Auth; defaultsFor: DefaultsAsOf }): void {
  const { db, auth, defaultsFor } = deps;
  const METHODS = ["pdf_returned", "field_form_photo", "paper_in_person"] as const;

  // P-84, the Approve sheet's list (plan 1.4c part 7): every price on a version that differs from its default, with the default's ID,
  // the price used, who changed it and when. A changed cost is listed without its amounts to an approver who may not see costs; none differs: empty.
  api.get("/quote-versions/:id/changed-prices", route("changeorder.approve", async (req, actor, c) => {
    const id = idParam(req);
    await getVersion(c, id); // 404 for another company's version
    const sheet = changedPricesSheet(await versionChangedPrices(c, defaultsFor, id), can(actor, "cost.read"));
    return { body: { versionId: id, changedPrices: sheet.prices, everyPriceIsADefault: sheet.everyPriceIsADefault, sentence: sheet.sentence } };
  }));

  // The customer's signed change order, returned: PDF, JPEG or PNG (PHO-3 at most), authorized before the body is read.
  api.post(
    "/quote-versions/:id/change-return-files",
    rawUpload({ db, auth }, "estimate.accept", async (req, _actor, c, file) => {
      const id = idParam(req);
      const method = String(req.headers["x-rooftec-method"] ?? "");
      if (!(METHODS as readonly string[]).includes(method)) throw new HttpError(400, "invalid", `x-rooftec-method must be one of ${METHODS.join(", ")}.`);
      const v = await lockedVersion(c, id);
      // A plain quote has no returned file, and an accepted change order stays as it is (its record is never overwritten).
      if (v.amends_id === null || v.state === "accepted") {
        throw new HttpError(409, "change_closed", v.amends_id === null ? "Only a change order takes a returned file." : `Change order v${v.number} is accepted: its record stays as it is, so a returned file is not added to it.`);
      }
      const fileSha = sha256Hex(file.bytes);
      const requestSha256 = sha256Hex(canonicalJson({ versionId: id, method, mediaType: file.mediaType, sha256: fileSha }));
      const { rows: keyed } = await c.query<FileRow & { request_sha256: string }>(`select ${FILE_COLS}, request_sha256 from change_order_return_file where idempotency_key = $1`, [file.key]);
      if (keyed[0]) {
        if (keyed[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
        return { body: { file: fileView(keyed[0]) } };
      }
      if (v.state !== "approved" && v.state !== "issued") {
        // A draft, returned, voided or declined change order has no live signed copy to attach to; the file is kept with it after a warning (Carson, 2026-12-16).
        await requireAcknowledged(c, { table: "estimate_version", id, projectId: v.project_id }, [{
          key: "change_order.returned_file_on_draft",
          text: `Rule: a returned signed file goes with an approved or issued change order. Change order v${v.number} is ${v.withdrawn ? "withdrawn" : v.state}${v.document_sha256 === null ? " and has no customer document yet, so the file names none and cannot be its signed copy" : ""}; the file is kept with it.`,
          values: { versionNumber: v.number, state: v.withdrawn ? "withdrawn" : v.state },
        }], { acknowledge: acknowledgeHeader(req) });
      }
      const { rows } = await c.query<FileRow>(
        `insert into change_order_return_file (company_id, version_id, method, media_type, bytes, byte_size, sha256, document_sha256, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (company_id, version_id, sha256) do nothing returning ${FILE_COLS}`,
        [id, method, file.mediaType, file.bytes, file.bytes.length, fileSha, v.document_sha256, file.key, requestSha256],
      );
      if (rows[0]) return { status: 201, body: { file: fileView(rows[0]) } };
      // The same bytes were returned already for this version (another key): that row is the file.
      const { rows: same } = await c.query<FileRow>(`select ${FILE_COLS} from change_order_return_file where version_id = $1 and sha256 = $2`, [id, fileSha]);
      return { body: { file: fileView(same[0]!) } };
    }),
  );

  // The returned file's bytes, as stored: a download, sandboxed, never cached.
  api.get("/quote-versions/:id/change-return-files/:fileId", async (req: Request, res: Response, next: NextFunction) => {
    try {
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "estimate.accept");
      const id = idParam(req);
      const fileId = String(req.params.fileId);
      if (!isUuid(fileId)) throw new HttpError(404, "not_found", "Not found.");
      const row = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
        const { rows } = await c.query<{ bytes: Buffer; media_type: string; sha256: string }>(
          "select bytes, media_type, sha256 from change_order_return_file where version_id = $1 and id = $2",
          [id, fileId.toLowerCase()],
        );
        return rows[0];
      });
      if (!row) throw new HttpError(404, "not_found", "Not found.");
      const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" }[row.media_type] ?? "bin";
      res.status(200);
      res.setHeader("content-type", row.media_type);
      res.setHeader("content-length", String(row.bytes.length));
      res.setHeader("content-disposition", `attachment; filename="change-return-${row.sha256.slice(0, 12)}.${ext}"`);
      res.setHeader("content-security-policy", "sandbox; default-src 'none'; frame-ancestors 'none'");
      res.setHeader("cache-control", "private, no-store");
      res.setHeader("etag", `"${row.sha256}"`);
      res.setHeader("x-rooftec-document-sha256", row.sha256);
      res.setHeader("x-content-type-options", "nosniff");
      res.end(row.bytes);
    } catch (error) {
      next(error);
    }
  });

  // The lineage and what the newest unaccepted change would touch (CG10). Owner/Admin only: it holds money.
  api.get("/projects/:id/change-orders", route("payment.read", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const empty = { root: null, contractVersionId: null, contractTotal: null, changes: [], impact: [] };
    const { rows: ag } = await c.query<{ id: string }>("select id from agreement where project_id = $1 and state = 'executed' order by executed_at desc, id limit 1", [project.id]);
    if (!ag[0]) return { body: empty };
    const read = await readChangeContract(c, project.id);
    // The contract total is unknown: the page shows it unknown (no change order can exist without a known total); only a write refuses.
    if (read.oldTotal === null) {
      const { rows: unknownRoot } = await c.query<{ number: number; total: string | null }>("select number, total_cents::text as total from estimate_version where id = $1", [read.rootId]);
      return { body: { root: { versionId: read.rootId, number: unknownRoot[0]!.number, total: unknownRoot[0]!.total }, contractVersionId: read.baseId, contractTotal: null, changes: [], impact: [] } };
    }
    const contract: ChangeContract = { ...read, oldTotal: read.oldTotal };
    const { rows: roots } = await c.query<{ id: string; number: number; total: string | null }>("select id, number, total_cents::text as total from estimate_version where id = $1", [contract.rootId]);
    const { rows: changes } = await c.query<
      ChangeRow & { number: number; state: string; document_sha256: string | null; accepted_at: Date | null; snapshot_json: string; total_cents: string }
    >(
      `select co.version_id, co.root_version_id, co.base_version_id, co.kind, co.reason, co.mid_install, co.old_total_cents::text, co.new_total_cents::text,
              co.change_cents::text, co.change_lines,
              v.number, v.state, v.document_sha256, v.accepted_at, v.snapshot_json, v.total_cents::text as total_cents
         from change_order co join estimate_version v on v.company_id = co.company_id and v.id = co.version_id
        where co.root_version_id = $1 order by v.number`,
      [contract.rootId],
    );
    const { rows: files } = await c.query<{ id: string; version_id: string; method: string; created_at: Date }>(
      "select f.id, f.version_id, f.method, f.created_at from change_order_return_file f join change_order co on co.company_id = f.company_id and co.version_id = f.version_id where co.root_version_id = $1 and f.document_sha256 is not null order by f.created_at, f.id",
      [contract.rootId],
    );
    const { rows: cv } = await c.query<{ number: number }>("select number from estimate_version where id = $1", [contract.baseId]);
    const live = [...changes].reverse().find((r) => r.state === "draft" || r.state === "approved" || r.state === "issued");
    const impact = live
      ? await impactOf(c, project, contract, { id: live.version_id, number: live.number, total: BigInt(live.total_cents), snapshotJson: live.snapshot_json }, { number: cv[0]!.number })
      : [];
    return {
      body: {
        root: { versionId: contract.rootId, number: roots[0]!.number, total: roots[0]!.total },
        contractVersionId: contract.baseId,
        contractTotal: contract.oldTotal.toString(),
        changes: changes.map((r) => ({
          versionId: r.version_id,
          number: r.number,
          state: r.state,
          kind: r.kind,
          reason: r.reason,
          midInstall: r.mid_install,
          oldTotal: r.old_total_cents,
          change: r.change_cents,
          newTotal: r.new_total_cents,
          lines: r.change_lines,
          documentSha256: r.document_sha256,
          returnFiles: files.filter((f) => f.version_id === r.version_id).map((f) => ({ id: f.id, method: f.method, createdAt: f.created_at.toISOString() })),
          acceptedAt: r.accepted_at === null ? null : r.accepted_at.toISOString(),
        })),
        impact: impact.map(itemView),
      },
    };
  }));
}
