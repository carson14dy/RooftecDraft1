import { randomBytes } from "node:crypto";

import { recordStep } from "./steps";
import {
  type ContactChannel,
  DELIVERY_CHANNELS,
  type DeliveryChannel,
  type DeliveryFile,
  type DeliveryPurpose,
  type DeliveryStatus,
  MessageTextError,
  SIMULATED_PREFIX,
  type SuppressReason,
  boundFiles,
  canonicalJson,
  composeHandoffMessage,
  composeHandoffSubject,
  deliveryRecheck,
  formatLongDay,
  handoffUri,
  initialDeliveryStatus,
  isElectronic,
  isMoneyPurpose,
isNoticePurpose,
  isSafeHandoffRecipient,
  isT15Purpose,
  linkExpiryDay,
  redactLink,
  suppressionReason,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type AgreementRow, companyIdentity, dayField, getAgreement, instantField, memberNames, obj, refuseSpanishAgreement, refuseSpanishPaper, refuseSpanishPapers, uuidField } from "./agreements";
import { type Action, can, HttpError } from "./authorize";
import { ISO_US } from "./clocks";
import type { RequestPool } from "./db-logins";
import { type Handler, idParam, oneOf, revision, staleOrMissing, text } from "./http";
import { getProjectRef } from "./measurements";
import { sha256Hex } from "./quote-pdf";
import type { BinaryHandler } from "./buildings/routes";
import { registerCloseoutDocumentRoutes } from "./closeout-documents";
import { requireAcknowledgedAcross, type Subject, type Warning } from "./warnings";

type BinaryRoute = (action: Action, handler: BinaryHandler) => express.RequestHandler;
import { getVersion, idempotency, lockedVersion, printable, projectHasAcceptedVersion, type VersionRow } from "./quotes";

/**
 * Deliveries at $0 (T13; S4, CG5, N18-1, N18-7, invariants 4, 9 and 10). Nothing is sent by the app: an SMS or email
 * is composed here and handed to Carson's own phone or mailbox once, as an sms: or mailto: link with the text, and
 * Carson confirms it sent or failed; paper goes in person; a simulated delivery is labelled, carries no link and
 * satisfies no gate. Each recipient gets one row. Before anything leaves, the pre-send check (CG5) runs again on
 * facts re-read under the quote-chain locks; a failed check suppresses the row with its reason and hands out nothing.
 * A link is a 256-bit token in the URL's fragment (never a path, which proxies log); only its SHA-256 is stored, and
 * the stored message has the link replaced by "[link]". Once another version of the project is accepted, a version is
 * never queued (a draft reminder's review included), handed off or sent in person (409 version_accepted, F-A); a handed SMS or email Carson confirms as sent
 * already left his phone, so its outcome is recorded as it happened.
 */

const VERSION_ACCEPTED = "Another version of this project is accepted; changes go through a change order.";

/** A draft has no stored document yet (it is made at approval), so the stop that stays says what to do first. */
const NOT_APPROVED_YET = (v: { state: string }): string => (v.state === "draft" ? " Approve this version first." : "");

/**
 * Warnings that never stop a send (gates 2, docs/spec/acknowledge.md). The facts are the version's and the agreement's at that moment; the press is recorded on
 * the version (superseded, another accepted: the same press serves the queue, the review and the handoff) or on the agreement (not executed).
 */
function versionWarnings(v: VersionRow, superseded: boolean, anotherAccepted: boolean): Warning[] {
  const out: Warning[] = [];
  if (superseded) {
    out.push({ key: "delivery.superseded_version", text: `Version ${v.number} has a newer version, so what goes out is no longer the latest one.`, values: { versionNumber: v.number } });
  }
  if (anotherAccepted) {
    out.push({ key: "delivery.another_version_accepted", text: `${VERSION_ACCEPTED} Version ${v.number} goes out as it is.`, values: { versionNumber: v.number } });
  }
  return out;
}

/**
 * The agreement's and the version's warnings of one send, asked together: ONE 409 holds them all, so the Owner presses Acknowledge once and the same request
 * goes again (docs/spec/acknowledge.md). Each press is recorded on its own subject (the agreement, the version) in the same transaction.
 */
async function acknowledgeSend(c: pg.PoolClient, v: VersionRow, a: AgreementRow | null, purpose: DeliveryPurpose, version: Warning[], body: unknown): Promise<void> {
  const agreement: Subject | null = a === null ? null : { table: "agreement", id: a.id, projectId: a.project_id };
  const groups: Array<{ subject: Subject; warnings: Warning[] }> = [];
  if (agreement !== null && a !== null) groups.push({ subject: agreement, warnings: notExecutedWarning(a, purpose) });
  groups.push({ subject: { table: "estimate_version", id: v.id, projectId: v.project_id }, warnings: version });
  await requireAcknowledgedAcross(c, groups, body);
}

/**
 * The agreement is not executed: for a money document or a change order (no other purpose), a warning with the agreement's state. The record is on the
 * agreement and holds the state: a press given while it was approved does not cover it once it is voided or cancelled (the database reads the state too).
 */
function notExecutedWarning(a: AgreementRow, purpose: DeliveryPurpose): Warning[] {
  const money = isMoneyPurpose(purpose);
  if (a.state === "executed" || (!money && purpose !== "change_order")) return [];
  return [
    {
      key: money ? "delivery.money_document_not_executed" : "delivery.change_order_not_executed",
      text: `The agreement is ${a.state}, not executed; ${money ? "money documents belong on an executed agreement" : "a change order belongs on an executed agreement"}.`,
      values: { agreementState: a.state },
    },
  ];
}

type Route = (action: Action, handler: Handler) => express.RequestHandler;

interface DeliveryRow {
  id: string;
  project_id: string;
  version_id: string;
  agreement_id: string | null;
  purpose: DeliveryPurpose;
  channel: DeliveryChannel;
  capability_mode: "simulated" | "manual";
  project_contact_id: string;
  contact_point_id: string | null;
  recipient_snapshot: string;
  files: DeliveryFile[];
  link_expires_on: string | null;
  link_id: string | null;
  message_text: string | null;
  message_sha256: string | null;
  status: DeliveryStatus;
  suppressed_reason: string | null;
  failed_reason: string | null;
  idempotency_key: string;
  request_sha256: string;
  created_by: string;
  created_at: string;
  approved_by: string | null;
  approved_at: string | null;
  handed_by: string | null;
  handed_at: string | null;
  sent_at: string | null;
  outcome_by: string | null;
  outcome_at: string | null;
  revision: number;
  link_expires_at: string | null;
  link_revoked_at: string | null;
  contact_name: string;
  payment_document_id: string | null;
  closeout_document_id: string | null;
}

const DELIVERY_SELECT = `
  select d.id, d.project_id, d.version_id, d.agreement_id, d.purpose, d.channel, d.capability_mode, d.project_contact_id, d.contact_point_id,
         d.recipient_snapshot, d.files, to_char(d.link_expires_on, 'YYYY-MM-DD') as link_expires_on, d.link_id, d.message_text, d.message_sha256,
         d.status, d.suppressed_reason, d.failed_reason, d.idempotency_key, d.request_sha256, d.created_by, ${ISO_US("d.created_at")} as created_at,
         d.approved_by, ${ISO_US("d.approved_at")} as approved_at, d.handed_by, ${ISO_US("d.handed_at")} as handed_at,
         ${ISO_US("d.sent_at")} as sent_at, d.outcome_by, ${ISO_US("d.outcome_at")} as outcome_at, d.revision,
         ${ISO_US("l.expires_at")} as link_expires_at, ${ISO_US("l.revoked_at")} as link_revoked_at, ct.name as contact_name, d.payment_document_id, d.closeout_document_id
    from delivery d
    left join signed_link l on l.company_id = d.company_id and l.id = d.link_id
    join project_contact pc on pc.company_id = d.company_id and pc.id = d.project_contact_id
    join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id`;

