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

export interface CustomerLine<T> {
  readonly name: string;
  readonly value: T;
}

/** Builds a customer-document line. The type allows only measured or entered values; the runtime check backs it up. */
export function customerLine<T>(name: string, value: CustomerValue<T>): CustomerLine<T> {
  if (value.label !== "measured" && value.label !== "entered") {
    throw new TypeError(`A ${String((value as { label: unknown }).label)} value cannot appear on a customer document (R8)`);
  }
  return { name, value: value.value };
}
