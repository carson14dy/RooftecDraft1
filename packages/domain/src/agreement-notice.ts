import type { AgreementLine, S49Block } from "./agreement-document";
import { PENDING_COUNSEL_MARK } from "./document-kinds";
import { type TemplateData, documentFingerprint, renderTemplate } from "./document-template";
import { DOCUMENT_TEMPLATES, DOCUMENT_WORDING_MANIFEST } from "./document-templates.generated";
import { type Entered, customerLine } from "./labels";
import type { RulesPack } from "./rules-pack";

// A33b1: the agreement's cancellation notices printed from the drafted notice templates (A32b, English) through renderTemplate.
// Pure: no I/O, no clock (the caller passes the hash). For each form the job needs (noticesRequired), each signer gets what the
// draft says: a cover page, then copy 1 of 2 (keep) and copy 2 of 2 (to cancel, sign and send), each its own page.
//   - A value with no source prints "not set" (unknown is not zero). The contractor's address, licences and name come from the
//     typed S49 block; the company name, phone and email are passed in from the database (settings).
//   - The notice is stored at build, but the clocks are written at execution: the transaction date and the cancel-by date print as
//     a blank to be filled, as the notice always has. No date is computed here.
//   - A block that does not apply is dropped by the template's own {{#if}}: the emergency-work blocks (no D12 source yet) and the
//     storm cover sentence. The one line the draft says prints "only when the email is set" is dropped when it is not.
//   - Every page carries the draft's footer line, which holds the "(pending counsel)" mark and its meaning. No field says counsel
//     approved a notice, so the mark never comes off here.

export type NoticeKind = "door_to_door_notice" | "storm_notice";

export interface NoticePaperInput {
  /** noticesRequired(...).kinds: the forms this job needs, in print order. */
  readonly kinds: readonly NoticeKind[];
  /** The S49 block: the contractor's name, address and licence numbers as the contract prints them. */
  readonly contractor: S49Block;
  /** company.name: the company's display name; null prints "not set". */
  readonly companyDisplayName: string | null;
  /** company_legal_value company_phone and company_email; null prints "not set". */
  readonly companyPhone: string | null;
  readonly companyEmail: string | null;
  readonly agreementId: string;
  /** One name per customer signer, in order. At least one. */
  readonly signers: readonly Entered<string>[];
  readonly rulesPack: Pick<RulesPack, "version">;
  /** SHA-256 hex of a text; the caller owns the hash so this file stays pure. */
  readonly hash: (text: string) => string;
}

export interface NoticeWordingUsed {
  readonly kind: NoticeKind;
  readonly docId: string;
  readonly language: "en";
  readonly version: number;
  readonly fingerprint: string;
}

export interface NoticePaper {
  readonly lines: readonly AgreementLine[];
  /** The page count: three per signer per form. */
  readonly pages: number;
  /** The wording versions used, for the agreement document's wording record. */
  readonly wording: readonly NoticeWordingUsed[];
  /** The fingerprint printed on each form's pages (a hash of that form's printed text). */
  readonly printed: readonly { readonly kind: NoticeKind; readonly fingerprint: string }[];
}

/** Bold form lines: the statute asks 10 point boldface at least; the draft sets 12, which pushes the first notice's copy past its page. */
const BOLD = 11;
const BLANK = "____________________";
const NOT_SET = "not set";
const PAGE_SEPARATOR = "\n\n---\n\n";
const EMAIL_LINE = /^An electronic notice may be sent to /;

const setText = (v: string | null): string => (v === null || v.trim() === "" ? NOT_SET : v.normalize("NFC").trim());
function enteredText(name: string, v: Entered<string> | null): string {
  if (v === null) return NOT_SET;
  return setText(customerLine(name, v).value);
}

/** Markdown of one printed page to the lines the PDF prints. The first line starts a page unless it is the paper's first. */
function pageLines(text: string, breakBefore: boolean): AgreementLine[] {
  const out: AgreementLine[] = [];
  let gap = 0;
  let first = true;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "") {
      gap = 8;
      continue;
    }
    if (line === "---") continue;
    const pb = first && breakBefore ? { pageBreak: true as const } : {};
    first = false;
    const heading = /^## (.+)$/.exec(line);
    const whole = /^\*\*(.+)\*\*$/.exec(line);
    if (heading) out.push({ text: heading[1]!.replace(/\*\*/g, ""), size: 12, bold: true, gap: 12, ...pb });
    else if (whole && !whole[1]!.includes("**")) out.push({ text: whole[1]!, size: BOLD, bold: true, ...(gap > 0 ? { gap } : {}), ...pb });
    else out.push({ text: line.replace(/\*\*/g, "").replace("✂", "cut here"), ...(gap > 0 ? { gap } : {}), ...pb });
    gap = 0;
  }
  return out;
}