async function getDelivery(c: pg.PoolClient, id: string): Promise<DeliveryRow> {
  const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return rows[0];
}

/**
 * Whether a version is superseded, by the database's own rule (version_is_superseded, migration 026): a change order does
 * not supersede the accepted contract it amends, so v1's executed copy, invoices, receipts and reminders stay sendable
 * after an accepted change; any other successor still supersedes.
 */
async function isSuperseded(c: pg.PoolClient, versionId: string, purpose: DeliveryPurpose): Promise<boolean> {
  // The carve-out is only for the executed copy, money documents and the T15 purposes; a quote, an agreement for signing
  // and a quote reminder are superseded by any direct successor (as on A11).
  if (purpose === "quote" || purpose === "agreement" || purpose === "reminder") {
    const { rows } = await c.query<{ s: boolean }>("select exists (select 1 from estimate_version where supersedes_id = $1) as s", [versionId]);
    return rows[0]?.s === true;
  }
  const { rows } = await c.query<{ s: boolean }>("select version_is_superseded(app_company_id(), $1) as s", [versionId]);
  return rows[0]?.s === true;
}

/** A recipient as the log shows it: never the whole number or address. */
export function maskRecipient(channel: DeliveryChannel, value: string): string {
  if (channel === "in_person") return value;
  if (channel === "sms_carson_phone") return `phone ending ${value.slice(-4)}`;
  const at = value.indexOf("@");
  return at <= 0 ? "email" : `${value[0]}***${value.slice(at)}`;
}

const CHANNEL_TEXT: Record<DeliveryChannel, string> = {
  sms_carson_phone: "SMS from Carson's phone",
  email_carson_mailbox: "Email from Carson's mailbox",
  in_person: "In person",
};

/** One delivery as the log shows it: masked recipient, status, mode, who and when, version, files, link expiry. Never a token. */
function deliveryView(d: DeliveryRow, names: Map<string, string>) {
  const who = (id: string | null, at: string | null) => (id === null || at === null ? null : { userId: id, name: names.get(id) ?? null, at });
  return {
    id: d.id,
    purpose: d.purpose,
    channel: d.channel,
    channelText: CHANNEL_TEXT[d.channel],
    mode: d.capability_mode,
    simulated: d.capability_mode === "simulated",
    projectContactId: d.project_contact_id,
    contactName: d.contact_name,
    recipient: maskRecipient(d.channel, d.recipient_snapshot),
    versionId: d.version_id,
    agreementId: d.agreement_id,
    paymentDocumentId: d.payment_document_id,
    closeoutDocumentId: d.closeout_document_id,
    files: d.files,
    status: d.status,
    suppressedReason: d.suppressed_reason,
    failedReason: d.failed_reason,
    message: d.message_text,
    messageSha256: d.message_sha256,
    link:
      d.link_id === null
        ? d.link_expires_on === null
          ? null
          : { expiresOn: d.link_expires_on, linkId: null, revoked: false }
        : { linkId: d.link_id, expiresOn: d.link_expires_on, expiresAt: d.link_expires_at, revoked: d.link_revoked_at !== null, revokedAt: d.link_revoked_at },
    created: who(d.created_by, d.created_at),
    approved: who(d.approved_by, d.approved_at),
    handed: who(d.handed_by, d.handed_at),
    sentAt: d.sent_at,
    outcome: who(d.outcome_by, d.outcome_at),
    revision: d.revision,
  };
}

async function viewsOf(c: pg.PoolClient, rows: DeliveryRow[]) {
  const names = await memberNames(c, rows.flatMap((d) => [d.created_by, d.approved_by, d.handed_by, d.outcome_by]));
  return rows.map((d) => deliveryView(d, names));
}

/** The files a delivery carries, from the stored documents only (never the request). */
async function filesFor(
  c: pg.PoolClient,
  purpose: DeliveryPurpose,
  v: VersionRow,
  agreementId: string | null,
  paymentDocumentId: string | null = null,
  closeoutDocumentId: string | null = null,
): Promise<DeliveryFile[] | null> {
  if (isT15Purpose(purpose)) {
    // A change order, a certificate or a warranty binds its stored document, as the database computes it (migration 033).
    const { rows } = await c.query<{ files: DeliveryFile[] | null }>("select delivery_bound_files(app_company_id(), $1::delivery_purpose, $2, $3, $4, $5) as files", [purpose, v.id, agreementId, paymentDocumentId, closeoutDocumentId]);
    return rows[0]?.files ?? null;
  }
  const docs = {
    quoteSha256: v.document_sha256,
    contractSha256: null as string | null,
    noticeSha256: null as string | null,
    executionRecordSha256: null as string | null,
    paymentDocument: null as { kind: "invoice" | "receipt" | "credit_memo"; sha256: string } | null,
  };
  if (isMoneyPurpose(purpose)) {
    const { rows } = await c.query<{ kind: "invoice" | "receipt" | "credit_memo"; sha256: string }>("select kind, sha256 from payment_document where id = $1", [paymentDocumentId]);
    docs.paymentDocument = rows[0] ?? null;
  } else if (agreementId !== null) {
    const { rows } = await c.query<{ kind: string; sha256: string }>("select kind, sha256 from agreement_document where agreement_id = $1", [agreementId]);
    for (const r of rows) {
      if (r.kind === "contract") docs.contractSha256 = r.sha256;
      if (r.kind === "notice") docs.noticeSha256 = r.sha256;
      if (r.kind === "execution_record") docs.executionRecordSha256 = r.sha256;
    }
  }
  const files = boundFiles(purpose, docs);
  return files.known ? [...files.value] : null;
}

