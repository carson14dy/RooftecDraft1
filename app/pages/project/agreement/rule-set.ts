// A60c: a job whose paperwork rule set is unknown (its area has no rules set yet, or it has no area). The server sends `ruleSet` on the agreement read; its reason is the domain's own
// sentence (packages/domain/src/rule-sets.ts). Here it becomes the page's warning (it warns, never stops), worded from fixed `t()` rows so both word files hold it. Pure.
import { RULES_NOT_SET_NO_STATE, RULES_NOT_SET_SUFFIX, RULES_NO_AREA } from "@rooftec/domain";

import type { WarningView } from "../../../lib/acknowledge";
import type { AgreementPage } from "./data";
import { t, tp } from "./words";

const NOT_IN_VERSION = /^The (.+) rules are not in this version of Rooftec$/;

/** The sentence the Owner reads when the job's rule set is unknown, or null (rule set known, or not sent: the page is as it was). It warns; it never stops the agreement (legal 1). */
export function ruleSetNote(page: Pick<AgreementPage, "ruleSet">): string | null {
  const r = page.ruleSet;
  if (!r || r.known) return null;
  return ruleSetWarning(r.reason);
}

/** The warning for an unknown rule set, from the server's reason (each shape of it a row of the word files); a reason of a shape not known here is shown as sent. */
export function ruleSetWarning(reason: string): string {
  if (reason === RULES_NOT_SET_NO_STATE) return t("This area's rules are not set: cancellation dates aren't tracked for this job.");
  if (reason === RULES_NO_AREA) return t("This job has no area yet, so its rules are unknown: cancellation dates aren't tracked for this job.");
  if (reason.endsWith(RULES_NOT_SET_SUFFIX) && reason.length > RULES_NOT_SET_SUFFIX.length) return tp("{1} rules not set: cancellation dates aren't tracked for this job.", reason.slice(0, -RULES_NOT_SET_SUFFIX.length));
  const m = NOT_IN_VERSION.exec(reason);
  if (m) return tp("The {1} rules are not in this version of Rooftec: cancellation dates aren't tracked for this job.", m[1]!);
  return tp("{1}: cancellation dates aren't tracked for this job.", reason);
}

/** The federal reminder before execution (FTC Cooling-Off Rule, 16 CFR 429), which applies in every state. */
export const FEDERAL_BEFORE = t("Federal rule (FTC Cooling-Off Rule, 16 CFR 429): the customer may cancel until midnight of the third business day after signing.");
/** The federal reminder after execution, with the date the server worked out. */
export const federalAfter = (endsLocal: string): string => tp("Federal rule only: the customer may cancel until {1}.", endsLocal);

/** One legal warning of the read in the page's words: the key picks a fixed sentence (both word files hold it); a key not known here shows the server's own sentence. */
export function warningText(w: Pick<WarningView, "key" | "text" | "values">): string {
  switch (w.key) {
    case "legal.rule_set_unknown":
      return typeof w.values.reason === "string" ? ruleSetWarning(w.values.reason) : w.text;
    case "legal.spanish_wording_not_lawyer_approved":
      return t("A lawyer has not approved the Spanish wording yet. This paper is a practice copy in Spanish; executing it records it as it is.");
    case "legal.hold.windows_open":
      return t("The cancellation windows have not both ended, or one is not set. Releasing the hold now is the Owner's override; the windows themselves are not changed.");
    case "legal.hold.oral_notice_missing":
      return t("The oral notice of the right to cancel was not recorded at or before execution (S24).");
    case "legal.hold.acknowledgment_missing":
      return t("A signer's acknowledgment of the notice of cancellation is not recorded (S24).");
    default:
      return w.text;
  }
}
