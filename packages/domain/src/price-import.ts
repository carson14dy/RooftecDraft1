import type { Cents } from "./units";
import { type Maybe, known, unknown } from "./unknown";

// The price import's parser (A43; plan 1.4c parts 5, 10 and 11). Pure: it reads CSV text and returns a preview, and
// it touches no database, file, clock or role table. The route compares this preview with what it saves, so the
// same text always gives an identical preview (no clock, no randomness, no map-order dependence).
//
// The fixed column list (plan A43, "The import file's columns"): the recipe line, the supplier's display name, the
// product's display name, the unit, the price, the price basis, the coverage (for matching only), the day observed,
// the source and the source's product id. Header names are matched lower-cased with spaces as underscores:
//   line, supplier, product, unit, price, price_basis, coverage, observed_on, source, source_product_id
// Any other column is a private column. It is listed by its position only (a header may itself hold a real store or
// product name) as "private column, not imported", and nothing from it, header or cell, reaches the output.
//
// A refused or unreadable row never echoes a cell: its reason is fixed text.

export const PRICE_IMPORT_COLUMNS = [
  "line",
  "supplier",
  "product",
  "unit",
  "price",
  "price_basis",
  "coverage",
  "observed_on",
  "source",
  "source_product_id",
] as const;
export type PriceImportColumn = (typeof PRICE_IMPORT_COLUMNS)[number];

/** The fourth price source (1.4c, part 11). Every saved row carries it, whatever the source cell says. */
export const STORE_WEB_LISTING_SOURCE = "store web listing";
export const PRIVATE_COLUMN_NOTE = "private column, not imported";

/** Lines no import changes for any caller: LAB-2 and LAB-4 (the pitch step and bound) and coverage (MAT-2). */
export const IMPORT_NEVER_LINES: readonly string[] = ["LAB-2", "LAB-4", "MAT-2", "COVERAGE"];

export interface PriceImportRow {
  readonly rowNumber: number;
  /** The recipe line key, upper-cased as read. */
  readonly line: string;
  readonly supplier: string;
  readonly product: string;
  readonly unit: string;
  /** Exact cents, or unknown when the price cell is empty. Never 0 for an empty cell. */
  readonly price: Maybe<Cents>;
  readonly priceBasis: string;
  /** Kept as read, for matching only; never a value to save. */
  readonly coverage: string;
  /** YYYY-MM-DD, or null when the price is unknown and no day was given. */
  readonly observedOn: string | null;
  readonly source: typeof STORE_WEB_LISTING_SOURCE;
  readonly sourceProductId: string;
  /** Text cells that start like a formula: kept as text, never evaluated. */
  readonly formulaTextCells: readonly PriceImportColumn[];
}

export interface PriceImportRowIssue {
  readonly rowNumber: number;
  readonly reason: string;
}

export interface PriceImportPreview {
  /** Set when the file cannot be read as a price file at all; the lists below are then empty. */
  readonly fileError: string | null;
  /** Data rows read, blank rows not counted. */
  readonly rowCount: number;
  readonly rows: readonly PriceImportRow[];
  readonly refused: readonly PriceImportRowIssue[];
  readonly skipped: readonly PriceImportRowIssue[];
  /** Position (1-based) of each column not on the fixed list, with the fixed note. */
  readonly privateColumns: readonly { readonly column: number; readonly note: typeof PRIVATE_COLUMN_NOTE }[];
}

export interface PriceImportScope {
  /** The line keys the caller's role may change (a hidden price is not in it). The parser decides nothing else about roles. */
  readonly allowedLines: Iterable<string>;
}

const FORMULA_START = /^[=+\-@\t\r]/;
const startsLikeFormula = (raw: string): boolean => FORMULA_START.test(raw) || FORMULA_START.test(raw.trimStart());

/** Splits CSV text into records of cells. Handles quotes, doubled quotes, embedded commas and newlines, a BOM. */
export function parseCsv(input: string): { readonly records: string[][]; readonly unterminatedQuote: boolean } {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const records: string[][] = [];
  let record: string[] = [];
  let cell = "";
  let inQuotes = false;
  let cellStarted = false;
  const endCell = (): void => {
    record.push(cell);
    cell = "";
    cellStarted = false;
  };
  const endRecord = (): void => {
    endCell();
    records.push(record);
    record = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else inQuotes = false;
      } else cell += c;
    } else if (c === '"' && !cellStarted) {
      inQuotes = true;
      cellStarted = true;
    } else if (c === ",") endCell();
    else if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      endRecord();
    } else {
      cell += c;
      cellStarted = true;
    }
  }
  if (inQuotes || cellStarted || cell !== "" || record.length > 0) endRecord();
  return { records, unterminatedQuote: inQuotes };
}

/** Dollars as text to exact cents: "12", "12.5", "12.50", "$12.50". Anything else is not a price. */
function parsePriceCents(raw: string): Cents | null {
  const m = /^\$?(\d{1,9})(?:\.(\d{1,2}))?$/.exec(raw);
  if (m === null) return null;
  return BigInt(m[1]!) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0");
}

