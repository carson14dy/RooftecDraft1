// The executed job's cards on the Agreement page's bag (A33d1): the Order hold with the Owner override (PG-56), the Cancellation windows and Hold facts, the Customer's cancellation (PG-57) and
// the delivery log, each read from the agreement read (GET /api/projects/:id/agreement) and the job's deliveries (GET /api/projects/:id/deliveries). Pure: no I/O, no clock, no design logic, no sample data.
//   * The design draws the executed job in three layouts. This page draws the data-driven one (`pgXOn`, `pg41On`, `pg41CanOn`): the walked days come from the server's own rows. The first pass (`pgOn`: a
//     lane chart with fixed bar positions, four fixed day tags and three fixed Hold-facts dates) and `pgRelMain` (a second Signers card and a second cancellation card) stay off, so nothing draws twice.
//   * The override is offered only when the server says so (`hold.status === "held" && hold.canOverride`). The server's "releasable" means the computed release time has passed, which is not the design's.
//   * Unknown is not zero: a window end, a refund day or a storm target the server sent as unknown reads "unknown" or "not set", with the reason.
//   * The refund line is labelled provisional (C2) and the storm target reads "not set" until its constant is signed.
//   * The General contractor reads the clocks and the hold with no amount and no control; Sales read them and have no control.
import { formatShortDay, formatWeekdayDay, isMoneyPurpose } from "@rooftec/domain";

import { settingChip } from "../../../kit/SettingChip";
import { dayText, projectTabHref } from "../../../shell/ProjectFrame";
import type { Bag } from "../../../ui/runtime";
import { momentText } from "../overview/bag";
import { dollarText, statusText } from "../payments/save";
import type { AgreementBody, AgreementPage, DeliveryView } from "./data";
import { federalAfter, FEDERAL_BEFORE } from "./rule-set";
import { HOW_UNREADABLE, HOWS, type Actions, type HandedMsg, type St, type UiState } from "./ui";
import { t, tp } from "./words";

const noop = () => {};

/** What the executed cards read: the page, the person and what they have chosen. */
export interface Ctx {
  jobId: string;
  jobNumber: string;
  page: AgreementPage;
  a: AgreementBody | null;
  st: St;
  manage: boolean;
  gc: boolean;
  ui: UiState;
  act: Actions;
  busy: boolean;
  online: boolean;
  /** Whether the job can be moved to Lost & Dead by this person (the pipeline's retire rule: Owner/Admin and Project manager), and whether it already is. */
  mayRetire: boolean;
  retired: boolean;
  /** The job's time zone (A60c: its area's, else the company's). A line about an agreement not yet prepared names this zone, never the company's alone (sample 4, 2026-12-15: a Missoula job read "America/Chicago"). */
  jobZone?: string;
}

// ---------- the clocks, as the server walked them ----------

interface ClockRow {
  ends: { known: false; reason: string | null } | { known: true; day: string } | { known: true; text: string | null };
  dueLocalDay: string | null;
  rule: { elapsedHours?: string; businessDays?: string; days?: Array<{ day: string; kind: string; n: string | null }>; mailGraceHours?: string | null };
}
const clockOf = (a: AgreementBody | null, k: "sd" | "ftc" | "hold" | "refund"): ClockRow | null => {
  const c = a?.clocks;
  return c && c.started ? ((c[k] as unknown as ClockRow | null) ?? null) : null;
};
/** A clock's end as the server's local text, or "unknown" with its reason (never a made-up time). */
function endWord(c: ClockRow | null): { known: boolean; text: string } {
  if (c === null) return { known: false, text: t("unknown: not recorded") };
  const e = c.ends;
  if (!e.known) return { known: false, text: tp("unknown, because {1}", e.reason ?? t("no reason recorded")) };
  if ("day" in e) return { known: true, text: e.day };
  return e.text === null ? { known: false, text: t("unknown: no time recorded") } : { known: true, text: e.text };
}
/** The FTC window's end: its last business day as "midnight ending <weekday, day>", or the clock's own unknown. */
const ftcEnd = (c: ClockRow | null): { known: boolean; text: string } => (c?.dueLocalDay ? { known: true, text: tp("midnight ending {1}", formatWeekdayDay(c.dueLocalDay)) } : endWord(c));

