import type { MemberRole } from "./access";
import { DOCUMENT_WORDING_MANIFEST, type TemplateKind } from "./document-templates.generated";

// The customer document kinds the engine has wording for (A32b, plan 1.4e), the ones it does not, who may open what,
// and which language a paper may print in. Pure.

export interface DocumentKindInfo {
  readonly kind: TemplateKind;
  readonly docId: string;
  /** The draft file, in docs/reference/legal/drafts/. */
  readonly file: string;
  /** The title the paper prints. */
  readonly title: string;
  /** True when the paper goes to the customer; the work order and the office records stay with the company. */
  readonly customerFacing: boolean;
}

export const DOCUMENT_KINDS: readonly DocumentKindInfo[] = [
  { kind: "quote", docId: "D01", file: "roof-replacement-quote.md", title: "Roof Replacement Quote", customerFacing: true },
  { kind: "agreement", docId: "D02", file: "roofing-agreement.md", title: "Roofing Agreement", customerFacing: true },
  { kind: "insurance_addendum", docId: "D03", file: "insurance-funded-job-addendum.md", title: "Insurance-Funded Job Addendum", customerFacing: true },
  { kind: "selection_sheet", docId: "D04", file: "material-and-colour-selection-sheet.md", title: "Material and Color Selection Sheet", customerFacing: true },
  { kind: "change_order", docId: "D05", file: "change-order.md", title: "Change Order", customerFacing: true },
  { kind: "work_order", docId: "D06", file: "crew-work-order-and-subcontract-terms.md", title: "Work Order", customerFacing: false },
  { kind: "door_to_door_notice", docId: "D07", file: "notice-of-cancellation-door-to-door.md", title: "Notice of Cancellation", customerFacing: true },
  { kind: "storm_notice", docId: "D08", file: "notice-of-cancellation-storm-damage.md", title: "Notice of Cancellation", customerFacing: true },
  { kind: "oral_notice_record", docId: "D09", file: "oral-notice-script-and-record.md", title: "Oral Notice Script and Record", customerFacing: false },
  { kind: "electronic_consent", docId: "D10", file: "electronic-records-consent.md", title: "Getting Your Papers Electronically", customerFacing: true },
  { kind: "contact_consent", docId: "D11", file: "contact-consent-record.md", title: "How May We Contact You?", customerFacing: true },
  { kind: "execution_record", docId: "D13", file: "execution-record.md", title: "Execution Record", customerFacing: false },
  { kind: "cancellation_letter", docId: "D14", file: "cancellation-acknowledgment-and-refund-notice.md", title: "Cancellation Acknowledgment and Refund Notice", customerFacing: true },
  { kind: "invoice", docId: "D15", file: "invoice.md", title: "Invoice", customerFacing: true },
  { kind: "receipt", docId: "D16", file: "receipt.md", title: "Payment Receipt", customerFacing: true },
  { kind: "credit_memo", docId: "D17", file: "credit-memo-and-refund-record.md", title: "Credit Memo", customerFacing: true },
  { kind: "certificate", docId: "D19", file: "certificate-of-completion-and-punch-list.md", title: "Certificate of Completion", customerFacing: true },
  { kind: "warranty", docId: "D20", file: "workmanship-warranty.md", title: "Limited Workmanship Warranty", customerFacing: true },
  { kind: "payment_reminder", docId: "D21", file: "payment-reminder-drafts.md", title: "Payment Reminder", customerFacing: true },
];

/** Two kinds the engine prints itself in A32; they have no drafted wording, so they are names here only. */
export const PRINT_ONLY_KINDS = ["pick_list", "inspection_report"] as const;
export type PrintOnlyKind = (typeof PRINT_ONLY_KINDS)[number];
export type DocumentKind = TemplateKind | PrintOnlyKind;

/** Drafted, approved on paper, and not switched on: no template is built (plan A32; questions 42, 45, 49). */
export const NOT_SWITCHED_ON: readonly { readonly name: string; readonly docId: string | null; readonly reason: string }[] = [
  { name: "Adjustment invoice", docId: "D15", reason: "A change after the final invoice is refused (question 49)." },
  { name: "Lien waivers and releases", docId: "D18", reason: "Not switched on; counsel's list first." },
  { name: "Lien pack for counsel", docId: "D22", reason: "Not switched on; sent only by counsel's direction." },
  { name: "Subcontract terms", docId: "D06", reason: "Part 2 of the work order draft; a proposal for the attorney, not switched on." },
  { name: "Automated marketing consent", docId: "D11", reason: "The app-sent part of the contact consent waits for counsel and for Carson's yes to the cost (question 42)." },
  { name: "Notice of project commencement", docId: "D23", reason: "Off by default." },
  { name: "Emergency work authorization", docId: "D12", reason: "No emergency work authorization is issued (question 45, Path B)." },
];

/** The kinds a General contractor opens (plan A32): the crew-side papers, never a price or a signature of the customer. */
const GENERAL_CONTRACTOR_OPENS: readonly DocumentKind[] = ["pick_list", "work_order", "inspection_report", "certificate", "warranty"];

/**
 * Whether a role may open a kind of document. The General contractor opens the five above and is refused on every
 * other kind, the quote, the agreement, the change order, the invoice, the receipt and the credit memo among them.
 * The Owner or an Admin opens every kind. Every other role is refused here until A32's role filter names what it opens.
 */
export function mayOpen(role: MemberRole, kind: DocumentKind): boolean {
  if (role === "owner_admin") return true;
  if (role === "general_contractor") return GENERAL_CONTRACTOR_OPENS.includes(kind);
  return false;
}

export type PaperLanguage = "en" | "es";
export type PaperLanguageChoice = { readonly ok: true; readonly language: PaperLanguage } | { readonly ok: false; readonly reason: string };

/**
 * The language a paper prints in: the sale's own. A Spanish sale never gets an English agreement or notice, and an
 * English sale never a Spanish one. A missing version refuses with a plain reason and never falls back to the other.
 */
export function paperLanguage(salesLanguage: PaperLanguage, available: readonly PaperLanguage[]): PaperLanguageChoice {
  if (available.includes(salesLanguage)) return { ok: true, language: salesLanguage };
  const name = salesLanguage === "es" ? "Spanish" : "English";
  return { ok: false, reason: `There is no ${name} version of this paper yet, and the other language is never used in its place.` };
}

/** The mark a line carries until counsel has reviewed it, in the paper's own language (the value of {{pending_counsel}}). */
export const PENDING_COUNSEL_MARK: Readonly<Record<PaperLanguage, string>> = { en: " (pending counsel)", es: " (pendiente de abogado)" };

export interface WordingRef {
  readonly source: string;
  readonly version: number;
  readonly fingerprint: string;
}

/** The stored wording version of a kind in a language: its source file, version and fingerprint. Pure. */
export function wordingFor(kind: TemplateKind, language: PaperLanguage): WordingRef {
  const row = DOCUMENT_WORDING_MANIFEST.find((r) => r.kind === kind && r.language === language);
  if (!row) throw new Error(`No ${language} wording version of ${kind}.`);
  return { source: row.source, version: row.version, fingerprint: row.fingerprint };
}

/** The languages a kind has wording in: both, for every kind the engine drafts (A32c). */
export function availableLanguages(kind: TemplateKind): readonly PaperLanguage[] {
  return (["en", "es"] as const).filter((l) => DOCUMENT_WORDING_MANIFEST.some((r) => r.kind === kind && r.language === l));
}
