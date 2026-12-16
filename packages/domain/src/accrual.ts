// Owner6 (Carson, 2026-12-15): the accrual-basis CPA export. Pure: no I/O, integer cents in bigint, unknown is an empty cell and never 0.
//
// Method: balances first, flows as differences. The state of an agreement's installments (or of a material order) at any instant is computed
// from the SET of events up to that instant (agreementBalance, orderBalance), never by replaying increments, so it does not depend on the order
// the events arrive in. A row's effect cells are the difference between the state after the row's event and the state before it.
import { type CsvValue } from "./csv";
import { type InstallmentKind, type LedgerMode, type PaymentEventKind } from "./payments";
import { CPA_EXPORT_COLUMNS, collectedDirection } from "./reports";
import { formatJobNumber } from "./steps";
import { type Cents } from "./units";

/** The accrual rules, each a named choice the CPA can change (the change note lists the same ids). */
export const ACCRUAL_RULES: readonly { readonly id: string; readonly text: string }[] = [
  { id: "AC-1", text: "Revenue when invoiced: a progress or final installment is revenue (its amount less credit memos) once it is invoiced." },
  { id: "AC-2", text: "Deposits are liabilities: until earned, the deposit installment's customer-deposit liability is the larger of its invoiced amount (less credits) and the cash paid on it, and its revenue is 0." },
  { id: "AC-3", text: "Deposit earned at the final invoice: once the final installment is invoiced the deposit is revenue (its invoiced amount less credits, or the cash paid when it was never invoiced) and only an overpayment stays a liability, on its own deposit_earned row on the final invoice's day." },
  { id: "AC-4", text: "Paid before invoiced: cash on a progress or final installment not yet invoiced, or above its billed amount, is a customer-deposit liability." },
  { id: "AC-5", text: "Receivable: the invoiced amount less credits less cash paid, never below zero; receivable plus cash equals revenue plus liability for every installment." },
  { id: "AC-6", text: "Refunds, reversals and credit memos change the cash paid or the credits, and every effect follows from the balances; what a refund of earned revenue means is the CPA's decision." },
  { id: "AC-7", text: "Payables: per material order, expense is supplier invoices less supplier credits, payable is that less supplier payments (negative is prepaid to the supplier), and cash is minus the payments." },
  { id: "AC-8", text: "Rows that move nothing: pending, failed, held and released rows and simulated-mode rows have empty effect cells, as on the cash basis." },
  { id: "AC-9", text: "Period-end balances: one closing_balance row per job with any history up to the period's last day carries the receivable, the customer-deposit liability and the payable at the end of that day, computed from the whole history." },
  { id: "AC-10", text: "Unknown stays unknown: an installment whose amount cannot be read leaves its effect cells empty and that agreement's balances empty from then on, never 0." },
  { id: "AC-11", text: "A cancelled agreement's kept deposit stays a customer-deposit liability until refunded; whether it becomes income (a forfeited deposit) is the CPA's choice. Listed, not built." },
  { id: "AC-12", text: "A change order after its installment was invoiced adds no revenue until invoiced, and the installment cannot be invoiced again. Listed for the CPA." },
];

export type SupplierEventKind = "supplier_invoice" | "supplier_credit" | "supplier_payment";

interface EventBase {
  readonly id: string;
  readonly jobNumber: number;
  readonly deleted: boolean;
  /** The agreement's state (for a supplier row, the order's agreement). */
  readonly state: string;
  /** The local day, YYYY-MM-DD. */
  readonly date: string;
  /** The agreement id for a customer event, the material order id for a supplier event. */
  readonly group: string;
}
/** An invoice: its installment's amount on the invoice's schedule, null when it cannot be read. */
export interface InvoiceEvent extends EventBase { readonly type: "invoice"; readonly installment: InstallmentKind; readonly amount: Cents | null }
export interface PaymentRowEvent extends EventBase {
  readonly type: "payment"; readonly installment: InstallmentKind; readonly kind: PaymentEventKind; readonly mode: LedgerMode; readonly amount: Cents;
  readonly payerType: string | null; readonly tender: string | null; readonly reference: string | null;
}
export interface CreditMemoEvent extends EventBase { readonly type: "credit_memo"; readonly installment: InstallmentKind; readonly amount: Cents }
export interface SupplierEvent extends EventBase { readonly type: "supplier"; readonly kind: SupplierEventKind; readonly amount: Cents }
export type CustomerEvent = InvoiceEvent | PaymentRowEvent | CreditMemoEvent;
export type AccrualEvent = CustomerEvent | SupplierEvent;

/** One installment's state: revenue earned, receivable, customer-deposit liability and net cash received. */
export interface InstallmentBalance { readonly revenue: Cents; readonly receivable: Cents; readonly liability: Cents; readonly cash: Cents }
export type AgreementBalance = { readonly known: true; readonly deposit: InstallmentBalance; readonly progress: InstallmentBalance; readonly final: InstallmentBalance } | { readonly known: false };
export interface OrderBalance { readonly expense: Cents; readonly payable: Cents; readonly cash: Cents }

