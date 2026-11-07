import { randomBytes } from "node:crypto";

import {
  DELIVERY_CHANNELS,
  type DeliveryChannel,
  type DeliveryFile,
  type DeliveryPurpose,
  type DeliveryStatus,
  SIMULATED_PREFIX,
  boundFiles,
  canonicalJson,
  composeHandoffMessage,
  deliveryRecheck,
  formatLongDay,
  initialDeliveryStatus,
  isElectronic,
  linkExpiryDay,
  redactLink,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type AgreementRow, companyIdentity, dayField, getAgreement, memberNames, obj, uuidField } from "./agreements";
import { type Action, HttpError } from "./authorize";
import { ISO_US } from "./clocks";
import type { RequestPool } from "./db-logins";
import { type Handler, idParam, oneOf, revision, staleOrMissing, text } from "./http";
import { getProjectRef } from "./measurements";
import { sha256Hex } from "./quote-pdf";
import { getVersion, idempotency, lockedVersion, printable, projectHasAcceptedVersion, type VersionRow } from "./quotes";

/**
 * Deliveries at $0 (T13; S4, CG5, N18-1, N18-7, invariants 4, 9 and 10). Nothing is sent by the app: an SMS or email
 * is composed here and handed to Carson's own phone or mailbox once, as an sms: or mailto: link with the text, and
 * Carson confirms it sent or failed; paper goes in person; a simulated delivery is labelled, carries no link and
 * satisfies no gate. Each recipient gets one row. Before anything leaves, the pre-send check (CG5) runs again on
 * facts re-read under the quote-chain locks; a failed check suppresses the row with its reason and hands out nothing.
 * A link is a 256-bit token in the URL's fragment (never a path, which proxies log); only its SHA-256 is stored, and
 * the stored message has the link replaced by "[link]". Once another version of the project is accepted, a version is
 * never queued, handed off or sent in person (409 version_accepted, F-A); a handed SMS or email Carson confirms as sent
 * already left his phone, so its outcome is recorded as it happened.
 */

const VERSION_ACCEPTED = "Another version of this project is accepted; changes go through a change order (T15).";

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
}

const DELIVERY_SELECT = `
  select d.id, d.project_id, d.version_id, d.agreement_id, d.purpose, d.channel, d.capability_mode, d.project_contact_id, d.contact_point_id,
         d.recipient_snapshot, d.files, to_char(d.link_expires_on, 'YYYY-MM-DD') as link_expires_on, d.link_id, d.message_text, d.message_sha256,
         d.status, d.suppressed_reason, d.failed_reason, d.idempotency_key, d.request_sha256, d.created_by, ${ISO_US("d.created_at")} as created_at,
         d.approved_by, ${ISO_US("d.approved_at")} as approved_at, d.handed_by, ${ISO_US("d.handed_at")} as handed_at,
         ${ISO_US("d.sent_at")} as sent_at, d.outcome_by, ${ISO_US("d.outcome_at")} as outcome_at, d.revision,
         ${ISO_US("l.expires_at")} as link_expires_at, ${ISO_US("l.revoked_at")} as link_revoked_at, ct.name as contact_name
    from delivery d
    left join signed_link l on l.company_id = d.company_id and l.id = d.link_id
    join project_contact pc on pc.company_id = d.company_id and pc.id = d.project_contact_id
    join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id`;

