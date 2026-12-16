import { type AccrualEvent, ACCRUAL_EXPORT_COLUMNS, actualDirectCost, areaDifference, buildAccrualRows, businessMinutesBetween, businessTimer, captureToDurable, cashEffect, costViews, countByAge, CPA_EXPORT_COLUMNS, formatJobNumber, type InstallmentKind, jobMargin, jobReceivable, type LedgerMode, type Maybe, medianOfTimers, type PaymentEventKind, type PhotoStamps, toCsvRow, unknown, wallClockTimer } from "@rooftec/domain";
import { randomUUID } from "node:crypto";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, can, canSeeCommission, HttpError } from "./authorize";
import type { BinaryHandler } from "./buildings/routes";
import { type Handler } from "./http";
import { hoursOf } from "./inquiries";
import { registerCountReports } from "./count-reports";
import { registerPilotRecords } from "./pilot-records";
import { loadJobProfit } from "./materials";
import { loadLedgerIfKnown } from "./payment-ledger";
import type { SettingsFor } from "./settings";
import { requireRevenueTotals, revenueTotalsOn } from "./visibility";

/**
 * A48a R1, the money reports (plan A48a; W8): receivables by job and unpaid invoices by age. Both need `payment.read` (Owner or Admin by default;
 * a stored Payments Read opens them for Sales, the Project manager or the General contractor, over every job, as the payments read does).
 *
 *   GET /api/receivables/by-job            per job: the unpaid balance of each invoiced installment (amount keys receivable...). A job with a
 *                                           deleted_at is left out. The company sum (outstandingTotal) is a company total: it is read by the
 *                                           same switch check as totals() (visibility.ts) and left out while the switch is off, and the Owner's is off until it is turned on (A16a).
 *   GET /api/receivables/unpaid-by-age     counts of unpaid invoices per age bucket. Counts only: no dollars, no names, no ranking.
 *
 * The paths are not under /reports on purpose: a16a-visibility requires every /reports route to answer 403 while the switch is off, and a
 * per-job figure is not a company total.
 *
 * Readings (A31a lane, 2026-12-10, for Carson to overrule):
 *   - An installment is invoiced when its payment_document row of kind 'invoice' exists. The balance is ledgerSummary's (payments.ts), via
 *     jobReceivable; an installment not yet invoiced is not a receivable (FX10).
 *   - Only an executed agreement counts; a cancelled one owes a refund (refundObligation), not a receivable.
 *   - An invoice's age is whole days from the day it was created to today, both in the agreement's time zone. An invoice is unpaid when its
 *     installment's balance is above zero, or unknown.
 *   - A job whose total is unknown (an amount unset) is listed with the reason and adds nothing to the company sum, which is then unknown too.
 *   - An agreement whose ledger cannot be read (loadLedger or jobReceivable throws a RangeError or TypeError: for example a refund above what was
 *     settled) is one row with the reason "ledger cannot be read", and the company sum is unknown; unpaid-by-age counts its invoices as unpaid.
 *     Any other error still throws (review round 3).
 *
 * A48a R2: GET /api/margin/by-job (Owner/Admin only: payment.read, cost.read and the commission lock), see its route below. A48a R3, the two timers (W1), from stored events only: GET /api/timers/by-job needs project.read and lists the Pipeline's own scope: every
 * job that is not deleted (retired ones too), the same rows for every role that may read a project (Pipeline, A27a: job scope narrows writes and
 * amounts, not the list). Minutes only, no money. Also outside /reports, for the same reason as above.
 *   - firstContact: inquiry_received_at to first_contact_at in business minutes, by the Pipeline's own businessMinutesBetween with the company's
 *     week and time zone (hoursOf, server/inquiries.ts), so the two screens cannot disagree.
 *   - arrivalToApproval: the job's first appointment.arrived_at to the approved_at of its first approved quote version (a change order, which
 *     names its root in amends_id, is not a quote version here), wall-clock minutes.
 *   - sectionsToApproval (part 3): the latest roof_section.created_at at or before that first approval, to the approval. approvalToSent: the approval
 *     to the first purpose 'quote' delivery.sent_at of that version. approvalToSigned: the approval to the first agreement.executed_at on the job.
 *   - captureToDurable: per job, over its photos: { photos, medianMinutes, pending (no durable_at), clockSkewed (durable before captured: counted,
 *     never used) }, not recorded when no photo is usable. medians (beside rows): the median across jobs of each timer, over the jobs where it
 *     is recorded, with how many jobs fed it; firstContact's in business minutes. None recorded: not recorded, never 0.
 *   A timer with no stored start or end, or an end before its start, reads "not recorded", never 0.
 * A48a part 3: GET /api/quality/draft-vs-measured (measurement.read): per job and per roof, the draft roof area (the latest section_draft_value roof_area row of each section, summed across sections)
 * against the measured one (sum of the live roof_area measurements), each with its label; the difference in square feet and percent only when both
 * are known. A studio import's own roof-area line is a separate "studio" source line. Internal: no customer document carries it.
 *   - The latest draft row per section and kind is the one read, in the order the app's own reads use (server/measurements.ts: produced_at, created_at, id;
 *     the table is append-only, so a re-run adds a row and the older one stops counting). The pitch is that latest pitch row.
 *   - Roof sections are matched through the project's property, so two projects on one property share sections (a pilot-scale reading).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

interface InvoicedAgreement { agreementId: string; versionId: string; projectId: string; jobNumber: number; invoices: Array<{ kind: InstallmentKind; ageDays: number }> }

/** Executed agreements with an invoice, on jobs that are not deleted. */
/** SQL that leaves a sample job's money out of a total unless the request asks for it (includeSample=1). A literal: no query's parameter list changes. */
const noSample = (ex: boolean): string => (ex ? " and not p.sample" : "");
const excludeSample = (req: express.Request): boolean => req.query.includeSample !== "1";

