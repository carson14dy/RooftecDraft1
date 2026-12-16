import {
  type Cents,
  type InstallmentAmounts,
  type InstallmentKind,
  type IsoDay,
  INSTALLMENT_KINDS,
  MNY7_UNSET,
  type PaymentSettings,
  type ReminderCadence,
  PaymentInputError,
  canonicalJson,
  dollars,
  formatDollars,
  known,
  manualPaymentFromData,
  nextReminderDay,
  refundObligation,
  simulatedEventFromData,
  unknown,
} from "@rooftec/domain";
import type express from "express";
import type { NextFunction, Request, Response } from "express";
import type pg from "pg";

import { AGREEMENT_SELECT, type AgreementRow, getAgreement, lockedAgreement, memberNames, obj, dayField, uuidField } from "./agreements";
import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, can, HttpError, refuseCustomerPaper } from "./authorize";
import { assertJobVisible } from "./job-scope";
import { isUuid, withTenant } from "./db";
import type { RequestPool } from "./db-logins";
import { type Handler, headersOf, idParam, oneOf } from "./http";
import { registerCloseoutRoutes } from "./closeout";
import { lienView, recordMaterialDay, recordWorkDay } from "./lien";
import { type MaybeView, getProjectRef, maybeView } from "./measurements";
import { paperSendControls } from "./paper-send";
import { createCreditMemo, createInvoice, documentText, type PaymentDocumentView, paymentDocumentPdf, paymentDocumentsView, receiptAfterApply } from "./payment-documents";
import { applyInboundEvent, type PaymentSeams, recordManualInbound, recordSimulatedInbound, resumeAgreement, resumeInboundEvents, unappliedInbound } from "./payment-inbound";
import { CONTRACT_TOTAL_UNKNOWN, createSchedule, type LedgerFacts, loadLedger, loadLedgerIfKnown, lockPayments, type PaymentEventRow, type ScheduleRow } from "./payment-ledger";
import { noticePayment } from "./notifications";
import { registerWorkDayProposalRoutes } from "./work-day-proposals";
import { idempotency } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import type { ResolvedRulesPack } from "./rules-pack";

// T14 (P04; C.2 to C.5, C11, CG11, invariants 6 and 10): the payment routes. Payments are Owner/Admin only: Crew and an
// Estimator get no payment route (403), and another company's id answers 404. Money is dollar text on the wire and bigint
// cents inside. A manual payment is two transactions (record, then apply with its receipt in the apply's own transaction);
// the other waiting rows of the agreement are tried again after each apply (section 7). Nothing here prints an internal
// figure on a customer document: the documents library builds them.

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const AMOUNT = /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/;
const MNY7_SENTENCE = "Deposit cap not checked: installment amounts, milestones and due dates are not set (MNY-7)";

/** A dollar-text amount field as the payment decoder reads it: no coercion, at most two decimals. */
function amountField(body: Record<string, unknown>, key: string): Cents {
  const v = body[key];
  if (typeof v !== "string" || !AMOUNT.test(v)) throw new HttpError(400, "invalid", `${key} is dollars as text, such as 3000.00, with at most two decimals.`, { field: key });
  return dollars(v);
}

function dueUponField(body: Record<string, unknown>, key: InstallmentKind): string {
  const v = body[key];
  const field = `dueUpon.${key}`;
  if (typeof v !== "string" || [...v.trim()].length < 1 || [...v.trim()].length > 120) {
    throw new HttpError(400, "invalid", `${field} is text of 1 to 120 characters.`, { field });
  }
  return documentText(v, field);
}

function decoded<T>(read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof PaymentInputError) throw new HttpError(400, "invalid", error.message, { field: error.field });
    throw error;
  }
}

// ---------- views ----------

interface EventView {
  id: string;
  kind: string;
  amount: string;
  installment: InstallmentKind;
  relatesTo: string | null;
  payerType: string;
  payerContactId: string | null;
  occurredOn: string;
  tender: string | null;
  reference: string | null;
  mode: "manual" | "simulated";
  modeLabel: string;
  recorded: { userId: string; name: string | null; at: string };
}