async function getDelivery(c: pg.PoolClient, id: string): Promise<DeliveryRow> {
  const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return rows[0];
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
async function filesFor(c: pg.PoolClient, purpose: DeliveryPurpose, v: VersionRow, agreementId: string | null): Promise<DeliveryFile[] | null> {
  const docs = { quoteSha256: v.document_sha256, contractSha256: null as string | null, noticeSha256: null as string | null, executionRecordSha256: null as string | null };
  if (agreementId !== null) {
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
            exists (select 1 from project_contact pc where pc.id = $2 and pc.project_id = $3 and pc.role in ('owner', 'signer'))
              and ($4::uuid is null or exists (select 1 from agreement_signer s where s.agreement_id = $4 and s.project_contact_id = $2)) as on_project,
            cp.normalized as current, cp.consent_text, cp.consent_email,
            exists (select 1 from encounter_outcome e where e.project_id = $3 and e.kind = 'opt_out') as opted_out,
            exists (select 1 from evidence e where e.kind = 'e_records_consent' and e.capability_mode in ('manual', 'live') and e.subject_table = 'project_contact'
                      and e.subject_id in (select p2.id::text from project_contact p1 join project_contact p2 on p2.company_id = p1.company_id
                                             and p2.project_id = p1.project_id and p2.contact_id = p1.contact_id where p1.id = $2)
                      and (e.detail ->> 'channel') = $6) as erecords
       from (select 1) one
       left join contact_point cp on cp.id = $5 and cp.contact_id = (select contact_id from project_contact where id = $2)`,
    [d.approved_by, d.project_contact_id, d.project_id, d.agreement_id, d.contact_point_id, d.channel === "sms_carson_phone" ? "sms" : "email"],
  );
  const f = rows[0]!;
  const bound = (await filesFor(c, d.purpose, v, d.agreement_id)) ?? [];
  return deliveryRecheck({
    purpose: d.purpose,
    channel: d.channel,
    version: { state: v.state, superseded: v.superseded, validUntil: v.valid_until, today: v.today },
    agreement: a === null ? null : { state: a.state },
    approverActive: d.approved_by !== null && f.approver_active,
    files: d.files,
    boundFiles: bound,
    contactOnProject: f.on_project,
    recipient: { snapshot: d.recipient_snapshot, current: f.current },
    channelConsent: d.channel === "sms_carson_phone" ? f.consent_text === true : d.channel === "email_carson_mailbox" ? f.consent_email === true : true,
    optedOut: f.opted_out,
    eRecordsConsent: f.erecords,
  });
}

/** A quote, agreement or reminder version and agreement, locked; refuses what may not be sent. */
async function lockedBinding(c: pg.PoolClient, versionId: string, agreementId: string | null) {
  const v = await lockedVersion(c, versionId);
  const a = agreementId === null ? null : await getAgreement(c, agreementId);
  if (a !== null && a.version_id !== v.id) throw new HttpError(400, "invalid", "agreementId is not bound to versionId.");
  return { v, a };
}

export function registerDeliveryRoutes(api: express.Router, route: Route, options: { db: RequestPool; linkOrigin: string }): void {
  const { linkOrigin } = options;

  // Queue a delivery, one row per recipient. Files come from the bound documents; a reminder starts as a draft.
  api.post("/deliveries", route("delivery.send", async (req, _actor, c) => {
    const b = obj(req.body);
    const key = idempotency(b);
    const purpose = oneOf(b, "purpose", ["quote", "agreement", "reminder"] as const);
    const versionId = uuidField(b, "versionId");
    const agreementId = purpose === "quote" ? null : uuidField(b, "agreementId");
    const mode = oneOf(b, "mode", ["manual", "simulated"] as const);
    const enteredExpiry = dayField(b, "linkExpiresOn", true);
    const list = b.recipients;
    if (!Array.isArray(list) || list.length < 1 || list.length > 10) throw new HttpError(400, "invalid", "recipients is a list of 1 to 10 recipients.");
    const recipients = list.map((r) => {
      const o = obj(r);
      const channel = oneOf(o, "channel", DELIVERY_CHANNELS);
      return { projectContactId: uuidField(o, "projectContactId"), channel, contactPointId: channel === "in_person" ? null : uuidField(o, "contactPointId") };
    });
    const requestSha256 = sha256Hex(canonicalJson({ purpose, versionId, agreementId, mode, enteredExpiry, recipients }));
    const { v, a } = await lockedBinding(c, versionId, agreementId);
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
    if (!["approved", "issued", "accepted"].includes(v.state)) throw new HttpError(409, "version_closed", `Version ${v.number} is ${v.state}; only an approved, issued or accepted version is sent.`);
    if (v.superseded) throw new HttpError(409, "superseded", `Version ${v.number} has a newer version.`);
    if (await projectHasAcceptedVersion(c, v.project_id, v.id)) throw new HttpError(409, "version_accepted", VERSION_ACCEPTED);
    if (a !== null && a.state !== "approved") throw new HttpError(409, "agreement_closed", `The agreement is ${a.state}; it is no longer sent for signing.`);
    const files = await filesFor(c, purpose, v, agreementId);
    if (files === null) throw new HttpError(409, "no_document", "There is no stored document to send.");
    let expiry: string | null = null;
    if (recipients.some((r) => isElectronic(r.channel)) && mode === "manual") {
      const day = linkExpiryDay({ validUntil: v.valid_until, enteredDay: enteredExpiry, today: v.today, purpose });
      if (!day.known) throw new HttpError(400, "invalid", `linkExpiresOn: ${day.reason}.`);
      expiry = day.value;
    }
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

  // Owner/Admin's review of a draft (a reminder): draft -> queued.
  api.post("/deliveries/:id/approve", route("delivery.send", async (req, _actor, c) => {
    const id = idParam(req);
    const before = await getDelivery(c, id);
    await lockedVersion(c, before.version_id);
    const d = await getDelivery(c, id);
    if (d.status !== "draft") throw new HttpError(409, "not_draft", `This delivery is ${d.status}; only a draft is reviewed.`);
    await c.query("update delivery set status = 'queued' where id = $1", [id]);
    return { body: { delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0] } };
  }));

  // The handoff: under the quote-chain locks, the pre-send check on facts re-read now. A failed check suppresses the row
  // with its reason (200, no link, no URI). An SMS or email gets a fresh link, and the text and an sms: or mailto: link
  // are returned once; in person or simulated, the row is sent with no link.
  api.post("/deliveries/:id/handoff", route("delivery.send", async (req, _actor, c) => {
    const id = idParam(req);
    const before = await getDelivery(c, id);
    const { v, a } = await lockedBinding(c, before.version_id, before.agreement_id);
    const d = await getDelivery(c, id);
    if (d.status === "draft") throw new HttpError(409, "not_reviewed", "A reminder is reviewed by Owner/Admin before it is handed off.");
    if (d.status !== "queued") throw new HttpError(409, d.status === "suppressed" ? "suppressed" : "already_handed", `This delivery is ${d.status}; it is never handed off again.`);
    // F-A: refused before any link exists; the row stays queued (an executed copy is the accepted version's own).
    if (d.purpose !== "executed_copy" && (await projectHasAcceptedVersion(c, v.project_id, v.id))) throw new HttpError(409, "version_accepted", VERSION_ACCEPTED);
    const check = await recheckFacts(c, d, v, a);
    if (!check.ok) {
      await c.query("update delivery set status = 'suppressed', suppressed_reason = $1 where id = $2", [check.reason, id]);
      return { body: { status: "suppressed", reason: check.reason, delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0] } };
    }
    const co = await companyIdentity(c);
    const project = await getProjectRef(c, d.project_id);
    const propertyLine = [project.address_line, project.unit, project.city].filter((x): x is string => typeof x === "string" && x.trim() !== "").join(", ");
    if (d.capability_mode === "manual" && isElectronic(d.channel)) {
      if (d.link_expires_on === null) throw new HttpError(409, "no_link_expiry", "This delivery has no link expiry day.");
      const token = randomBytes(32).toString("base64url");
      const purpose = d.purpose === "agreement" || d.purpose === "reminder" ? "review_and_sign" : "documents";
      const { rows: link } = await c.query<{ id: string }>(
        `insert into signed_link (company_id, project_id, version_id, agreement_id, project_contact_id, purpose, files, token_sha256, expires_at)
         values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, local_midnight_after($8::date, $9)) returning id`,
        [d.project_id, d.version_id, d.agreement_id, d.project_contact_id, purpose, JSON.stringify(d.files), sha256Hex(token), d.link_expires_on, co.time_zone],
      );
      const url = `${linkOrigin.replace(/\/+$/, "")}/l#t=${token}`;
      const message = composeHandoffMessage({
        companyName: co.legal_name ?? co.name,
        purpose: d.purpose,
        propertyLine,
        linkUrl: url,
        expiresOnText: formatLongDay(d.link_expires_on),
        simulated: false,
      });
      const stored = redactLink(message, url);
      await c.query("update delivery set status = 'handed', link_id = $1, message_text = $2, message_sha256 = $3 where id = $4", [link[0]!.id, stored, sha256Hex(stored), id]);
      const uri =
        d.channel === "sms_carson_phone"
          ? `sms:${d.recipient_snapshot}?body=${encodeURIComponent(message)}`
          : `mailto:${d.recipient_snapshot}?subject=${encodeURIComponent(`${co.legal_name ?? co.name}: ${d.purpose === "quote" ? "your quote" : "your agreement"}`)}&body=${encodeURIComponent(message)}`;
      return { body: { status: "handed", message, uri, delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0] } };
    }
    // In person, or simulated: sent now, with no link. A simulated message is labelled and never reaches a customer.
    const message =
      d.capability_mode === "simulated"
        ? composeHandoffMessage({ companyName: co.legal_name ?? co.name, purpose: d.purpose, propertyLine, linkUrl: null, expiresOnText: null, simulated: true })
        : null;
    await c.query("update delivery set status = 'sent' where id = $1", [id]);
    // A manual delivery in person issues an approved version (sending is never acceptance).
    if (d.capability_mode === "manual" && v.state === "approved") {
      await c.query("update estimate_version set state = 'issued', issued_delivery_id = $1 where id = $2 and revision = $3", [id, v.id, v.revision]);
    }
    return { body: { status: "sent", message, simulatedPrefix: d.capability_mode === "simulated" ? SIMULATED_PREFIX : null, uri: null, delivery: (await viewsOf(c, [await getDelivery(c, id)]))[0] } };
  }));

  // Carson's confirmation of a handed SMS or email: sent (with when) or failed (with why). An identical replay returns the
  // same row; a different one is refused. A manual send issues an approved version in the same transaction, when the
  // version may still be issued; the outcome is recorded either way.
  api.post("/deliveries/:id/outcome", route("delivery.send", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const outcome = oneOf(b, "outcome", ["sent", "failed"] as const);
    const rev = revision(b);
    const sentAt = outcome === "sent" ? (typeof b.sentAt === "string" ? b.sentAt : null) : null;
    if (outcome === "sent" && (sentAt === null || Number.isNaN(Date.parse(sentAt)) || sentAt.length > 40)) throw new HttpError(400, "invalid", "sentAt is the time the message left, with its zone.");
    const reason = outcome === "failed" ? printable(text(b, "reason", 500), "reason") : null;
    const before = await getDelivery(c, id);
    const v = await lockedVersion(c, before.version_id);
    const d = await getDelivery(c, id);
    if (d.status === "sent" || d.status === "failed") {
      const { rows: same } = await c.query<{ same: boolean }>("select (status::text = $2 and (sent_at is not distinct from $3::timestamptz) and failed_reason is not distinct from $4) as same from delivery where id = $1", [id, outcome, sentAt, reason]);
      if (same[0]?.same) return { body: { delivery: (await viewsOf(c, [d]))[0], replayed: true } };
      throw new HttpError(409, "outcome_recorded", `This delivery's outcome is already recorded as ${d.status}.`);
    }
    if (d.status !== "handed") throw new HttpError(409, "not_handed", `This delivery is ${d.status}; only a handed SMS or email gets an outcome.`);
    if (d.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${d.revision}.`);
    if (outcome === "sent") {
      const { rows: ok } = await c.query<{ ok: boolean }>("select $1::timestamptz between handed_at and now() as ok from delivery where id = $2", [sentAt, id]);
      if (!ok[0]?.ok) throw new HttpError(400, "invalid", "sentAt falls between the handoff and now.");
    }
    const { rows } = await c.query(
      "update delivery set status = $1, sent_at = $2::timestamptz, failed_reason = $3 where id = $4 and revision = $5 returning id",
      [outcome, sentAt, reason, id, rev],
    );
    if (!rows[0]) return staleOrMissing(c, "delivery", id);
    // The message already left Carson's phone or mailbox, so the outcome is recorded as it happened. The version is
    // issued only while that move is still allowed: approved, with no newer version and no other version of the project
    // accepted since the handoff (estimate_version_guard refuses the rest, which would roll the true outcome back).
    if (outcome === "sent" && d.capability_mode === "manual" && v.state === "approved" && !v.superseded) {
      if (!(await projectHasAcceptedVersion(c, v.project_id, v.id))) {
        await c.query("update estimate_version set state = 'issued', issued_delivery_id = $1 where id = $2 and revision = $3", [id, v.id, v.revision]);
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
  api.get("/projects/:id/deliveries", route("agreement.read", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const { rows } = await c.query<DeliveryRow>(`${DELIVERY_SELECT} where d.project_id = $1 order by d.created_at, d.idempotency_key`, [project.id]);
    return { body: { deliveries: await viewsOf(c, rows) } };
  }));
}
