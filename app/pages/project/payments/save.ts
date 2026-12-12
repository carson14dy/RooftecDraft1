// What the Payments page's sheets send (A34c): the schedule, Record payment, Create invoice, the credit memo and Hand over in person, each by the routes the
// engine already has (server/payments.ts, server/deliveries.ts). `planSheet` is pure (a sheet's typed values become one request, or the problems in words);
// `runSheet` sends it with an injected `fetch`, so the tests run it without a network. A day is typed as the design draws it ("Sat Nov 14") or as an ISO day;
// money is the dollar text the server reads, never a float. One idempotency key per intent: the page keeps it until the typed values change or the write is done.
import { dollars, handoffLabel } from "@rooftec/domain";

import { INSTALLMENTS, amountText, newPaymentBody, recordOutcome, relatedPaymentBody, rowActions, scheduleRequest, scheduleSum } from "../../../components/payments/payments-view";
import type { EventView, InstallmentKind, PayerType, PaymentsData as PaymentsBody, RowAction } from "../../../components/payments/payments-view";
import { SUPPRESS_TEXT } from "../../../components/agreement/view";
import { dayText } from "../../../shell/ProjectFrame";
import type { AgreementPageData, DeliveryView } from "./data";
import type { FollowKind, Sheet } from "./ui";
import { t, tp } from "./words";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export const INST_WORD: Record<InstallmentKind, string> = { deposit: "Deposit", progress: "Progress", final: "Final" };
export const instOf = (name: string): InstallmentKind | null => INSTALLMENTS.find((k) => INST_WORD[k] === name) ?? null;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number): string => String(n).padStart(2, "0");

