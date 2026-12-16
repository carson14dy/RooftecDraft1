import {
  type Cents,
  closeoutAdjustment,
  COMMISSION_COSTS_UNKNOWN,
  type CommissionKind,
  type CommissionState,
  commissionAmount,
  COSTS_INCOMPLETE,
  formatDollars,
  HUNDRED_PERCENT,
  type LeadType,
  LEAD_TYPES,
  type Maybe,
  netLines,
  type Percent,
  type ProfitSource,
  APPROVE_UNKNOWN,
  approveRefusal,
  BASE_RATES_START_DAY,
  payoutRefusal,
  percent,
  type RateRow,
  rateFor,
  RATES_NOT_SET,
  rateStartAllowed,
  reversalAmount,
  known,
  unknown,
} from "@rooftec/domain";
import { CONSTANTS } from "@rooftec/domain/server";
import type express from "express";
import type pg from "pg";

import { memberNames } from "./agreements";
import { type Action, type Actor, can, HttpError } from "./authorize";
import { type Handler, idParam, oneOf, text } from "./http";
import { loadJobProfit } from "./materials";
import { getProjectRef } from "./measurements";
import { requireAcknowledged } from "./warnings";

// A15b (plan 1.4h, rows W35 to W54; COM-1 to COM-7): the commission record. A line is made when a payment clears (a settled ledger
// entry, recorded by the Owner or an Admin); a pending, held or failed payment makes none. A refund or return makes a reversing line,
// and closing the job makes one adjustment line from the actual costs. No line is edited or deleted; the one thing that moves is its
// state. Commission is paid out of profit: it is in no cost total and on no customer document, and no company total is made here (a sum
// over several people obeys Show revenue totals, A16a). The app keeps the record only: no payroll, no money sent.

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const PERCENT_TEXT = /^\d{1,3}(\.\d{1,4})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// ---------- reading the facts ----------

/**
 * One writer per job over its commission lines: the payment path locks the agreement and closing locks the closeout, so neither waits for
 * the other; this lock is taken first by the sync, the closeout and the refresh (xact-scoped, so taking it twice in one transaction is free).
 */
async function lockCommission(c: pg.PoolClient, projectId: string): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended('commission:' || $1::uuid::text, 0))", [projectId]);
}

/** COM-3 and COM-4 from the constants page: the pair every job starts with, until the Owner or an Admin enters a later one. */
export const BASE_RATES = { companyLead: percent(CONSTANTS["COM-3"]), foundByRep: percent(CONSTANTS["COM-4"]) } as const;
const pairView = (r: { companyLead: Percent; foundByRep: Percent }) => ({ companyLead: pctText(r.companyLead), foundByRep: pctText(r.foundByRep) });

export async function loadRates(c: pg.PoolClient): Promise<RateRow[]> {
  const { rows } = await c.query<{ company_lead_pct: string; found_by_pct: string; start_day: string }>(
    "select company_lead_pct::text, found_by_pct::text, to_char(start_day, 'YYYY-MM-DD') as start_day from commission_rate order by start_day",
  );
  return rows.map((r) => ({ startDay: r.start_day, companyLead: BigInt(r.company_lead_pct), foundByRep: BigInt(r.found_by_pct) }));
}

export async function leadTypeOf(c: pg.PoolClient, projectId: string): Promise<LeadType> {
  const { rows } = await c.query<{ lead_type: LeadType }>("select lead_type from project_lead_type where project_id = $1 order by seq desc limit 1", [projectId]);
  return rows[0]?.lead_type ?? "company";
}

/** The company's local day the job's agreement was executed: the rates in force that day are the job's (W51). */
async function executedDay(c: pg.PoolClient, projectId: string): Promise<string | null> {
  const { rows } = await c.query<{ day: string }>(
    `select to_char((a.executed_at at time zone co.time_zone)::date, 'YYYY-MM-DD') as day
       from agreement a join company co on co.id = a.company_id
      where a.project_id = $1 and a.state = 'executed' order by a.executed_at desc nulls last limit 1`,
    [projectId],
  );
  return rows[0]?.day ?? null;
}

async function isClosed(c: pg.PoolClient, projectId: string): Promise<boolean> {
  return ((await c.query("select 1 from completion_record where project_id = $1 and kind = 'closed' limit 1", [projectId])).rowCount ?? 0) > 0;
}