async function invoicedAgreements(c: pg.PoolClient, ex: boolean): Promise<InvoicedAgreement[]> {
  const { rows } = await c.query<{ agreement_id: string; version_id: string; project_id: string; job_number: number; kind: InstallmentKind; age_days: number }>(
    `select a.id as agreement_id, a.version_id, p.id as project_id, p.job_number, d.installment_kind as kind,
            ((now() at time zone a.time_zone)::date - (d.created_at at time zone a.time_zone)::date)::int as age_days
       from payment_document d
       join agreement a on a.company_id = d.company_id and a.id = d.agreement_id
       join project p on p.company_id = a.company_id and p.id = a.project_id
      where d.kind = 'invoice' and a.state = 'executed' and p.deleted_at is null${noSample(ex)}
      order by p.job_number, d.installment_kind`,
  );
  const out = new Map<string, InvoicedAgreement>();
  for (const r of rows) {
    const e = out.get(r.agreement_id) ?? { agreementId: r.agreement_id, versionId: r.version_id, projectId: r.project_id, jobNumber: r.job_number, invoices: [] };
    e.invoices.push({ kind: r.kind, ageDays: r.age_days });
    out.set(r.agreement_id, e);
  }
  return [...out.values()];
}

const LEDGER_UNREADABLE = "ledger cannot be read";

/** One agreement's receivable by installment, or null when its stored rows break a ledger rule (a RangeError or TypeError). Other errors throw. */
async function receivableOf(c: pg.PoolClient, a: InvoicedAgreement): Promise<ReturnType<typeof jobReceivable> | null> {
  try {
    const facts = await loadLedgerIfKnown(c, { id: a.agreementId, version_id: a.versionId });
    if (facts === null) return null; // contract total unknown: read as an unreadable ledger (an unknown receivable), not a refusal
    return jobReceivable(facts.summary, a.invoices.map((i) => i.kind));
  } catch (e) {
    if (e instanceof RangeError || e instanceof TypeError) return null;
    throw e;
  }
}

