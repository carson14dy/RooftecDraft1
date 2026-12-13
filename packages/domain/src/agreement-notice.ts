import type { AgreementLine, S49Block } from "./agreement-document";
import { type PaperWords, paperWords } from "./agreement-words";
import { PENDING_COUNSEL_MARK, type PaperLanguage } from "./document-kinds";
import { type TemplateData, documentFingerprint, renderTemplate } from "./document-template";
import { DOCUMENT_TEMPLATES, DOCUMENT_TEMPLATES_ES, DOCUMENT_WORDING_MANIFEST } from "./document-templates.generated";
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
//     storm cover sentence. The two sentences the drafts say do not print when the email is unknown (the door-to-door line "An
//     electronic notice may be sent to ..." and the storm cover's "We also accept an email to ...") are dropped from each page BEFORE
//     the fingerprint is computed, so the fingerprint printed on a form is the hash of exactly the text stored for it (printed[].text).
//   - The company phone is never unknown (the drafts' field tables): a missing phone refuses the build (NoticeMissingValueError).
//   - A form page that does not fit one PDF page (a very long address or name) refuses the build (NoticeLayoutError) when the caller
//     passes the page measure; the domain stays pure.
//   - Every page carries the draft's footer line, which holds the "(pending counsel)" mark and its meaning. No field says counsel
//     approved a notice, so the mark never comes off here.

export type NoticeKind = "door_to_door_notice" | "storm_notice";

export interface NoticePaperInput {
  /**
   * A33b3: the language the notices print in (paperLanguageFor, the gate's own function, on the sale's language). Omitted: English.
   * A Spanish notice prints from the Spanish template and records the Spanish wording version; it is a practice copy.
   */
  readonly language?: PaperLanguage;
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
  /** True when these lines (one form page) lay out on a single PDF page; the server passes its PDF layout. Omitted: not checked. */
  readonly fitsOnePage?: (lines: readonly AgreementLine[]) => boolean;
  /** True when this licence footer line, with the agreement's footer and the page number, fits one PDF footer line. Omitted: not checked. */
  readonly fitsFooter?: (licenceFooter: string) => boolean;
}

/** A value the paper cannot be prepared without; `fields` names it as the settings call it. */
export class NoticeMissingValueError extends RangeError {
  readonly fields: readonly string[];
  constructor(fields: readonly string[]) {
    super(`The notice cannot be prepared until ${fields.join(", ")} is set.`);
    this.name = "NoticeMissingValueError";
    this.fields = fields;
  }
}

/** The forms by the name a person knows them by. */
export const NOTICE_FORM_NAME: Readonly<Record<NoticeKind, string>> = { door_to_door_notice: "door-to-door", storm_notice: "storm" };

/**
 * A form page would run past one PDF page, or the licence footer past one line; `fields` names the longest entry on it
 * and `form` the form (null: the footer, which every form's pages share).
 */
export class NoticeLayoutError extends RangeError {
  readonly fields: readonly string[];
  readonly page: number;
  readonly form: NoticeKind | null;
  constructor(fields: readonly string[], page: number, form: NoticeKind | null = null) {
    const where = form === null ? "The licence footer of the notice" : `Page ${page} of the ${NOTICE_FORM_NAME[form]} notice form`;
    super(`${where} does not fit on one ${form === null ? "line" : "page"}; shorten ${fields.join(", ")}.`);
    this.name = "NoticeLayoutError";
    this.fields = fields;
    this.page = page;
    this.form = form;
  }
}

export interface NoticeWordingUsed {
  readonly kind: NoticeKind;
  readonly docId: string;
  readonly language: PaperLanguage;
  readonly version: number;
  readonly fingerprint: string;
}

export interface NoticePaper {
  readonly lines: readonly AgreementLine[];
  /** The page count: three per signer per form. */
  readonly pages: number;
  /** The wording versions used, for the agreement document's wording record. */
  readonly wording: readonly NoticeWordingUsed[];
  /**
   * The fingerprint printed on each form's pages and the rendered text that carries it, pages joined by a form feed: the text of the
   * form as it prints (fingerprint included), so fingerprintMatches(text, fingerprint, hash) holds on what is stored.
   */
  readonly printed: readonly { readonly kind: NoticeKind; readonly fingerprint: string; readonly text: string }[];
  /** The licence numbers as one footer line, for the PDF footer of every page (the copy pages carry no licence numbers of their own). */
  readonly licenceFooter: string;
}

/** Bold form lines: the statute asks 10 point boldface at least; the draft sets 12, which pushes the first notice's copy past its page. */
const BOLD = 11;
/** The Spanish notices print at 10 pt, the statutory minimum: their copy pages do not fit one page at 11 (docs/changes/2026-12-13-A33b3.md). */
const BOLD_ES = 10;
const BLANK = "____________________";
const PAGE_SEPARATOR = "\n\n---\n\n";
/**
 * What the drafts' field tables say does not print when the email is unknown: the door-to-door line, and the storm cover's inline
 * sentence as it renders when the email is not set. The matchers are the paper language's own (a Spanish page is not matched by an English one).
 */
const dropUnsetEmail = (text: string, w: PaperWords): string =>
  text.split("\n").filter((l) => !w.noticeEmailLine.test(l.trim())).join("\n").replace(w.noticeEmailSentence, "");

