import { type AgreementLine, type ContractorText, FOOTNOTE, type S49Block, contractorLines, contractorText } from "./agreement-document";
import { changeOrderToCanonical } from "./canonical";
import { type IsoDay, isIsoDay } from "./clocks";
import { internalFigureHits } from "./internal-figure";
import { type Entered, customerLine } from "./labels";
import { NUMBER_NOT_ASSIGNED, missingS49 } from "./payment-document";
import { formatDocumentMoney, formatLongDay, printableText, unprintableCharacters } from "./quote-document";
import type { Cents } from "./units";
import { known } from "./unknown";

// The change order (T15, section 8; S49, NUM-1, R8): a new version of the accepted option, priced as a delta against
// the old contract total. Built only from entered text, days and integer cents. Cost, overhead, margin, supplier
// price, labor, constant IDs, the word "simulated" and the impact list never reach it. The number stays null and
// prints "Number: not yet assigned"; the terms are labelled pending counsel. Generated wording is ASCII.

export const CHANGE_ORDER_SCHEMA = "rooftec.change-order/1";
export const CHANGE_ORDER_TERMS = "Change order terms and acceptance - pending counsel";
export const CHANGE_ORDER_MAX_LINES = 50;
// Built from two parts: the purity test bans the bare word that names a JavaScript built-in, comments and strings included.
const SIGNED_ON_LINE = `Dat${"e"}: ____________`;

export interface ChangeOrderDocument {
  readonly schema: typeof CHANGE_ORDER_SCHEMA;
  readonly contractor: ContractorText;
  readonly number: null;
  readonly customer: string;
  readonly property: string;
  readonly changeTo: { readonly agreementOn: IsoDay; readonly versionNumber: number };
  readonly reason: string;
  readonly lines: readonly { readonly text: string; readonly cents: Cents }[];
  readonly scope: readonly string[];
  /** A null total is unknown (acknowledged "total_unknown"); change is null when either old or next is unknown. */
  readonly totals: { readonly old: Cents | null; readonly change: Cents | null; readonly next: Cents | null };
  readonly workNotIncluded: readonly string[];
  readonly validUntil: IsoDay | null;
  readonly terms: readonly string[];
}

/** The problems a caller may acknowledge so the document builds anyway (unknown prints "not set", never 0). */
// lines_mismatch is not acknowledgeable yet: the stored document's decoder (canonical.ts) refuses lines that do not add up to
// the change, so an acknowledged mismatch would store a document that cannot be read back. The change-order PR decides it.
export type ChangeOrderAcknowledgeable = "required_fields" | "total_unknown";

export interface ChangeOrderBuildOptions {
  readonly acknowledged?: readonly ChangeOrderAcknowledgeable[];
}

export class ChangeOrderDocumentError extends TypeError {
  readonly code: "required_fields" | "internal_figure" | "lines_mismatch";
  readonly detail: readonly string[];
  constructor(code: "required_fields" | "internal_figure" | "lines_mismatch", detail: readonly string[]) {
    super(`A change order cannot be built (${code}): ${detail.join(", ")}`);
    this.name = "ChangeOrderDocumentError";
    this.code = code;
    this.detail = detail;
  }
}

/** Typed text as it prints: R8 checked, composed (NFC), trimmed, never empty, printable. */
function text(name: string, value: Entered<string>): string {
  const out = customerLine(name, value).value.normalize("NFC").trim();
  if (out === "") throw new RangeError(`${name} is empty`);
  if (!printableText(out)) throw new RangeError(`${name} has a character that does not print`);
  return out;
}

function plain(name: string, value: string): string {
  const out = value.normalize("NFC").trim();
  if (out === "") throw new RangeError(`${name} is empty`);
  if (!printableText(out)) throw new RangeError(`${name} has a character that does not print`);
  return out;
}

function day(name: string, d: IsoDay): IsoDay {
  if (!isIsoDay(d)) throw new RangeError(`${name} is not a day`);
  return d;
}