const cents = (m: Maybe<bigint>): { known: boolean; cents: string | null; reason?: string } => (m.known ? { known: true, cents: m.value.toString() } : { known: false, cents: null, reason: m.reason });

async function receivables(c: pg.PoolClient, ex: boolean) {
  const jobs = [];
  let sum: Maybe<bigint> = { known: true, value: 0n };
  for (const a of await invoicedAgreements(c, ex)) {
    const r = await receivableOf(c, a) ?? { total: unknown(LEDGER_UNREADABLE), installments: a.invoices.map((i) => ({ kind: i.kind, balance: unknown(LEDGER_UNREADABLE) })) };
    jobs.push({
      jobId: a.projectId,
      jobNumber: formatJobNumber(a.jobNumber),
      receivableCents: r.total.known ? r.total.value.toString() : null,
      receivable: cents(r.total),
      installments: r.installments.map((i) => ({ kind: i.kind, receivable: cents(i.balance) })),
    });
    if (!r.total.known) sum = r.total;
    else if (sum.known) sum = { known: true, value: sum.value + r.total.value };
  }
  return { jobs, sum };
}

/**
 * A48a R4, the CPA export: GET /api/reports/cpa-export.csv?from=YYYY-MM-DD&to=YYYY-MM-DD, a cash ledger (with no basis, or basis=cash; basis=accrual is accrualExport below). Owner/Admin only (payment.read and the commission lock: it lists deleted jobs'
 * payments and typed references, which A47 shows to the Owner and Admin alone), and the revenue switch (a company total, off by default).
 * Rows: every payment_event of every agreement (any state, deleted jobs flagged) dated in the period by occurred_on, and every credit memo dated by
 * created_at in its agreement's time zone. Amounts are unsigned cents; the effect columns say which rows move the ledger (cashEffect). The
 * accrual basis is Owner6's. owner_furnished is not stored, so it reads "unknown".
 */
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
function dayParam(raw: unknown, name: string): string {
  const m = typeof raw === "string" ? DAY.exec(raw) : null;
  const d = m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
  if (!m || !d || d.toISOString().slice(0, 10) !== raw) throw new HttpError(400, "invalid", `${name} is a day as YYYY-MM-DD.`);
  return raw as string;
}

interface CpaRow {
  job_number: number; deleted: boolean; state: string; installment: string | null; row_kind: PaymentEventKind | "credit_memo"; event_date: string;
  mode: LedgerMode | null; payer_type: string | null; tender: string | null; reference: string | null; amount: string;
}

async function cpaExport(c: pg.PoolClient, from: string, to: string, ex: boolean): Promise<{ csv: string; count: number }> {
  const { rows } = await c.query<CpaRow>(
    `select job_number, deleted, state, installment, row_kind, event_date, mode, payer_type, tender, reference, amount, id from (
       select p.job_number, p.deleted_at is not null as deleted, a.state::text as state,
              payment_event_installment(e.company_id, e.id)::text as installment, e.kind::text as row_kind,
              to_char(e.occurred_on, 'YYYY-MM-DD') as event_date, e.capability_mode::text as mode, e.payer_type::text as payer_type,
              e.tender, e.reference, e.amount_cents::text as amount, e.id::text as id
         from payment_event e
         join agreement a on a.company_id = e.company_id and a.id = e.agreement_id
         join project p on p.company_id = a.company_id and p.id = a.project_id
        where e.company_id = app_company_id() and e.occurred_on between $1::date and $2::date${noSample(ex)}
       union all
       select p.job_number, p.deleted_at is not null, a.state::text, d.installment_kind::text, 'credit_memo',
              to_char((d.created_at at time zone a.time_zone)::date, 'YYYY-MM-DD'), null, null, null, null, d.amount_cents::text, d.id::text
         from payment_document d
         join agreement a on a.company_id = d.company_id and a.id = d.agreement_id
         join project p on p.company_id = a.company_id and p.id = a.project_id
        where d.company_id = app_company_id() and d.kind = 'credit_memo' and (d.created_at at time zone a.time_zone)::date between $1::date and $2::date${noSample(ex)}
     ) x order by event_date, job_number, id`,
    [from, to],
  );
  const lines = [toCsvRow(CPA_EXPORT_COLUMNS)];
  for (const r of rows) {
    const amount = BigInt(r.amount);
    const fx = cashEffect({ rowKind: r.row_kind, mode: r.mode, amount });
    lines.push(toCsvRow([
      formatJobNumber(r.job_number), r.deleted ? "yes" : "no", r.state, r.installment, r.row_kind, r.event_date, r.mode, r.payer_type, r.tender, r.reference,
      amount, fx.direction, fx.collected, fx.credited, "unknown",
    ]));
  }
  return { csv: lines.join("\r\n") + "\r\n", count: rows.length };
}

