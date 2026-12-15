import {
  type AgreementShown,
  type AgreementStoredState,
  type DeliveryChannel,
  type DeliveryPurpose,
  type DeliveryStatus,
  type ExecuteCode,
  formatShortDay,
  formatWeekdayDay,
  type HoldReason,
  isMoneyPurpose,
  type OwnerCheckSource,
  type PaperOfRecord,
  type SignatureMethod,
  type SignerRelationship,
  type SignerWarning,
  type SuppressReason,
  type WalkedDayKind,
} from "@rooftec/domain";

import type { MaybeView } from "../measurements/view";
import { when } from "../measurements/view";
import type { VersionHeader } from "../quote/view";

/**
 * The JSON the T13 agreement and delivery routes send, as the Agreement screen reads it, and the words it shows.
 * Every clock time arrives as the server's local text in Central time (SQL's CST or CDT); this file never computes a
 * time, only words for the server's reason codes and day labels for the server's walked days. An unknown arrives as
 * {known: false, reason} and reads "unknown" with the constant it waits on, never a made-up time or $0.00.
 * Unapproved wording is labelled "pending counsel".
 */

export const PENDING = "pending counsel";

export interface PersonAt {
  by: string;
  name: string | null;
  at: string | null;
}

export interface ClockView {
  kind: "sd_signing" | "ftc" | "hold" | "refund";
  startsAt: string | null;
  startLocalDay: string;
  ends: { known: false; reason: string | null } | { known: true; day: string } | { known: true; text: string | null };
  dueLocalDay: string | null;
  rule: { clock?: string; elapsedHours?: string; businessDays?: string; days?: { day: string; kind: WalkedDayKind; n: string | null }[]; mailGraceHours?: string | null };
  label: string;
}

export type ClocksView =
  | { started: false; note: string }
  | { started: true; sd: ClockView | null; ftc: ClockView | null; hold: ClockView | null; refund: ClockView | null; insurerDenial: string };

export interface SignerView {
  projectContactId: string;
  contactId: string;
  name: string;
  relationship: SignerRelationship;
  position: number;
  delivered: boolean;
  signed: boolean;
  simulatedOnly: boolean;
  acknowledged: boolean;
  /** The signer's latest executed copy, once executed (invariant 9), and whether any reached them. */
  executedCopy?: { deliveryId: string; status: DeliveryStatus; reason: string | null } | null;
  executedCopyDelivered?: boolean;
}

export interface SignatureView {
  id: string;
  projectContactId: string;
  method: SignatureMethod;
  mode: "simulated" | "manual" | "live";
  counts: boolean;
  note: string | null;
  signedAt: string | null;
  acknowledgedAt: string | null;
  typedName: string | null;
  returnedFileSha256: string | null;
  acknowledgmentFileSha256: string | null;
  contractSha256: string;
  noticeSha256: string;
}

export interface HoldView {
  status: "released" | "cancelled" | "releasable" | "held";
  reasons: HoldReason[];
  reasonText: string[];
  canOverride: boolean;
  released: { at: string | null; kind: "computed_time" | "owner_override" | null; by: string | null; name: string | null; overrideReason: string | null } | null;
}

export interface AgreementView {
  id: string;
  versionId: string;
  versionNumber: number;
  version: VersionHeader;
  state: AgreementStoredState;
  shown: AgreementShown;
  revision: number;
  paperOfRecord: PaperOfRecord;
  ownerCheck: { source: OwnerCheckSource; on: string } | null;
  warnings: SignerWarning[];
  rulesPack: { version: string; counsel: string; sha256: string; current: boolean; line: string };
  timeZone: string;
  hashes: { quote: string; contract: string; notice: string };
  documents: { kind: "contract" | "notice" | "execution_record"; sha256: string; short: string; byteSize: number; url: string }[];
  approved: PersonAt;
  signers: SignerView[];
  signatures: SignatureView[];
  oralNotice: { at: string | null; by: string | null; name: string | null; script: string } | null;
  executed: { at: string | null; by: string | null; name: string | null } | null;
  clocks: ClocksView;
  hold: HoldView;
  executeCheck: { ok: true } | { ok: false; codes: ExecuteCode[] };
  cancellation: {
    customerSentAt: string | null;
    receivedAt: string | null;
    method: string | null;
    note: string | null;
    refundDueBy: { known: false; reason: string } | { known: true; day: string; text: string };
    refundLabel: string;
    restocking: string;
    timeliness: ({ window: "sd_signing" | "ftc"; known: false; reason: string | null; label: string } | { window: "sd_signing" | "ftc"; known: true; withinWindow: boolean; label: string } | null)[];
    orders: string;
    by: string | null;
    name: string | null;
    at: string | null;
  } | null;
  voided: { reason: string | null; by: string | null; name: string | null; at: string | null } | null;
}

