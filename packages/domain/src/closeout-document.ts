import { type AgreementLine, FOOTNOTE, type ContractorText, type S49Block, contractorLines, contractorText } from "./agreement-document";
import { canonicalJson, fromCanonical } from "./canonical";
import { type IsoDay, isIsoDay } from "./clocks";
import { internalFigureHits } from "./internal-figure";
import { type Entered, customerLine } from "./labels";
import { NUMBER_NOT_ASSIGNED, missingS49 } from "./payment-document";
import { formatLongDay, printableText, unprintableCharacters } from "./quote-document";
import { frozenCopy } from "./quote";
import { type Squares, formatSquares } from "./units";
import type { Maybe } from "./unknown";

// The two closeout customer documents (T15; S12, S49, R8, invariants 2 and 3): the completion certificate and
// the workmanship warranty. They carry no money at all and no big integers: the three closeout flags are independent,
// and "Completion is not payment." says so on the page. Only entered values reach them. The labor-warranty years
// come from the company Settings column (S12). While that number is unset no warranty document is generated (Carson,
// 2026-11-16; A12a): buildWarranty refuses a null, and no default is ever supplied here. The workmanship and callback-duty terms and the completion terms
// are wording counsel has not approved, so each ends " - pending counsel". Nothing internal prints: a value
// holding the word "simulated" or a constant ID is refused, as the SQL backstop refuses it. The strict decoders
// read stored text back and accept only the exact canonical form this module writes.

export const COMPLETION_CERTIFICATE_SCHEMA = "rooftec.completion-certificate/1";
export const WARRANTY_SCHEMA = "rooftec.warranty/1";
export const COMPLETION_NOT_PAYMENT = "Completion is not payment.";
export const COMPLETION_TERMS = "Completion terms - pending counsel";
export const WORKMANSHIP_TERMS = "Workmanship warranty terms - pending counsel";
export const CALLBACK_TERMS = "Callback duty - pending counsel";

export interface CompletionCertificate {
  readonly schema: typeof COMPLETION_CERTIFICATE_SCHEMA;
  readonly contractor: ContractorText;
  readonly number: null;
  readonly customer: string;
  readonly property: string;
  readonly contractVersion: number;
  readonly changeOrders: readonly number[];
  readonly physicalCompletionOn: IsoDay;
  readonly scope: readonly string[];
  /** Exactly [COMPLETION_NOT_PAYMENT, COMPLETION_TERMS]. */
  readonly statements: readonly string[];
}

export interface WarrantyDocument {
  readonly schema: typeof WARRANTY_SCHEMA;
  readonly contractor: ContractorText;
  readonly number: null;
  readonly customer: string;
  readonly property: string;
  readonly laborYears: number;
  readonly startsOn: IsoDay;
  readonly product: string;
  readonly color: string;
  /** The roof's net squares as the accepted contract version's frozen snapshot has them ("25.00"), read when the document is rendered and never stored on the warranty record (QTY-4); null when any section's area is not known. */
  readonly squares: string | null;
  /** The key is absent unless a number was entered. */
  readonly registrationNumber?: string;
  /** Exactly [WORKMANSHIP_TERMS, CALLBACK_TERMS]. */
  readonly terms: readonly string[];
}

/** The S49 block is incomplete: the route answers 409 required_fields. */
export class CloseoutDocumentError extends TypeError {
  readonly code = "required_fields" as const;
  readonly missing: readonly string[];
  constructor(missing: readonly string[]) {
    super(`A closeout document needs the contractor's ${missing.join(" and ")}`);
    this.name = "CloseoutDocumentError";
    this.missing = missing;
  }
}

/** The company's labor-warranty years are not set: the warranty document is not generated and closing lists this as a reason. */
export const LABOR_YEARS_NOT_SET = "Warranty: labor years not set";

export class LaborYearsNotSetError extends Error {
  readonly code = "labor_years_not_set" as const;
  constructor() {
    super(LABOR_YEARS_NOT_SET);
    this.name = "LaborYearsNotSetError";
  }
}

// ---------- shared checks

const CONSTANT_ID = /(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]/;
const STATEMENTS: readonly string[] = [COMPLETION_NOT_PAYMENT, COMPLETION_TERMS];
const TERMS: readonly string[] = [WORKMANSHIP_TERMS, CALLBACK_TERMS];
const MAX_YEARS = 99;

