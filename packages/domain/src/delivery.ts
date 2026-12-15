import type { AgreementStoredState } from "./agreement";
import { type IsoDay, isIsoDay } from "./clocks";
import type { VersionState } from "./quote";
import { type Maybe, known, unknown } from "./unknown";

// Deliveries at $0 (T13; S4, N18-1, CG5, invariants 4, 9 and 10). Nothing is sent by the app: an SMS or email is
// composed here and handed to Carson's own phone or mailbox (an sms: or mailto: link), paper goes in person, and
// each recipient gets one DeliveryRecord with its outcome. Before anything leaves, deliveryRecheck() runs the
// pre-send check (CG5) on facts the server re-reads under the quote-chain locks; a failed check suppresses the
// send with its reason and no link. A simulated delivery is labelled, carries no link and satisfies no gate.

export type DeliveryPurpose =
  | "quote"
  | "agreement"
  | "executed_copy"
  | "cancellation_notice"
  | "reminder"
  | "change_order"
  | "completion_certificate"
  | "warranty"
  | "invoice"
  | "receipt"
  | "payment_reminder"
  | "credit_memo";
export type DeliveryChannel = "sms_carson_phone" | "email_carson_mailbox" | "in_person";
export type DeliveryStatus = "draft" | "queued" | "handed" | "sent" | "failed" | "suppressed";

export const DELIVERY_PURPOSES: readonly DeliveryPurpose[] = ["quote", "agreement", "executed_copy", "cancellation_notice", "reminder", "change_order", "completion_certificate", "warranty", "invoice", "receipt", "payment_reminder", "credit_memo"];

/**
 * The T15 documents (migration 033): a change order, a completion certificate and a warranty. Each starts as a draft for
 * Owner/Admin review, goes in person or by link (A38a) and needs an executed agreement. They are not money documents.
 */
export const T15_PURPOSES: readonly DeliveryPurpose[] = ["change_order", "completion_certificate", "warranty"];
export const isT15Purpose = (p: DeliveryPurpose): boolean => T15_PURPOSES.includes(p);

/**
 * The money documents (T14, A38a): an invoice, a receipt, a payment reminder and a credit memo. They need an executed agreement. They go in
 * person or by link; only the Owner or an Admin queues one, and a Spanish sale's invoice, receipt and credit memo wait for the Spanish papers.
 */
export const MONEY_PURPOSES: readonly DeliveryPurpose[] = ["invoice", "receipt", "payment_reminder", "credit_memo"];
export const isMoneyPurpose = (p: DeliveryPurpose): boolean => MONEY_PURPOSES.includes(p);

/**
 * The stored notice of cancellation on its own (migration 193): sent by the Owner or an Admin on an executed agreement, as a documents link or in
 * person, at $0. It carries the stored notice only and nothing else; it starts, stops and moves no clock, and nothing reads it as "notice given".
 */
export const isNoticePurpose = (p: DeliveryPurpose): boolean => p === "cancellation_notice";
export const DELIVERY_CHANNELS: readonly DeliveryChannel[] = ["sms_carson_phone", "email_carson_mailbox", "in_person"];

/**
 * The only moves a delivery makes; the database trigger holds the same table. A reminder starts as a draft for
 * Owner/Admin review; a handed row is never handed again, and an unconfirmed one stays handed (never re-sent).
 */
export const DELIVERY_TRANSITIONS = {
  draft: ["queued"],
  queued: ["handed", "sent", "suppressed"],
  handed: ["sent", "failed"],
  sent: [],
  failed: [],
  suppressed: [],
} as const satisfies Record<DeliveryStatus, readonly DeliveryStatus[]>;

/** True when the move is in DELIVERY_TRANSITIONS. */
export function canMoveDelivery(from: DeliveryStatus, to: DeliveryStatus): boolean {
  const allowed: readonly DeliveryStatus[] = DELIVERY_TRANSITIONS[from];
  return allowed.includes(to);
}

/** The first status of a new delivery: a reminder or any money document waits for Owner/Admin review (FX15-d, T14); everything else is queued. */
export const initialDeliveryStatus = (purpose: DeliveryPurpose): "draft" | "queued" => (purpose === "reminder" || isMoneyPurpose(purpose) || isT15Purpose(purpose) ? "draft" : "queued");

/** The channels that send electronically, and so need channel consent and e-records consent (N18-7). */
export const isElectronic = (channel: DeliveryChannel): boolean => channel !== "in_person";

