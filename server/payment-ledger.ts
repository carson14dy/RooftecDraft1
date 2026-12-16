import {
  type Cents,
  type DepositRule,
  INSTALLMENT_KINDS,
  type InstallmentAmounts,
  type InstallmentKind,
  type LedgerEvent,
  type LedgerSummary,
  MNY7_UNSET,
  type PayerType,
  type PaymentEventKind,
  type PaymentSettings,
  checkSchedule,
  depositCap,
  formatDocumentBalance,
  known,
  ledgerSummary,
  rescheduleForChange,
  unknown,
} from "@rooftec/domain";
import { paymentSettingsFromConstants } from "@rooftec/domain/server";
import type pg from "pg";

import { lockedAgreement } from "./agreements";
import { HttpError } from "./authorize";
import { sha256Hex } from "./quote-pdf";
import { requireAcknowledged, type Warning } from "./warnings";

/** What a person is told when the contract version was approved with an unknown total (acknowledged on the quote, 2026-12-16): there is no amount to schedule or invoice yet. */
export const CONTRACT_TOTAL_UNKNOWN = "The contract total is unknown, so there is nothing to schedule yet: add the missing prices and prepare a new quote version with a known total.";

// T14 (P04; C.3, C.4, CG11, invariants 6 and 10): the installment schedule and the ledger read. Money is bigint cents,
// read from SQL as text. Collected comes only from payment_event rows (through ledgerSummary), never from payment_document.
// Lock order, as in the SQL guards: lockedAgreement (the quote chain), then lockPayments.

/**
 * The payment settings a request uses: the constants, or a synthetic test seam. The seam is refused under production and
 * needs a "synthetic-" version, as the engine-settings seam does (D9).
 */
export function resolvePaymentSettings(given: PaymentSettings | undefined, env: NodeJS.ProcessEnv = process.env): PaymentSettings {
  if (given === undefined) return paymentSettingsFromConstants();
  if (env.NODE_ENV === "production") throw new Error("paymentSettings is a test seam and is refused under NODE_ENV=production (D9)");
  if (!given.version.startsWith("synthetic-")) throw new Error(`paymentSettings must carry a "synthetic-" version, not "${given.version}" (D9)`);
  return given;
}

/** The agreement's payment lock: one writer at a time over its schedule, ledger and documents. */
export async function lockPayments(c: pg.PoolClient, agreementId: string): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended('pay:' || $1::uuid::text, 0))", [agreementId]);
}

export interface InstallmentRow {
  kind: InstallmentKind;
  amountCents: bigint;
  dueUpon: string;
  dueOn: string | null;
  lienWaiver: "none" | "progress" | "final";
}
export type StoredDepositRule = { rule: "unset" } | { cap: "off" } | { cap: "on"; percent: string; maxCents: string };
export interface ScheduleRow {
  id: string;
  number: number;
  supersedesId: string | null;
  versionId: string;
  contractCents: bigint;
  depositRule: StoredDepositRule;
  capCheck: "passed" | "no_cap" | "not_checked_mny7_unset" | "over_cap_acknowledged";
  settingsVersion: string;
  createdAt: string;
  installments: Record<InstallmentKind, InstallmentRow>;
}

interface ScheduleSql {
  id: string;
  schedule_number: number;
  supersedes_id: string | null;
  version_id: string;
  contract_cents: string;
  deposit_rule: StoredDepositRule;
  cap_check: ScheduleRow["capCheck"];
  settings_version: string;
  created_at: Date;
}

const SCHEDULE_COLS = "id, schedule_number, supersedes_id, version_id, contract_cents::text as contract_cents, deposit_rule, cap_check, settings_version, created_at";

