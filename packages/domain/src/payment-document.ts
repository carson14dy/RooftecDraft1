import { type AgreementLine, type ContractorText, FOOTNOTE, PENDING_COUNSEL, type S49Block, contractorLines, contractorText } from "./agreement-document";
import { type IsoDay, isIsoDay } from "./clocks";
import { type Entered, customerLine } from "./labels";
import type { InstallmentKind } from "./payments";
import { TAXES_TERM, formatDocumentMoney, formatLongDay, printableText } from "./quote-document";
import type { Cents } from "./units";
import { known } from "./unknown";

// The payment documents (T14; P4, P18, S49, S39, R8, C.2): the invoice, the receipt and the credit memo. Built only
// from entered text, days and integer cents the server reads from SQL. No cost, margin, reference, pending or
// simulated row, staff name, constant ID or capability mode can reach them. The number stays null while NUM-1 is
// unset and prints "Number: not yet assigned". The lien waiver wording is not written: it is labelled pending
// counsel. An invoice or receipt is never proof of settlement. Generated wording is ASCII.

export const INVOICE_SCHEMA = "rooftec.invoice/1";
export const RECEIPT_SCHEMA = "rooftec.receipt/1";
export const CREDIT_MEMO_SCHEMA = "rooftec.credit-memo/1";

export type LienWaiverPoint = "none" | "progress" | "final";

export const LIEN_WAIVER_LINE = `Lien waiver: to be attached - ${PENDING_COUNSEL}`;
export const NUMBER_NOT_ASSIGNED = "Number: not yet assigned";

export interface InvoiceDocument {
  readonly schema: typeof INVOICE_SCHEMA;
  readonly contractor: ContractorText;
  readonly number: null;
  readonly issuedOn: IsoDay;
  readonly customer: string;
  readonly property: string;
  readonly installment: InstallmentKind;
  readonly dueUpon: string;
  readonly lienWaiver: LienWaiverPoint;
  readonly amounts: { readonly contract: Cents; readonly paidToDate: Cents; readonly dueNow: Cents; readonly credits?: Cents };
  readonly terms: readonly string[];
}

export interface ReceiptDocument {
  readonly schema: typeof RECEIPT_SCHEMA;
  readonly contractor: ContractorText;
  readonly number: null;
  readonly receivedOn: IsoDay;
  readonly customer: string;
  readonly property: string;
  readonly installment: InstallmentKind;
  readonly tender: string | null;
  readonly amounts: {
    readonly received: Cents;
    readonly paidToDate: Cents;
    readonly remaining: Cents;
    readonly credits?: Cents;
    readonly overpaid?: Cents;
  };
}

export interface CreditMemoDocument {
  readonly schema: typeof CREDIT_MEMO_SCHEMA;
  readonly contractor: ContractorText;
  readonly number: null;
  readonly issuedOn: IsoDay;
  readonly customer: string;
  readonly corrects: { readonly issuedOn: IsoDay; readonly installment: InstallmentKind };
  readonly amount: Cents;
  readonly reason: string;
}

export type PaymentDocument = InvoiceDocument | ReceiptDocument | CreditMemoDocument;

/** The S49 block is incomplete: the route answers 409 required_fields. */
export class PaymentDocumentError extends TypeError {
  readonly code = "required_fields" as const;
  readonly missing: readonly string[];
  constructor(missing: readonly string[]) {
    super(`A payment document needs the contractor's ${missing.join(" and ")}`);
    this.name = "PaymentDocumentError";
    this.missing = missing;
  }
}

const INSTALLMENT_TEXT: Readonly<Record<InstallmentKind, string>> = {
  deposit: "Deposit",
  progress: "Progress payment",
  final: "Final payment",
};

const blank = (v: Entered<string> | null): boolean => v === null || typeof v.value !== "string" || v.value.trim() === "";

/** The S49 fields a payment document cannot print without. */
export function missingS49(s49: S49Block): readonly ("legal name" | "address")[] {
  const out: ("legal name" | "address")[] = [];
  if (blank(s49.legalName)) out.push("legal name");
  if (blank(s49.address)) out.push("address");
  return out;
}

