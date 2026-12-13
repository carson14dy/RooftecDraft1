import type { AgreementLine } from "./agreement-document";
import { paperLines } from "./agreement-contract";
import type { IsoDay } from "./clocks";
import { DOCUMENT_KINDS, PENDING_COUNSEL_MARK, type PaperLanguage, wordingFor } from "./document-kinds";
import { type TemplateData, documentFingerprint, printMoney, renderTemplate } from "./document-template";
import { DOCUMENT_TEMPLATES, DOCUMENT_TEMPLATES_ES } from "./document-templates.generated";
import {
  CREDIT_MEMO_SCHEMA,
  type CreditMemoDocument,
  INVOICE_SCHEMA,
  type InvoiceDocument,
  type PaymentDocument,
  RECEIPT_SCHEMA,
  type ReceiptDocument,
} from "./payment-document";
import type { InstallmentKind } from "./payments";
import { formatLongDay } from "./quote-document";
import type { Cents } from "./units";
import { known, unknown } from "./unknown";

// A34b: the invoice, the receipt and the credit memo printed from the drafted templates (A32b English, A32c Spanish) through
// renderTemplate, in the sale's language. Pure: no I/O, no clock (the caller passes the hash). The receipt is built inside the
// payment transaction, so a missing fact never throws: it prints "not set" (unknown is not zero).
//   - The typed document supplies the contractor block, the parties, the day and the amounts it holds; `facts` supplies the rest.
//   - Nothing records a document number yet (NUM-1), a customer mailing address, a lien waiver number, a corrected invoice number
//     or the excise line (MNY-4): they print "not assigned" / "not set", or the template's own "not set" branch.
//   - Original price plus the accepted change orders must equal the contract cents the document holds; otherwise the breakdown
//     prints "unknown" (never a guess). The credit memo's balances are the ledger figures passed in, else "unknown".
//   - The pay-link sentences are not in these templates and nothing here adds them (A38b switches payment on).
//   - The credit memo prints Part A only; Part B, the refund record, is cut at its marker.
//   - The page tail of the footer line is dropped so the fingerprint does not cover a page number; the PDF footer carries it.

export type PaymentPaperKind = "invoice" | "receipt" | "credit_memo";

export interface AcceptedChangeOrder {
  /** The change order's number as the customer reads it. */
  readonly label: string;
  /** Its signed price change in cents. */
  readonly cents: Cents;
  /** The day it was accepted; null or absent prints "not set". */
  readonly date?: IsoDay | null;
}

export interface PaymentPaperFacts {
  /** company.name; null or absent prints "not set". */
  readonly companyName?: string | null;
  /** company_legal_value company_phone and company_email. */
  readonly companyPhone?: string | null;
  readonly companyEmail?: string | null;
  /** The agreement's id as the contract prints it. */
  readonly agreementNumber?: string | null;
  readonly jobNumber?: number | bigint | null;
  /** The contract version the money is for. */
  readonly contractVersion?: number | bigint | string | null;
  /** The contract price before any change order, in cents. */
  readonly originalPriceCents?: Cents | null;
  readonly acceptedChangeOrders?: readonly AcceptedChangeOrder[] | null;
  /** Receipt: who paid, as entered. */
  readonly payerName?: string | null;
  /** True or false when the cancellation clock is known; null or absent when it is not (the invoice then still prints the sentence). */
  readonly withinCancellationWindow?: boolean | null;
  /** The rules pack version number; null or absent prints "not set". */
  readonly rulesPackVersion?: number | bigint | null;
  /** Receipt: the verified contract price, when the caller has it (else it is derived from the ledger figures on the receipt). */
  readonly contractCents?: Cents | null;
  /** Credit memo: the work address (the credit memo document does not hold it). */
  readonly propertyAddress?: string | null;
  /** Credit memo: the ledger's balance before and after the credit. */
  readonly balanceBeforeCents?: Cents | null;
  readonly balanceAfterCents?: Cents | null;
  /** Credit memo: the customer has paid more than the balance after the credit. */
  readonly refundFollows?: boolean | null;
}