async function withInstallments(c: pg.PoolClient, s: ScheduleSql): Promise<ScheduleRow> {
  const { rows } = await c.query<{ kind: InstallmentKind; amount_cents: string; due_upon: string; due_on: string | null; lien_waiver_point: InstallmentRow["lienWaiver"] }>(
    "select kind, amount_cents::text as amount_cents, due_upon, to_char(due_on, 'YYYY-MM-DD') as due_on, lien_waiver_point from installment where schedule_id = $1",
    [s.id],
  );
  const installments = {} as Record<InstallmentKind, InstallmentRow>;
  for (const r of rows) {
    installments[r.kind] = { kind: r.kind, amountCents: BigInt(r.amount_cents), dueUpon: r.due_upon, dueOn: r.due_on, lienWaiver: r.lien_waiver_point };
  }
  for (const k of INSTALLMENT_KINDS) if (!installments[k]) throw new Error(`schedule ${s.id} has no ${k} installment`);
  return {
    id: s.id,
    number: s.schedule_number,
    supersedesId: s.supersedes_id,
    versionId: s.version_id,
    contractCents: BigInt(s.contract_cents),
    depositRule: s.deposit_rule,
    capCheck: s.cap_check,
    settingsVersion: s.settings_version,
    createdAt: s.created_at.toISOString(),
    installments,
  };
}

async function scheduleById(c: pg.PoolClient, id: string): Promise<ScheduleRow> {
  const { rows } = await c.query<ScheduleSql>(`select ${SCHEDULE_COLS} from payment_schedule where id = $1`, [id]);
  return withInstallments(c, rows[0]!);
}

/** The agreement's current schedule (the latest by number) with its three installments, or null. */
export async function currentSchedule(c: pg.PoolClient, agreementId: string): Promise<ScheduleRow | null> {
  const { rows } = await c.query<ScheduleSql>(
    `select ${SCHEDULE_COLS} from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1`,
    [agreementId],
  );
  return rows[0] ? withInstallments(c, rows[0]) : null;
}

export interface ScheduleInput {
  amounts: InstallmentAmounts;
  dueUpon: Record<InstallmentKind, string>;
  dueOn: Record<InstallmentKind, string | null>;
}

const LIEN_POINT: Record<InstallmentKind, "none" | "progress" | "final"> = { deposit: "none", progress: "progress", final: "final" };

function storedRule(rule: DepositRule | null): StoredDepositRule {
  if (rule === null) return { rule: "unset" };
  if (rule.cap === "off") return { cap: "off" };
  return { cap: "on", percent: rule.percent.toString(), maxCents: rule.maxCents.toString() };
}

/**
 * Enter an installment schedule on an executed agreement (a new schedule supersedes the current one). The three
 * installments must add up to the contract; the deposit cap is checked only when MNY-7 is set. The deferred commit check
 * runs at COMMIT, outside this function.
 */