/** The problems a caller may acknowledge so the document builds anyway: missing contractor, customer or property values print "not set". */
export type PaymentAcknowledgeable = "required_fields";

export interface PaymentBuildOptions {
  readonly acknowledged?: readonly PaymentAcknowledgeable[];
}

const acked = (o: PaymentBuildOptions | undefined): boolean => o?.acknowledged?.includes("required_fields") === true;

/** Typed text, or "not set" when the value is absent and the caller acknowledged it. */
/** Typed text, or "not set" when it is missing (null or blank) and the caller acknowledged required_fields. */
export function textOrNotSet(name: string, value: Entered<string> | null, ok: boolean): string {
  const blank = value === null || (typeof value.value === "string" && value.value.trim() === "");
  return blank && ok ? "not set" : text(name, value as Entered<string>);
}

function requireS49(s49: S49Block, ok = false): ContractorText {
  const missing = missingS49(s49);
  if (missing.length > 0 && !ok) throw new PaymentDocumentError(missing);
  return contractorText(s49);
}

/** Typed text as it prints: R8 checked, composed (NFC), trimmed, never empty, printable. */
function text(name: string, value: Entered<string>): string {
  const out = customerLine(name, value).value.normalize("NFC").trim();
  if (out === "") throw new RangeError(`${name} is empty`);
  if (!printableText(out)) throw new RangeError(`${name} has a character that does not print`);
  return out;
}

function day(name: string, d: IsoDay): IsoDay {
  if (!isIsoDay(d)) throw new RangeError(`${name} is not a day`);
  return d;
}

function installment(k: InstallmentKind): InstallmentKind {
  if (typeof k !== "string" || !Object.hasOwn(INSTALLMENT_TEXT, k)) throw new RangeError("Unknown installment kind");
  return k;
}

/** A balance: zero prints "$0.00" (formatDocumentMoney refuses zero); a negative balance is refused. */
export function formatDocumentBalance(c: Cents): string {
  if (typeof c !== "bigint" || c < 0n) throw new RangeError("A balance is zero or more");
  if (c === 0n) return "$0.00";
  return formatDocumentMoney(known(c));
}

function lienAllowed(k: InstallmentKind, w: LienWaiverPoint): boolean {
  if (w === "none") return true;
  return (k === "progress" && w === "progress") || (k === "final" && w === "final");
}

/** An invoice for one installment (P4): contract total, paid to date and due now; the lien waiver line on progress and final only. */
export function buildInvoice(i: {
  readonly s49: S49Block;
  readonly customer: Entered<string> | null;
  readonly property: Entered<string> | null;
  readonly issuedDay: IsoDay;
  readonly installment: InstallmentKind;
  readonly dueUpon: Entered<string>;
  readonly contract: Cents;
  readonly paidToDate: Cents;
  readonly dueNow: Cents;
  readonly credits?: Cents;
  readonly lienWaiver: LienWaiverPoint;
}, opts?: PaymentBuildOptions): InvoiceDocument {
  const ok = acked(opts);
  const contractor = requireS49(i.s49, ok);
  const customer = textOrNotSet("customer", i.customer, ok);
  const property = textOrNotSet("property", i.property, ok);
  const dueUpon = text("due upon", i.dueUpon);
  const issuedOn = day("issued day", i.issuedDay);
  const kind = installment(i.installment);
  if (i.contract <= 0n) throw new RangeError("The contract total is more than zero");
  if (i.paidToDate < 0n) throw new RangeError("Paid to date is zero or more");
  if (i.dueNow <= 0n) throw new RangeError("The amount due now is more than zero");
  const credits = i.credits ?? 0n;
  if (credits < 0n) throw new RangeError("Credits are zero or more");
  if (i.paidToDate + credits + i.dueNow > i.contract) throw new RangeError("Paid to date, credits and due now are more than the contract total");
  if (!lienAllowed(kind, i.lienWaiver)) throw new RangeError("That lien waiver point does not fit this installment");
  return {
    schema: INVOICE_SCHEMA,
    contractor,
    number: null,
    issuedOn,
    customer,
    property,
    installment: kind,
    dueUpon,
    lienWaiver: i.lienWaiver,
    amounts: { contract: i.contract, paidToDate: i.paidToDate, dueNow: i.dueNow, ...(credits > 0n ? { credits } : {}) },
    terms: i.lienWaiver === "none" ? [TAXES_TERM] : [TAXES_TERM, LIEN_WAIVER_LINE],
  };
}