export interface ContactView {
  projectContactId: string;
  contactId: string;
  role: string;
  name: string;
  points: { id: string; kind: "phone" | "email"; masked: string; consent: boolean }[];
  /** The manual e-records consent on file per channel, as local text, or null (N18-7). */
  eRecords: { sms: string | null; email: string | null };
}

export interface AgreementPageData {
  project: { id: string; addressLine: string | null; unit: string | null; city: string | null };
  can: { manage: boolean; send: boolean; payment: boolean };
  rulesPack: { version: string; counsel: string; line: string; sha256: string };
  company: { companyPhone: string; legalName: string; legalAddress: string; cityLicenseNo: string; exciseLicenseNo: string; notSet: string[]; timeZone: string; timeZoneMatches: boolean };
  eligibleVersions: { id: string; number: number; state: string; documentSha256: string | null; validUntil: MaybeView<string> }[];
  contacts: ContactView[];
  members: { userId: string; name: string }[];
  /** The company's local day, from SQL: the earliest a link may expire on. */
  today: string;
  agreement: AgreementView | null;
  history: { id: string; state: AgreementStoredState; versionNumber: number }[];
  orderGate: { allowed: boolean; releaseAt: string; reasons: HoldReason[] };
  /** Collected (net of refunds and reversals) and outstanding dollars, with what was refunded and reversed; null unless the user may read payments and the agreement is executed or cancelled. */
  payments: { collected: string; outstanding: string; refunded: string; reversed: string; state: "executed" | "cancelled" } | null;
}

export interface DeliveryView {
  id: string;
  purpose: DeliveryPurpose;
  channel: DeliveryChannel;
  channelText: string;
  mode: "simulated" | "manual";
  simulated: boolean;
  projectContactId: string;
  contactName: string;
  recipient: string;
  versionId: string;
  agreementId: string | null;
  paymentDocumentId?: string | null;
  files: { kind: string; sha256: string }[];
  status: DeliveryStatus;
  suppressedReason: SuppressReason | null;
  failedReason: string | null;
  message: string | null;
  link: { linkId: string | null; expiresOn: string | null; expiresAt?: string | null; revoked: boolean; revokedAt?: string | null } | null;
  created: { userId: string; name: string | null; at: string } | null;
  approved: { userId: string; name: string | null; at: string } | null;
  handed: { userId: string; name: string | null; at: string } | null;
  sentAt: string | null;
  outcome: { userId: string; name: string | null; at: string } | null;
  revision: number;
}

// ---------- words for the server's codes ----------

export const SHOWN_TEXT: Record<AgreementShown, string> = {
  approved: "Approved",
  sent: "Sent",
  partially_signed: "Partially signed",
  executed: "Executed",
  cancelled: "Cancelled",
  voided: "Voided",
  superseded: "Superseded",
};

export const RELATIONSHIP_TEXT: Record<SignerRelationship, string> = {
  owner: "Owner",
  co_owner: "Co-owner",
  tenant: "Tenant (not an owner)",
  other_non_owner: "Other, not an owner",
};

export const METHOD_TEXT: Record<SignatureMethod, string> = {
  pdf_returned: "Signed PDF returned",
  paper_in_person: "Paper signed in person",
  signing_page: "Signing page",
};

export const SOURCE_TEXT: Record<OwnerCheckSource, string> = { county_record: "County record", deed: "Deed", owner_statement: "Owner's statement" };

export const PAPER_TEXT: Record<PaperOfRecord, string> = { rooftec_pdf: "The Rooftec contract PDF", other_paper: "Other paper" };