function eventView(e: PaymentEventRow, names: ReadonlyMap<string, string>): EventView {
  return {
    id: e.id,
    kind: e.kind,
    amount: formatDollars(e.amountCents),
    installment: e.installment,
    relatesTo: e.relatesToId,
    payerType: e.payerType,
    payerContactId: e.payerContactId,
    occurredOn: e.occurredOn,
    tender: e.tender,
    reference: e.reference,
    mode: e.mode,
    modeLabel: e.mode === "manual" ? "Manual" : "Simulated - not money",
    recorded: { userId: e.recordedBy, name: names.get(e.recordedBy) ?? null, at: e.recordedAt },
  };
}

async function eventViews(c: pg.PoolClient, events: readonly PaymentEventRow[]): Promise<EventView[]> {
  const names = await memberNames(c, events.map((e) => e.recordedBy));
  return events.map((e) => eventView(e, names));
}

function scheduleView(s: ScheduleRow, facts: LedgerFacts) {
  return {
    known: true as const,
    id: s.id,
    number: s.number,
    supersedesId: s.supersedesId,
    contract: formatDollars(s.contractCents),
    capCheck: s.capCheck,
    depositRule: s.depositRule,
    settingsVersion: s.settingsVersion,
    createdAt: s.createdAt,
    installments: INSTALLMENT_KINDS.map((k) => {
      const i = s.installments[k];
      const state = facts.summary.perInstallment[k];
      return {
        kind: k,
        amount: formatDollars(i.amountCents),
        dueUpon: i.dueUpon,
        dueOn: i.dueOn,
        lienWaiver: i.lienWaiver,
        paid: formatDollars(state.paid),
        isPaid: maybeView(state.isPaid, (b) => b),
      };
    }),
  };
}

function summaryView(facts: LedgerFacts) {
  const s = facts.summary;
  const per = {} as Record<InstallmentKind, { amount: MaybeView<string>; paid: string; credited: string; isPaid: MaybeView<boolean> }>;
  for (const k of INSTALLMENT_KINDS) {
    per[k] = { amount: maybeView(s.perInstallment[k].amount, formatDollars), paid: formatDollars(s.perInstallment[k].paid), credited: formatDollars(s.perInstallment[k].credited), isPaid: maybeView(s.perInstallment[k].isPaid, (b) => b) };
  }
  return {
    contract: formatDollars(s.contract),
    collected: formatDollars(s.collected),
    pending: formatDollars(s.pending),
    failed: formatDollars(s.failed),
    heldByMortgagee: formatDollars(s.heldByMortgagee),
    refunded: formatDollars(s.refunded),
    reversed: formatDollars(s.reversed),
    simulated: formatDollars(s.simulated),
    invoiced: formatDollars(s.invoiced),
    credited: formatDollars(s.credited),
    receivable: formatDollars(s.receivable),
    outstanding: formatDollars(s.outstanding),
    overpaid: formatDollars(s.overpaid),
    remainingNotInvoiced: maybeView(s.remainingNotInvoiced, formatDollars),
    payout: { known: false as const, reason: s.payout.reason },
    perInstallment: per,
  };
}

async function receiptOf(c: pg.PoolClient, agreementId: string, paymentEventId: string): Promise<PaymentDocumentView | null> {
  const docs = await paymentDocumentsView(c, agreementId);
  return docs.find((d) => d.kind === "receipt" && d.paymentEventId === paymentEventId) ?? null;
}

/** The fields a schedule body may carry; any other top-level key is refused (the manual-payment decoder does the same). */
const SCHEDULE_FIELDS = new Set(["idempotencyKey", "deposit", "progress", "final", "dueUpon", "dueOn", "expectedCurrentScheduleId", "acknowledge"]);
const INVOICE_FIELDS = new Set(["idempotencyKey", "installment", "acknowledge"]);
const CREDIT_MEMO_FIELDS = new Set(["idempotencyKey", "amount", "reason", "acknowledge"]);
const WORK_DAY_FIELDS = new Set(["idempotencyKey", "day", "kind", "correctsId", "note"]);
const MATERIAL_DAY_FIELDS = new Set(["idempotencyKey", "day", "kind", "correctsId", "note"]);

