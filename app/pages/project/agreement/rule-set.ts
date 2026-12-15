// A60c: a job whose paperwork rule set is unknown (its area has no rules set yet, or it has no area). The server sends `ruleSet` on the agreement read; its reason is the domain's own
// sentence (packages/domain/src/rule-sets.ts). Here it becomes the page's sentence, worded from fixed `t()` rows so both word files hold it. Pure.
import { RULES_NOT_SET_NO_STATE, RULES_NOT_SET_SUFFIX, RULES_NO_AREA } from "@rooftec/domain";

import type { AgreementPage } from "./data";
import { t, tp } from "./words";

const NOT_IN_VERSION = /^The (.+) rules are not in this version of Rooftec$/;

/** The server's reason in the page's English (each shape a row of the word files); a reason of a shape not known here is shown as sent. */
function reasonWords(reason: string): string {
  if (reason === RULES_NOT_SET_NO_STATE) return t("This area's rules are not set yet");
  if (reason === RULES_NO_AREA) return t("This job has no area yet, so its rules are unknown");
  if (reason.endsWith(RULES_NOT_SET_SUFFIX) && reason.length > RULES_NOT_SET_SUFFIX.length) return tp("{1} rules not set yet", reason.slice(0, -RULES_NOT_SET_SUFFIX.length));
  const m = NOT_IN_VERSION.exec(reason);
  return m ? tp("The {1} rules are not in this version of Rooftec", m[1]!) : reason;
}

/** The sentence the Owner reads when the job's rule set is unknown, or null (rule set known, or not sent: the page is as it was). */
export function ruleSetHeld(page: Pick<AgreementPage, "ruleSet">): string | null {
  const r = page.ruleSet;
  if (!r || r.known) return null;
  return tp("{1}. This job's cancellation clocks read unknown, and the agreement stays held until its rules are set.", reasonWords(r.reason));
}