/** The facts the pre-send check reads, re-read now (under the quote-chain locks). */
async function recheckFacts(c: pg.PoolClient, d: DeliveryRow, v: VersionRow, a: AgreementRow | null) {
  const { rows } = await c.query<{
    approver_active: boolean;
    on_project: boolean;
    current: string | null;
    consent_text: boolean | null;
    consent_email: boolean | null;
    opted_out: boolean;
    erecords: boolean;
  }>(
    `select exists (select 1 from membership m where m.user_id = $1 and m.revoked_at is null and m.role = 'owner_admin') as approver_active,
            exists (select 1 from project_contact pc where pc.id = $2 and pc.project_id = $3 and pc.role in ('owner', 'signer', 'payer'))
              and ($7 or $4::uuid is null or exists (select 1 from agreement_signer s where s.agreement_id = $4 and s.project_contact_id = $2)) as on_project,
            nullif(cp.normalized, '') as current, cp.consent_text, cp.consent_email,
            (exists (select 1 from encounter_outcome e where e.project_id = $3 and e.kind = 'opt_out')
              or (cp.id is not null and contact_point_opted_out(cp.id))) as opted_out,
            exists (select 1 from evidence e where e.kind = 'e_records_consent' and e.capability_mode in ('manual', 'live') and e.subject_table = 'project_contact'
                      and e.subject_id in (select p2.id::text from project_contact p1 join project_contact p2 on p2.company_id = p1.company_id
                                             and p2.project_id = p1.project_id and p2.contact_id = p1.contact_id where p1.id = $2)
                      and (e.detail ->> 'channel') = $6) as erecords
       from (select 1) one
       left join contact_point cp on cp.id = $5 and cp.contact_id = (select contact_id from project_contact where id = $2)`,
    [d.approved_by, d.project_contact_id, d.project_id, d.agreement_id, d.contact_point_id, d.channel === "sms_carson_phone" ? "sms" : "email", isMoneyPurpose(d.purpose) || isT15Purpose(d.purpose)],
  );
  const f = rows[0]!;
  const merged = await mergedStops(c, d.project_contact_id);
  let bound = (await filesFor(c, d.purpose, v, d.agreement_id, d.payment_document_id, d.closeout_document_id)) ?? [];
  // A certificate or warranty queued on one contract version is not handed over once a change moved the contract (document_changed, as 033).
  if ((d.purpose === "completion_certificate" || d.purpose === "warranty") && d.agreement_id !== null) {
    const now = (await c.query<{ id: string | null }>("select agreement_contract_version(app_company_id(), $1)::text as id", [d.agreement_id])).rows[0]?.id ?? null;
    if (now !== d.version_id) bound = [];
  }
  const amends = (await c.query<{ amends: boolean }>("select amends_id is not null as amends from estimate_version where id = $1", [v.id])).rows[0]?.amends === true;
  let payment: { installmentPaid: boolean } | undefined;
  if (d.purpose === "invoice" || d.purpose === "payment_reminder") {
    const { rows: paid } = await c.query<{ paid: boolean }>(
      `select installment_paid_cents(app_company_id(), pd.schedule_id, pd.installment_kind)
              + installment_credit_cents(app_company_id(), pd.schedule_id, pd.installment_kind) >= i.amount_cents as paid
         from payment_document pd join installment i on i.company_id = pd.company_id and i.schedule_id = pd.schedule_id and i.kind = pd.installment_kind
        where pd.id = $1`,
      [d.payment_document_id],
    );
    payment = { installmentPaid: paid[0]?.paid === true };
  }
  // Gates 2: a newer version, or a money document or change order beside an agreement that is not executed, that the Owner acknowledged at the queue is
  // not suppressed for that reason (migration 355 does the same in delivery_recheck).
  // The press on the agreement counts only for the state it was given for (agreement_state_acknowledged).
  const supersededNow =
    (await isSuperseded(c, v.id, d.purpose)) &&
    !(await c.query<{ ok: boolean }>("select warning_acknowledged('estimate_version', $1, 'delivery.superseded_version') as ok", [v.id])).rows[0]?.ok;
  const notExecutedKey = isMoneyPurpose(d.purpose) ? "delivery.money_document_not_executed" : d.purpose === "change_order" ? "delivery.change_order_not_executed" : null;
  const agreementAcknowledged =
    a !== null && notExecutedKey !== null &&
    (await c.query<{ ok: boolean }>("select agreement_state_acknowledged($1, $2, $3) as ok", [a.id, notExecutedKey, a.state])).rows[0]?.ok === true;
  return deliveryRecheck({
    purpose: d.purpose,
    channel: d.channel,
    version: { state: v.state, superseded: supersededNow, validUntil: v.valid_until, today: v.today },
    versionAmends: amends,
    agreement: a === null ? null : { state: agreementAcknowledged ? "executed" : a.state },
    approverActive: d.approved_by !== null && f.approver_active,
    files: d.files,
    boundFiles: bound,
    contactOnProject: f.on_project,
    recipient: { snapshot: d.recipient_snapshot, current: f.current },
    ...suppressionInputs(d.channel, f.opted_out || merged.optedOut, merged.consentFalseText ? false : f.consent_text, merged.consentFalseEmail ? false : f.consent_email, { text: merged.stoppedText, email: merged.stoppedEmail }),
    eRecordsConsent: f.erecords,
    linkExpiresOn: d.link_expires_on,
    ...(payment ? { payment } : {}),
  });
}

/**
 * A45: what the recipient's customer has stopped. A customer's own stop (migration 072: contact.stop_*_at, on the recipient or on any contact
 * merged with it, an unmerged contact being a group of one) stops the channel for every member. Only when the recipient is one of several contacts
 * merged into a customer does a stop recorded elsewhere reach it: an opt-out on any member's jobs, or consent false on a member's phone
 * numbers (text) or email addresses. Not merged: the project's own opt-out and the chosen point's consent decide, as before.
 */
export async function mergedStops(c: pg.PoolClient, projectContactId: string): Promise<{ optedOut: boolean; consentFalseText: boolean; consentFalseEmail: boolean; stoppedText: boolean; stoppedEmail: boolean }> {
  const { rows } = await c.query<{ opted_out: boolean; consent_false_text: boolean; consent_false_email: boolean; stopped_text: boolean; stopped_email: boolean }>(
    `with me as (select coalesce(c.merged_into, c.id) as survivor from project_contact pc join contact c on c.id = pc.contact_id where pc.id = $1),
          grp as (select c.id, c.stop_text_at, c.stop_email_at from contact c, me where c.id = me.survivor or c.merged_into = me.survivor),
          pts as (select cp.contact_id, bool_or(cp.consent_text) filter (where cp.kind = 'phone') as text, bool_or(cp.consent_email) filter (where cp.kind = 'email') as email
                    from contact_point cp where cp.contact_id in (select id from grp) and cp.normalized <> '' group by cp.contact_id)
     select (select count(*) from grp) > 1
              and exists (select 1 from encounter_outcome e join project_contact p on p.project_id = e.project_id
                           where p.contact_id in (select id from grp) and e.kind = 'opt_out') as opted_out,
            (select count(*) from grp) > 1 and exists (select 1 from pts where text is false) as consent_false_text,
            (select count(*) from grp) > 1 and exists (select 1 from pts where email is false) as consent_false_email,
            exists (select 1 from grp where stop_text_at is not null) as stopped_text,
            exists (select 1 from grp where stop_email_at is not null) as stopped_email`,
    [projectContactId],
  );
  const r = rows[0]!;
  return { optedOut: r.opted_out, consentFalseText: r.consent_false_text, consentFalseEmail: r.consent_false_email, stoppedText: r.stopped_text, stoppedEmail: r.stopped_email };
}

/**
 * A45: the recheck's two suppression inputs, decided by the one rule in the domain (isSuppressed, CG5). The outcome is what the two inline
 * lookups gave before: an opt-out stops every channel and is reported first; consent is read for the SMS and email channels only. A customer's
 * stop on the channel is the same refusal as a missing consent here (no_channel_consent): the delivery's reasons are unchanged; the panel
 * says which of the two it is.
 */
function suppressionInputs(
  channel: DeliveryChannel,
  optedOut: boolean,
  consentText: boolean | null,
  consentEmail: boolean | null,
  stopped: { text: boolean; email: boolean },
): { optedOut: boolean; channelConsent: boolean } {
  const as: ContactChannel = channel === "sms_carson_phone" ? "text" : channel === "email_carson_mailbox" ? "email" : "in_person";
  const reason = suppressionReason({ optedOut, consent: { call: null, text: consentText, email: consentEmail }, stopped: { call: false, ...stopped } }, as);
  return { optedOut: reason === "opted_out", channelConsent: reason !== "no_channel_consent" && reason !== "stopped" };
}

/** One executed copy as requested: the signer, the channel, and for an SMS or email the signer's phone number or email. */
export interface CopyRequest {
  readonly projectContactId: string;
  readonly channel: DeliveryChannel;
  readonly contactPointId: string | null;
}

/**
 * The pre-send check (CG5) for an executed copy before it is queued, on the channel chosen for it: the signer on the
 * project, the phone number or email the signer's own, its channel consent and the manual e-records consent (N18-7).
 * A copy that would be suppressed at its handoff is refused before anything commits, so a signer is never left without
 * a deliverable executed copy (review F1). An opt-out suppresses every channel alike, and the check reads the same three as the handoff's
 * recheck (recheckFacts): the job's own opt-out, one on the number or address on another job (contact_point_opted_out) and one in the merge group. A45: a customer's stop, and an opt-out on another contact merged into the customer, are honoured here.
 */