const HOLD_REASON: Record<string, string> = {
  no_executed_agreement: t("No executed agreement"),
  mail_grace_unset: t("Mail grace is not set (CLK-6), so the release time is unknown"),
  oral_notice_missing: t("Oral notice not recorded before execution (S24)"),
  acknowledgment_missing: t("Notice acknowledgment missing (S24)"),
  holiday_table_gap: t("A cancellation window is unknown: the holiday table (CLK-5) does not cover it"),
  cancelled: t("Cancelled by the customer: orders are blocked for good."),
};
function reasonWord(code: string, a: AgreementBody | null): string {
  if (code === "windows_open" && a?.ruleSet === "unknown") return tp("Cancellation windows open: the state window is not set; federal rule until {1}", ftcEnd(clockOf(a, "ftc")).text);
  if (code === "windows_open") return tp("Cancellation windows open: SD until {1}; FTC until {2}", endWord(clockOf(a, "sd")).text, ftcEnd(clockOf(a, "ftc")).text);
  if (code === "held_until") return tp("Orders are held until {1}", endWord(clockOf(a, "hold")).text);
  return HOLD_REASON[code] ?? t("Orders are held");
}

const walked = (d: { day: string; kind: string; n: string | null }): string =>
  d.kind === "business" ? tp("Business day {1}, {2}", d.n ?? "?", formatShortDay(d.day)) : d.kind === "sunday" ? tp("{1}: Sunday, skipped", formatShortDay(d.day)) : d.kind === "holiday" ? tp("{1}: holiday, skipped", formatShortDay(d.day)) : tp("{1}: observed holiday, skipped (pending counsel)", formatShortDay(d.day));

const mailGraceSet = (a: AgreementBody | null): boolean => typeof clockOf(a, "hold")?.rule.mailGraceHours === "string";

/**
 * The setting chip for the mail grace (CLK-6): unknown until the constant is signed. It opens Settings for a role whose Settings area is not "none" (the access read's own level: Owner/Admin and
 * the Project manager); for any other role (Sales, the General contractor) it only reads, with no link and no "Open the setting" in its label.
 */
export function mailGraceChip(a: AgreementBody | null, act: Actions, mayOpenSettings: boolean) {
  const chip = settingChip({ id: "CLK-6", name: t("Mail grace"), who: t("counsel"), status: "Unset" }, mailGraceSet(a), mayOpenSettings ? () => act.go("/settings") : noop);
  return mayOpenSettings ? chip : { ...chip, aria: chip.aria.replace(/ Open the setting$/, "") };
}

// ---------- the Order hold and the Cancellation windows ----------