interface EventRow {
  id: string;
  kind: string;
  amount_cents: string;
  relates_to_id: string | null;
  occurred_on: string;
  capability_mode: string;
}
interface LineRow {
  id: string;
  seq: string;
  project_id: string;
  person_id: string;
  kind: CommissionKind;
  payment_event_id: string | null;
  reverses_line_id: string | null;
  lead_type: LeadType;
  rate_pct: string | null;
  payment_cents: string | null;
  contract_cents: string | null;
  profit_cents: string | null;
  profit_source: ProfitSource;
  amount_cents: string | null;
  unknown_reason: string | null;
  cleared_on: string | null;
  state: CommissionState;
  created_at: Date;
  approved_by: string | null;
  approved_at: Date | null;
  paid_out_by: string | null;
  paid_out_at: Date | null;
  installment: string | null;
}

const LINE_COLS = `l.id, l.seq::text, l.project_id, l.person_id, l.kind, l.payment_event_id, l.reverses_line_id, l.lead_type, l.rate_pct::text, l.payment_cents::text,
  l.contract_cents::text, l.profit_cents::text, l.profit_source, l.amount_cents::text, l.unknown_reason, to_char(l.cleared_on, 'YYYY-MM-DD') as cleared_on, l.state,
  l.created_at, l.approved_by, l.approved_at, l.paid_out_by, l.paid_out_at,
  case when l.payment_event_id is null then null else payment_event_installment(l.company_id, l.payment_event_id)::text end as installment`;

const amountOf = (l: Pick<LineRow, "amount_cents" | "unknown_reason">): Maybe<Cents> =>
  l.amount_cents !== null ? known(BigInt(l.amount_cents)) : unknown(l.unknown_reason ?? COSTS_INCOMPLETE);

// ---------- making lines ----------

interface Basis {
  soldBy: string;
  leadType: LeadType;
  rate: Maybe<Percent>;
  contract: Maybe<Cents>;
  profit: Maybe<Cents>;
  source: ProfitSource;
}

async function basisOf(c: pg.PoolClient, projectId: string): Promise<Basis | null> {
  const p = (await c.query<{ sold_by: string | null; sample: boolean }>("select sold_by, sample from project where id = $1", [projectId])).rows[0];
  if (p?.sample) return null; // a sample job (a practice signature, migration 313) earns no commission and is never in a person's running balance
  if (!p?.sold_by) return null; // one seller per job: a job nobody sold earns no commission
  const leadType = await leadTypeOf(c, projectId);
  const rate = rateFor(leadType, await loadRates(c), await executedDay(c, projectId), BASE_RATES);
  const { contract, profit } = await loadJobProfit(c, projectId);
  return { soldBy: p.sold_by, leadType, rate, contract, profit, source: (await isClosed(c, projectId)) ? "actual_costs" : "estimate" };
}

async function insertLine(
  c: pg.PoolClient,
  projectId: string,
  b: Basis,
  l: { kind: CommissionKind; paymentEventId: string | null; reversesLineId: string | null; paymentCents: Cents | null; amount: Maybe<Cents>; clearedOn: string | null; leadType?: LeadType; rate?: Maybe<Percent>; contract?: Maybe<Cents>; profit?: Maybe<Cents>; source?: ProfitSource; personId?: string },
): Promise<string> {
  const contract = l.contract ?? b.contract;
  const profit = l.profit ?? b.profit;
  const rate = l.rate ?? b.rate;
  const { rows } = await c.query<{ id: string }>(
    `insert into commission_line (company_id, project_id, person_id, kind, payment_event_id, reverses_line_id, lead_type, rate_pct, payment_cents, contract_cents,
                                  profit_cents, profit_source, amount_cents, unknown_reason, cleared_on, created_by)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7::bigint, $8::bigint, $9::bigint, $10::bigint, $11, $12::bigint, $13, $14::date, app_user_id()) returning id`,
    [
      projectId,
      l.personId ?? b.soldBy,
      l.kind,
      l.paymentEventId,
      l.reversesLineId,
      l.leadType ?? b.leadType,
      rate.known ? rate.value.toString() : null,
      l.paymentCents === null ? null : l.paymentCents.toString(),
      contract.known && contract.value > 0n ? contract.value.toString() : null,
      profit.known ? profit.value.toString() : null,
      l.source ?? b.source,
      l.amount.known ? l.amount.value.toString() : null,
      l.amount.known ? null : l.amount.reason,
      l.clearedOn,
    ],
  );
  return rows[0]!.id;
}

