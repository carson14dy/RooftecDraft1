// The Payments page's bag (A34c, the first part): every value the generated page (app/ui/generated/_pages/Project-Payments.tsx, PageBody and PageAfter, and the
// project frame it draws first) reads for the schedule, the ledger and its money states, Record payment, invoices, receipts and credit memos, the documents,
// the hand-overs and the role states, from the payments read (GET /api/projects/:id/payments) or, for a role that is not the Owner's office, the balance read.
// Pure: no I/O, no clock of its own, no design logic and no sample data. The meaning of each key follows the design's logic (once app/ui/legacy/Project-Payments.logic.ts, now the sample board's app/sample/payments-design.ts,
// pageVals), read and not imported. Role views come from the server's answers: the Owner and an Admin read the ledger (payment.read, theirs alone); Sales on an own
// job and the Project manager read the schedule's amounts and the balance word; the General contractor reads the word and no amount; the Crew role has no page.
//   * Unknown is not zero: a figure the server sent as unknown reads "unknown", and a figure a role was not sent is not drawn.
//   * No money arithmetic but the schedule's own: the contract shown to Sales is the sum of the installments the server sent (they add up to it by the server's rule).
//   * The cards of A34d (refund and follow-up, the pay link, the lien card's controls, the send controls) show the design's first-use or hidden
//     state: `pgCom.on`, `pgRf.on` and the pay link are off, a ledger row has no follow-up control, and a document row shows a send button only for a channel the server offered (keys `sendE`, `sendT`).
//   * `pgCanPay` stays false: in the generated page it gates the in-card "Record payment…" buttons, and the payment service is off. Record payment and Create
//     invoice are the frame's two buttons instead.
import { dollars, formatDollars } from "@rooftec/domain";

import { INSTALLMENTS, payerContacts, rowActions, waitLine, type EventView, type InstallmentKind, type PaymentDocumentView, type PaymentEventKind } from "../../../components/payments/payments-view";
import type { MemberRole } from "../../../lib/viewer";
import { settingChip } from "../../../kit/SettingChip";
import { dayText, frameActions, frameTab, frameValues, JOB_TABS, projectTabHref, todayIn, wordOf } from "../../../shell/ProjectFrame";
import { kitLive } from "../../../shell/kit-text";
import type { Bag } from "../../../ui/runtime";
import { headSourceWord } from "../overview/data";
import { momentText } from "../overview/bag";
import { reasonView } from "../../../kit/ReasonDialog";
import { opensPage, readsLedger, type BalanceBody, type CommissionBody, type CommissionLine, type DeliveryView, type PageData, type PaymentsBody } from "./data";
import { dollarText, followAction, INST_WORD, isWorkDay, type PaperSend, statusText, typedAmount } from "./save";
import { repinKeys } from "./repin-keys";
import { type Actions, type UiState } from "./ui";
import { t, tp } from "./words";

export { NO_ACTIONS, NO_UI } from "./ui";
export type { Actions, UiState } from "./ui";
const noop = () => {};
/** What a sheet says while a read the page needs (the agreement page or the deliveries) is not here: Save is held, nothing is saved. */
export const UNREAD_LINE = t("Part of this page could not be read, so Save is held. Nothing was saved. Retry the page.");

export interface PaymentsInput {
  jobId: string;
  role: MemberRole;
  timeZone?: string;
  data: PageData;
  /** The moment to read the clock at; null before the page has mounted (so the first render holds no clock text). */
  now: Date | null;
  ui: UiState;
  act: Actions;
  /** Whether the browser says it is online (false: a sheet's Save is held and says why). */
  online?: boolean;
  /** The shell's own values (sh* keys). */
  office?: Bag;
}

type Executed = Extract<PaymentsBody, { agreement: { id: string } }>;
const isExecuted = (p: PaymentsBody): p is Executed => p.agreement !== null;

// ---------- words ----------

export const KIND: Record<PaymentEventKind, string> = {
  settled: t("Settled"), pending: t("Pending"), failed: t("Failed"), held_by_mortgagee: t("Held by mortgage company"), released_by_mortgagee: t("Released"), refund: t("Refund"), reversal: t("Reversal"),
};
const PILL: Record<PaymentEventKind, string> = {
  settled: "kit-pill is-sent", failed: "kit-pill is-failed", reversal: "kit-pill is-failed", pending: "kit-pill is-draft", released_by_mortgagee: "kit-pill is-draft", refund: "kit-pill is-draft", held_by_mortgagee: "kit-pill",
};
const PAYER: Record<string, string> = { homeowner: t("homeowner"), insurer: t("insurance company"), mortgagee: t("mortgage company") };
/** A document's name with its installment: "Deposit invoice", "Deposit receipt", "Credit memo, deposit invoice". */
const docName = (kind: PaymentDocumentView["kind"], inst: string): string => (kind === "invoice" ? tp("{1} invoice", inst) : kind === "receipt" ? tp("{1} receipt", inst) : tp("Credit memo, {1} invoice", low(inst)));
const DOC_KIND: Record<PaymentDocumentView["kind"], string> = { invoice: t("Invoice"), receipt: t("Receipt"), credit_memo: t("Credit memo") };
export const MONEY_PURPOSE = new Set(["invoice", "receipt", "credit_memo", "payment_reminder"]);
const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const low = (s: string) => s.toLowerCase();

/** A waiting entry's first line: its kind and amount. A simulated entry is marked "Simulated - not money" (the old Waiting card's mark), so it never reads as a payment. */
export const waitWhat = (w: { kind: PaymentEventKind; amount: string; mode?: "manual" | "simulated" }): string => `${w.mode === "simulated" ? t("Simulated - not money") + " · " : ""}${KIND[w.kind]} · ${dollarText(w.amount)}`;

/** The sum of dollar texts, in cents (no float). */
const sumText = (list: string[]): string => formatDollars(list.reduce((n, x) => n + dollars(x), 0n));

// ---------- the ledger: chains of one payment and the entries that follow it ----------

type Status = "settled" | "pending" | "held" | "released" | "failed" | "reversed";
interface Chain {
  root: EventView;
  status: Status;
  kids: EventView[];
}

/** One chain per entry that follows no other: its status is its last settling answer (settled, failed, released or reversed). */
export function chainsOf(events: readonly EventView[]): Map<string, Chain> {
  const out = new Map<string, Chain>();
  for (const e of events) if (!e.relatesTo) out.set(e.id, { root: e, status: e.kind === "settled" ? "settled" : e.kind === "held_by_mortgagee" ? "held" : e.kind === "failed" ? "failed" : "pending", kids: [] });
  for (const e of events) {
    const c = e.relatesTo ? out.get(e.relatesTo) : undefined;
    if (!c) continue;
    c.kids.push(e);
    if (e.kind === "settled") c.status = "settled";
    else if (e.kind === "failed") c.status = "failed";
    else if (e.kind === "released_by_mortgagee") c.status = "released";
    else if (e.kind === "reversal") c.status = "reversed";
  }
  return out;
}
const chainOf = (chains: Map<string, Chain>, e: EventView): Chain | undefined => chains.get(e.relatesTo ?? e.id);

// ---------- the Commission card (A34d1): read-only ----------

const LEAD: Record<CommissionLine["leadType"], string> = { company: t("Company lead"), found: t("Found by the rep") };
const STATE: Record<CommissionLine["state"], string> = { earned: t("Earned"), approved: t("Approved"), paid_out: t("Paid out") };

/**
 * The card's keys from the commission read (GET /api/projects/:id/commission), or null while it is not drawn: a read that is loading, failed, denied or missing hides the
 * card and never says "none". Nothing is worked out here: an amount is the server's dollars, or its own words when unknown. The seller's answer holds no working, so
 * the seller's rows hold the installment, lead type and rate, amount and state, and nothing else (no profit, cost, received amount or clearing day is read).
 */
