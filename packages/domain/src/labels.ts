/**
 * Labels by type (invariant 3, R8). Measured and entered values are the only ones a
 * customer document accepts; draft, inferred and illustrative values cannot compile into one.
 */
export type DataLabel = "draft" | "inferred" | "measured" | "illustrative" | "entered";

export interface Labeled<L extends DataLabel, T> {
  readonly label: L;
  readonly value: T;
  readonly source: string;
  readonly at: string;
}

export type Draft<T> = Labeled<"draft", T>;
export type Inferred<T> = Labeled<"inferred", T>;
export type Measured<T> = Labeled<"measured", T>;
export type Illustrative<T> = Labeled<"illustrative", T>;
export type Entered<T> = Labeled<"entered", T>;

/** What a customer document's view model accepts. */
export type CustomerValue<T> = Measured<T> | Entered<T>;

const make =
  <L extends DataLabel>(label: L) =>
  <T>(value: T, source: string, at: string): Labeled<L, T> => ({ label, value, source, at });

export const draft = make("draft");
export const inferred = make("inferred");
export const measured = make("measured");
export const illustrative = make("illustrative");
export const entered = make("entered");

/** Type-only: a customer line cannot be written as an object literal, only built by customerLine() or derivedLine(). */
declare const customerLineBrand: unique symbol;

export interface CustomerLine<T> {
  readonly name: string;
  readonly value: T;
  readonly [customerLineBrand]: true;
}

/** Builds a customer-document line. The type allows only measured or entered values; the runtime check backs it up. */
export function customerLine<T>(name: string, value: CustomerValue<T>): CustomerLine<T> {
  if (value.label !== "measured" && value.label !== "entered") {
    throw new TypeError(`A ${String((value as { label: unknown }).label)} value cannot appear on a customer document (R8)`);
  }
  return { name, value: value.value } as CustomerLine<T>;
}

/**
 * Builds a customer-document line for money or an area computed only from measured or entered inputs (T12),
 * such as squares from a measured roof or a price from measured squares. `from` names those inputs: it may
 * not be empty, and a draft, inferred or illustrative input is refused here as customerLine() refuses it (R8).
 */
export function derivedLine<T>(name: string, value: T, from: readonly CustomerValue<unknown>[]): CustomerLine<T> {
  if (from.length === 0) throw new TypeError(`${name}: a derived customer line needs the measured or entered values it comes from (R8)`);
  for (const input of from) {
    if (input.label !== "measured" && input.label !== "entered") {
      throw new TypeError(`A ${String((input as { label: unknown }).label)} value cannot derive a customer line (R8)`);
    }
  }
  return { name, value } as CustomerLine<T>;
}
