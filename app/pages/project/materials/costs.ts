// The Order and deliveries receipt photo, the Returns control and the Costs tab (A35b): the four cost states, the recorded rows, the controls and
// the receipt and supplier-cost sheets. Pure, on the same pattern as ./sheets.ts. Money is the domain's: the pick list extensions
// (`extensionsSoFar`), what a supplier ledger comes to (`supplierCost`), what is left to credit on an invoice (`creditRoom`). A figure the server
// did not send is not drawn as none or as zero: an absent ledger falls back to the server's own cost views, and without those it reads unknown.
//
// The fold rule (reading, 2026-12-10, A35b): the cost sheets act on the job's execution order. Receipt totals, a supplier invoice and a supplier
// payment go to it. A credit goes to the order of the invoice it names (the route needs both on one order), so a change order's invoice is
// credited on its own order. The four states count every order of the job; the committed state is the execution order's latest receipt.
import { creditRoom, extensionsSoFar, known, lineExtension, supplierCost, type SupplierCostEvent, unknown } from "@rooftec/domain";

import type { Bag } from "../../../ui/runtime";
import { settingChip } from "../../../kit/SettingChip";
import type { Model } from "./bag";
import type { CostState, MaterialsBody, OrderView, ReceiptView } from "./data";
import type { SheetCtx } from "./sheets";
import { t, tp } from "./words";

const big = (s: string): bigint => BigInt(s);

// ---------- the supplier ledger, through the domain ----------

/** The supplier cost rows of every order, or null when the server sent none (a role that does not read prices): absent is not "no supplier costs". */
export function ledgerOf(orders: readonly OrderView[]): SupplierCostEvent[] | null {
  if (orders.length === 0 || orders.some((o) => o.supplierCosts === undefined)) return null;
  return orders.flatMap((o) => (o.supplierCosts ?? []).map((s) => ({ id: s.id, kind: s.kind, amount: big(s.amount), invoiceId: s.invoiceId })));
}

export interface InvoiceLeft {
  id: string;
  orderId: string;
  amount: bigint;
  credited: bigint;
  /** What a credit on it may still be. */
  room: bigint;
  day: string;
}
/** Each supplier invoice with what is already credited against it and what is left, from the supplier cost rows. */
export function invoicesOf(orders: readonly OrderView[]): InvoiceLeft[] {
  const all = orders.flatMap((o) => (o.supplierCosts ?? []).map((s) => ({ ...s, orderId: o.id })));
  return all
    .filter((s) => s.kind === "supplier_invoice")
    .map((i) => {
      const credited = all.filter((x) => x.kind === "supplier_credit" && x.invoiceId === i.id).reduce((a, x) => a + big(x.amount), 0n);
      return { id: i.id, orderId: i.orderId, amount: big(i.amount), credited, room: creditRoom(big(i.amount), credited), day: i.occurredOn };
    })
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.id < b.id ? -1 : 1));
}

/** The execution order's newest receipt, or undefined when it has none, or null when the server sent no receipts (not a reader of prices). */
export const latestReceipt = (exec: OrderView | null): ReceiptView | undefined | null => (!exec || exec.receipts === undefined ? null : exec.receipts[exec.receipts.length - 1]);

// ---------- the four states ----------

