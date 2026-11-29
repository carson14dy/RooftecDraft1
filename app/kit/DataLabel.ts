// K10, the data labels (A6): every figure a screen shows says where it came from. "measured" and "entered" are values
// a person measured or typed; "draft" and "inferred" are internal only (drawn muted, with "internal only"); a drawing
// is "illustrative" ("Illustrative. Not a measurement."). The labels are the kit block's markup (`.kit-lab`, `.kit-val`
// in the kit index); the rule is here.
//
// Only measured values reach the customer (R8, invariant 3): a price, waste or order quantity on a customer document
// comes from measured or entered values only. Unknown is not zero (invariant 6): a missing figure prints "unknown".
import { knownOr } from "./SettingChip";

export type Source = "measured" | "entered" | "draft" | "inferred" | "illustrative";

/** The label's words and class, as the template draws them. */
export const LABELS: Record<Source, { word: string; cls: string; internal: boolean }> = {
  measured: { word: "measured", cls: "kit-lab is-measured", internal: false },
  entered: { word: "entered", cls: "kit-lab is-entered", internal: false },
  draft: { word: "draft · internal only", cls: "kit-lab is-draft", internal: true },
  inferred: { word: "inferred · internal only", cls: "kit-lab is-inferred", internal: true },
  illustrative: { word: "illustrative", cls: "kit-lab is-illus", internal: true },
};

/** Whether a figure of this source may print on a customer document: measured and entered only. */
export function onCustomerDocument(s: Source): boolean {
  return !LABELS[s].internal;
}

/** The figure's own class: draft and inferred figures are drawn muted (`kit-val is-draft`). */
export function valueClass(s: Source): string {
  return s === "draft" || s === "inferred" ? "kit-val is-draft" : "";
}

/** A labelled figure: its text ("unknown" when missing, never 0), and its label. */
export function labelled<T>(v: T | null | undefined, s: Source, fmt?: (v: T) => string) {
  return { text: knownOr(v, fmt), label: LABELS[s].word, cls: LABELS[s].cls, valueCls: valueClass(s) };
}

/** The figures a customer document may print, from a list of labelled ones: draft, inferred and illustrative are dropped. */
export function customerFigures<T extends { source: Source }>(rows: T[]): T[] {
  return rows.filter((r) => onCustomerDocument(r.source));
}