function commissionCard(read: PageData["commission"], jobId: string, who: "owner" | "seller"): Bag | null {
  if (!read || typeof read === "string") return null;
  const c = (read as CommissionBody).commission;
  if (!c || !Array.isArray(c.lines)) return null;
  const owner = who === "owner";
  const seller = owner ? c.seller ?? null : null;
  // The generated card draws "Profit on the approved estimate: unknown. This job's costs are not complete." (key `profit`) and Approve's reason "The amount is unknown."
  // (hole `why`). Both are true only while a line's amount is unknown; the seller's read holds no profit, so the seller's card never draws the profit line.
  // No seller and no line: there is no commission to show.
  if (owner && !seller && c.lines.length === 0) return null;
  const someUnknown = c.lines.some((l) => l.amount.known === false);
  // The profit line says the job's costs are not complete, so it keys on the profit itself being unknown (the Owner's working), not on any unknown amount:
  // an amount is also unknown when a rate is not set (packages/domain/src/commission.ts), and then the costs may well be complete.
  const profitUnknown = owner && c.lines.some((l) => l.working?.profit?.known === false);
  const rows = c.lines.map((l) => {
    const inst = l.installment ? INST_WORD[l.installment] : "";
    const name = l.kind === "closeout_adjustment" ? t("Closeout adjustment") : l.kind === "reversal" ? tp("Reversal of {1}", low(inst)) : inst;
    // The server writes dollars as plain text ("144.00", "-120.00"): the page adds the dollar sign, as it does for every other amount.
    const amount = l.amount.known && l.amount.dollars ? dollarText(l.amount.dollars) : l.amount.text ?? t("unknown");
    const rate = l.rate ? `${l.rate}%` : "";
    const w = owner ? l.working : undefined;
    const paid = w && w.payment ? `${dollarText(w.payment)} ${w.clearedOn ? tp("· cleared {1}", dayText(w.clearedOn)) : t("date not entered")}` : "";
    return { t: owner ? [name, paid, rate, amount, STATE[l.state]].filter(Boolean).join(" · ") : [name, LEAD[l.leadType], rate, amount, STATE[l.state]].filter(Boolean).join(" · ") };
  });
  const href = `/projects/${encodeURIComponent(jobId)}`;
  return {
    on: true, owner, seller: !owner,
    title: !owner ? t("Your commission on this job") : seller?.name ? tp("{1}’s commission on this job", seller.name) : t("Commission on this job"),
    lead: LEAD[c.leadType], leadHref: href + "/lead", costHref: href + "/materials",
    rows, has: rows.length > 0, none: rows.length === 0, held: [], hasHeld: false,
    profit: profitUnknown, why: someUnknown ? t("The amount is unknown.") : "",
  };
}

// ---------- the bag ----------

/** Every key of the page with its quiet value: off, empty or a no-op. A state overrides what it draws. */
function quiet(): Bag {
  return {
    ...repinKeys(),
    // The page
    kitAnch: "", kitChips: {}, kitFrFull: false, kitStale: false, kitStaleKeep: noop, shPageOk: false, shPageDenied: false, shPermTitle: "", shPermText: "", shPermHref: "", shPermLink: "", shp: {},
    shCloseBtn: noop, shScrim: noop, shMenuKey: noop,
    pgGc: false, pgGcWord: "", pgGcIns: false, pgGcFund: "", pgSales: false, pgSalesFund: false, pgSalesAmt: "", pgSalesYours: false, pgSalesSch: { show: false, rows: [], contract: "", head: "" },
    pgWord: "", pgOverHref: "", pgAgrHref: "", pgOwnerOn: false, pgPre: false, pgPreLine: "", pgFull: false, pgFunding: "", pgCl: { on: false, sum: "", x: "false", fields: [], payers: [], view: [], papers: [], noPapers: true, paperOn: false, ask: false, payer: "" },
    pgClaimOpen: noop, pgClaimPayerIn: noop, pgClaimSave: noop, pgPaperAskGo: noop, pgPaperAdd: noop, pgClTitle: "",
    pgComAlone: false, pgCom: { on: false, title: "", lead: "", owner: false, seller: false, leadHref: "", costHref: "", rows: [], has: false, none: true, held: [], hasHeld: false, profit: false, why: "" },
    pgSch: { rows: [], none: true, lock: false, canEdit: false, btn: "", title: "", x: "false", head: "", co: "", intro: "" }, pgSchF: [], pgSumLine: "", pgSchOpen: noop, pgSchSave: noop, pgCapOpen: noop,
    pgWaiver: { label: "", cls: "kit-chip sv-f", aria: "", open: noop },
    // The ledger
    pgCanPay: false, pgNoPay: false, pgPayOpen: noop, pgPayX: "false", pgPayTitle: "", pgPaySave: noop, pgRecLabel: "", pgReady: false, pgFirst: false, pgLoading: false, pgUnavailable: false, pgRetry: noop, pgAsOf: false,
    pgFiltered: false, pgFiltLabel: "", pgFiltCount: "", pgFiltClear: noop, pgHasRows: false, pgEmpty: false, pgFiltNone: false, pgFiltNoneText: "", pgFiltNoneGen: false, pgRowsList: [], pgStats: [],
    pgF: {}, pgIn: {}, pgErr: {}, pgBad: {}, pgMsg: "", pgOptWhat: [], pgOptInst: [], pgOptPayer: [], pgInstHint: "", pgHold: false, pgOffLine: "", pgSaveLabel: "", pgStaleReload: noop,
    // The follow-up sheets (A34d): never open
    pgFx: { closeAria: "", line: "", title: "", dateLabel: "", note: "", btn: "", fail: false, refund: false, reverse: false, why: false, left: "", revLine: "", most: "" }, pgFollowSave: noop, pgRefundSave: noop,
    // Documents
    pgIv: { opts: [], pick: false, again: false, fresh: true, againText: "", againHref: "", againAria: "", lines: [], x: "false", can: false, no: false, cut: false, label: "" }, pgIvTitle: "", pgInvOpen: noop, pgInvSave: noop,
    pgDocRows: [], pgDocNone: true, pgCr: { title: "", asks: "", label: "" }, pgCredSave: noop, pgHowPay: "", pgHowHeldOn: false, pgHowHeld: "",
    // Hand-overs, the reminder sheet and the pay link (A34d): the sheets are never open
    pgHandRows: [], pgHandNone: true, pgHo: { what: [], none: true, to: [], x: "false", on: false, label: "" }, pgHandOpen: noop, pgHandSave: noop, pgHoX: "false", pgHoTitle: "",
    pgRm: { title: "" }, pgRemHand: noop, pgRemSkip: noop, pgRemLabel: "", pgPl: { title: "", how: [], code: false, cells: [], codeAria: "", noCode: true, label: "", last: "" }, pgLinkSend: noop, pgLinkDone: noop,
    // The rail
    pgWait: [], pgWaitNone: true, pgWaitSome: false, pgWd: { rows: [], none: true, add: false, addGo: noop, unknown: false, line: "", used: "", howGo: noop, howX: "false", prop: false, propLine: "", propNote: "", propHasNote: false, propOwner: false, propNot: false, accept: noop, ret: noop, off: false },
    pgRf: { on: false, owed: "", due: "", restock: noop },
    // The project frame's own keys.
    kitFrOn: false, kitFrCrumb: "", kitFrCrumbHref: "", kitFrCrumbJob: "", kitFrCrumbTab: "", kitFrTitle: "", kitFrSub: "", kitFrActs: [], kitFrHasMore: false, kitFrMoreX: "false", kitFrMoreOpen: noop,
    kitOn: {}, kitFrMore: [], kitFrWhoAv: "background:#ECEEF2;color:#3B4A5A", kitFrWhoInit: "?", kitFrWho: "", kitFrNextText: "", kitFrDueCls: "kit-due", kitFrDue: "", kitFrCanStrip: false,
    kitFrDone: noop, kitFrChange: noop, kitFrCanReassign: false, kitFrReassign: noop, kitFrTabsList: [], kitFrStepName: "", kitFrTrack: [], kitFrEmpty: false, kitFrFirst: { title: "", text: "" }, kitJobId: "",
  };
}

const shellKeys = (office: Bag | undefined): Bag => Object.fromEntries(Object.entries(office ?? {}).filter(([k]) => /^(sh|kitAnch$|\$link$)/.test(k)));

function denied(title: string, text: string, link: string): Bag {
  return { shPageDenied: true, shPermTitle: title, shPermText: text, shPermHref: "/pipeline", shPermLink: link };
}