/** The file kinds a delivery may carry, each bound by its SHA-256. */
export type DeliveryFileKind = "customer_quote" | "contract" | "notice" | "execution_record" | "invoice" | "receipt" | "credit_memo" | "change_order" | "completion_certificate" | "warranty";

export interface DeliveryFile {
  readonly kind: DeliveryFileKind;
  readonly sha256: string;
}

/**
 * The files a delivery must carry, from the bound documents only (never the request): the quote's document for
 * a quote; the notice alone for a cancellation notice; the contract and notice for an agreement or a reminder; plus the execution record for an executed copy;
 * the stored invoice for an invoice or a payment reminder (a reminder binds its invoice), the receipt for a receipt, the credit memo for a credit memo; the
 * change-order document for a change order, the stored closeout document of its own kind for a certificate or warranty.
 */
export function boundFiles(
  purpose: DeliveryPurpose,
  docs: { readonly quoteSha256: string | null; readonly contractSha256: string | null; readonly noticeSha256: string | null; readonly executionRecordSha256: string | null; readonly paymentDocument?: { readonly kind: "invoice" | "receipt" | "credit_memo"; readonly sha256: string } | null; readonly changeOrderSha256?: string | null; readonly closeoutDocument?: { readonly kind: "completion_certificate" | "warranty"; readonly sha256: string } | null },
): Maybe<readonly DeliveryFile[]> {
  if (purpose === "change_order") {
    return docs.changeOrderSha256 === undefined || docs.changeOrderSha256 === null ? unknown("a change_order delivery has no stored document to carry") : known([{ kind: "change_order", sha256: docs.changeOrderSha256 }]);
  }
  if (purpose === "completion_certificate" || purpose === "warranty") {
    const d = docs.closeoutDocument;
    if (d === undefined || d === null || d.kind !== purpose) return unknown(`a ${purpose} delivery has no stored document to carry`);
    return known([{ kind: d.kind, sha256: d.sha256 }]);
  }
  if (isMoneyPurpose(purpose)) {
    const want = purpose === "receipt" ? "receipt" : purpose === "credit_memo" ? "credit_memo" : "invoice";
    const d = docs.paymentDocument;
    if (d === undefined || d === null || d.kind !== want) return unknown(`a ${purpose} delivery has no stored document to carry`);
    return known([{ kind: d.kind, sha256: d.sha256 }]);
  }
  const need = (kind: DeliveryFileKind, sha: string | null): DeliveryFile | null => (sha === null ? null : { kind, sha256: sha });
  const list: (DeliveryFile | null)[] =
    purpose === "quote"
      ? [need("customer_quote", docs.quoteSha256)]
      : purpose === "cancellation_notice"
        ? [need("notice", docs.noticeSha256)]
        : purpose === "executed_copy"
          ? [need("contract", docs.contractSha256), need("notice", docs.noticeSha256), need("execution_record", docs.executionRecordSha256)]
          : [need("contract", docs.contractSha256), need("notice", docs.noticeSha256)];
  if (list.some((f) => f === null)) return unknown(`a ${purpose} delivery has no stored document to carry`);
  return known(list.filter((f): f is DeliveryFile => f !== null));
}

const sameFiles = (a: readonly DeliveryFile[], b: readonly DeliveryFile[]): boolean =>
  a.length === b.length && a.every((f, i) => f.kind === b[i]?.kind && f.sha256 === b[i]?.sha256);

export type SuppressReason =
  | "approval_revoked"
  | "approver_not_active"
  | "superseded"
  | "expired"
  | "document_changed"
  | "agreement_voided"
  | "agreement_cancelled"
  | "already_executed"
  | "already_paid"
  | "not_on_project"
  | "recipient_changed"
  | "opted_out"
  | "no_channel_consent"
  | "no_erecords_consent"
  | "link_expired";

/** Every suppression reason, in the order deliveryRecheck() tests them. */
export const SUPPRESS_REASONS: readonly SuppressReason[] = [
  "approval_revoked",
  "superseded",
  "expired",
  "agreement_voided",
  "agreement_cancelled",
  "already_executed",
  "already_paid",
  "link_expired",
  "approver_not_active",
  "document_changed",
  "not_on_project",
  "recipient_changed",
  "opted_out",
  "no_channel_consent",
  "no_erecords_consent",
];