/** A strict body: a field the route does not read is refused, so a misspelt field is never silently dropped. */
function onlyFields(b: Record<string, unknown>, allowed: Set<string>): void {
  for (const k of Object.keys(b)) {
    if (!allowed.has(k)) throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
  }
}

/** An optional object field: absent or null is empty; a string, number or array is refused with the field's own message. */
function scheduleObject(v: unknown, message: string): Record<string, unknown> {
  if (v === undefined || v === null) return {};
  if (typeof v !== "object" || Array.isArray(v)) throw new HttpError(400, "invalid", message);
  return v as Record<string, unknown>;
}

/** The schedule the client is replacing: undefined (no check), null (no schedule yet) or a schedule id. */
function expectedScheduleField(b: Record<string, unknown>): string | null | undefined {
  const v = b.expectedCurrentScheduleId;
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (!isUuid(v)) throw new HttpError(400, "invalid", "expectedCurrentScheduleId must be a schedule id or null.");
  return v.toLowerCase();
}

/**
 * The concurrency token for a schedule: under the same locks createSchedule takes, the current schedule must be the one
 * the client saw. A replay of this key skips the check (createSchedule answers it from the stored row).
 */
async function assertScheduleUnchanged(c: pg.PoolClient, agreementId: string, key: string, expected: string | null): Promise<void> {
  const replay = await c.query("select 1 from payment_schedule where idempotency_key = $1", [key]);
  if (replay.rowCount) return;
  await lockedAgreement(c, agreementId);
  await lockPayments(c, agreementId);
  const { rows } = await c.query<{ id: string }>("select id from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1", [agreementId]);
  const current = rows[0]?.id ?? null;
  if (current !== expected) throw new HttpError(409, "schedule_moved", "The schedule changed since this page was loaded. Reload and enter it again.");
}

/** A manual payment's day is no later than today and no earlier than the agreement's first day, in the agreement's time zone (CLK-1). */
async function assertOccurredOnInRange(c: pg.PoolClient, agreementId: string, occurredOn: string): Promise<void> {
  const { rows } = await c.query<{ today: string; first: string }>(
    `select to_char((now() at time zone a.time_zone)::date, 'YYYY-MM-DD') as today,
            to_char((a.created_at at time zone a.time_zone)::date, 'YYYY-MM-DD') as first
       from agreement a where a.id = $1`,
    [agreementId],
  );
  const row = rows[0];
  if (!row) return;
  if (occurredOn > row.today || occurredOn < row.first) {
    throw new HttpError(400, "invalid", `occurredOn is a day between the agreement's first day (${row.first}) and today (${row.today}).`);
  }
}

/** The payment reminder cadence: none is signed in docs/spec/constants.md, so there is none (A34a, 2026-12-10). */
const REMINDER_CADENCE: ReminderCadence | null = null;

/** The earliest due day among the installments not yet paid, or null when none has a due day. */
function nextDueDay(facts: LedgerFacts): IsoDay | null {
  if (facts.schedule === null) return null;
  const days = INSTALLMENT_KINDS.flatMap((k) => {
    const paid = facts.summary.perInstallment[k].isPaid;
    const due = facts.schedule!.installments[k].dueOn;
    return due !== null && !(paid.known && paid.value) ? [due as IsoDay] : [];
  });
  return days.sort()[0] ?? null;
}

// ---------- the routes ----------

