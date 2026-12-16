import {
  type Cents,
  type Entered,
  type InstallmentKind,
  type InvoiceDocument,
  type PaperLanguage,
  type PaymentDocument,
  type PaymentPaperFacts,
  PaymentDocumentError,
  buildCreditMemo,
  buildInvoice,
  buildReceipt,
  canonicalJson,
  entered,
  formatDocumentBalance,
  formatDollars,
  invoiceDue,
  invoiceFromJson,
  missingS49,
  paymentDocumentToCanonical,
} from "@rooftec/domain";
import type pg from "pg";

import { type AgreementRow, companyIdentity, lockedAgreement, s49Block } from "./agreements";
import { HttpError } from "./authorize";
import { ISO_US } from "./clocks";
import { noticePayment } from "./notifications";
import { printPaymentPaper } from "./payment-pdf";
import { SAMPLE_PRICES_NOTE, projectIsSample } from "./sample-prices";
import { customerContext, printable } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import { requireAcknowledged, type Warning } from "./warnings";

/**
 * The payment documents (T14, P4, P18, S49): an invoice, a receipt and a credit memo, each built by the domain from
 * entered text, days and integer cents read from SQL, rendered once and stored byte for byte. The database recomputes
 * every figure (payment_document_guard), so these functions only gather the facts. No route lives here. Every function
 * takes the agreement's quote-chain locks first, then the payment lock, the same order as the SQL guards (both locks
 * are re-entrant inside one transaction). Nothing internal prints: no reference, mode, cost or constant ID.
 */

/** Stored in number_unknown_reason (a column, never in the document): the document number waits for NUM-1's format. */
export const NUMBER_UNSET_REASON = "NUM-1 format unset";

/** The same refusals as the database's internal_figure backstop, raised early so a payment never sticks at receipt time. */
export function documentText(value: string, field: string): string {
  const v = printable(value.normalize("NFC").trim(), field);
  if (v === "") throw new HttpError(400, "invalid", `${field} is required.`);
  if (/simulated/i.test(v)) throw new HttpError(400, "invalid", `${field} cannot contain the word "simulated": it would print on a customer document.`);
  if (/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]/.test(v)) {
    throw new HttpError(400, "invalid", `${field} cannot contain a constant ID such as MNY-7: it would print on a customer document.`);
  }
  return v;
}

export interface PaymentDocumentView {
  id: string;
  kind: "invoice" | "receipt" | "credit_memo";
  schema: string;
  installment: InstallmentKind;
  issuedOn: string;
  contract: string;
  paidToDate: string | null;
  dueNow: string | null;
  amount: string | null;
  credited: string | null;
  number: null;
  numberUnknownReason: string;
  paymentEventId: string | null;
  correctsDocumentId: string | null;
  sha256: string;
  byteSize: number;
  createdAt: string;
  pdfUrl: string;
}

// ---------- reading ----------

interface DocRow {
  id: string;
  kind: "invoice" | "receipt" | "credit_memo";
  schema: string;
  installment_kind: InstallmentKind;
  contract_cents: string;
  paid_to_date_cents: string | null;
  due_now_cents: string | null;
  amount_cents: string | null;
  credited: string | null;
  number_unknown_reason: string | null;
  payment_event_id: string | null;
  corrects_document_id: string | null;
  document_json: string;
  sha256: string;
  byte_size: number;
  created_at: string;
}

const DOC_SELECT = `
  select d.id, d.kind, d.schema, d.installment_kind, d.contract_cents::text, d.paid_to_date_cents::text, d.due_now_cents::text, d.amount_cents::text,
         (select coalesce(sum(m.amount_cents), 0)::text from payment_document m where m.company_id = d.company_id and m.corrects_document_id = d.id and m.kind = 'credit_memo') as credited,
         d.number_unknown_reason, d.payment_event_id, d.corrects_document_id, d.document_json, d.sha256, d.byte_size, ${ISO_US("d.created_at")} as created_at
    from payment_document d`;

const dollarText = (v: string | null): string | null => (v === null ? null : formatDollars(BigInt(v)));

function viewOf(r: DocRow): PaymentDocumentView {
  const json = JSON.parse(r.document_json) as { issuedOn?: string; receivedOn?: string };
  return {
    id: r.id,
    kind: r.kind,
    schema: r.schema,
    installment: r.installment_kind,
    issuedOn: (r.kind === "receipt" ? json.receivedOn : json.issuedOn) ?? "",
    contract: formatDollars(BigInt(r.contract_cents)),
    paidToDate: dollarText(r.paid_to_date_cents),
    dueNow: dollarText(r.due_now_cents),
    amount: dollarText(r.amount_cents),
    credited: r.kind === "invoice" ? formatDollars(BigInt(r.credited ?? "0")) : null,
    number: null,
    numberUnknownReason: r.number_unknown_reason ?? NUMBER_UNSET_REASON,
    paymentEventId: r.payment_event_id,
    correctsDocumentId: r.corrects_document_id,
    sha256: r.sha256,
    byteSize: r.byte_size,
    createdAt: r.created_at,
    pdfUrl: `/api/payment-documents/${r.id}/pdf`,
  };
}