/** The facts the pre-send check reads, all re-read by the server at handoff. */
export interface RecheckInput {
  readonly purpose: DeliveryPurpose;
  readonly channel: DeliveryChannel;
  readonly version: {
    readonly state: VersionState;
    /** A newer version of the option exists. */
    readonly superseded: boolean;
    readonly validUntil: IsoDay | null;
    /** The company-local day, from SQL. */
    readonly today: IsoDay;
  };
  /** The live agreement bound to the delivery; null for a quote. */
  readonly agreement: { readonly state: AgreementStoredState } | null;
  /** For a change order: the version amends an accepted root (SQL: amends_id is not null). A change order of a version that amends nothing is refused. */
  readonly versionAmends?: boolean;
  /** The approver of the delivery is still an active Owner/Admin. */
  readonly approverActive: boolean;
  /** The files recorded on the delivery, and the files its bound documents give now (boundFiles()). */
  readonly files: readonly DeliveryFile[];
  readonly boundFiles: readonly DeliveryFile[];
  /** The contact is still on the project as an owner or signer. */
  readonly contactOnProject: boolean;
  /** The normalized recipient recorded at queueing, and the contact point's value now (null when it is gone). */
  readonly recipient: { readonly snapshot: string; readonly current: string | null };
  /** The contact point's consent flag for its channel (consent_text for SMS, consent_email for email). */
  readonly channelConsent: boolean;
  /** An opt_out encounter is recorded on the project: it suppresses every channel, in person included. */
  readonly optedOut: boolean;
  /** A manual or live e_records_consent evidence row for this contact and channel (N18-7). */
  readonly eRecordsConsent: boolean;
  /**
   * The day the delivery's link would expire (an SMS or email handed to Carson's phone or mailbox), or null when it
   * carries no link. A day before today gives no link: the delivery is suppressed (link_expired; T13 review F8).
   */
  readonly linkExpiresOn?: IsoDay | null;
  /**
   * For an invoice or payment_reminder: whether the installment is paid in full by manual settled rows
   * (installmentPaid), re-read by the server. A receipt is exempt.
   */
  readonly payment?: { readonly installmentPaid: boolean };
}

export type RecheckResult = { readonly ok: true; readonly paymentState: "not_applicable" | "unpaid" } | { readonly ok: false; readonly reason: SuppressReason };

const OPEN_VERSION: readonly VersionState[] = ["approved", "issued", "accepted"];

/**
 * The pre-send recheck (CG5, invariant 9): recipient and channel, consent and suppression, the current version
 * and its approval, and the cancellation state, tested in SUPPRESS_REASONS order; the first failure is the
 * reason. From T14 an invoice or payment reminder is also suppressed once its installment is paid (already_paid); a receipt is exempt, and a money document needs an executed agreement and goes in person only. "Approval revoked" covers a version voided, returned or
 * declined; a superseded version, a voided agreement and an approver who is no longer an active Owner/Admin
 * have their own reasons.
 */
export function deliveryRecheck(i: RecheckInput): RecheckResult {
  const v = i.version;
  if (!isIsoDay(v.today) || (v.validUntil !== null && !isIsoDay(v.validUntil))) throw new RangeError("Days are YYYY-MM-DD");
  const money = isMoneyPurpose(i.purpose);
  const payable = i.purpose === "invoice" || i.purpose === "payment_reminder";
  const t15 = isT15Purpose(i.purpose);
  if (payable && i.payment === undefined) throw new TypeError(`A ${i.purpose} delivery needs the installment's payment state`);
  const no = (reason: SuppressReason): RecheckResult => ({ ok: false, reason });
  if (!OPEN_VERSION.includes(v.state)) return no("approval_revoked");
  if (v.superseded) return no("superseded");
  if (v.state !== "accepted" && v.validUntil !== null && v.today > v.validUntil) return no("expired");
  if (i.purpose !== "quote") {
    if (i.agreement === null) throw new TypeError(`A ${i.purpose} delivery is bound to an agreement`);
    const a = i.agreement.state;
    if (a === "voided") return no("agreement_voided");
    if (a === "cancelled") return no("agreement_cancelled");
    if (money) {
      if (a !== "executed") return no("approval_revoked");
      if (payable && i.payment?.installmentPaid === true) return no("already_paid");
    } else if (t15) {
      // An executed agreement only; a change order also only on a version that amends one.
      if (a !== "executed" || (i.purpose === "change_order" && i.versionAmends !== true)) return no("approval_revoked");
    } else if (i.purpose === "executed_copy" || i.purpose === "cancellation_notice" ? a !== "executed" : a !== "approved") return no(a === "executed" ? "already_executed" : "approval_revoked");
  }
  if (i.linkExpiresOn !== undefined && i.linkExpiresOn !== null) {
    if (!isIsoDay(i.linkExpiresOn)) throw new RangeError("Days are YYYY-MM-DD");
    if (i.linkExpiresOn < v.today) return no("link_expired");
  }
  if (!i.approverActive) return no("approver_not_active");
  if (!sameFiles(i.files, i.boundFiles)) return no("document_changed");
  if (!i.contactOnProject) return no("not_on_project");
  if (isElectronic(i.channel) && (i.recipient.current === null || i.recipient.current !== i.recipient.snapshot)) return no("recipient_changed");
  if (i.optedOut) return no("opted_out");
  if (isElectronic(i.channel) && !i.channelConsent) return no("no_channel_consent");
  if (isElectronic(i.channel) && !i.eRecordsConsent) return no("no_erecords_consent");
  return { ok: true, paymentState: payable ? "unpaid" : "not_applicable" };
}