export async function createSchedule(
  c: pg.PoolClient,
  agreementId: string,
  input: ScheduleInput,
  meta: { key: string; requestSha256: string },
  settings: PaymentSettings,
  body: unknown = undefined,
): Promise<{ schedule: ScheduleRow; replayed: boolean }> {
  const { a } = await lockedAgreement(c, agreementId);
  await lockPayments(c, a.id);

  const prior = await c.query<{ id: string; agreement_id: string; request_sha256: string }>(
    "select id, agreement_id, request_sha256 from payment_schedule where idempotency_key = $1",
    [meta.key],
  );
  if (prior.rows[0]) {
    if (prior.rows[0].request_sha256 === meta.requestSha256 && prior.rows[0].agreement_id === a.id) {
      return { schedule: await scheduleById(c, prior.rows[0].id), replayed: true };
    }
    throw new HttpError(409, "key_reused", "This key was already used for a different request.");
  }
  // The contract is the agreement's contract version (the accepted change when there is one), read from the database.
  const bound = (await c.query<{ version_id: string; total: string | null }>(
    "select agreement_contract_version(app_company_id(), $1) as version_id, contract_total_cents(app_company_id(), $1)::text as total",
    [a.id],
  )).rows[0]!;
  // No accepted contract version means the agreement was never executed: there is no contract amount to schedule. Nothing to acknowledge; say what to add (exception 3).
  if (bound.version_id === null) throw new HttpError(409, "not_executed", `This agreement is ${a.state} and has no accepted contract yet, so there is nothing to schedule: execute the agreement first.`);
  // An approved version may have an unknown total (it was approved with an acknowledgement): there is no contract amount to schedule yet. Nothing to acknowledge: say what to add.
  if (bound.total === null) throw new HttpError(409, "contract_total_unknown", CONTRACT_TOTAL_UNKNOWN);
  const contract = BigInt(bound.total);
  const checked = checkSchedule({ contract, amounts: input.amounts, rule: settings.depositRule });
  if (!checked.ok && checked.reason === "not_positive") throw new HttpError(400, "invalid", "Each installment is more than $0.00.");
  if (!checked.ok && checked.reason === "sum_mismatch") {
    const sum = input.amounts.deposit + input.amounts.progress + input.amounts.final;
    throw new HttpError(400, "sum_mismatch", `The installments add up to ${formatDocumentBalance(sum)}; the contract is ${formatDocumentBalance(contract)}. They must add up to the contract to the cent.`);
  }

  // Gates 2 (Carson, 2026-12-16): the agreement not being executed, a deposit past the cap and a schedule that replaces an invoiced one each warn; the press lets the schedule through.
  const warnings: Warning[] = [];
  if (a.state !== "executed") {
    warnings.push({
      key: "payment.schedule_not_executed",
      text: `An installment schedule goes on an executed agreement, and this agreement is ${a.state}. Acknowledge to enter the schedule anyway.`,
      values: { state: a.state },
    });
  }
  const overCap = !checked.ok;
  if (overCap) {
    const cap = depositCap(contract, settings.depositRule);
    const capCents = cap.known && cap.value !== "no_cap" ? cap.value : null;
    warnings.push({
      key: "payment.deposit_over_cap",
      text: `The deposit of ${formatDocumentBalance(input.amounts.deposit)} is more than the cap${capCents === null ? "" : ` of ${formatDocumentBalance(capCents)}`} (the lesser of the percent and the dollar cap). Acknowledge to enter it anyway.`,
      values: { installment: "deposit", amountCents: input.amounts.deposit.toString(), capCents: capCents === null ? "unknown" : capCents.toString() },
    });
  }
  const current = await currentSchedule(c, a.id);
  if (current) {
    // Invoices are per agreement: after a change's schedule n+1 they still sit on an earlier schedule (A9 review B1).
    const inv = await c.query<{ id: string }>("select id from payment_document where kind = 'invoice' and agreement_id = $1 order by created_at, id limit 1", [a.id]);
    if (inv.rowCount && bound.version_id === current.versionId) {
      warnings.push({
        key: "payment.schedule_replaces_invoiced",
        text: "The agreement has an invoice, so its schedule is not replaced. Acknowledge to enter a new schedule that replaces it. The invoices stay as they were issued.",
        values: { scheduleNumber: current.number, invoiceId: inv.rows[0]!.id },
      });
    }
  }
  if (warnings.length) await requireAcknowledged(c, { table: "agreement", id: a.id, projectId: a.project_id }, warnings, body);

  const ins = await c.query<{ id: string }>(
    `insert into payment_schedule (company_id, project_id, agreement_id, version_id, schedule_number, supersedes_id, contract_cents,
                                   deposit_rule, cap_check, settings_version, idempotency_key, request_sha256, created_by, created_xact)
     values (app_company_id(), $1, $2, $3, $4, $5, $6::bigint, $7::jsonb, $8, $9, $10, $11, app_user_id(), 0)
     returning id`,
    [a.project_id, a.id, bound.version_id, (current?.number ?? 0) + 1, current?.id ?? null, contract.toString(), JSON.stringify(storedRule(settings.depositRule)), checked.ok ? checked.capCheck : "over_cap_acknowledged", settings.version, meta.key, meta.requestSha256],
  );
  const scheduleId = ins.rows[0]!.id;
  for (const k of INSTALLMENT_KINDS) {
    await c.query(
      `insert into installment (company_id, schedule_id, agreement_id, kind, amount_cents, due_upon, due_on, lien_waiver_point, created_by, created_xact)
       values (app_company_id(), $1, $2, $3::installment_kind, $4::bigint, $5, $6::date, $7, app_user_id(), 0)`,
      [scheduleId, a.id, k, input.amounts[k].toString(), input.dueUpon[k], input.dueOn[k], LIEN_POINT[k]],
    );
  }
  return { schedule: await scheduleById(c, scheduleId), replayed: false };
}