async function viewById(c: pg.PoolClient, id: string): Promise<PaymentDocumentView> {
  const { rows } = await c.query<DocRow>(`${DOC_SELECT} where d.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return viewOf(rows[0]);
}

export async function paymentDocumentsView(c: pg.PoolClient, agreementId: string): Promise<PaymentDocumentView[]> {
  const { rows } = await c.query<DocRow>(`${DOC_SELECT} where d.agreement_id = $1 order by d.created_at, d.id`, [agreementId]);
  return rows.map(viewOf);
}

export async function paymentDocumentPdf(c: pg.PoolClient, id: string): Promise<{ bytes: Buffer; sha256: string; name: string }> {
  const { rows } = await c.query<{ pdf: Buffer; sha256: string; kind: string }>("select pdf, sha256, kind from payment_document where id = $1", [id]);
  const r = rows[0];
  if (!r) throw new HttpError(404, "not_found", "Not found.");
  return { bytes: r.pdf, sha256: r.sha256, name: `${r.kind.replace("_", "-")}-${id.slice(0, 8)}.pdf` };
}

// ---------- shared steps ----------

const payLock = async (c: pg.PoolClient, agreementId: string) => {
  await c.query("select pg_advisory_xact_lock(hashtextextended('pay:' || $1::uuid::text, 0))", [agreementId]);
};

/**
 * The database's text backstop, rule by rule: 018/027's payment_document_guard on document_json and 171's printed_text_internal
 * CHECK on printed_text both refuse the word "simulated" and a constant ID (copied here from 018; keep them identical). The
 * guard's quoted-key rule applies to document_json only (a free text's quotes are escaped there); printed_text has no such rule.
 */
const SIMULATED = /simulated/i;
const CONSTANT_ID = /(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]/;

/** Why a text cannot print on a customer document, or null when it can. */
function backstopProblem(text: string): string | null {
  if (SIMULATED.test(text)) return 'the word "simulated"';
  if (CONSTANT_ID.test(text)) return "a constant ID such as MNY-7";
  return null;
}

/** The text with every string that would trip the printed_text CHECK replaced by `notSet`; every other value is unchanged. */
function withoutBackstopText<T>(value: T, notSet: string): T {
  if (typeof value === "string") return (backstopProblem(value) === null ? value : notSet) as T;
  if (Array.isArray(value)) return value.map((v) => withoutBackstopText(v, notSet)) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, withoutBackstopText(v, notSet)])) as T;
  }
  return value;
}

/** The document and facts with every free-text field replaced by `notSet` (the printed-text last resort); figures and days stay. */
function withoutFreeText<T extends PaymentDocument | PaymentPaperFacts>(value: T, notSet: string): T {
  const out: Record<string, unknown> = { ...value };
  for (const k of ["customer", "property", "dueUpon", "reason"]) if (typeof out[k] === "string") out[k] = notSet;
  if (typeof out.tender === "string") out.tender = notSet;
  if (out.contractor !== undefined && out.contractor !== null) {
    out.contractor = Object.fromEntries(Object.entries(out.contractor).map(([k, v]) => [k, typeof v === "string" ? notSet : v]));
  }
  for (const k of ["companyName", "companyPhone", "companyEmail", "payerName", "propertyAddress"]) if (k in out) out[k] = null;
  return out as T;
}

/**
 * Last line: the paper must never fail the payment. The whole printed text is tested with the server's printed-text patterns (the
 * same two as 018 and 171), not field by field: a word split across two printed fields trips only the joined text. First
 * re-render with each string that trips alone as `notSet`; if the joined text still trips, re-render with every free-text field as
 * `notSet`. The stored document_json keeps what was entered (it has its own guard); the printed text, its fingerprint and the PDF
 * all come from the final render. Never throws.
 */
export function printWithoutInternalText<P extends { paper: { printedText: string } }>(
  render: (doc: PaymentDocument, facts: PaymentPaperFacts) => P,
  doc: PaymentDocument,
  facts: PaymentPaperFacts,
  notSet: string,
): P {
  let printed = render(doc, facts);
  if (backstopProblem(printed.paper.printedText) === null) return printed;
  printed = render(withoutBackstopText(doc, notSet), withoutBackstopText(facts, notSet));
  if (backstopProblem(printed.paper.printedText) === null) return printed;
  return render(withoutFreeText(doc, notSet), withoutFreeText(facts, notSet));
}

/** Owner-entered text that would print on a payment document: a 409 naming the field, never the database's bare 403. */
function assertPrintableText(value: string | null | undefined, subject: string, field: string): void {
  if (value === null || value === undefined) return;
  const problem = backstopProblem(value);
  if (problem === null) return;
  throw new HttpError(409, "required_fields", `${subject} cannot contain ${problem}: it would print on a customer document. Change it there, then try again.`, { missing: [field] });
}

export interface Facts {
  s49: ReturnType<typeof s49Block>;
  /** Null only when the caller acknowledged that the customer's name is not set (gates 2): the document then prints "not set". */
  customer: Entered<string> | null;
}

/**
 * The S49 block and the customer's names for a customer document of this agreement, or a 409 required_fields naming what
 * is missing. Shared by the payment, change-order and closeout documents.
 */
export async function customerDocumentFacts(c: pg.PoolClient, agreementId: string): Promise<Facts & { customer: Entered<string> }>;
export async function customerDocumentFacts(c: pg.PoolClient, agreementId: string, acknowledged: boolean): Promise<Facts>;
export async function customerDocumentFacts(c: pg.PoolClient, agreementId: string, acknowledged = false): Promise<Facts> {
  const s49 = s49Block(await companyIdentity(c));
  const missing = missingS49(s49);
  if (missing.length > 0 && !acknowledged) throw new HttpError(409, "required_fields", "A payment document needs the contractor's legal name and address (S49) on the company record.", { missing });
  assertPrintableText(s49.legalName?.value, "The legal name on the company record", "legal name");
  assertPrintableText(s49.address?.value, "The address on the company record", "address");
  assertPrintableText(s49.cityLicense?.value, "The City license no. on the company record", "City license no.");
  assertPrintableText(s49.exciseLicense?.value, "The SD excise license no. on the company record", "SD excise license no.");
  const { rows } = await c.query<{ names: string | null }>("select string_agg(display_name, ' and ' order by position) as names from agreement_signer where agreement_id = $1", [agreementId]);
  const names = rows[0]?.names ?? null;
  if (names !== null) {
    const each = await c.query<{ display_name: string }>("select display_name from agreement_signer where agreement_id = $1 order by position", [agreementId]);
    each.rows.forEach((r, n) => assertPrintableText(r.display_name, `The name of signer ${n + 1}`, `signer ${n + 1} name`));
  }
  if (names === null && !acknowledged) throw new HttpError(409, "required_fields", "A payment document needs the customer's name.", { missing: ["customer"] });
  return { s49, customer: names === null ? null : entered(names, "agreement signers", "") };
}

const baseFacts = (c: pg.PoolClient, agreementId: string, acknowledged: boolean): Promise<Facts> => customerDocumentFacts(c, agreementId, acknowledged);

/** The property address text for a customer document of this agreement (409 required_fields when it is missing). */
export async function agreementPropertyText(c: pg.PoolClient, agreementId: string): Promise<Entered<string>> {
  const a = (await c.query<{ version_id: string; version_number: number; project_id: string }>("select version_id, version_number, project_id from agreement where id = $1", [agreementId])).rows[0];
  if (!a) throw new HttpError(404, "not_found", "Not found.");
  return propertyText(c, a);
}

async function propertyText(c: pg.PoolClient, a: { version_id: string; version_number: number; project_id: string }): Promise<Entered<string>>;
async function propertyText(c: pg.PoolClient, a: { version_id: string; version_number: number; project_id: string }, acknowledged: boolean): Promise<Entered<string> | null>;
async function propertyText(c: pg.PoolClient, a: { version_id: string; version_number: number; project_id: string }, acknowledged = false): Promise<Entered<string> | null> {
  const p = (await customerContext(c, { id: a.version_id, number: a.version_number, project_id: a.project_id }, null, null)).propertyText;
  if (p === null) {
    if (acknowledged) return null;
    throw new HttpError(409, "required_fields", "A payment document needs the property's address.", { missing: ["property address"] });
  }
  assertPrintableText(p.value, "The property address on the Project", "property address");
  return p;
}

/** What a customer document of this agreement has no value for: the contractor's legal name and address (S49), the customer's name, the property's address. */
function gapsOf(facts: Facts, property: Entered<string> | null): string[] {
  return [...missingS49(facts.s49), ...(facts.customer === null ? ["customer"] : []), ...(property === null ? ["property address"] : [])];
}

/** Whether the person already pressed Acknowledge for missing document fields on this agreement (a receipt built later, in the payment's own transaction, then prints "not set"). */
export async function requiredFieldsAcknowledged(c: pg.PoolClient, agreementId: string): Promise<boolean> {
  const { rowCount } = await c.query("select 1 from warning_ack where subject_table = 'agreement' and subject_id = $1 and warning_key = 'payment_document.required_fields' limit 1", [agreementId]);
  return (rowCount ?? 0) > 0;
}

/** The warning for missing document fields (gates 2: it never refuses; the paper prints "not set"). Null when nothing is missing. */
export function requiredFieldsWarning(gaps: readonly string[], document: string): Warning | null {
  if (gaps.length === 0) return null;
  return {
    key: "payment_document.required_fields",
    text: `A ${document} prints the contractor's legal name and address, the customer's name and the property's address, and ${gaps.join(", ")} ${gaps.length === 1 ? "is" : "are"} not set. Acknowledge to write it with "not set" in ${gaps.length === 1 ? "that place" : "each place"}, or add ${gaps.length === 1 ? "it" : "them"} first.`,
    values: { document, missing: [...gaps] },
  };
}