/** Text that prints: a string, composed, trimmed, never empty, printable, with nothing internal in it. */
function check(name: string, value: unknown): string {
  if (typeof value !== "string") throw new RangeError(`${name} is not text`);
  if (value !== value.normalize("NFC") || value !== value.trim() || value === "") throw new RangeError(`${name} is not trimmed, composed, non-empty text`);
  if (!printableText(value)) throw new RangeError(`${name} has a character that does not print`);
  if (value.toLowerCase().includes("simulated") || CONSTANT_ID.test(value)) throw new RangeError(`${name} holds an internal word or constant ID`);
  return value;
}

/** Typed text as it prints: R8 checked, composed, trimmed. */
function typed(name: string, value: Entered<string>): string {
  return check(name, customerLine(name, value).value.normalize("NFC").trim());
}

function plain(name: string, value: string): string {
  return check(name, typeof value === "string" ? value.normalize("NFC").trim() : value);
}

function day(name: string, d: unknown): IsoDay {
  if (!isIsoDay(d)) throw new RangeError(`${name} is not a day`);
  return d;
}

function wholeInt(name: string, n: unknown): number {
  if (typeof n !== "number" || !Number.isInteger(n)) throw new RangeError(`${name} is not a whole number`);
  return n;
}

function versions(contractVersion: unknown, changeOrders: unknown): void {
  const base = wholeInt("The agreement version", contractVersion);
  if (base < 1) throw new RangeError("The agreement version is from 1");
  if (!Array.isArray(changeOrders)) throw new RangeError("Change orders are a list");
  let last = base;
  for (const v of changeOrders as unknown[]) {
    const n = wholeInt("A change-order version", v);
    if (n <= last) throw new RangeError("Change-order versions are after the agreement version and strictly increasing");
    last = n;
  }
}

function years(n: unknown): number {
  if (n === null || n === undefined) throw new LaborYearsNotSetError();
  const y = wholeInt("Labor-warranty years", n);
  if (y < 1 || y > MAX_YEARS) throw new RangeError(`Labor-warranty years are 1 to ${MAX_YEARS}`);
  return y;
}

function contractor(s49: S49Block): ContractorText {
  const missing = missingS49(s49);
  if (missing.length > 0) throw new CloseoutDocumentError(missing);
  const c = contractorText(s49);
  return {
    legalName: check("legal name", c.legalName),
    address: check("address", c.address),
    cityLicense: check("City license no.", c.cityLicense),
    exciseLicense: check("SD excise license no.", c.exciseLicense),
    ...(c.signature ? { signature: check("signature", c.signature) } : {}),
  };
}

const SQUARES_TEXT = /^(0|[1-9][0-9]*)\.[0-9]{2}$/;

/** The warranty's squares: the sum of the contract's in-scope sections when every one is known, otherwise null (unknown is not zero). */
export function warrantySquares(sections: readonly { readonly squares: Maybe<Squares> }[]): string | null {
  if (sections.length === 0) return null;
  let sum = 0n;
  for (const s of sections) {
    if (!s.squares.known) return null;
    sum += s.squares.value;
  }
  return sum > 0n ? formatSquares(sum) : null;
}

function squaresText(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== "string" || !SQUARES_TEXT.test(v)) throw new RangeError("Squares are null or a number with two decimals");
  return v;
}

function scopeNames(scope: unknown): string[] {
  if (!Array.isArray(scope)) throw new RangeError("Scope is a list of section names");
  return (scope as string[]).map((s) => plain("A scope section name", s));
}

// ---------- builders

export function buildCompletionCertificate(i: {
  readonly s49: S49Block;
  readonly customer: Entered<string>;
  readonly property: Entered<string>;
  readonly contractVersion: number;
  readonly changeOrders: readonly number[];
  readonly physicalCompletionOn: IsoDay;
  readonly scope: readonly string[];
}): CompletionCertificate {
  const c = contractor(i.s49);
  versions(i.contractVersion, i.changeOrders);
  return frozenCopy({
    schema: COMPLETION_CERTIFICATE_SCHEMA,
    contractor: c,
    number: null,
    customer: typed("customer", i.customer),
    property: typed("property", i.property),
    contractVersion: i.contractVersion,
    changeOrders: [...i.changeOrders],
    physicalCompletionOn: day("Physical completion", i.physicalCompletionOn),
    scope: scopeNames(i.scope),
    statements: [...STATEMENTS],
  });
}

