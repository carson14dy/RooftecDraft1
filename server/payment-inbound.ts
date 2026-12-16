// T14 (P04; C.3, C.4, CG11, invariants 5, 9, 10): the inbound payment events library. Recording (tx1) stores the delivered
// event under the agreement's locks; applying (tx2) turns it into one payment row, once, in its own transaction, with the
// receipt hook in that same transaction. A manual refusal is answered while recording and leaves no row. A simulated
// delivery is recorded as received and the apply decides. The payment row's id is its inbound row's id, so a refund can
// name a row before that row applies. Every write runs through withTenant as an active Owner/Admin.
import {
  type InstallmentKind,
  type LedgerEvent,
  type PayerType,
  type PaymentEventKind,
  type PaymentInput,
  PaymentDocumentError,
  type SimulatedEventInput,
  type ApplyWait,
  applicability,
  canonicalJson,
  depositCap,
  formatDocumentBalance,
  formatDollars,
  fromCanonical,
} from "@rooftec/domain";
import type pg from "pg";

import { lockedAgreement } from "./agreements";
import { type Tenant, withTenant } from "./db";
import type { RequestPool } from "./db-logins";
import { HttpError } from "./authorize";
import { syncCommissionSafely } from "./commission";
import { assertDocumentFacts, documentGapsOf, requiredFieldsAcknowledged, requiredFieldsWarning } from "./payment-documents";
import { sha256Hex } from "./quote-pdf";
import { requireAcknowledged, type Warning } from "./warnings";

/** Test seams. Refused under NODE_ENV=production (D9). */
export interface PaymentSeams {
  simulatedProvider?: boolean;
  stopAfter?: "received";
  failAfterPaymentInsert?: boolean;
}

export function resolvePaymentSeams(given: PaymentSeams | undefined, env: NodeJS.ProcessEnv = process.env): PaymentSeams {
  if (given === undefined || Object.keys(given).length === 0) return {};
  if (env.NODE_ENV === "production") throw new Error("paymentSeams is a test seam and is refused under NODE_ENV=production (D9)");
  return { ...given };
}

export interface AppliedPayment {
  paymentEventId: string;
  inboundEventId: string;
  agreementId: string;
  kind: PaymentEventKind;
  mode: "manual" | "simulated";
}
export type AfterApply = (c: pg.PoolClient, p: AppliedPayment) => Promise<void>;
export interface ApplyOptions {
  afterApply?: AfterApply;
  seams?: PaymentSeams;
}
export type ApplyResult =
  | { status: "applied"; paymentEventId: string; replayed: boolean }
  | { status: "waiting"; reason: string }
  | { status: "conflict"; conflictsWith: string };

const MESSAGE: Readonly<Record<ApplyWait, string>> = {
  related_event: "The payment it relates to is not recorded on this agreement.",
  exceeds_settled: "Refunds would pass the settled amount.",
  already_resolved: "That payment already has its outcome.",
  already_reversed: "That payment is already reversed.",
  reversal_not_full: "A reversal takes back the whole remaining amount.",
  wrong_related_kind: "That kind of entry cannot relate to that payment.",
  amount_mismatch: "The amount differs from the payment it relates to.",
  mode_mismatch: "A manual entry cannot relate to a simulated row.",
};

const PAY_LOCK = "select pg_advisory_xact_lock(hashtextextended('pay:' || $1::uuid::text, 0))";
const INBOUND_LOCK = "select pg_advisory_xact_lock(hashtextextended('inbound:' || $1::uuid::text, 0))";

interface PayRow {
  id: string;
  kind: PaymentEventKind;
  amount_cents: string;
  installment_kind: InstallmentKind | null;
  relates_to_id: string | null;
  capability_mode: "manual" | "simulated";
  payer_type: PayerType;
}
const toLedger = (r: PayRow): LedgerEvent => ({
  id: r.id,
  kind: r.kind,
  amount: BigInt(r.amount_cents),
  installment: r.installment_kind,
  relatesTo: r.relates_to_id,
  mode: r.capability_mode,
  payer: r.payer_type,
});

async function appliedRows(c: pg.PoolClient, agreementId: string): Promise<LedgerEvent[]> {
  const { rows } = await c.query<PayRow>(
    `select id, kind, amount_cents::text, installment_kind, relates_to_id, capability_mode, payer_type
       from payment_event where agreement_id = $1 order by recorded_at, id`,
    [agreementId],
  );
  return rows.map(toLedger);
}

