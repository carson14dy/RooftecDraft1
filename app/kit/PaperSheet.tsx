// K16, the paper sheet (A6): the page a customer document prints on: the company block, the body slot, the closing
// block with its signature lines, and the footer with the number line, the page and the fingerprint. It draws no
// document body. The markup is the generated KIT:PAPER block, unchanged (app/ui/generated/_shell/KitPaper.tsx); the
// footer's number rule is here, ported from the shell template's kitPaperVals.
//
// Unknown is not zero (invariant 6): a paper that has no number yet says so ("Quote number: not assigned"); it never
// prints a made-up or zero number.
import type { ReactNode } from "react";

import { KitPaper as Block } from "../ui/generated/_shell/KitPaper";
import type { Bag } from "../ui/runtime";

/** The footer's words for a paper without a number. */
export const UNNUMBERED = { en: "Number: not assigned", es: "Número: sin asignar" } as const;

/**
 * The footer's number line: "<paper> number: <n>", "<paper> number: not assigned" while it has none, in the paper's own
 * language. `label` is the paper's name (its title before any colon by default; an all-capital title is put in
 * sentence case); `number` is the number, with or without its "Number: " prefix.
 */
export function numberLine(o: { number?: string | null; label?: string; title?: string; spanish?: boolean }): string {
  const raw = o.number && o.number !== UNNUMBERED.en ? String(o.number).replace(/^Number:\s*/, "") : "";
  const t0 = String(o.label || o.title || "").split(":")[0]!.trim();
  const lab = /[a-z]/.test(t0) ? t0 : t0.charAt(0) + t0.slice(1).toLowerCase();
  if (o.spanish) return raw ? "Número: " + raw : UNNUMBERED.es;
  if (lab) return lab + " number: " + (raw || "not assigned");
  return raw ? "Number: " + raw : UNNUMBERED.en;
}

/** The page line: "Page 1 of 1" unless the paper names its own. */
export function pageLine(page?: string): string {
  return "Page " + (page || "1 of 1");
}

/** The paper sheet, drawn from the bag (`kitPaperShow`, `kitPaper`). */
export function PaperSheet({ bag }: { bag: Bag }): ReactNode {
  return Block(bag);
}
