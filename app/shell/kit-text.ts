// The kit sheets' holes (Owner 11): the date placeholders, the stale line and the person sentences the shell template used to draw as sample text
// ("Thu Nov 12", "Carson DeYoung edited it at 10:09 am.", "Carson sets this."). Every live page that opens a kit sheet spreads `kitLive` into its bag.
// `t("English text")` marks a fixed sentence: the word files hold it as the key `app.<slug>` in both languages (tests/unit/owner11-live-kit-text.test.ts checks it).
import type { Bag } from "../ui/runtime";
import { t, tp } from "../pages/project/overview/words";
import { dayText } from "./ProjectFrame";

/**
 * The kit's text holes. `today` is today's day (YYYY-MM-DD, in the company's time zone) or null before the clock is read. A date placeholder is that day as
 * "Dec 15, 2026", the form every page's day parser reads ("Nov 2, 2026"); no time placeholder is drawn live, so those stay empty. `stale` is the page's own
 * stale line when it has one (the editor's name and time from the server), else the plain sentence.
 */
export function kitLive(today: string | null, stale?: string): Bag {
  const day = today ? dayText(today) : "";
  return {
    kitPh: { back: day, due: day, date: day, ddate: day, day, until: day, untilEg: day ? tp("For example, {1}", day) : "", start: "", end: "", earlier: "" },
    kitStaleLine: stale || t("This changed since you opened it."),
    kitTx: {
      setsThis: t("The Owner sets this."),
      accountable: t("The Owner changes who is accountable."),
      tarpPrice: t("unknown"),
      mergeWho: t("The Owner merges records."),
      handed: "",
      rulesNote: "",
      confirmNext: t("Next: confirm with the customer."),
    },
  };
}