/**
 * Make the lines a job's cleared payments are owed, once each. Only a settled, manual ledger entry earns (COM-2): pending, held, failed,
 * released and simulated entries make nothing. A refund or a return makes one reversing line tied to the line it reverses; it reverses
 * nothing when the payment made no line. Running it again makes nothing new. Called inside the transaction that applies a payment (the
 * Owner's or an Admin's), when a job closes, and by "refresh". Returns the lines it made.
 */
/** The `seq` of a line made in this pass: after every line already stored. */
const LATER = "99999999999999999999";

export async function syncCommission(c: pg.PoolClient, projectId: string): Promise<string[]> {
  await lockCommission(c, projectId);
  const b = await basisOf(c, projectId);
  if (b === null) return [];
  const events = (
    await c.query<EventRow>(
      "select id, kind, amount_cents::text, relates_to_id, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, capability_mode from payment_event where project_id = $1 order by recorded_at, id",
      [projectId],
    )
  ).rows;
  const byId = new Map(events.map((e) => [e.id, e]));
  const lines = (await c.query<{ id: string; payment_event_id: string; kind: string; amount_cents: string | null; unknown_reason: string | null; seq: string }>(
    "select id, payment_event_id, kind, amount_cents::text, unknown_reason, seq::text from commission_line where project_id = $1 and payment_event_id is not null",
    [projectId],
  )).rows;
  const lineOfEvent = new Map(lines.map((l) => [l.payment_event_id, l]));
  const made: string[] = [];
  // Payments first (so a refund in the same pass finds its line), then reversals.
  for (const e of events.filter((x) => x.kind === "settled" && x.capability_mode === "manual")) {
    if (lineOfEvent.has(e.id)) continue;
    const payment = BigInt(e.amount_cents);
    const amount = commissionAmount({ payment, contract: b.contract, profit: b.profit, rate: b.rate });
    const id = await insertLine(c, projectId, b, { kind: "payment", paymentEventId: e.id, reversesLineId: null, paymentCents: payment, amount, clearedOn: e.occurred_on });
    lineOfEvent.set(e.id, { id, seq: LATER, payment_event_id: e.id, kind: "payment", amount_cents: amount.known ? amount.value.toString() : null, unknown_reason: amount.known ? null : amount.reason });
    made.push(id);
  }
  // Reversals, in the order the refunds were recorded. A part refund reverses round(original x refunded to date / payment) less what was
  // reversed before, so two half refunds reverse the whole line and never a cent more (round 1, item 4). A job already closed, with its
  // adjustment made, is reversed on the actual-cost basis (payment x profit / contract x rate), because the adjustment counted the full
  // cleared amount on that basis (item 3).
  // The adjustment line carries the basis the job was settled on: a payment cleared before it is reversed on that basis (its lead type, rate,
  // contract and profit), not on today's, so a later lead-type change or later cost never makes a reversal larger or smaller than what the
  // adjustment credited. A payment cleared after it is reversed on its own line (the proportion of its original), which was made on actual costs.
  const adjustment = (await c.query<{ seq: string; lead_type: LeadType; rate_pct: string | null; contract_cents: string | null; profit_cents: string | null }>(
    "select seq::text, lead_type, rate_pct::text, contract_cents::text, profit_cents::text from commission_line where project_id = $1 and kind = 'closeout_adjustment'", [projectId])).rows[0] ?? null;
  const adjustmentSeq = adjustment ? BigInt(adjustment.seq) : null;
  const adjBasis = adjustment
    ? {
        leadType: adjustment.lead_type,
        rate: adjustment.rate_pct === null ? unknown(RATES_NOT_SET) : known(BigInt(adjustment.rate_pct)),
        contract: adjustment.contract_cents === null ? unknown("contract") : known(BigInt(adjustment.contract_cents)),
        profit: adjustment.profit_cents === null ? unknown(COSTS_INCOMPLETE) : known(BigInt(adjustment.profit_cents)),
      }
    : null;
  /** Whether a payment's line came before the adjustment, so the adjustment counted its money. */
  const inAdjustment = (lineSeq: string): boolean => adjustmentSeq !== null && BigInt(lineSeq) < adjustmentSeq;
  const rootOf = (e: EventRow): EventRow | undefined => {
    let r: EventRow | undefined = e;
    for (let hops = 0; r && r.kind !== "settled" && hops < 6; hops += 1) r = r.relates_to_id ? byId.get(r.relates_to_id) : undefined;
    return r && r.kind === "settled" ? r : undefined;
  };
  const toDate = new Map<string, { refunded: bigint; reversed: bigint; refundedActual: bigint; reversedActual: bigint }>();
  const reversalLines = (await c.query<{ payment_event_id: string; amount_cents: string | null; seq: string }>(
    "select payment_event_id, amount_cents::text, seq::text from commission_line where project_id = $1 and kind = 'reversal'", [projectId])).rows;
  const reversalOfEvent = new Map(reversalLines.map((l) => [l.payment_event_id, l]));
  for (const e of events.filter((x) => (x.kind === "refund" || x.kind === "reversal") && x.capability_mode === "manual")) {
    const root = rootOf(e);
    const original = root ? lineOfEvent.get(root.id) : undefined;
    if (!root || !original) continue;
    const acc = toDate.get(root.id) ?? { refunded: 0n, reversed: 0n, refundedActual: 0n, reversedActual: 0n };
    toDate.set(root.id, acc);
    const refunded = BigInt(e.amount_cents);
    const had = reversalOfEvent.get(e.id);
    if (had) {
      acc.refunded += refunded;
      if (had.amount_cents !== null) acc.reversed += -BigInt(had.amount_cents);
      // Only a reversal made after the adjustment was sized on the actual-cost basis: an earlier one (made while the costs were unknown, or on the
      // estimate) is inside what the adjustment counted already.
      if (adjustmentSeq !== null && BigInt(had.seq) > adjustmentSeq && inAdjustment(original.seq)) {
        acc.refundedActual += refunded;
        if (had.amount_cents !== null) acc.reversedActual += -BigInt(had.amount_cents);
      }
      continue;
    }
    const orig = (await c.query<LineRow>(`select ${LINE_COLS} from commission_line l where l.id = $1`, [original.id])).rows[0]!;
    acc.refunded += refunded;
    const payment = BigInt(root.amount_cents);
    let amount = reversalAmount({ original: amountOf(orig), paymentCents: payment, refundedToDateCents: acc.refunded, earlierReversedCents: acc.reversed });
    let basis: Partial<Parameters<typeof insertLine>[3]> = {
      leadType: orig.lead_type,
      rate: orig.rate_pct === null ? unknown("rate") : known(BigInt(orig.rate_pct)),
      contract: orig.contract_cents === null ? unknown("contract") : known(BigInt(orig.contract_cents)),
      profit: orig.profit_cents === null ? unknown(COSTS_INCOMPLETE) : known(BigInt(orig.profit_cents)),
      source: orig.profit_source,
    };
    if (adjBasis && inAdjustment(orig.seq)) {
      acc.refundedActual += refunded;
      const actualTotal = commissionAmount({ payment: acc.refundedActual > payment ? payment : acc.refundedActual, contract: adjBasis.contract, profit: adjBasis.profit, rate: adjBasis.rate });
      if (actualTotal.known) {
        // never more than the adjustment credited for this payment's money, so the rep is never charged
        amount = known(-(actualTotal.value > acc.reversedActual ? actualTotal.value - acc.reversedActual : 0n));
        basis = { ...adjBasis, source: "actual_costs" };
        acc.reversedActual += -amount.value;
      }
    }
    const id = await insertLine(c, projectId, b, { kind: "reversal", paymentEventId: e.id, reversesLineId: orig.id, paymentCents: refunded, amount, clearedOn: e.occurred_on, personId: orig.person_id, ...basis });
    if (amount.known) acc.reversed += -amount.value;
    lineOfEvent.set(e.id, { id, seq: LATER, payment_event_id: e.id, kind: "reversal", amount_cents: amount.known ? amount.value.toString() : null, unknown_reason: amount.known ? null : amount.reason });
    made.push(id);
  }
  return made;
}