export interface PaymentEventRow {
  id: string;
  inboundEventId: string;
  kind: PaymentEventKind;
  amountCents: bigint;
  installmentKind: InstallmentKind | null;
  installment: InstallmentKind;
  relatesToId: string | null;
  payerType: PayerType;
  payerContactId: string | null;
  occurredOn: string;
  tender: string | null;
  reference: string | null;
  mode: "manual" | "simulated";
  recordedBy: string;
  recordedAt: string;
}

/** Every payment row of the agreement, parents before the rows that relate to them (recorded_at is a transaction start and can be out of order). */
export async function paymentEvents(c: pg.PoolClient, agreementId: string): Promise<PaymentEventRow[]> {
  const { rows } = await c.query<{
    id: string; inbound_event_id: string; kind: PaymentEventKind; amount_cents: string; installment_kind: InstallmentKind | null; installment: InstallmentKind;
    relates_to_id: string | null; payer_type: PayerType; payer_contact_id: string | null; occurred_on: string; tender: string | null; reference: string | null;
    capability_mode: "manual" | "simulated"; recorded_by: string; recorded_at: Date;
  }>(
    `select e.id, e.inbound_event_id, e.kind, e.amount_cents::text as amount_cents, e.installment_kind,
            payment_event_installment(e.company_id, e.id) as installment, e.relates_to_id, e.payer_type, e.payer_contact_id,
            to_char(e.occurred_on, 'YYYY-MM-DD') as occurred_on, e.tender, e.reference, e.capability_mode, e.recorded_by, e.recorded_at
       from payment_event e where e.agreement_id = $1 order by e.recorded_xact, e.id`,
    [agreementId],
  );
  const all: PaymentEventRow[] = rows.map((r) => ({
    id: r.id,
    inboundEventId: r.inbound_event_id,
    kind: r.kind,
    amountCents: BigInt(r.amount_cents),
    installmentKind: r.installment_kind,
    installment: r.installment,
    relatesToId: r.relates_to_id,
    payerType: r.payer_type,
    payerContactId: r.payer_contact_id,
    occurredOn: r.occurred_on,
    tender: r.tender,
    reference: r.reference,
    mode: r.capability_mode,
    recordedBy: r.recorded_by,
    recordedAt: r.recorded_at.toISOString(),
  }));
  const byId = new Map(all.map((e) => [e.id, e]));
  const out: PaymentEventRow[] = [];
  const done = new Set<string>();
  const visit = (e: PaymentEventRow, depth: number): void => {
    if (done.has(e.id)) return;
    if (depth > 10) throw new Error(`payment event ${e.id} relates through too many rows`);
    const parent = e.relatesToId === null ? undefined : byId.get(e.relatesToId);
    if (parent) visit(parent, depth + 1);
    done.add(e.id);
    out.push(e);
  };
  for (const e of all) visit(e, 0);
  return out;
}

export function toLedgerEvent(r: PaymentEventRow): LedgerEvent {
  return { id: r.id, kind: r.kind, amount: r.amountCents, installment: r.installmentKind, relatesTo: r.relatesToId, mode: r.mode, payer: r.payerType };
}