/** The hold card (`pgX…`), its Owner override, the walked days and the PG-56 sheet's record lines. */
export function holdKeys(c: Ctx): Bag {
  const { a, st, manage, gc, act, ui, busy, online } = c;
  const live = a && st !== "voided" ? a : null;
  const executed = st === "executed" || st === "cancelled";
  const status = live ? live.hold.status : "held";
  const released = status === "released";
  const cancelled = st === "cancelled";
  const canOverride = !!live && live.hold.status === "held" && live.hold.canOverride;
  const signers = live?.signers ?? [];
  const nAck = signers.filter((s) => s.acknowledged).length;
  const sd = clockOf(live, "sd");
  const ftc = clockOf(live, "ftc");
  const hold = clockOf(live, "hold");
  const who = (p: { name: string | null } | null | undefined) => p?.name ?? t("a former member");
  const at = (x: string | null | undefined) => x ?? t("time not recorded");

  // Why orders are held: the server's own reasons for an agreement, the order gate's when there is none.
  const reasons: string[] = !live
    ? c.page.orderGate.reasons.map((r) => reasonWord(r, null))
    : status === "held" ? live.hold.reasons.map((r) => reasonWord(r, live))
    : status === "cancelled" ? [HOLD_REASON.cancelled!]
    : status === "releasable" ? [t("The computed release time has passed; the hold can be released.")]
    : [];
  const rel = live?.hold.released ?? null;
  /** An unknown-rule-set job before execution: the state window reads "not set" and the federal reminder says what applies everywhere. */
  function unknownBefore(): Array<{ k: string; v: string }> {
    return [{ k: t("State right to cancel"), v: t("not set") }, { k: t("FTC cooling-off"), v: FEDERAL_BEFORE }];
  }
  // A condition the override would warn about: a window open or unknown, the oral notice or an acknowledgment not on record.
  const warned = canOverride && ["windows_open", "holiday_table_gap", "oral_notice_missing", "acknowledgment_missing"].some((r) => live!.hold.reasons.includes(r as never));
  const unknownRules = live ? live.ruleSet === "unknown" : !!c.page.ruleSet && !c.page.ruleSet.known;
  const overrideWhy = !canOverride && !released && !cancelled
    ? status === "releasable" ? t("The computed release time has passed: release without an override.")
      : live?.hold.reasons.includes("holiday_table_gap") ? t("No override: a cancellation window is unknown (CLK-5 holiday table).")
      : live?.hold.reasons.includes("windows_open") ? (ftcEnd(ftc).known ? tp("Opens after both windows end, {1}.", ftcEnd(ftc).text) : t("An override waits until both cancellation windows have ended."))
      : live?.hold.reasons.includes("oral_notice_missing") || live?.hold.reasons.includes("acknowledgment_missing") ? t("An override needs the oral notice and every acknowledgment on record (S24).")
      : ""
    // The override is offered while the release is unknown (mail grace unset) or still ahead (`held_until`): say which. A window still open, or a notice not on record, is a warning the person acknowledges first (legal 1).
    : canOverride && warned ? t("The override is offered now. It shows what is not met as a warning to acknowledge, and releases the hold with your written reason.")
    // Both windows have ended only when both are known: with the rule set unknown the state window is not set, and the sentence says so.
    : canOverride ? (live?.hold.reasons.includes("held_until")
      ? (unknownRules ? t("The federal window has ended; the state window is not set. The override releases the hold before its computed release time, with your written reason.") : t("Both windows have ended. The override releases the hold before its computed release time, with your written reason."))
      : (unknownRules ? t("The federal window has ended; the state window is not set. The override bridges the unset mail grace with your written reason.") : t("Both windows have ended. The override bridges the unset mail grace with your written reason."))) : "";
  // The server accepts the oral notice after execution, but the hold needs it before: a late one is recorded and still holds orders.
  const oralLate = !!live && live.hold.reasons.includes("oral_notice_missing");

  // The walked days: one row each, from the server's clocks (never a chart with fixed bars).
  const rows: Array<{ k: string; v: string }> = !live || !executed ? (unknownRules ? unknownBefore() : []) : [
    { k: t("Agreement executed"), v: at(live.executed?.at) },
    { k: t("Required notices"), v: live.oralNotice ? (oralLate ? tp("Oral notice recorded after execution; acknowledgments {1} of {2}", nAck, signers.length) : tp("Oral notice recorded; acknowledgments {1} of {2}", nAck, signers.length)) : tp("Oral notice not recorded; acknowledgments {1} of {2}", nAck, signers.length) },
    unknownRules ? { k: t("State right to cancel"), v: t("not set") } : { k: t("SD right to cancel"), v: tp("the window ends {1} · {2}", endWord(sd).text, sd?.rule.elapsedHours ? tp("{1} elapsed hours", sd.rule.elapsedHours) : t("unknown (CLK-3)")) },
    unknownRules && live.federal
      ? { k: t("FTC cooling-off"), v: federalAfter(live.federal.endsLocal ?? live.federal.lastDay) }
      : {
          k: t("FTC cooling-off"),
          v: tp("{1}; the window ends at {2}", (ftc?.rule.days ?? []).map(walked).join(" · ") || t("walked days not recorded"), ftcEnd(ftc).text),
        },
    {
      k: t("Order and dispatch hold"),
      v: cancelled ? t("blocked for good: cancelled by the customer") : released ? tp("released at {1}", at(rel?.at))
        : endWord(hold).known ? tp("kept held until {1}", endWord(hold).text) : tp("held at least to {1}; release unknown (mail grace, CLK-6)", ftcEnd(ftc).text),
    },
    {
      k: t("Owner override"),
      v: cancelled ? t("not offered: the agreement was cancelled") : released ? t("not needed: the hold is released") : canOverride ? (warned ? t("open: it asks you to acknowledge a warning first") : unknownRules ? t("open: the federal window has ended; the state window is not set") : t("open: both windows have ended")) : overrideWhy || t("opens after both windows end"),
    },
    ...(live.clocks.started && live.clocks.insurerDenial ? [{ k: t("SD insurer-denial window"), v: String(live.clocks.insurerDenial) }] : []),
  ];
  const zone = live?.timeZone ?? c.jobZone ?? c.page.company.timeZone;
  const packLine = live?.rulesPack.line ?? c.page.rulesPack.line;

  return {
    pgXOn: true,
    pgXChip: released ? t("Released") : cancelled ? t("Blocked for good") : status === "releasable" ? t("Can be released") : t("Held"),
    pgXChipCls: "kit-pill " + (released || status === "releasable" ? "is-sent" : cancelled ? "is-failed" : "is-draft"),
    pgXHasReasons: reasons.length > 0, pgXReasons: reasons.map((x) => ({ t: x })),
    pgXOrder: manage && !gc && !released && !cancelled, pgXOrderOff: status !== "releasable" || busy || !online, pgXOrderGo: act.release,
    pgXMail: executed && !cancelled && !released && !gc,
    pgXSales: !manage && !gc && !released && !cancelled && !!live, pgSalesHoldText: t("The Owner or an Admin orders materials once the hold is released."),
    pgXRel: released, pgXRelLine: tp("Hold released {1}; work commenced recorded.", at(rel?.at)),
    pgXRelWhy: rel?.kind === "owner_override" ? tp("Released by an Owner override, {1}{2}.", who({ name: rel.name }), rel.overrideReason ? `: “${rel.overrideReason.replace(/[.\s]+$/, "")}”` : "") : t("Released at the computed release time."),
    pgXMat: projectTabHref("materials", c.jobId),
    // Absent, not held, until the server says the override may be offered; the walked days say when it opens.
    pgXOvr: manage && !gc && st === "executed" && !released && canOverride, pgXOvrOff: busy || !online, pgXOvrGo: () => act.open("ovr", { f: {} }), pgXOvrX: ui.sheet === "ovr" ? "true" : "false", pgXOvrText: overrideWhy,
    pgXSmall: executed && live ? tp("Executed {1} · {2} · Times are local time ({3})", at(live.executed?.at), packLine, zone) : tp("{1} · Times are local time ({2})", packLine, zone),
    pgXClkOn: rows.length > 0, pgXClk: rows.map((r) => ({ k: r.k, v: r.v, btn: false, go: noop, aria: "" })),
    pgXClkNote: !executed && st !== "voided" && !unknownRules,
    // PG-56: the lines that were true when the sheet could open (it opens only when the server allows the override).
    pgOvrRec: canOverride && live ? [
      { t: unknownRules ? tp("State window not set; federal window: {1}", ftcEnd(ftc).text) : warned ? tp("Windows: SD {1}; FTC {2}", endWord(sd).text, ftcEnd(ftc).text) : tp("Both windows ended: SD {1}; FTC {2}", endWord(sd).text, ftcEnd(ftc).text) },
      { t: live.oralNotice ? tp("Oral notice on record: given by {1}, {2}, before execution", who(live.oralNotice), at(live.oralNotice.at)) : t("Oral notice not recorded") },
      { t: tp("Notice acknowledgments: {1} of {2}", nAck, signers.length) },
    ] : [],
    pgOvrLabel: busy ? t("Releasing…") : t("Release with an Owner override"), pgOvrSave: act.save,
  };
}

