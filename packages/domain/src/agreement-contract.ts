import { type IsoDay, isIsoDay } from "./clocks";
import { CONTRACT_PAPER_SCHEMA, type AgreementLine, type ContractDocument, OWNER_CHECK_TEXT, sectionParts } from "./agreement-document";
import type { OwnerCheckSource } from "./agreement";
import { canonicalJson } from "./canonical";
import { PENDING_COUNSEL_MARK } from "./document-kinds";
import { type TemplateData, documentFingerprint, renderTemplate } from "./document-template";
import { DOCUMENT_TEMPLATES, DOCUMENT_WORDING_MANIFEST } from "./document-templates.generated";
import { type CustomerDocument, formatDocumentMoney, formatLongDay } from "./quote-document";
import type { RulesPack } from "./rules-pack";
import { type Cents, dollars } from "./units";
import { type Maybe, known, unknown } from "./unknown";

// A33b2: the agreement's contract printed from the drafted `agreement` template (A32b, English) through renderTemplate.
// Pure: no I/O, no clock (the caller passes the hash and the values the database holds).
//   - Class (a) values come from the typed contract and the quote document it was made from; class (b) values (the company's
//     signer, phone, email, display name, the job number, the warranty years) are passed in; class (c) values (nothing records them
//     yet) print "not set" (unknown is not zero, invariant 6), and the blocks that need a source nothing has do not print.
//   - The transaction date and the cancel-by date are written at execution: a blank to be filled, as the paper always had.
//   - The storm and insurance answers are not recorded on the job (A33c): they print "unknown". "Unknown counts as yes" for the storm
//     notice stays as the draft words it (listed for counsel); `stormNoticeRequired` is the same noticesRequired result the notice uses.
//   - The fingerprint is the hash of exactly the printed text. The page numbers are not in it: the PDF footer carries them.
//   - No constant ID prints; an unset constant reads "not set".

const NOT_SET = "not set";
const BLANK = "____________________";
/** The footer line's page tail: replaced by the PDF's own page footer, so the fingerprint does not cover a page number. */
const PAGE_TAIL = " · Page n of N";

export interface ContractPaperInput {
  /** The typed contract built from the same inputs (its footer, ids, parties and rules-pack line). */
  readonly contract: ContractDocument;
  /** The stored quote document the contract was made from: the structured sections, extras and exclusions. */
  readonly quote: CustomerDocument;
  readonly rulesPack: Pick<RulesPack, "version">;
  readonly ownerCheck: { readonly source: OwnerCheckSource; readonly on: IsoDay } | null;
  /** valid_until, "YYYY-MM-DD"; null while CLK-10 is unset. */
  readonly validUntil: IsoDay | null;
  /** company.name, company_legal_value company_phone, company_email, signer_name and signer_title; null prints "not set". */
  readonly companyDisplayName: string | null;
  readonly companyPhone: string | null;
  readonly companyEmail: string | null;
  readonly signerName: string | null;
  readonly signerTitle: string | null;
  /** project.job_number. */
  readonly jobNumber: number | null;
  /** company.labor_warranty_years. */
  readonly warrantyYears: number | null;
  /** noticesRequired(...).kinds includes the storm notice. */
  readonly stormNoticeRequired: boolean;
  /** SHA-256 hex of a text; the caller owns the hash so this file stays pure. */
  readonly hash: (text: string) => string;
}

export interface ContractWordingUsed {
  readonly kind: "agreement";
  readonly docId: string;
  readonly language: "en";
  readonly version: number;
  readonly fingerprint: string;
}

export interface ContractPaper {
  readonly lines: readonly AgreementLine[];
  /** The printed text, fingerprint included: fingerprintMatches(text, fingerprint, hash) holds. */
  readonly text: string;
  readonly fingerprint: string;
  readonly wording: readonly ContractWordingUsed[];
  /** The template data the paper was rendered with (without the fingerprint). */
  readonly data: TemplateData;
}

const setText = (v: string | null): string => (v === null || v.trim() === "" ? NOT_SET : v.normalize("NFC").trim());

const MONEY_TEXT = /^\$(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})$/;

/**
 * The extras' total, summed in cents from the quote version's own extra amounts ("$1,250.00"). Unknown when there is none to
 * sum or any amount does not read as an amount (unknown is not zero).
 */
export function extrasTotal(extras: readonly { readonly value: string }[]): Maybe<Cents> {
  if (extras.length === 0) return unknown("no extras");
  let sum = 0n;
  for (const e of extras) {
    const m = MONEY_TEXT.exec(e.value);
    if (!m) return unknown("an extra's amount is not an amount");
    sum += dollars(`${m[1]!.replace(/,/g, "")}.${m[2]!}`);
  }
  return known(sum);
}

/** A work-not-included line as "item: reason" (the quote prints excluded sections that way); a line with no ": " has no reason on record. */
function splitExcluded(line: string): { item: string; reason: string } {
  const at = line.indexOf(": ");
  return at < 0 ? { item: line, reason: "" } : { item: line.slice(0, at), reason: line.slice(at + 2) };
}

