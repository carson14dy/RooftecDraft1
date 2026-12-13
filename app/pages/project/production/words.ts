// The words this page writes itself (A36a-1 screen, on A37's pattern; A39a rules). `t("English text")` marks a fixed sentence the page adds: it returns the text as written, and the
// word files hold it as the key `app.<slug>` in both languages (tests/unit/a36a-1-production-bag.test.ts reads every `t("…")` in this folder and checks both files). The shell turns
// the English into the person's language by the one plain lookup (app/lib/words.ts), so the text itself stays English here. Names, dates, amounts and other values are not words.

import { createElement, type ReactNode } from "react";

/** A fixed sentence of this page. */
export const t = (english: string): string => english;

/** A fixed sentence with values in it: `{1}`, `{2}` … are filled by `vals`, and the word files hold the sentence with the markers (the shell's pattern rows). */
export const tp = (english: string, ...vals: Array<string | number>): string => english.replace(/\{(\d)#?\}/g, (_m, n) => String(vals[Number(n) - 1] ?? ""));

/** The word-file key of a fixed sentence: "app." and the text's words joined by "-" (at most 90 characters). */
export function wordKey(english: string): string {
  return "app." + english.toLowerCase().replace(/\{\d#?\}/g, "x").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90).replace(/-+$/, "");
}

/**
 * Sentences drawn side by side, each its own text segment: the shell's word walk turns a segment as a whole, and it joins the pieces of one element only when they are plain text or
 * `sc-interp` spans (app/shell/words.ts), so each sentence here is a plain span and keeps its own row. One alone is plain text; none gives "" (the page hides a card on a falsy value; an empty list would not be).
 */
export function sentences(list: ReadonlyArray<string | false | null | undefined>): ReactNode {
  const on = list.filter((x): x is string => !!x);
  return on.length === 0 ? "" : on.length === 1 ? on[0]! : on.flatMap((x, i) => (i === 0 ? [createElement("span", { key: i }, x)] : [" ", createElement("span", { key: i }, x)]));
}