/**
 * The day a link stops working, at the midnight ending it. A quote, agreement or reminder link expires on the
 * earlier of valid_until and the day Owner/Admin enters; while valid_until is unset (CLK-10) an entered day is
 * required. An executed copy, a money paper and a change order, certificate or warranty (A38a) use the entered day only. There is no default lifetime: unknown is refused.
 */
export function linkExpiryDay(i: { readonly validUntil: IsoDay | null; readonly enteredDay: IsoDay | null; readonly today: IsoDay; readonly purpose: DeliveryPurpose }): Maybe<IsoDay> {
  for (const d of [i.validUntil, i.enteredDay, i.today]) if (d !== null && !isIsoDay(d)) throw new RangeError("Days are YYYY-MM-DD");
  if (i.enteredDay !== null && i.enteredDay < i.today) return unknown("the link expiry day is before today");
  if (i.purpose === "executed_copy" || isNoticePurpose(i.purpose) || isMoneyPurpose(i.purpose) || isT15Purpose(i.purpose)) return i.enteredDay === null ? unknown(`enter a link expiry day for the ${isNoticePurpose(i.purpose) ? "notice" : "executed copy"} (no default lifetime)`) : known(i.enteredDay);
  if (i.validUntil === null) return i.enteredDay === null ? unknown("valid-until is not set (CLK-10): enter a link expiry day") : known(i.enteredDay);
  if (i.validUntil < i.today) return unknown("the quote's valid-until day has passed");
  if (i.enteredDay === null) return known(i.validUntil);
  if (i.enteredDay > i.validUntil) return unknown("the link expiry day is after the quote's valid-until day");
  return known(i.enteredDay);
}

/** The label on every simulated message: it is never sent to a customer and satisfies no gate (invariant 10). */
export const SIMULATED_PREFIX = "[Simulated - not sent to a customer] ";

/** The longest composed message: two SMS segments of 160 characters. */
export const MESSAGE_MAX = 320;

/** Which part of a composed message could not be carried: the server answers 409 naming it, never 500 (review F11). */
export type MessageField = "companyName" | "propertyLine" | "link" | "expiry" | "length";

/** A message that cannot be composed: its text names the field and the character, for people. */
export class MessageTextError extends RangeError {
  readonly field: MessageField;
  constructor(field: MessageField, message: string) {
    super(message);
    this.name = "MessageTextError";
    this.field = field;
  }
}

/**
 * The typographic characters a PDF prints (WinAnsi) that a plain-text message spells in ASCII: smart quotes, dashes, the
 * ellipsis, fractions and a few letters with no accent to drop (review F11). Anything else outside ASCII is refused.
 */
const ASCII_SPELLING: Readonly<Record<string, string>> = {
  "\u2018": "'",
  "\u2019": "'",
  "\u201a": "'",
  "\u201b": "'",
  "\u2032": "'",
  "\u201c": '"',
  "\u201d": '"',
  "\u201e": '"',
  "\u2033": '"',
  "\u2013": "-",
  "\u2014": "-",
  "\u2012": "-",
  "\u2015": "-",
  "\u2212": "-",
  "\u2026": "...",
  "\u2022": "*",
  "\u00b7": "*",
  "\u00bd": " 1/2",
  "\u00bc": " 1/4",
  "\u00be": " 3/4",
  "\u00d7": "x",
  "\u00f8": "o",
  "\u00d8": "O",
  "\u00e6": "ae",
  "\u00c6": "AE",
  "\u0153": "oe",
  "\u0152": "OE",
  "\u00df": "ss",
  "\u00f0": "d",
  "\u00d0": "D",
  "\u00fe": "th",
  "\u00de": "Th",
  "\u2122": "TM",
  "\u00ae": "(R)",
  "\u00a9": "(C)",
};