export interface PaymentPaperInput {
  readonly kind: PaymentPaperKind;
  readonly language: PaperLanguage;
  readonly document: PaymentDocument;
  readonly facts?: PaymentPaperFacts;
  /** SHA-256 hex of a text; the caller owns the hash so this file stays pure. */
  readonly hash: (text: string) => string;
}

export interface PaymentPaperWording {
  readonly kind: PaymentPaperKind;
  readonly docId: string;
  readonly language: PaperLanguage;
  readonly version: number;
  readonly fingerprint: string;
}

export interface PaymentPaper {
  readonly lines: readonly AgreementLine[];
  /** The printed text, fingerprint included: fingerprintMatches(printedText, fingerprint, hash) holds. */
  readonly printedText: string;
  readonly fingerprint: string;
  readonly wording: PaymentPaperWording;
}

const PART_A_END = "<!-- END PRINTED DOCUMENT, PART A -->";
const TAIL: Readonly<Record<PaperLanguage, string>> = { en: " · Page n of N", es: " · Página n de N" };
const NOT_SET: Readonly<Record<PaperLanguage, string>> = { en: "not set", es: "no definido" };
const NOT_ASSIGNED: Readonly<Record<PaperLanguage, string>> = { en: "not assigned", es: "no asignado" };
const UNKNOWN: Readonly<Record<PaperLanguage, string>> = { en: "unknown", es: "desconocido" };

/** The template source of a payment paper in a language; the credit memo is cut at the end of Part A. */
export function paymentTemplateSource(kind: PaymentPaperKind, language: PaperLanguage): string {
  const source = (language === "es" ? DOCUMENT_TEMPLATES_ES : DOCUMENT_TEMPLATES)[kind];
  if (kind !== "credit_memo") return source;
  const cut = source.indexOf(PART_A_END);
  if (cut < 0) throw new Error(`The ${language} credit memo template has no end of Part A`);
  return source.slice(0, cut);
}

const MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** A long day in the paper's language ("June 1, 2027"; "1 de junio de 2027"); a value that is not a day prints "not set". */
export function paymentLongDay(iso: string | null | undefined, language: PaperLanguage): string {
  if (iso === null || iso === undefined) return NOT_SET[language];
  try {
    const english = formatLongDay(iso);
    if (language === "en") return english;
    const [y, m, d] = iso.split("-");
    return `${Number(d)} de ${MONTHS_ES[Number(m) - 1]} de ${y}`;
  } catch {
    return NOT_SET[language];
  }
}

const INSTALLMENT_NAME: Readonly<Record<PaperLanguage, Readonly<Record<InstallmentKind, string>>>> = {
  en: { deposit: "deposit", progress: "progress payment", final: "final payment" },
  es: { deposit: "depósito", progress: "pago de avance", final: "pago final" },
};
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** The template data every paper shares, before the fingerprint. */
function common(i: PaymentPaperInput, doc: PaymentDocument): Record<string, string | boolean> {
  const language = i.language;
  const f = i.facts ?? {};
  const text = (v: string | null | undefined): string => (v === null || v === undefined || v.trim() === "" ? NOT_SET[language] : v.normalize("NFC").trim());
  const fromDoc = (v: string): string => (v === "not set" ? NOT_SET[language] : v);
  const num = (v: number | bigint | string | null | undefined): string => (v === null || v === undefined || String(v).trim() === "" ? NOT_SET[language] : String(v));
  return {
    pending_counsel: PENDING_COUNSEL_MARK[language],
    company_display_name: text(f.companyName),
    seller_name: fromDoc(doc.contractor.legalName),
    seller_address: fromDoc(doc.contractor.address),
    company_phone: text(f.companyPhone),
    company_email: text(f.companyEmail),
    city_licence_number: fromDoc(doc.contractor.cityLicense),
    state_excise_licence_number: fromDoc(doc.contractor.exciseLicense),
    agreement_number: text(f.agreementNumber),
    job_number: num(f.jobNumber),
    customer_names: doc.customer,
    // Nothing records a customer's mailing address yet.
    customer_mailing_address: NOT_SET[language],
    rules_pack_version: f.rulesPackVersion === null || f.rulesPackVersion === undefined ? NOT_SET[language] : `v${f.rulesPackVersion}`,
    // The footer line's page tail is dropped after rendering (the PDF footer carries the page number).
    page: "n",
    pages: "N",
  };
}