const EXCLUDED_LEAD = "The following is not part of this agreement:";
const OWNER_UNRECORDED = "- Ownership checked: not recorded on not recorded";
const TERMS_LINES = [/^Refund after a cancellation: /, /^Restocking charge: /];
/** The identity line's email part as it renders when the email is not set. */
const EMAIL_PART = /^(Phone .*?) · Email not set$/m;
const SIGNATURES_HEADING = "## 19. Signatures";

/**
 * The rendered text, adjusted line by line before the fingerprint (so the fingerprint covers what prints):
 *   - a work-not-included item with no reason prints the item only ("- Gutters"), as today's contract does, and an empty list prints
 *     "None listed." under the lead-in (the template's "- item: reason" would read "Gutters: not set" or print nothing);
 *   - no company email on record drops " · Email ..." from the header line;
 *   - no ownership check on record prints "Ownership checked: not recorded";
 *   - the refund and restocking terms today's contract prints, which the drafted agreement does not carry yet, print under "Terms" before the
 *     signatures, word for word from the typed contract (counsel list: add them to the agreement draft).
 */
function adjustPrinted(text: string, c: ContractDocument, data: TemplateData): string {
  const reasonless = new Set(
    (data.work_not_included as readonly { item: string; reason: string }[]).filter((w) => w.reason === "").map((w) => `- ${w.item}: `),
  );
  let out = text
    .split("\n")
    .map((l) => (reasonless.has(l) || reasonless.has(`${l} `) ? l.replace(/: ?$/, "") : l))
    .join("\n");
  if ((data.work_not_included as readonly unknown[]).length === 0) {
    if (!out.includes(`${EXCLUDED_LEAD}\n`)) throw new Error("The agreement template's work-not-included lead-in is missing");
    out = out.replace(`${EXCLUDED_LEAD}\n`, `${EXCLUDED_LEAD}\nNone listed.\n`);
  }
  out = out.replace(OWNER_UNRECORDED, "- Ownership checked: not recorded");
  // No company email on record: the header drops the email part ("Phone ..."), as the notice drops its email sentences (A33b1).
  if (data.company_email === NOT_SET) {
    if (!EMAIL_PART.test(out)) throw new Error("The agreement template's identity line has no email part");
    out = out.replace(EMAIL_PART, "$1");
  }
  const terms = c.terms.filter((t) => TERMS_LINES.some((re) => re.test(t)));
  if (terms.length !== TERMS_LINES.length) throw new Error("The contract is missing its refund or restocking term");
  if (!out.includes(`\n${SIGNATURES_HEADING}`)) throw new Error("The agreement template's signatures heading is missing");
  // Anchored at the start of a line, with a replacer function so no `$` in a term is read as a pattern.
  return out.replace(`\n${SIGNATURES_HEADING}`, () => `\n## Terms\n\n${terms.join("\n\n")}\n\n${SIGNATURES_HEADING}`);
}

/** The template data of the contract, before the fingerprint. */
export function contractData(i: ContractPaperInput): TemplateData {
  const c = i.contract;
  const extras = i.quote.extras;
  const total = extrasTotal(extras);
  return {
    pending_counsel: PENDING_COUNSEL_MARK.en,
    company_display_name: setText(i.companyDisplayName),
    seller_name: c.contractor.legalName,
    seller_address: c.contractor.address,
    company_phone: setText(i.companyPhone),
    company_email: setText(i.companyEmail),
    city_licence_number: c.contractor.cityLicense,
    state_excise_licence_number: c.contractor.exciseLicense,
    // Written at execution: a blank to be filled by hand, never a computed date.
    transaction_date: BLANK,
    cancel_by_date: BLANK,
    agreement_number: c.heading.agreementId,
    job_number: i.jobNumber === null ? NOT_SET : String(i.jobNumber),
    quote_version_number: c.heading.versionNumber,
    quote_approved_on: setText(i.quote.heading.dated),
    quote_fingerprint: c.heading.quoteSha256,
    property_address: c.parties.property,
    signers: c.parties.signers.map((s) => ({ name: s.name, relationship: s.relationship })),
    owner_check_source: i.ownerCheck === null ? "not recorded" : OWNER_CHECK_TEXT[i.ownerCheck.source],
    owner_check_date: i.ownerCheck === null ? "not recorded" : formatLongDay(i.ownerCheck.on),
    sections: i.quote.sections.map((s) => {
      const p = sectionParts(s);
      return { section_name: p.name, system: p.system, squares: p.squares, pitch: p.pitch };
    }),
    // No source yet (nothing on the quote or the job records a product, a colour, material lines or a selection): "not set", or the block does not print.
    product: NOT_SET,
    colour: NOT_SET,
    material_lines: [],
    items_to_choose: NOT_SET,
    extras_none: extras.length === 0,
    extras_set: extras.length > 0,
    extras: extras.map((e) => ({ extra_name: e.name, extra_amount: e.value })),
    extras_total: total.known ? formatDocumentMoney(total) : NOT_SET,
    work_not_included: c.scope.workNotIncluded.map((w) => {
      const s = splitExcluded(w);
      return { item: s.item, reason: s.reason };
    }),
    roof_price: c.scope.roof ?? c.scope.price,
    // The taxes treatment and the material price-change rule are unset constants: the template's own "not set" wording.
    excise_line: NOT_SET,
    total_price: c.scope.price,
    // The payment schedule is entered after execution (T14): the template's "Payment schedule: not set" line.
    payment_schedule_set: false,
    installments: [],
    estimated_work_days: NOT_SET,
    estimated_completion: NOT_SET,
    permit_fee_treatment: NOT_SET,
    hidden_condition_prices_set: false,
    hidden_condition_prices: [],
    hidden_condition_limit: NOT_SET,
    material_price_change_rule: NOT_SET,
    disposal_treatment: NOT_SET,
    warranty_term: i.warrantyYears === null ? NOT_SET : `${i.warrantyYears} ${i.warrantyYears === 1 ? "year" : "years"}`,
    manufacturer_registration: NOT_SET,
    storm_answer: "unknown",
    insurance_answer: "unknown",
    insurance_funded: false,
    storm_notice_required: i.stormNoticeRequired,
    selection_sheet: false,
    selection_sheet_date: NOT_SET,
    price_valid_until: i.validUntil === null ? NOT_SET : formatLongDay(i.validUntil),
    company_signer_name: setText(i.signerName),
    company_signer_role: setText(i.signerTitle),
    rules_pack_version: `v${i.rulesPack.version}`,
    // The footer line's page tail is replaced by the PDF footer (outside the fingerprint).
    page: "n",
    pages: "N",
  };
}