/** The gaps a document of this agreement would have, read without refusing (a text that would print an internal word still refuses). */
async function documentGaps(c: pg.PoolClient, a: AgreementRow): Promise<{ facts: Facts; property: Entered<string> | null; gaps: string[] }> {
  const facts = await baseFacts(c, a.id, true);
  const property = await propertyText(c, a, true);
  return { facts, property, gaps: gapsOf(facts, property) };
}

/**
 * Refuses, with the same 409 required_fields the documents use, a company record, signer name or property address whose
 * text would trip the database's internal_figure backstop. Read-only; the inbound worker calls it before a settled
 * payment is stored, so nothing is stranded.
 */
export async function assertDocumentFacts(c: pg.PoolClient, agreementId: string, acknowledged = false): Promise<void> {
  const a = (await c.query<{ version_id: string; version_number: number; project_id: string }>("select version_id, version_number, project_id from agreement where id = $1", [agreementId])).rows[0];
  if (!a) throw new HttpError(404, "not_found", "Not found.");
  await baseFacts(c, agreementId, acknowledged);
  await propertyText(c, a, acknowledged);
}

/** The gaps a receipt (or any payment document) of this agreement would have, for the route that asks before writing. Throws only for text that would print an internal word. */
export async function documentGapsOf(c: pg.PoolClient, agreementId: string): Promise<string[]> {
  const a = (await c.query<{ version_id: string; version_number: number; project_id: string }>("select version_id, version_number, project_id from agreement where id = $1", [agreementId])).rows[0];
  if (!a) throw new HttpError(404, "not_found", "Not found.");
  const facts = await baseFacts(c, agreementId, true);
  return gapsOf(facts, await propertyText(c, a, true));
}