interface AccrualRow {
  type: "invoice" | "payment" | "credit_memo" | "supplier"; id: string; job_number: number; deleted: boolean; state: string; date: string; grp: string;
  installment: string | null; kind: string | null; mode: string | null; payer_type: string | null; tender: string | null; reference: string | null; amount: string | null;
}

/**
 * Owner6, the accrual basis (basis=accrual): every payment_event, invoice, credit memo and supplier_cost_event of the company up to `to` (the earlier
 * ones only feed the balances), turned into rows by the domain's buildAccrualRows. An invoice's amount is its installment's on the invoice's own
 * schedule; a day is the agreement's local day (as the credit memos on the cash basis). The cash export above is not touched.
 */
async function accrualExport(c: pg.PoolClient, from: string, to: string, ex: boolean): Promise<{ csv: string; count: number }> {
  const { rows } = await c.query<AccrualRow>(
    `select 'payment' as type, e.id::text as id, p.job_number, p.deleted_at is not null as deleted, a.state::text as state, to_char(e.occurred_on, 'YYYY-MM-DD') as date,
            a.id::text as grp, payment_event_installment(e.company_id, e.id)::text as installment, e.kind::text as kind, e.capability_mode::text as mode,
            e.payer_type::text as payer_type, e.tender, e.reference, e.amount_cents::text as amount
       from payment_event e
       join agreement a on a.company_id = e.company_id and a.id = e.agreement_id
       join project p on p.company_id = a.company_id and p.id = a.project_id
      where e.company_id = app_company_id() and e.occurred_on <= $1::date${noSample(ex)}
     union all
     select case d.kind when 'invoice' then 'invoice' else 'credit_memo' end, d.id::text, p.job_number, p.deleted_at is not null, a.state::text,
            to_char((d.created_at at time zone a.time_zone)::date, 'YYYY-MM-DD'), a.id::text, d.installment_kind::text, null, null, null, null, null,
            case d.kind when 'invoice' then (select i.amount_cents::text from installment i where i.company_id = d.company_id and i.schedule_id = d.schedule_id and i.kind = d.installment_kind)
                        else d.amount_cents::text end
       from payment_document d
       join agreement a on a.company_id = d.company_id and a.id = d.agreement_id
       join project p on p.company_id = a.company_id and p.id = a.project_id
      where d.company_id = app_company_id() and d.kind in ('invoice', 'credit_memo') and (d.created_at at time zone a.time_zone)::date <= $1::date${noSample(ex)}
     union all
     select 'supplier', s.id::text, p.job_number, p.deleted_at is not null, a.state::text, to_char(s.occurred_on, 'YYYY-MM-DD'), o.id::text, null, s.kind, null, null, null, null, s.amount_cents::text
       from supplier_cost_event s
       join material_order o on o.company_id = s.company_id and o.id = s.order_id
       join agreement a on a.company_id = o.company_id and a.id = o.agreement_id
       join project p on p.company_id = o.company_id and p.id = o.project_id
      where s.company_id = app_company_id() and s.occurred_on <= $1::date${noSample(ex)}`,
    [to],
  );
  const events: AccrualEvent[] = rows.map((r): AccrualEvent => {
    const b = { id: r.id, jobNumber: r.job_number, deleted: r.deleted, state: r.state, date: r.date, group: r.grp };
    const amount = r.amount === null ? null : BigInt(r.amount);
    const installment = r.installment as InstallmentKind;
    if (r.type === "supplier") return { ...b, type: "supplier", kind: r.kind as "supplier_invoice" | "supplier_credit" | "supplier_payment", amount: amount! };
    if (r.type === "invoice") return { ...b, type: "invoice", installment, amount };
    if (r.type === "credit_memo") return { ...b, type: "credit_memo", installment, amount: amount! };
    return { ...b, type: "payment", installment, kind: r.kind as PaymentEventKind, mode: r.mode as LedgerMode, amount: amount!, payerType: r.payer_type, tender: r.tender, reference: r.reference };
  });
  const data = buildAccrualRows(events, from, to);
  return { csv: [toCsvRow(ACCRUAL_EXPORT_COLUMNS), ...data.map(toCsvRow)].join("\r\n") + "\r\n", count: data.length };
}

