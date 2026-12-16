import { type CustomerLine, type CustomerValue, type Entered, customerLine, derivedLine } from "./labels";
import type { Pitch } from "./pitch";
import { CUSTOMER_SCHEMA, type CustomerFacing, type CustomerSection } from "./quote";
import { type Cents, formatDollars, formatSquares } from "./units";
import type { Maybe } from "./unknown";

// The customer quote document (T12, C.2, S15, invariant 3). Built only from CustomerFacing and a few header
// facts, so no labor, material, unit or supplier price, D, overhead, margin, floor, excise rate, per-square
// rate, pricing mode or basis, warning or constant ID can reach it: the parameter types exclude them, every
// printed value goes through customerLine() or derivedLine(), and the document cannot be written as a literal.
// documentLines() is the exact text the PDF prints, in order. Generated wording is ASCII only; typed text is
// composed (NFC) and prints in WinAnsi Helvetica, including the curly quotes and dashes a phone types.

/** Type-only: a CustomerDocument comes from customerDocument() or the strict decoder, never a literal. */
declare const documentBrand: unique symbol;

export const DOCUMENT_SCHEMA = "rooftec.customer-quote/1";

/**
 * One roof section line. A null value is unknown: squares print "net area not known" when an area was recorded
 * but its net is unknown, and "area not measured" when none was; a null pitch prints "pitch not measured".
 */
export interface DocumentSection {
  /** "<structure>, <section>", as typed. */
  readonly name: string;
  /** "asphalt shingles", "roof system not recorded", or the recorded system. */
  readonly system: string;
  /** "25.00": net squares, from the measured roof or the measured footprint and pitch. */
  readonly squares: CustomerLine<string> | null;
  /** True when a roof or footprint area was recorded for the section, whether or not its net is known. */
  readonly areaRecorded: boolean;
  /** "6.00/12" or "6.50 to 7.50/12". */
  readonly pitch: CustomerLine<string> | null;
}

export interface CustomerDocument {
  readonly schema: typeof DOCUMENT_SCHEMA;
  readonly heading: {
    readonly company: string;
    readonly title: string;
    readonly version: string;
    readonly reference: string;
    /** "November 7, 2026": the approval day in CLK-1; null in a preview. */
    readonly dated: string | null;
    /** The property's address; null when none is recorded. */
    readonly property: string | null;
    readonly preparedFor: string | null;
  };
  readonly sections: readonly DocumentSection[];
  /** "<description>": "$X,XXX.XX". */
  readonly extras: readonly CustomerLine<string>[];
  /** `roof` prints only when there are extras; a null total prints "not set" (never $0.00). */
  readonly price: { readonly roof: CustomerLine<string> | null; readonly total: CustomerLine<string> | null };
  readonly workNotIncluded: readonly string[];
  readonly terms: readonly string[];
  readonly [documentBrand]: true;
}

/** The header facts the server supplies. No setting, cost or snapshot is among them. */
/** What the heading of a sample job's quote says (sample 2c, Carson, 2026-12-16). */
export const SAMPLE_PRICES_NOTE = "SAMPLE prices: not a real quote";

export interface DocumentContext {
  readonly companyName: Entered<string>;
  /** "<address_line>[, <unit>], <city>, <state> <postal_code>"; null when no address is recorded. */
  readonly propertyText: Entered<string> | null;
  /** The primary project contact's name, when there is one. */
  readonly preparedFor: Entered<string> | null;
  readonly versionNumber: number;
  /** A sample job (project.sample): the heading says its prices are SAMPLE prices. Absent for every real job, so a real document is unchanged. */
  readonly samplePrices?: boolean;
  /** The version's id. */
  readonly reference: string;
  /** The approval day, "YYYY-MM-DD" in CLK-1, from SQL; null in a preview. */
  readonly dated: string | null;
  /** valid_until, "YYYY-MM-DD"; null while CLK-10 is unset or before approval. */
  readonly validUntil: string | null;
  /**
   * The version's frozen price-hold days (CLK-10), for a preview before approval: the terms then say how long the
   * price holds from approval, rather than "pending" (review F24). Absent or null while CLK-10 is unset.
   */
  readonly holdDays?: number | null;
}

/** The same shape as the server's PdfLine. */
export interface DocumentLine {
  readonly text: string;
  readonly size?: number;
  readonly bold?: boolean;
  readonly gap?: number;
}