/** Runs syncCommission behind a savepoint: a failure here never blocks the payment or the closing it rode in on; "refresh" retries it. */
export async function syncCommissionSafely(c: pg.PoolClient, projectId: string): Promise<string[]> {
  await c.query("savepoint commission_sync");
  try {
    const made = await syncCommission(c, projectId);
    await c.query("release savepoint commission_sync");
    return made;
  } catch (error) {
    await c.query("rollback to savepoint commission_sync");
    console.error(`commission sync failed for project ${projectId}; refresh will retry it: ${(error as Error).message}`);
    return [];
  }
}

export interface CloseoutResult {
  made: string | null;
  /** Why no adjustment line was made, in the Owner's words. */
  held: string | null;
}

/**
 * W52 (COM-5): at closeout, one adjustment line makes the job's total equal the commission worked out from its actual costs. It waits
 * while its amount is unknown (the actual costs are not complete, a rate is unset or the contract is not known: an adjustment is never
 * made up), and a job whose lines already match makes none. A negative adjustment is a line like any other; it is netted against the rep's next commission and no past line changes.
 */
export async function closeoutCommission(c: pg.PoolClient, projectId: string): Promise<CloseoutResult> {
  await lockCommission(c, projectId);
  if (!(await isClosed(c, projectId))) return { made: null, held: "The job is not closed." };
  await syncCommission(c, projectId);
  const b = await basisOf(c, projectId);
  if (b === null) {
    const sample = (await c.query<{ sample: boolean }>("select sample from project where id = $1", [projectId])).rows[0]?.sample === true;
    return { made: null, held: sample ? "A sample job earns no commission." : "No seller is named on this job." };
  }
  if ((await c.query("select 1 from commission_line where project_id = $1 and kind = 'closeout_adjustment'", [projectId])).rowCount) return { made: null, held: null };
  const net = (await c.query<{ n: string }>(
    `select coalesce(sum(case kind when 'settled' then amount_cents else -amount_cents end), 0)::text as n
       from payment_event where project_id = $1 and capability_mode = 'manual' and kind in ('settled', 'refund', 'reversal')`,
    [projectId],
  )).rows[0]!.n;
  const existing = (await c.query<Pick<LineRow, "amount_cents" | "unknown_reason">>("select amount_cents::text, unknown_reason from commission_line where project_id = $1", [projectId])).rows.map(amountOf);
  const amount = closeoutAdjustment({ netClearedCents: BigInt(net), contract: b.contract, profit: b.profit, rate: b.rate, existing });
  // Never an unknown adjustment: the one-per-job rule would keep the real one out for good. Unknown costs, rates or contract hold it back.
  if (!amount.known) return { made: null, held: amount.reason === COSTS_INCOMPLETE ? COMMISSION_COSTS_UNKNOWN : `unknown: ${amount.reason}` };
  if (amount.value === 0n) return { made: null, held: null };
  const id = await insertLine(c, projectId, b, { kind: "closeout_adjustment", paymentEventId: null, reversesLineId: null, paymentCents: null, amount, clearedOn: null });
  return { made: id, held: null };
}

