// The words this page writes itself (A33c2, on A34c's pattern; A39a rules). `t("English text")` marks a fixed sentence the page adds: it returns the text as written, and the
// word files hold it as the key `app.<slug>` in both languages (tests/unit/a33c-agreement-bag.test.ts reads every `t("…")` in this folder and in
// app/shell/ProjectFrame.tsx and checks both files). The shell turns the English into the person's language by the one plain lookup
// (app/lib/words.ts), so the text itself stays English here. Names, dates, amounts and other values are not words and stay as they are.

/** A fixed sentence of this page. */
export const t = (english: string): string => english;

/** A fixed sentence with values in it: `{1}`, `{2}` … are filled by `vals`, and the word files hold the sentence with the markers (the shell's pattern rows). */
export const tp = (english: string, ...vals: Array<string | number>): string => english.replace(/\{(\d)\}/g, (_m, n) => String(vals[Number(n) - 1] ?? ""));

/** The word-file key of a fixed sentence: "app." and the text's words joined by "-" (at most 90 characters). */
export function wordKey(english: string): string {
  return "app." + english.toLowerCase().replace(/\{\d#?\}/g, "x").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 90).replace(/-+$/, "");
}