/** A decoded stored payload as a ledger row (id = the inbound id). */
function ledgerOfPayload(id: string, payload: string, mode: "manual" | "simulated"): LedgerEvent {
  const p = fromCanonical(payload) as PaymentInput;
  return { id, kind: p.kind, amount: p.amount, installment: p.installment, relatesTo: p.relatesTo, mode, payer: p.payerType };
}

async function currentSchedule(c: pg.PoolClient, agreementId: string) {
  const { rows } = await c.query<{ id: string; contract_cents: string; deposit_rule: Record<string, unknown> }>(
    "select id, contract_cents::text, deposit_rule from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1",
    [agreementId],
  );
  return rows[0] ?? null;
}

function installmentOf(e: LedgerEvent, byId: ReadonlyMap<string, LedgerEvent>): InstallmentKind | null {
  let cur: LedgerEvent | undefined = e;
  for (let i = 0; i < 6 && cur; i++) {
    if (cur.installment !== null) return cur.installment;
    cur = cur.relatesTo === null ? undefined : byId.get(cur.relatesTo);
  }
  return null;
}

/** tx1 (the caller's transaction): validate against what is applied and in flight, then store the manual entry. */
export async function recordManualInbound(c: pg.PoolClient, agreementId: string, key: string, input: PaymentInput, body: unknown = undefined): Promise<{ inboundId: string; replayed: boolean }> {
  const { a } = await lockedAgreement(c, agreementId);
  await c.query(PAY_LOCK, [agreementId]);

  const payload = canonicalJson(input);
  const sha = sha256Hex(payload);

  // The same key already stored: the same request again is a replay, anything else is a reused key.
  const replayOf = async (): Promise<{ inboundId: string; replayed: true } | null> => {
    const found = await c.query<{ id: string; agreement_id: string; payload_sha256: string }>(
      "select id, agreement_id, payload_sha256 from inbound_event where source = 'manual' and event_id = $1 and conflicts_with_id is null",
      [key],
    );
    const r = found.rows[0];
    if (!r) return null;
    if (r.agreement_id === agreementId && r.payload_sha256 === sha) return { inboundId: r.id, replayed: true };
    throw new HttpError(409, "key_reused", "This key was already used for a different request.");
  };
  const first = await replayOf();
  if (first) return first;

  // What cannot be done at all says what to add (no schedule); the rules that can be passed warn, and the press lets the payment through (gates 2, Carson 2026-12-16).
  const warnings: Warning[] = [];
  const moneyBack = input.kind === "refund" || input.kind === "reversal";
  const schedule = await currentSchedule(c, agreementId);
  if (!schedule) throw new HttpError(409, "no_schedule", "Enter the installment schedule first.");
  if (!(a.state === "executed" || (a.state === "cancelled" && moneyBack))) {
    // The count of payments already recorded (or in flight) is part of the facts, so each further one on such an agreement asks again.
    const recorded = Number((await c.query<{ n: string }>(
      `select ((select count(*) from payment_event where agreement_id = $1)
             + (select count(*) from inbound_event i where i.agreement_id = $1 and i.source = 'manual' and i.conflicts_with_id is null
                   and not exists (select 1 from payment_event p where p.inbound_event_id = i.id)))::text as n`,
      [agreementId])).rows[0]!.n);
    warnings.push({
      key: "payment.record_not_executed",
      text: `Payments are recorded on an executed agreement, and this agreement is ${a.state}. Acknowledge to record it anyway.`,
      values: { state: a.state, kind: input.kind, amountCents: input.amount.toString(), paymentsSoFar: recorded },
    });
  }

  if (input.payerContactId !== null) {
    const { rows } = await c.query<{ role: string }>("select role from project_contact where id = $1 and project_id = $2", [input.payerContactId, a.project_id]);
    if (!rows[0] || !["owner", "signer", "payer"].includes(rows[0].role)) {
      throw new HttpError(400, "invalid", "payerContactId is not an owner, signer or payer contact on this project.");
    }
  }

  if (input.kind === "settled") {
    // The payment is recorded either way; its receipt prints "not set" for what is missing once that is acknowledged. Text that would print an internal word still stops (R8).
    const fields = requiredFieldsWarning(await documentGapsOf(c, agreementId), "receipt");
    if (fields) warnings.push(fields);
  }

  const applied = await appliedRows(c, agreementId);
  const flight = await c.query<{ id: string; payload_canonical: string }>(
    `select i.id, i.payload_canonical from inbound_event i
      where i.agreement_id = $1 and i.source = 'manual' and i.conflicts_with_id is null
        and not exists (select 1 from payment_event p where p.inbound_event_id = i.id)
      order by i.received_at, i.id`,
    [agreementId],
  );
  const prior = [...applied, ...flight.rows.map((r) => ledgerOfPayload(r.id, r.payload_canonical, "manual"))];
  const e: LedgerEvent = { id: "new", kind: input.kind, amount: input.amount, installment: input.installment, relatesTo: input.relatesTo, mode: "manual", payer: input.payerType };
  const r = applicability(e, prior);
  if (!r.ok) throw new HttpError(409, r.waitingFor, MESSAGE[r.waitingFor]);

  const rule = schedule.deposit_rule;
  if (input.kind === "settled" && rule.cap === "on") {
    const byId = new Map(prior.map((p) => [p.id, p]));
    const inst = input.installment ?? installmentOf(e, byId);
    if (inst === "deposit") {
      const manualPrior = prior.filter((p) => p.mode === "manual" && (p.kind === "settled" || p.kind === "refund" || p.kind === "reversal"));
      let paid = 0n;
      for (const p of manualPrior) {
        if (installmentOf(p, byId) !== "deposit") continue;
        paid += p.kind === "settled" ? p.amount : -p.amount;
      }
      const cap = depositCap(BigInt(schedule.contract_cents), { cap: "on", percent: BigInt(String(rule.percent)), maxCents: BigInt(String(rule.maxCents)) });
      if (cap.known && cap.value !== "no_cap" && paid + input.amount > cap.value) {
        warnings.push({
          key: "payment.deposit_over_cap",
          text: `The deposit would pass the cap of ${formatDocumentBalance(cap.value)} (the lesser of the percent and the dollar cap). Acknowledge to record it anyway.`,
          values: { installment: "deposit", amountCents: input.amount.toString(), paidCents: paid.toString(), capCents: cap.value.toString() },
        });
      }
    }
  }

  if (warnings.length) await requireAcknowledged(c, { table: "agreement", id: a.id, projectId: a.project_id }, warnings, body);

  await c.query("savepoint inbound_insert");
  try {
    const ins = await c.query<{ id: string }>(
      `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, conflicts_with_id, received_by, received_xact)
       values (app_company_id(), $1, $2, 'manual', $3, $4, $5, 'manual', null, app_user_id(), 0) returning id`,
      [a.project_id, agreementId, key, payload, sha],
    );
    await c.query("release savepoint inbound_insert");
    return { inboundId: ins.rows[0]!.id, replayed: false };
  } catch (error) {
    if (!isOriginalClash(error)) throw error;
    // Another request stored this key between the check above and the insert (a different agreement's, or ours): answer
    // as the check would have.
    await c.query("rollback to savepoint inbound_insert");
    const again = await replayOf();
    if (again) return again;
    throw error;
  }
}

