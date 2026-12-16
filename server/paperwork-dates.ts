import { formatJobNumber, type IsoDay, known, type PaymentSettings, refundObligation, unknown } from "@rooftec/domain";
import type express from "express";

import { type Action } from "./authorize";
import { type Handler } from "./http";
import { lienView } from "./lien";
import { loadLedgerIfKnown } from "./payment-ledger";
import { unappliedInbound } from "./payment-inbound";
import type { ResolvedRulesPack } from "./rules-pack";
import { companyToday } from "./tools/common";
import { deadlineClockRows } from "./tools/calendar";

/**
 * The Dashboard's Paperwork dates card (A26): GET /api/home/paperwork. Across the jobs the viewer may see, the legal and money dates still running,
 * soonest first. It computes no date: the SD, FTC, hold and refund dates are the stored deadline_clock rows (the one query behind the Calendar's chips,
 * deadlineClockRows), the lien deadline is lienView's, and valid-until is the quote version's own column. No amount leaves this route.
 *
 * Gate: project.read, like every /home route and the Calendar's chips and the job Overview's clock line (Owner, Admin, Project manager, Sales and the
 * General contractor; never Crew). Every job is visible to those roles (a deleted job to none here), so no job is left out by scope; no key here is
 * an amount key (job-scope.ts), so nothing is stripped.
 *
 * Readings (2026-12-10):
 *   - "Running" is not yet passed, in the database's time and the company's zone: an instant (SD, hold) is ahead of now(); a day (FTC, lien, valid-until)
 *     is today or later. A hold released by hand is done. A cancelled agreement's SD, FTC and hold are not running (the Overview says the same); its refund is.
 *   - A refund stays listed, past its day, until it is settled: refundObligation's amount owed is known to be zero (everything collected was refunded, or
 *     nothing was collected). While the amount owed is unknown, or more than zero, it stays.
 *   - An unknown date is a row with its reason, never left out: an unknown FTC, an unset hold (CLK-6), an unknown lien deadline, a version approved with no hold days (CLK-10).
 *   - The lien deadline is provisional (counsel has not signed it) and is read for the open jobs' executed agreements only; a quote's valid-until for approved,
 *     unsuperseded first (root) versions of open jobs; a change order's own validity is not on this card.
 *   - dueDay is the clock's own local day (the agreement's zone, as the Calendar chip's day), dueAt the stored instant when there is one.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export type PaperworkKind = "sd_signing" | "ftc" | "hold" | "refund" | "lien" | "valid_until";

export interface PaperworkRow {
  kind: PaperworkKind;
  jobId: string;
  jobNumber: string;
  label: string;
  dueAt: string | null;
  dueDay: string | null;
  unknownReason?: string;
  provisional?: true;
  href: string;
}
export interface PaperworkBody { rows: PaperworkRow[] }

const LABELS: Record<PaperworkKind, string> = {
  sd_signing: "SD signing window ends",
  ftc: "FTC cancellation window ends",
  hold: "Order hold releases",
  refund: "Refund due",
  lien: "Lien deadline (provisional)",
  valid_until: "Quote valid until",
};
const ORDER: PaperworkKind[] = ["sd_signing", "ftc", "hold", "refund", "lien", "valid_until"];

export function registerPaperworkRoutes(api: express.Router, route: Route, deps: { rulesPack: ResolvedRulesPack; settings: PaymentSettings }): void {
  api.get("/home/paperwork", route("project.read", async (_req, _actor, c) => {
    const today = await companyToday(c);
    const rows: PaperworkRow[] = [];
    const add = (kind: PaperworkKind, jobId: string, jobNumber: number, over: { dueAt?: string | null; dueDay?: string | null; unknownReason?: string | null }) => {
      const href = kind === "refund" || kind === "lien" ? `/projects/${jobId}/payments` : kind === "valid_until" ? `/projects/${jobId}/quote` : `/projects/${jobId}/agreement`;
      const row: PaperworkRow = { kind, jobId, jobNumber: formatJobNumber(jobNumber), label: LABELS[kind], dueAt: over.dueAt ?? null, dueDay: over.dueDay ?? null, href };
      if (over.unknownReason) row.unknownReason = over.unknownReason;
      if (kind === "lien") row.provisional = true;
      rows.push(row);
    };

    // The stored clocks: SD, FTC, hold and refund.
    for (const k of await deadlineClockRows(c)) {
      const kind = k.kind as PaperworkKind;
      if (!ORDER.includes(kind) || kind === "lien" || kind === "valid_until") continue;
      if (kind === "refund") {
        if (k.agreement_state !== "cancelled") continue;
        if (await refundSettled(c, k.agreement_id, k.day)) continue;
        add(kind, k.project_id, k.job_number, k.day === null ? { unknownReason: k.unknown_reason ?? "unknown" } : { dueDay: k.day });
        continue;
      }
      if (k.agreement_state !== "executed") continue;
      if (kind === "hold" && k.hold_released) continue;
      if (k.day === null) {
        add(kind, k.project_id, k.job_number, { unknownReason: k.unknown_reason ?? "unknown" });
        continue;
      }
      // An instant ahead of now(), or (the FTC row, which ends at a local midnight) its local day today or later.
      const running = kind === "ftc" ? k.day_ahead === true : k.due_ahead === true;
      if (running) add(kind, k.project_id, k.job_number, { dueAt: k.due_iso, dueDay: k.day });
    }

    // The lien deadline, provisional, on each open job's executed agreement.
    const executed = await c.query<{ id: string; project_id: string; job_number: number }>(
      `select distinct on (a.project_id) a.id, a.project_id, p.job_number
         from agreement a join project p on p.company_id = a.company_id and p.id = a.project_id
        where a.state = 'executed' and p.deleted_at is null and p.status = 'open' and not p.sample
        order by a.project_id, a.executed_at desc nulls last, a.created_at desc`,
    );
    for (const a of executed.rows) {
      const l = await lienView(c, a.id, { days: deps.settings.lienDays, coversThrough: deps.rulesPack.pack.holidays.coversThrough });
      if (!l.lienDeadline.known) add("lien", a.project_id, a.job_number, { unknownReason: l.lienDeadline.reason });
      else if (l.lienDeadline.value >= today) add("lien", a.project_id, a.job_number, { dueDay: l.lienDeadline.value });
    }

    // A quote's valid-until: approved, first-quote (not a change order), not replaced by a newer version.
    // A quote's last day is a day of the job's zone (project_time_zone: its area's, else the company's; A60e), so "today" here is that job's.
    const quotes = await c.query<{ project_id: string; job_number: number; valid_until: string | null; job_today: string }>(
      `select v.project_id, p.job_number, to_char(v.valid_until, 'YYYY-MM-DD') as valid_until,
              to_char((now() at time zone project_time_zone(v.company_id, v.project_id))::date, 'YYYY-MM-DD') as job_today
         from estimate_version v join project p on p.company_id = v.company_id and p.id = v.project_id
        where v.state = 'approved' and v.amends_id is null and p.deleted_at is null and p.status = 'open' and not p.sample
          and not version_is_superseded(v.company_id, v.id)`,
    );
    for (const q of quotes.rows) {
      if (q.valid_until === null) add("valid_until", q.project_id, q.job_number, { unknownReason: "unset (CLK-10)" });
      else if (q.valid_until >= q.job_today) add("valid_until", q.project_id, q.job_number, { dueDay: q.valid_until });
    }

    // Soonest first by the local day; an unknown date after every dated one, in job order. Ties: the stored instant, then the kind.
    const rank = (r: PaperworkRow) => ORDER.indexOf(r.kind);
    rows.sort((x, y) =>
      (x.dueDay === null ? 1 : 0) - (y.dueDay === null ? 1 : 0) ||
      (x.dueDay ?? "").localeCompare(y.dueDay ?? "") ||
      (x.dueAt ?? "").localeCompare(y.dueAt ?? "") ||
      rank(x) - rank(y) ||
      x.jobNumber.localeCompare(y.jobNumber, "en", { numeric: true }) ||
      x.jobId.localeCompare(y.jobId),
    );
    return { body: { rows } satisfies PaperworkBody };
  }));
}

/** A cancelled agreement's refund is settled when the amount owed is known to be nothing: the ledger holds no money to give back and none unresolved. */
async function refundSettled(c: Parameters<typeof loadLedgerIfKnown>[0], agreementId: string, dueDay: string | null): Promise<boolean> {
  const { rows } = await c.query<{ id: string; version_id: string; state: "cancelled" | "executed" }>("select id, version_id, state::text as state from agreement where id = $1", [agreementId]);
  const a = rows[0];
  if (!a) return false;
  const facts = await loadLedgerIfKnown(c, a);
  if (facts === null) return false; // contract total unknown: what is owed is unknown, so the refund is not known to be settled
  const inbound = await unappliedInbound(c, a.id);
  const owed = refundObligation({
    state: a.state,
    collected: facts.summary.collected,
    refunded: facts.summary.refunded,
    refundDueBy: dueDay === null ? unknown("refund due day not recorded") : known(dueDay as IsoDay),
    unappliedSettled: inbound.some((r) => r.conflictsWith === null && r.mode === "manual" && r.kind === "settled"),
    pending: facts.summary.pending,
    heldByMortgagee: facts.summary.heldByMortgagee,
  }).owed;
  return owed.known && owed.value === 0n;
}