const KINDS: readonly InstallmentKind[] = ["deposit", "progress", "final"];
const max0 = (x: Cents): Cents => (x > 0n ? x : 0n);
const bmax = (a: Cents, b: Cents): Cents => (a > b ? a : b);

/** The agreement's installment balances from the set of its invoice, payment and credit-memo events (any order). Unknown when an invoice amount is unreadable (AC-10). */
export function agreementBalance(events: readonly CustomerEvent[]): AgreementBalance {
  if (events.some((e) => e.type === "invoice" && e.amount === null)) return { known: false };
  const per = (kind: InstallmentKind) => {
    let credits = 0n, paid = 0n, first: InvoiceEvent | null = null;
    for (const e of events) {
      if (e.installment !== kind) continue;
      // One invoice counts per installment: a second one (acknowledged, gates 2) is a real document but not a second charge, so the earliest by day then id
      // is the one billed, whatever order the events come in.
      if (e.type === "invoice") { if (first === null || e.date < first.date || (e.date === first.date && e.id < first.id)) first = e; }
      else if (e.type === "credit_memo") credits += e.amount;
      else {
        const dir = collectedDirection(e.kind, e.mode);
        if (dir === "in") paid += e.amount;
        else if (dir === "out") paid -= e.amount;
      }
    }
    return { invoiced: first !== null, net: (first?.amount ?? 0n) - credits, paid };
  };
  const finalInvoiced = events.some((e) => e.type === "invoice" && e.installment === "final");
  const out = {} as Record<InstallmentKind, InstallmentBalance>;
  for (const kind of KINDS) {
    const { invoiced, net, paid } = per(kind);
    if (kind === "deposit" && !finalInvoiced) out[kind] = { revenue: 0n, receivable: max0(net - paid), liability: bmax(net, paid), cash: paid };
    else if (kind === "deposit") {
      const base = invoiced ? net : paid;
      out[kind] = { revenue: base, receivable: max0(base - paid), liability: max0(paid - base), cash: paid };
    } else out[kind] = { revenue: net, receivable: max0(net - paid), liability: max0(paid - net), cash: paid };
  }
  return { known: true, deposit: out.deposit, progress: out.progress, final: out.final };
}

/** One material order's balances from the set of its supplier events (any order). */
export function orderBalance(events: readonly SupplierEvent[]): OrderBalance {
  let invoices = 0n, credits = 0n, payments = 0n;
  for (const e of events) {
    if (e.kind === "supplier_invoice") invoices += e.amount;
    else if (e.kind === "supplier_credit") credits += e.amount;
    else payments += e.amount;
  }
  return { expense: invoices - credits, payable: invoices - credits - payments, cash: -payments };
}

/** Columns: the cash export's first eleven, the row's changes, the period-end balances, then the flags. */
export const ACCRUAL_EXPORT_COLUMNS: readonly string[] = [
  ...CPA_EXPORT_COLUMNS.slice(0, 11),
  "revenue_cents", "receivable_cents", "deposit_liability_cents", "payable_cents", "expense_cents", "cash_cents",
  "closing_receivable_cents", "closing_deposit_liability_cents", "closing_payable_cents",
  "owner_furnished", "basis",
];

const RANK: Record<string, number> = { invoice: 0, supplier_invoice: 0, settled: 1, pending: 1, failed: 1, held_by_mortgagee: 1, released_by_mortgagee: 1, supplier_credit: 1, credit_memo: 2, refund: 2, reversal: 2, supplier_payment: 2 };
const rankOf = (e: AccrualEvent) => RANK[e.type === "invoice" || e.type === "credit_memo" ? e.type : e.kind] ?? 1;

/** The order rows come in: day, job, a fixed order inside a day (an invoice before the money on it, a credit and a refund after), then id. */
function compareEvents(a: AccrualEvent, b: AccrualEvent): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.jobNumber !== b.jobNumber) return a.jobNumber - b.jobNumber;
  const ra = rankOf(a), rb = rankOf(b);
  if (ra !== rb) return ra - rb;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

type Effect = { revenue: Cents | null; receivable: Cents | null; liability: Cents | null; payable: Cents | null; expense: Cents | null; cash: Cents | null };
const EMPTY: Effect = { revenue: null, receivable: null, liability: null, payable: null, expense: null, cash: null };

function installmentEffect(before: AgreementBalance, after: AgreementBalance, kind: InstallmentKind, withCash: boolean): Effect {
  if (!before.known || !after.known) return EMPTY;
  const b = before[kind], a = after[kind];
  return { ...EMPTY, revenue: a.revenue - b.revenue, receivable: a.receivable - b.receivable, liability: a.liability - b.liability, cash: withCash ? a.cash - b.cash : null };
}