export interface LedgerFacts {
  contractCents: bigint;
  schedule: ScheduleRow | null;
  events: PaymentEventRow[];
  invoicedThrough: InstallmentKind | null;
  invoicedDue: bigint;
  credits: bigint;
  installmentCredits: Record<InstallmentKind, bigint>;
  summary: LedgerSummary;
}

/** The ledger's facts and summary for one agreement. Collected comes only from payment_event rows, never from payment_document. */
export async function loadLedger(c: pg.PoolClient, agreement: { id: string; version_id: string }): Promise<LedgerFacts> {
  const facts = await loadLedgerIfKnown(c, agreement);
  if (facts === null) throw new HttpError(409, "contract_total_unknown", CONTRACT_TOTAL_UNKNOWN);
  return facts;
}

/**
 * The read form of loadLedger: null when the agreement has no schedule and its contract total is unknown (an accepted version whose
 * total was left unknown). A read shows the contract and balance as unknown, never 0 and never a refusal; only a write that needs the
 * arithmetic (loadLedger, createSchedule, a change order's contract) refuses with 409 contract_total_unknown.
 */
export async function loadLedgerIfKnown(c: pg.PoolClient, agreement: { id: string; version_id: string }): Promise<LedgerFacts | null> {
  const schedule = await currentSchedule(c, agreement.id);
  const unscheduled = schedule ? null : (await c.query<{ t: string | null }>("select contract_total_cents(app_company_id(), $1)::text as t", [agreement.id])).rows[0]!.t;
  if (!schedule && unscheduled === null) return null;
  const contractCents: Cents = schedule ? schedule.contractCents : BigInt(unscheduled!);
  const events = await paymentEvents(c, agreement.id);

  let invoicedThrough: InstallmentKind | null = null;
  let invoicedDue = 0n;
  let credits = 0n;
  const installmentCredits: Record<InstallmentKind, bigint> = { deposit: 0n, progress: 0n, final: 0n };
  if (schedule) {
    // Invoices and credits are read by agreement (027): after a change's schedule n+1 they still sit on the schedule that was
    // current when they were written, and map to the current schedule's installments by kind.
    const inv = await c.query<{ installment_kind: InstallmentKind }>(
      "select installment_kind from payment_document where kind = 'invoice' and agreement_id = $1",
      [agreement.id],
    );
    for (const r of inv.rows) {
      if (invoicedThrough === null || INSTALLMENT_KINDS.indexOf(r.installment_kind) > INSTALLMENT_KINDS.indexOf(invoicedThrough)) invoicedThrough = r.installment_kind;
    }
    const cr = await c.query<{ installment_kind: InstallmentKind; s: string }>(
      `select i.installment_kind, coalesce(sum(m.amount_cents), 0)::text as s
         from payment_document m join payment_document i on i.id = m.corrects_document_id
        where m.kind = 'credit_memo' and i.kind = 'invoice' and i.agreement_id = $1
        group by i.installment_kind`,
      [agreement.id],
    );
    for (const r of cr.rows) installmentCredits[r.installment_kind] += BigInt(r.s);
    credits = installmentCredits.deposit + installmentCredits.progress + installmentCredits.final;
  }
  const amounts: InstallmentAmounts | null = schedule
    ? { deposit: schedule.installments.deposit.amountCents, progress: schedule.installments.progress.amountCents, final: schedule.installments.final.amountCents }
    : null;
  // invoicedDue now holds the cumulative installments through the latest invoice (not a sum of running balances).
  if (amounts && invoicedThrough !== null) {
    for (const k of INSTALLMENT_KINDS) {
      invoicedDue += amounts[k];
      if (k === invoicedThrough) break;
    }
  }
  const summary = ledgerSummary({
    contract: contractCents,
    installments: amounts ? known(amounts) : unknown(MNY7_UNSET),
    invoicedThrough,
    invoicedDue,
    credits,
    installmentCredits,
    events: events.map(toLedgerEvent),
  });
  return { contractCents, schedule, events, invoicedThrough, invoicedDue, credits, installmentCredits, summary };
}