/**
 * An insert that lost to another request storing the same source and event id: the partial unique index that holds one
 * original per event id, or (when the two requests carry the same payload) the unique over event id and payload hash.
 */
function isOriginalClash(error: unknown): boolean {
  const e = error as { code?: string; constraint?: string };
  return e.code === "23505" && (e.constraint === "inbound_event_one_original" || e.constraint === "inbound_event_company_id_source_event_id_payload_sha256_key");
}

/** tx1 for a simulated provider delivery: recorded as received without the in-flight check; the apply decides. */
export async function recordSimulatedInbound(
  c: pg.PoolClient,
  agreementId: string,
  input: SimulatedEventInput,
): Promise<{ inboundId: string; outcome: "new" | "duplicate" | "conflict"; conflictsWith: string | null }> {
  const { a } = await lockedAgreement(c, agreementId);
  await c.query(PAY_LOCK, [agreementId]);
  const payload = canonicalJson(input);
  const sha = sha256Hex(payload);

  type Out = { inboundId: string; outcome: "new" | "duplicate" | "conflict"; conflictsWith: string | null };
  const insert = async (conflictsWith: string | null): Promise<string> => {
    const { rows } = await c.query<{ id: string }>(
      `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, conflicts_with_id, received_by, received_xact)
       values (app_company_id(), $1, $2, 'simulated_provider', $3, $4, $5, 'simulated', $6, app_user_id(), 0) returning id`,
      [a.project_id, agreementId, input.eventId, payload, sha, conflictsWith],
    );
    return rows[0]!.id;
  };

  // The read and its outcome; `raced` is true after an insert lost to another request, so it never inserts a new original.
  const decide = async (raced: boolean): Promise<Out | null> => {
    const { rows: orig } = await c.query<{ id: string; agreement_id: string; payload_sha256: string }>(
      "select id, agreement_id, payload_sha256 from inbound_event where source = 'simulated_provider' and event_id = $1 and conflicts_with_id is null",
      [input.eventId],
    );
    const original = orig[0];
    if (!original) return raced ? null : { inboundId: await guarded(null), outcome: "new", conflictsWith: null };
    if (original.agreement_id !== agreementId) throw new HttpError(409, "event_reused", "This event id belongs to another agreement.");
    if (original.payload_sha256 === sha) return { inboundId: original.id, outcome: "duplicate", conflictsWith: null };
    const { rows: same } = await c.query<{ id: string }>(
      "select id from inbound_event where source = 'simulated_provider' and event_id = $1 and payload_sha256 = $2 and conflicts_with_id is not null",
      [input.eventId, sha],
    );
    if (same[0]) return { inboundId: same[0].id, outcome: "conflict", conflictsWith: original.id };
    return { inboundId: await insert(original.id), outcome: "conflict", conflictsWith: original.id };
  };

  // A new original is inserted under a savepoint: losing the race to the unique index re-reads and answers as the check would.
  const guarded = async (conflictsWith: string | null): Promise<string> => {
    await c.query("savepoint inbound_insert");
    try {
      const id = await insert(conflictsWith);
      await c.query("release savepoint inbound_insert");
      return id;
    } catch (error) {
      if (!isOriginalClash(error)) throw error;
      await c.query("rollback to savepoint inbound_insert");
      throw new RacedInsert(error);
    }
  };

  try {
    return (await decide(false))!;
  } catch (error) {
    if (!(error instanceof RacedInsert)) throw error;
    const settledOut = await decide(true);
    if (settledOut) return settledOut;
    throw error.inner;
  }
}

