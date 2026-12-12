// The words this page writes itself (A32; A39a rules), as A29's Lead page does: `t("English text")` marks a fixed sentence the page adds and returns the text as
// written; `tp` fills `{1}`, `{2}` … The word files hold each sentence as the key `app.<slug>` in both languages, or as the design's own row (docbar.*), which
// tests/unit/a32-document-bag.test.ts checks by reading every `t("…")` in this folder. Names, dates and the paper's own lines are values, not words.
export { t, tp, wordKey } from "../project/lead/words";