export const WARNING_TEXT: Record<SignerWarning, string> = {
  non_owner_signer: "A signer is not an owner of the property (C12). Check that the owner agrees before work starts.",
  owner_check_missing: "No ownership check is recorded (C12).",
};

export const DOC_TEXT: Record<"contract" | "notice" | "execution_record", string> = {
  contract: "Contract",
  notice: "Notice of cancellation (two copies)",
  execution_record: "Execution record",
};

/** Why Execute is disabled: each executeCheck() code in words. */
export const EXECUTE_TEXT: Record<ExecuteCode, string> = {
  not_approved: "The agreement is not open for execution.",
  version_closed: "The quote version is closed.",
  superseded: "The quote version has a newer version.",
  validity_unknown: "Price-hold days are unset (CLK-10), so nothing can execute yet.",
  expired: "The price is past its valid-until day.",
  document_mismatch: "A signature is bound to other documents than this contract and notice.",
  simulated_only: "Simulated signatures never execute an agreement.",
  signature_missing: "Every signer needs a recorded signed return.",
};

export const SUPPRESS_TEXT: Record<SuppressReason, string> = {
  approval_revoked: "approval revoked (the version or agreement is closed)",
  approver_not_active: "the approver is no longer an active Owner/Admin",
  superseded: "the version has a newer version",
  expired: "the price is past its valid-until day",
  document_changed: "the documents changed",
  agreement_voided: "the agreement was voided",
  agreement_cancelled: "the agreement was cancelled",
  already_executed: "the agreement is already executed",
  already_paid: "the installment is already paid",
  not_on_project: "the contact is no longer on the project",
  recipient_changed: "the phone number or email changed",
  opted_out: "the customer opted out",
  no_channel_consent: "no consent for this channel",
  no_erecords_consent: "no e-records consent for this channel (N18-7)",
  link_expired: "the link's last day passed before the handoff",
};

export const STATUS_TEXT: Record<DeliveryStatus, string> = {
  draft: "Draft",
  queued: "Queued",
  handed: "Handed - awaiting confirmation",
  sent: "Sent",
  failed: "Failed",
  suppressed: "Suppressed",
};

export const PURPOSE_TEXT: Record<DeliveryPurpose, string> = { quote: "Quote", agreement: "Agreement for signing", executed_copy: "Executed copy", cancellation_notice: "Notice of cancellation", reminder: "Reminder", invoice: "Invoice", receipt: "Receipt", credit_memo: "Credit memo", payment_reminder: "Payment reminder", change_order: "Change order", completion_certificate: "Completion certificate", warranty: "Warranty" };

export const CHANNEL_TEXT: Record<DeliveryChannel, string> = {
  sms_carson_phone: "SMS from Carson's phone",
  email_carson_mailbox: "Email from Carson's mailbox",
  in_person: "In person",
};

export const statusText = (d: Pick<DeliveryView, "status" | "suppressedReason">): string =>
  d.status === "suppressed" ? `Suppressed: ${d.suppressedReason ? SUPPRESS_TEXT[d.suppressedReason] : "no reason recorded"}` : STATUS_TEXT[d.status];

/** "midnight ending Wednesday, June 2, 2027": the FTC window's end, from its last business day (CLK-4). */
export const midnightEnding = (day: string): string => `midnight ending ${formatWeekdayDay(day)}`;

/** The clock's end as words: the server's local text, a long day, or "unknown" with its reason. */
export function endText(c: ClockView | null): { known: boolean; text: string } {
  if (c === null) return { known: false, text: "unknown: not recorded" };
  const e = c.ends;
  if (!e.known) return { known: false, text: `unknown: ${e.reason ?? "no reason recorded"}` };
  if ("day" in e) return { known: true, text: e.day };
  return e.text === null ? { known: false, text: "unknown: no time recorded" } : { known: true, text: e.text };
}

