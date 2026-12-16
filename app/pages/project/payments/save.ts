// What the Payments page's sheets send (A34c): the schedule, Record payment, Create invoice, the credit memo and Hand over in person, each by the routes the
// engine already has (server/payments.ts, server/deliveries.ts). `planSheet` is pure (a sheet's typed values become one request, or the problems in words);
// `runSheet` sends it with an injected `fetch`, so the tests run it without a network. A day is typed as the design draws it ("Sat Nov 14") or as an ISO day;
// money is the dollar text the server reads, never a float. One idempotency key per intent: the page keeps it until the typed values change or the write is done.
import { dollars, handoffLabel } from "@rooftec/domain";
import type { DeliveryStatus, SuppressReason } from "@rooftec/domain";

import { type WarningView, withAcknowledged } from "../../../lib/acknowledge";
import { INSTALLMENTS, amountText, newPaymentBody, canResume, recordOutcome, relatedPaymentBody, resumeOutcome, rowActions, scheduleRequest, scheduleSum } from "../../../components/payments/payments-view";
import type { EventView, InstallmentKind, PayerType, PaymentsData as PaymentsBody, RowAction } from "../../../components/payments/payments-view";
import { dayText } from "../../../shell/ProjectFrame";
import type { AgreementPageData, DeliveryView } from "./data";
import type { FollowKind, Sheet } from "./ui";
import { t, tp } from "./words";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export const INST_WORD: Record<InstallmentKind, string> = { deposit: "Deposit", progress: "Progress", final: "Final" };
export const instOf = (name: string): InstallmentKind | null => INSTALLMENTS.find((k) => INST_WORD[k] === name) ?? null;

/** Why a pre-send check stopped a hand-over, in the page's words (written with t() so each one is translated). */
export const SUPPRESS_TEXT: Record<SuppressReason, string> = {
  approval_revoked: t("approval revoked (the version or agreement is closed)"),
  approver_not_active: t("the approver is no longer an active Owner/Admin"),
  superseded: t("the version has a newer version"),
  expired: t("the price is past its valid-until day"),
  document_changed: t("the documents changed"),
  agreement_voided: t("the agreement was voided"),
  agreement_cancelled: t("the agreement was cancelled"),
  already_executed: t("the agreement is already executed"),
  already_paid: t("the installment is already paid"),
  not_on_project: t("the contact is no longer on the project"),
  recipient_changed: t("the phone number or email changed"),
  opted_out: t("the customer opted out"),
  no_channel_consent: t("there is no consent for this channel"),
  no_erecords_consent: t("no e-records consent for this channel (N18-7)"),
  link_expired: t("the link's last day passed before the handoff"),
};

/** The words for a reason code from the server: a code this page has no words for reads as the check having stopped it, never as the raw code. */
export function suppressWhy(reason: unknown): string {
  return typeof reason === "string" && Object.hasOwn(SUPPRESS_TEXT, reason) ? SUPPRESS_TEXT[reason as SuppressReason] : t("the pre-send check stopped it");
}

const STATUS_TEXT: Record<DeliveryStatus, string> = {
  draft: t("Draft"),
  queued: t("Queued"),
  handed: t("Handed - awaiting confirmation"),
  sent: t("Sent"),
  failed: t("Failed"),
  suppressed: t("Suppressed"),
};

