// The words the New lead and Log a call sheets write themselves (A29 T5; A39a rules), as the Lead page does: `t("English text")` marks a fixed sentence and the word
// files hold it as the key `app.<slug>` in both languages (tests/unit/a29-new-lead-sheet.test.ts reads every `t("…")` in this folder and checks both files).
export { t, tp, wordKey } from "../../pages/project/overview/words";
