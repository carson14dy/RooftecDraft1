// The words this page writes itself (A38; A39a rules), as A32's Document page does: `t("English text")` marks a fixed sentence the page adds and returns the text as
// written; `tp` fills `{1}`, `{2}` … The word files hold each sentence as the key `app.<slug>` in both languages (tests/unit/a38-customer-link-bag.test.ts reads every
// `t("…")` and `tp("…")` in this folder and checks both files). Names, dates, amounts and the paper's own titles are values, not words. Every sentence is the old
// link page's own or the design's; none is new wording (docs/changes/2026-12-12-A38.md).
export { t, tp, wordKey } from "../project/lead/words";
