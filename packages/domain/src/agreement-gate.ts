import { DOCUMENT_WORDING_MANIFEST, type TemplateKind, type WordingVersion } from "./document-templates.generated";
import { availableLanguages, type PaperLanguage, paperLanguage, type WordingRef, wordingFor } from "./document-kinds";

// A33a (plan A33; question 59; 1.4e, 1.4g, 1.4j): the agreement's practice-copy gate, the notices it needs and the language its papers may
// print in. Pure. An unset value is null and stays unset: it never becomes a default, and a missing fact is a reason, never a pass.

export const PRACTICE_REASONS = [
  "city_license_not_set",
  "excise_license_not_set",
  "legal_name_not_set",
  "total_not_set",
  "extras_not_set",
  "payment_schedule_not_set",
  "valid_until_not_set",
  "warranty_term_not_set",
  "spanish_wording_not_lawyer_approved",
  "practice_mode_rule",
] as const;
export type PracticeReason = (typeof PRACTICE_REASONS)[number];

/** The word key (public/words/en.json and es.json) of a reason code. */
export const practiceReasonWordKey = (code: PracticeReason): string => `app.agreement-gate-${code.replaceAll("_", "-")}`;

/** The papers a Spanish sale prepares: the agreement, both notices and the receipt (W40, W59). */
export const SPANISH_SALE_KINDS: readonly TemplateKind[] = ["agreement", "door_to_door_notice", "storm_notice", "receipt"];

/**
 * Whether an agreement's payment schedule counts as set for the gate: there is a current schedule and its deposit rule is not the
 * "unset" rule (MNY-7 unset, 016). A missing schedule or an unset rule is not set; the installments' amounts are entered, so only the rule can be unset.
 */
export function paymentScheduleSet(current: { readonly depositRule: unknown } | null): boolean {
  if (current === null) return false;
  const r = current.depositRule;
  if (typeof r !== "object" || r === null) return false;
  return (r as { rule?: unknown }).rule !== "unset";
}

export interface PracticeInput {
  /** The City contractor license number; null, or only spaces, is "not set". */
  readonly cityLicenseNo: string | null;
  readonly exciseLicenseNo: string | null;
  /** The company's legal name (1.4j, A18b), null while any of its four legal values is missing. */
  readonly legalName: string | null;
  readonly totalCents: bigint | null;
  readonly extrasCents: bigint | null;
  /** Whether the agreement has a payment schedule. */
  readonly paymentScheduleSet: boolean;
  readonly validUntil: string | null;
  readonly warrantyYears: number | null;
  readonly salesLanguage: PaperLanguage;
  /** The wording versions; the stored manifest unless a test supplies its own. */
  readonly manifest?: readonly WordingVersion[];
}

export type PracticeResult = { readonly practice: true; readonly reasons: readonly PracticeReason[] } | { readonly practice: false };

const isSet = (v: string | null): boolean => v !== null && v.trim() !== "";

/** True when every paper a Spanish sale prints has a Spanish version a lawyer has approved. */
export function spanishWordingApproved(manifest: readonly WordingVersion[] = DOCUMENT_WORDING_MANIFEST): boolean {
  return SPANISH_SALE_KINDS.every((k) => manifest.some((r) => r.kind === k && r.language === "es" && r.approvedOn !== null));
}

/**
 * Whether a real agreement is still a practice copy, and every reason why (question 59, 1.4e point 5, W40/W59). The practice-mode
 * rule is always a reason: only Carson's dated line lifts it, and no constant or setting records one yet, so `practice: false` is
 * not reachable until a rule is added here with that line.
 */
export function practiceCopy(i: PracticeInput): PracticeResult {
  const reasons: PracticeReason[] = [];
  if (!isSet(i.cityLicenseNo)) reasons.push("city_license_not_set");
  if (!isSet(i.exciseLicenseNo)) reasons.push("excise_license_not_set");
  if (!isSet(i.legalName)) reasons.push("legal_name_not_set");
  if (i.totalCents === null) reasons.push("total_not_set");
  if (i.extrasCents === null) reasons.push("extras_not_set");
  if (!i.paymentScheduleSet) reasons.push("payment_schedule_not_set");
  if (!isSet(i.validUntil)) reasons.push("valid_until_not_set");
  if (i.warrantyYears === null) reasons.push("warranty_term_not_set");
  if (i.salesLanguage === "es" && !spanishWordingApproved(i.manifest)) reasons.push("spanish_wording_not_lawyer_approved");
  reasons.push("practice_mode_rule");
  return { practice: true, reasons };
}

export interface NoticesInput {
  /** The agreement's frozen rule set. "unknown": South Dakota's storm notice (SDCL 37-24-51) is never required. Absent or "SD": as always. */
  readonly ruleSet?: "SD" | "unknown";
  /** Storm damage: true, false, or null for "not answered". */
  readonly storm: boolean | null;
  readonly insurance: boolean | null;
}
export interface NoticesRequired {
  readonly kinds: readonly ("door_to_door_notice" | "storm_notice")[];
  /** Why the storm notice is required, or null when it is not. */
  readonly stormBecause: "storm" | "insurance" | "unknown" | null;
}

/** The notices of cancellation: door-to-door always; storm when either answer is yes or not answered (1.4e: unknown is treated as yes). */
export function noticesRequired(i: NoticesInput): NoticesRequired {
  if (i.ruleSet === "unknown") return { kinds: ["door_to_door_notice"], stormBecause: null };
  const stormBecause = i.storm === true ? "storm" : i.insurance === true ? "insurance" : i.storm === null || i.insurance === null ? "unknown" : null;
  return { kinds: stormBecause === null ? ["door_to_door_notice"] : ["door_to_door_notice", "storm_notice"], stormBecause };
}

export type PaperLanguageForResult =
  | { readonly ok: true; readonly language: PaperLanguage; readonly wording: WordingRef }
  | { readonly ok: false; readonly code: "no_wording_version"; readonly language: PaperLanguage; readonly reason: string };

/** The language a kind prints in for this sale, and its wording version; a refusal with a code when none exists. Never the other language. */
export function paperLanguageFor(kind: TemplateKind, salesLanguage: PaperLanguage): PaperLanguageForResult {
  const choice = paperLanguage(salesLanguage, availableLanguages(kind));
  if (!choice.ok) return { ok: false, code: "no_wording_version", language: salesLanguage, reason: choice.reason };
  return { ok: true, language: choice.language, wording: wordingFor(kind, choice.language) };
}