// ---------- the answers ----------

const dollarsOf = (cents: string | null): string | null => (cents === null ? null : formatDollars(BigInt(cents)));
const amountView = (a: Maybe<Cents>) => (a.known ? { known: true as const, dollars: formatDollars(a.value) } : { known: false as const, reason: a.reason, text: `unknown: ${a.reason}` });
/** 120000 is "12", 125000 is "12.5": a percent held to 4 decimals, written plainly. */
const pctText = (n: bigint): string => {
  const f = (n % 10000n).toString().padStart(4, "0").replace(/0+$/, "");
  return f ? `${n / 10000n}.${f}` : `${n / 10000n}`;
};
const rateText = (pct: string | null) => (pct === null ? null : pctText(BigInt(pct)));

/** Every line of one person, in the order made, with the netting worked out on read (no past line changes). */
function withNetting(rows: LineRow[]) {
  const { rows: net, carry } = netLines(rows.map((r) => ({ id: r.id, amount: amountOf(r) })));
  return { net: new Map(net.map((n) => [n.id, n])), carry };
}

/** What Sales read: the installment, the lead type and rate, the amount and the state. No profit, cost, received amount or clearing day. */
function salesView(l: LineRow, net: ReturnType<typeof withNetting>["net"]) {
  const n = net.get(l.id)!;
  return {
    id: l.id,
    projectId: l.project_id,
    kind: l.kind,
    installment: l.installment,
    leadType: l.lead_type,
    rate: rateText(l.rate_pct),
    amount: amountView(amountOf(l)),
    state: l.state,
    nettedAgainst: n.nettedCents > 0n ? formatDollars(n.nettedCents) : null,
    payable: amountView(n.payable),
  };
}