/**
 * The accrual CSV's cell rows (without the header) for the days from..to, from every event up to `to` (the earlier ones only feed the balances).
 * Input order does not matter: the events are put in the fixed order first. A final invoice also writes a deposit_earned row (AC-3) when the
 * agreement has any deposit history, and one closing_balance row per job closes the list (AC-9).
 */
export function buildAccrualRows(events: readonly AccrualEvent[], from: string, to: string): CsvValue[][] {
  const sorted = [...events].sort(compareEvents);
  const seen = new Map<string, CustomerEvent[]>();
  const seenOrders = new Map<string, SupplierEvent[]>();
  const balances = new Map<string, AgreementBalance>();
  const orders = new Map<string, OrderBalance>();
  const jobs = new Map<number, { deleted: boolean; states: Set<string>; agreements: Set<string>; orders: Set<string> }>();
  const rows: CsvValue[][] = [];

  const cells = (e: AccrualEvent, kind: string, extra: { installment: string | null; amount: Cents | null; mode?: string | null; payer?: string | null; tender?: string | null; reference?: string | null }, fx: Effect): CsvValue[] => [
    formatJobNumber(e.jobNumber), e.deleted ? "yes" : "no", e.state, extra.installment, kind, e.date, extra.mode ?? null, extra.payer ?? null, extra.tender ?? null, extra.reference ?? null, extra.amount,
    fx.revenue, fx.receivable, fx.liability, fx.payable, fx.expense, fx.cash, null, null, null, "unknown", "accrual",
  ];
  const inPeriod = (d: string) => d >= from && d <= to;

  for (const e of sorted) {
    const job = jobs.get(e.jobNumber) ?? { deleted: e.deleted, states: new Set<string>(), agreements: new Set<string>(), orders: new Set<string>() };
    job.states.add(e.state);
    jobs.set(e.jobNumber, job);
    if (e.type === "supplier") {
      job.orders.add(e.group);
      const before = orders.get(e.group) ?? orderBalance([]);
      const list = [...(seenOrders.get(e.group) ?? []), e];
      seenOrders.set(e.group, list);
      const after = orderBalance(list);
      orders.set(e.group, after);
      if (inPeriod(e.date)) {
        rows.push(cells(e, e.kind, { installment: null, amount: e.amount }, { ...EMPTY, payable: after.payable - before.payable, expense: after.expense - before.expense, cash: after.cash - before.cash }));
      }
      continue;
    }
    job.agreements.add(e.group);
    const before = balances.get(e.group) ?? agreementBalance([]);
    const list = [...(seen.get(e.group) ?? []), e];
    seen.set(e.group, list);
    const after = agreementBalance(list);
    balances.set(e.group, after);
    if (e.type === "payment") {
      const moves = collectedDirection(e.kind, e.mode) !== null;
      if (inPeriod(e.date)) rows.push(cells(e, e.kind, { installment: e.installment, amount: e.amount, mode: e.mode, payer: e.payerType, tender: e.tender, reference: e.reference }, moves ? installmentEffect(before, after, e.installment, true) : EMPTY));
    } else if (e.type === "credit_memo") {
      if (inPeriod(e.date)) rows.push(cells(e, "credit_memo", { installment: e.installment, amount: e.amount }, installmentEffect(before, after, e.installment, true)));
    } else {
      if (inPeriod(e.date)) rows.push(cells(e, "invoice", { installment: e.installment, amount: e.amount }, installmentEffect(before, after, e.installment, true)));
      if (e.installment === "final" && inPeriod(e.date) && list.some((x) => x.installment === "deposit" && (x.type === "invoice" || x.type === "payment"))) {
        rows.push(cells(e, "deposit_earned", { installment: "deposit", amount: null }, { ...installmentEffect(before, after, "deposit", false) }));
      }
    }
  }

  const closing: CsvValue[][] = [];
  for (const jobNumber of [...jobs.keys()].sort((a, b) => a - b)) {
    const job = jobs.get(jobNumber)!;
    let receivable: Cents | null = 0n, liability: Cents | null = 0n, payable: Cents = 0n;
    for (const g of job.agreements) {
      const b = balances.get(g)!;
      if (!b.known) { receivable = null; liability = null; continue; }
      for (const k of KINDS) {
        if (receivable !== null) receivable += b[k].receivable;
        if (liability !== null) liability += b[k].liability;
      }
    }
    for (const g of job.orders) payable += orders.get(g)!.payable;
    const state = job.states.size === 1 ? [...job.states][0]! : null;
    closing.push([
      formatJobNumber(jobNumber), job.deleted ? "yes" : "no", state, null, "closing_balance", to, null, null, null, null, null,
      null, null, null, null, null, null, receivable, liability, payable, "unknown", "accrual",
    ]);
  }
  return [...rows, ...closing];
}
