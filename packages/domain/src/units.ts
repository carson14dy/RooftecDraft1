import { formatScaled, mulDivHalfUp, parseScaled } from "./fixed";

/** Money in integer cents (S27). */
export type Cents = bigint;
/** "3000.00" or "3000" becomes 300000n. More than two decimals is rejected. */
export const dollars = (text: string): Cents => parseScaled(text, 2);
export const formatDollars = (value: Cents): string => formatScaled(value, 2);
/** Display only: "$9,250.00" (a leading "-" kept). Exports, CSV and JSON number fields keep formatDollars. */
export const formatDollarsGrouped = (value: Cents): string => {
  const [whole = "0", fraction = "00"] = formatDollars(value < 0n ? -value : value).split(".");
  return `${value < 0n ? "-" : ""}$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction}`;
};

/** A percentage held exactly to 4 decimals (numeric(7,4), S27): "2.041" becomes 20410n. */
export type Percent = bigint;
/** 100% in Percent units. */
export const HUNDRED_PERCENT: Percent = 1_000_000n;
export const percent = (text: string): Percent => parseScaled(text, 4);

/** Roof area in squares to 2 decimals, held as hundredths of a square (one hundredth is 1 sq ft). */
export type Squares = bigint;
export const squares = (text: string): Squares => parseScaled(text, 2);
export const formatSquares = (value: Squares): string => formatScaled(value, 2);

/** A linear edge (eave, rake, hip, ridge, valley) in whole inches, as a tape reads it (D4). */
export type Inches = bigint;
/** A whole count, such as roof vents or pipe boots, per Structure (D4). */
export type Count = bigint;

function assertLength(i: Inches): void {
  if (i < 0n) throw new RangeError("A length cannot be negative");
}

/** 2550n becomes "212 ft 6 in". Display only. */
export function formatFeetInches(i: Inches): string {
  assertLength(i);
  return `${i / 12n} ft ${i % 12n} in`;
}

/** 2550n becomes "212.50" linear feet, half-up to 2 decimals. Display only; quantities use the exact inches. */
export function formatLinearFeet(i: Inches): string {
  assertLength(i);
  return formatScaled(mulDivHalfUp(i, 100n, 12n), 2);
}

export type BillableBasis = "net-2dp";

/**
 * Billable squares are net squares to 2 decimals: never rounded up, never including
 * waste (QTY-1, A2). The only basis on the constants page is "net-2dp".
 */
export function billableSquares(netSquares: Squares, basis: BillableBasis): Squares {
  if (basis !== "net-2dp") throw new RangeError(`Unknown billable basis: ${String(basis)}`);
  return netSquares;
}