/** What the Owner and an Admin read: the same with the working (the payment, the contract, the profit used and where it came from). */
function ownerView(l: LineRow, net: ReturnType<typeof withNetting>["net"], names: Map<string, string>) {
  const n = net.get(l.id)!;
  return {
    ...salesView(l, net),
    person: { userId: l.person_id, name: names.get(l.person_id) ?? null },
    reversesLineId: l.reverses_line_id,
    working: {
      payment: dollarsOf(l.payment_cents),
      contract: dollarsOf(l.contract_cents),
      profit: l.profit_cents === null ? { known: false as const, reason: COSTS_INCOMPLETE, text: COMMISSION_COSTS_UNKNOWN } : { known: true as const, dollars: formatDollars(BigInt(l.profit_cents)) },
      profitSource: l.profit_source,
      ratePct: l.rate_pct,
      clearedOn: l.cleared_on,
    },
    createdAt: l.created_at.toISOString(),
    approvedAt: l.approved_at ? l.approved_at.toISOString() : null,
    approvedBy: l.approved_by ? { userId: l.approved_by, name: names.get(l.approved_by) ?? null } : null,
    paidOutAt: l.paid_out_at ? l.paid_out_at.toISOString() : null,
    paidOutBy: l.paid_out_by ? { userId: l.paid_out_by, name: names.get(l.paid_out_by) ?? null } : null,
    payableCents: n.payable.known ? n.payable.value.toString() : null,
  };
}

async function readLines(c: pg.PoolClient, where: string, params: unknown[]): Promise<LineRow[]> {
  return (await c.query<LineRow>(`select ${LINE_COLS} from commission_line l where ${where} order by l.seq`, params)).rows;
}

/** Group by person, in order made, and answer for the role. The netting runs over a person's lines on every job (a negative balance follows the rep). */
async function answer(c: pg.PoolClient, actor: Actor, personIds: string[], scope: (l: LineRow) => boolean) {
  const all = personIds.length ? await readLines(c, "l.person_id = any($1)", [personIds]) : [];
  const names = actor.role === "owner_admin" ? await memberNames(c, [...all.flatMap((l) => [l.person_id, l.approved_by, l.paid_out_by])]) : new Map<string, string>();
  const people = new Map<string, LineRow[]>();
  for (const l of all) people.set(l.person_id, [...(people.get(l.person_id) ?? []), l]);
  const out: Array<{ personId: string; lines: unknown[]; carry: string }> = [];
  for (const [personId, rows] of people) {
    const n = withNetting(rows);
    out.push({
      personId,
      lines: rows.filter(scope).map((l) => (actor.role === "owner_admin" ? ownerView(l, n.net, names) : salesView(l, n.net))),
      carry: formatDollars(n.carry),
    });
  }
  return { people: out, names };
}

const SALES_SCOPE_REFUSAL = "This job is not yours: your commission lines are on the jobs you sold.";