// ---------- the customer's cancellation ----------

/** The Customer's cancellation card (`pg41Can…`), its PG-57 sheet's choices and the move to Lost & Dead. */
export function cancelKeys(c: Ctx): Bag {
  const { a, st, manage, gc, act, ui, busy } = c;
  const executed = st === "executed" || st === "cancelled";
  const cancelled = st === "cancelled";
  const can = cancelled ? a?.cancellation ?? null : null;
  const refund = cancelled ? a?.refund ?? null : null;
  const pay = c.page.payments;
  const isZero = (s: string) => /^0+(\.0+)?$/.test(s);
  // `collected` is net of refunds and reversals: zero can mean nothing came in, or everything that came in went back.
  const zero = !!pay && isZero(pay.collected);
  const wentBack = !!pay && !(isZero(pay.refunded) && isZero(pay.reversed));
  const who = (p: { name: string | null } | null | undefined) => p?.name ?? t("a former member");

  const rows = !can ? [] : [
    { k: t("Customer sent it"), v: can.customerSentAt ?? (can.postmark === "unreadable" ? t("not known: the postmark cannot be read") : t("time not recorded")) },
    { k: t("It arrived"), v: can.receivedAt ?? t("time not recorded") },
    { k: t("How"), v: can.method ? HOWS[can.method] ?? can.method : t("not recorded") },
    ...(can.postmark === "unreadable" ? [{ k: t("Postmark"), v: t("unreadable, honoured as on time") }] : []),
    { k: t("Note"), v: can.note ?? t("none") },
  ];
  // Whether it came within each window, from the record; a mailed one with an unreadable postmark counts as on time (question 57).
  const timely = !can ? [] : can.timeliness.flatMap((x) => {
    if (!x) return [];
    const k = x.window === "sd_signing" ? t("SD right to cancel") : t("FTC cooling-off");
    const v = !x.known ? tp("unknown, because {1}", x.reason ?? t("no reason recorded"))
      : (x.withinWindow ? t("inside the window") : t("after the window ended")) + ("because" in x && x.because === "postmark_unreadable" ? " " + t("(postmark unreadable, honoured as on time)") : "");
    return [{ k, v: `${v} · ${t("pending counsel")}` }];
  });
  // C2: the refund line, on the tenth business day, provisional; read from the one place the server computes it.
  const refundLine = !can ? ""
    : refund ? (refund.day.known ? tp("Refund due by {1}", refund.day.text) : tp("Refund due by: unknown ({1})", String(refund.day.reason ?? t("no reason recorded")))) + ` · ${t("Provisional: counsel to confirm")}`
    : (can.refundDueBy.known ? tp("Refund due by {1}", String("text" in can.refundDueBy ? can.refundDueBy.text : "")) : tp("Refund due by: unknown ({1})", String("reason" in can.refundDueBy ? can.refundDueBy.reason : ""))) + ` · ${t("Provisional: counsel to confirm")}`;
  const storm = !refund || refund.stormTarget === null ? []
    : [{ t: refund.stormTarget.known ? tp("Storm damage refund target: {1}", refund.stormTarget.text) : t("Storm damage refund target: not set (no signed constant)") }];

  return {
    pg41CanOn: executed && !gc,
    pg41Can: {
      owner: manage && st === "executed", sales: !manage && st === "executed", done: cancelled,
      ifT: t("The refund day is counted from the day the cancellation arrived, on the business-day calendar. Provisional: counsel to confirm."),
      rows, timely, refund: refundLine, storm, at: can ? tp("Recorded {1} by {2}", can.at ?? t("time not recorded"), who(can)) : "",
    },
    pgCanX: ui.sheet === "can" ? "true" : "false", pgCanGo: () => act.open("can", { f: {} }),
    // What was collected is the Payments read's: with no payments read neither money line is drawn (unknown is not zero).
    // The design's fixed "Nothing was collected" line is drawn only when nothing was ever refunded or reversed; a job whose money went back reads its own sentence.
    pgCanMoney: manage && cancelled && zero && !wentBack,
    pgCanOwed: manage && cancelled && !!pay
      ? zero ? (wentBack ? t("Nothing is left to refund: the payments received were refunded or reversed. The rows are on the Payments tab.") : "")
        : tp("Collected: {1}. The refund owed is on the Payments tab.", dollarText(pay.collected))
      : "",
    pgMoveLost: cancelled && c.mayRetire && !c.retired, pgMoveGo: act.openRetire,
    // PG-57
    pgCanJob: c.jobNumber, pgHows: [...Object.values(HOWS), HOW_UNREADABLE].map((label) => ({ label, pressed: ui.f.how === label ? "true" : "false", pick: () => act.field("how", label) })),
    pgCanSave: act.save, pgCanLabel: busy ? t("Recording…") : t("Record cancellation"),
  };
}

