// The words this page writes itself (A30; A39a rules), as A28's overview page does (app/pages/project/overview/words.ts): `t("English text")` marks a fixed
// sentence the page adds and returns the text as written; `tp` fills `{1}`, `{2}` … (`{1#}` marks a number). The word files hold each sentence as the key
// `app.<slug>` in both languages (tests/unit/a30-measure-bag.test.ts reads every `t("…")` in this folder and checks both files). Names, dates, amounts and
// numbers are values, not words, and stay as they are.
export { t, wordKey } from "../overview/words";

/** A fixed sentence with values in it: `{1}` or `{1#}` is filled by the first value, and so on. */
export const tp = (english: string, ...vals: Array<string | number>): string => english.replace(/\{(\d)#?\}/g, (_m, n) => String(vals[Number(n) - 1] ?? ""));