export function costStates(m: Model, body: MaterialsBody, usd: (c: bigint) => string): Array<{ k: string; v: string; sub: string }> {
  const cv = body.costViews;
  const fromViews = (k: "estimated" | "committed" | "invoiced" | "paid", label: string) => {
    const s: CostState | undefined = cv?.byState[k];
    if (!s) return { k: label, v: t("unknown"), sub: "" };
    const n = s.unknownLines.length;
    if (n > 0) return { k: label, v: t("unknown"), sub: (s.lines > 0 ? `${tp("Known so far, not a total: {1}", usd(big(s.total)))} · ` : "") + (n === 1 ? tp("{1} line unknown", n) : tp("{1} lines unknown", n)) };
    if (s.lines === 0) return { k: label, v: t("Not recorded"), sub: t("Nothing recorded in this state yet") };
    return { k: label, v: usd(big(s.total)), sub: s.lines === 1 ? tp("{1} line counted", s.lines) : tp("{1} lines counted", s.lines) };
  };

  // Estimated: the pick list's extensions (units x the pick list price), for a reader of prices.
  const priced = m.orders.some((o) => "total" in o);
  let estimated = fromViews("estimated", t("Estimated"));
  if (priced && m.rows.length > 0) {
    const lines = m.rows.map((r) => ({ unit: r.line.unitPrice && r.line.unitPrice.known ? known(big(r.line.unitPrice.cents)) : unknown("no price"), qty: r.qty }));
    const sum = extensionsSoFar(lines);
    const left = lines.filter((l) => !lineExtension(l.unit, l.qty).known).length;
    estimated = sum.total.known
      ? { k: t("Estimated"), v: usd(sum.total.value), sub: t("From the pick list prices") }
      : { k: t("Estimated"), v: t("unknown"), sub: (sum.soFar > 0n ? `${tp("Known so far, not a total: {1}", usd(sum.soFar))} · ` : "") + (left === 1 ? tp("{1} line unknown", left) : tp("{1} lines unknown", left)) };
  }

  // Committed: the latest receipt's total, with its parts; without a receipt the server's committed cost entries.
  const rc = latestReceipt(m.exec);
  const committed = rc
    ? { k: t("Committed"), v: usd(big(rc.total)), sub: tp("Receipt: subtotal {1}, tax {2}", usd(big(rc.subtotal)), usd(big(rc.tax))) + (rc.rebate !== null ? `, ${tp("rebate expected {1}", usd(big(rc.rebate)))}` : "") }
    : fromViews("committed", t("Committed"));

  // Invoiced and Paid: the supplier ledger through the domain (invoices less credits; payments).
  const events = ledgerOf(m.orders);
  const ledger = events ? supplierCost(events) : null;
  let invoiced = fromViews("invoiced", t("Invoiced"));
  let paid = fromViews("paid", t("Paid"));
  if (events && ledger && ledger.ok) {
    const hasInvoice = events.some((e) => e.kind === "supplier_invoice");
    const hasPayment = events.some((e) => e.kind === "supplier_payment");
    invoiced = hasInvoice
      ? { k: t("Invoiced"), v: usd(ledger.net), sub: tp("Invoices total {1}", usd(ledger.invoiced)) + (ledger.credited > 0n ? ` · ${tp("less credits of {1}", usd(ledger.credited))} · ${tp("net after credit {1}", usd(ledger.net))}` : "") }
      : { k: t("Invoiced"), v: t("Not recorded"), sub: t("No supplier invoice yet") };
    paid = hasPayment ? { k: t("Paid"), v: usd(ledger.paid), sub: t("Supplier payments recorded") } : { k: t("Paid"), v: t("Not recorded"), sub: t("No supplier payment yet") };
  } else if (ledger && !ledger.ok) {
    invoiced = { k: t("Invoiced"), v: t("unknown"), sub: t("The supplier costs do not add up. Read the page again.") };
    paid = { k: t("Paid"), v: t("unknown"), sub: t("The supplier costs do not add up. Read the page again.") };
  }
  return [estimated, committed, invoiced, paid];
}