/**
 * The cancellation notices as one paper. Throws when no form or no signer is given, or on a field the template reads that
 * nothing here supplies (the renderer is strict).
 */
export function noticePaper(i: NoticePaperInput): NoticePaper {
  if (i.kinds.length === 0) throw new RangeError("A notice paper prints at least one form");
  if (i.signers.length === 0) throw new RangeError("A notice paper has at least one signer");
  if (typeof i.agreementId !== "string" || i.agreementId.trim() === "") throw new TypeError("The agreement has no id");
  const stormRequired = i.kinds.includes("storm_notice");
  const emailSet = i.companyEmail !== null && i.companyEmail.trim() !== "";
  const common = {
    pending_counsel: PENDING_COUNSEL_MARK.en,
    company_display_name: setText(i.companyDisplayName),
    seller_name: enteredText("legal name", i.contractor.legalName),
    seller_address: enteredText("address", i.contractor.address),
    company_phone: setText(i.companyPhone),
    company_email: setText(i.companyEmail),
    city_licence_number: enteredText("city license", i.contractor.cityLicense),
    state_excise_licence_number: enteredText("excise license", i.contractor.exciseLicense),
    agreement_number: i.agreementId,
    rules_pack_version: `v${i.rulesPack.version}`,
    // Written at execution (deadline_clock): a blank to be filled by hand, never a computed date.
    cancel_by_date: BLANK,
    transaction_date: BLANK,
    // No source yet (D12, the emergency authorization): the blocks that need it do not print.
    emergency_authorization_on_job: false,
    issued_with_emergency_authorization: false,
    storm_notice_required: stormRequired,
  } satisfies TemplateData;
  const names = i.signers.map((s) => enteredText("signer", s));
  const pagesPerForm = 3 * names.length;

  const lines: AgreementLine[] = [];
  const printed: { kind: NoticeKind; fingerprint: string }[] = [];
  const wording: NoticeWordingUsed[] = [];
  for (const kind of i.kinds) {
    const source = DOCUMENT_TEMPLATES[kind];
    const pagesFor = (fingerprint: string): string[] => {
      const pages: string[] = [];
      names.forEach((name, s) => {
        const at = (copy: 1 | 2, page: number) => {
          const data: TemplateData = {
            ...common,
            customer_name: name,
            copy_number: String(copy),
            copy_number_is_1: copy === 1,
            document_fingerprint: fingerprint,
            page: String(page),
            pages: String(pagesPerForm),
          };
          const text = renderTemplate(source, data).trim();
          const cut = text.indexOf(PAGE_SEPARATOR);
          if (cut < 0) throw new Error(`The ${kind} template has no page separator`);
          const footer = text.split("\n").slice(-2).join("\n");
          return { cover: `${text.slice(0, cut)}\n\n${footer}`, copy: text.slice(cut + PAGE_SEPARATOR.length) };
        };
        pages.push(at(1, 3 * s + 1).cover, at(1, 3 * s + 2).copy, at(2, 3 * s + 3).copy);
      });
      return pages;
    };
    const made = documentFingerprint((fp) => pagesFor(fp).join("\f"), i.hash);
    printed.push({ kind, fingerprint: made.fingerprint });
    made.text.split("\f").forEach((page, n) => {
      const kept = emailSet ? page : page.split("\n").filter((l) => !EMAIL_LINE.test(l.trim())).join("\n");
      lines.push(...pageLines(kept, lines.length > 0 || n > 0));
    });
    const row = DOCUMENT_WORDING_MANIFEST.find((r) => r.kind === kind && r.language === "en");
    if (!row) throw new Error(`No English wording version of ${kind}.`);
    wording.push({ kind, docId: row.docId, language: "en", version: row.version, fingerprint: row.fingerprint });
  }
  return { lines, pages: pagesPerForm * i.kinds.length, wording, printed };
}