export async function executedCopyBlock(c: pg.PoolClient, a: { id: string; project_id: string }, copy: CopyRequest, today: string): Promise<SuppressReason | null> {
  const { rows } = await c.query<{ on_project: boolean; opted_out: boolean; current: string | null; kind: string | null; consent_text: boolean | null; consent_email: boolean | null; erecords: boolean }>(
    `select exists (select 1 from project_contact pc where pc.id = $1 and pc.project_id = $2 and pc.role in ('owner', 'signer'))
              and exists (select 1 from agreement_signer s where s.agreement_id = $3 and s.project_contact_id = $1) as on_project,
            (exists (select 1 from encounter_outcome e where e.project_id = $2 and e.kind = 'opt_out')
              or (cp.id is not null and contact_point_opted_out(cp.id))) as opted_out,
            nullif(cp.normalized, '') as current, cp.kind, cp.consent_text, cp.consent_email,
            exists (select 1 from evidence e where e.kind = 'e_records_consent' and e.capability_mode in ('manual', 'live') and e.subject_table = 'project_contact'
                      and e.subject_id in (select p2.id::text from project_contact p1 join project_contact p2 on p2.company_id = p1.company_id
                                             and p2.project_id = p1.project_id and p2.contact_id = p1.contact_id where p1.id = $1)
                      and (e.detail ->> 'channel') = $5) as erecords
       from (select 1) one
       left join contact_point cp on cp.id = $4 and cp.contact_id = (select contact_id from project_contact where id = $1)`,
    [copy.projectContactId, a.project_id, a.id, copy.contactPointId, copy.channel === "sms_carson_phone" ? "sms" : "email"],
  );
  const f = rows[0]!;
  if (isElectronic(copy.channel) && (f.current === null || f.kind !== (copy.channel === "sms_carson_phone" ? "phone" : "email"))) {
    throw new HttpError(400, "invalid", `contactPointId is not this signer's ${copy.channel === "sms_carson_phone" ? "phone number" : "email address"}.`);
  }
  const merged = await mergedStops(c, copy.projectContactId);
  const check = deliveryRecheck({
    purpose: "executed_copy",
    channel: copy.channel,
    version: { state: "accepted", superseded: false, validUntil: null, today },
    agreement: { state: "executed" },
    approverActive: true,
    files: [],
    boundFiles: [],
    contactOnProject: f.on_project,
    recipient: { snapshot: f.current ?? "", current: f.current },
    ...suppressionInputs(copy.channel, merged.optedOut || f.opted_out, merged.consentFalseText ? false : f.consent_text, merged.consentFalseEmail ? false : f.consent_email, { text: merged.stoppedText, email: merged.stoppedEmail }),
    eRecordsConsent: f.erecords,
  });
  return check.ok ? null : check.reason;
}

const COPY_BLOCK_TEXT: Partial<Record<SuppressReason, string>> = {
  not_on_project: "the contact does not sign this agreement",
  no_channel_consent: "no consent for this channel on the phone number or email",
  no_erecords_consent: "no e-records consent for this channel (N18-7)",
  recipient_changed: "the phone number or email is not on file",
};

/** The 409 for executed copies the pre-send check would suppress: each signer, channel and reason. */
export function executedCopyRefusal(blocked: Array<CopyRequest & { reason: SuppressReason; name: string }>): HttpError {
  const lines = blocked.map((b) => `${b.name} by ${CHANNEL_TEXT[b.channel].toLowerCase()}: ${COPY_BLOCK_TEXT[b.reason] ?? b.reason.replace(/_/g, " ")}`);
  return new HttpError(409, "executed_copy_unsendable", `The executed copy could not go out: ${lines.join("; ")}. Choose another channel, or record the consent first.`, {
    copies: blocked.map((b) => ({ projectContactId: b.projectContactId, channel: b.channel, reason: b.reason })),
  });
}

/** The composed message, or a 409 naming what a plain-text message cannot carry (never a 500; review F11). */
function composeOr409(i: Parameters<typeof composeHandoffMessage>[0]): string {
  try {
    return composeHandoffMessage(i);
  } catch (error) {
    if (!(error instanceof MessageTextError)) throw error;
    if (error.field === "length") {
      throw new HttpError(409, "message_too_long", `${error.message}. Shorten the company's legal name on the company record, or hand the paper over in person.`, { field: "companyName" });
    }
    const where = error.field === "companyName" ? "the legal name on the company record" : error.field === "propertyLine" ? "the property's address" : "it";
    throw new HttpError(409, "unsendable_text", `${error.message}. Change ${where}, or hand the paper over in person.`, { field: error.field });
  }
}

/**
 * A38a: the day a paper's link stops, for a delivery that goes by link: the entered day only (a paper is not a quote, so no valid-until
 * day sets one, and there is no default lifetime). Null when every recipient is handed the paper in person.
 */
function paperLinkExpiry(recipients: ReadonlyArray<{ channel: DeliveryChannel }>, purpose: DeliveryPurpose, enteredExpiry: string | null, today: string): string | null {
  if (!recipients.some((r) => isElectronic(r.channel))) return null;
  const day = linkExpiryDay({ validUntil: null, enteredDay: enteredExpiry, today, purpose });
  if (!day.known) throw new HttpError(400, "invalid", `linkExpiresOn: ${day.reason}.`);
  return day.value;
}

/** A quote, agreement or reminder version and agreement, locked; refuses what may not be sent. */
async function lockedBinding(c: pg.PoolClient, versionId: string, agreementId: string | null, t15 = false) {
  const v = await lockedVersion(c, versionId);
  const a = agreementId === null ? null : await getAgreement(c, agreementId);
  // A change order's version amends the agreement's version, and a certificate's is its contract version (checked where
  // the delivery is made); only the other purposes are bound to the agreement's own version.
  if (!t15 && a !== null && a.version_id !== v.id) throw new HttpError(400, "invalid", "agreementId is not bound to versionId.");
  return { v, a };
}