/** Each hold reason in words, with the window ends where the server knows them. */
export function holdReasonText(reason: HoldReason, a: Pick<AgreementView, "clocks"> | null): string {
  const clocks = a?.clocks.started ? a.clocks : null;
  switch (reason) {
    case "no_executed_agreement":
      return "No executed agreement";
    case "windows_open": {
      const sd = endText(clocks?.sd ?? null);
      const ftc = clocks?.ftc?.dueLocalDay ? midnightEnding(clocks.ftc.dueLocalDay) : endText(clocks?.ftc ?? null).text;
      return `Cancellation windows open: SD until ${sd.text}; FTC until ${ftc}`;
    }
    case "held_until":
      return `Orders are held until ${endText(clocks?.hold ?? null).text}`;
    case "mail_grace_unset":
      return "Mail grace is not set (CLK-6), so the release time is unknown";
    case "oral_notice_missing":
      return "Oral notice not recorded before execution (S24)";
    case "acknowledgment_missing":
      return "Notice acknowledgment missing (S24)";
    case "holiday_table_gap":
      return "A cancellation window is unknown: the holiday table (CLK-5) does not cover it";
    case "cancelled":
      return "Cancelled by the customer";
  }
}

/** The page's leading sentence: where the agreement stands and what holds orders. */
export function agreementFinding(page: Pick<AgreementPageData, "agreement" | "eligibleVersions">): { text: string; tone: "warn" | "ok" | "plain" } {
  const a = page.agreement;
  if (a === null || a.state === "voided") {
    if (page.eligibleVersions.length === 0) return { text: "No approved quote version yet: an agreement is prepared from an approved, issued or accepted version.", tone: "plain" };
    return { text: a === null ? "No agreement yet. Orders are held: no executed agreement." : `The agreement was voided. Orders are held: no executed agreement.`, tone: "warn" };
  }
  if (a.state === "approved") {
    const n = a.signers.length;
    const signed = a.signers.filter((s) => s.signed).length;
    return { text: `${SHOWN_TEXT[a.shown]}: ${signed} of ${n} ${n === 1 ? "signer has" : "signers have"} a recorded signed return. Orders are held: no executed agreement.`, tone: "warn" };
  }
  if (a.state === "cancelled") return { text: `Cancelled by the customer. Orders are blocked for good.`, tone: "warn" };
  const executed = a.executed?.at ? `Executed ${a.executed.at}.` : "Executed.";
  if (a.hold.status === "released") return { text: `${executed} Hold released; work commenced recorded.`, tone: "ok" };
  if (a.hold.status === "releasable") return { text: `${executed} The computed release time has passed; the hold can be released.`, tone: "ok" };
  const why = a.hold.reasons.includes("windows_open")
    ? "the cancellation windows are open"
    : a.hold.reasons.includes("mail_grace_unset")
      ? "mail grace is not set (CLK-6), so the release time is unknown"
      : a.hold.reasons
          .map((r) => {
            const t = holdReasonText(r, a);
            return t.charAt(0).toLowerCase() + t.slice(1);
          })
          .join("; ");
  return { text: `${executed} Orders are held: ${why}.`, tone: "warn" };
}

/** A walked day's label in the FTC lane: "Day 2", or why it was skipped. */
export function walkedDayText(d: { kind: WalkedDayKind; n: string | null }): string {
  if (d.kind === "business") return `Day ${d.n ?? "?"}`;
  if (d.kind === "sunday") return "Sunday: skipped";
  if (d.kind === "holiday") return "Holiday: skipped";
  return `Observed holiday: skipped (${PENDING})`;
}

export const shortDay = (day: string): string => formatShortDay(day);

/** "Sent by SMS from Carson's phone, Nov 4, 2026, 8:11 PM": a sent delivery's history line. */
export function sentLine(d: DeliveryView): string | null {
  if (d.status !== "sent") return null;
  const how = d.channel === "in_person" ? "Handed over in person" : `Sent by ${d.channel === "sms_carson_phone" ? "SMS from Carson's phone" : "email from Carson's mailbox"}`;
  const at = d.sentAt ?? d.outcome?.at ?? d.handed?.at ?? null;
  return `${d.simulated ? "Simulated, never sent to a customer: " : ""}${how}${at ? `, ${when(at)}` : ""}`;
}

/**
 * A time typed into a datetime-local field, read in the agreement's zone (CLK-1) and sent as an instant. The browser's
 * own zone is never used. A wall time that does not exist (the spring-forward gap) throws, and so does one that happens
 * twice (the fall-back hour) unless `fold` says which: the record cannot tell the two apart.
 */
