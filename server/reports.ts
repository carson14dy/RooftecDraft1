import { countByAge, formatJobNumber, type InstallmentKind, jobReceivable, type Maybe } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action } from "./authorize";
import { type Handler } from "./http";
import { loadLedger } from "./payment-ledger";
import { revenueTotalsOn } from "./visibility";

/**
 * A48a R1, the money reports (plan A48a; W8): receivables by job and unpaid invoices by age. Both need `payment.read` (Owner or Admin).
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
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

interface InvoicedAgreement { agreementId: string; versionId: string; projectId: string; jobNumber: number; invoices: Array<{ kind: InstallmentKind; ageDays: number }> }

/** Executed agreements with an invoice, on jobs that are not deleted. */
async function invoicedAgreements(c: pg.PoolClient): Promise<InvoicedAgreement[]> {
  const { rows } = await c.query<{ agreement_id: string; version_id: string; project_id: string; job_number: number; kind: InstallmentKind; age_days: number }>(
    `select a.id as agreement_id, a.version_id, p.id as project_id, p.job_number, d.installment_kind as kind,
            ((now() at time zone a.time_zone)::date - (d.created_at at time zone a.time_zone)::date)::int as age_days
       from payment_document d
       join agreement a on a.company_id = d.company_id and a.id = d.agreement_id
       join project p on p.company_id = a.company_id and p.id = a.project_id
      where d.kind = 'invoice' and a.state = 'executed' and p.deleted_at is null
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

const cents = (m: Maybe<bigint>): { known: boolean; cents: string | null; reason?: string } => (m.known ? { known: true, cents: m.value.toString() } : { known: false, cents: null, reason: m.reason });

async function receivables(c: pg.PoolClient) {
  const jobs = [];
  let sum: Maybe<bigint> = { known: true, value: 0n };
  for (const a of await invoicedAgreements(c)) {
    const facts = await loadLedger(c, { id: a.agreementId, version_id: a.versionId });
    const r = jobReceivable(facts.summary, a.invoices.map((i) => i.kind));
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

export function registerReportRoutes(api: express.Router, route: Route): void {
  // Per-job rows are Owner/Admin's by payment.read. The company sum is added only when the revenue switch is on for the actor.
  api.get("/receivables/by-job", route("payment.read", async (_req, actor, c) => {
    const { jobs, sum } = await receivables(c);
    const body: Record<string, unknown> = { jobs };
    if (await revenueTotalsOn(c, actor.role)) body.outstandingTotal = cents(sum);
    return { body };
  }));

  api.get("/receivables/unpaid-by-age", route("payment.read", async (_req, _actor, c) => {
    const ages: number[] = [];
    for (const a of await invoicedAgreements(c)) {
      const facts = await loadLedger(c, { id: a.agreementId, version_id: a.versionId });
      const r = jobReceivable(facts.summary, a.invoices.map((i) => i.kind));
      for (const inv of a.invoices) {
        const bal = r.installments.find((i) => i.kind === inv.kind)!.balance;
        if (!bal.known || bal.value > 0n) ages.push(inv.ageDays);
      }
    }
    return { body: { buckets: countByAge(ages) } };
  }));
}
