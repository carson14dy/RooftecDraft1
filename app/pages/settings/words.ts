// The words the Settings page writes itself (A39a rules): `t("English text")` marks a fixed sentence and returns it as written; the word files hold
// it as the key `app.<slug>` in both languages (tests/unit/settings-profile.test.ts reads every `t("…")` in this folder and checks both files).
export { t, tp, wordKey } from "../project/overview/words";