export function buildWarranty(i: {
  readonly s49: S49Block;
  readonly customer: Entered<string>;
  readonly property: Entered<string>;
  readonly laborYears: number | null;
  readonly startsOn: IsoDay;
  readonly product: Entered<string>;
  readonly color: Entered<string>;
  /** From warrantySquares(), over the contract version's frozen customer sections. */
  readonly squares: string | null;
  readonly registrationNumber: Entered<string> | null;
}): WarrantyDocument {
  const c = contractor(i.s49);
  const base = {
    schema: WARRANTY_SCHEMA,
    contractor: c,
    number: null,
    customer: typed("customer", i.customer),
    property: typed("property", i.property),
    laborYears: years(i.laborYears),
    startsOn: day("The warranty start", i.startsOn),
    product: typed("product", i.product),
    color: typed("colour", i.color),
    squares: squaresText(i.squares),
    terms: [...TERMS],
  };
  return frozenCopy(i.registrationNumber === null ? base : { ...base, registrationNumber: typed("registration number", i.registrationNumber) }) as WarrantyDocument;
}

// ---------- printed lines

const heading = (text: string): AgreementLine => ({ text, size: 12, bold: true, gap: 12 });

export function completionCertificateLines(d: CompletionCertificate): readonly AgreementLine[] {
  const changed = d.changeOrders.length > 0 ? `, as changed by versions ${d.changeOrders.join(", ")}` : "";
  return [
    ...contractorLines(d.contractor),
    { text: "Certificate of completion", size: 16, bold: true, gap: 12 },
    { text: NUMBER_NOT_ASSIGNED },
    { text: `Customer: ${d.customer}` },
    { text: `Property: ${d.property}` },
    { text: `Agreement version ${d.contractVersion}${changed}` },
    { text: `Physical work completed: ${formatLongDay(d.physicalCompletionOn)}` },
    heading("Scope"),
    ...d.scope.map((s): AgreementLine => ({ text: s })),
    { text: d.statements[0] ?? COMPLETION_NOT_PAYMENT, bold: true },
    { text: d.statements[1] ?? COMPLETION_TERMS },
    { text: FOOTNOTE, size: 8, gap: 16 },
  ];
}

export function warrantyLines(d: WarrantyDocument): readonly AgreementLine[] {
  const labor = d.laborYears === 1 ? "1 year" : `${d.laborYears} years`;
  return [
    ...contractorLines(d.contractor),
    { text: "Workmanship warranty", size: 16, bold: true, gap: 12 },
    { text: NUMBER_NOT_ASSIGNED },
    { text: `Customer: ${d.customer}` },
    { text: `Property: ${d.property}` },
    { text: `Labor warranty: ${labor}` },
    { text: `Starts: ${formatLongDay(d.startsOn)}` },
    { text: `Product: ${d.product}` },
    { text: `Colour: ${d.color}` },
    { text: d.squares === null ? "Roof area: not known" : `Roof area: ${d.squares} squares` },
    ...(d.registrationNumber === undefined ? [] : [{ text: `Manufacturer registration number: ${d.registrationNumber}` }]),
    ...d.terms.map((t): AgreementLine => ({ text: t })),
    { text: FOOTNOTE, size: 8, gap: 16 },
  ];
}

/** What cannot print: characters the PDF font lacks, and anything the 018 internal_figure backstop would refuse. */
export function closeoutUnprintable(d: CompletionCertificate | WarrantyDocument): readonly string[] {
  const lines = d.schema === WARRANTY_SCHEMA ? warrantyLines(d) : completionCertificateLines(d);
  const out: string[] = [];
  for (const l of lines) for (const u of unprintableCharacters(l.text)) if (!out.includes(u)) out.push(u);
  // The 018 backstop twin over the stored text: an internal key, the word "simulated" or a constant ID.
  for (const h of internalFigureHits(canonicalJson(d))) if (!out.includes(h)) out.push(h);
  return out;
}

// ---------- canonical text and the strict decoders

export function closeoutDocumentToCanonical(d: CompletionCertificate | WarrantyDocument): string {
  if (d === null || typeof d !== "object" || (d.schema !== COMPLETION_CERTIFICATE_SCHEMA && d.schema !== WARRANTY_SCHEMA)) {
    throw new TypeError("Not a closeout document");
  }
  return canonicalJson(d);
}