// ---------- the delivery log ----------

const PURPOSE: Record<string, string> = {
  agreement: t("Agreement for signing"), executed_copy: t("Executed copy"), cancellation_notice: t("Notice of cancellation"), reminder: t("Reminder"), change_order: t("Change order"), completion_certificate: t("Completion certificate"), warranty: t("Warranty"),
  quote: t("Quote"), invoice: t("Invoice"), receipt: t("Receipt"), credit_memo: t("Credit memo"), payment_reminder: t("Payment reminder"),
};
const PILL: Record<string, string> = { sent: "kit-pill is-sent", failed: "kit-pill is-failed", suppressed: "kit-pill is-failed" };

/**
 * The notice row's "Send…" (the stored door-to-door notice of cancellation on its own): the Owner or an Admin (the role that sends, never the General contractor), on an
 * executed agreement only. It opens the Send panel with purpose cancellation_notice. The row's `sent` line is the latest such delivery, from the log already read.
 */
export function noticeRowSend(c: Pick<Ctx, "page" | "a" | "gc" | "act" | "online">, deliveries: unknown): { sendOn: boolean; send: () => void; sendAria: string; sent: string } {
  const sendOn = c.page.can.send && !c.gc && !!c.a && c.a.state === "executed" && c.a.documents.some((d) => d.kind === "notice");
  const all = deliveries && typeof deliveries === "object" && Array.isArray((deliveries as { deliveries?: unknown }).deliveries) ? (deliveries as { deliveries: DeliveryView[] }).deliveries : [];
  const latest = all.filter((d) => d.purpose === "cancellation_notice").sort((x, y) => (x.created?.at ?? "").localeCompare(y.created?.at ?? "")).pop();
  return {
    sendOn,
    send: () => c.act.openSend("cancellation_notice"),
    sendAria: t("Send the door-to-door notice of cancellation"),
    // Only a delivery that was sent says "sent"; any other state is said as the log says it.
    sent: !latest || c.gc ? "" : latest.status === "sent" ? tp("Notice sent on its own to {1}", latest.contactName) : tp("Notice send to {1}: {2}", latest.contactName, statusText(latest).toLowerCase()),
  };
}