/** A receipt for one manual settled payment: amount, day, tender as entered, paid to date and remaining. No reference prints. */
export function buildReceipt(i: {
  readonly s49: S49Block;
  readonly customer: Entered<string> | null;
  readonly property: Entered<string> | null;
  readonly payment: {
    readonly amount: Cents;
    readonly receivedOn: IsoDay;
    readonly tender: Entered<string> | null;
    readonly installment: InstallmentKind;
  };
  readonly paidToDate: Cents;
  readonly remaining: Cents;
  readonly credits?: Cents;
  readonly overpaid?: Cents;
}, opts?: PaymentBuildOptions): ReceiptDocument {
  const ok = acked(opts);
  const contractor = requireS49(i.s49, ok);
  const customer = textOrNotSet("customer", i.customer, ok);
  const property = textOrNotSet("property", i.property, ok);
  const tender = i.payment.tender === null ? null : text("tender", i.payment.tender);
  const receivedOn = day("received day", i.payment.receivedOn);
  const kind = installment(i.payment.installment);
  if (i.payment.amount <= 0n) throw new RangeError("The amount received is more than zero");
  if (i.paidToDate < i.payment.amount) throw new RangeError("Paid to date is at least the amount received");
  if (i.remaining < 0n) throw new RangeError("The remaining balance is zero or more");
  const credits = i.credits ?? 0n;
  const overpaid = i.overpaid ?? 0n;
  if (credits < 0n) throw new RangeError("Credits are zero or more");
  if (overpaid < 0n) throw new RangeError("The overpaid amount is zero or more");
  if (i.remaining > 0n && overpaid > 0n) throw new RangeError("A balance remaining and an overpayment cannot both be shown");
  return {
    schema: RECEIPT_SCHEMA,
    contractor,
    number: null,
    receivedOn,
    customer,
    property,
    installment: kind,
    tender,
    amounts: {
      received: i.payment.amount,
      paidToDate: i.paidToDate,
      remaining: i.remaining,
      ...(credits > 0n ? { credits } : {}),
      ...(overpaid > 0n ? { overpaid } : {}),
    },
  };
}

/** A credit memo (P18): the invoice it corrects (by issue day and installment), the amount and the reason. */
export function buildCreditMemo(i: {
  readonly s49: S49Block;
  readonly customer: Entered<string> | null;
  readonly issuedDay: IsoDay;
  readonly invoiceRef: { readonly issuedOn: IsoDay; readonly installment: InstallmentKind };
  readonly amount: Cents;
  readonly reason: Entered<string>;
}, opts?: PaymentBuildOptions): CreditMemoDocument {
  const ok = acked(opts);
  const contractor = requireS49(i.s49, ok);
  const customer = textOrNotSet("customer", i.customer, ok);
  const reason = text("reason", i.reason);
  const issuedOn = day("issued day", i.issuedDay);
  const refDay = day("invoice issue day", i.invoiceRef.issuedOn);
  const kind = installment(i.invoiceRef.installment);
  if (i.amount <= 0n) throw new RangeError("The credit amount is more than zero");
  return {
    schema: CREDIT_MEMO_SCHEMA,
    contractor,
    number: null,
    issuedOn,
    customer,
    corrects: { issuedOn: refDay, installment: kind },
    amount: i.amount,
    reason,
  };
}

