// CSV cells for a list a person opens in a spreadsheet (A47). Pure: no I/O.
//
// A text cell that begins with = + - @ a tab or a carriage return would run as a formula in a spreadsheet, so it gets a leading apostrophe.
// A number or bigint value is only digits with an optional minus sign, never a formula, so a negative amount stays a number (owner6: the
// accrual export's signed cents).
// Quoting follows RFC 4180: a cell with a comma, a double quote, a line feed or a carriage return is wrapped in double quotes,
// and each double quote inside it is doubled. An unknown value (null or undefined) is an empty cell, never 0.

export type CsvValue = string | number | bigint | boolean | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  if (typeof value !== "number" && typeof value !== "bigint" && FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** One CSV line (no line ending): the cells escaped and joined by commas. */
export function toCsvRow(cells: readonly CsvValue[]): string {
  return cells.map(csvCell).join(",");
}