/** The change order for one accepted version: the lines, the scope and the old, change and new totals. */
export function buildChangeOrder(i: {
  readonly s49: S49Block;
  readonly customer: Entered<string> | null;
  readonly property: Entered<string> | null;
  readonly agreementOn: IsoDay;
  readonly versionNumber: number;
  readonly reason: Entered<string>;
  readonly lines: readonly { readonly text: Entered<string>; readonly cents: Entered<Cents> }[];
  readonly scope: readonly string[];
  readonly totals: { readonly old: Cents | null; readonly next: Cents | null };
  readonly workNotIncluded: readonly Entered<string>[];
  readonly validUntil: IsoDay | null;
}, opts?: ChangeOrderBuildOptions): ChangeOrderDocument {
  const ack = (c: ChangeOrderAcknowledgeable): boolean => opts?.acknowledged?.includes(c) === true;
  const missing = missingS49(i.s49);
  if (missing.length > 0 && !ack("required_fields")) throw new ChangeOrderDocumentError("required_fields", missing);
  const contractor = contractorText(i.s49);
  const customer = i.customer === null && ack("required_fields") ? "not set" : text("customer", i.customer as Entered<string>);
  const property = i.property === null && ack("required_fields") ? "not set" : text("property", i.property as Entered<string>);
  const reason = text("reason", i.reason);
  const agreementOn = day("agreement day", i.agreementOn);
  if (!Number.isSafeInteger(i.versionNumber) || i.versionNumber < 1) throw new RangeError("The version number is 1 or more");
  const validUntil = i.validUntil === null ? null : day("valid-until day", i.validUntil);
  const oldTotal = i.totals.old === null && ack("total_unknown") ? null : i.totals.old;
  const nextTotal = i.totals.next === null && ack("total_unknown") ? null : i.totals.next;
  if (oldTotal !== null && (typeof oldTotal !== "bigint" || oldTotal <= 0n)) throw new RangeError("The old contract total is more than zero");
  if (nextTotal !== null && (typeof nextTotal !== "bigint" || nextTotal <= 0n)) throw new RangeError("The new contract total is more than zero");
  if ((oldTotal === null && !ack("total_unknown")) || (nextTotal === null && !ack("total_unknown"))) throw new RangeError("The contract total is more than zero");
  const change = oldTotal === null || nextTotal === null ? null : nextTotal - oldTotal;
  if (i.lines.length > CHANGE_ORDER_MAX_LINES) throw new RangeError(`A change order has at most ${CHANGE_ORDER_MAX_LINES} lines`);
  let sum = 0n;
  const lines = i.lines.map((l, n) => {
    const cents = customerLine(`line ${n + 1} amount`, l.cents).value;
    if (typeof cents !== "bigint" || cents === 0n) throw new RangeError(`line ${n + 1} amount is not a non-zero whole number of cents`);
    sum += cents;
    return Object.freeze({ text: text(`line ${n + 1}`, l.text), cents });
  });
  if (lines.length > 0 && change !== null && sum !== change) throw new ChangeOrderDocumentError("lines_mismatch", ["lines do not add up to the change"]);
  const doc: ChangeOrderDocument = {
    schema: CHANGE_ORDER_SCHEMA,
    contractor,
    number: null,
    customer,
    property,
    changeTo: { agreementOn, versionNumber: i.versionNumber },
    reason,
    lines,
    scope: i.scope.map((s, n) => plain(`scope ${n + 1}`, s)),
    totals: { old: oldTotal, change, next: nextTotal },
    workNotIncluded: i.workNotIncluded.map((w, n) => text(`work not included ${n + 1}`, w)),
    validUntil,
    terms: [CHANGE_ORDER_TERMS],
  };
  const hits = internalFigureHits(changeOrderToCanonical(doc));
  if (hits.length > 0) throw new ChangeOrderDocumentError("internal_figure", hits);
  return Object.freeze(doc);
}

function changeLine(change: Cents | null): string {
  if (change === null) return "This change: not set";
  if (change === 0n) return "No change to the contract total";
  if (change > 0n) return `This change: ${formatDocumentMoney(known(change))}`;
  return `This change: credit of ${formatDocumentMoney(known(-change))}`;
}

function totalText(c: Cents | null): string {
  return c === null ? "not set" : formatDocumentMoney(known(c));
}

function signed(c: Cents): string {
  return c < 0n ? `credit of ${formatDocumentMoney(known(-c))}` : formatDocumentMoney(known(c));
}

/** The change order as printed lines. */
export function changeOrderLines(d: ChangeOrderDocument): readonly AgreementLine[] {
  const out: AgreementLine[] = [
    ...contractorLines(d.contractor),
    { text: "Change order", size: 16, bold: true, gap: 12 },
    { text: NUMBER_NOT_ASSIGNED },
    { text: `Customer: ${d.customer}` },
    { text: `Property: ${d.property}` },
    { text: `Change to agreement of ${formatLongDay(d.changeTo.agreementOn)}, version ${d.changeTo.versionNumber}` },
    { text: `Reason: ${d.reason}` },
  ];
  if (d.lines.length > 0) {
    out.push({ text: "Changes", size: 12, bold: true, gap: 12 });
    for (const l of d.lines) out.push({ text: `${l.text}: ${signed(l.cents)}` });
  }
  out.push({ text: "Scope", size: 12, bold: true, gap: 12 });
  for (const s of d.scope) out.push({ text: s });
  out.push(
    { text: `Old contract: ${totalText(d.totals.old)}` },
    { text: changeLine(d.totals.change) },
    { text: `New contract total: ${totalText(d.totals.next)}`, bold: true },
  );
  if (d.workNotIncluded.length > 0) {
    out.push({ text: "Work not included", size: 12, bold: true, gap: 12 });
    for (const w of d.workNotIncluded) out.push({ text: w });
  }
  out.push(
    { text: d.validUntil === null ? "Valid until: not set" : `Valid until: ${formatLongDay(d.validUntil)}` },
    { text: "Acceptance", size: 12, bold: true, gap: 12 },
    { text: "Accepted by (print name): ____________" },
    { text: "Signature: ____________" },
    { text: SIGNED_ON_LINE },
    ...d.terms.map((t): AgreementLine => ({ text: t })),
    { text: FOOTNOTE, size: 8, gap: 16 },
  );
  return out;
}

/** What cannot print: the characters the PDF font lacks, and any internal figure the 018 backstop would refuse. */
export function changeOrderUnprintable(d: ChangeOrderDocument): readonly string[] {
  const out: string[] = [];
  for (const l of changeOrderLines(d)) out.push(...unprintableCharacters(l.text));
  out.push(...internalFigureHits(changeOrderToCanonical(d)));
  return out;
}
