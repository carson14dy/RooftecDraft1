import { DOCUMENT_KINDS, type MemberRole } from "@rooftec/domain";

/**
 * The pure parts of the document list (A32): the title of a kind, the short fingerprint, and the one open item.
 * Who may open a row is never decided here: server/documents.ts asks the same check each document's own route asks.
 */

/** The kinds the list names; a stored job file is "job_file" with its own kind in the title. */
export type ListedKind =
  | "quote"
  | "change_order"
  | "agreement"
  | "cancellation_notice"
  | "execution_record"
  | "invoice"
  | "receipt"
  | "credit_memo"
  | "certificate"
  | "warranty"
  | "work_order"
  | "pick_list"
  | "inspection_report"
  | "job_file";

const TEMPLATE_TITLE: Readonly<Record<string, string>> = Object.fromEntries(DOCUMENT_KINDS.map((k) => [k.kind, k.title]));

/** The title a row shows: the drafted paper's own title where there is one, else a fixed label. */
export function documentTitle(kind: ListedKind, detail: string | null = null): string {
  switch (kind) {
    case "cancellation_notice":
      return TEMPLATE_TITLE.storm_notice!;
    case "pick_list":
      return "Pick List";
    case "inspection_report":
      return "Inspection Report";
    case "job_file":
      return `File: ${(detail ?? "other").replace(/_/g, " ")}`;
    default:
      return TEMPLATE_TITLE[kind]!;
  }
}

/** The kinds with a fixed title (every kind but "job_file", whose title carries its own kind). */
const FIXED_TITLE_KINDS: readonly ListedKind[] = [
  "quote", "change_order", "agreement", "cancellation_notice", "execution_record", "invoice", "receipt", "credit_memo",
  "certificate", "warranty", "work_order", "pick_list", "inspection_report",
];

/** The fixed-title kinds whose title contains the text (case-insensitive). A job file's title is matched where its row is read. */
export const kindsMatching = (text: string): ListedKind[] => {
  const needle = text.toLowerCase();
  return FIXED_TITLE_KINDS.filter((k) => documentTitle(k).toLowerCase().includes(needle));
};

/** First four and last four of the stored sha256, as the Index shows it; null when there is no stored hash. */
export const shortFingerprint = (sha256: string | null): string | null => (sha256 ? `${sha256.slice(0, 4)}…${sha256.slice(-4)}` : null);

/**
 * Open item (docs/plan/open-items.md, A32): docs/spec/permissions.md names no rule for the certificate, the warranty and the cancellation
 * notice for Sales, the Project manager and Crew, so the list refuses them for now. The documents' own routes are unchanged.
 */
export const HELD_BACK_KINDS: ReadonlySet<ListedKind> = new Set<ListedKind>(["certificate", "warranty", "cancellation_notice"]);
export const HELD_BACK_ROLES: ReadonlySet<MemberRole> = new Set<MemberRole>(["estimator", "project_manager", "crew"]);
export const heldBack = (role: MemberRole, kind: ListedKind): boolean => HELD_BACK_KINDS.has(kind) && HELD_BACK_ROLES.has(role);