export function registerDeliveryRoutes(api: express.Router, route: Route, options: { db: RequestPool; linkOrigin: string }, binaryRoute: BinaryRoute): void {
  const { linkOrigin } = options;

  // A money document (invoice, receipt, payment reminder, credit memo): in person or by link (A38a), a draft for Owner/Admin review, bound to
  // one stored payment document on an executed agreement. The link is made at the handoff, as for a quote; sending issues no version.
  async function moneyDelivery(
    c: pg.PoolClient,
    i: { key: string; body: unknown; purpose: DeliveryPurpose; paymentDocumentId: string; mode: "manual" | "simulated"; enteredExpiry: string | null; recipients: Array<{ projectContactId: string; channel: DeliveryChannel; contactPointId: string | null }> },
  ) {
    const { rows: found } = await c.query<{ id: string; kind: "invoice" | "receipt" | "credit_memo"; agreement_id: string; sha256: string }>(
      "select id, kind, agreement_id, sha256 from payment_document where id = $1",
      [i.paymentDocumentId],
    );
    const doc = found[0];
    if (!doc) throw new HttpError(404, "not_found", "Not found.");
    const wants = i.purpose === "receipt" ? "receipt" : i.purpose === "credit_memo" ? "credit_memo" : "invoice";
    const nounOf = (k: string) => (k === "invoice" ? "an invoice" : `a ${k.replace("_", " ")}`);
    if (doc.kind !== wants) throw new HttpError(400, "invalid", `A ${i.purpose.replace("_", " ")} carries ${nounOf(wants)}, not ${nounOf(doc.kind)}.`);
    const a = await getAgreement(c, doc.agreement_id);
    // A33a (W40, W59), A38a: the receipt prints in English only until A33b, so it is refused whatever the channel; an invoice, a payment
    // reminder (which carries the invoice) and a credit memo follow the receipt's rule once they would go by link.
    if (i.purpose === "receipt" || i.recipients.some((r) => isElectronic(r.channel))) await refuseSpanishPapers(c, a.project_id);
    const { v } = await lockedBinding(c, a.version_id, a.id);
    const requestSha256 = sha256Hex(canonicalJson({ purpose: i.purpose, paymentDocumentId: i.paymentDocumentId, mode: i.mode, enteredExpiry: i.enteredExpiry, recipients: i.recipients }));
    const keys = i.recipients.map((_r, n) => `${i.key}:${n}`);
    const { rows: replay } = await c.query<{ id: string; idempotency_key: string; request_sha256: string }>(
      "select id, idempotency_key, request_sha256 from delivery where idempotency_key = any($1)",
      [keys],
    );
    if (replay.length > 0) {
      if (replay.length !== keys.length || replay.some((r) => r.request_sha256 !== requestSha256)) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.idempotency_key = any($1) order by d.idempotency_key`, [keys]);
      return { body: { deliveries: await viewsOf(c, rows) } };
    }
    const { rows: ok } = await c.query<{ id: string }>(
      "select id from project_contact where project_id = $1 and id = any($2::uuid[]) and role in ('owner', 'signer', 'payer')",
      [a.project_id, i.recipients.map((r) => r.projectContactId)],
    );
    if (new Set(i.recipients.map((r) => r.projectContactId)).size !== ok.length) throw new HttpError(400, "invalid", "A money document goes to an owner, signer or payer contact on the project.");
    const files = await filesFor(c, i.purpose, v, a.id, doc.id);
    if (files === null) throw new HttpError(409, "no_document", "There is no stored document to send.");
    const expiry = paperLinkExpiry(i.recipients, i.purpose, i.enteredExpiry, v.today);
    // Gates 2 (Carson, 2026-12-16): a money document on an agreement that is not executed, or beside an accepted version, warns and goes after Acknowledge.
    await acknowledgeSend(c, v, a, i.purpose, versionWarnings(v, false, await projectHasAcceptedVersion(c, v.project_id, v.id)), i.body);
    const ids: string[] = [];
    for (const [n, r] of i.recipients.entries()) {
      const { rows } = await c.query<{ id: string }>(
        `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
           recipient_snapshot, files, link_expires_on, status, idempotency_key, request_sha256, payment_document_id)
         values (app_company_id(), $1, $2, $3, $4, $5, 'manual', $6, $7, '-', $8, $9::date, $10, $11, $12, $13) returning id`,
        [a.project_id, v.id, a.id, i.purpose, r.channel, r.projectContactId, r.contactPointId, JSON.stringify(files), isElectronic(r.channel) ? expiry : null, initialDeliveryStatus(i.purpose), keys[n], requestSha256, doc.id],
      );
      ids.push(rows[0]!.id);
    }
    const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.id = any($1) order by d.idempotency_key`, [ids]);
    return { status: 201, body: { deliveries: await viewsOf(c, rows) } };
  }

  // A change order, a completion certificate or a warranty: in person or by link (A38a), a draft for Owner/Admin review, bound to one
  // stored document on an executed agreement. A change order is the change version (amending the agreement's own accepted
  // version); a certificate or warranty is a stored closeout document, current for the agreement's contract version.
  async function t15Delivery(
    c: pg.PoolClient,
    i: { key: string; body: unknown; purpose: DeliveryPurpose; versionId: string | null; agreementId: string; closeoutDocumentId: string | null; enteredExpiry: string | null; recipients: Array<{ projectContactId: string; channel: DeliveryChannel; contactPointId: string | null }> },
  ) {
    const label = i.purpose.replace(/_/g, " ");
    let versionId = i.versionId;
    if (i.purpose !== "change_order") {
      const { rows } = await c.query<{ id: string; kind: string; agreement_id: string; contract_version_id: string }>(
        "select id, kind, agreement_id, contract_version_id from closeout_document where id = $1",
        [i.closeoutDocumentId],
      );
      const doc = rows[0];
      if (!doc) throw new HttpError(404, "not_found", "Not found.");
      if (doc.kind !== i.purpose) throw new HttpError(400, "invalid", `A ${label} delivery carries a ${label} document, not a ${doc.kind.replace(/_/g, " ")}.`);
      if (doc.agreement_id !== i.agreementId) throw new HttpError(400, "invalid", "closeoutDocumentId is not a document of this agreement.");
      versionId = doc.contract_version_id;
    }
    const a = await getAgreement(c, i.agreementId);
    const { v } = await lockedBinding(c, versionId!, a.id, true);
    const requestSha256 = sha256Hex(canonicalJson({ purpose: i.purpose, versionId: i.versionId, agreementId: i.agreementId, closeoutDocumentId: i.closeoutDocumentId, mode: "manual", enteredExpiry: i.enteredExpiry, recipients: i.recipients }));
    const keys = i.recipients.map((_r, n) => `${i.key}:${n}`);
    const { rows: replay } = await c.query<{ id: string; idempotency_key: string; request_sha256: string }>(
      "select id, idempotency_key, request_sha256 from delivery where idempotency_key = any($1)",
      [keys],
    );
    if (replay.length > 0) {
      if (replay.length !== keys.length || replay.some((r) => r.request_sha256 !== requestSha256)) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.idempotency_key = any($1) order by d.idempotency_key`, [keys]);
      return { body: { deliveries: await viewsOf(c, rows) } };
    }
    // A certificate or a warranty stays on an executed agreement; a change order on another state warns (gates 2).
    if (a.state !== "executed" && i.purpose !== "change_order") throw new HttpError(409, "agreement_closed", `The agreement is ${a.state}; a ${label} goes only on an executed agreement.`);
    if (!["approved", "issued", "accepted"].includes(v.state)) throw new HttpError(409, "version_closed", `Version ${v.number} is ${v.state}; only an approved, issued or accepted version is sent.${NOT_APPROVED_YET(v)}`);
    const warnVersion = versionWarnings(v, await isSuperseded(c, v.id, i.purpose), await projectHasAcceptedVersion(c, v.project_id, v.id));
    if (i.purpose === "change_order") {
      const { rows } = await c.query<{ amends_id: string | null }>("select amends_id from estimate_version where id = $1", [v.id]);
      if (rows[0]?.amends_id === null) throw new HttpError(409, "version_closed", `Version ${v.number} amends nothing; only a change version goes as a change order.`);
      if (rows[0]?.amends_id !== a.version_id) throw new HttpError(400, "invalid", "agreementId is not the agreement this change amends.");
    } else {
      const { rows: now } = await c.query<{ id: string | null }>("select agreement_contract_version(app_company_id(), $1)::text as id", [a.id]);
      if (now[0]?.id !== v.id) throw new HttpError(409, "contract_version_moved", "The contract changed since this document was prepared; prepare it again.");
      const { rows: later } = await c.query("select 1 from closeout_document n where n.company_id = app_company_id() and n.supersedes_id = $1", [i.closeoutDocumentId]);
      if (later.length > 0) throw new HttpError(409, "document_moved", "This document was replaced; hand over the current one.");
    }
    const { rows: ok } = await c.query<{ id: string }>(
      "select id from project_contact where project_id = $1 and id = any($2::uuid[]) and role in ('owner', 'signer')",
      [a.project_id, i.recipients.map((r) => r.projectContactId)],
    );
    if (new Set(i.recipients.map((r) => r.projectContactId)).size !== ok.length) throw new HttpError(400, "invalid", `A ${label} goes to an owner or signer contact on the project.`);
    const files = await filesFor(c, i.purpose, v, a.id, null, i.closeoutDocumentId);
    if (files === null) throw new HttpError(409, "no_document", "There is no stored document to send.");
    const expiry = paperLinkExpiry(i.recipients, i.purpose, i.enteredExpiry, v.today);
    await acknowledgeSend(c, v, a, i.purpose, warnVersion, i.body);
    const ids: string[] = [];
    for (const [n, r] of i.recipients.entries()) {
      const { rows } = await c.query<{ id: string }>(
        `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
           recipient_snapshot, files, link_expires_on, status, idempotency_key, request_sha256, closeout_document_id)
         values (app_company_id(), $1, $2, $3, $4, $5, 'manual', $6, $7, '-', $8, $9::date, $10, $11, $12, $13) returning id`,
        [a.project_id, v.id, a.id, i.purpose, r.channel, r.projectContactId, r.contactPointId, JSON.stringify(files), isElectronic(r.channel) ? expiry : null, initialDeliveryStatus(i.purpose), keys[n], requestSha256, i.closeoutDocumentId],
      );
      ids.push(rows[0]!.id);
    }
    const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.id = any($1) order by d.idempotency_key`, [ids]);
    return { status: 201, body: { deliveries: await viewsOf(c, rows) } };
  }

  // Queue a delivery, one row per recipient. Files come from the bound documents; a reminder starts as a draft.
  api.post("/deliveries", route("delivery.handover", async (req, actor, c) => {
    const b = obj(req.body);
    const key = idempotency(b);
    const purpose = oneOf(b, "purpose", ["quote", "agreement", "reminder", "invoice", "receipt", "payment_reminder", "credit_memo", "change_order", "completion_certificate", "warranty", "cancellation_notice"] as const);
    // Sales and a Project manager hand over an approved quote or agreement and nothing else; the Owner or an Admin queues every delivery (A14).
    const handoverOnly = !can(actor, "delivery.send");
    if (handoverOnly && purpose !== "quote" && purpose !== "agreement") throw new HttpError(403, "forbidden", "Your role hands over an approved quote or agreement only.");
    const money = isMoneyPurpose(purpose);
    const t15 = isT15Purpose(purpose);
    const paymentDocumentId = money ? uuidField(b, "paymentDocumentId") : null;
    const versionId = money || (t15 && purpose !== "change_order") ? null : uuidField(b, "versionId");
    const closeoutDocumentId = purpose === "completion_certificate" || purpose === "warranty" ? uuidField(b, "closeoutDocumentId") : null;
    const agreementId = money || purpose === "quote" ? null : uuidField(b, "agreementId");
    const mode = oneOf(b, "mode", ["manual", "simulated"] as const);
    const enteredExpiry = dayField(b, "linkExpiresOn", true);
    const list = b.recipients;
    if (!Array.isArray(list) || list.length < 1 || list.length > 10) throw new HttpError(400, "invalid", "recipients is a list of 1 to 10 recipients.");
    const recipients = list.map((r) => {
      const o = obj(r);
      const channel = oneOf(o, "channel", DELIVERY_CHANNELS);
      return { projectContactId: uuidField(o, "projectContactId"), channel, contactPointId: channel === "in_person" ? null : uuidField(o, "contactPointId") };
    });
    if (money) {
      if (mode !== "manual") throw new HttpError(400, "invalid", "A money document is a recorded handover; it is never simulated.");
      return moneyDelivery(c, { key, body: b, purpose, paymentDocumentId: paymentDocumentId!, mode, enteredExpiry, recipients });
    }
    if (t15) {
      if (mode !== "manual") throw new HttpError(400, "invalid", "A change order, certificate or warranty is a recorded handover; it is never simulated.");
      return t15Delivery(c, { key, body: b, purpose, versionId, agreementId: agreementId!, closeoutDocumentId, enteredExpiry, recipients });
    }
    // The stored notice of cancellation on its own is a recorded handover, never a practice copy (migration 193).
    if (isNoticePurpose(purpose) && mode !== "manual") throw new HttpError(400, "invalid", "A notice of cancellation is a recorded handover; it is never simulated.");
    const requestSha256 = sha256Hex(canonicalJson({ purpose, versionId, agreementId, mode, enteredExpiry, recipients }));
    const { v, a } = await lockedBinding(c, versionId!, agreementId);
    // A33b3: a Spanish agreement paper (by its stored wording record, not the job's language now) is not sent or handed over until a lawyer approves the wording.
    if ((purpose === "agreement" || purpose === "reminder" || isNoticePurpose(purpose)) && a !== null) await refuseSpanishAgreement(c, a.id);
    const keys = recipients.map((_r, i) => `${key}:${i}`);
    const { rows: replay } = await c.query<{ id: string; idempotency_key: string; request_sha256: string }>(
      "select id, idempotency_key, request_sha256 from delivery where idempotency_key = any($1)",
      [keys],
    );
    if (replay.length > 0) {
      if (replay.length !== keys.length || replay.some((r) => r.request_sha256 !== requestSha256)) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.idempotency_key = any($1) order by d.idempotency_key`, [keys]);
      return { body: { deliveries: await viewsOf(c, rows) } };
    }
    // A change order stays a practice copy handed over in person; link delivery waits for A12a (questions 35 and 47).
    if (purpose === "quote" && v.amends_id !== null) throw new HttpError(409, "change_not_a_quote", "A change order is not sent as a quote.");
    // A quote goes while its version is approved; an agreement goes while the agreement itself is approved (prepared and approved by the Owner
    // or an Admin), whatever state its quote version has reached (issued or accepted): the check below holds it for everyone.
    if (handoverOnly && purpose === "quote" && v.state !== "approved") throw new HttpError(409, "version_closed", `Version ${v.number} is ${v.state}; only an approved version is handed over.`);
    if (!["approved", "issued", "accepted"].includes(v.state)) throw new HttpError(409, "version_closed", `Version ${v.number} is ${v.state}; only an approved, issued or accepted version is sent.${NOT_APPROVED_YET(v)}`);
    // Gates 2: a newer version, or another version accepted, warns; Acknowledge is asked below, after the refusals that stay.
    const warnVersion = versionWarnings(v, await isSuperseded(c, v.id, purpose), await projectHasAcceptedVersion(c, v.project_id, v.id));
    // The notice on its own goes on an executed agreement only: before signing it already travels with the agreement (plan gate, 2026-12-14).
    if (a !== null && isNoticePurpose(purpose) && a.state !== "executed") throw new HttpError(409, "agreement_closed", `The agreement is ${a.state}; a notice of cancellation goes alone only on an executed agreement.`);
    if (a !== null && !isNoticePurpose(purpose) && a.state !== "approved") throw new HttpError(409, "agreement_closed", `The agreement is ${a.state}; it is no longer sent for signing.`);
    const files = await filesFor(c, purpose, v, agreementId);
    if (files === null) throw new HttpError(409, "no_document", "There is no stored document to send.");
    let expiry: string | null = null;
    if (recipients.some((r) => isElectronic(r.channel)) && mode === "manual") {
      const day = linkExpiryDay({ validUntil: v.valid_until, enteredDay: enteredExpiry, today: v.today, purpose });
      if (!day.known) throw new HttpError(400, "invalid", `linkExpiresOn: ${day.reason}.`);
      expiry = day.value;
    }
    await acknowledgeSend(c, v, a, purpose, warnVersion, b);
    const ids: string[] = [];
    for (const [i, r] of recipients.entries()) {
      const { rows } = await c.query<{ id: string }>(
        `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
           recipient_snapshot, files, link_expires_on, status, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, '-', $9, $10::date, $11, $12, $13) returning id`,
        [v.project_id, v.id, agreementId, purpose, r.channel, mode, r.projectContactId, r.contactPointId, JSON.stringify(files),
          isElectronic(r.channel) ? expiry : null, initialDeliveryStatus(purpose), keys[i], requestSha256],
      );
      ids.push(rows[0]!.id);
    }
    const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.id = any($1) order by d.idempotency_key`, [ids]);
    return { status: 201, body: { deliveries: await viewsOf(c, rows) } };
  }));

  // Another executed copy for one signer, once that signer's copy is suppressed or failed (invariant 9; review F1): the
  // same agreement and signer, the same three documents, the pre-send check on the channel chosen, and a link expiry day
  // for an SMS or email. One live copy per signer: while one is queued, handed or sent, this answers 409 copy_live.
  api.post("/agreements/:id/executed-copies", route("delivery.send", async (req, _actor, c) => {
    const agreementId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const channel = oneOf(b, "channel", DELIVERY_CHANNELS);
    const copy: CopyRequest = { projectContactId: uuidField(b, "projectContactId"), channel, contactPointId: channel === "in_person" ? null : uuidField(b, "contactPointId") };
    const enteredExpiry = dayField(b, "linkExpiresOn", true);
    const requestSha256 = sha256Hex(canonicalJson({ agreementId, ...copy, enteredExpiry }));
    const before = await getAgreement(c, agreementId);
    const { v, a } = await lockedBinding(c, before.version_id, agreementId);
    const rowKey = `recopy:${key}`;
    const { rows: replay } = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from delivery where idempotency_key = $1", [rowKey]);
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return { body: { delivery: (await viewsOf(c, [await getDelivery(c, replay[0].id)]))[0] } };
    }
    if (a!.state !== "executed") throw new HttpError(409, "not_executed", `This agreement is ${a!.state}; an executed copy goes out for an executed agreement only.`);
    const { rows: signer } = await c.query<{ name: string }>("select display_name as name from agreement_signer where agreement_id = $1 and project_contact_id = $2", [agreementId, copy.projectContactId]);
    if (!signer[0]) throw new HttpError(400, "invalid", "projectContactId does not sign this agreement.");
    const { rows: live } = await c.query<{ status: string }>(
      "select status from delivery where agreement_id = $1 and project_contact_id = $2 and purpose = 'executed_copy' and status in ('queued', 'handed', 'sent')",
      [agreementId, copy.projectContactId],
    );
    if (live[0]) throw new HttpError(409, "copy_live", `This signer's executed copy is already ${live[0].status}; another goes out only once it is suppressed or failed.`);
    const blocked = await executedCopyBlock(c, a!, copy, v.today);
    if (blocked !== null) throw executedCopyRefusal([{ ...copy, reason: blocked, name: signer[0].name }]);
    const files = await filesFor(c, "executed_copy", v, agreementId);
    if (files === null) throw new HttpError(409, "no_document", "There is no stored execution record to send.");
    let expiry: string | null = null;
    if (isElectronic(channel)) {
      const day = linkExpiryDay({ validUntil: null, enteredDay: enteredExpiry, today: v.today, purpose: "executed_copy" });
      if (!day.known) throw new HttpError(400, "invalid", `linkExpiresOn: ${day.reason}.`);
      expiry = day.value;
    }
    const { rows } = await c.query<{ id: string }>(
      `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
         recipient_snapshot, files, link_expires_on, status, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, 'executed_copy', $4, 'manual', $5, $6, '-', $7, $8::date, 'queued', $9, $10) returning id`,
      [v.project_id, v.id, agreementId, channel, copy.projectContactId, copy.contactPointId, JSON.stringify(files), expiry, rowKey, requestSha256],
    );
    return { status: 201, body: { delivery: (await viewsOf(c, [await getDelivery(c, rows[0]!.id)]))[0] } };
  }));

  // Owner/Admin's review of a draft (a reminder): draft -> queued. Another version accepted warns (gates 2) and goes after Acknowledge.
  api.post("/deliveries/:id/approve", route("delivery.send", async (req, _actor, c) => {
    const id = idParam(req);
    const before = await getDelivery(c, id);
    const v = await lockedVersion(c, before.version_id);
    const d = await getDelivery(c, id);
    if (d.status !== "draft") throw new HttpError(409, "not_draft", `This delivery is ${d.status}; only a draft is reviewed.`);
    // A33b3: a Spanish paper, or any paper once the sale is Spanish, is not queued for sending (the same hold as the queue and the handoff). An executed copy of a
    // Spanish paper (executed after the Owner acknowledged, legal1) is queued by the execute move itself but is never reviewed or handed over here.
    // The executed copy is held only when the paper itself is Spanish; an English paper on a job switched to Spanish still hands off its executed copy.
    if (d.agreement_id !== null) {
      if (d.purpose === "executed_copy") await refuseSpanishPaper(c, d.agreement_id);
      else if (d.purpose === "agreement" || d.purpose === "reminder" || isNoticePurpose(d.purpose)) await refuseSpanishAgreement(c, d.agreement_id);
    }
    // F-A, now a warning: another version of the project is accepted (an executed copy is the accepted version's own).
    const accepted = d.purpose !== "executed_copy" && (await projectHasAcceptedVersion(c, v.project_id, v.id));
    const agreement = d.agreement_id === null ? null : await getAgreement(c, d.agreement_id);
    await acknowledgeSend(c, v, agreement, d.purpose, versionWarnings(v, await isSuperseded(c, v.id, d.purpose), accepted), req.body);
    await c.query("update delivery set status = 'queued' where id = $1", [id]);
    return { body: { delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0] } };
  }));

  // The handoff: under the quote-chain locks, the pre-send check on facts re-read now. A failed check suppresses the row
  // with its reason (200, no link, no URI). An SMS or email gets a fresh link, and the text and an sms: or mailto: link
  // are returned once; in person or simulated, the row is sent with no link.
  api.post("/deliveries/:id/handoff", route("delivery.send", async (req, _actor, c) => {
    const id = idParam(req);
    const before = await getDelivery(c, id);
    const { v, a } = await lockedBinding(c, before.version_id, before.agreement_id, isT15Purpose(before.purpose));
    let d = await getDelivery(c, id);
    const unreviewed = d.status === "draft";
    if (d.status !== "draft" && d.status !== "queued") throw new HttpError(409, d.status === "suppressed" ? "suppressed" : "already_handed", `This delivery is ${d.status}; it is never handed off again.`);
    // F-A, now a warning (gates 2): another version of the project is accepted (an executed copy is the accepted version's own).
    const accepted = d.purpose !== "executed_copy" && (await projectHasAcceptedVersion(c, v.project_id, v.id));
    // A33a, A38a: a Spanish sale's invoice, receipt and credit memo are not handed over by link until A33b prints them in Spanish; refused
    // before any link exists, and the row stays queued.
    if (isMoneyPurpose(d.purpose) && isElectronic(d.channel)) await refuseSpanishPapers(c, d.project_id);
    // A33b3: the hold read again now, so a paper queued before the job was switched to Spanish (or a Spanish paper) is never handed over,
    // with no link issued and the row left queued.
    // The executed copy is held only when the paper itself is Spanish; an English paper on a job switched to Spanish still hands off its executed copy.
    if (d.agreement_id !== null) {
      if (d.purpose === "executed_copy") await refuseSpanishPaper(c, d.agreement_id);
      else if (d.purpose === "agreement" || d.purpose === "reminder" || isNoticePurpose(d.purpose)) await refuseSpanishAgreement(c, d.agreement_id);
    }
    // Gates 2: a draft not yet reviewed (a reminder, a money document, a change order, a certificate or a warranty: each starts as a draft) is reviewed and handed off
    // in one step after Acknowledge (the review is the queue move, as the approve route makes it). Every warning of this send, on the delivery, the agreement and the
    // version, is asked together, so the Owner presses once. The facts are read now: a version superseded, or an agreement voided, after queueing warns here.
    await requireAcknowledgedAcross(
      c,
      [
        ...(unreviewed
          ? [{ subject: { table: "delivery", id, projectId: d.project_id }, warnings: [{ key: "delivery.draft_not_reviewed", text: `This ${d.purpose.replace(/_/g, " ")} has not been reviewed by Owner/Admin; handing it off reviews it in the same step.`, values: { purpose: d.purpose } }] }]
          : []),
        ...(a !== null ? [{ subject: { table: "agreement", id: a.id, projectId: a.project_id }, warnings: notExecutedWarning(a, d.purpose) }] : []),
        { subject: { table: "estimate_version", id: v.id, projectId: v.project_id }, warnings: versionWarnings(v, await isSuperseded(c, v.id, d.purpose), accepted) },
      ],
      req.body,
    );
    if (unreviewed) {
      await c.query("update delivery set status = 'queued' where id = $1", [id]);
      d = await getDelivery(c, id);
    }
    const check = await recheckFacts(c, d, v, a);
    if (!check.ok) {
      await c.query("update delivery set status = 'suppressed', suppressed_reason = $1 where id = $2", [check.reason, id]);
      return { body: { status: "suppressed", reason: check.reason, delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0] } };
    }
    const co = await companyIdentity(c);
    const project = await getProjectRef(c, d.project_id);
    const propertyLine = [project.address_line, project.unit, project.city].filter((x): x is string => typeof x === "string" && x.trim() !== "").join(", ");
    if (d.capability_mode === "manual" && isElectronic(d.channel)) {
      // A34 review: an address with a character that could add a recipient or header in the sender's app is refused before any link
      // exists; the row stays queued and no broken or widened link is ever shown.
      if (!isSafeHandoffRecipient(d.channel, d.recipient_snapshot)) throw new HttpError(409, "unsafe_recipient", "This address or number has a character that cannot go safely into a link. Correct the contact, then queue the send again.");
      if (d.link_expires_on === null) throw new HttpError(409, "no_link_expiry", "This delivery has no link expiry day.");
      const token = randomBytes(32).toString("base64url");
      const purpose = d.purpose === "agreement" || d.purpose === "reminder" ? "review_and_sign" : "documents";
      const { rows: link } = await c.query<{ id: string }>(
        `insert into signed_link (company_id, project_id, version_id, agreement_id, project_contact_id, purpose, files, token_sha256, expires_at)
         values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, local_midnight_after($8::date, project_time_zone(app_company_id(), $1))) returning id`,
        [d.project_id, d.version_id, d.agreement_id, d.project_contact_id, purpose, JSON.stringify(d.files), sha256Hex(token), d.link_expires_on],
      );
      const url = `${linkOrigin.replace(/\/+$/, "")}/l#t=${token}`;
      const message = composeOr409({
        companyName: co.legal_name ?? co.name,
        purpose: d.purpose,
        propertyLine,
        linkUrl: url,
        expiresOnText: formatLongDay(d.link_expires_on),
        simulated: false,
      });
      const stored = redactLink(message, url);
      await c.query("update delivery set status = 'handed', link_id = $1, message_text = $2, message_sha256 = $3 where id = $4", [link[0]!.id, stored, sha256Hex(stored), id]);
      const uri = handoffUri({
        channel: d.channel,
        recipient: d.recipient_snapshot,
        subject: composeHandoffSubject({ companyName: co.legal_name ?? co.name, purpose: d.purpose }),
        message,
      });
      return { body: { status: "handed", message, uri, delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0] } };
    }
    // In person, or simulated: sent now, with no link. A simulated message is labelled and never reaches a customer.
    const message =
      d.capability_mode === "simulated"
        ? composeOr409({ companyName: co.legal_name ?? co.name, purpose: d.purpose, propertyLine, linkUrl: null, expiresOnText: null, simulated: true })
        : null;
    await c.query("update delivery set status = 'sent' where id = $1", [id]);
    // A manual delivery in person issues an approved version (sending is never acceptance). A change order's handover does
    // not: only a quote or agreement issues a version (migration 026), and a change is accepted from its approved state.
    // A version with a newer one, or beside an accepted one (acknowledged above), goes out as it is and stays approved: it is never issued over them.
    if (d.capability_mode === "manual" && v.state === "approved" && !isT15Purpose(d.purpose) && !isNoticePurpose(d.purpose) && !accepted && !(await isSuperseded(c, v.id, d.purpose))) {
      await c.query("update estimate_version set state = 'issued', issued_delivery_id = $1 where id = $2 and revision = $3", [id, v.id, v.revision]);
      await recordStep(c, v.project_id);
    }
    return { body: { status: "sent", message, simulatedPrefix: d.capability_mode === "simulated" ? SIMULATED_PREFIX : null, uri: null, delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0] } };
  }));

  // Carson's confirmation of a handed SMS or email: sent (with when) or failed (with why). "Sent now" leaves sentAt out
  // and the database's time is recorded, never the device's clock (review F12); a typed sentAt is a time with its zone,
  // between the handoff and now. An identical replay returns the same row; a different one is refused. A manual send
  // issues an approved version in the same transaction, when the version may still be issued; the outcome is recorded
  // either way.
  api.post("/deliveries/:id/outcome", route("delivery.send", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const outcome = oneOf(b, "outcome", ["sent", "failed"] as const);
    const rev = revision(b);
    const typed = outcome === "sent" ? instantField(b, "sentAt", true) : null;
    const reason = outcome === "failed" ? printable(text(b, "reason", 500), "reason") : null;
    const before = await getDelivery(c, id);
    const v = await lockedVersion(c, before.version_id);
    const d = await getDelivery(c, id);
    if (d.status === "sent" || d.status === "failed") {
      // A replay of "sent now" matches the recorded send whatever its time; a typed time must match it exactly.
      const { rows: same } = await c.query<{ same: boolean }>(
        "select (status::text = $2 and ($5 or sent_at is not distinct from $3::timestamptz) and failed_reason is not distinct from $4) as same from delivery where id = $1",
        [id, outcome, typed, reason, outcome === "sent" && typed === null],
      );
      if (same[0]?.same) return { body: { delivery: (await viewsOf(c, [d]))[0], replayed: true } };
      throw new HttpError(409, "outcome_recorded", `This delivery's outcome is already recorded as ${d.status}.`);
    }
    if (d.status !== "handed") throw new HttpError(409, "not_handed", `This delivery is ${d.status}; only a handed SMS or email gets an outcome.`);
    if (d.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${d.revision}.`);
    if (outcome === "sent" && typed !== null) {
      const { rows: ok } = await c.query<{ ok: boolean }>("select $1::timestamptz between handed_at and now() as ok from delivery where id = $2", [typed, id]);
      if (!ok[0]?.ok) {
        throw new HttpError(400, "invalid", "The time it was sent must be after the handoff and not later than now. Leave the time out to record it as sent now.");
      }
    }
    const { rows } = await c.query(
      "update delivery set status = $1, sent_at = case when $6 then coalesce($2::timestamptz, now()) end, failed_reason = $3 where id = $4 and revision = $5 returning id",
      [outcome, typed, reason, id, rev, outcome === "sent"],
    );
    if (!rows[0]) return staleOrMissing(c, "delivery", id);
    // The message already left Carson's phone or mailbox, so the outcome is recorded as it happened. The version is
    // issued only while that move is still allowed: approved, with no newer version and no other version of the project
    // accepted since the handoff (estimate_version_guard refuses the rest, which would roll the true outcome back).
    if (outcome === "sent" && d.capability_mode === "manual" && v.state === "approved" && !isT15Purpose(d.purpose) && !isNoticePurpose(d.purpose) && !(await isSuperseded(c, v.id, d.purpose))) {
      if (!(await projectHasAcceptedVersion(c, v.project_id, v.id))) {
        await c.query("update estimate_version set state = 'issued', issued_delivery_id = $1 where id = $2 and revision = $3", [id, v.id, v.revision]);
        await recordStep(c, v.project_id);
      }
    }
    return { body: { delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0], version: { id: v.id, state: (await getVersion(c, v.id)).state } } };
  }));

  // Revoke a link, once, with a reason.
  api.post("/links/:id/revoke", route("delivery.send", async (req, _actor, c) => {
    const id = idParam(req);
    const reason = printable(text(obj(req.body), "reason", 500), "reason");
    const { rows: found } = await c.query<{ revoked: boolean }>("select revoked_at is not null as revoked from signed_link where id = $1", [id]);
    if (!found[0]) throw new HttpError(404, "not_found", "Not found.");
    if (found[0].revoked) throw new HttpError(409, "already_revoked", "This link is already revoked.");
    await c.query("update signed_link set revoke_reason = $1 where id = $2", [reason, id]);
    const { rows } = await c.query(`select id, ${ISO_US("revoked_at")} as revoked_at, revoke_reason from signed_link where id = $1`, [id]);
    return { body: { link: rows[0] } };
  }));

  // The project's delivery log: masked recipients, never a token or its hash.
  api.get("/projects/:id/deliveries", route("agreement.read", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.project_id = $1 order by d.created_at, d.idempotency_key`, [project.id]);
    // Money rows (invoice, receipt, payment reminder) are for payment.read only (T14).
    const shown = can(actor, "payment.read") ? rows : rows.filter((d) => !isMoneyPurpose(d.purpose));
    return { body: { deliveries: await viewsOf(c, shown) } };
  }));

  registerCloseoutDocumentRoutes(api, route, binaryRoute);
}