const money = (c: Cents, language: PaperLanguage): string => printMoney(known(c), UNKNOWN[language]);
const moneyOrUnknown = (c: Cents | null | undefined, language: PaperLanguage): string =>
  c === null || c === undefined ? printMoney(unknown("not recorded"), UNKNOWN[language]) : money(c, language);
const signed = (c: Cents, language: PaperLanguage): string => (c > 0n ? `+${money(c, language)}` : money(c, language));

function invoiceData(i: PaymentPaperInput, d: InvoiceDocument): TemplateData {
  const language = i.language;
  const f = i.facts ?? {};
  const orders = f.acceptedChangeOrders ?? [];
  const original = f.originalPriceCents ?? null;
  // Original price plus the accepted change orders must equal the contract cents; otherwise the breakdown reads unknown.
  const reconciles = original !== null && original + orders.reduce((s, o) => s + o.cents, 0n) === d.amounts.contract;
  const credits = d.amounts.credits ?? 0n;
  const name = INSTALLMENT_NAME[language][d.installment];
  return {
    ...common(i, d),
    invoice_kind_heading: capital(name),
    invoice_number: NOT_ASSIGNED[language],
    issued_on: paymentLongDay(d.issuedOn, language),
    contract_version_number:
      f.contractVersion === null || f.contractVersion === undefined || String(f.contractVersion).trim() === "" ? NOT_SET[language] : String(f.contractVersion),
    property_address: d.property,
    installment_name: name,
    due_upon: d.dueUpon,
    original_contract_price: reconciles ? money(original, language) : UNKNOWN[language],
    change_orders: orders.map((o) => ({
      number: o.label.trim() === "" ? NOT_SET[language] : o.label.trim(),
      date: paymentLongDay(o.date ?? null, language),
      amount_signed: reconciles ? signed(o.cents, language) : UNKNOWN[language],
    })),
    contract_price_now: money(d.amounts.contract, language),
    paid_to_date: money(d.amounts.paidToDate, language),
    credits_to_date: credits > 0n ? money(credits, language) : "",
    amount_due_now: money(d.amounts.dueNow, language),
    balance_after_this: money(d.amounts.contract - d.amounts.paidToDate - credits - d.amounts.dueNow, language),
    // The taxes treatment is an unset constant (MNY-4): the template's own "not set" line.
    excise_line_set: false,
    excise_line: NOT_SET[language],
    excise_treatment: NOT_SET[language],
    lien_waiver_offered: d.lienWaiver !== "none",
    // An unknown clock still prints the sentence (open question 4).
    within_cancellation_window: f.withinCancellationWindow !== false,
  };
}

function receiptData(i: PaymentPaperInput, d: ReceiptDocument): TemplateData {
  const language = i.language;
  const f = i.facts ?? {};
  const a = d.amounts;
  const credits = a.credits ?? 0n;
  // The contract price: passed in, else exact from the ledger figures (overpaid = paid + credits - contract; remaining = contract - paid - credits).
  const contract: Cents = f.contractCents ?? (a.overpaid !== undefined ? a.paidToDate + credits - a.overpaid : a.paidToDate + credits + a.remaining);
  const payer = f.payerName === null || f.payerName === undefined || f.payerName.trim() === "" ? NOT_SET[language] : f.payerName.normalize("NFC").trim();
  return {
    ...common(i, d),
    receipt_number: NOT_ASSIGNED[language],
    invoice_number: NOT_ASSIGNED[language],
    received_on: paymentLongDay(d.receivedOn, language),
    payer_name: payer,
    property_address: d.property,
    amount_received: money(a.received, language),
    tender: d.tender ?? "",
    applied_to: capital(INSTALLMENT_NAME[language][d.installment]),
    contract_price_now: money(contract, language),
    paid_to_date: money(a.paidToDate, language),
    credits_to_date: credits > 0n ? money(credits, language) : "",
    balance_remaining: money(a.remaining, language),
    overpaid_amount: a.overpaid !== undefined && a.overpaid > 0n ? money(a.overpaid, language) : "",
    paid_in_full: a.remaining === 0n,
    // No lien waiver number is issued yet: the template's "you may ask us" branch.
    lien_waiver_number: "",
  };
}