/** The page's bag. While the job is read it draws nothing; a job or a role that cannot open the page draws the permission panel. */
export function paymentsBag(i: PaymentsInput): Bag {
  const base = { ...quiet(), ...shellKeys(i.office) };
  const back = t("Back to Pipeline");
  const { head } = i.data;
  if (!opensPage(i.role) || head === "denied") return { ...base, ...denied(t("Permission needed"), t("Your role does not open this page."), back) };
  if (head === "missing") return { ...base, ...denied(t("Job not found"), t("This job does not exist, or it belongs to another company."), back) };
  if (head === "unavailable") return { ...base, ...denied(t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline."), back) };
  if (head === "loading") return base;
  return { ...base, ...loaded(i, head) };
}

function loaded(i: PaymentsInput, head: Exclude<PageData["head"], string>): Bag {
  const { jobId, ui, act, data, role } = i;
  const zone = i.timeZone;
  const o = typeof data.overview === "string" ? null : data.overview;
  const levels = data.levels;
  const mayOpen = (k: string): boolean => (levels ? (levels[k] ?? "full") !== "none" : true);
  const address = head.address_line ? [head.address_line, head.unit].filter(Boolean).join(", ") : null;
  const retired = head.status === "retired";
  const squares = o ? o.sections.filter((s) => s.measured && s.squares !== null).reduce((n, s) => n + Number(s.squares), 0) : 0;
  const today = i.now ? todayIn(i.now, zone ?? "America/Chicago") : null;
  const frame = frameValues({
    sample: head.sample === true, jobId, jobNumber: head.jobNumber, address,
    sub: [head.jobNumber, wordOf(head.work_type), o?.funding ? `Funding: ${o.funding}` : "", o && o.sections.some((s) => s.measured) ? tp("{1} squares measured", squares.toFixed(2)) : "", head.lead_source ? `Source: ${headSourceWord(head, wordOf)}` : ""],
    step: { id: o ? (retired ? "lost-dead" : o.step.id) : "", label: o ? (retired ? "Lost & Dead" : o.step.label) : "" },
    accountable: o?.step.accountable?.name ?? null, next: o?.step.due?.text ?? null, due: o?.step.due?.on ?? null, today,
    mayOpen, moreOpen: false, moreToggle: noop, menuKey: act.menuKey, moreItems: [],
  });
  const frameBag: Bag = {
    ...frame,
    kitFrCrumbTab: t("Payments"),
    kitFrTabsList: JOB_TABS.filter(([k]) => mayOpen(k)).map(([k, label]) => frameTab({ id: k, label, href: projectTabHref(k, jobId) }, "payments", [])),
    ...(o ? {} : { kitFrTrack: [], kitFrStepName: "" }),
  };
  // Unknown is not a fact: while the Overview is not read (loading, failed or denied) the funding line stays empty. A read Overview with no funding says
  // "unknown", as the Overview page does: no table stores a funding choice yet (server/project-overview.ts), so "not chosen" would state a decision nobody made.
  const funding = !o ? "" : o.funding ? `Funding: ${o.funding}` : t("Funding: unknown");
  const common: Bag = { ...frameBag, shPageOk: true, kitFrFull: true, pgOverHref: `/projects/${encodeURIComponent(jobId)}`, pgAgrHref: `/projects/${encodeURIComponent(jobId)}/agreement`, pgFunding: funding };

  if (!readsLedger(role)) return { ...common, ...otherRole(i, o ? { funding: o.funding ?? "" } : null, head.jobNumber) };
  return { ...common, ...owner(i, head.jobNumber, today, zone) };
}

// ---------- every role but the Owner and an Admin ----------

/** The word and, where the role may read them, the schedule's amounts. The ledger is not here: no role but the Owner's office reads it. */
function otherRole(i: PaymentsInput, overview: { funding: string } | null, jobNumber: string): Bag {
  const b = i.data.balance;
  if (b === "loading" || b === "skipped") return {};
  if (b === "denied") return denied(t("Permission needed"), t("Your role does not open this page."), t("Back to Pipeline"));
  if (b === "missing") return denied(t("Job not found"), t("This job does not exist, or it belongs to another company."), t("Back to Pipeline"));
  if (b === "unavailable") return denied(t("Could not load the job"), t("Try again in a moment, or go back to the Pipeline."), t("Back to Pipeline"));
  const word = b.balance.word;
  if (i.role === "general_contractor") {
    // The insurance line is drawn only when the Overview was read and says insurance; with no Overview read the line stays hidden (it is not claimed false).
    return { pgGc: true, pgGcWord: word, pgGcIns: !!overview && low(overview.funding) === "insurance", pgGcFund: t("Funding: insurance") };
  }
  // The server sends a `schedule` to Sales only on their own job (and to the Project manager on every job): `known: false` is a schedule not entered yet.
  const sent = !!b.schedule;
  const sch = b.schedule && b.schedule.known ? b.schedule.installments : null;
  const rows = sch ? sch.map((x) => ({ name: INST_WORD[x.kind], amount: dollarText(x.amount), upon: x.dueUpon + (x.dueOn ? " · " + tp("due {1}", dayText(x.dueOn)) : "") })) : [];
  const pgCom = i.role === "estimator" ? commissionCard(i.data.commission, i.jobId, "seller") : null;
  return {
    ...(pgCom ? { pgCom } : {}),
    pgSales: true, pgWord: word,
    pgSalesFund: !!sch && !!overview,
    // The design's "Contract {amount} · your job" line (pgSalesAmt) draws only for Sales on their own job when the schedule card does not (the design's
    // `mine && !seeSch`), so the contract never draws twice. With no schedule entered, Sales' read holds no contract, so it reads "unknown".
    pgSalesAmt: i.role === "estimator" && sent && !sch ? t("unknown") : "",
    pgSalesYours: i.role === "estimator" && sent,
    pgSalesSch: { show: !!sch, rows, contract: sch ? tp("Contract {1}", dollarText(sumText(sch.map((x) => x.amount)))) : "", head: tp("Payment schedule, {1}", jobNumber) },
  };
}

// ---------- the Owner and an Admin ----------

function owner(i: PaymentsInput, jobNumber: string, today: string | null, zone: string | undefined): Bag {
  const { jobId, ui, act, data } = i;
  const p = data.payments;
  if (p === "loading" || p === "skipped" || p === "unavailable" || p === "missing" || p === "denied") return { pgOwnerOn: true };
  if (!isExecuted(p)) {
    return { pgOwnerOn: true, pgPre: true, pgPreLine: tp("Nothing is owed and nothing can be recorded on {1} until then.", jobNumber) };
  }
  const agreementRead = typeof data.agreement === "string" ? null : data.agreement;
  const deliveries = typeof data.deliveries === "string" ? null : data.deliveries.deliveries;
  const manage = p.can.manage && p.agreement.state === "executed";
  const sched = p.schedule.known ? p.schedule : null;
  const events = p.events.filter((e) => e.mode === "manual");
  const chains = chainsOf(events);
  const S = p.summary as Executed["summary"] & { credited?: string };
  const hasInvoice = (k: InstallmentKind) => p.documents.some((d) => d.kind === "invoice" && d.installment === k);
  const invDay = (k: InstallmentKind) => p.documents.find((d) => d.kind === "invoice" && d.installment === k)?.issuedOn ?? "";
  const per = (k: InstallmentKind) => S.perInstallment[k] as Executed["summary"]["perInstallment"][InstallmentKind] & { credited?: string };
  const paid = (k: InstallmentKind) => {
    const x = per(k).isPaid;
    return x.known && x.value;
  };
  const partOf = (k: InstallmentKind): string => {
    const mine = [...chains.values()].filter((c) => c.root.installment === k);
    if (mine.some((c) => c.status === "held")) return t("held by mortgage company");
    if (mine.some((c) => c.status === "released")) return t("released, not yet settled");
    if (mine.some((c) => c.status === "pending")) return t("not yet cleared");
    return dollars(per(k).paid) > 0n ? t("part paid") : "";
  };
  const open = ui.sheet;
  const busy = ui.busy;
  const setF = (k: string, v: string) => act.field(k, v);
  const pgIn: Record<string, (e: { target?: { value?: string } } | string) => void> = {};
  const pgErr: Record<string, string> = {};
  const pgBad: Record<string, string> = {};
  for (const k of ["a0", "a1", "a2", "u0", "u1", "u2", "o0", "o1", "o2", "amt", "date", "tender", "ref", "why", "what", "inst", "payer", "how", "to", "text", "day", "note"]) {
    pgIn[k] = (e) => setF(k, typeof e === "string" ? e : e?.target?.value ?? "");
    pgErr[k] = ui.err[k] ?? "";
    pgBad[k] = ui.err[k] ? "true" : "false";
  }
  const F = ui.f;
  const opts = (key: string, list: Array<[string, string]>) => list.map(([v, label]) => ({ label, pressed: F[key] === v ? "true" : "false", pick: () => setF(key, v) }));

  // ---- the schedule card
  const filt = ui.filter;
  const chosen = filt.startsWith("inst:") ? filt.slice(5) : "";
  const names = INSTALLMENTS.map((k) => INST_WORD[k]);
  // The status pill is narrow (the design's own sample reads "Invoiced Nov 9, not paid"): a day in this year is said without the year, so it fits at 390 px; another year keeps it.
  const dayShort = (d: string): string => (today && d.slice(0, 4) === today.slice(0, 4) ? dayText(d).replace(/, \d{4}$/, "") : dayText(d));
  const schRows = INSTALLMENTS.map((k, n) => {
    const row = sched?.installments[n];
    const part = partOf(k);
    const isPaid = paid(k);
    const status = !sched ? t("Unknown") : isPaid ? t("Paid") : hasInvoice(k) ? tp("Invoiced {1}, {2}", dayShort(invDay(k)), part || t("not paid")) : part ? cap(part) : t("Not invoiced");
    const has = events.some((e) => e.installment === k);
    const name = INST_WORD[k];
    const on = chosen === name;
    return {
      name, amount: row ? dollarText(row.amount) : t("unknown"), upon: (row?.dueUpon ?? "") + (row?.dueOn ? " · " + tp("due {1}", dayText(row.dueOn)) : ""), status, canFilter: has, noFilter: !has, on: on ? "true" : "false",
      cls: "kit-pill pg-chipb sv-f" + (isPaid ? " is-sent" : ""), aria: tp("{1}: {2}. Show its ledger rows", name, status), waiver: k !== "deposit",
      pick: () => act.setFilter(on ? "" : `inst:${name}`),
      // The pay link is not drawn: the payment service is off (A38b).
      link: false, linkLabel: "", linkAria: "", linkX: "false", linkGo: noop, linkRec: "", hasRec: false, recOnly: false,
    };
  });
  const locked = hasInvoice("deposit") || hasInvoice("progress") || hasInvoice("final") || events.length > 0;
  const schHead = sched ? tp("Schedule {1}", sched.number) + (sched.createdAt ? " · " + tp("entered {1}", dayText(sched.createdAt.slice(0, 10))) : "") + (sched.supersedesId ? " · " + tp("schedule {1} kept on file", sched.number - 1) : "") : t("No schedule");
  const chip = (id: string, name: string, who: string, status = "Unset") => settingChip({ id, name, who, status }, false, () => act.go("/settings"));
  const owners = t("the Owner or an Admin");

  // ---- the schedule sheet
  const typed = INSTALLMENTS.map((_k, n) => F["a" + n] ?? "");
  const pgSchF = INSTALLMENTS.map((k, n) => ({
    name: INST_WORD[k], aid: "pg-f-a" + n, uid: "pg-f-u" + n, oid: "pg-f-o" + n, a: F["a" + n] ?? "", u: F["u" + n] ?? "", o: F["o" + n] ?? "", ain: pgIn["a" + n], uin: pgIn["u" + n], oin: pgIn["o" + n],
    aerr: pgErr["a" + n], uerr: pgErr["u" + n], oerr: pgErr["o" + n], abad: pgBad["a" + n], ubad: pgBad["u" + n], obad: pgBad["o" + n],
  }));
  const amts = typed.map((x) => amountOf(x));
  const sumLine = (() => {
    const known = amts.filter((x): x is string => x !== null);
    const total = known.length ? dollarText(sumText(known)) : "";
    if (amts.some((x) => x === null)) return tp("Sum so far {1} · enter all three amounts", total || t("unknown"));
    return sumText(amts as string[]) === S.contract ? tp("Sum {1} · matches the contract", total) : tp("Sum {1} · does not match the contract ({2})", total, dollarText(S.contract));
  })();

  // ---- the money states and the ledger rows
  const inSet = (fn: (c: Chain) => boolean) => (e: EventView) => {
    const c = chainOf(chains, e);
    return !!c && fn(c);
  };
  const instOk = (e: EventView, f: (k: InstallmentKind) => boolean) => f(e.installment);
  const maybe = (m: { known: true; value: string } | { known: false; reason: string }) => (m.known ? { v: dollarText(m.value), unknown: false, reason: "" } : { v: t("unknown"), unknown: true, reason: m.reason });
  const STATS: Array<[string, string, { v: string; unknown: boolean; reason: string }, string, (e: EventView) => boolean]> = [
    ["contract", t("Contract"), maybe({ known: true, value: S.contract }), "", () => true],
    ["collected", t("Collected"), maybe({ known: true, value: S.collected }), "", (e) => ["settled", "refund", "reversal"].includes(e.kind)],
    ["pending", t("Pending"), maybe({ known: true, value: S.pending }), t("not yet cleared"), inSet((c) => c.status === "pending" || c.status === "released")],
    ["failed", t("Failed"), maybe({ known: true, value: S.failed }), "", inSet((c) => c.status === "failed")],
    ["held", t("Held by mortgage company"), maybe({ known: true, value: S.heldByMortgagee }), t("not paid"), inSet((c) => c.status === "held")],
    ["refunded", t("Refunded"), maybe({ known: true, value: S.refunded }), "", (e) => e.kind === "refund"],
    ["reversed", t("Reversed"), maybe({ known: true, value: S.reversed }), "", (e) => e.kind === "reversal"],
    ["invoiced", t("Invoiced"), maybe({ known: true, value: S.invoiced }), "", (e) => instOk(e, hasInvoice)],
    ["receivable", t("Receivable"), maybe({ known: true, value: S.receivable }), "", (e) => instOk(e, (k) => hasInvoice(k) && !paid(k))],
    ["notinv", t("Remaining not invoiced"), maybe(S.remainingNotInvoiced), t("not a receivable until invoiced"), (e) => instOk(e, (k) => !hasInvoice(k))],
    ["outstanding", t("Outstanding"), maybe({ known: true, value: S.outstanding }), "", (e) => instOk(e, (k) => !paid(k))],
    ["overpaid", t("Overpaid"), maybe({ known: true, value: S.overpaid }), "", () => false],
    // Simulated money is not money: its figure reads with those words and never stands as a plain amount (the old screen's tile; its entries are not ledger rows).
    ["simulated", t("Simulated"), maybe({ known: true, value: S.simulated }), t("not money"), () => false],
    ["credited", t("Credited"), maybe(S.credited ? { known: true, value: S.credited } : { known: false, reason: "" }), "", () => false],
    ["payout", t("Payout"), { v: t("unknown"), unknown: true, reason: S.payout.reason }, S.payout.reason, () => false],
  ];
  // A cancelled agreement owes nothing more: the three owed figures read in words, as the old screen's money states did, and no dollar figure is drawn for them (the refund card holds what is owed back).
  const gone = (key: string) => p.agreement.state === "cancelled" && (key === "receivable" || key === "notinv" || key === "outstanding");
  const pgStats = STATS.map(([key, label, m, note, _pred]) => {
    const on = filt === key;
    const words = gone(key);
    const value = words ? t("not owed - agreement cancelled") : m.v;
    return {
      label, value, note: words ? t("see the refund panel") : m.unknown && key !== "payout" ? (m.reason || t("no schedule yet")) : note, vcls: "pg-stat-v" + (m.unknown || words ? " is-word" : ""), on: on ? "true" : "false",
      aria: tp("{1}, {2}. Show the ledger rows behind it", label, value), pick: () => act.setFilter(on ? "" : key),
    };
  });
  const stat = STATS.find((x) => x[0] === filt);
  const pred = stat ? stat[4] : chosen ? (e: EventView) => INST_WORD[e.installment] === chosen : () => true;
  const sorted = events.slice().sort((a, b) => (a.occurredOn === b.occurredOn ? a.recorded.at.localeCompare(b.recorded.at) : a.occurredOn.localeCompare(b.occurredOn)));
  const shown = sorted.filter(pred);
  const label = stat ? stat[1] : chosen ? tp("the {1} installment", low(chosen)) : "";
  const byId = new Map(events.map((e) => [e.id, e]));
  const rowsList = shown.map((e) => {
    const root = e.relatesTo ? byId.get(e.relatesTo) : undefined;
    const payer = PAYER[e.payerType] ? tp("Received from the {1}", PAYER[e.payerType]!) : "";
    // Follow-ups only for the Owner or an Admin (p.can.manage), by the rules the old screen used (rowActions): the entry that can still be settled, failed, released, refunded or reversed.
    const inst = low(INST_WORD[e.installment]);
    const amt = dollarText(e.amount);
    const ARIA: Record<string, string> = {
      settled: tp("Record that the {1} payment of {2} settled", inst, amt), failed: tp("Record that the {1} payment of {2} failed", inst, amt),
      released_by_mortgagee: tp("Record that the mortgage company released the {1} payment of {2}", inst, amt),
      refund: tp("Refund part or all of the {1} payment of {2}", inst, amt), reversal: tp("Reverse the {1} payment of {2}", inst, amt),
    };
    const LABEL: Record<string, string> = { settled: t("Settled…"), failed: t("Failed…"), released_by_mortgagee: t("Released…"), refund: t("Refund…"), reversal: t("Reverse…") };
    const acts = p.can.manage
      ? rowActions(e, p.events).map((a) => ({ label: LABEL[a.kind]!, aria: ARIA[a.kind]!, go: () => act.open(a.kind === "refund" || a.kind === "reversal" ? "ref" : "fol", { f: { date: today ?? "" }, follow: { id: e.id, kind: a.kind } }) }))
      : [];
    const meta = e.kind === "released_by_mortgagee" ? tp("Released by the mortgage company · {1}", payer) : e.kind === "refund" ? tp("Refunded to the {1}", PAYER[e.payerType] ?? "") + (e.tender ? ` · ${e.tender}` : "") : [payer, e.tender ?? "", e.reference ? tp("ref {1}", e.reference) : ""].filter(Boolean).join(" · ");
    // The generated ledger row has no link key: the receipt this entry made is named in the row's meta line, and its PDF opens from the Documents card.
    const receipt = p.documents.find((d) => d.kind === "receipt" && d.paymentEventId === e.id);
    const metaLine = [cap(meta), receipt ? tp("Receipt: {1}, under Documents", low(docName(receipt.kind, INST_WORD[receipt.installment]))) : ""].filter(Boolean).join(" · ");
    return {
      kind: KIND[e.kind], pill: PILL[e.kind], amount: dollarText(e.amount), inst: INST_WORD[e.installment], on: dayText(e.occurredOn), meta: metaLine, hasMeta: !!metaLine,
      by: tp("Recorded {1} by {2}", momentText(e.recorded.at, zone), e.recorded.name ?? t("a former member")),
      fee: false, feeLabel: "", feeAria: "", feeGo: noop,
      linked: root ? tp("Follows the {1} entry: {2} · {3} · {4}", dayText(root.occurredOn), low(KIND[root.kind]), dollarText(root.amount), low(INST_WORD[root.installment])) : "",
      acts, hasActs: acts.length > 0,
    };
  });

  // ---- documents
  const docTitle = (d: PaymentDocumentView) => docName(d.kind, INST_WORD[d.installment]);
  const docs = p.documents.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  // `amount` is null only on an invoice, by the table's rule (db/migrations/018_payment_documents.sql: an invoice has paid-to-date and due-now, a
  // receipt and a credit memo always an amount), so an invoice line carries no amount rather than "unknown".
  // The server's `send` entry decides (consent, stop, opt-out, do-not-contact, the Spanish hold, a settled invoice): a channel it did not offer has no button (keys
  // `sendE` and `sendT`), and no entry means no controls.
  const sendKeys = (d: PaymentDocumentView) => {
    const s = (d as PaymentDocumentView & { send?: PaperSend }).send;
    const has = { email: p.can.manage && Boolean(s?.email?.recipients.length), text: p.can.manage && Boolean(s?.text?.recipients.length) };
    return { sendE: has.email, sendT: has.text, email: () => act.send(d.id, "email"), text: () => act.send(d.id, "text"), sendMail: tp("Send the {1} by email", low(docTitle(d))), sendText: tp("Send the {1} by text", low(docTitle(d))) };
  };
  // The old document card's facts, in the row's own `asks` line (the design draws it under the title): an invoice's Due now, Paid to date and Credited (the server's figures, a
  // figure not sent is skipped), and the reason a number is not assigned yet (the design's "Number: not assigned" text and the NUM-1 chip stay).
  const docFacts = (d: PaymentDocumentView): string => {
    const credited = (d as PaymentDocumentView & { credited?: string | null }).credited;
    const figures = d.kind === "invoice" ? [d.dueNow !== null ? tp("Due now on this invoice {1}", dollarText(d.dueNow)) : "", d.paidToDate !== null ? tp("Paid to date {1}", dollarText(d.paidToDate)) : "", credited && credited !== "0.00" ? tp("Credited to date {1}", dollarText(credited)) : ""] : [];
    return [...figures, d.number === null ? tp("Number not yet assigned: {1}", d.numberUnknownReason) : ""].filter(Boolean).join(" · ");
  };
  const docRows = docs.map((d) => ({
    title: docTitle(d), line: [DOC_KIND[d.kind], INST_WORD[d.installment], d.issuedOn ? dayText(d.issuedOn) : "", d.amount ? dollarText(d.amount) : ""].filter(Boolean).join(" · "),
    href: d.pdfUrl, aria: tp("Open the {1}", low(docTitle(d))), fp: tp("Fingerprint {1}…{2}", d.sha256.slice(0, 4), d.sha256.slice(-4)),
    rec: "", hasRec: false, ...sendKeys(d),
    credit: d.kind === "invoice" && p.can.manage, creditAria: tp("Credit memo on the {1} invoice", low(INST_WORD[d.installment])), creditX: open === "cred" && ui.creditFor === d.id ? "true" : "false",
    creditGo: () => act.open("cred", { creditFor: d.id }), asks: docFacts(d),
  }));
  const instChosen = INSTALLMENTS.find((k) => INST_WORD[k] === F.inst) ?? null;
  const invFor = instChosen ? p.documents.find((d) => d.kind === "invoice" && d.installment === instChosen) : undefined;
  const cancelled = p.agreement.state === "cancelled";
  const pgIv = {
    opts: INSTALLMENTS.map((k, n) => ({ label: INST_WORD[k] + (sched ? ` · ${dollarText(sched.installments[n]!.amount)}` : "") + (hasInvoice(k) ? " · " + tp("invoiced {1}", dayText(invDay(k))) : ""), pressed: F.inst === INST_WORD[k] ? "true" : "false", pick: () => setF("inst", INST_WORD[k]) })),
    pick: !!instChosen, again: !!invFor, fresh: !invFor, againText: invFor ? tp("Already invoiced {1}.", dayText(invFor.issuedOn)) : "", againHref: invFor?.pdfUrl ?? "", againAria: instChosen ? tp("Open the {1} invoice", low(INST_WORD[instChosen])) : t("Open the invoice"),
    lines: instChosen && sched ? [{ k: t("Contract"), v: dollarText(S.contract) }, { k: tp("{1} installment", INST_WORD[instChosen]), v: dollarText(sched.installments[INSTALLMENTS.indexOf(instChosen)]!.amount) }, { k: t("Paid on it so far"), v: dollarText(per(instChosen).paid) }, ...(per(instChosen).credited === undefined ? [] : [{ k: t("Credited on it"), v: dollarText(per(instChosen).credited!) }])] : [],
    x: open === "inv" ? "true" : "false", can: manage && !!sched, no: manage && !sched, cut: cancelled, label: busy ? t("Creating…") : t("Create invoice"),
  };
  const creditDoc = p.documents.find((d) => d.id === ui.creditFor);
  const pgCr = { title: creditDoc ? tp("Credit memo on the {1} invoice", low(INST_WORD[creditDoc.installment])) : t("Credit memo"), asks: creditDoc ? tp("This invoice asked for {1} when it was made.", creditDoc.dueNow ? dollarText(creditDoc.dueNow) : t("unknown")) : "", label: busy ? t("Creating…") : t("Create credit memo") };

  // ---- hand-overs (from the delivery rows alone)
  const contacts = agreementRead ? payerContacts(agreementRead.contacts) : [];
  const docOf = (id: string | null | undefined) => (id ? p.documents.find((d) => d.id === id) : undefined);
  // When the deliveries or the agreement page could not be read, the list is not drawn as "none" and Save is held with the reason (unknown is not none).
  const readsOk = !!agreementRead && !!deliveries;
  const handRows = (deliveries ?? []).filter((d) => MONEY_PURPOSE.has(d.purpose)).map((d) => handRow(d, docOf(d.paymentDocumentId), manage, act, zone, today, ui.handId));
  // Payment reminders (PG-69, Question 57): a draft hand-over for the Owner or an Admin to review, never sent by itself. The next reminder day is the server's own word
  // ("not set" while Carson has signed no cadence): no 7, 21 or 45 days, no cap and no skip are drawn or worked out here.
  const next = (p as Executed & { reminder?: { nextDay?: { known: boolean; value?: string } } }).reminder?.nextDay;
  const nextText = !next ? t("unknown") : next.known && next.value ? dayText(next.value) : t("not set");
  // One reminder is one row per recipient (server/deliveries.ts, moneyDelivery), all inserted in one transaction: they share the invoice, the maker and the creation
  // moment. "Handed over so far" counts those batches, not the rows, so a reminder handed to two people counts once.
  const handedOf = (docId: string): number => new Set((deliveries ?? []).filter((x) => x.purpose === "payment_reminder" && x.paymentDocumentId === docId && (x.status === "sent" || x.status === "handed")).map((x) => (x.created ? `${x.created.userId}|${x.created.at}` : x.id))).size;
  // The next reminder day is the job's, not the invoice's: it is said once, on the first outstanding row, and says so.
  const remRows = !manage || !readsOk ? [] : p.documents.filter((d) => d.kind === "invoice" && !paid(d.installment)).map((d, n) => {
    const handed = handedOf(d.id);
    const inst = INST_WORD[d.installment];
    return {
      what: tp("Payment reminder · {1}", inst), to: "", state: t("Outstanding"), pill: "kit-pill", hasActs: true,
      line: n === 0 ? tp("Next reminder day for this job: {1}. Handed over so far: {2}.", nextText, handed) : tp("Handed over so far: {1}.", handed),
      acts: [{ label: t("Draft a reminder…"), aria: tp("Draft the {1} payment reminder", low(inst)), popup: "dialog", x: open === "hand" && F.what === `rem:${d.id}` ? "true" : "false", go: () => act.open("hand", { f: { what: `rem:${d.id}` } }) }],
    };
  });
  const hOpts: Array<[string, string]> = [
    ...p.documents.map((d): [string, string] => [`doc:${d.id}`, docTitle(d)]),
    ...p.documents.filter((d) => d.kind === "invoice").map((d): [string, string] => [`rem:${d.id}`, tp("Payment reminder, {1}", low(INST_WORD[d.installment]))]),
  ];
  const pgHo = {
    what: hOpts.map(([v, label]) => ({ label, pressed: F.what === v ? "true" : "false", pick: () => setF("what", v) })), none: !hOpts.length,
    to: contacts.map((c) => ({ label: c.name, checked: F["to:" + c.projectContactId] === "true" ? "true" : "false", pick: () => setF("to:" + c.projectContactId, F["to:" + c.projectContactId] === "true" ? "false" : "true") })),
    // The re-pin key (A34d2): "Hand over in person…" is drawn unless the agreement is cancelled, where no hand-over can be made (a click that gets through still says so, and Save refuses).
    x: open === "hand" ? "true" : "false", on: !cancelled, label: busy ? t("Saving…") : t("Save draft"),
  };

  // ---- the rail: waiting entries and the lien card, drawn from the read with no control (A34d)
  const waits = [...p.waiting, ...p.conflicts].map((w) => {
    const line = waitLine(w.reason, w.detail);
    return { what: waitWhat(w), why: line.detail ? `${line.label}. ${line.detail}` : line.label };
  });
  const L = p.lien;
  const lienUnknown = !L.lienDeadline.known;
  const actName = ({ fol: t("Recording this entry"), ref: ui.followKind === "reversal" ? t("Recording a reversal") : t("Recording a refund"), sch: t("Saving the schedule"), pay: t("Recording a payment"), inv: t("Creating an invoice"), cred: t("Creating a credit memo"), wd: t("Recording a work day"), hand: t("Saving a hand-over") } as Record<string, string>)[open] ?? "";
  const online = i.online !== false;
  const first = !sched && events.length === 0;
  // The two buttons on the frame (the design's pgFrameActs): Create invoice first while nothing is recorded and an installment has none, then Record payment. A cancelled agreement has neither.
  const nextInvoice = INSTALLMENTS.find((k) => !hasInvoice(k) && !paid(k));
  const frameBtns = frameActions(
    manage && sched
      ? [
          ...(nextInvoice && events.length === 0 ? [{ label: t("Create invoice…"), popup: "dialog", go: () => act.open("inv", { f: { inst: INST_WORD[nextInvoice] } }) }] : []),
          { label: t("Record payment…"), popup: "dialog", go: () => act.open("pay", { f: { date: today ?? "" } }) },
        ]
      : [],
  );
  const instHint = instChosen && sched ? tp("{1} is scheduled at {2}; {3} collected on it so far.", INST_WORD[instChosen], dollarText(sched.installments[INSTALLMENTS.indexOf(instChosen)]!.amount), dollarText(per(instChosen).paid)) : "";

  // ---- the follow-up sheets (PG-63, PG-64) and the Refund card
  const follow = followSheet(p, ui, busy, today);
  const owed = p.refund?.owed;
  const dueBy = p.refund?.dueBy;
  // Unknown is not $0.00: an owed amount or a due day the server did not know reads "unknown".
  const refundCard = {
    on: p.agreement.state === "cancelled" && !!p.refund,
    owed: owed?.known ? dollarText(owed.value) : t("unknown"),
    due: dueBy?.known ? dayText(dueBy.value) : t("unknown"),
    // The design's behaviour: a notice that no approved rule exists. Nothing is written.
    restock: () => act.notice(t("Restocking and emergency-repair amounts kept from a refund have no approved rule yet. Counsel sets it.")),
  };

  const pgCom = commissionCard(data.commission, jobId, "owner");
  return {
    ...(pgCom ? { pgCom } : {}),
    pgOwnerOn: true, pgFull: true, pgPre: false,
    kitFrActs: frameBtns, kitFrHasActs: frameBtns.length > 0,
    kitChips: { MNY7: chip("MNY-7", t("Deposit cap"), owners), NUM1: chip("NUM-1", t("Document numbers"), owners), CLK9: chip("CLK-9", t("Lien deadline"), t("counsel"), "Provisional") },
    pgSch: { rows: schRows, none: !sched, lock: !!sched && locked, canEdit: manage && !locked, btn: sched ? t("Replace the schedule…") : t("Enter the installment schedule…"), title: sched ? t("Replace the installment schedule") : t("Enter the installment schedule"), x: open === "sch" ? "true" : "false", head: schHead, co: "", intro: tp("Contract {1}. The three amounts must add up to it.", dollarText(S.contract)) },
    pgSchF, pgSumLine: sumLine, pgSchOpen: () => act.open("sch", { f: schedForm(sched) }), pgSchSave: act.save, pgCapOpen: () => act.go("/settings"),
    pgWaiver: { ...chip("", t("Lien waiver wording"), t("counsel")), },
    pgCanPay: false, pgNoPay: manage && !sched, pgPayOpen: () => act.open("pay", { f: { date: today ?? "" } }), pgPayX: open === "pay" ? "true" : "false", pgPayTitle: tp("Record payment · {1}", jobNumber), pgPaySave: act.save, pgRecLabel: busy ? t("Recording…") : t("Record"),
    pgReady: !first, pgFirst: first, pgEmpty: !first && events.length === 0,
    pgFiltered: !!label, pgFiltLabel: label, pgFiltCount: tp("{1} of {2} rows shown", shown.length, events.length), pgFiltClear: () => act.setFilter(""),
    pgHasRows: shown.length > 0, pgFiltNone: !!label && !shown.length && events.length > 0,
    pgFiltNoneText: filt === "payout" ? t("No pay-page payment has cleared, so no rows sit behind Payout.") : filt === "credited" ? t("Credits are credit memos, not ledger rows. They are listed with the documents.") : filt === "simulated" ? t("Simulated entries are not money and are not ledger rows.") : "", pgFiltNoneGen: filt !== "payout" && filt !== "credited" && filt !== "simulated",
    pgRowsList: rowsList, pgStats, pgF: F, pgIn, pgErr, pgBad, pgMsg: ui.msg,
    pgOptWhat: opts("what", [["settled", t("Settled, money received")], ["pending", t("Pending, not yet cleared")], ["held", t("Held by mortgage company")]]),
    pgOptInst: opts("inst", sched ? names.map((n): [string, string] => [n, n]) : []), pgInstHint: instHint,
    pgOptPayer: opts("payer", [["Homeowner", t("Homeowner")], ["Insurance company", t("Insurance company")], ["Mortgage company", t("Mortgage company")]]),
    pgHold: busy || !online || !readsOk, pgOffLine: !online && actName ? tp("{1} needs a connection. Nothing was saved.", actName) : !readsOk && actName ? UNREAD_LINE : "", pgSaveLabel: busy ? t("Saving…") : t("Save schedule"),
    pgIv, pgIvTitle: tp("Create invoice · {1}", jobNumber), pgInvOpen: () => act.open("inv", { f: { inst: INST_WORD[(INSTALLMENTS.find((k) => !hasInvoice(k)) ?? "deposit") as InstallmentKind] } }), pgInvSave: act.save,
    pgDocRows: docRows, pgDocNone: !docRows.length, pgCr, pgCredSave: act.save,
    // The payment service is off: no sentence offers a pay link or a card (A34a, A38b).
    pgHowPay: "", pgHowHeldOn: false, pgHowHeld: "",
    pgHandRows: [...remRows, ...handRows], pgHandNone: readsOk && !handRows.length && !remRows.length, pgHo, pgHoX: open === "hand" ? "true" : "false", pgHoTitle: tp("Hand over in person · {1}", jobNumber), pgHandOpen: cancelled ? () => act.notice(t("A hand-over cannot be made on a cancelled agreement.")) : () => act.open("hand", { f: {} }), pgHandSave: act.save,
    pgFx: follow.fx, pgFollowSave: act.save, pgRefundSave: act.save, pgRf: refundCard,
    pgWait: waits, pgWaitNone: !waits.length, pgWaitSome: waits.length > 0,
    pgWd: {
      rows: L.workDays.map((w) => {
        const day = dayText(w.day);
        const fix = manage && !w.superseded && isWorkDay(w);
        return { day, note: w.note ?? "", hasNote: !!w.note, struck: w.superseded, live: !w.superseded, fix, fixAria: fix ? tp("Correct the work day {1}", day) : "", fixGo: fix ? () => act.open("wd", { f: { day }, workFix: w.id }) : noop };
      }), none: !L.workDays.length, add: manage, addGo: () => act.open("wd", { f: {} }),
      unknown: lienUnknown, line: L.lienDeadline.known ? tp("Last day of work {1} · Lien deadline {2}", L.lastWorkDay.known ? dayText(L.lastWorkDay.value) : t("not recorded"), dayText(L.lienDeadline.value)) : "", used: L.lienDeadline.known ? L.lienDeadlineLabel : "",
      howGo: () => act.go("/settings"), howX: "false", ...proposedDay(i, zone, online, busy),
    },
    ...workSheet(i, L, ui, pgIn, pgErr, pgBad, F, busy, online, readsOk, actName),
    ...returnSheet(i, F, busy, online),
    shp: { P68: open === "wd", PG61: open === "sch", PG62: open === "pay", PG65: open === "inv", PG66: open === "cred", PG67: open === "hand", PG63: open === "fol", PG64: open === "ref", PG69: false, PGPAY: false, PGCLAIM: false, K6: open === "ret" }, shCloseBtn: act.close, shScrim: act.close,
  };
}

/** The open proposal a General contractor made (GET /api/projects/:id/work-day-proposals), or null: none open, or the read is not here. */
const openProposal = (i: PaymentsInput) => (!i.data.proposals || typeof i.data.proposals === "string" ? null : i.data.proposals.proposals.find((p) => p.status === "open") ?? null);

/**
 * The lien card's proposed day (the design's `pgWd.prop` block). The read sends no name for the proposer, so the line says the role; the Owner or an Admin accepts it or returns it
 * with a reason. Accept is held while a press runs and while offline. A proposed day never moves the lien deadline until it is accepted (the server records the work day then).
 */
function proposedDay(i: PaymentsInput, zone: string | undefined, online: boolean, busy: boolean) {
  const p = openProposal(i);
  const quiet = { prop: false, propLine: "", propNote: "", propHasNote: false, propOwner: false, propNot: false, accept: noop, ret: noop, off: false };
  if (!p) return quiet;
  return {
    prop: true, propNot: true,
    propLine: tp("Proposed by the General contractor on {1}: {2}", dayText(todayIn(new Date(p.proposedAt), zone ?? "America/Chicago")), dayText(p.day)),
    propHasNote: !!p.note, propNote: p.note ? `“${p.note}”` : "",
    propOwner: i.role === "owner_admin",
    accept: () => i.act.wdAccept(p.id), ret: () => i.act.open("ret", { f: {}, workFix: p.id }), off: busy || !online,
  };
}

/** The reason dialog (K6) for Return…: the reason is typed (1 to 500 characters), nothing is sent until it is given, and the server's sentence for a refusal shows in the dialog. */
function returnSheet(i: PaymentsInput, F: Record<string, string>, busy: boolean, online: boolean): Bag {
  const { ui, act } = i;
  if (ui.sheet !== "ret") return {};
  const text = F.text ?? "";
  const ask = { title: t("Return the proposed day"), label: t("Why it goes back to the General contractor"), confirm: t("Return"), hint: t("The day is not counted and the lien deadline does not move.") };
  return {
    kitSheetK: true, kitSheetId: "K6", kitSheetTitle: ask.title, kitSheetW: "width:420px", kitCloseAria: t("Close the return sheet"),
    kitOn: { K6: true, P68: false }, kitR: reasonView(ask, { text }, () => noop), kitF: { text }, kitBad: { text: ui.err.reason ? "true" : "false" }, kitErr: { list: "", text: ui.err.reason ?? "" },
    kitIn: { text: (e: { target?: { value?: string } }) => act.field("text", (e?.target?.value ?? "").slice(0, 500)) }, kitMsg: ui.msg, kitStale: false,
    kitOffHold: busy || !online, kitOffLine: !online ? tp("{1} needs a connection. Nothing was saved.", t("Returning a work day")) : "", kitRConfirm: act.wdReturn,
  };
}

/** The work-day sheet (P-68, the shell's own sheet): the keys it reads, drawn only while it is open. The server's sentence for a refusal shows under the day. */
function workSheet(i: PaymentsInput, L: Executed["lien"], ui: UiState, pgIn: Record<string, (e: { target?: { value?: string } } | string) => void>, pgErr: Record<string, string>, pgBad: Record<string, string>, F: Record<string, string>, busy: boolean, online: boolean, readsOk: boolean, actName: string): Bag {
  const on = ui.sheet === "wd";
  if (!on) return { kitOn: { P68: false } };
  const row = ui.workFor ? L.workDays.find((w) => w.id === ui.workFor && !w.superseded && isWorkDay(w)) : undefined;
  const fix = !!ui.workFor;
  return {
    ...kitLive(i.now ? todayIn(i.now, i.timeZone ?? "America/Chicago") : null), kitOn: { P68: true }, kitSheetS: true, kitSheetId: "P-68", kitSheetTitle: fix ? t("Correct a work day") : t("Add a work day"), kitSheetW: "width:420px", kitCloseAria: t("Close the work day"),
    kitWd: { fix, old: row ? dayText(row.day) : "", now: tp("Lien deadline now: {1}", L.lienDeadline.known ? dayText(L.lienDeadline.value) : t("unknown")), label: busy ? t("Saving…") : fix ? t("Correct") : t("Add") },
    kitF: F, kitIn: { day: pgIn.day!, note: pgIn.note! }, kitBad: { day: pgBad.day! }, kitErr: { day: pgErr.day || ui.msg },
    kitWdSave: i.act.save, kitOffHold: busy || !online || !readsOk,
    kitOffLine: !online ? tp("{1} needs a connection. Nothing was saved.", actName) : !readsOk ? UNREAD_LINE : "",
  };
}

const FX_WORDS = (): Record<string, { title: string; date: string; note: string; btn: string }> => ({
  settled: { title: t("Settled: {1} payment, {2}"), date: t("Date the money was received"), note: t("Adds a Settled row linked to this payment."), btn: t("Record settled") },
  failed: { title: t("Failed: {1} payment, {2}"), date: t("Date it failed"), note: t("Adds a Failed row linked to this payment. Nothing is collected. No reason is kept with the entry."), btn: t("Record failed") },
  released_by_mortgagee: { title: t("Released: {1} payment, {2}"), date: t("Date the mortgage company released it"), note: t("Adds a Released row linked to this payment. It counts as collected once it is settled."), btn: t("Record released") },
  refund: { title: t("Refund: {1} payment, {2}"), date: t("Date"), note: "", btn: t("Record refund") },
  reversal: { title: t("Reverse: {1} payment, {2}"), date: t("Date"), note: "", btn: t("Record reversal") },
});

/** The key `pgFx` of the two follow-up sheets, from the entry the person chose and the rules the old screen used (`rowActions`). */
function followSheet(p: Executed, ui: UiState, busy: boolean, _today: string | null): { fx: Bag } {
  const hit = ui.sheet === "fol" || ui.sheet === "ref" ? followAction(p.events, ui.followFor, ui.followKind) : undefined;
  const closeAria = t("Close this follow-up");
  if (!hit) return { fx: { closeAria, line: "", title: t("Payment"), dateLabel: t("Date"), note: "", btn: t("Record"), fail: false, refund: false, reverse: false, why: false, left: "", revLine: "", most: "" } };
  const { e, a } = hit;
  const w = FX_WORDS()[a.kind]!;
  const inst = low(INST_WORD[e.installment]);
  const left = a.max ?? a.amount;
  const line = [dayText(e.occurredOn), low(KIND[e.kind]), dollarText(e.amount), inst, PAYER[e.payerType] ?? "", e.tender ?? "", e.reference ? tp("ref {1}", e.reference) : ""].filter(Boolean).join(" · ");
  return {
    fx: {
      line, title: tp(w.title, inst, dollarText(e.amount)), dateLabel: w.date, note: w.note, btn: busy ? t("Recording…") : w.btn, closeAria,
      // The fail sheet's "What happened" input sends nothing (the server keeps no reason), so it is hidden; the sheet's note says so.
      fail: false, refund: a.kind === "refund", reverse: a.kind === "reversal", why: false, left: dollarText(left),
      revLine: dollarText(left) + t(", the full amount still settled. No reason is kept with the entry."), most: tp("At most {1}", dollarText(left)),
    },
  };
}

/** What a hand-over row is about, in the row's own words ("Progress invoice"): the follow-up controls name it. */
export const handWhat = (d: DeliveryView, doc: PaymentDocumentView | undefined): string => {
  const inst = doc ? INST_WORD[doc.installment] : "";
  return d.purpose === "payment_reminder" ? tp("Payment reminder · {1}", inst) : doc ? docName(doc.kind, inst) : cap(d.purpose.replace(/_/g, " "));
};

/** An electronic hand-over (Carson's phone or mailbox) whose link the customer can still open. */
const liveLink = (d: DeliveryView): boolean => !!d.link?.linkId && !d.link.revoked;

/**
 * The hand-overs of a money paper that still have follow-ups the old Payments page offered (DeliveriesLog): an electronic one still handed ("Mark sent now", "It was sent
 * earlier", "Mark failed") and one whose link is still live ("Revoke the link"). Owner/Admin only (`delivery.send`); an in-person hand-over has none.
 */
export function followUps(deliveries: readonly DeliveryView[], canManage: boolean): Array<{ d: DeliveryView; outcome: boolean; revoke: boolean }> {
  if (!canManage) return [];
  return deliveries
    .filter((d) => MONEY_PURPOSE.has(d.purpose) && d.channel !== "in_person")
    .map((d) => ({ d, outcome: d.status === "handed", revoke: liveLink(d) }))
    .filter((x) => x.outcome || x.revoke);
}

/** A hand-over row from one delivery of a money paper: its state is the delivery's own status. */
function handRow(d: DeliveryView, doc: PaymentDocumentView | undefined, manage: boolean, act: Actions, zone: string | undefined, today: string | null, handId: string) {
  const what = handWhat(d, doc);
  const done = d.status === "sent" || d.status === "handed";
  const state = d.status === "draft" ? t("Draft") : d.status === "queued" ? t("Approved") : done ? t("Handed") : statusText(d);
  const who = (p: { name: string | null } | null) => p?.name ?? t("a former member");
  // A time the server did not send is said so, never left as an empty slot ("Sent to the customer, , confirmed by …").
  const sentWhen = momentText(d.sentAt ?? d.handed?.at, zone) || t("time not recorded");
  const line = d.status === "draft" ? tp("Draft saved by {1}, {2}", who(d.created), momentText(d.created?.at, zone))
    : d.status === "queued" ? tp("Approved by {1}, {2}", who(d.approved), momentText(d.approved?.at, zone))
    // An electronic hand-over (Carson's phone or mailbox) is "Sent <time>" once confirmed sent (with who confirmed), and until then "Handed" and awaiting his confirmation
    // (the old delivery log's "Sent <time>, confirmed by …"); only an in-person hand-over is "Handed in person". A failed one gives its reason.
    : d.status === "sent" && d.channel !== "in_person" ? (d.outcome
        ? tp("Sent to the customer, {1}, confirmed by {2}", sentWhen, who(d.outcome))
        : tp("Sent to the customer, {1}", sentWhen))
    : d.status === "handed" && d.channel !== "in_person" ? tp("Handed over by {1}, {2}", who(d.handed ?? d.created), momentText(d.handed?.at ?? d.created?.at, zone)) + ". " + t("Awaiting your confirmation")
    : d.status === "failed" ? tp("Failed to send: {1}", d.failedReason ?? t("unknown"))
    : done ? tp("Handed in person by {1}, {2}", who(d.handed ?? d.created), momentText(d.sentAt ?? d.handed?.at ?? d.created?.at, zone))
    : statusText(d);
  // An electronic hand-over still queued has its one-time message and link held by the server's send: "Mark handed" would discard them, so it is not offered; "Hand off" asks the
  // server to re-check the facts and hand it over (or say why not), and shows the link. Only an in-person hand-over is marked handed here.
  const queuedElectronic = d.status === "queued" && d.channel !== "in_person";
  const acts = !manage ? [] : d.status === "draft" ? [{ label: t("Approve"), aria: t("Approve the hand-over"), popup: "false", x: "false", go: () => act.approve(d.id) }]
    : d.status === "queued" && !queuedElectronic ? [{ label: t("Mark handed"), aria: t("Mark the hand-over handed"), popup: "false", x: "false", go: () => act.handed(d.id) }]
    : queuedElectronic ? [{ label: handId === d.id ? t("Handing off…") : t("Hand off"), aria: tp("Hand off the hand-over to {1}", d.contactName), popup: "false", x: "false", go: () => act.handOff(d.id) }] : [];
  // The customer link's state, on every hand-over that has a link (the old delivery log's "Link works until the end of <day>" and "Link revoked").
  const linkLine = d.link?.revoked ? t("Link revoked") : d.link?.linkId && d.link.expiresOn ? (today && d.link.expiresOn < today ? tp("Link expired at the end of {1}", dayText(d.link.expiresOn)) : tp("Link works until the end of {1}", dayText(d.link.expiresOn))) : "";
  return { what, to: d.contactName, state, pill: done ? "kit-pill is-sent" : d.status === "draft" ? "kit-pill is-draft" : d.status === "queued" ? "kit-pill is-draft" : "kit-pill", line: line + (linkLine ? ". " + linkLine : ""), acts, hasActs: acts.length > 0 };
}

/** The schedule sheet's starting values: the current schedule's, or the design's usual "due upon" words for the first one. */
export function schedForm(sched: Extract<Executed["schedule"], { known: true }> | null): Record<string, string> {
  const f: Record<string, string> = {};
  const UP = [t("Signed agreement"), t("Material delivery"), t("Completion")];
  INSTALLMENTS.forEach((_k, n) => {
    const x = sched?.installments[n];
    f["a" + n] = x ? typedAmount(x.amount) : "";
    f["u" + n] = x?.dueUpon ?? UP[n]!;
    f["o" + n] = x?.dueOn ?? "";
  });
  return f;
}

/** A typed amount as the server's dollar text, or null. */
function amountOf(text: string): string | null {
  const s = text.replace(/\s+/g, "").replace(/^\$/, "").replace(/,/g, "");
  return /^(0|[1-9][0-9]{0,9})(\.[0-9]{1,2})?$/.test(s) && dollars(s) > 0n ? s : null;
}