function creditsLine(c: Cents | undefined): readonly AgreementLine[] {
  return c !== undefined && c > 0n ? [{ text: `Credits applied: ${formatDocumentMoney(known(c))}` }] : [];
}

/** The invoice as printed lines. */
export function invoiceLines(d: InvoiceDocument): readonly AgreementLine[] {
  const lines: AgreementLine[] = [
    ...contractorLines(d.contractor),
    { text: "Invoice", size: 16, bold: true, gap: 12 },
    { text: NUMBER_NOT_ASSIGNED },
    { text: `Issued: ${formatLongDay(d.issuedOn)}` },
    { text: `Customer: ${d.customer}` },
    { text: `Property: ${d.property}` },
    { text: `Installment: ${INSTALLMENT_TEXT[d.installment]}, due upon ${d.dueUpon}` },
    { text: `Contract total: ${formatDocumentMoney(known(d.amounts.contract))}` },
    { text: `Paid to date: ${formatDocumentBalance(d.amounts.paidToDate)}` },
    ...creditsLine(d.amounts.credits),
    { text: `Due now: ${formatDocumentMoney(known(d.amounts.dueNow))}`, size: 11, bold: true },
    { text: "Terms", size: 12, bold: true, gap: 12 },
    ...d.terms.map((t): AgreementLine => ({ text: t })),
  ];
  if (d.terms.some((t) => t.includes(PENDING_COUNSEL))) lines.push({ text: FOOTNOTE, size: 8, gap: 16 });
  return lines;
}

/** The receipt as printed lines. */
export function receiptLines(d: ReceiptDocument): readonly AgreementLine[] {
  const lines: AgreementLine[] = [
    ...contractorLines(d.contractor),
    { text: "Payment receipt", size: 16, bold: true, gap: 12 },
    { text: NUMBER_NOT_ASSIGNED },
    { text: `Received: ${formatLongDay(d.receivedOn)}` },
    { text: `Customer: ${d.customer}` },
    { text: `Property: ${d.property}` },
    { text: `Amount received: ${formatDocumentMoney(known(d.amounts.received))}`, bold: true },
  ];
  if (d.tender !== null) lines.push({ text: `Tender: ${d.tender}` });
  lines.push(
    { text: `Applied to: ${INSTALLMENT_TEXT[d.installment]}` },
    { text: `Paid to date: ${formatDocumentBalance(d.amounts.paidToDate)}` },
    ...creditsLine(d.amounts.credits),
    { text: `Remaining: ${formatDocumentBalance(d.amounts.remaining)}` },
  );
  if (d.amounts.overpaid !== undefined) lines.push({ text: `Paid over the contract total: ${formatDocumentMoney(known(d.amounts.overpaid))}` });
  return lines;
}

/** The credit memo as printed lines. */
export function creditMemoLines(d: CreditMemoDocument): readonly AgreementLine[] {
  return [
    ...contractorLines(d.contractor),
    { text: "Credit memo", size: 16, bold: true, gap: 12 },
    { text: NUMBER_NOT_ASSIGNED },
    { text: `Issued: ${formatLongDay(d.issuedOn)}` },
    { text: `Customer: ${d.customer}` },
    { text: `Corrects: the ${INSTALLMENT_TEXT[d.corrects.installment]} invoice issued ${formatLongDay(d.corrects.issuedOn)}` },
    { text: `Credit: ${formatDocumentMoney(known(d.amount))}`, bold: true },
    { text: "This credit lowers the balance owed." },
    { text: `Reason: ${d.reason}` },
  ];
}

/** Any payment document as printed lines, by its schema tag. */
export function paymentDocumentLines(d: PaymentDocument): readonly AgreementLine[] {
  switch (d.schema) {
    case INVOICE_SCHEMA:
      return invoiceLines(d);
    case RECEIPT_SCHEMA:
      return receiptLines(d);
    case CREDIT_MEMO_SCHEMA:
      return creditMemoLines(d);
    default:
      throw new TypeError(`Not a payment document: ${String((d as { schema?: unknown }).schema)}`);
  }
}