function record(name: string, v: unknown, required: readonly string[], optional: readonly string[]): Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new TypeError(`${name} is not an object`);
  const r = v as Record<string, unknown>;
  for (const k of Object.keys(r)) if (!required.includes(k) && !optional.includes(k)) throw new TypeError(`${name} has an unknown key "${k}"`);
  for (const k of required) if (!Object.hasOwn(r, k)) throw new TypeError(`${name} lacks "${k}"`);
  return r;
}

/** Runs a builder-style check and reports a failure as a TypeError. */
function typedError<T>(run: () => T): T {
  try {
    return run();
  } catch (err) {
    if (err instanceof TypeError) throw err;
    throw new TypeError(err instanceof Error ? err.message : "Invalid closeout document");
  }
}

function exactList(name: string, v: unknown, want: readonly string[]): readonly string[] {
  if (!Array.isArray(v) || v.length !== want.length || v.some((x, k) => x !== want[k])) throw new TypeError(`${name} is not the fixed wording`);
  return want;
}

function decodeContractor(v: unknown): ContractorText {
  const r = record("contractor", v, ["legalName", "address", "cityLicense", "exciseLicense"], ["signature"]);
  return {
    legalName: check("legal name", r.legalName),
    address: check("address", r.address),
    cityLicense: check("City license no.", r.cityLicense),
    exciseLicense: check("SD excise license no.", r.exciseLicense),
    ...(r.signature !== undefined ? { signature: check("signature", r.signature) } : {}),
  };
}

function textList(name: string, v: unknown): string[] {
  if (!Array.isArray(v)) throw new TypeError(`${name} is not a list`);
  return (v as unknown[]).map((x) => check(name, x));
}

function head(text: string): unknown {
  const value = fromCanonical(text);
  return value;
}

function sameText(text: string, d: CompletionCertificate | WarrantyDocument): void {
  if (canonicalJson(d) !== text) throw new TypeError("The closeout document is not in canonical form");
}

export function completionCertificateFromCanonical(text: string): CompletionCertificate {
  return typedError(() => {
    const r = record("certificate", head(text), ["schema", "contractor", "number", "customer", "property", "contractVersion", "changeOrders", "physicalCompletionOn", "scope", "statements"], []);
    if (r.schema !== COMPLETION_CERTIFICATE_SCHEMA) throw new TypeError("Not a completion certificate");
    if (r.number !== null) throw new TypeError("The number is not assigned");
    versions(r.contractVersion, r.changeOrders);
    const d = frozenCopy<CompletionCertificate>({
      schema: COMPLETION_CERTIFICATE_SCHEMA,
      contractor: decodeContractor(r.contractor),
      number: null,
      customer: check("customer", r.customer),
      property: check("property", r.property),
      contractVersion: r.contractVersion as number,
      changeOrders: [...(r.changeOrders as number[])],
      physicalCompletionOn: day("Physical completion", r.physicalCompletionOn),
      scope: textList("A scope section name", r.scope),
      statements: [...exactList("statements", r.statements, STATEMENTS)],
    });
    sameText(text, d);
    return d;
  });
}

export function warrantyFromCanonical(text: string): WarrantyDocument {
  return typedError(() => {
    const r = record("warranty", head(text), ["schema", "contractor", "number", "customer", "property", "laborYears", "startsOn", "product", "color", "squares", "terms"], ["registrationNumber"]);
    if (r.schema !== WARRANTY_SCHEMA) throw new TypeError("Not a warranty");
    if (r.number !== null) throw new TypeError("The number is not assigned");
    const base = {
      schema: WARRANTY_SCHEMA,
      contractor: decodeContractor(r.contractor),
      number: null,
      customer: check("customer", r.customer),
      property: check("property", r.property),
      laborYears: years(r.laborYears),
      startsOn: day("The warranty start", r.startsOn),
      product: check("product", r.product),
      color: check("colour", r.color),
      squares: squaresText(r.squares),
      terms: [...exactList("terms", r.terms, TERMS)],
    };
    const d = frozenCopy(Object.hasOwn(r, "registrationNumber") ? { ...base, registrationNumber: check("registration number", r.registrationNumber) } : base) as WarrantyDocument;
    sameText(text, d);
    return d;
  });
}