/** A typed day: "Sat Nov 14", "Nov 2", "Nov 2, 2026", "11/2", "11/2/26" or "2026-11-02" as an ISO day, or null. A day with no year is in `today`'s year. */
export function parseDay(text: string, today: string): string | null {
  const s = String(text ?? "").trim().toLowerCase();
  if (!s) return null;
  const year = Number(today.slice(0, 4));
  let y = year;
  let m = -1;
  let d = 0;
  let r: RegExpMatchArray | null;
  if ((r = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) {
    y = +r[1]!;
    m = +r[2]! - 1;
    d = +r[3]!;
  } else if ((r = s.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/))) {
    m = +r[1]! - 1;
    d = +r[2]!;
    if (r[3]) y = r[3].length === 2 ? 2000 + +r[3] : +r[3];
  } else if ((r = s.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/))) {
    m = MONTHS.indexOf(r[1]!);
    d = +r[2]!;
    if (r[3]) y = +r[3];
  }
  if (m < 0 || m > 11 || d < 1) return null;
  const dt = new Date(Date.UTC(y, m, d));
  if (dt.getUTCMonth() !== m || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

/** An amount in the sheets' text boxes: dollars as the person types them ("2,160.00") from the server's text ("2160.00"). */
export function typedAmount(serverText: string): string {
  const [whole = "", frac] = serverText.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return frac === undefined ? grouped : `${grouped}.${frac}`;
}

/** The follow-up the old screen's rules allow on an entry (`rowActions`, mirroring packages/domain/src/payment-events.ts), or undefined when the entry has moved on. */
export function followAction(events: readonly EventView[], id: string, kind: string): { e: EventView; a: RowAction } | undefined {
  const e = events.find((x) => x.id === id);
  const a = e ? rowActions(e, events).find((x) => x.kind === kind) : undefined;
  return e && a ? { e, a } : undefined;
}

export interface Env {
  ui: { sheet: Sheet; f: Record<string, string>; creditFor: string; followFor?: string; followKind?: FollowKind | ""; workFor?: string };
  /** The Owner's or an Admin's read, with an executed or cancelled agreement. */
  p: Extract<PaymentsBody, { agreement: { id: string } }>;
  a: AgreementPageData;
  deliveries: DeliveryView[];
  today: string;
  /** One idempotency key for this intent. */
  key: string;
}

export type Plan =
  | { ok: true; method: "POST"; path: string; body: Record<string, unknown>; kind: Sheet; inst?: string; amount?: string; follow?: FollowKind; day?: string }
  | { ok: false; err: Record<string, string>; msg: string };

const bad = (err: Record<string, string>, msg = ""): Plan => {
  const keys = Object.keys(err).filter((k) => err[k]);
  return { ok: false, err, msg: msg || (keys.length === 1 ? err[keys[0]!]! : t("Fix the marked fields. Nothing was recorded.")) };
};

const PAYER: Record<string, PayerType> = { Homeowner: "homeowner", "Insurance company": "insurer", "Mortgage company": "mortgagee" };
const WHAT: Record<string, "settled" | "pending" | "held_by_mortgagee"> = { settled: "settled", pending: "pending", held: "held_by_mortgagee" };

/** The one request a sheet's Save makes, or its problems. */
export function planSheet(e: Env): Plan {
  const f = e.ui.f;
  const agreementId = e.p.agreement.id;
  switch (e.ui.sheet) {
    case "sch": {
      const err: Record<string, string> = {};
      const amounts = {} as Record<InstallmentKind, string>;
      const upon: Record<string, string> = {};
      const on: Record<string, string | null> = {};
      INSTALLMENTS.forEach((k, i) => {
        const a = amountText(f["a" + i] ?? "");
        if (a === null) err["a" + i] = t("Enter the amount in dollars, like 2,160.00. It must be above $0.00.");
        else amounts[k] = a;
        const u = (f["u" + i] ?? "").trim();
        if (!u) err["u" + i] = t("Say what this installment is due upon.");
        else upon[k] = u;
        const o = (f["o" + i] ?? "").trim();
        const day = o ? parseDay(o, e.today) : null;
        if (o && !day) err["o" + i] = t("Enter a date like Mon Nov 16, or leave it empty.");
        on[k] = day;
      });
      if (Object.values(err).some(Boolean)) return bad(err);
      const sum = scheduleSum(amounts.deposit, amounts.progress, amounts.final, e.p.summary.contract);
      if (!sum || !sum.matches) return bad({}, tp("The three amounts must add up to {1}. They add up to {2}.", dollarText(e.p.summary.contract), sum ? dollarText(sum.sum) : ""));
      const body = scheduleRequest(e.key, amounts, upon, on as Record<string, string>, e.p.schedule);
      return { ok: true, method: "POST", path: `/api/agreements/${agreementId}/payment-schedules`, body, kind: "sch" };
    }
    case "pay": {
      const err: Record<string, string> = {};
      const what = WHAT[f.what ?? ""];
      if (!what) err.what = t("Choose what happened.");
      const inst = instOf(f.inst ?? "");
      if (!inst) err.inst = t("Choose the installment.");
      const amount = amountText(f.amt ?? "");
      if (amount === null) err.amt = t("Enter the amount in dollars, like 6,480.00. It must be above $0.00.");
      const payer = PAYER[f.payer ?? ""];
      if (!payer) err.payer = t("Choose who paid.");
      const day = parseDay(f.date ?? "", e.today);
      if (!(f.date ?? "").trim()) err.date = t("Enter the date, like Sat Nov 14.");
      else if (!day) err.date = t("Enter a date like Sat Nov 14.");
      else if (day > e.today) err.date = t("The date is in the future.");
      const tender = (f.tender ?? "").trim();
      if (!tender) err.tender = t("Enter how it was paid, like check or cash.");
      const refRaw = (f.ref ?? "").replace(/[\s-]/g, "");
      if (/\d{12,}/.test(refRaw)) err.ref = t("Enter only the last four digits of a reference.");
      if (Object.values(err).some(Boolean)) return bad(err);
      const reference = refRaw.replace(/\D/g, "").slice(-4);
      const body = {
        idempotencyKey: e.key,
        ...newPaymentBody({ kind: what!, amount: amount!, installment: inst!, payerType: payer!, payerContactId: null, occurredOn: day!, tender, reference: reference || null }),
      };
      return { ok: true, method: "POST", path: `/api/agreements/${agreementId}/payments`, body, kind: "pay", inst: INST_WORD[inst!], amount: amount! };
    }
    case "inv": {
      const inst = instOf(f.inst ?? "");
      if (!inst) return bad({ inst: t("Choose the installment.") });
      return { ok: true, method: "POST", path: `/api/agreements/${agreementId}/invoices`, body: { idempotencyKey: e.key, installment: inst }, kind: "inv", inst: INST_WORD[inst] };
    }
    case "cred": {
      const err: Record<string, string> = {};
      const amount = amountText(f.amt ?? "");
      if (amount === null) err.amt = t("Enter the credit in dollars, like 250.00. It must be above $0.00.");
      const why = (f.why ?? "").trim();
      if (!why) err.why = t("Give the reason for the credit.");
      else if ([...why].length > 200) err.why = t("The reason is at most 200 characters.");
      if (!e.ui.creditFor) return bad({}, t("Choose the invoice to credit."));
      if (Object.values(err).some(Boolean)) return bad(err);
      return { ok: true, method: "POST", path: `/api/payment-documents/${e.ui.creditFor}/credit-memos`, body: { idempotencyKey: e.key, amount, reason: why }, kind: "cred", amount: amount! };
    }
    case "hand": {
      const err: Record<string, string> = {};
      const [kind, id] = (f.what ?? "").split(":");
      const doc = id ? e.p.documents.find((d) => d.id === id) : undefined;
      if (!doc || (kind !== "doc" && kind !== "rem")) err.what = t("Choose what is handed over.");
      const to = Object.keys(f).filter((k) => k.startsWith("to:") && f[k] === "true").map((k) => k.slice(3));
      if (!to.length) err.to = t("Choose who receives it.");
      if (Object.values(err).some(Boolean)) return bad(err);
      const purpose = kind === "rem" ? "payment_reminder" : doc!.kind === "credit_memo" ? "credit_memo" : doc!.kind;
      return {
        ok: true,
        method: "POST",
        path: "/api/deliveries",
        body: { idempotencyKey: e.key, mode: "manual", purpose, paymentDocumentId: doc!.id, recipients: to.map((projectContactId) => ({ projectContactId, channel: "in_person" })) },
        kind: "hand",
      };
    }
    case "fol":
    case "ref": {
      const hit = followAction(e.p.events, e.ui.followFor ?? "", e.ui.followKind ?? "");
      if (!hit) return bad({}, t("This entry has changed since the page was read, so nothing was recorded. Close this and look at the list again."));
      const { e: entry, a } = hit;
      const err: Record<string, string> = {};
      const day = parseDay(f.date ?? "", e.today);
      if (!(f.date ?? "").trim()) err.date = t("Enter the date, like Sat Nov 14.");
      else if (!day) err.date = t("Enter a date like Sat Nov 14.");
      else if (day > e.today) err.date = t("The date is in the future.");
      // A refund is typed, the most being what is still settled on the payment; every other follow-up is for the entry's own amount (the old screen's fixed amounts).
      let amount = a.amount;
      let tender: string | null = null;
      if (a.kind === "refund") {
        const typed = amountText(f.amt ?? "");
        if (typed === null) err.amt = t("Enter the refund in dollars, like 500.00. It must be above $0.00.");
        else if (a.max !== null && dollars(typed) > dollars(a.max)) err.amt = tp("A refund cannot be more than {1}, the amount still settled on this payment.", dollarText(a.max));
        else amount = typed;
        tender = (f.tender ?? "").trim();
        if (!tender) err.tender = t("Enter how it was paid back, like check.");
      }
      if (Object.values(err).some(Boolean)) return bad(err);
      const body = { idempotencyKey: e.key, ...relatedPaymentBody(entry, a.kind, { amount, occurredOn: day!, tender: tender || null, reference: null }) };
      return { ok: true, method: "POST", path: `/api/agreements/${agreementId}/payments`, body, kind: e.ui.sheet, inst: INST_WORD[entry.installment], amount, follow: a.kind };
    }
    case "wd": {
      // A work day (P-68): the contractor's own day, added or corrected. The server decides the rest (between the executed day and today; one correction per row).
      const fixId = e.ui.workFor ?? "";
      // Only work days are corrected or compared here: a callback or a warranty visit never moves the lien deadline, so it is neither corrected from this sheet nor a duplicate of a work day.
      const days = e.p.lien.workDays.filter(isWorkDay);
      if (fixId && !days.some((w) => w.id === fixId && !w.superseded)) return bad({}, t("This work day has changed since the page was read, so nothing was recorded. Close this and look at the list again."));
      const typed = (f.day ?? "").trim();
      const day = parseDay(typed, e.today);
      if (!day) return bad({ day: t("Enter the day, like Thu Nov 12.") });
      if (day > e.today) return bad({ day: t("A work day cannot be in the future.") });
      if (days.some((w) => !w.superseded && w.id !== fixId && w.day === day)) return bad({ day: t("That day is already on the list.") });
      const note = (f.note ?? "").trim();
      if ([...note].length > 500) return bad({}, t("The note is at most 500 characters."));
      const body = { idempotencyKey: e.key, day, ...(fixId ? { correctsId: fixId } : {}), ...(note ? { note } : {}) };
      return { ok: true, method: "POST", path: `/api/agreements/${agreementId}/work-days`, body, kind: "wd", day };
    }
    default:
      return bad({}, "");
  }
}

/** A row of the lien read that is a work day (the default kind); a callback and a warranty visit are kept for the record only. */
export const isWorkDay = (w: { kind?: string }): boolean => (w.kind ?? "work") === "work";

/** "3000.00" as "$3,000.00" (the server's dollar text, never a float). */
export function dollarText(serverText: string): string {
  const neg = serverText.startsWith("-");
  const body = neg ? serverText.slice(1) : serverText;
  return `${neg ? "−" : ""}$${typedAmount(body)}`;
}

export interface Outcome {
  done: boolean;
  notice: string;
  err?: Record<string, string>;
  msg?: string;
  /** Read the page again (the server's answer says what the page showed is old). */
  reload?: boolean;
}

async function call(f: Fetch, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  try {
    const res = await f(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? { accept: "application/json" } : { accept: "application/json", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // A body that is not JSON (a proxy's error page) is not shown raw: the write may or may not have reached the server.
      data = { unreadable: true, message: t("The server did not give a readable answer, so it may or may not have been saved. Try again: it will not be recorded twice.") };
    }
    return { status: res.status, body: data };
  } catch {
    return { status: 0, body: null };
  }
}

/** What the server refused with, in the server's own sentence. A dropped connection does not know whether the write arrived, and says so; a retry keeps the same idempotency key. */
function refusal(r: { status: number; body: any }): Outcome {
  if (r.status === 0) return { done: false, notice: "", msg: t("The connection dropped, so it may or may not have been saved. Try again: it will not be recorded twice.") };
  const message = String(r.body?.message ?? t("The server refused it."));
  if (r.status === 409 && r.body?.error === "schedule_moved") return { done: false, notice: "", msg: message, reload: true };
  const field = r.body?.field ? String(r.body.field) : "";
  const key = { amount: "amt", occurredOn: "date", tender: "tender", reference: "ref", reason: "why", day: "day", note: "day" }[field];
  return { done: false, notice: "", msg: message, ...(key ? { err: { [key]: message } } : {}), reload: r.status === 409 };
}

/** Send a sheet's request and say what happened. */
export async function runSheet(f: Fetch, plan: Extract<Plan, { ok: true }>): Promise<Outcome> {
  const r = await call(f, plan.method, plan.path, plan.body);
  if (r.status < 200 || r.status >= 300) return refusal(r);
  // A 2xx whose body cannot be read says nothing about what was applied: never "saved" or "Recorded, but not applied". The key stays, so a retry is not recorded twice.
  if (r.body?.unreadable) return { done: false, notice: "", msg: String(r.body.message) };
  switch (plan.kind) {
    case "sch":
      return { done: true, notice: t("Schedule saved") };
    case "pay": {
      const waited = recordOutcome(r.body);
      return waited ? { done: true, notice: waited } : { done: true, notice: t("Payment recorded") };
    }
    case "fol":
    case "ref": {
      const waited = recordOutcome(r.body);
      if (waited) return { done: true, notice: waited };
      const what = plan.amount ? dollarText(plan.amount) : "";
      const inst = (plan.inst ?? "").toLowerCase();
      const n = plan.follow === "failed" ? t("Payment failed · {1} · {2}") : plan.follow === "released_by_mortgagee" ? t("Released by the mortgage company · {1} · {2}") : plan.follow === "refund" ? t("Refund recorded · {1} · {2}") : plan.follow === "reversal" ? t("Reversal recorded · {1} · {2}") : t("Payment settled · {1} · {2}");
      return { done: true, notice: tp(n, what, inst) };
    }
    case "inv":
      return { done: true, notice: t("Invoice created") };
    case "cred":
      return { done: true, notice: t("Credit memo created") };
    case "wd": {
      // The lien deadline is the server's answer; an unknown one reads unknown.
      const dl = r.body?.lien?.lienDeadline;
      const day = dayText(plan.day ?? "");
      return { done: true, notice: dl?.known ? tp("Work day {1} recorded. Lien deadline {2}, provisional.", day, dayText(String(dl.value))) : tp("Work day {1} recorded. Lien deadline unknown.", day) };
    }
    default:
      return { done: true, notice: t("Hand-over saved as a draft") };
  }
}

/** Approve a draft hand-over, or mark an approved one handed (in person: the server records it sent, with no link). */
export async function moveDelivery(f: Fetch, id: string, step: "approve" | "handoff"): Promise<Outcome> {
  const r = await call(f, "POST", `/api/deliveries/${encodeURIComponent(id)}/${step}`, {});
  // A hand-over move carries no idempotency key (it is a step of one row's state, so it cannot happen twice), so a lost reply does not promise
  // "not recorded twice": the page reloads to show where the hand-over stands.
  if (r.status === 0 || r.body?.unreadable) return { done: false, notice: "", msg: t("The connection dropped, so the hand-over may or may not have moved. The page reloads to show where it stands."), reload: true };
  if (r.status < 200 || r.status >= 300) return { ...refusal(r), reload: true };
  if (step === "handoff" && r.body?.status === "suppressed") return { done: false, notice: "", msg: t("Not handed over: the pre-send check stopped it. Open the hand-over to see why."), reload: true };
  return { done: true, notice: step === "approve" ? t("Hand-over approved. Mark it handed once it is in the customer’s hands.") : t("Marked handed") };
}

// ---- "Send by email" and "Send by text" (A34d1 ticket 5)

export type SendChannel = "email" | "text";
/** A person and a contact point the server offers for a paper (server/paper-send.ts `SendRecipient`). */
export interface SendRecipient {
  projectContactId: string;
  contactPointId: string;
  name: string;
}
/** A paper's `send` entry on the payments read: a channel is present only when the server says the send may be used now. */
export type PaperSend = { email?: { recipients: SendRecipient[] }; text?: { recipients: SendRecipient[] } };
/** A link the person clicks to open their own mail or text app: the page never opens it, and nothing is sent by the app. */
export interface SendLink {
  name: string;
  uri: string;
  label: string;
}
export interface SendOutcome {
  done: boolean;
  msg: string;
  links: SendLink[];
  reload?: boolean;
  /** The reply was lost (no answer, or one that cannot be read), so the server may have kept the request: the page keeps the idempotency key for a retry. Every other outcome is definitive and the key is dropped. */
  lost?: boolean;
  /** Some recipients of this delivery are handed (now or on an earlier try) and others are not: the page keeps the key, so a retry replays this delivery and
   * skips the handed rows instead of making new rows that would hand the paper to the same people again. */
  partial?: boolean;
}
const SEND_CHANNEL = { email: "email_carson_mailbox", text: "sms_carson_phone" } as const;

/** The page's memory key for one send intent: the paper, the channel, the link's last day and the set of contact points it goes to (sorted, so the order the server lists them in does not matter). A changed set is a different request and gets a new idempotency key. */
export const sendKeyOf = (docId: string, channel: SendChannel, day: string, recipients: readonly SendRecipient[]): string => `${docId}:${channel}:${day}:${recipients.map((r) => r.contactPointId).sort().join(",")}`;

/** The request that queues a paper's send: the purpose is the paper's kind, the day the link stops is the one the person entered (the server has no default lifetime), one recipient row per person the server offered, in the server's order. */
export function sendBody(doc: { id: string; kind: "invoice" | "receipt" | "credit_memo" }, channel: SendChannel, recipients: readonly SendRecipient[], key: string, linkExpiresOn: string) {
  return {
    idempotencyKey: key,
    mode: "manual",
    linkExpiresOn,
    purpose: doc.kind,
    paymentDocumentId: doc.id,
    recipients: recipients.map((r) => ({ projectContactId: r.projectContactId, channel: SEND_CHANNEL[channel], contactPointId: r.contactPointId })),
  };
}

/**
 * Queue the send, approve it and hand it off (the server records the hand-over and returns the sms: or mailto: address once); the person then clicks the
 * link. Nothing is sent by the app. The create carries the idempotency key, so a retry after a lost reply finds the same rows, in the state each has reached:
 * a handed or sent row is skipped (its address was shown once and is not stored), a suppressed or failed row is reported with its reason, and only a draft or
 * queued row is approved and handed over. Approve and handoff are steps of each row's own state and say, after a lost reply, that the page reloads to show where the send stands (A34c's sentence).
 */
export async function runSend(f: Fetch, doc: { id: string; kind: "invoice" | "receipt" | "credit_memo" }, channel: SendChannel, recipients: readonly SendRecipient[], key: string, linkExpiresOn: string): Promise<SendOutcome> {
  const links: SendLink[] = [];
  const lost = t("The connection dropped, so the hand-over may or may not have moved. The page reloads to show where it stands.");
  const made = await call(f, "POST", "/api/deliveries", sendBody(doc, channel, recipients, key, linkExpiresOn));
  if (made.status < 200 || made.status >= 300) {
    const r = refusal(made);
    return { done: false, msg: r.msg ?? "", links, reload: r.reload, ...(made.status === 0 ? { lost: true } : {}) };
  }
  if (made.body?.unreadable) return { done: false, msg: String(made.body.message), links, lost: true };
  const rows: Array<{ id: string; status: string; contactName: string; suppressedReason?: string | null }> = Array.isArray(made.body?.deliveries) ? made.body.deliveries : [];
  if (!rows.length) return { done: false, msg: t("The server did not give a readable answer, so it may or may not have been saved. Try again: it will not be recorded twice."), links, lost: true };
  const stopped: string[] = [];
  let already = false;
  const why = (reason: unknown): string => (typeof reason === "string" && reason ? (SUPPRESS_TEXT as Record<string, string>)[reason] ?? reason : "");
  for (const row of rows) {
    let status = row.status;
    if (status === "handed" || status === "sent") {
      // Handed on an earlier try (a retry after a lost reply): its address was shown once and is not stored, so it cannot be shown again.
      already = true;
      continue;
    }
    if (status === "suppressed") {
      const reason = why(row.suppressedReason);
      stopped.push(reason ? tp("Not handed over to {1}: {2}.", row.contactName, reason) : tp("Not handed over to {1}: the pre-send check stopped it. Open the hand-over to see why.", row.contactName));
      continue;
    }
    if (status !== "draft" && status !== "queued") {
      stopped.push(tp("Not handed over to {1}: the send failed. Open the hand-over to see why.", row.contactName));
      continue;
    }
    if (status === "draft") {
      const a = await call(f, "POST", `/api/deliveries/${encodeURIComponent(row.id)}/approve`, {});
      if (a.status === 0 || a.body?.unreadable) return { done: false, msg: lost, links, reload: true, lost: true };
      if (a.status < 200 || a.status >= 300) return { done: false, msg: refusal(a).msg ?? "", links, reload: true, partial: links.length > 0 || already };
      status = "queued";
    }
    const h = await call(f, "POST", `/api/deliveries/${encodeURIComponent(row.id)}/handoff`, {});
    if (h.status === 0 || h.body?.unreadable) return { done: false, msg: lost, links, reload: true, lost: true };
    if (h.status < 200 || h.status >= 300) return { done: false, msg: refusal(h).msg ?? "", links, reload: true, partial: links.length > 0 || already };
    if (h.body?.status === "suppressed") {
      const reason = why(h.body?.reason);
      stopped.push(reason ? tp("Not handed over to {1}: {2}.", row.contactName, reason) : tp("Not handed over to {1}: the pre-send check stopped it. Open the hand-over to see why.", row.contactName));
      continue;
    }
    if (typeof h.body?.uri !== "string" || !h.body.uri) {
      stopped.push(tp("Not handed over to {1}: the send failed. Open the hand-over to see why.", row.contactName));
      continue;
    }
    links.push({ name: row.contactName, uri: h.body.uri, label: handoffLabel(h.body.uri) });
  }
  const parts = [...(links.length ? [t("Handed over. Open the link to send it from your own app.")] : []), ...stopped, ...(already ? [t("A link already handed over cannot be shown again. Check the hand-overs list.")] : [])];
  return { done: stopped.length === 0, msg: parts.join(" "), links, ...(stopped.length || already ? { reload: true } : {}), ...(stopped.length && (links.length || already) ? { partial: true } : {}) };
}