/** A hand-over's state in words; a suppressed one names its reason. */
export const statusText = (d: { status: DeliveryStatus; suppressedReason: string | null }): string =>
  d.status === "suppressed" ? tp("Suppressed: {1}", d.suppressedReason ? suppressWhy(d.suppressedReason) : t("no reason recorded")) : STATUS_TEXT[d.status] ?? t("unknown");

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
      // The tender is optional, as the server and the old form have it (the design draws the field; it is not required).
      const tender = (f.tender ?? "").trim();
      const refRaw = (f.ref ?? "").replace(/[\s-]/g, "");
      if (/\d{12,}/.test(refRaw)) err.ref = t("Enter only the last four digits of a reference.");
      if (Object.values(err).some(Boolean)) return bad(err);
      const reference = refRaw.replace(/\D/g, "").slice(-4);
      const body = {
        idempotencyKey: e.key,
        ...newPaymentBody({ kind: what!, amount: amount!, installment: inst!, payerType: payer!, payerContactId: null, occurredOn: day!, tender: tender || null, reference: reference || null }),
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
      // The old screen drew no hand-over on a cancelled agreement; the generated page cannot hide its button, so the sheet never saves one.
      if (e.p.agreement.state === "cancelled") return bad({}, t("A hand-over cannot be made on a cancelled agreement."));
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
        // The tender is optional, as the server and the old refund form have it (the design draws the field; it is not required).
        tender = (f.tender ?? "").trim();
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
  /** Gates 2 (docs/spec/acknowledge.md): the server asked to acknowledge these warnings first (409 acknowledge_required). Nothing was written; the page shows them with Acknowledge and sends the same request again. */
  warnings?: WarningView[];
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
  if (r.status === 409 && r.body?.error === "acknowledge_required" && Array.isArray(r.body.warnings)) return { done: false, notice: "", msg: "", warnings: r.body.warnings as WarningView[] };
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

/** The waiting entries "Try the waiting entries again" can move: the server's own reasons say which (canResume), and each is applied in turn (the apply route is idempotent). */
export const resumable = <R extends { reason: string }>(rows: readonly R[]): R[] => rows.filter((r) => canResume(r.reason));

/**
 * Apply each waiting entry once, in turn, and say per entry what the server answered (resumeOutcome's words; "Applied" when it applied). A lost reply or a refusal
 * is said in that entry's line, and the next entries are still tried. The caller reads the page again after.
 */
export async function runResume(f: Fetch, rows: ReadonlyArray<{ inboundId: string; label: string }>): Promise<string[]> {
  const lines: string[] = [];
  for (const row of rows) {
    const r = await call(f, "POST", `/api/inbound-events/${row.inboundId}/apply`, {});
    let text: string;
    if (r.status === 0) text = t("The connection dropped, so it may or may not have been saved. Try again: it will not be recorded twice.");
    else if (r.status < 200 || r.status >= 300 || r.body?.unreadable) text = String(r.body?.message ?? t("The server refused it."));
    // A 2xx with no body to read says nothing about what was applied: unknown, never "Applied".
    else if (r.body === null || typeof r.body !== "object") text = t("The server did not give a readable answer, so it may or may not have been saved. Try again: it will not be recorded twice.");
    else text = resumeOutcome(r.body) ?? t("Applied");
    lines.push(`${row.label} · ${text}`);
  }
  return lines;
}

/**
 * A time typed into a datetime-local field, read in the company's zone (CLK-1) and sent as an instant; the browser's own zone is never used. A wall time that does not
 * exist (the spring-forward gap) or happens twice (the fall-back hour) throws in words: the record cannot tell which instant was meant.
 */
export function zonedToIso(local: string, timeZone: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) throw new Error(t("Enter the day and time."));
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const wall = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0));
  const offset = (ms: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - ms;
  };
  const half = 12 * 3_600_000;
  const hits = [...new Set([wall - offset(wall - half), wall - offset(wall + half)])].filter((x) => x + offset(x) === wall);
  if (hits.length === 0) throw new Error(t("That time does not exist on this day (clocks spring forward); enter the actual time."));
  if (hits.length > 1) throw new Error(t("That time happens twice on this day (clocks fall back), and the record cannot tell which; enter a time outside the repeated hour."));
  return new Date(hits[0]!).toISOString();
}

/** What the person asked of an electronic hand-over: the old Payments page's follow-ups (DeliveriesLog), the same routes with the same bodies. */
export type FollowStep = { step: "sent"; sentAt?: string } | { step: "failed"; reason: string } | { step: "revoke"; reason: string };

/**
 * Mark a handed electronic delivery sent (now: the server's clock, never this device's; or at a typed time), mark it failed with why, or revoke its link with why.
 * The server's own sentence is shown for a refusal. A lost or unreadable reply does not know what happened, says so in A34c's sentence, and the page reads again.
 */