/** The Agreement page's own deliveries: quotes belong to the Quote page and money papers to the Payments page (T14). */
export const isAgreementDelivery = (d: Pick<DeliveryView, "purpose">): boolean => d.purpose !== "quote" && !isMoneyPurpose(d.purpose);

/** An executed copy that was suppressed or failed, with no later copy to the same signer: another can be queued (the old log's review F1). */
export function canRequeue(d: DeliveryView, all: readonly DeliveryView[]): boolean {
  return d.purpose === "executed_copy" && (d.status === "suppressed" || d.status === "failed") && !!d.agreementId
    && !all.some((x) => x.purpose === "executed_copy" && x.id !== d.id && x.agreementId === d.agreementId && x.projectContactId === d.projectContactId && (x.created?.at ?? "") > (d.created?.at ?? ""));
}

const approveWord = (p: string): string => (p === "reminder" ? t("Approve the reminder") : t("Approve"));

/** The delivery log's keys: its states, its rows with the controls the role may use, and the Send button. */
export function deliveryKeys(c: Ctx, deliveries: unknown, shown: Readonly<Record<string, HandedMsg>>): Bag {
  const { page, a, act, gc, online } = c;
  const send = page.can.send && !gc;
  // A role that may hand over but not send (Sales, the Project manager) queues an agreement delivery; the Owner or an Admin approves and hands it off.
  const handover = !send && !gc && !!page.can.handover;
  const base: Bag = { pgSendOn: (send || handover) && !!a && a.state === "approved", pgSendGo: () => act.openSend(), pgDels: [], pgDelReady: false, pgDelNone: false, pgDelNotMine: false, pgDelLoading: false, pgDelUnavail: false, pgDelRetry: act.retry };
  if (deliveries === "loading") return { ...base, pgDelLoading: true };
  if (deliveries === "denied") return { ...base, pgDelNotMine: true, pgDelReady: true };
  if (typeof deliveries === "string" || !deliveries) return { ...base, pgDelUnavail: true };
  const all = (deliveries as { deliveries: DeliveryView[] }).deliveries;
  const mine = all.filter(isAgreementDelivery);
  const zone = a?.timeZone ?? c.jobZone ?? page.company.timeZone;
  const numberOf = (versionId: string) => page.eligibleVersions.find((v) => v.id === versionId)?.number ?? (a && a.versionId === versionId ? a.versionNumber : null);
  const who = (p: { name: string | null } | null | undefined) => p?.name ?? t("a former member");
  const dels = mine.map((d) => {
    const n = numberOf(d.versionId);
    const msg = shown[d.id];
    const electronic = d.channel !== "in_person" && d.mode === "manual";
    const queued = d.status === "queued";
    const handed = d.status === "handed";
    const draft = d.status === "draft";
    const showMsg = !!msg && (handed || queued);
    const lines = [
      d.created ? tp("Queued for sending by {1}, {2}", who(d.created), momentText(d.created.at, zone)) : "",
      d.handed ? tp("Handed to {1} by {2}, {3}", d.channel === "sms_carson_phone" ? t("Carson's phone") : d.channel === "email_carson_mailbox" ? t("Carson's mailbox") : t("the customer"), who(d.handed), momentText(d.handed.at, zone)) : "",
      d.status === "sent" && d.sentAt ? (d.outcome ? tp("Sent {1}, confirmed by {2}", momentText(d.sentAt, zone), who(d.outcome)) : tp("Sent {1}", momentText(d.sentAt, zone))) : "",
      d.status === "failed" ? tp("Failed: {1}", d.failedReason ?? t("no reason recorded")) : "",
    ].filter(Boolean);
    const files = d.files.map((f) => `${f.kind.replace(/_/g, " ")} ${f.sha256.slice(0, 8)}`).join(", ");
    const until = d.link?.revoked ? t("Link revoked") : d.link?.expiresOn ? tp("Link works until the end of {1}", dayText(d.link.expiresOn)) : "";
    const prep = draft ? approveWord(d.purpose) : d.mode === "simulated" ? t("Record the simulated send") : electronic ? (d.channel === "sms_carson_phone" ? t("Prepare the text for Carson's phone") : t("Prepare the email for Carson's mailbox")) : t("Record the hand-over in person");
    return {
      label: tp("{1} to {2}", PURPOSE[d.purpose] ?? d.purpose, d.contactName),
      pill: PILL[d.status] ?? "kit-pill is-draft", status: (d.simulated ? `${t("Simulated")}: ` : "") + statusText(d),
      channel: d.channelText,
      note: [d.recipient, n !== null ? tp("for quote version {1}", n) : "", files ? tp("paper files {1}", files) : "", ...lines].filter(Boolean).join("; "),
      until,
      step1: send && (draft || queued || (handed && showMsg)), shown: showMsg, body: showMsg ? msg!.message : "", offline: !online,
      openIt: () => act.openMessage(d.id), openLabel: msg?.uri ? (msg.uri.startsWith("sms:") ? t("Open in Messages") : t("Open in Mail")) : t("Open"), copy: () => act.copyMessage(d.id), copied: !!msg?.copied,
      notShown: !showMsg && (draft || queued), prepare: () => (draft ? act.approve(d.id) : act.handoff(d.id)), prep,
      step2: send && handed, sent: () => act.markSent(d.id),
      earlier: () => act.open("earlier", { target: d.id, f: {} }), fail: () => act.open("fail", { target: d.id, f: {} }),
      failed: send && canRequeue(d, all), again: () => act.requeue(d.id),
      notDelivered: false, mine: noop,
      canWithdraw: send && !!d.link?.linkId && !d.link.revoked, withdraw: () => act.open("revoke", { target: d.id, f: {} }),
    };
  });
  return { ...base, pgDels: dels, pgDelReady: true, pgDelNone: dels.length === 0 };
}