/** Typed text as an SMS carries it: accents dropped (NFD, marks removed), typographic characters spelled in ASCII; any other non-ASCII character is refused. */
function ascii(field: MessageField, what: string, value: string): string {
  const spelled = [...value.normalize("NFD").replace(/\p{M}/gu, "")].map((ch) => ASCII_SPELLING[ch] ?? ch).join("");
  const out = spelled.replace(/\s+/g, " ").trim();
  for (const ch of out) {
    const c = ch.codePointAt(0) ?? 0;
    if (c < 32 || c > 126) throw new MessageTextError(field, `${what} holds "${ch}", which a plain-text message cannot carry`);
  }
  return out;
}

const PURPOSE_TEXT: Readonly<Record<DeliveryPurpose, string>> = {
  quote: "your roof replacement quote",
  agreement: "your roof replacement agreement and notice of cancellation",
  executed_copy: "your copy of the signed roof replacement agreement",
  cancellation_notice: "your roof replacement notice of cancellation",
  reminder: "a reminder: your roof replacement agreement and notice of cancellation",
  change_order: "your change order",
  completion_certificate: "your certificate of completion",
  warranty: "your warranty",
  invoice: "your invoice",
  receipt: "your payment receipt",
  credit_memo: "your credit memo",
  payment_reminder: "a reminder: your invoice",
};

/**
 * The message Carson's phone or mailbox sends, ASCII and at most MESSAGE_MAX characters. A long property line is
 * shortened to fit; the company name and link never are. A simulated message carries SIMULATED_PREFIX and never
 * a link. No legal wording: the documents behind the link carry the terms.
 */
export function composeHandoffMessage(i: {
  readonly companyName: string;
  readonly purpose: DeliveryPurpose;
  readonly propertyLine: string;
  readonly linkUrl: string | null;
  readonly expiresOnText: string | null;
  readonly simulated: boolean;
}): string {
  if (i.simulated && i.linkUrl !== null) throw new TypeError("A simulated message carries no link");
  if (!i.simulated && i.linkUrl === null) throw new TypeError("A message handed to Carson's phone or mailbox carries its link");
  const company = ascii("companyName", "The company name", i.companyName);
  if (company === "") throw new MessageTextError("companyName", "A message names the company");
  const link = i.linkUrl === null ? null : ascii("link", "The link", i.linkUrl);
  const expires = i.expiresOnText === null ? null : ascii("expiry", "The expiry", i.expiresOnText);
  const prefix = i.simulated ? SIMULATED_PREFIX : "";
  const compose = (property: string): string => {
    const where = property === "" ? "" : ` for ${property}`;
    const body = link === null ? ` is ready. Your contractor will share it with you.` : `: ${link}`;
    // A date beside a notice of cancellation could be read as a cancellation deadline: the notice's message gives none (counsel to confirm).
    const until = link !== null && expires !== null && i.purpose !== "cancellation_notice" ? ` (link works until ${expires})` : "";
    return `${prefix}${company}: ${PURPOSE_TEXT[i.purpose]}${where}${body}${until}`;
  };
  let property = ascii("propertyLine", "The property line", i.propertyLine);
  let message = compose(property);
  while (message.length > MESSAGE_MAX && property.length > 0) {
    property = property.length > 4 ? `${property.slice(0, property.length - 4).trimEnd()}...` : "";
    message = compose(property);
  }
  if (message.length > MESSAGE_MAX) throw new MessageTextError("length", `The message is longer than ${MESSAGE_MAX} characters even without the property line`);
  return message;
}

/**
 * The mailto: subject. The quote, agreement, reminder and executed-copy subjects are the ones that went out before A38a, byte for byte
 * ("your quote", "your agreement"); a paper that could only go in person before (A38a) gets its own words, the same map the body uses.
 */
export function composeHandoffSubject(i: { readonly companyName: string; readonly purpose: DeliveryPurpose }): string {
  const text = i.purpose === "quote" ? "your quote" : i.purpose === "cancellation_notice" ? "your notice of cancellation" : i.purpose === "agreement" || i.purpose === "reminder" || i.purpose === "executed_copy" ? "your agreement" : PURPOSE_TEXT[i.purpose];
  return `${i.companyName}: ${text}`;
}