/** The recorded rows: receipts, invoices, credits and payments of every order, newest first. */
export function costRows(orders: readonly OrderView[], usd: (c: bigint) => string, day: (d: string) => string): Array<{ day: string; t: string }> {
  const SC_WORD = { supplier_invoice: t("Supplier invoice"), supplier_credit: t("Supplier credit"), supplier_payment: t("Supplier payment") } as const;
  const sc = orders.flatMap((o) => (o.supplierCosts ?? []).map((c) => ({ day: c.occurredOn, t: `${SC_WORD[c.kind]} · ${usd(big(c.amount))} · ${day(c.occurredOn)}${c.jobDocumentId ? ` · ${t("with a file")}` : ""}` })));
  const rc = orders.flatMap((o) => (o.receipts ?? []).map((r) => ({ day: r.occurredOn, t: `${t("Receipt totals")} · ${usd(big(r.total))} · ${day(r.occurredOn)}${r.jobDocumentId ? ` · ${t("with a file")}` : ""}` })));
  return [...sc, ...rc].sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

// ---------- the controls ----------

const noop = () => {};

/** Order and deliveries' Record delivery and receipt photo, Returns' control, and the Costs tab's controls and margin line. */
export function tabKeys(c: SheetCtx): Bag {
  const { m, gates, act, ui, exec } = c;
  const recOn = !!exec && gates.place && !m.held && m.rows.some((r) => r.bought && r.figs !== null && r.figs.open > 0n);
  const docs = c.receiptDocs ?? null;
  const rcDo = gates.file && m.bought;
  const retRows = m.rows.filter((r) => r.figs !== null && r.figs.returnable > 0n);
  const invs = invoicesOf(m.orders);
  const room = invs.filter((i) => i.room > 0n);
  const costDo = gates.place && !!exec && c.showCosts;
  const out: Record<string, unknown> = {
    pgRecOn: recOn, pgRecOff: false, pgRecGo: () => act.open("rec"),
    pgRc: rcDo && docs ? docs.map((d) => ({ subject: d.fileName, word: t("Uploaded · stored as a job document"), icon: "kitg-tick", cls: "kit-tile is-uploaded", up: false, upOff: false, upGo: noop })) : [],
    pgRcNone: rcDo && docs !== null && docs.length === 0, pgRcDo: rcDo, pgRcCam: () => act.receiptPick(), pgRcFile: (e: { target?: { files?: FileList | null; value?: string } }) => {
      act.receiptFile(e?.target?.files?.[0]);
      if (e?.target) e.target.value = "";
    },
    pgRcHint: ui.f.rcAsk === "1", pgRcAsk: () => (ui.f.rcAsk === "1" ? undefined : act.field("rcAsk", "1")),
    pgRetDo: gates.file && m.bought, pgRetOff: retRows.length === 0 || ui.busy, pgRetWhy: retRows.length === 0 ? t("Nothing delivered yet, so nothing to return.") : "",
    pgRetGo: () => {
      if (retRows.length > 0) act.open("act", { mode: "return", row: retRows.length === 1 ? retRows[0]!.id : "" });
    },
    pgMarginOn: c.role === "owner_admin" && c.showCosts,
    pgCostDo: costDo, pgCostOff: false,
    pgCrOff: room.length === 0 || ui.busy, pgCrWhy: invs.length === 0 ? t("A credit names its invoice. No supplier invoice yet.") : room.length === 0 ? t("Every supplier invoice is already credited in full.") : "",
    pgRcptGo: () => act.open("rcpt"), pgInvGo: () => act.open("cost", { f: { cmode: "invoice" } }), pgPayGo: () => act.open("cost", { f: { cmode: "payment" } }),
    pgCrGo: () => act.open("cost", { f: { cmode: "credit", inv: room.length === 1 ? room[0]!.id : "" } }),
  };
  // The margin line is the MNY-4 chip: the excise rate is unset, so no margin is computed or drawn as a number.
  if (out.pgMarginOn) out.kitChips = { MNY4: settingChip({ id: "MNY-4", name: t("Contractor's excise"), who: t("the CPA"), status: "Unset" }, false, () => act.go("/settings")) };
  return out;
}

/** The two Costs sheets: receipt totals (PG-RCPT) and a supplier invoice, credit or payment (PG-COST). */
export function costSheets(c: SheetCtx, usd: (c: bigint) => string): Bag {
  const { ui, act, m } = c;
  const f = ui.f;
  const out: Record<string, unknown> = {};
  if (ui.sheet === "rcpt") Object.assign(out, { pgBusyLabel: ui.busy ? t("Saving…") : t("Save"), pgRcptSave: act.save });
  if (ui.sheet === "cost") {
    const mode = f.cmode === "credit" ? "credit" : f.cmode === "payment" ? "payment" : "invoice";
    out.pgCostTitle = { invoice: t("Add supplier invoice"), credit: t("Add supplier credit"), payment: t("Record supplier payment") }[mode];
    out.pgCostCredit = mode === "credit";
    out.pgCostLabel = ui.busy ? t("Saving…") : t("Save");
    out.pgCostSave = act.save;
    out.pgInvs = invoicesOf(m.orders).map((i) => ({ label: tp("Invoice {1} · {2} · {3} left to credit", usd(i.amount), c.day(i.day), usd(i.room)), pressed: f.inv === i.id ? "true" : "false", pick: () => act.field("inv", i.id) }));
  }
  return out;
}