class RacedInsert extends Error {
  constructor(readonly inner: unknown) {
    super("raced insert");
  }
}

interface InboundRow {
  id: string;
  agreement_id: string;
  project_id: string;
  payload_canonical: string;
  capability_mode: "manual" | "simulated";
  conflicts_with_id: string | null;
}

/** tx2: apply one inbound event as a payment row, once, in its own transaction. */
export async function applyInboundEvent(db: RequestPool, tenant: Tenant, inboundId: string, opts: ApplyOptions = {}): Promise<ApplyResult> {
  try {
    return await withTenant(db, tenant, async (c): Promise<ApplyResult> => {
      const { rows } = await c.query<InboundRow>(
        "select id, agreement_id, project_id, payload_canonical, capability_mode, conflicts_with_id from inbound_event where id = $1",
        [inboundId],
      );
      const ib = rows[0];
      if (!ib) throw new HttpError(404, "not_found", "Not found.");
      if (ib.conflicts_with_id !== null) return { status: "conflict", conflictsWith: ib.conflicts_with_id };

      await c.query(INBOUND_LOCK, [inboundId]);
      const active = await c.query<{ ok: boolean }>("select is_active_member(app_company_id(), array['owner_admin']::member_role[]) as ok");
      if (active.rows[0]?.ok !== true) return { status: "waiting", reason: "recorder_not_active" };

      await lockedAgreement(c, ib.agreement_id);
      await c.query(PAY_LOCK, [ib.agreement_id]);

      const existing = await c.query<{ id: string }>("select id from payment_event where inbound_event_id = $1", [inboundId]);
      if (existing.rows[0]) return { status: "applied", paymentEventId: existing.rows[0].id, replayed: true };

      const e = ledgerOfPayload(ib.id, ib.payload_canonical, ib.capability_mode);
      const verdict = applicability(e, await appliedRows(c, ib.agreement_id));
      if (!verdict.ok) return { status: "waiting", reason: verdict.waitingFor };
      const schedule = await currentSchedule(c, ib.agreement_id);
      if (!schedule) return { status: "waiting", reason: "no_schedule" };

      const p = fromCanonical(ib.payload_canonical) as PaymentInput;
      await c.query(
        `insert into payment_event (id, company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, relates_to_id,
                                    payer_type, payer_contact_id, occurred_on, tender, reference, capability_mode, recorded_by, recorded_xact)
         values ($1, app_company_id(), $2, $3, $4, $1, $5, $6::bigint, $7, $8, $9, $10, $11::date, $12, $13, $14, app_user_id(), 0)`,
        [ib.id, ib.project_id, ib.agreement_id, schedule.id, p.kind, p.amount.toString(), p.installment, p.relatesTo, p.payerType, p.payerContactId, p.occurredOn, p.tender, p.reference, ib.capability_mode],
      );
      if (opts.seams?.failAfterPaymentInsert) throw new Error("injected failure after the payment insert (test seam)");
      // A15b (COM-2): a payment that clears earns commission; a refund or a return reverses it. Pending, held and failed entries make no line.
      if (p.kind === "settled" || p.kind === "refund" || p.kind === "reversal") await syncCommissionSafely(c, ib.project_id);
      await opts.afterApply?.(c, { paymentEventId: ib.id, inboundEventId: ib.id, agreementId: ib.agreement_id, kind: p.kind, mode: ib.capability_mode });
      return { status: "applied", paymentEventId: ib.id, replayed: false };
    });
  } catch (error) {
    if ((error as { code?: string }).code === "RT409") {
      const text = String((error as { message?: string }).message ?? "");
      return { status: "waiting", reason: text.split(": ")[0]! };
    }
    if (error instanceof HttpError && error.status === 409) return { status: "waiting", reason: error.code };
    if (error instanceof PaymentDocumentError) return { status: "waiting", reason: "required_fields" };
    // The database's document backstop (internal_figure) refused owner text that would print: wait, nothing applied.
    const pgErr = error as { code?: string; message?: string };
    if (pgErr.code === "42501" && String(pgErr.message ?? "").startsWith("internal_figure:")) return { status: "waiting", reason: "internal_figure" };
    throw error;
  }
}