export function registerReportRoutes(api: express.Router, route: Route, binaryRoute: (action: "payment.read", handler: BinaryHandler) => express.RequestHandler, deps: { settingsFor: SettingsFor }): void {
  registerCountReports(api, route);
  registerPilotRecords(api, route);
  // binaryRoute is not route(): the role is checked first, then the switch, before anything is read. A stored Payments Read opens payment.read for
  // other roles, but the export is Owner/Admin's alone (review round 3).
  api.get("/reports/cpa-export.csv", binaryRoute("payment.read", async (req, a, c) => {
    if (!canSeeCommission(a as Actor)) throw new HttpError(403, "forbidden", "Your role does not allow this.");
    await requireRevenueTotals(c, a as Actor);
    const from = dayParam(req.query.from, "from");
    const to = dayParam(req.query.to, "to");
    if (from > to) throw new HttpError(400, "invalid", "from is on or before to.");
    // Owner6: the basis is "cash" (the default, the export above, unchanged) or "accrual"; anything else is refused before anything is read.
    const basis = req.query.basis;
    if (basis !== undefined && basis !== "cash" && basis !== "accrual") throw new HttpError(400, "invalid", "basis is cash or accrual.");
    const accrual = basis === "accrual";
    const { csv, count } = accrual ? await accrualExport(c, from, to, excludeSample(req)) : await cpaExport(c, from, to, excludeSample(req));
    await c.query(
      `insert into audit_event (company_id, actor_user_id, action, table_name, record_id, after)
       values (app_company_id(), app_user_id(), 'export', 'export', $1, $2)`,
      [randomUUID(), JSON.stringify({ report: "cpa-export", from, to, rows: count, ...(accrual ? { basis: "accrual" } : {}) })],
    );
    return {
      body: Buffer.from(csv, "utf8"),
      contentType: "text/csv; charset=utf-8",
      headers: { "Content-Disposition": `attachment; filename="cpa-export${accrual ? "-accrual" : ""}-${from}-to-${to}.csv"`, "Cache-Control": "no-store" },
    };
  }));

  // Per-job rows follow payment.read (Owner/Admin; a stored Payments Read opens them). The company sum is added only when the revenue switch is on for the actor.
  api.get("/receivables/by-job", route("payment.read", async (req, actor, c) => {
    const { jobs, sum } = await receivables(c, excludeSample(req));
    const body: Record<string, unknown> = { jobs };
    if (await revenueTotalsOn(c, actor.role)) body.outstandingTotal = cents(sum);
    return { body };
  }));

  api.get("/receivables/unpaid-by-age", route("payment.read", async (req, _actor, c) => {
    const ages: number[] = [];
    for (const a of await invoicedAgreements(c, excludeSample(req))) {
      const r = await receivableOf(c, a);
      for (const inv of a.invoices) {
        const bal = r ? r.installments.find((i) => i.kind === inv.kind)!.balance : unknown(LEDGER_UNREADABLE);
        if (!bal.known || bal.value > 0n) ages.push(inv.ageDays);
      }
    }
    return { body: { buckets: countByAge(ages) } };
  }));

  // A48a R2: margin by job, Owner/Admin only (payment.read, cost.read and the commission lock; review rounds 2 and 3). No company sum. A job is listed when it is not deleted and has an executed agreement.
  api.get("/margin/by-job", route("payment.read", async (req, actor, c) => {
    // A stored Payments Read opens payment.read for Sales, the Project manager and the General contractor, but a margin row is the contract less the
    // costs (the permit fee and card fee, W46) and a profit, which the commission lock keeps with the Owner and Admin.
    if (!can(actor, "cost.read") || !canSeeCommission(actor)) throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const { rows } = await c.query<{ id: string; job_number: number }>(
      `select p.id, p.job_number from project p
        where p.deleted_at is null${noSample(excludeSample(req))} and exists (select 1 from agreement a where a.company_id = p.company_id and a.project_id = p.id and a.state = 'executed')
        order by p.job_number`,
    );
    const jobs = [];
    for (const p of rows) {
      const settings = await deps.settingsFor(c, p.id);
      const profit = await loadJobProfit(c, p.id);
      // An actual margin: a counted cost line still at "estimated" leaves the direct cost unknown (review round 1).
      const direct = actualDirectCost(profit.costs.direct, costViews(profit.inputs, p.id).lines.map((l) => l.latest));
      const m = jobMargin({ contract: profit.contract, direct, exciseRate: settings.excise?.rate ?? null, overheadPct: settings.overhead });
      jobs.push({
        jobId: p.id,
        jobNumber: formatJobNumber(p.job_number),
        contractCents: m.contract.known ? m.contract.value.toString() : null,
        directCostCents: m.direct.known ? m.direct.value.toString() : null,
        exciseCents: m.excise.known ? m.excise.value.toString() : null,
        overheadCents: m.overhead.known ? m.overhead.value.toString() : null,
        marginCents: m.margin.known ? m.margin.value.toString() : null,
        contract: cents(m.contract), direct: cents(m.direct), excise: cents(m.excise), overhead: cents(m.overhead), margin: cents(m.margin),
      });
    }
    return { body: { jobs } };
  }));

  api.get("/timers/by-job", route("project.read", async (req, actor, c) => {
    const { week, timeZone } = await hoursOf(c);
    const between = (from: Date, to: Date) => businessMinutesBetween(from, to, week, timeZone);
    const { rows } = await c.query<{ id: string; job_number: number; received: Date | null; contact: Date | null; arrived: Date | null; approved: Date | null; sections: Date | null; sent: Date | null; signed: Date | null }>(
      `select p.id, p.job_number, p.inquiry_received_at as received, p.first_contact_at as contact,
              (select min(ap.arrived_at) from appointment ap where ap.project_id = p.id and ap.company_id = $1) as arrived,
              fa.approved_at as approved,
              (select max(rs.created_at) from roof_section rs
                 join structure st on st.company_id = rs.company_id and st.id = rs.structure_id
                where st.company_id = $1 and st.property_id = p.property_id and rs.created_at <= fa.approved_at) as sections,
              (select min(d.sent_at) from delivery d where d.company_id = $1 and d.version_id = fa.id and d.purpose = 'quote') as sent,
              (select min(ag.executed_at) from agreement ag where ag.company_id = $1 and ag.project_id = p.id) as signed
         from project p
         left join lateral (select v.id, v.approved_at from estimate_version v
                             where v.project_id = p.id and v.company_id = $1 and v.amends_id is null and v.approved_at is not null
                             order by v.approved_at, v.id limit 1) fa on true
        where p.company_id = $1 and p.deleted_at is null${noSample(excludeSample(req))}
        order by p.job_number`,
      [actor.companyId],
    );
    const photoRows = await c.query<{ project_id: string; captured_at: Date; durable_at: Date | null }>(
      `select ph.project_id, ph.captured_at, ph.durable_at from photo ph join project p on p.company_id = ph.company_id and p.id = ph.project_id
        where ph.company_id = $1 and p.deleted_at is null${noSample(excludeSample(req))}`,
      [actor.companyId],
    );
    const photosOf = new Map<string, PhotoStamps[]>();
    for (const ph of photoRows.rows) {
      const list = photosOf.get(ph.project_id) ?? [];
      list.push({ capturedAt: ph.captured_at, durableAt: ph.durable_at });
      photosOf.set(ph.project_id, list);
    }
    const out = rows.map((r) => ({
      jobId: r.id,
      jobNumber: formatJobNumber(r.job_number),
      firstContact: businessTimer(r.received, r.contact, between),
      arrivalToApproval: wallClockTimer(r.arrived, r.approved),
      sectionsToApproval: wallClockTimer(r.sections, r.approved),
      approvalToSent: wallClockTimer(r.approved, r.sent),
      approvalToSigned: wallClockTimer(r.approved, r.signed),
      captureToDurable: captureToDurable(photosOf.get(r.id) ?? []),
    }));
    return {
      body: {
        rows: out,
        medians: {
          firstContact: medianOfTimers(out.map((o) => o.firstContact)),
          arrivalToApproval: medianOfTimers(out.map((o) => o.arrivalToApproval)),
          sectionsToApproval: medianOfTimers(out.map((o) => o.sectionsToApproval)),
          approvalToSent: medianOfTimers(out.map((o) => o.approvalToSent)),
          approvalToSigned: medianOfTimers(out.map((o) => o.approvalToSigned)),
        },
      },
    };
  }));

  // A48a part 3: draft against measured roof area, per job and per roof. Internal: draft and inferred values never reach a customer document.
  api.get("/quality/draft-vs-measured", route("measurement.read", async (req, actor, c) => {
    const { rows } = await c.query<{
      project_id: string; job_number: number; section_id: string | null; name: string | null; excluded: boolean | null;
      draft_area: string | null; draft_inferred: boolean | null; draft_pitch: string | null; measured_area: string | null; measured_entered: boolean | null;
    }>(
      `select p.id as project_id, p.job_number, rs.id as section_id, rs.name, rs.excluded_from_scope as excluded,
              (select d.value::text from section_draft_value d where d.company_id = $1 and d.section_id = rs.id and d.kind = 'roof_area'
                  order by d.produced_at desc, d.created_at desc, d.id desc limit 1) as draft_area,
              (select d.label = 'inferred' from section_draft_value d where d.company_id = $1 and d.section_id = rs.id and d.kind = 'roof_area'
                  order by d.produced_at desc, d.created_at desc, d.id desc limit 1) as draft_inferred,
              (select d.value::text from section_draft_value d where d.company_id = $1 and d.section_id = rs.id and d.kind = 'pitch'
                  order by d.produced_at desc, d.created_at desc, d.id desc limit 1) as draft_pitch,
              (select sum(m.value)::text from measurement m where m.company_id = $1 and m.section_id = rs.id and m.kind = 'roof_area' and not m.retracted
                  and not exists (select 1 from measurement n where n.company_id = $1 and n.supersedes_id = m.id)) as measured_area,
              (select bool_or(m.label = 'entered') from measurement m where m.company_id = $1 and m.section_id = rs.id and m.kind = 'roof_area' and not m.retracted
                  and not exists (select 1 from measurement n where n.company_id = $1 and n.supersedes_id = m.id)) as measured_entered
         from project p
         left join structure st on st.company_id = p.company_id and st.property_id = p.property_id
         left join roof_section rs on rs.company_id = st.company_id and rs.structure_id = st.id
        where p.company_id = $1 and p.deleted_at is null${noSample(excludeSample(req))}
        order by p.job_number, st.created_at, st.id, rs.created_at, rs.id`,
      [actor.companyId],
    );
    const studio = await c.query<{ project_id: string; roof_area: string | null; label: string | null; imported_at: Date }>(
      `select distinct on (i.project_id) i.project_id, l.value::text as roof_area, l.label::text as label, i.imported_at
         from studio_import i left join studio_import_line l on l.company_id = i.company_id and l.import_id = i.id and l.kind = 'roof_area'
        where i.company_id = $1 order by i.project_id, i.imported_at desc, i.id`,
      [actor.companyId],
    );
    const studioOf = new Map(studio.rows.map((s) => [s.project_id, { roofAreaSqFt: s.roof_area, label: s.roof_area === null ? null : s.label, importedAt: s.imported_at }]));
    // numeric(12,2) text always has two decimals
    const sumOf = (xs: Array<string | null>): string | null => {
      if (xs.length === 0 || xs.some((x) => x === null)) return null;
      const t = xs.reduce((a, x) => a + BigInt(x!.replace(".", "")), 0n);
      return `${t / 100n}.${(t % 100n).toString().padStart(2, "0")}`;
    };
    const jobs = new Map<string, { jobId: string; jobNumber: string; roofs: Array<Record<string, unknown> & { d: string | null; m: string | null; dl: string | null; ml: string | null; scoped: boolean }> }>();
    for (const r of rows) {
      const j = jobs.get(r.project_id) ?? { jobId: r.project_id, jobNumber: formatJobNumber(r.job_number), roofs: [] };
      jobs.set(r.project_id, j);
      if (r.section_id === null) continue;
      j.roofs.push({
        sectionId: r.section_id,
        name: r.name,
        excluded: r.excluded,
        draft: { roofAreaSqFt: r.draft_area, label: r.draft_area === null ? null : r.draft_inferred ? "inferred" : "draft", pitch: r.draft_pitch },
        measured: { roofAreaSqFt: r.measured_area, label: r.measured_area === null ? null : r.measured_entered ? "entered" : "measured" },
        ...areaDifference(r.draft_area, r.measured_area),
        d: r.draft_area, m: r.measured_area, dl: r.draft_area === null ? null : r.draft_inferred ? "inferred" : "draft", ml: r.measured_area === null ? null : r.measured_entered ? "entered" : "measured",
        scoped: !r.excluded,
      });
    }
    const body = [...jobs.values()].map((j) => {
      const inScope = j.roofs.filter((r) => r.scoped);
      const draft = sumOf(inScope.map((r) => r.d));
      const measured = sumOf(inScope.map((r) => r.m));
      const label = (key: "dl" | "ml", weak: string, strong: string) => (draft === null && key === "dl") || (measured === null && key === "ml") ? null : inScope.some((r) => r[key] === weak) ? weak : strong;
      return {
        jobId: j.jobId,
        jobNumber: j.jobNumber,
        draft: { roofAreaSqFt: draft, label: label("dl", "inferred", "draft") },
        measured: { roofAreaSqFt: measured, label: label("ml", "entered", "measured") },
        ...areaDifference(draft, measured),
        roofs: j.roofs.map(({ d, m, dl, ml, scoped, ...roof }) => roof),
        studio: studioOf.get(j.jobId) ?? null,
      };
    });
    return { body: { jobs: body } };
  }));
}