export function zonedToIso(local: string, timeZone: string, fold?: "earlier" | "later"): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim());
  if (!m) throw new Error("Enter the day and time.");
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const wall = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +(m[6] ?? 0));
  const offset = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - t;
  };
  const half = 12 * 3_600_000;
  const candidates = [...new Set([wall - offset(wall - half), wall - offset(wall + half)])].filter((t) => t + offset(t) === wall).sort((a, b) => a - b);
  const where = timeZone === "America/Chicago" ? "in Central time" : "in this time zone";
  if (candidates.length === 0) throw new Error(`That time does not exist ${where} on this day (clocks spring forward); enter the actual time.`);
  if (candidates.length > 1) {
    if (fold === undefined) throw new Error(`That time happens twice ${where} on this day (clocks fall back), and the record cannot tell which; enter a time outside the repeated hour.`);
    return new Date(fold === "earlier" ? candidates[0]! : candidates[1]!).toISOString();
  }
  return new Date(candidates[0]!).toISOString();
}

/** The address line the page heads with. */
export const addressOf = (p: { addressLine: string | null; unit: string | null }): string =>
  p.addressLine ? [p.addressLine, p.unit].filter(Boolean).join(", ") : "Property without an address";

/**
 * The Agreement delivery log shows agreement deliveries only. Quote deliveries belong to the Quote page and money
 * deliveries (invoice, receipt, payment reminder) to the Payments page (T14 stage 4 decision).
 */
export const isAgreementDelivery = (d: Pick<DeliveryView, "purpose">): boolean => d.purpose !== "quote" && !isMoneyPurpose(d.purpose);

/**
 * The order hold's inputs as the card shows them, one row each, with the constant ID beside every value that is
 * unknown or unset. Presentation only: it reads the record and computes nothing. An unknown stays unknown; the mail
 * grace (CLK-6) reads "Unset (CLK-6)" until the server sends an hours value in the hold row's rule, which it does only
 * once the agreement is executed. Before then the page has no field for it, so the row states what constants.md
 * records (unset) and names the constant.
 */
export interface HoldFact {
  label: string;
  value: string;
  /** True when the value is unknown, unset or not recorded: the row draws it as a chip. */
  open: boolean;
}

/** A window's end, or "Unknown" with the clock's constant ID and why: not started until execution, or the server's reason. */
const deadline = (end: { known: boolean; text: string } | null, id: string): string =>
  end === null ? `Unknown until executed (${id})` : end.known ? end.text : `Unknown (${id})${end.text.startsWith("unknown: ") ? `: ${end.text.slice(9)}` : ""}`;

export function holdFacts(a: AgreementView | null): HoldFact[] {
  const live = a && a.state !== "voided" ? a : null;
  const clocks = live?.clocks.started ? live.clocks : null;
  const sd = clocks ? endText(clocks.sd) : null;
  const ftc = clocks?.ftc?.dueLocalDay ? { known: true, text: midnightEnding(clocks.ftc.dueLocalDay) } : clocks ? endText(clocks.ftc) : null;
  const grace = clocks?.hold?.rule.mailGraceHours;
  const acknowledged = live ? live.signers.filter((s) => s.acknowledged).length : 0;
  return [
    { label: "Agreement executed", value: live?.executed ? (live.executed.at ?? "Executed") : "Not recorded", open: !live?.executed },
    {
      label: "Required notices",
      value: live ? `Oral notice ${live.oralNotice ? "recorded" : "not recorded"}; acknowledgments ${acknowledged} of ${live.signers.length}` : "Not recorded",
      open: !live || !live.oralNotice || acknowledged < live.signers.length,
    },
    { label: "Cancellation deadline, SD", value: deadline(sd, "CLK-3"), open: !sd?.known },
    { label: "Cancellation deadline, FTC", value: deadline(ftc, "CLK-4"), open: !ftc?.known },
    { label: "Mail grace", value: typeof grace === "string" ? `${grace} hours (CLK-6)` : "Unset (CLK-6)", open: typeof grace !== "string" },
  ];
}