const group = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** "$9,250.00". Unknown prints "not set"; a known amount of zero or less is refused, so 0.00 never prints. */
export function formatDocumentMoney(m: Maybe<Cents>): string {
  if (!m.known) return "not set";
  if (m.value <= 0n) throw new RangeError("A customer document never prints an amount of zero or less");
  const [whole = "", cents = ""] = formatDollars(m.value).split(".");
  return `$${group(whole)}.${cents}`;
}

const MONTHS: Readonly<Record<string, readonly [string, bigint]>> = {
  "01": ["January", 31n],
  "02": ["February", 29n],
  "03": ["March", 31n],
  "04": ["April", 30n],
  "05": ["May", 31n],
  "06": ["June", 30n],
  "07": ["July", 31n],
  "08": ["August", 31n],
  "09": ["September", 30n],
  "10": ["October", 31n],
  "11": ["November", 30n],
  "12": ["December", 31n],
};

/** "2026-11-07" becomes "November 7, 2026", from a fixed month list: no clock and no locale. */
export function formatLongDay(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const month = match === null ? undefined : MONTHS[match[2] ?? ""];
  if (match === null || month === undefined) throw new RangeError(`Not a day: "${iso}"`);
  const year = BigInt(match[1] ?? "0");
  const day = BigInt(match[3] ?? "0");
  const leap = year % 4n === 0n && (year % 100n !== 0n || year % 400n === 0n);
  const last = match[2] === "02" && !leap ? 28n : month[1];
  if (day < 1n || day > last) throw new RangeError(`Not a day: "${iso}"`);
  return `${month[0]} ${day.toString()}, ${match[1]}`;
}

const SYSTEM_TEXT: Readonly<Record<string, string>> = {
  asphalt_shingle: "asphalt shingles",
  low_slope: "low-slope roof",
  metal: "metal roof",
  other: "other roof system",
};

function pitchText(p: Pitch): string | null {
  if (p.kind === "exact") return `${p.rise}/12`;
  if (p.kind === "range") return `${p.low} to ${p.high}/12`;
  return null;
}

/** Typed text as it prints: composed (NFC), so a decomposed accent prints as one WinAnsi character. */
const nfc = (text: string): string => text.normalize("NFC");

function sectionLine(sec: CustomerSection): DocumentSection {
  const inputs: CustomerValue<unknown>[] = [];
  for (const v of [sec.roof, sec.plan, sec.pitch]) if (v !== null) inputs.push(v);
  const pitch = sec.pitch === null ? null : pitchText(customerLine("pitch", sec.pitch).value);
  return {
    name: nfc(`${sec.structureName}, ${sec.name}`),
    system: sec.system === null ? "roof system not recorded" : (SYSTEM_TEXT[sec.system] ?? "other roof system"),
    squares: sec.squares.known ? derivedLine("squares", formatSquares(sec.squares.value), inputs) : null,
    areaRecorded: sec.roof !== null || sec.plan !== null,
    pitch: sec.pitch === null || pitch === null ? null : derivedLine("pitch", pitch, [sec.pitch]),
  };
}

/** The quote's tax term; the contract restates it (review F7), so the customer reads the same words on both. */
export const TAXES_TERM = "Taxes and the contractor's excise: pending CPA review";

const PENDING_TERMS = [
  "Material price changes: pending counsel review",
  "Hidden conditions (for example, deck sheets): unit prices and limit pending",
  TAXES_TERM,
] as const;

/**
 * The price-hold term: the day once approval sets it; before approval, the frozen hold days when CLK-10 is set;
 * otherwise pending. An approved document always has its day, or pending with CLK-10 unset.
 */
function validUntilTerm(ctx: DocumentContext): string {
  if (ctx.validUntil !== null) return `Price valid until: ${formatLongDay(ctx.validUntil)}`;
  const days = ctx.holdDays ?? null;
  if (ctx.dated === null && days !== null) {
    if (!Number.isSafeInteger(days) || days < 1) throw new RangeError("Price-hold days are a whole number from 1");
    return `Price valid until: ${days.toString()} ${days === 1 ? "day" : "days"} after the quote is approved`;
  }
  return "Price valid until: not yet set (price-hold days pending)";
}

/**
 * The customer document for a version. Only CustomerFacing and the header facts go in; every printed value
 * is measured or entered, or derived from such values. Unknown values stay unknown ("not set").
 */