async function companyDay(c: pg.PoolClient, timeZone: string): Promise<string> {
  const { rows } = await c.query<{ d: string }>("select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as d", [timeZone]);
  return rows[0]!.d;
}

/** A domain builder's incomplete-S49 refusal becomes a 409 naming the missing fields. */
function building<T>(fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof PaymentDocumentError) {
      throw new HttpError(409, "required_fields", "A payment document needs the contractor's legal name and address (S49) on the company record.", { missing: err.missing });
    }
    throw err;
  }
}

async function replayOf(c: pg.PoolClient, key: string, requestSha256: string): Promise<PaymentDocumentView | null> {
  const { rows } = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from payment_document where idempotency_key = $1", [key]);
  if (!rows[0]) return null;
  if (rows[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
  return viewById(c, rows[0].id);
}

interface InsertDoc {
  projectId: string;
  agreementId: string;
  scheduleId: string;
  kind: "invoice" | "receipt" | "credit_memo";
  installment: InstallmentKind;
  schema: string;
  contract: bigint;
  paidToDate: bigint | null;
  dueNow: bigint | null;
  amount: bigint | null;
  paymentEventId: string | null;
  correctsId: string | null;
  doc: PaymentDocument;
  key: string;
  requestSha256: string;
  /** The agreement, for the paper's facts. */
  agreement: AgreementRow;
  /** Receipt: the payer's project contact. */
  payerContactId?: string | null;
  /** Credit memo: facts the typed document does not hold (work address, ledger balances). */
  extraFacts?: PaymentPaperFacts;
}

/** A fact that would trip the database's internal_figure backstop prints "not set" instead (a receipt gains no new way to fail). */
const printableOrNull = (v: string | null | undefined): string | null => (v === null || v === undefined || v.trim() === "" || backstopProblem(v) !== null ? null : v);

/**
 * A34b: the language and the extra facts a payment paper prints, read in the transaction that stores it. Every lookup tolerates
 * absence: a missing phone, email, payer, clock, change order or version reads null and the paper prints "not set" (the receipt
 * is built inside the payment-recording transaction and must not fail). Original price and change orders pass only when they
 * add up to the verified contract; otherwise the paper prints unknown.
 */
async function paperContext(c: pg.PoolClient, a: AgreementRow, contract: bigint, payerContactId: string | null): Promise<{ language: PaperLanguage; facts: PaymentPaperFacts }> {
  const lang = (await c.query<{ l: string | null }>("select sales_language::text as l from project where id = $1", [a.project_id])).rows[0]?.l;
  const language: PaperLanguage = lang === "es" ? "es" : "en";
  const co = (await c.query<{ name: string | null }>("select name from company")).rows[0];
  const legal = await c.query<{ field: string; value: string | null }>("select distinct on (field) field, value from company_legal_value where field in ('company_phone', 'company_email') order by field, seq desc");
  const legalOf = (f: string) => legal.rows.find((r) => r.field === f)?.value ?? null;
  const job = (await c.query<{ n: number | null }>("select job_number as n from project where id = $1", [a.project_id])).rows[0]?.n ?? null;
  const ver = (await c.query<{ n: number | null }>("select v.number as n from payment_schedule ps join estimate_version v on v.id = ps.version_id where ps.agreement_id = $1 order by ps.schedule_number desc limit 1", [a.id])).rows[0]?.n ?? null;
  const original = (await c.query<{ t: string | null }>("select total_cents::text as t from estimate_version where id = $1", [a.version_id])).rows[0]?.t ?? null;
  const cos = await c.query<{ cents: string; n: number; day: string | null }>(
    `select co.change_cents::text as cents, v.number as n, to_char(v.accepted_at at time zone $2, 'YYYY-MM-DD') as day
       from change_order co join estimate_version v on v.company_id = co.company_id and v.id = co.version_id
      where co.root_version_id = $1 and v.state = 'accepted' order by v.number`,
    [a.version_id, a.time_zone],
  );
  const orders = cos.rows.map((r) => ({ label: String(r.n), cents: BigInt(r.cents), date: r.day }));
  const originalCents = original === null ? null : BigInt(original);
  const reconciles = originalCents !== null && originalCents + orders.reduce((x, o) => x + o.cents, 0n) === contract;
  let payer: string | null = null;
  if (payerContactId !== null) {
    payer = (await c.query<{ name: string | null }>("select ct.name from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id where pc.id = $1", [payerContactId])).rows[0]?.name ?? null;
  }
  // The cancellation clock: open when any right still runs, unknown when a deadline is unknown, else closed.
  const clocks = await c.query<{ open: boolean | null }>("select (due_at > now()) as open from deadline_clock where agreement_id = $1 and kind in ('sd_signing', 'ftc')", [a.id]);
  const withinCancellationWindow = clocks.rows.length === 0 ? null : clocks.rows.some((r) => r.open === true) ? true : clocks.rows.some((r) => r.open === null) ? null : false;
  const pack = /^[0-9]+$/.test(a.rules_pack_version) ? BigInt(a.rules_pack_version) : null;
  return {
    language,
    facts: {
      companyName: printableOrNull(co?.name),
      companyPhone: printableOrNull(legalOf("company_phone")),
      companyEmail: printableOrNull(legalOf("company_email")),
      agreementNumber: a.id,
      jobNumber: job,
      contractVersion: ver,
      originalPriceCents: reconciles ? originalCents : null,
      acceptedChangeOrders: reconciles ? orders : null,
      payerName: printableOrNull(payer),
      withinCancellationWindow,
      rulesPackVersion: pack,
      contractCents: contract,
    },
  };
}

/** Renders once and stores the JSON, the PDF, the wording that printed and the printed text; the guard recomputes every figure and refuses a forged one. */
async function insertDocument(c: pg.PoolClient, i: InsertDoc): Promise<string> {
  const json = paymentDocumentToCanonical(i.doc);
  const ctx = await paperContext(c, i.agreement, i.contract, i.payerContactId ?? null);
  const facts: PaymentPaperFacts = { ...ctx.facts, ...i.extraFacts, propertyAddress: printableOrNull(i.extraFacts?.propertyAddress) };
  // A sample job's paper says its prices are SAMPLE prices (sample 2c); a real job's bytes are unchanged.
  const sampleNote = (await projectIsSample(c, i.projectId)) ? SAMPLE_PRICES_NOTE : undefined;
  const printed = printWithoutInternalText((d, f) => printPaymentPaper(d, ctx.language, f, sampleNote), i.doc, facts, ctx.language === "es" ? "no definido" : "not set");
  const { paper, pdf: bytes } = printed;
  const pdf = Buffer.from(bytes);
  const text = (v: bigint | null) => (v === null ? null : v.toString());
  const { rows } = await c.query<{ id: string }>(
    `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, payment_event_id, corrects_document_id, schema,
        contract_cents, paid_to_date_cents, due_now_cents, amount_cents, number, number_unknown_reason, document_json, document_json_sha256, pdf, byte_size,
        sha256, idempotency_key, request_sha256, wording_record, printed_text, created_by, created_xact)
     values (app_company_id(), $1, $2, $3, $4::payment_document_kind, $5::installment_kind, $6, $7, $8, $9::bigint, $10::bigint, $11::bigint, $12::bigint, null, $13,
        $14, $15, $16, $17, $18, $19, $20, $21::jsonb, $22, app_user_id(), 0) returning id`,
    [i.projectId, i.agreementId, i.scheduleId, i.kind, i.installment, i.paymentEventId, i.correctsId, i.schema, i.contract.toString(), text(i.paidToDate), text(i.dueNow),
     text(i.amount), NUMBER_UNSET_REASON, json, sha256Hex(json), pdf, pdf.length, sha256Hex(pdf), i.key, i.requestSha256, JSON.stringify([paper.wording]), paper.printedText],
  );
  return rows[0]!.id;
}

// ---------- invoice ----------

/** Credit memos on the invoices of one schedule (the credit rule: they lower what is owed, the database computes the same). */
async function scheduleCredits(c: pg.PoolClient, scheduleId: string): Promise<bigint> {
  const { rows } = await c.query<{ v: string }>("select schedule_credit_cents(app_company_id(), $1)::text as v", [scheduleId]);
  return BigInt(rows[0]!.v);
}

async function installmentAmounts(c: pg.PoolClient, scheduleId: string): Promise<Record<InstallmentKind, bigint>> {
  const { rows } = await c.query<{ kind: InstallmentKind; amount_cents: string }>("select kind, amount_cents::text from installment where schedule_id = $1", [scheduleId]);
  const out: Record<InstallmentKind, bigint> = { deposit: 0n, progress: 0n, final: 0n };
  for (const r of rows) out[r.kind] = BigInt(r.amount_cents);
  return out;
}

export async function createInvoice(
  c: pg.PoolClient,
  agreementId: string,
  input: { installment: InstallmentKind; key: string; requestSha256: string },
  body: unknown = undefined,
): Promise<{ document: PaymentDocumentView; replayed: boolean }> {
  const { a } = await lockedAgreement(c, agreementId);
  await payLock(c, a.id);
  const replay = await replayOf(c, input.key, input.requestSha256);
  if (replay) return { document: replay, replayed: true };
  // What cannot be done at all says what to add (no schedule, nothing due); then the rules that warn.
  const sched = (await c.query<{ id: string; contract_cents: string }>("select id, contract_cents::text from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1", [a.id])).rows[0];
  if (!sched) throw new HttpError(409, "no_schedule", "Enter the installment schedule first.");
  const inst = (await c.query<{ due_upon: string; lien_waiver_point: "none" | "progress" | "final" }>("select due_upon, lien_waiver_point from installment where schedule_id = $1 and kind = $2::installment_kind", [sched.id, input.installment])).rows[0];
  if (!inst) throw new HttpError(409, "no_schedule", "The schedule has no such installment.");
  const collected = BigInt((await c.query<{ v: string }>("select money_collected(app_company_id(), $1)::text as v", [a.id])).rows[0]!.v);
  const credits = await scheduleCredits(c, sched.id);
  const amounts = await installmentAmounts(c, sched.id);
  const dueOrUnknown = invoiceDue({ through: input.installment, installments: amounts, collected, credits });
  if (!dueOrUnknown.known) throw new HttpError(409, "nothing_due", "Nothing is due on this installment: it is paid.");
  const due = dueOrUnknown.value;
  const { facts, property, gaps } = await documentGaps(c, a);

  // Gates 2 (Carson, 2026-12-16): an agreement that is not executed, a second invoice for an installment and missing document fields each warn; the press lets the invoice through.
  const warnings: Warning[] = [];
  if (a.state !== "executed") {
    warnings.push({
      key: "payment.invoice_not_executed",
      text: `An invoice is written on an executed agreement, and this agreement is ${a.state}. Acknowledge to write it anyway.`,
      values: { state: a.state, installment: input.installment },
    });
  }
  // One invoice per installment on the whole agreement: a change order's new schedule does not reopen an invoiced installment.
  const existing = await c.query<{ id: string; n: string }>(
    "select (array_agg(id order by created_at, id))[1] as id, count(*)::text as n from payment_document where agreement_id = $1 and kind = 'invoice' and installment_kind = $2::installment_kind", [a.id, input.installment]);
  if (existing.rows[0]?.id) {
    // The count of invoices already written is part of the facts, so a third asks again after a second was acknowledged.
    warnings.push({
      key: "payment.second_invoice",
      text: `The ${input.installment} installment already has an invoice on this agreement. Acknowledge to write another one; the earlier ones stay as they were issued.`,
      values: { installment: input.installment, existingInvoiceId: existing.rows[0].id, invoicesSoFar: Number(existing.rows[0].n) },
    });
  }
  const fields = requiredFieldsWarning(gaps, "invoice");
  if (fields) warnings.push(fields);
  if (warnings.length) await requireAcknowledged(c, { table: "agreement", id: a.id, projectId: a.project_id }, warnings, body);

  const issuedDay = await companyDay(c, a.time_zone);
  const contract = BigInt(sched.contract_cents);
  const doc = building(() =>
    buildInvoice({
      s49: facts.s49, customer: facts.customer, property, issuedDay, installment: input.installment, dueUpon: entered(inst.due_upon, "installment schedule", ""),
      contract, paidToDate: collected, dueNow: due, credits, lienWaiver: inst.lien_waiver_point,
    }, { acknowledged: ["required_fields"] }),
  );
  const id = await insertDocument(c, {
    projectId: a.project_id, agreementId: a.id, scheduleId: sched.id, kind: "invoice", installment: input.installment, schema: "rooftec.invoice/1",
    contract, paidToDate: collected, dueNow: due, amount: null, paymentEventId: null, correctsId: null, doc, key: input.key, requestSha256: input.requestSha256, agreement: a,
  });
  return { document: await viewById(c, id), replayed: false };
}

// ---------- credit memo ----------

export async function createCreditMemo(
  c: pg.PoolClient,
  invoiceId: string,
  input: { amount: Cents; reason: string; key: string; requestSha256: string },
  body: unknown = undefined,
): Promise<{ document: PaymentDocumentView; replayed: boolean }> {
  const first = (await c.query<{ agreement_id: string }>("select agreement_id from payment_document where id = $1", [invoiceId])).rows[0];
  if (!first) throw new HttpError(404, "not_found", "Not found.");
  const { a } = await lockedAgreement(c, first.agreement_id);
  await payLock(c, a.id);
  const replay = await replayOf(c, input.key, input.requestSha256);
  if (replay) return { document: replay, replayed: true };
  const inv = (await c.query<{ id: string; kind: string; schedule_id: string; installment_kind: InstallmentKind; contract_cents: string; due_now_cents: string | null; document_json: string }>(
    "select id, kind, schedule_id, installment_kind, contract_cents::text, due_now_cents::text, document_json from payment_document where id = $1", [invoiceId])).rows[0];
  if (!inv) throw new HttpError(404, "not_found", "Not found.");
  if (inv.kind !== "invoice") throw new HttpError(409, "not_invoice", "A credit memo corrects an invoice.");
  if (input.amount <= 0n) throw new HttpError(400, "invalid", "The credit amount is more than zero.");
  const reason = documentText(input.reason, "reason");
  if (reason.length > 200) throw new HttpError(400, "invalid", "reason is text of 1 to 200 characters.");
  const due = BigInt(inv.due_now_cents ?? "0");
  const credits = BigInt((await c.query<{ v: string }>("select coalesce(sum(amount_cents), 0)::text as v from payment_document where corrects_document_id = $1 and kind = 'credit_memo'", [inv.id])).rows[0]!.v);
  // The credit rule: the schedule's credits never pass the installments through this invoice's, so a running-balance
  // invoice cannot credit an earlier installment a second time (the 018 guard checks the same).
  const through = BigInt((await c.query<{ v: string }>("select coalesce(sum(amount_cents), 0)::text as v from installment where schedule_id = $1 and kind <= $2::installment_kind", [inv.schedule_id, inv.installment_kind])).rows[0]!.v);
  const onSchedule = await scheduleCredits(c, inv.schedule_id);
  // A credit memo prints the contractor and the customer, not the property.
  const facts = await baseFacts(c, a.id, true);
  const gaps = [...missingS49(facts.s49), ...(facts.customer === null ? ["customer"] : [])];

  // Gates 2 (Carson, 2026-12-16): an agreement that is not executed or cancelled, credits past what is due and missing document fields each warn; the press lets the credit memo through.
  const warnings: Warning[] = [];
  if (a.state !== "executed" && a.state !== "cancelled") {
    warnings.push({
      key: "payment.credit_memo_not_executed",
      text: `A credit memo is written on an executed or cancelled agreement, and this agreement is ${a.state}. Acknowledge to write it anyway.`,
      values: { state: a.state },
    });
  }
  // Credits past the installments invoiced through this invoice cannot be shown by the ledger (it holds no credit beyond what was invoiced): nothing to acknowledge, so it says so.
  if (onSchedule + input.amount > through) {
    throw new HttpError(409, "exceeds_due", `Credits on this schedule would pass the installments through this invoice (${formatDocumentBalance(through)}): a credit memo cannot credit more than was invoiced.`);
  }
  if (credits + input.amount > due) {
    warnings.push({
      key: "payment.credit_exceeds_due",
      text: `Credits would pass the invoice's amount due (${formatDocumentBalance(due)}). Acknowledge to write the credit memo anyway.`,
      values: { amountCents: input.amount.toString(), creditsSoFarCents: credits.toString(), dueCents: due.toString() },
    });
  }
  const fields = requiredFieldsWarning(gaps, "credit memo");
  if (fields) warnings.push(fields);
  if (warnings.length) await requireAcknowledged(c, { table: "payment_document", id: inv.id, projectId: a.project_id }, warnings, body);

  const issuedDay = await companyDay(c, a.time_zone);
  const invoice: InvoiceDocument = invoiceFromJson(inv.document_json);
  const doc = building(() =>
    buildCreditMemo({
      s49: facts.s49, customer: facts.customer, issuedDay, invoiceRef: { issuedOn: invoice.issuedOn, installment: inv.installment_kind },
      amount: input.amount, reason: entered(reason, "entered by Owner/Admin", ""),
    }, { acknowledged: ["required_fields"] }),
  );
  // The ledger's balance before and after the credit, in this transaction; no schedule reads unknown. The work address is optional here.
  const latest = (await c.query<{ contract_cents: string }>("select contract_cents::text from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1", [a.id])).rows[0];
  let extraFacts: PaymentPaperFacts = {};
  if (latest) {
    const collected = BigInt((await c.query<{ v: string }>("select money_collected(app_company_id(), $1)::text as v", [a.id])).rows[0]!.v);
    const owedBefore = BigInt(latest.contract_cents) - onSchedule - collected;
    const owedAfter = owedBefore - input.amount;
    extraFacts = { balanceBeforeCents: owedBefore > 0n ? owedBefore : 0n, balanceAfterCents: owedAfter > 0n ? owedAfter : 0n, refundFollows: owedAfter < 0n };
  }
  try {
    extraFacts = { ...extraFacts, propertyAddress: (await propertyText(c, a)).value };
  } catch (err) {
    if (!(err instanceof HttpError)) throw err;
  }
  const id = await insertDocument(c, {
    projectId: a.project_id, agreementId: a.id, scheduleId: inv.schedule_id, kind: "credit_memo", installment: inv.installment_kind, schema: "rooftec.credit-memo/1",
    contract: BigInt(inv.contract_cents), paidToDate: null, dueNow: null, amount: input.amount, paymentEventId: null, correctsId: inv.id, doc, key: input.key, requestSha256: input.requestSha256, agreement: a, extraFacts,
  });
  return { document: await viewById(c, id), replayed: false };
}

// ---------- receipt ----------

export async function createReceipt(c: pg.PoolClient, paymentEventId: string): Promise<{ document: PaymentDocumentView; deliveryIds: string[] } | null> {
  const ev = (await c.query<{ agreement_id: string; kind: string; capability_mode: string; amount_cents: string | null; occurred_on: string; tender: string | null; payer_contact_id: string | null }>(
    "select agreement_id, kind, capability_mode, amount_cents::text, to_char(occurred_on, 'YYYY-MM-DD') as occurred_on, tender, payer_contact_id from payment_event where id = $1", [paymentEventId])).rows[0];
  if (!ev) throw new HttpError(404, "not_found", "Not found.");
  if (ev.kind !== "settled" || ev.capability_mode !== "manual") return null;
  const { a } = await lockedAgreement(c, ev.agreement_id);
  await payLock(c, a.id);
  const found = (await c.query<{ id: string; sha256: string }>("select id, sha256 from payment_document where kind = 'receipt' and payment_event_id = $1", [paymentEventId])).rows[0];
  let documentId: string;
  let docSha: string;
  if (found) {
    documentId = found.id;
    docSha = found.sha256;
  } else {
    const installment = (await c.query<{ k: InstallmentKind }>("select payment_event_installment(app_company_id(), $1) as k", [paymentEventId])).rows[0]!.k;
    const collected = BigInt((await c.query<{ v: string }>("select money_collected(app_company_id(), $1)::text as v", [a.id])).rows[0]!.v);
    const sched = (await c.query<{ id: string; contract_cents: string }>("select id, contract_cents::text from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1", [a.id])).rows[0];
    if (!sched) throw new HttpError(409, "no_schedule", "Enter the installment schedule first.");
    const contract = BigInt(sched.contract_cents);
    const credits = await scheduleCredits(c, sched.id);
    const remaining = contract - credits - collected > 0n ? contract - credits - collected : 0n;
    const overpaid = collected + credits - contract > 0n ? collected + credits - contract : 0n;
    // The payment is recorded already (its own warning asked about missing fields): a receipt never fails the payment, and prints "not set" for what is missing once that was acknowledged.
    const acknowledged = await requiredFieldsAcknowledged(c, a.id);
    const facts = await baseFacts(c, a.id, acknowledged);
    const property = await propertyText(c, a, acknowledged);
    const amount = BigInt(ev.amount_cents!);
    const doc = building(() =>
      buildReceipt({
        s49: facts.s49, customer: facts.customer, property,
        payment: { amount, receivedOn: ev.occurred_on, tender: ev.tender === null ? null : entered(ev.tender, "entered by Owner/Admin", ""), installment },
        paidToDate: collected, remaining, credits, overpaid,
      }, { acknowledged: acknowledged ? ["required_fields"] : [] }),
    );
    documentId = await insertDocument(c, {
      projectId: a.project_id, agreementId: a.id, scheduleId: sched.id, kind: "receipt", installment, schema: "rooftec.receipt/1", contract, paidToDate: collected, dueNow: null,
      amount, paymentEventId, correctsId: null, doc, key: `receipt:${paymentEventId}`, requestSha256: sha256Hex(canonicalJson({ receiptFor: paymentEventId })),
      agreement: a, payerContactId: ev.payer_contact_id,
    });
    docSha = (await c.query<{ sha256: string }>("select sha256 from payment_document where id = $1", [documentId])).rows[0]!.sha256;
  }
  // Draft in-person deliveries go only on an executed agreement: the delivery guard refuses a money document on any other
  // state, and a payment received before a cancellation must still apply. On a cancelled agreement the receipt is stored
  // and the Owner hands it over himself.
  let recipients: string[] = [];
  if (a.state === "executed" && ev.payer_contact_id !== null) {
    const r = await c.query<{ id: string }>("select id from project_contact where id = $1 and role in ('owner', 'signer', 'payer')", [ev.payer_contact_id]);
    recipients = r.rows.map((x) => x.id);
  }
  if (a.state === "executed" && recipients.length === 0) {
    const r = await c.query<{ project_contact_id: string }>("select project_contact_id from agreement_signer where agreement_id = $1 order by position", [a.id]);
    recipients = r.rows.map((x) => x.project_contact_id);
  }
  for (const pcId of recipients) {
    const key = `receipt:${paymentEventId}:${pcId}`;
    const dup = await c.query("select 1 from delivery where idempotency_key = $1", [key]);
    if (dup.rowCount) continue;
    await c.query(
      `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
         recipient_snapshot, files, link_expires_on, status, idempotency_key, request_sha256, payment_document_id)
       values (app_company_id(), $1, $2, $3, 'receipt', 'in_person', 'manual', $4, null, '-', $5::jsonb, null, 'draft', $6, $7, $8)`,
      [a.project_id, a.version_id, a.id, pcId, JSON.stringify([{ kind: "receipt", sha256: docSha }]), key, sha256Hex(canonicalJson({ receipt: paymentEventId, projectContactId: pcId })), documentId],
    );
  }
  const ids = await c.query<{ id: string }>("select id from delivery where purpose = 'receipt' and payment_document_id = $1 order by idempotency_key", [documentId]);
  return { document: await viewById(c, documentId), deliveryIds: ids.rows.map((r) => r.id) };
}

/** A manual settled payment gets its receipt in the same transaction; any other applied row gets nothing. */
export async function receiptAfterApply(c: pg.PoolClient, p: { paymentEventId: string; kind: string; mode: string }): Promise<void> {
  if (p.kind === "settled" && p.mode === "manual") {
    await createReceipt(c, p.paymentEventId);
    // A34a: tell the other Owner/Admin members, in this transaction; the notice holds the job and the installment, never the amount.
    const e = (await c.query<{ project_id: string; installment_kind: string | null; recorded_by: string }>("select project_id, installment_kind, recorded_by from payment_event where id = $1", [p.paymentEventId])).rows[0];
    if (e) await noticePayment(c, { kind: "payment_recorded", projectId: e.project_id, installment: e.installment_kind, byUserId: e.recorded_by, subject: { table: "payment_event", id: p.paymentEventId } });
  }
}

