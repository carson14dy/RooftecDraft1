import { type Maybe, known, unknown } from "./unknown";

/** Which paperwork rule set a job runs under. Only the signed South Dakota pack exists today. */
export type RuleSetKey = "SD";

/** The rule set an agreement froze at prepare: South Dakota's, or unknown (no state rule applies, only the federal one). Migration 340. */
export type AgreementRuleSet = "SD" | "unknown";

export const US_STATE_NAMES: Readonly<Record<string, string>> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/** The full name of a 2-letter US state (or DC) code; null for anything else. */
export function usStateName(code: string | null | undefined): string | null {
  if (typeof code !== "string") return null;
  const name = Object.hasOwn(US_STATE_NAMES, code) ? US_STATE_NAMES[code] : undefined;
  return name ?? null;
}

export const RULES_NOT_SET_NO_STATE = "This area's rules are not set yet";
export const RULES_NO_AREA = "This job has no area yet, so its rules are unknown";
export const RULES_NOT_SET_SUFFIX = " rules not set yet";
export const rulesNotSetReason = (stateName: string): string => `${stateName}${RULES_NOT_SET_SUFFIX}`;
export const rulesNotInVersionReason = (key: string): string => `The ${key} rules are not in this version of Rooftec`;

export interface RuleSetInput {
  readonly ruleSetKey: string | null;
  readonly projectHasArea: boolean;
  readonly areaState: string | null;
  readonly companyHasAreas: boolean;
}

/** The rule set a job runs under, or unknown with the reason in words. Never SD by guess. */
export function ruleSetFor(i: RuleSetInput): Maybe<RuleSetKey> {
  // The pin first: it is only ever set from an SD area when the job is made, so a pinned "SD" is the job's rule set with or without an area.
  if (i.ruleSetKey === "SD") return known("SD");
  if (i.ruleSetKey !== null) return unknown(rulesNotInVersionReason(i.ruleSetKey));
  if (i.projectHasArea) {
    const name = usStateName(i.areaState);
    return unknown(name === null ? RULES_NOT_SET_NO_STATE : rulesNotSetReason(name));
  }
  return i.companyHasAreas ? unknown(RULES_NO_AREA) : known("SD");
}
