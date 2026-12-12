// The words this page writes itself (A43b; A39a rules), as A29's lead page does: `t("English text")` marks a fixed sentence the page adds and returns the text as written;
// `tp` fills `{1}`, `{2}` … The word files hold each sentence as the key `app.<slug>` in both languages (tests/unit/a43-pricebook-bag.test.ts reads every `t("…")` in this
// folder and checks both files). Names, dates, amounts and numbers are values, not words, and stay as they are.
export { t, tp, wordKey } from "../project/lead/words";
