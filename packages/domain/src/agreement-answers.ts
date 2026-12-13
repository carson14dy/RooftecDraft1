// A33c1: the storm and insurance answers of a prepared agreement. Pure. Each answer is "yes", "no" or "unknown"; stored and passed
// around as boolean | null, where null is unknown (invariant 6). Unknown counts as yes for the storm notice (1.4e), by noticesRequired.

export type AgreementAnswer = "yes" | "no" | "unknown";

export const AGREEMENT_ANSWERS: readonly AgreementAnswer[] = ["yes", "no", "unknown"];

/** The text of a request's answer: absent (undefined or null) is unknown; anything but yes, no or unknown is refused. */
export function parseAgreementAnswer(value: unknown): { readonly ok: true; readonly value: boolean | null } | { readonly ok: false } {
  if (value === undefined || value === null) return { ok: true, value: null };
  if (value === "yes") return { ok: true, value: true };
  if (value === "no") return { ok: true, value: false };
  if (value === "unknown") return { ok: true, value: null };
  return { ok: false };
}

/** The answer as text: true yes, false no, null unknown. */
export const answerText = (value: boolean | null): AgreementAnswer => (value === true ? "yes" : value === false ? "no" : "unknown");

/** The stored column's text ('yes', 'no' or null) to the answer. */
export const answerOfColumn = (column: string | null): boolean | null => (column === "yes" ? true : column === "no" ? false : null);

/** The answer to the column's text: yes, no, or null for unknown. */
export const columnOfAnswer = (value: boolean | null): "yes" | "no" | null => (value === true ? "yes" : value === false ? "no" : null);