interface Pending {
  companyId: string;
  id: string;
  receivedBy: string;
}

/** Apply `rows` in passes while a pass applies something (at most count + 1 passes). */
async function passes(
  list: () => Promise<Pending[]>,
  db: RequestPool,
  opts: ApplyOptions,
): Promise<{ applied: number; waiting: number }> {
  let applied = 0;
  let rows = await list();
  for (let pass = 0; pass <= rows.length + applied && rows.length > 0; pass++) {
    let progressed = 0;
    for (const r of rows) {
      try {
        const out = await applyInboundEvent(db, { companyId: r.companyId, userId: r.receivedBy }, r.id, opts);
        if (out.status === "applied" && !out.replayed) progressed += 1;
      } catch (error) {
        console.error(`payment inbound ${r.id}: apply failed: ${(error as Error).message}`);
      }
    }
    applied += progressed;
    rows = await list();
    if (progressed === 0) break;
  }
  return { applied, waiting: rows.length };
}

export async function resumeAgreement(db: RequestPool, tenant: Tenant, agreementId: string, opts: ApplyOptions = {}): Promise<{ applied: number; waiting: number }> {
  const list = () =>
    withTenant(db, tenant, async (c) => {
      const { rows } = await c.query<{ id: string; received_by: string }>(
        `select i.id, i.received_by from inbound_event i
          where i.agreement_id = $1 and i.conflicts_with_id is null
            and not exists (select 1 from payment_event p where p.inbound_event_id = i.id)
          order by i.received_at, i.id`,
        [agreementId],
      );
      return rows.map((r) => ({ companyId: tenant.companyId, id: r.id, receivedBy: r.received_by }));
    });
  return passes(list, db, opts);
}