export function registerCommissionRoutes(api: express.Router, route: Route): void {
  // One job's commission: the Owner and an Admin read every line with its working; Sales read the lines that name them, on a job they sold.
  api.get("/projects/:id/commission", route("commission.read", async (req, actor, c) => {
    const projectId = idParam(req);
    await getProjectRef(c, projectId);
    const job = (await c.query<{ sold_by: string | null }>("select sold_by from project where id = $1", [projectId])).rows[0]!;
    const leadType = await leadTypeOf(c, projectId);
    if (actor.role !== "owner_admin") {
      const mine = (await c.query("select 1 from commission_line where project_id = $1 and person_id = $2 limit 1", [projectId, actor.userId])).rowCount ?? 0;
      if (job.sold_by !== actor.userId && mine === 0) throw new HttpError(403, "not_your_job", SALES_SCOPE_REFUSAL);
      const { people } = await answer(c, actor, [actor.userId], (l) => l.project_id === projectId);
      const mineOnly = people[0];
      return { body: { commission: { leadType, lines: mineOnly?.lines ?? [], carry: mineOnly?.carry ?? formatDollars(0n) } } };
    }
    const seller = job.sold_by;
    const lines = await readLines(c, "l.project_id = $1", [projectId]);
    const personIds = [...new Set(lines.map((l) => l.person_id))];
    const { people } = await answer(c, actor, personIds, (l) => l.project_id === projectId);
    const history = (await c.query<{ previous_lead_type: LeadType | null; lead_type: LeadType; reason: string; changed_by: string; changed_at: Date }>(
      "select previous_lead_type, lead_type, reason, changed_by, changed_at from project_lead_type where project_id = $1 order by seq desc", [projectId])).rows;
    const names = await memberNames(c, [seller, ...history.map((h) => h.changed_by)]);
    return {
      body: {
        commission: {
          seller: seller ? { userId: seller, name: names.get(seller) ?? null } : null,
          leadType,
          leadTypeHistory: history.map((h) => ({ previous: h.previous_lead_type, leadType: h.lead_type, reason: h.reason, changedBy: { userId: h.changed_by, name: names.get(h.changed_by) ?? null }, changedAt: h.changed_at.toISOString() })),
          lines: people.flatMap((p) => p.lines),
          carryByPerson: people.map((p) => ({ personId: p.personId, carry: p.carry })),
        },
      },
    };
  }));

  // The People page: Sales read their own lines on every job they sold; the Owner and an Admin read every person's. No sum over several people.
  api.get("/commission", route("commission.read", async (req, actor, c) => {
    if (actor.role !== "owner_admin") {
      const { people } = await answer(c, actor, [actor.userId], () => true);
      return { body: { commission: { lines: people[0]?.lines ?? [], carry: people[0]?.carry ?? formatDollars(0n) } } };
    }
    const only = typeof req.query.personId === "string" ? [req.query.personId] : null;
    const ids = only ?? (await c.query<{ person_id: string }>("select distinct person_id from commission_line")).rows.map((r) => r.person_id);
    const { people } = await answer(c, actor, ids, () => true);
    return { body: { commission: { people: people.map((p) => ({ personId: p.personId, lines: p.lines, carry: p.carry })) } } };
  }));

  api.post("/commission-lines/:id/approve", route("commission.manage", async (req, _actor, c) => {
    const line = (await readLines(c, "l.id = $1", [idParam(req)]))[0];
    if (!line) throw new HttpError(404, "not_found", "Not found.");
    // A line already approved or paid out stays as it is. An unknown amount warns (gates 2, Carson 2026-12-16): the press approves the line with the amount still unknown, never 0.
    const why = approveRefusal({ amount: known(1n), state: line.state });
    if (why) throw new HttpError(409, "already_approved", why);
    if (line.amount_cents === null) {
      await requireAcknowledged(c, { table: "commission_line", id: line.id, projectId: line.project_id }, [{
        key: "commission.approve_unknown_amount",
        text: `${APPROVE_UNKNOWN} Acknowledge to approve it with the amount still unknown; nothing is paid until the amount is known.`,
        values: { reason: line.unknown_reason ?? COSTS_INCOMPLETE },
      }], req.body);
    }
    await c.query("update commission_line set state = 'approved' where id = $1", [line.id]);
    const names = await memberNames(c, [line.person_id]);
    const rows = await readLines(c, "l.person_id = $1", [line.person_id]);
    return { body: { line: ownerView(rows.find((r) => r.id === line.id)!, withNetting(rows).net, names) } };
  }));

  api.post("/commission-lines/:id/pay-out", route("commission.manage", async (req, _actor, c) => {
    const line = (await readLines(c, "l.id = $1", [idParam(req)]))[0];
    if (!line) throw new HttpError(404, "not_found", "Not found.");
    if (line.state === "paid_out") throw new HttpError(409, "already_paid_out", payoutRefusal({ state: line.state })!);
    // An unknown amount cannot be paid out: there is nothing to pay. Say what is missing; there is nothing to acknowledge.
    if (line.amount_cents === null) throw new HttpError(409, "amount_unknown", `The amount is unknown, so nothing can be paid out: ${line.unknown_reason ?? COSTS_INCOMPLETE}.`);
    if (line.state === "earned") {
      await requireAcknowledged(c, { table: "commission_line", id: line.id, projectId: line.project_id }, [{
        key: "commission.pay_out_unapproved",
        text: `${payoutRefusal({ state: line.state })!} Acknowledge to mark it paid out without an approval.`,
        values: { amountCents: line.amount_cents },
      }], req.body);
    }
    await c.query("update commission_line set state = 'paid_out' where id = $1", [line.id]);
    const names = await memberNames(c, [line.person_id]);
    const rows = await readLines(c, "l.person_id = $1", [line.person_id]);
    return { body: { line: ownerView(rows.find((r) => r.id === line.id)!, withNetting(rows).net, names) } };
  }));

  // Make the lines a job is owed that were not made when its payments cleared (a seller named later), and the closeout adjustment once the actual costs are complete.
  api.post("/projects/:id/commission/refresh", route("commission.manage", async (req, _a, c) => {
    const projectId = idParam(req);
    await getProjectRef(c, projectId);
    const made = await syncCommission(c, projectId);
    const closeout = await closeoutCommission(c, projectId);
    return { status: made.length || closeout.made ? 201 : 200, body: { made: made.length + (closeout.made ? 1 : 0), adjustment: closeout.made, held: closeout.held } };
  }));

  // The two company rates, with the day each pair starts. Append-only: a change is a new pair that starts after today.
  api.get("/commission/rates", route("commission.manage", async (_req, _a, c) => {
    const rows = await loadRates(c);
    return { body: { base: pairView(BASE_RATES), rates: rows.map((r) => ({ startDay: r.startDay, ...pairView(r) })) } };
  }));
  api.post("/commission/rates", route("commission.manage", async (req, _a, c) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const pct = (key: string): Percent => {
      const v = b[key];
      if (typeof v !== "string" || !PERCENT_TEXT.test(v) || percent(v) > HUNDRED_PERCENT) throw new HttpError(400, "invalid", `${key} is a percent such as "12" or "12.5".`);
      return percent(v);
    };
    const companyLead = pct("companyLead");
    const foundByRep = pct("foundByRep");
    const startDay = text(b, "startDay", 10);
    if (!DAY.test(startDay) || startDay < "0001-01-01" || Number.isNaN(Date.parse(`${startDay}T00:00:00Z`))) throw new HttpError(400, "invalid", "startDay is a date such as 2026-12-09.");
    const today = (await c.query<{ d: string }>("select to_char((now() at time zone (select time_zone from company))::date, 'YYYY-MM-DD') as d")).rows[0]!.d;
    const stored = await loadRates(c);
    const existing = [{ startDay: BASE_RATES_START_DAY, ...BASE_RATES }, ...stored];
    // Only a stored pair is "taken"; the base pair is not stored, so a pair on its day is entered (and warns when it starts on or before today).
    if (stored.some((r) => r.startDay === startDay)) throw new HttpError(409, "start_day_taken", `A pair of rates already starts on ${startDay}: choose another day.`);
    if (!rateStartAllowed({ existing, startDay, today })) {
      const latest = existing.map((r) => r.startDay).sort().at(-1)!;
      const companyId = (await c.query<{ id: string }>("select app_company_id()::text as id")).rows[0]!.id;
      await requireAcknowledged(c, { table: "company", id: companyId, projectId: null }, [{
        key: "commission.rates_start_day",
        text: "A new pair of rates starts after today and after the pair before it, so no job already executed meets it. This one starts on or before that day, so a job already executed meets the new rates for the lines made from now on. Acknowledge to save it anyway.",
        values: { startDay, today, latestStartDay: latest },
      }], b);
    }
    await c.query("insert into commission_rate (company_id, company_lead_pct, found_by_pct, start_day, set_by) values (app_company_id(), $1::bigint, $2::bigint, $3::date, app_user_id())", [companyLead.toString(), foundByRep.toString(), startDay]);
    return { status: 201, body: { rates: (await loadRates(c)).map((r) => ({ startDay: r.startDay, ...pairView(r) })) } };
  }));

  // A job's lead type: the Owner or an Admin changes it with a reason. A change applies to lines made after it; the closeout adjustment carries the difference.
  api.post("/projects/:id/lead-type", route("commission.manage", async (req, _a, c) => {
    const projectId = idParam(req);
    await getProjectRef(c, projectId);
    const b = (req.body ?? {}) as Record<string, unknown>;
    const leadType = oneOf(b, "leadType", LEAD_TYPES);
    const reason = text(b, "reason", 300);
    const cur = (await c.query<{ lead_type: LeadType }>("select lead_type from project_lead_type where project_id = $1 order by seq desc limit 1", [projectId])).rows[0]?.lead_type ?? null;
    if (leadType === (cur ?? "company")) return { body: { leadType, changed: false } };
    await c.query("insert into project_lead_type (company_id, project_id, previous_lead_type, lead_type, reason, changed_by) values (app_company_id(), $1, $2, $3, $4, app_user_id())", [projectId, cur, leadType, reason]);
    return { status: 201, body: { leadType, changed: true } };
  }));
}

/** Whether this person may read commission at all: a fixed lock, never a grant (authorize.ts). Used by the sweeps' own checks. */
export const mayReadCommission = (actor: Actor): boolean => can(actor, "commission.read");

/** closeoutCommission behind a savepoint: a failure never blocks the closing it rides in on; "refresh" retries it. */
export async function closeoutCommissionSafely(c: pg.PoolClient, projectId: string): Promise<CloseoutResult> {
  await c.query("savepoint commission_close");
  try {
    const out = await closeoutCommission(c, projectId);
    await c.query("release savepoint commission_close");
    return out;
  } catch (error) {
    await c.query("rollback to savepoint commission_close");
    console.error(`commission closeout failed for project ${projectId}; refresh will retry it: ${(error as Error).message}`);
    return { made: null, held: "The commission could not be made now; refresh will retry it." };
  }
}