export async function runFollowStep(f: Fetch, d: { id: string; revision: number; link: { linkId: string | null } | null }, s: FollowStep): Promise<Outcome> {
  if (s.step === "revoke" && !d.link?.linkId) return { done: false, notice: "", msg: t("This hand-over has no link to revoke."), reload: true };
  const r =
    s.step === "revoke"
      ? await call(f, "POST", `/api/links/${encodeURIComponent(d.link!.linkId!)}/revoke`, { reason: s.reason })
      : await call(f, "POST", `/api/deliveries/${encodeURIComponent(d.id)}/outcome`, s.step === "failed" ? { outcome: "failed", reason: s.reason, revision: d.revision } : { outcome: "sent", ...(s.sentAt ? { sentAt: s.sentAt } : {}), revision: d.revision });
  if (r.status < 200 || r.status >= 300) return { ...refusal(r), reload: true };
  if (r.body?.unreadable) return { done: false, notice: "", msg: String(r.body.message), reload: true };
  return { done: true, notice: s.step === "revoke" ? t("Link revoked") : s.step === "failed" ? t("Marked failed.") : t("Marked sent.") };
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

/**
 * "Hand off" on an approved (queued) electronic hand-over: the server re-checks the facts and either suppresses the row, with its reason, or hands it over and returns the
 * sms: or mailto: address once. The address goes to the links panel for the person to click (the page opens nothing). A lost or unreadable reply says A34c's sentence and the page reloads.
 */
export async function handOffQueued(f: Fetch, d: { id: string; contactName: string }): Promise<Outcome & { link?: SendLink }> {
  const r = await call(f, "POST", `/api/deliveries/${encodeURIComponent(d.id)}/handoff`, {});
  if (r.status === 0 || r.body?.unreadable) return { done: false, notice: "", msg: t("The connection dropped, so the hand-over may or may not have moved. The page reloads to show where it stands."), reload: true };
  if (r.status < 200 || r.status >= 300) return { ...refusal(r), reload: true };
  if (r.body?.status === "suppressed") return { done: false, notice: "", msg: tp("Not handed over to {1}: {2}.", d.contactName, suppressWhy(r.body?.reason)), reload: true };
  if (typeof r.body?.uri !== "string" || !r.body.uri) return { done: false, notice: "", msg: tp("Not handed over to {1}: the send failed. Open the hand-over to see why.", d.contactName), reload: true };
  return { done: true, notice: tp("Handed over to {1}. Open the link to send it from your own app.", d.contactName), link: { name: d.contactName, uri: r.body.uri, label: handoffLabel(r.body.uri) } };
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
  /** Some people were handed the paper (now or on an earlier try) and others were not: the message names both groups. The next send goes only to the rest, because the page reads who was handed from the deliveries. */
  partial?: boolean;
  /** The project contacts this send handed (or found already handed): the page counts them as handed until the deliveries are read again. */
  handedIds?: string[];
  /** Gates 2: the server asks to acknowledge first (409 acknowledge_required): nothing was written; the page shows the warnings with Acknowledge and sends the same request again. */
  warnings?: WarningView[];
}
export const SEND_CHANNEL = { email: "email_carson_mailbox", text: "sms_carson_phone" } as const;

/** Recipients in the one order the page keys a send and sends it (by contact point): the server hashes the order, so a reorder with the same key is refused as a reused key. */
export const sortedRecipients = (recipients: readonly SendRecipient[]): SendRecipient[] => [...recipients].sort((a, b) => (a.contactPointId < b.contactPointId ? -1 : a.contactPointId > b.contactPointId ? 1 : 0));

/** The page's memory key for one send intent: the paper, the channel, the link's last day and the set of contact points it goes to (sorted). A changed set is a different request and gets a new idempotency key. */
export const sendKeyOf = (docId: string, channel: SendChannel, day: string, recipients: readonly SendRecipient[]): string => `${docId}:${channel}:${day}:${sortedRecipients(recipients).map((r) => r.contactPointId).join(",")}`;

/**
 * The people already handed this paper on this channel, from the deliveries read (the source of truth, which survives a reload): a hand-over of the same paper, for
 * the paper's own purpose (a payment reminder carries the invoice but is another hand-over) and the channel, that is handed or sent. A draft, queued, failed or
 * suppressed row is not a hand-over.
 */
export function handedTo(deliveries: readonly DeliveryView[], doc: { id: string; kind: string }, channel: SendChannel): Set<string> {
  return new Set(
    deliveries.filter((d) => (d.paymentDocumentId ?? d.closeoutDocumentId) === doc.id && d.purpose === doc.kind && d.channel === SEND_CHANNEL[channel] && (d.status === "handed" || d.status === "sent")).map((d) => d.projectContactId),
  );
}

/** Who a send goes to: the offered people not yet handed, and those handed again because the person ticked them, in the sent order; the rest are held back. */
export function splitSend(offered: readonly SendRecipient[], handed: ReadonlySet<string>, again: Readonly<Record<string, boolean>>): { send: SendRecipient[]; held: SendRecipient[] } {
  return { send: sortedRecipients(offered.filter((r) => !handed.has(r.projectContactId) || again[r.projectContactId])), held: sortedRecipients(offered.filter((r) => handed.has(r.projectContactId) && !again[r.projectContactId])) };
}

/** What the form says when everyone offered was handed already and no one was ticked. */
export const nothingLeft = (channel: SendChannel): string =>
  channel === "email" ? t("Everyone offered was already handed this paper by email. Tick Hand again to send again.") : t("Everyone offered was already handed this paper by text. Tick Hand again to send again.");

export const UNREAD_SEND = t("The hand-overs could not be read, so this send cannot tell who was already handed. Nothing was sent. Retry the page.");

/**
 * What "Make the link" does: the sentence that stops it (the hand-overs not read, everyone offered already handed and none ticked, a day that cannot be read), or the
 * request to make: the people to send to in the sent order, the link's last day and the page's key for exactly that set.
 */
export function planAsk(i: { docId: string; channel: SendChannel; offered: readonly SendRecipient[]; handed: ReadonlySet<string> | null; again: Readonly<Record<string, boolean>>; dayText: string; today: string }):
  | { go: false; err: string; dayOnly?: true }
  | { go: true; send: SendRecipient[]; day: string; key: string } {
  if (!i.handed) return { go: false, err: UNREAD_SEND };
  const { send } = splitSend(i.offered, i.handed, i.again);
  if (!send.length) return { go: false, err: nothingLeft(i.channel) };
  const day = parseDay(i.dayText, i.today);
  if (!day) return { go: false, err: t("Enter the day, like Thu Nov 12."), dayOnly: true };
  return { go: true, send, day, key: sendKeyOf(i.docId, i.channel, day, send) };
}

/** The request that queues a paper's send: the purpose is the paper's kind, the day the link stops is the one the person entered (the server has no default lifetime), one recipient row per person, in the sorted order the page's key uses. */
export type SendDoc = { id: string; kind: "invoice" | "receipt" | "credit_memo"; agreementId?: undefined } | { id: string; kind: "completion_certificate" | "warranty"; agreementId: string };
export function sendBody(doc: SendDoc, channel: SendChannel, recipients: readonly SendRecipient[], key: string, linkExpiresOn: string) {
  return {
    idempotencyKey: key,
    mode: "manual",
    linkExpiresOn,
    purpose: doc.kind,
    // A stored completion certificate or warranty goes on its agreement (the Closeout tab); a money paper is bound by its own id.
    ...(doc.agreementId !== undefined ? { agreementId: doc.agreementId, closeoutDocumentId: doc.id } : { paymentDocumentId: doc.id }),
    recipients: sortedRecipients(recipients).map((r) => ({ projectContactId: r.projectContactId, channel: SEND_CHANNEL[channel], contactPointId: r.contactPointId })),
  };
}

/**
 * Queue the send, approve it and hand it off (the server records the hand-over and returns the sms: or mailto: address once); the person then clicks the
 * link. Nothing is sent by the app. The create carries the idempotency key, so a retry after a lost reply finds the same rows, in the state each has reached:
 * a handed or sent row is skipped (its address was shown once and is not stored), a suppressed or failed row is reported with its reason, and only a draft or
 * queued row is approved and handed over. Approve and handoff are steps of each row's own state and say, after a lost reply, that the page reloads to show where the send stands (A34c's sentence).
 * The message names who was handed and who was not, and says the next send goes only to the rest.
 */
export async function runSend(f: Fetch, doc: SendDoc, channel: SendChannel, recipients: readonly SendRecipient[], key: string, linkExpiresOn: string, acknowledge: readonly string[] = []): Promise<SendOutcome> {
  const links: SendLink[] = [];
  const handedIds: string[] = [];
  const lost = t("The connection dropped, so the hand-over may or may not have moved. The page reloads to show where it stands.");
  const body = sendBody(doc, channel, recipients, key, linkExpiresOn);
  const made = await call(f, "POST", "/api/deliveries", acknowledge.length ? withAcknowledged(body, acknowledge) : body);
  if (made.status === 409 && made.body?.error === "acknowledge_required" && Array.isArray(made.body.warnings)) return { done: false, msg: "", links, warnings: made.body.warnings as WarningView[] };
  if (made.status < 200 || made.status >= 300) {
    const r = refusal(made);
    return { done: false, msg: r.msg ?? "", links, reload: r.reload, ...(made.status === 0 ? { lost: true } : {}) };
  }
  if (made.body?.unreadable) return { done: false, msg: String(made.body.message), links, lost: true };
  const rows: Array<{ id: string; status: string; contactName: string; projectContactId?: string; suppressedReason?: string | null }> = Array.isArray(made.body?.deliveries) ? made.body.deliveries : [];
  if (!rows.length) return { done: false, msg: t("The server did not give a readable answer, so it may or may not have been saved. Try again: it will not be recorded twice."), links, lost: true };
  const stopped: string[] = [];
  const earlier: string[] = [];
  const mark = (row: { projectContactId?: string }) => row.projectContactId && handedIds.push(row.projectContactId);
  const notHanded = (name: string, reason: unknown): string => (reason ? tp("Not handed over to {1}: {2}.", name, suppressWhy(reason)) : tp("Not handed over to {1}: the pre-send check stopped it. Open the hand-over to see why.", name));
  // The message: who was handed (links, then those handed on an earlier try), who was not and why, and, when both groups exist, what the next send does.
  const compose = (first: string[], notReached: string[] = []): string => {
    const handedNow = links.map((l) => l.name);
    const parts = [
      ...first,
      ...(handedNow.length ? [tp("Handed over to {1}. Open the link to send it from your own app.", handedNow.join(", "))] : []),
      ...stopped,
      ...(notReached.length && (handedNow.length || earlier.length) ? [tp("Not handed over to {1}.", notReached.join(", "))] : []),
      ...(earlier.length ? [tp("Already handed to {1}. That link cannot be shown again. Check the hand-overs list.", earlier.join(", "))] : []),
      ...((stopped.length || notReached.length) && (handedNow.length || earlier.length) ? [t("The next send goes only to the people not yet handed this paper.")] : []),
    ];
    return parts.join(" ");
  };
  const both = (more: number) => (links.length > 0 || earlier.length > 0) && (stopped.length > 0 || more > 0);
  for (const [n, row] of rows.entries()) {
    const rest = rows.slice(n).map((r) => r.contactName);
    let status = row.status;
    if (status === "handed" || status === "sent") {
      // Handed on an earlier try (a retry after a lost reply): its address was shown once and is not stored, so it cannot be shown again.
      earlier.push(row.contactName);
      mark(row);
      continue;
    }
    if (status === "suppressed") {
      stopped.push(notHanded(row.contactName, row.suppressedReason));
      continue;
    }
    if (status !== "draft" && status !== "queued") {
      stopped.push(tp("Not handed over to {1}: the send failed. Open the hand-over to see why.", row.contactName));
      continue;
    }
    if (status === "draft") {
      const a = await call(f, "POST", `/api/deliveries/${encodeURIComponent(row.id)}/approve`, acknowledge.length ? { acknowledge } : {});
      if (a.status === 0 || a.body?.unreadable) return { done: false, msg: lost, links, reload: true, lost: true, handedIds };
      if (a.status < 200 || a.status >= 300) return { done: false, msg: compose([refusal(a).msg ?? ""], rest), links, reload: true, handedIds, ...(both(rest.length) ? { partial: true } : {}) };
      status = "queued";
    }
    const h = await call(f, "POST", `/api/deliveries/${encodeURIComponent(row.id)}/handoff`, acknowledge.length ? { acknowledge } : {});
    if (h.status === 0 || h.body?.unreadable) return { done: false, msg: lost, links, reload: true, lost: true, handedIds };
    if (h.status < 200 || h.status >= 300) return { done: false, msg: compose([refusal(h).msg ?? ""], rest), links, reload: true, handedIds, ...(both(rest.length) ? { partial: true } : {}) };
    if (h.body?.status === "suppressed") {
      stopped.push(notHanded(row.contactName, h.body?.reason));
      continue;
    }
    if (typeof h.body?.uri !== "string" || !h.body.uri) {
      stopped.push(tp("Not handed over to {1}: the send failed. Open the hand-over to see why.", row.contactName));
      continue;
    }
    links.push({ name: row.contactName, uri: h.body.uri, label: handoffLabel(h.body.uri) });
    mark(row);
  }
  return { done: stopped.length === 0, msg: compose([]), links, handedIds, ...(stopped.length || earlier.length ? { reload: true } : {}), ...(both(0) ? { partial: true } : {}) };
}
