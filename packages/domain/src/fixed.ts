// Exact fixed-point arithmetic on bigints. No floating point anywhere (S27).

const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

/** Parses a non-negative decimal string into an integer scaled by 10^scale. Extra precision is rejected. */
export function parseScaled(text: string, scale: number): bigint {
  const match = DECIMAL.exec(text.trim());
  if (!match) throw new RangeError(`Not a non-negative decimal: "${text}"`);
  const whole = match[1] ?? "0";
  const fraction = match[2] ?? "";
  if (fraction.length > scale) throw new RangeError(`"${text}" has more than ${scale} decimal places`);
  return BigInt(whole + fraction.padEnd(scale, "0"));
}

/** Formats an integer scaled by 10^scale as a decimal string. */
export function formatScaled(value: bigint, scale: number): string {
  const negative = value < 0n;
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, digits.length - scale);
  const fraction = digits.slice(digits.length - scale);
  return `${negative ? "-" : ""}${whole}${scale > 0 ? `.${fraction}` : ""}`;
}

function assertNonNegative(...values: bigint[]): void {
  for (const v of values) {
    // Credits and refunds arrive in T14; the rounding rule for negative amounts is the CPA's (MNY-3).
    if (v < 0n) throw new RangeError("Negative amounts are not handled before T14");
  }
}

/** a × b ÷ d, rounded half-up. Non-negative inputs only. */
export function mulDivHalfUp(a: bigint, b: bigint, d: bigint): bigint {
  assertNonNegative(a, b);
  if (d <= 0n) throw new RangeError("Divisor must be positive");
  return (a * b * 2n + d) / (2n * d);
}

/** n ÷ d rounded up. Non-negative n, positive d. */
export function ceilDiv(n: bigint, d: bigint): bigint {
  assertNonNegative(n);
  if (d <= 0n) throw new RangeError("Divisor must be positive");
  return (n + d - 1n) / d;
}