function validDay(raw: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

const normHeader = (h: string): string => h.trim().toLowerCase().replace(/[\s]+/g, "_");
const isNeverLine = (line: string): boolean => IMPORT_NEVER_LINES.includes(line) || /(^|[_\s-])COVERAGE$/.test(line);

const EMPTY: Omit<PriceImportPreview, "fileError"> = { rowCount: 0, rows: [], refused: [], skipped: [], privateColumns: [] };
const fileError = (message: string): PriceImportPreview => ({ fileError: message, ...EMPTY });

/**
 * Reads a price file. Row numbers count records, the header being row 1. A row is, in order: skipped as
 * unreadable (wrong cell count, formula-like or malformed price, bad day, bad source, duplicate), refused (a line
 * no import may change, then a line outside `scope.allowedLines`), or a row to save. Unreadable rows never stop the rest.
 */
export function parsePriceImport(text: string, scope: PriceImportScope): PriceImportPreview {
  const allowed = new Set([...scope.allowedLines].map((l) => l.trim().toUpperCase()));
  const { records, unterminatedQuote } = parseCsv(text);
  const nonBlank = (r: string[]): boolean => r.some((c) => c.trim() !== "");
  if (records.length === 0 || !nonBlank(records[0]!)) return fileError("the file has no header row");

  const header = records[0]!.map(normHeader);
  const index = new Map<PriceImportColumn, number>();
  const privateColumns: { column: number; note: typeof PRIVATE_COLUMN_NOTE }[] = [];
  for (let i = 0; i < header.length; i++) {
    const name = header[i]! as PriceImportColumn;
    if ((PRICE_IMPORT_COLUMNS as readonly string[]).includes(name)) {
      if (index.has(name)) return fileError("a column appears twice");
      index.set(name, i);
    } else privateColumns.push({ column: i + 1, note: PRIVATE_COLUMN_NOTE });
  }
  if (!index.has("line")) return fileError("the file has no line column");
  if (!index.has("price")) return fileError("the file has no price column");

  const rows: PriceImportRow[] = [];
  const refused: PriceImportRowIssue[] = [];
  const skipped: PriceImportRowIssue[] = [];
  const seen = new Map<string, number>();
  let rowCount = 0;

  for (let r = 1; r < records.length; r++) {
    const cells = records[r]!;
    if (!nonBlank(cells)) continue;
    const rowNumber = r + 1;
    rowCount++;
    const skip = (reason: string): void => void skipped.push({ rowNumber, reason });
    if (unterminatedQuote && r === records.length - 1) {
      skip("a quoted cell is not closed");
      continue;
    }
    if (cells.length !== header.length) {
      skip("the row has a different number of cells than the header");
      continue;
    }
    const raw = (c: PriceImportColumn): string => (index.has(c) ? cells[index.get(c)!]! : "");
    const text_ = (c: PriceImportColumn): string => raw(c).trim();

    const line = text_("line").toUpperCase();
    if (line === "" || startsLikeFormula(raw("line"))) {
      skip("the line cell is empty or is not a line key");
      continue;
    }
    const priceRaw = raw("price");
    const priceText = priceRaw.trim();
    let price: Maybe<Cents>;
    if (priceText === "") price = unknown("price cell empty");
    else if (startsLikeFormula(priceRaw)) {
      skip("the price cell reads as text, not a number");
      continue;
    } else {
      const cents = parsePriceCents(priceText);
      if (cents === null) {
        skip("the price is not a dollar amount");
        continue;
      }
      if (cents === 0n) {
        skip("a price must be more than zero");
        continue;
      }
      price = known(cents);
    }
    const observed = text_("observed_on");
    if (observed !== "" && !validDay(observed)) {
      skip("the day observed is not a date (YYYY-MM-DD)");
      continue;
    }
    if (price.known && observed === "") {
      skip("a price needs the day observed");
      continue;
    }
    const source = text_("source");
    if (source !== "" && source.toLowerCase() !== STORE_WEB_LISTING_SOURCE) {
      skip("the source is not store web listing");
      continue;
    }

    const base = {
      rowNumber,
      line,
      supplier: text_("supplier"),
      product: text_("product"),
      unit: text_("unit"),
      price,
      priceBasis: text_("price_basis"),
      coverage: text_("coverage"),
      observedOn: observed === "" ? null : observed,
      source: STORE_WEB_LISTING_SOURCE,
      sourceProductId: text_("source_product_id"),
      formulaTextCells: (["supplier", "product", "unit", "price_basis", "coverage", "source_product_id"] as const).filter((c) =>
        startsLikeFormula(raw(c)),
      ),
    } as const;

    if (isNeverLine(line)) {
      refused.push({ rowNumber, reason: "this line is never changed by an import (pitch step, pitch bound or coverage)" });
      continue;
    }
    if (!allowed.has(line)) {
      refused.push({ rowNumber, reason: "this line is not one your role may change" });
      continue;
    }
    const key = `${line}\u0000${base.supplier}\u0000${base.product}`;
    const first = seen.get(key);
    if (first !== undefined) {
      skip(`the same line, supplier and product as row ${first}`);
      continue;
    }
    seen.set(key, rowNumber);
    rows.push(base);
  }
  return { fileError: null, rowCount, rows, refused, skipped, privateColumns };
}