export function customerDocument(customer: CustomerFacing, ctx: DocumentContext): CustomerDocument {
  if (customer.schema !== CUSTOMER_SCHEMA) throw new TypeError(`Not a customer view: ${String(customer.schema)}`);
  if (!Number.isSafeInteger(ctx.versionNumber) || ctx.versionNumber < 1) throw new RangeError("A version number is a whole number from 1");
  const from: CustomerValue<unknown>[] = [...customer.priceFrom, ...customer.extras.map((e) => e.amount)];
  // The customer view holds a price above zero or "not set"; a known zero or less is refused here, never printed.
  const money = (name: string, m: Maybe<Cents>): CustomerLine<string> | null => (m.known ? derivedLine(name, formatDocumentMoney(m), from) : null);
  const doc: Omit<CustomerDocument, typeof documentBrand> = {
    schema: DOCUMENT_SCHEMA,
    heading: {
      company: nfc(customerLine("company", ctx.companyName).value),
      title: ctx.samplePrices === true ? `Roof replacement quote (${SAMPLE_PRICES_NOTE})` : "Roof replacement quote",
      version: ctx.versionNumber.toString(),
      reference: ctx.reference,
      dated: ctx.dated === null ? null : formatLongDay(ctx.dated),
      property: ctx.propertyText === null ? null : nfc(customerLine("property", ctx.propertyText).value),
      preparedFor: ctx.preparedFor === null ? null : nfc(customerLine("prepared for", ctx.preparedFor).value),
    },
    sections: customer.sections.map(sectionLine),
    extras: customer.extras.map((e) =>
      derivedLine(nfc(customerLine("extra", e.description).value), formatDocumentMoney({ known: true, value: customerLine("extra", e.amount).value }), [e.description, e.amount]),
    ),
    price: { roof: customer.extras.length > 0 ? money("Roof replacement", customer.base) : null, total: money("Total", customer.total) },
    workNotIncluded: [
      ...customer.excluded.map((e) => nfc(`${e.name}: ${e.reason}`)),
      ...customer.workNotIncluded.map((w) => nfc(customerLine("work not included", w).value)),
    ],
    terms: [validUntilTerm(ctx), ...PENDING_TERMS],
  };
  return doc as CustomerDocument;
}

const HEADING_GAP = 12;

/** The exact lines the customer PDF prints, in order (plan section 4). */
export function documentLines(doc: CustomerDocument): readonly DocumentLine[] {
  const h = doc.heading;
  const heading = (text: string): DocumentLine => ({ text, size: 12, bold: true, gap: HEADING_GAP });
  const lines: DocumentLine[] = [
    { text: h.company, size: 16, bold: true },
    { text: h.title, size: 14, bold: true },
    { text: `Version ${h.version} - reference ${h.reference}` },
    { text: `Dated: ${h.dated ?? "set when the quote is approved"}` },
    { text: `Property: ${h.property ?? "address not recorded"}` },
  ];
  if (h.preparedFor !== null) lines.push({ text: `Prepared for: ${h.preparedFor}` });

  lines.push(heading("Roof sections"));
  for (const s of doc.sections) {
    const area = s.squares !== null ? `${s.squares.value} squares` : s.areaRecorded ? "net area not known" : "area not measured";
    const pitch = s.pitch === null ? "pitch not measured" : `pitch ${s.pitch.value}`;
    lines.push({ text: `${s.name}: ${s.system}, ${area}, ${pitch}` });
  }
  if (doc.sections.length === 0) lines.push({ text: "None listed." });

  lines.push(heading("Price"));
  if (doc.extras.length > 0) {
    lines.push({ text: `Roof replacement: ${doc.price.roof?.value ?? "not set"}` });
    for (const e of doc.extras) lines.push({ text: `${e.name}: ${e.value}` });
  }
  lines.push({ text: `Total: ${doc.price.total?.value ?? "not set"}`, size: 11, bold: true });

  lines.push(heading("Work not included"));
  for (const w of doc.workNotIncluded) lines.push({ text: w });
  if (doc.workNotIncluded.length === 0) lines.push({ text: "None listed." });

  lines.push(heading("Terms"));
  for (const t of doc.terms) lines.push({ text: t });
  lines.push({ text: "Lines marked pending are not yet reviewed and are not final terms.", size: 8, gap: 16 });
  return lines;
}

/**
 * The characters WinAnsi Helvetica prints beyond Latin-1, by code point, with their byte (0x80 to 0x9F): among
 * them the curly quotes, dashes, bullet and ellipsis a phone keyboard types. server/pdf.ts encodes with the same
 * table (a test holds the two equal).
 */