const setText = (v: string | null, notSet: string): string => (v === null || v.trim() === "" ? notSet : v.normalize("NFC").trim());
function enteredText(name: string, v: Entered<string> | null, notSet: string): string {
  if (v === null) return notSet;
  return setText(customerLine(name, v).value, notSet);
}

/** Markdown of one printed page to the lines the PDF prints. The first line starts a page unless it is the paper's first. */
function pageLines(text: string, breakBefore: boolean, bold: number): AgreementLine[] {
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
    else if (whole && !whole[1]!.includes("**")) out.push({ text: whole[1]!, size: bold, bold: true, ...(gap > 0 ? { gap } : {}), ...pb });
    else out.push({ text: line.replace(/\*\*/g, "").replace("✂", "cut here"), ...(gap > 0 ? { gap } : {}), ...pb });
    gap = 0;
  }
  return out;
}

/** The names of the longest entry whose value appears on the page text. */
function longestOn(page: string, entries: readonly [string, string][], notSet: string): string[] {
  const here = entries.filter(([, v]) => v !== notSet && page.includes(v)).sort((a, b) => b[1].length - a[1].length);
  return here.length > 0 ? [here[0]![0]] : entries.map(([f]) => f);
}

/**
 * The cancellation notices as one paper. Throws when no form or no signer is given, or on a field the template reads that
 * nothing here supplies (the renderer is strict).
 */
export function noticePaper(i: NoticePaperInput): NoticePaper {
  const language: PaperLanguage = i.language ?? "en";
  const w = paperWords(language);
  const templates = language === "es" ? DOCUMENT_TEMPLATES_ES : DOCUMENT_TEMPLATES;
  const NOT_SET = w.notSet;
  if (i.kinds.length === 0) throw new RangeError("A notice paper prints at least one form");
  if (i.signers.length === 0) throw new RangeError("A notice paper has at least one signer");
  if (typeof i.agreementId !== "string" || i.agreementId.trim() === "") throw new TypeError("The agreement has no id");
  if (i.companyPhone === null || i.companyPhone.trim() === "") throw new NoticeMissingValueError(["company_phone"]);
  const stormRequired = i.kinds.includes("storm_notice");
  const emailSet = i.companyEmail !== null && i.companyEmail.trim() !== "";
  const common = {
    pending_counsel: PENDING_COUNSEL_MARK[language],
    company_display_name: setText(i.companyDisplayName, NOT_SET),
    seller_name: enteredText("legal name", i.contractor.legalName, NOT_SET),
    seller_address: enteredText("address", i.contractor.address, NOT_SET),
    company_phone: setText(i.companyPhone, NOT_SET),
    company_email: setText(i.companyEmail, NOT_SET),
    city_licence_number: enteredText("city license", i.contractor.cityLicense, NOT_SET),
    state_excise_licence_number: enteredText("excise license", i.contractor.exciseLicense, NOT_SET),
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
  // The licence numbers as one footer line, for the PDF footer of every page (the copy pages carry none of their own).
  const licenceFooter = w.licenceFooter(common.city_licence_number, common.state_excise_licence_number);
  if (i.fitsFooter && !i.fitsFooter(licenceFooter)) throw new NoticeLayoutError(["cityLicenseNo", "exciseLicenseNo"], 0, null);
  const names = i.signers.map((s) => enteredText("signer", s, NOT_SET));
  const pagesPerForm = 3 * names.length;
  // The entries that can be long, by the name the caller knows them by, for a layout refusal.
  const entries: [string, string][] = [
    ["legalAddress", common.seller_address],
    ["legalName", common.seller_name],
    ["name", common.company_display_name],
    ...names.map((n, k): [string, string] => [`signers[${k}]`, n]),
  ];

  const lines: AgreementLine[] = [];
  const printed: { kind: NoticeKind; fingerprint: string; text: string }[] = [];
  const wording: NoticeWordingUsed[] = [];
  for (const kind of i.kinds) {
    const source = templates[kind];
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
          const keep = (t: string) => (emailSet ? t : dropUnsetEmail(t, w));
          return { cover: keep(`${text.slice(0, cut)}\n\n${footer}`), copy: keep(text.slice(cut + PAGE_SEPARATOR.length)) };
        };
        pages.push(at(1, 3 * s + 1).cover, at(1, 3 * s + 2).copy, at(2, 3 * s + 3).copy);
      });
      return pages;
    };
    const made = documentFingerprint((fp) => pagesFor(fp).join("\f"), i.hash);
    printed.push({ kind, fingerprint: made.fingerprint, text: made.text });
    made.text.split("\f").forEach((page, n) => {
      const laid = pageLines(page, lines.length > 0 || n > 0, language === "es" ? BOLD_ES : BOLD);
      if (i.fitsOnePage && !i.fitsOnePage(laid)) throw new NoticeLayoutError(longestOn(page, entries, NOT_SET), n + 1, kind);
      lines.push(...laid);
    });
    const row = DOCUMENT_WORDING_MANIFEST.find((r) => r.kind === kind && r.language === language);
    if (!row) throw new Error(`No ${language === "es" ? "Spanish" : "English"} wording version of ${kind}.`);
    wording.push({ kind, docId: row.docId, language, version: row.version, fingerprint: row.fingerprint });
  }
  return { lines, pages: pagesPerForm * i.kinds.length, wording, printed, licenceFooter };
}