/** The message as stored: the link replaced by "[link]", so the token is in no column (only its SHA-256 is). */
export function redactLink(text: string, url: string): string {
  if (url === "") throw new RangeError("No link to redact");
  const out = text.split(url).join("[link]");
  if (out.includes(url)) throw new Error("The link is still in the stored message");
  return out;
}

// ---------- public links (FX15-f)

export type LinkPurpose = "documents" | "review_and_sign";
export type LinkAction = "read" | "file" | "consent" | "sign";

export type LinkAccess =
  | { readonly ok: true }
  | { readonly ok: false; readonly status: 403 | 404 | 410; readonly code: "link_unavailable" | "link_expired" | "link_revoked" | "link_closed" | "wrong_purpose" | "wrong_audience" | "consent_required" };

/**
 * Whether a public link may do `action` (FX15-f). Unknown: 404. Expired or revoked (revoked wins): 410. A
 * version superseded, voided, returned, declined or expired, a voided agreement, another version of the project
 * accepted, or, for a review-and-sign link, an agreement executed or cancelled, closes the link (linkClosed()): 410.
 * Only a review_and_sign link consents or signs (403 wrong_purpose); a file must be one the link was issued with (403
 * wrong_audience); a review_and_sign file opens only after this link's own consent (403 consent_required).
 */
export function linkAccess(i: {
  readonly state: "unknown" | "expired" | "revoked" | "live";
  readonly purpose: LinkPurpose;
  readonly action: LinkAction;
  readonly closed: boolean;
  readonly fileBound?: boolean;
  readonly consented?: boolean;
}): LinkAccess {
  if (i.state === "unknown") return { ok: false, status: 404, code: "link_unavailable" };
  if (i.state === "revoked") return { ok: false, status: 410, code: "link_revoked" };
  if (i.state === "expired") return { ok: false, status: 410, code: "link_expired" };
  if (i.closed) return { ok: false, status: 410, code: "link_closed" };
  if ((i.action === "consent" || i.action === "sign") && i.purpose !== "review_and_sign") return { ok: false, status: 403, code: "wrong_purpose" };
  if (i.action === "file" && i.fileBound !== true) return { ok: false, status: 403, code: "wrong_audience" };
  if ((i.action === "file" || i.action === "sign") && i.purpose === "review_and_sign" && i.consented !== true) return { ok: false, status: 403, code: "consent_required" };
  return { ok: true };
}

/**
 * A version or agreement state that closes every link to it (410 link_closed). Once another version of the project is
 * accepted, every link of this version closes too, whatever its own state (F-A, Carson-delegated 2026-11-07): changes
 * go through a change order (T15), and a cancelled agreement does not reopen them. A review-and-sign link closes once
 * its agreement is no longer open for signatures (executed, cancelled or voided; review F13); a documents link (the
 * quote, the executed copy) closes only with a voided agreement.
 */
export function linkClosed(i: {
  readonly purpose: LinkPurpose;
  readonly versionState: VersionState;
  readonly superseded: boolean;
  readonly validUntil: IsoDay | null;
  readonly today: IsoDay;
  readonly agreementState: AgreementStoredState | null;
  /** Another version of the same project is accepted (the database's project_has_accepted_version()). */
  readonly otherAccepted: boolean;
}): boolean {
  if (i.otherAccepted === true) return true;
  if (!OPEN_VERSION.includes(i.versionState) || i.superseded) return true;
  if (i.versionState !== "accepted" && i.validUntil !== null && i.today > i.validUntil) return true;
  if (i.purpose === "review_and_sign") return i.agreementState !== "approved";
  return i.agreementState === "voided";
}

export interface SupersedeVersion {
  readonly id: string;
  readonly state: VersionState;
  readonly amendsId: string | null;
}

/**
 * The domain twin of SQL version_is_superseded (T15): a version is superseded once a successor exists, except where
 * it is accepted and every successor amends its root (coalesce(amendsId, id)), so an executed copy, invoice, receipt
 * or payment reminder of the contract survives a change order. The server computes RecheckInput.version.superseded with it.
 */
export function versionIsSuperseded(v: SupersedeVersion, successors: readonly { readonly supersedesId: string; readonly amendsId: string | null }[]): boolean {
  const direct = successors.filter((s) => s.supersedesId === v.id);
  if (direct.length === 0) return false;
  const root = v.amendsId ?? v.id;
  return !(v.state === "accepted" && direct.every((s) => s.amendsId === root));
}