export const WINANSI_EXTRA: ReadonlyMap<number, number> = new Map([
  [0x20ac, 0x80],
  [0x201a, 0x82],
  [0x0192, 0x83],
  [0x201e, 0x84],
  [0x2026, 0x85],
  [0x2020, 0x86],
  [0x2021, 0x87],
  [0x02c6, 0x88],
  [0x2030, 0x89],
  [0x0160, 0x8a],
  [0x2039, 0x8b],
  [0x0152, 0x8c],
  [0x017d, 0x8e],
  [0x2018, 0x91],
  [0x2019, 0x92],
  [0x201c, 0x93],
  [0x201d, 0x94],
  [0x2022, 0x95],
  [0x2013, 0x96],
  [0x2014, 0x97],
  [0x02dc, 0x98],
  [0x2122, 0x99],
  [0x0161, 0x9a],
  [0x203a, 0x9b],
  [0x0153, 0x9c],
  [0x017e, 0x9e],
  [0x0178, 0x9f],
]);

/** True when every character prints in the PDF's WinAnsi Helvetica: code points 32 to 126, 160 to 255, and WINANSI_EXTRA. */
export function printableText(text: string): boolean {
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (!((c >= 32 && c <= 126) || (c >= 160 && c <= 255) || WINANSI_EXTRA.has(c))) return false;
  }
  return true;
}

/**
 * The characters in `text` the PDF cannot print, each once, in order: `"→" (U+2192)`, or the code alone for
 * a control character, a combining mark or a separator, which would not show in quotes.
 */
export function unprintableCharacters(text: string): string[] {
  const out: string[] = [];
  for (const ch of text) {
    if (printableText(ch)) continue;
    const code = `U+${(ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
    const shown = /[\p{C}\p{M}\p{Z}]/u.test(ch) ? code : `"${ch}" (${code})`;
    if (!out.includes(shown)) out.push(shown);
  }
  return out;
}

/** Each string field holding text the PDF cannot print, with its path such as "sections[0].name". */
function unprintableFields(doc: CustomerDocument): { readonly path: string; readonly text: string }[] {
  const out: { path: string; text: string }[] = [];
  const walk = (v: unknown, path: string): void => {
    if (typeof v === "string") {
      if (!printableText(v)) out.push({ path, text: v });
    } else if (Array.isArray(v)) v.forEach((x: unknown, i) => walk(x, `${path}[${i}]`));
    else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, path === "" ? k : `${path}.${k}`);
  };
  walk(doc, "");
  return out;
}

/** The fields holding text the PDF cannot print, as paths such as "sections[0].name"; empty when all print. */
export function unprintable(doc: CustomerDocument): string[] {
  return unprintableFields(doc).map((f) => f.path);
}

const HEADING_RECORD: Readonly<Record<string, string>> = {
  "heading.company": "The company name holds {chars}: correct it in the company record, then approve again.",
  "heading.property": "The property address holds {chars}: correct it on the property, then approve again.",
  "heading.preparedFor": "The primary contact's name holds {chars}: correct it in the contact record, then approve again.",
};

/**
 * What to correct, and where, for each field the PDF cannot print: one sentence per field, naming the
 * characters. The heading is read from its records at approval, so correcting the record and approving again
 * is enough; section names and every other line are frozen with the version, so they need a new version.
 */
export function unprintableAdvice(doc: CustomerDocument): string[] {
  return unprintableFields(doc).map(({ path, text }) => {
    const chars = unprintableCharacters(text).join(", ");
    const heading = HEADING_RECORD[path];
    if (heading !== undefined) return heading.replace("{chars}", chars);
    const at = /^(sections|extras|workNotIncluded)\[(\d+)\]/.exec(path);
    const n = at === null ? "" : (BigInt(at[2] ?? "0") + 1n).toString();
    if (at?.[1] === "sections") {
      const shown = [...text].map((ch) => (printableText(ch) ? ch : "?")).join("");
      return `Roof section ${n} ("${shown}") holds ${chars}: correct the structure or section name on Measurements, then prepare a new version.`;
    }
    if (at?.[1] === "extras") return `Extra line ${n} holds ${chars}: prepare a new version with it retyped.`;
    if (at?.[1] === "workNotIncluded") {
      return `Work-not-included line ${n} holds ${chars}: correct the excluded section on Measurements or retype the line, then prepare a new version.`;
    }
    return `${path} holds ${chars}: prepare a new version.`;
  });
}
