import { type ContactChannel, isSafeHandoffRecipient, suppressionReason } from "@rooftec/domain";
import type pg from "pg";

import { HttpError } from "./authorize";
import { refuseSpanishPapers, type AgreementRow } from "./agreements";
import { mergedStops } from "./deliveries";
import type { PaymentDocumentView } from "./payment-documents";

/**
 * A34 (docs/changes/2026-12-10-A34-send.md): the "Send by email" and "Send by text" controls of an invoice, a receipt and a credit
 * memo. A control is offered only when the hand-over could be made now, by the same rules the hand-over itself applies: the
 * agreement is executed; the sale is not Spanish (A33a, until A34b); an invoice's installment is not yet settled (A38a); and the
 * recipient is an owner, signer or payer on the job whose channel has the customer's consent, no stop, no do-not-contact (the job's
 * opt-out or one on the number or address) and the e-records consent (N18-7). Otherwise the key is absent. No amount, no address and
 * no number is added: the recipient is a contact and a contact point the hand-over then reads. The reader is the Owner or an Admin
 * (payment.read). "Send by text" checks no hour: no hour is signed (D11).
 */

export interface SendRecipient {
  projectContactId: string;
  contactPointId: string;
  name: string;
}
export type PaperSend = { text?: { recipients: SendRecipient[] }; email?: { recipients: SendRecipient[] } };

interface PointRow {
  project_contact_id: string;
  name: string;
  contact_point_id: string;
  kind: "phone" | "email";
  normalized: string;
  consent: boolean | null;
  opted_out: boolean;
  erecords: boolean;
}

/** The controls for each paper of the agreement, keyed by the paper's id; a paper with no usable control has no entry. */
export async function paperSendControls(c: pg.PoolClient, a: AgreementRow, docs: readonly PaymentDocumentView[]): Promise<Map<string, PaperSend>> {
  const out = new Map<string, PaperSend>();
  if (a.state !== "executed" || docs.length === 0) return out;
  try {
    await refuseSpanishPapers(c, a.project_id);
  } catch (error) {
    if (error instanceof HttpError) return out;
    throw error;
  }
  const projectOptedOut = (await c.query("select 1 from encounter_outcome where project_id = $1 and kind = 'opt_out' limit 1", [a.project_id])).rowCount! > 0;
  const { rows } = await c.query<PointRow>(
    `select pc.id as project_contact_id, ct.name, cp.id as contact_point_id, cp.kind::text as kind, cp.normalized,
            case when cp.kind = 'phone' then cp.consent_text else cp.consent_email end as consent,
            contact_point_opted_out(cp.id) as opted_out,
            exists (select 1 from evidence e where e.kind = 'e_records_consent' and e.capability_mode in ('manual', 'live') and e.subject_table = 'project_contact'
                      and e.subject_id in (select p2.id::text from project_contact p2 where p2.company_id = pc.company_id and p2.project_id = pc.project_id and p2.contact_id = pc.contact_id)
                      and (e.detail ->> 'channel') = case when cp.kind = 'phone' then 'sms' else 'email' end) as erecords
       from project_contact pc
       join contact ct on ct.id = pc.contact_id
       join contact_point cp on cp.contact_id = pc.contact_id and cp.kind in ('phone', 'email') and cp.normalized is not null
      where pc.project_id = $1 and pc.role in ('owner', 'signer', 'payer')
      order by pc.created_at, pc.id, cp.created_at, cp.id`,
    [a.project_id],
  );
  const usable: { text: SendRecipient[]; email: SendRecipient[] } = { text: [], email: [] };
  for (const r of rows) {
    const as: ContactChannel = r.kind === "phone" ? "text" : "email";
    // A number or address that cannot go safely into a link gets no control (the hand-over itself refuses it).
    if (!isSafeHandoffRecipient(as === "text" ? "sms_carson_phone" : "email_carson_mailbox", r.normalized)) continue;
    const merged = await mergedStops(c, r.project_contact_id);
    const consent = r.consent === true && !(as === "text" ? merged.consentFalseText : merged.consentFalseEmail);
    const why = suppressionReason(
      {
        optedOut: projectOptedOut || r.opted_out || merged.optedOut,
        consent: { call: null, text: as === "text" ? consent : null, email: as === "email" ? consent : null },
        stopped: { call: false, text: merged.stoppedText, email: merged.stoppedEmail },
      },
      as,
    );
    if (why === null && r.erecords) usable[as].push({ projectContactId: r.project_contact_id, contactPointId: r.contact_point_id, name: r.name });
  }
  if (usable.text.length === 0 && usable.email.length === 0) return out;
  const settled = await settledInstallments(c, docs);
  for (const d of docs) {
    if (d.kind === "invoice" && settled.has(d.id)) continue;
    const send: PaperSend = {};
    if (usable.text.length > 0) send.text = { recipients: usable.text };
    if (usable.email.length > 0) send.email = { recipients: usable.email };
    out.set(d.id, send);
  }
  return out;
}

/** The invoices whose installment is paid in full, with credits (the hand-over's own already_paid read). */
async function settledInstallments(c: pg.PoolClient, docs: readonly PaymentDocumentView[]): Promise<Set<string>> {
  const ids = docs.filter((d) => d.kind === "invoice").map((d) => d.id);
  if (ids.length === 0) return new Set();
  const { rows } = await c.query<{ id: string }>(
    `select pd.id from payment_document pd join installment i on i.company_id = pd.company_id and i.schedule_id = pd.schedule_id and i.kind = pd.installment_kind
      where pd.id = any($1::uuid[])
        and installment_paid_cents(app_company_id(), pd.schedule_id, pd.installment_kind) + installment_credit_cents(app_company_id(), pd.schedule_id, pd.installment_kind) >= i.amount_cents`,
    [ids],
  );
  return new Set(rows.map((r) => r.id));
}