export function registerPaymentRoutes(
  api: express.Router,
  route: Route,
  options: { db: RequestPool; auth: Auth; settings: PaymentSettings; seams: PaymentSeams; rulesPack: ResolvedRulesPack },
): void {
  const { db, auth, settings, seams, rulesPack } = options;
  const lienInput = { days: settings.lienDays, coversThrough: rulesPack.pack.holidays.coversThrough };
  const afterApply = { afterApply: receiptAfterApply };

  /** A custom handler: the actor, its tenant, and every error to next(). */
  const custom =
    (action: Action, run: (req: Request, res: Response, actor: Actor, tenant: { companyId: string; userId: string }) => Promise<void>) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const actor = authorize(await resolveActor(auth, db, headersOf(req)), action);
        await run(req, res, actor, { companyId: actor.companyId, userId: actor.userId });
      } catch (error) {
        next(error);
      }
    };

  // The Payments screen's data for one Project.
  api.get("/projects/:id/payments", route("payment.read", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const manage = can(actor, "payment.manage");
    const { rows } = await c.query<AgreementRow>(
      `${AGREEMENT_SELECT} where a.project_id = $1 and a.state in ('executed', 'cancelled') order by a.executed_at desc nulls last, a.created_at desc limit 1`,
      [project.id],
    );
    const a = rows[0];
    if (!a) return { body: { agreement: null, reason: "no executed agreement on this project", can: { manage } } };
    const facts = await loadLedgerIfKnown(c, a);
    // The contract total is unknown (no schedule can be made until it is set): the page reads as having no figures, not a refusal.
    if (facts === null) return { body: { agreement: null, reason: CONTRACT_TOTAL_UNKNOWN, can: { manage } } };
    const inbound = await unappliedInbound(c, a.id);
    const refund = refundObligation({
      state: a.state,
      collected: facts.summary.collected,
      refunded: facts.summary.refunded,
      refundDueBy: a.refund_due_by ? known(a.refund_due_by as IsoDay) : unknown("refund due day not recorded"),
      unappliedSettled: inbound.some((r) => r.conflictsWith === null && r.mode === "manual" && r.kind === "settled"),
      pending: facts.summary.pending,
      heldByMortgagee: facts.summary.heldByMortgagee,
    });
    const documents = await paymentDocumentsView(c, a.id);
    // A34: each paper's "Send by email" and "Send by text", present only when the send may be used now.
    const controls = await paperSendControls(c, a, documents);
    return {
      body: {
        agreement: { id: a.id, state: a.state, executedAt: a.executed_at, refundDueBy: a.refund_due_by },
        can: { manage },
        capNotice: settings.depositRule === null ? MNY7_SENTENCE : null,
        schedule: facts.schedule === null ? { known: false, reason: MNY7_UNSET } : scheduleView(facts.schedule, facts),
        summary: summaryView(facts),
        events: await eventViews(c, facts.events),
        waiting: inbound.filter((r) => r.conflictsWith === null),
        conflicts: inbound.filter((r) => r.conflictsWith !== null),
        documents: documents.map((d) => (controls.has(d.id) ? { ...d, send: controls.get(d.id) } : d)),
        refund: { owed: maybeView(refund.owed, formatDollars), dueBy: maybeView(refund.dueBy, (d) => d) },
        lien: await lienView(c, a.id, lienInput),
        // A34a: only the Owner or an Admin (payment.read is theirs alone). The next reminder day reads "not set" until Carson signs the
        // cadence; there is no automatic draft. A34: a paper's send controls are on the paper (documents[].send), when usable.
        reminder: { nextDay: maybeView(nextReminderDay({ dueOn: nextDueDay(facts), remindersSent: 0, cadence: REMINDER_CADENCE }), (d) => d) },
      },
    };
  }));

  // Enter an installment schedule (a new one supersedes the current one until an invoice exists).
  api.post("/agreements/:id/payment-schedules", route("payment.manage", async (req, _actor, c) => {
    const agreementId = idParam(req);
    const b = obj(req.body);
    onlyFields(b, SCHEDULE_FIELDS);
    const key = idempotency(b);
    const amounts: InstallmentAmounts = { deposit: amountField(b, "deposit"), progress: amountField(b, "progress"), final: amountField(b, "final") };
    const upon = scheduleObject(b.dueUpon, "dueUpon is an object with deposit, progress and final text.");
    const dueUpon = { deposit: dueUponField(upon, "deposit"), progress: dueUponField(upon, "progress"), final: dueUponField(upon, "final") };
    const days = scheduleObject(b.dueOn, "dueOn is an object with deposit, progress and final days.");
    const dueOn = { deposit: dayField(days, "deposit", true), progress: dayField(days, "progress", true), final: dayField(days, "final", true) };
    const expected = expectedScheduleField(b);
    const requestSha256 = sha256Hex(canonicalJson({ agreementId, amounts, dueUpon, dueOn }));
    if (expected !== undefined) await assertScheduleUnchanged(c, agreementId, key, expected);
    const { schedule, replayed } = await createSchedule(c, agreementId, { amounts, dueUpon, dueOn }, { key, requestSha256 }, settings, b);
    const facts = await loadLedger(c, await getAgreement(c, agreementId));
    return { status: replayed ? 200 : 201, body: { schedule: scheduleView(schedule, facts), replayed } };
  }));

  // A manual payment: record it (one transaction), then apply it with its receipt (the second).
  api.post("/agreements/:id/payments", custom("payment.manage", async (req, res, _actor, tenant) => {
    const agreementId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const { idempotencyKey: _key, acknowledge: _ack, ...rest } = b;
    const decodedInput = decoded(() => manualPaymentFromData(rest));
    const input = decodedInput.tender === null ? decodedInput : Object.freeze({ ...decodedInput, tender: documentText(decodedInput.tender, "tender") });
    const rec = await withTenant(db, tenant, async (c) => {
      await assertOccurredOnInRange(c, agreementId, input.occurredOn);
      return recordManualInbound(c, agreementId, key, input, b);
    });
    if (seams.stopAfter === "received") {
      res.status(202).json({ status: "received", inboundId: rec.inboundId });
      return;
    }
    const r = await applyInboundEvent(db, tenant, rec.inboundId, { afterApply: receiptAfterApply, seams });
    if (r.status === "conflict") throw new HttpError(409, "conflict", "This entry conflicts with an earlier one and needs reconciliation.", { conflictsWith: r.conflictsWith });
    if (r.status === "waiting") {
      res.status(202).json({ status: "waiting", waitingFor: r.reason, inboundId: rec.inboundId });
      return;
    }
    await resumeAgreement(db, tenant, agreementId, afterApply);
    const body = await withTenant(db, tenant, async (c) => {
      const facts = await loadLedger(c, await getAgreement(c, agreementId));
      const event = facts.events.find((e) => e.id === r.paymentEventId);
      const receipt = await receiptOf(c, agreementId, r.paymentEventId);
      const { rows } = receipt
        ? await c.query<{ id: string; project_contact_id: string; status: string }>(
            "select id, project_contact_id, status from delivery where purpose = 'receipt' and payment_document_id = $1 order by idempotency_key",
            [receipt.id],
          )
        : { rows: [] as Array<{ id: string; project_contact_id: string; status: string }> };
      return {
        status: "applied",
        replayed: rec.replayed || r.replayed,
        inboundId: rec.inboundId,
        payment: event ? (await eventViews(c, [event]))[0] : null,
        receipt,
        receiptDeliveries: rows.map((d) => ({ id: d.id, projectContactId: d.project_contact_id, status: d.status })),
      };
    });
    res.status(body.replayed ? 200 : 201).json(body);
  }));

  // Try one waiting event again (and then the agreement's other waiting events).
  api.post("/inbound-events/:id/apply", custom("payment.manage", async (req, res, _actor, tenant) => {
    const id = idParam(req);
    const agreementId = await withTenant(db, tenant, async (c) => {
      const { rows } = await c.query<{ agreement_id: string }>("select agreement_id from inbound_event where id = $1", [id]);
      if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
      return rows[0].agreement_id;
    });
    const r = await applyInboundEvent(db, tenant, id, { afterApply: receiptAfterApply, seams: { failAfterPaymentInsert: seams.failAfterPaymentInsert } });
    if (r.status === "applied") await resumeAgreement(db, tenant, agreementId, afterApply);
    res.status(200).json(r);
  }));

  // The simulated provider (tests only): present only when the seam is on, otherwise the API's own 404.
  if (seams.simulatedProvider === true) {
    api.post("/simulated-provider/events", custom("payment.manage", async (req, res, _actor, tenant) => {
      const b = obj(req.body);
      const agreementId = uuidField(b, "agreementId");
      const { agreementId: _agreement, ...rest } = b;
      const input = decoded(() => simulatedEventFromData(rest));
      const rec = await withTenant(db, tenant, (c) => recordSimulatedInbound(c, agreementId, input));
      if (seams.stopAfter === "received") {
        res.status(202).json({ status: "received", inboundId: rec.inboundId });
        return;
      }
      if (rec.outcome === "conflict") {
        res.status(202).json({ status: "needs_reconciliation", inboundId: rec.inboundId, conflictsWith: rec.conflictsWith });
        return;
      }
      const r = await applyInboundEvent(db, tenant, rec.inboundId, { afterApply: receiptAfterApply, seams });
      if (rec.outcome === "duplicate") {
        res.status(200).json({ status: "duplicate", inboundId: rec.inboundId, apply: r });
        return;
      }
      if (r.status === "applied") {
        await resumeAgreement(db, tenant, agreementId, afterApply);
        res.status(201).json({ status: "applied", inboundId: rec.inboundId, paymentEventId: r.paymentEventId });
      } else if (r.status === "waiting") {
        res.status(202).json({ status: "waiting", waitingFor: r.reason, inboundId: rec.inboundId });
      } else {
        res.status(202).json({ status: "needs_reconciliation", inboundId: rec.inboundId, conflictsWith: r.conflictsWith });
      }
    }));
  }

  // An invoice for one installment.
  api.post("/agreements/:id/invoices", route("payment.manage", async (req, actor, c) => {
    const agreementId = idParam(req);
    const b = obj(req.body);
    onlyFields(b, INVOICE_FIELDS);
    const key = idempotency(b);
    const installment = oneOf(b, "installment", INSTALLMENT_KINDS);
    const requestSha256 = sha256Hex(canonicalJson({ agreementId, installment }));
    const out = await createInvoice(c, agreementId, { installment, key, requestSha256 }, b);
    if (!out.replayed) await noticePayment(c, { kind: "invoice_issued", projectId: (await getAgreement(c, agreementId)).project_id, installment, byUserId: actor.userId, subject: { table: "payment_document", id: out.document.id } });
    return { status: out.replayed ? 200 : 201, body: out };
  }));

  // A credit memo against an invoice.
  api.post("/payment-documents/:id/credit-memos", route("payment.manage", async (req, _actor, c) => {
    const invoiceId = idParam(req);
    const b = obj(req.body);
    onlyFields(b, CREDIT_MEMO_FIELDS);
    const key = idempotency(b);
    const amount = amountField(b, "amount");
    if (amount <= 0n) throw new HttpError(400, "invalid", "amount is more than $0.00.", { field: "amount" });
    const reason = b.reason;
    if (typeof reason !== "string" || [...reason.trim()].length < 1 || [...reason.trim()].length > 200) {
      throw new HttpError(400, "invalid", "reason is text of 1 to 200 characters.", { field: "reason" });
    }
    const requestSha256 = sha256Hex(canonicalJson({ invoiceId, amount, reason }));
    const out = await createCreditMemo(c, invoiceId, { amount, reason, key, requestSha256 }, b);
    return { status: out.replayed ? 200 : 201, body: out };
  }));

  // A payment document's stored bytes, served as stored.
  api.get("/payment-documents/:id/pdf", custom("payment.read", async (req, res, actor, tenant) => {
    refuseCustomerPaper(actor, "payment"); // A32: customer paper is not the General contractor's unless his Payments permission is stored
    const id = idParam(req);
    const out = await withTenant(db, tenant, async (c) => {
      // A47: a deleted job's document is 404 for all but the Owner or an Admin.
      await assertJobVisible(c, actor, (await c.query<{ project_id: string }>("select project_id from payment_document where id = $1", [id])).rows[0]?.project_id);
      return paymentDocumentPdf(c, id);
    });
    res.status(200);
    res.setHeader("content-type", "application/pdf");
    res.setHeader("content-length", String(out.bytes.length));
    res.setHeader("content-disposition", `inline; filename="${out.name}"`);
    res.setHeader("cache-control", "private, no-store");
    res.setHeader("etag", `"${out.sha256}"`);
    res.setHeader("x-rooftec-document-sha256", out.sha256);
    res.setHeader("x-content-type-options", "nosniff");
    res.end(out.bytes);
  }));

  // A contractor work day (C11): agreement.manage and payment.read together.
  api.post("/agreements/:id/work-days", route("agreement.manage", async (req, actor, c) => {
    if (!can(actor, "payment.read")) throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const agreementId = idParam(req);
    const b = obj(req.body);
    onlyFields(b, WORK_DAY_FIELDS);
    const key = idempotency(b);
    const day = dayField(b, "day") as IsoDay;
    // A callback or a warranty visit is kept for the record and never moves the lien deadline (1.4f). The default is a work day.
    const kind = b.kind === undefined ? "work" : oneOf(b, "kind", ["work", "callback", "warranty_visit"] as const);
    const correctsId = b.correctsId === undefined || b.correctsId === null ? null : isUuid(b.correctsId) ? b.correctsId.toLowerCase() : null;
    if (b.correctsId !== undefined && b.correctsId !== null && correctsId === null) throw new HttpError(400, "invalid", "correctsId must be an id.");
    if (b.note !== undefined && b.note !== null && typeof b.note !== "string") throw new HttpError(400, "invalid", "note is 1 to 500 characters.");
    const note = typeof b.note === "string" ? b.note : null;
    const requestSha256 = sha256Hex(canonicalJson(kind === "work" ? { agreementId, day, correctsId, note } : { agreementId, day, kind, correctsId, note }));
    const out = await recordWorkDay(c, agreementId, { day, kind, correctsId, note, key, requestSha256 }, lienInput);
    return { status: out.replayed ? 200 : 201, body: out };
  }));

  // A36a E3: the General contractor proposes a work day; the Owner or an Admin accepts it through recordWorkDay, or returns it.
  registerWorkDayProposalRoutes(api, route, { lienInput });

  // A material day (A10, 1.4f): a delivery, return, credit or pick-up. Only a delivery moves the lien deadline.
  api.post("/agreements/:id/material-days", route("agreement.manage", async (req, actor, c) => {
    if (!can(actor, "payment.read")) throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const agreementId = idParam(req);
    const b = obj(req.body);
    onlyFields(b, MATERIAL_DAY_FIELDS);
    const key = idempotency(b);
    const day = dayField(b, "day") as IsoDay;
    const kind = oneOf(b, "kind", ["delivery", "return", "credit", "pickup"] as const);
    const correctsId = b.correctsId === undefined || b.correctsId === null ? null : isUuid(b.correctsId) ? b.correctsId.toLowerCase() : null;
    if (b.correctsId !== undefined && b.correctsId !== null && correctsId === null) throw new HttpError(400, "invalid", "correctsId must be an id.");
    if (b.note !== undefined && b.note !== null && typeof b.note !== "string") throw new HttpError(400, "invalid", "note is 1 to 500 characters.");
    const note = typeof b.note === "string" ? b.note : null;
    const requestSha256 = sha256Hex(canonicalJson({ agreementId, day, kind, correctsId, note }));
    const out = await recordMaterialDay(c, agreementId, { day, kind, correctsId, note, key, requestSha256 }, lienInput);
    return { status: out.replayed ? 200 : 201, body: out };
  }));

  // Closeout (T15): the three independent completion facts, the punch list, checks and callbacks.
  registerCloseoutRoutes(api, route, { db });
}

/** The resumer (a job): every waiting inbound row of every company, tried again; each apply is its own transaction. */
export function resumePayments(owner: pg.Pool, db: RequestPool): Promise<{ applied: number; waiting: number }> {
  return resumeInboundEvents(owner, db, { afterApply: receiptAfterApply });
}