export async function resumeInboundEvents(owner: pg.Pool, db: RequestPool, opts: ApplyOptions = {}): Promise<{ applied: number; waiting: number }> {
  const list = async () => {
    const { rows } = await owner.query<{ company_id: string; id: string; received_by: string }>(
      `select i.company_id, i.id, i.received_by from inbound_event i
        where i.conflicts_with_id is null
          and not exists (select 1 from payment_event p where p.company_id = i.company_id and p.inbound_event_id = i.id)
        order by i.received_at, i.id`,
    );
    return rows.map((r) => ({ companyId: r.company_id, id: r.id, receivedBy: r.received_by }));
  };
  return passes(list, db, opts);
}

export interface InboundState {
  inboundId: string;
  source: "manual" | "simulated_provider";
  eventId: string;
  mode: "manual" | "simulated";
  kind: PaymentEventKind;
  amount: string;
  receivedAt: string;
  receivedBy: string;
  conflictsWith: string | null;
  reason: string;
  /** One sentence saying what to do, or null when the reason needs none. */
  detail: string | null;
}

/** Every inbound row of the agreement that no payment row applies, with why it waits. */
export async function unappliedInbound(c: pg.PoolClient, agreementId: string): Promise<InboundState[]> {
  const { rows } = await c.query<{
    id: string;
    source: "manual" | "simulated_provider";
    event_id: string;
    capability_mode: "manual" | "simulated";
    payload_canonical: string;
    received_at: Date;
    received_by: string;
    conflicts_with_id: string | null;
    received_while_executed: boolean;
    active: boolean;
  }>(
    `select i.id, i.source, i.event_id, i.capability_mode, i.payload_canonical, i.received_at, i.received_by, i.conflicts_with_id, i.received_while_executed,
            exists (select 1 from membership m where m.user_id = i.received_by and m.role = 'owner_admin' and m.revoked_at is null) as active
       from inbound_event i
      where i.agreement_id = $1 and not exists (select 1 from payment_event p where p.inbound_event_id = i.id)
      order by i.received_at, i.id`,
    [agreementId],
  );
  if (rows.length === 0) return [];
  const applied = await appliedRows(c, agreementId);
  const hasSchedule = (await currentSchedule(c, agreementId)) !== null;
  const state = (await c.query<{ state: string }>("select state from agreement where id = $1", [agreementId])).rows[0]?.state ?? null;
  // The document facts, computed once for the call (only a manual settled row's receipt needs them).
  let facts: { reason: string; detail: string } | null | undefined;
  const documentFacts = async () => {
    if (facts !== undefined) return facts;
    try {
      await assertDocumentFacts(c, agreementId, await requiredFieldsAcknowledged(c, agreementId));
      facts = null;
    } catch (error) {
      facts = error instanceof HttpError ? { reason: error.code, detail: error.message } : null;
    }
    return facts;
  };
  const out: InboundState[] = [];
  for (const r of rows) {
    const e = ledgerOfPayload(r.id, r.payload_canonical, r.capability_mode);
    let reason: string;
    let detail: string | null = null;
    if (r.conflicts_with_id !== null) reason = "conflict: needs reconciliation";
    else if (!r.active) reason = "recorder_not_active";
    else {
      reason = "not_yet_applied";
      try {
        const v = applicability(e, applied);
        if (!v.ok) reason = v.waitingFor;
      } catch {
        reason = "not_yet_applied";
      }
      if (reason === "not_yet_applied") {
        const moneyBack = e.kind === "refund" || e.kind === "reversal";
        if (!hasSchedule) {
          reason = "no_schedule";
          detail = "Enter the installment schedule first.";
        } else if (!(state === "executed" || (state === "cancelled" && (moneyBack || r.received_while_executed)))) {
          reason = "not_executed";
          detail = "Payments are recorded on an executed agreement.";
        } else if (r.capability_mode === "manual" && e.kind === "settled") {
          const f = await documentFacts();
          if (f) {
            reason = f.reason;
            detail = f.detail;
          }
        }
      }
    }
    out.push({
      inboundId: r.id,
      source: r.source,
      eventId: r.event_id,
      mode: r.capability_mode,
      kind: e.kind,
      amount: formatDollars(e.amount),
      receivedAt: r.received_at.toISOString(),
      receivedBy: r.received_by,
      conflictsWith: r.conflicts_with_id,
      reason,
      detail,
    });
  }
  return out;
}