function creditMemoData(i: PaymentPaperInput, d: CreditMemoDocument): TemplateData {
  const language = i.language;
  const f = i.facts ?? {};
  return {
    ...common(i, d),
    memo_number: NOT_ASSIGNED[language],
    issued_on: paymentLongDay(d.issuedOn, language),
    property_address: f.propertyAddress === null || f.propertyAddress === undefined || f.propertyAddress.trim() === "" ? NOT_SET[language] : f.propertyAddress.normalize("NFC").trim(),
    corrected_invoice_number_set: false,
    corrected_invoice_number: NOT_ASSIGNED[language],
    corrected_installment: INSTALLMENT_NAME[language][d.corrects.installment],
    corrected_invoice_date: paymentLongDay(d.corrects.issuedOn, language),
    credit_amount: money(d.amount, language),
    balance_before: moneyOrUnknown(f.balanceBeforeCents, language),
    balance_after: moneyOrUnknown(f.balanceAfterCents, language),
    credit_reason: d.reason,
    refund_follows: f.refundFollows === true,
  };
}

/** `| a | b |` rows become "a: b" lines (the PDF prints text lines, not columns); a header row and the separator drop. */
function tableRows(text: string): string {
  const rows = text.split("\n");
  const out: string[] = [];
  for (let n = 0; n < rows.length; n++) {
    const row = rows[n]!.trim();
    if (!row.startsWith("|")) {
      out.push(rows[n]!);
      continue;
    }
    const separator = (r: string): boolean => /^\|[\s|:-]*\|$/.test(r) && r.includes("-");
    if (separator(row) || separator(rows[n + 1]?.trim() ?? "")) continue; // the separator and the header row above it
    const cells = row.replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
    const [label = "", value = ""] = cells;
    const bold = label.startsWith("**") && value.startsWith("**");
    const l = label.replace(/\*\*/g, "");
    const v = value.replace(/\*\*/g, "");
    const line = v === "" ? l : `${l}: ${v}`;
    out.push(bold ? `**${line}**` : line);
  }
  return out.join("\n");
}

const FOOTNOTE_ES = /^Las líneas marcadas como pendientes de abogado/;

/** The printed paper as PDF lines: headings, bold and gaps from paperLines; table rows and "- " bullets laid out here. */
function lines(printed: string): AgreementLine[] {
  return paperLines(tableRows(printed)).map((l) => (FOOTNOTE_ES.test(l.text) ? { ...l, size: 8 } : l));
}

/**
 * The invoice, receipt or credit memo as one paper from the language's template. Throws only for a document that is not the
 * kind asked for; a missing fact prints "not set" and a missing amount prints "unknown".
 */
export function paymentPaper(i: PaymentPaperInput): PaymentPaper {
  const schema = { invoice: INVOICE_SCHEMA, receipt: RECEIPT_SCHEMA, credit_memo: CREDIT_MEMO_SCHEMA }[i.kind];
  if (i.document.schema !== schema) throw new TypeError(`The document is not ${i.kind} data`);
  const data: TemplateData =
    i.kind === "invoice"
      ? invoiceData(i, i.document as InvoiceDocument)
      : i.kind === "receipt"
        ? receiptData(i, i.document as ReceiptDocument)
        : creditMemoData(i, i.document as CreditMemoDocument);
  const source = paymentTemplateSource(i.kind, i.language);
  const render = (fingerprint: string): string => renderTemplate(source, { ...data, document_fingerprint: fingerprint }).trim().replace(TAIL[i.language], "");
  const made = documentFingerprint(render, i.hash);
  const ref = wordingFor(i.kind, i.language);
  const info = DOCUMENT_KINDS.find((k) => k.kind === i.kind);
  if (!info) throw new Error(`No document kind ${i.kind}.`);
  return {
    lines: lines(made.text),
    printedText: made.text,
    fingerprint: made.fingerprint,
    wording: { kind: i.kind, docId: info.docId, language: i.language, version: ref.version, fingerprint: ref.fingerprint },
  };
}