/** The statutory cancel statement (SDCL 37-24-5.3(1)): it prints in immediate proximity to the customer's signature line, so it never ends a page alone. */
const STATEMENT = /^YOU, THE BUYER, MAY CANCEL /;

/** Markdown of the printed paper to the lines the PDF prints. */
export function paperLines(text: string): AgreementLine[] {
  const out: AgreementLine[] = [];
  let gap = 0;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "") {
      gap = 8;
      continue;
    }
    if (line === "---") {
      gap = 16;
      continue;
    }
    const g = gap > 0 ? { gap } : {};
    const title = /^# (.+)$/.exec(line);
    const heading = /^## (.+)$/.exec(line);
    const whole = /^\*\*(.+)\*\*$/.exec(line);
    if (title) out.push({ text: title[1]!, size: 16, bold: true, gap: 12 });
    else if (heading) out.push({ text: heading[1]!.replace(/\*\*/g, ""), size: 12, bold: true, gap: 12 });
    else if (whole && !whole[1]!.includes("**")) out.push({ text: whole[1]!, size: 11, bold: true, ...g, ...(STATEMENT.test(whole[1]!) ? { keepWithNext: true as const } : {}) });
    else if (line.startsWith("Lines marked pending counsel")) out.push({ text: line, size: 8, ...g });
    else out.push({ text: line.replace(/\*\*/g, ""), ...g });
    gap = 0;
  }
  return out;
}

/** The contract as one paper from the agreement template. Throws on a value the template reads that nothing supplies (the renderer is strict). */
export function contractPaper(i: ContractPaperInput): ContractPaper {
  if (i.validUntil !== null && !isIsoDay(i.validUntil)) throw new RangeError("valid_until is YYYY-MM-DD");
  const data = contractData(i);
  const source = DOCUMENT_TEMPLATES.agreement;
  const render = (fingerprint: string): string => {
    const text = adjustPrinted(renderTemplate(source, { ...data, document_fingerprint: fingerprint }).trim(), i.contract, data);
    if (!text.includes(PAGE_TAIL)) throw new Error("The agreement template's footer has no page tail");
    return text.replace(PAGE_TAIL, "");
  };
  const made = documentFingerprint(render, i.hash);
  const row = DOCUMENT_WORDING_MANIFEST.find((r) => r.kind === "agreement" && r.language === "en");
  if (!row) throw new Error("No English wording version of agreement.");
  return {
    lines: paperLines(made.text),
    text: made.text,
    fingerprint: made.fingerprint,
    wording: [{ kind: "agreement", docId: row.docId, language: "en", version: row.version, fingerprint: row.fingerprint }],
    data,
  };
}

/**
 * The stored /2 contract's canonical text: the typed contract (readers read its `.contractor`) under the /2 schema, plus the printed paper
 * (template data, text, fingerprint, wording). contractFromCanonical decodes it back to the typed contract.
 */
export function contractPaperToCanonical(typed: ContractDocument, paper: ContractPaper): string {
  return canonicalJson({
    ...typed,
    schema: CONTRACT_PAPER_SCHEMA,
    paper: { data: paper.data, text: paper.text, fingerprint: paper.fingerprint, wording: paper.wording },
  });
}
