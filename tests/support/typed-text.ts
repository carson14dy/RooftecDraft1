import { isValidElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/** A bag value as the person reads it: a typed-text element (app/ui/runtime.ts typedText) becomes its text, anything else is unchanged. */
export const plainValue = <T,>(x: T): T | string => (isValidElement(x) ? renderToStaticMarkup(x).replace(/<[^>]*>/g, "") : x);

/** A bag (or a row of one) with every typed-text element read as its text, so a shape test can compare strings. */
export function plain(b: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(b).map(([k, v]) => [k, plainValue(v)]));
}