const CHANGE_REFUSALS = {
  final_invoiced: "The final installment is invoiced, so this change cannot be absorbed (adjustment invoices wait for Carson and the CPA).",
  schedule_has_credits: "The agreement has a credit memo, so this change cannot be absorbed.",
  final_not_positive: "After this change the final installment would not be more than $0.00.",
  final_below_paid: "After this change the final installment would be below what is already paid on it.",
} as const;

/**
 * Schedule n+1 for an accepted change (D2, signed 2026-11-16): deposit and progress unchanged, the final installment absorbs the
 * change. Called inside the change-acceptance transaction after lockPayments(agreementId) and AFTER the change version's
 * update to accepted (payment_schedule_guard needs version_id = agreement_contract_version, which is the change only after
 * that update). Returns the stored row on replay, null when there is no schedule yet (the first schedule binds to the new
 * contract then), and refuses with a 409 when the change cannot be absorbed. The new contract is the change version's total.
 */
export async function writeChangeSchedule(c: pg.PoolClient, agreementId: string, changeVersionId: string): Promise<ScheduleRow | null> {
  const key = `change-schedule:${changeVersionId}`;
  const prior = await c.query<{ id: string }>("select id from payment_schedule where agreement_id = $1 and idempotency_key = $2", [agreementId, key]);
  if (prior.rows[0]) return scheduleById(c, prior.rows[0].id);
  const current = await currentSchedule(c, agreementId);
  if (current === null) return null;
  const newContract = BigInt((await c.query<{ t: string }>("select total_cents::text as t from estimate_version where id = $1", [changeVersionId])).rows[0]!.t);
  const change = newContract - current.contractCents;
  const finalInvoiced = (await c.query("select 1 from payment_document where agreement_id = $1 and kind = 'invoice' and installment_kind = 'final' limit 1", [agreementId])).rowCount! > 0;
  const credits = BigInt((await c.query<{ v: string }>("select coalesce(sum(amount_cents), 0)::text as v from payment_document where agreement_id = $1 and kind = 'credit_memo'", [agreementId])).rows[0]!.v);
  const finalPaid = BigInt((await c.query<{ v: string }>("select installment_paid_cents(app_company_id(), $1, 'final')::text as v", [current.id])).rows[0]!.v);
  const old: InstallmentAmounts = { deposit: current.installments.deposit.amountCents, progress: current.installments.progress.amountCents, final: current.installments.final.amountCents };
  const result = rescheduleForChange(old, change, { finalInvoiced, credits, finalPaid });
  if (!result.ok) throw new HttpError(409, result.code, CHANGE_REFUSALS[result.code]);
  const ins = await c.query<{ id: string }>(
    `insert into payment_schedule (company_id, project_id, agreement_id, version_id, schedule_number, supersedes_id, contract_cents,
                                   deposit_rule, cap_check, settings_version, idempotency_key, request_sha256, created_by, created_xact)
     select company_id, project_id, agreement_id, $2, $3, id, $4::bigint, deposit_rule, cap_check, settings_version, $5, $6, app_user_id(), 0
       from payment_schedule where id = $1
     returning id`,
    [current.id, changeVersionId, current.number + 1, newContract.toString(), key, sha256Hex(key)],
  );
  const scheduleId = ins.rows[0]!.id;
  for (const k of INSTALLMENT_KINDS) {
    const i = current.installments[k];
    await c.query(
      `insert into installment (company_id, schedule_id, agreement_id, kind, amount_cents, due_upon, due_on, lien_waiver_point, created_by, created_xact)
       values (app_company_id(), $1, $2, $3::installment_kind, $4::bigint, $5, $6::date, $7, app_user_id(), 0)`,
      [scheduleId, agreementId, k, result.installments[k].toString(), i.dueUpon, i.dueOn, i.lienWaiver],
    );
  }
  return scheduleById(c, scheduleId);
}
