import type { OwnerCheckSource, PaperOfRecord, SignatureMethod, SignerRelationship } from "./agreement";
import { type IsoDay, type LocalTime, type WalkedDay, formatShortDay, formatWeekdayDay, isIsoDay, localTimeText } from "./clocks";
import { type CapabilityMode, satisfiesGate } from "./evidence";
import { paperWords } from "./agreement-words";
import type { PaperLanguage } from "./document-kinds";
import { type Entered, customerLine } from "./labels";
import { type CustomerDocument, DOCUMENT_SCHEMA, type DocumentLine, type DocumentSection, TAXES_TERM, formatLongDay, printableText } from "./quote-document";
import type { RulesPack } from "./rules-pack";
import type { Maybe } from "./unknown";

// The agreement's three documents (T13; S24, S49, C12, C13, R8, invariants 2 and 3): the contract, the two-copy
// notice of cancellation, and the execution record. Each is built only from the stored customer quote document
// (decoded, never rebuilt from today's code), entered values (the S49 identity block, signer names, the
// property) and facts the server reads from SQL (local times, hashes). No cost, rate, margin or internal figure
// can reach them: the parameter types exclude them, and every typed value passes customerLine() (R8). Unset
// values print "not set" or "not yet set" with their constant ID, never 0 or $0.00. Every clause counsel has
// not approved ends in " - pending counsel" (PENDING_COUNSEL); where the spec gives a rule only by name, the
// clause reads "wording not yet written - pending counsel": no legal language is invented here. Generated
// wording is ASCII; typed text is composed (NFC) and prints in WinAnsi Helvetica.

export const CONTRACT_SCHEMA = "rooftec.contract/1";
/** A33b2: the contract once it prints from the agreement template (migration 114). Its JSON is the typed contract's (so readers still read `.contractor`) plus the printed paper. */
export const CONTRACT_PAPER_SCHEMA = "rooftec.contract/2";
export const NOTICE_SCHEMA = "rooftec.cancellation-notice/1";
export const EXECUTION_SCHEMA = "rooftec.execution-record/1";

/** The one label on every clause counsel has not approved (G10, T13). */
export const PENDING_COUNSEL = "pending counsel";
const PENDING = ` - ${PENDING_COUNSEL}`;
const NOT_WRITTEN = `wording not yet written${PENDING}`;
/** The label's meaning, printed on the contract, on each notice copy and on the execution record (review F33). */
export const FOOTNOTE = "Lines marked pending counsel are not reviewed by counsel and are not final terms.";

/** S49: the contractor identity block, from the Company record. A null value prints "not set". */
export interface S49Block {
  readonly legalName: Entered<string> | null;
  readonly address: Entered<string> | null;
  readonly cityLicense: Entered<string> | null;
  readonly exciseLicense: Entered<string> | null;
  /** A18b: the signature block ("X LLC, by Y, Member"), when the company's legal settings give one. Every document's contractor block may carry it. */
  readonly signature?: Entered<string> | null;
}

/** The S49 block as it prints. */
export interface ContractorText {
  readonly legalName: string;
  readonly address: string;
  readonly cityLicense: string;
  readonly exciseLicense: string;
  readonly signature?: string;
}

/** Type-only brands: each document comes from its builder or the strict decoder, never a literal. */
declare const contractBrand: unique symbol;
declare const noticeBrand: unique symbol;
declare const executionBrand: unique symbol;

export interface ContractDocument {
  readonly schema: typeof CONTRACT_SCHEMA;
  readonly contractor: ContractorText;
  readonly heading: {
    readonly title: string;
    readonly agreementId: string;
    readonly versionNumber: string;
    readonly quoteSha256: string;
    readonly rulesPack: string;
  };
  readonly parties: {
    readonly property: string;
    readonly signers: readonly { readonly name: string; readonly relationship: string }[];
    readonly ownerCheck: string;
  };
  readonly scope: {
    readonly sections: readonly string[];
    readonly extras: readonly string[];
    /** The quote's roof price before its extras, or "not set"; null when the quote has no extras (review F7). */
    readonly roof: string | null;
    /** The quote's total, or "not set". */
    readonly price: string;
    readonly workNotIncluded: readonly string[];
  };
  readonly terms: readonly string[];
  readonly footer: string;
  readonly [contractBrand]: true;
}

export interface NoticeDocument {
  readonly schema: typeof NOTICE_SCHEMA;
  readonly contractor: ContractorText;
  readonly agreementId: string;
  readonly versionNumber: string;
  /** The rights, the mailbox rule and the refund terms: each ends " - pending counsel". */
  readonly clauses: readonly string[];
  /** SDCL 37-24-51's 10-point boldface statement: not yet written. */
  readonly statutory: string;
  readonly rulesPack: string;
  readonly footer: string;
  readonly [noticeBrand]: true;
}

export interface ExecutionSignerText {
  readonly name: string;
  readonly relationship: string;
  readonly method: string;
  readonly mode: string;
  readonly signedAt: string;
  readonly acknowledgedAt: string;
  readonly returnedFile: string;
  readonly eRecordsConsent: string;
}

export interface ExecutionRecord {
  readonly schema: typeof EXECUTION_SCHEMA;
  readonly contractor: ContractorText;
  readonly reference: {
    readonly agreementId: string;
    readonly versionNumber: string;
    readonly quoteSha256: string;
    readonly contractSha256: string;
    readonly noticeSha256: string;
    readonly paperOfRecord: string;
  };
  readonly signers: readonly ExecutionSignerText[];
  readonly oralNotice: string;
  readonly countersigner: string;
  readonly executedAt: string;
  /** The SD and FTC windows and the hold, each ending " - pending counsel". */
  readonly clocks: readonly string[];
  readonly rulesPack: string;
  readonly footer: string;
  readonly [executionBrand]: true;
}

/**
 * A printed line; a pageBreak line starts a new page (the notice's second copy); a keepWithNext line stays on the page of the line after it
 * (A33b2: the cancel statement and the signature line). The same shape as the server's PdfLine.
 */
export type AgreementLine = DocumentLine & { readonly pageBreak?: true; readonly keepWithNext?: true };

// ---------- shared helpers

const HEX64 = /^[0-9a-f]{64}$/;

function assertSha(what: string, sha: string): void {
  if (!HEX64.test(sha)) throw new RangeError(`${what} is a SHA-256 in lowercase hex`);
}

function assertId(what: string, id: string): void {
  if (typeof id !== "string" || id.trim() === "") throw new TypeError(`${what} has no id`);
}

function assertVersion(n: bigint): string {
  if (typeof n !== "bigint" || n < 1n) throw new RangeError("A version number is a whole number from 1");
  return n.toString();
}

/** Typed text as it prints: composed (NFC). */
const nfc = (text: string): string => text.normalize("NFC");

/** An entered value as it prints, or "not set" (S49: unknown values are never invented). */
function enteredOrNotSet(name: string, value: Entered<string> | null): string {
  if (value === null) return "not set";
  const text = nfc(customerLine(name, value).value).trim();
  return text === "" ? "not set" : text;
}

export function contractorText(c: S49Block): ContractorText {
  return {
    legalName: enteredOrNotSet("legal name", c.legalName),
    address: enteredOrNotSet("address", c.address),
    cityLicense: enteredOrNotSet("City license no.", c.cityLicense),
    exciseLicense: enteredOrNotSet("SD excise license no.", c.exciseLicense),
    ...(c.signature ? { signature: enteredOrNotSet("signature", c.signature) } : {}),
  };
}

const RELATIONSHIP_TEXT: Readonly<Record<SignerRelationship, string>> = {
  owner: "owner",
  co_owner: "co-owner",
  tenant: "tenant (not an owner)",
  other_non_owner: "other signer (not an owner)",
};

export const OWNER_CHECK_TEXT: Readonly<Record<OwnerCheckSource, string>> = {
  county_record: "county record",
  deed: "deed",
  owner_statement: "owner's statement",
};

const METHOD_TEXT: Readonly<Record<SignatureMethod, string>> = {
  pdf_returned: "signed PDF returned",
  paper_in_person: "paper signed in person",
  signing_page: "signing page",
};

const PAPER_TEXT: Readonly<Record<PaperOfRecord, string>> = {
  rooftec_pdf: "Rooftec's PDF",
  other_paper: "other paper",
};

/** "1st", "2nd", "3rd", "10th": business-day counts from the pack, never typed into wording. */
function ordinal(n: bigint): string {
  const tens = n % 100n;
  const ones = n % 10n;
  const suffix = tens >= 11n && tens <= 13n ? "th" : ones === 1n ? "st" : ones === 2n ? "nd" : ones === 3n ? "rd" : "th";
  return `${n.toString()}${suffix}`;
}

/** "Rules pack v0.1 - pending counsel", or "Rules pack v0.2 - signed by <name>": printed on every document and shown on screen. */
export function rulesPackLine(pack: Pick<RulesPack, "version" | "counsel" | "signedBy">): string {
  return pack.counsel === "signed" ? `Rules pack v${pack.version} - signed by ${pack.signedBy ?? "counsel"}` : `Rules pack v${pack.version}${PENDING}`;
}

/** "Agreement 3f2a9c1b - quote v2 - 5be0c4a1f2d3": printed at the foot of every page. */
export function agreementFooter(i: { readonly agreementId: string; readonly versionNumber: bigint; readonly quoteSha256: string }): string {
  assertId("The agreement", i.agreementId);
  assertSha("The quote document hash", i.quoteSha256);
  return `Agreement ${i.agreementId.slice(0, 8)} - quote v${assertVersion(i.versionNumber)} - ${i.quoteSha256.slice(0, 12)}`;
}

/** The SD and FTC rights, worded only from the pack's rules (CLK-3, CLK-4). */
function sdRight(pack: RulesPack): string {
  const h = pack.sdElapsedHours.toString();
  return `South Dakota right to cancel: within ${h} hours after the agreement is executed, and separately within ${h} hours after an insurer denies the claim`;
}

function ftcRight(pack: RulesPack): string {
  return `Federal right to cancel: until midnight ending the ${ordinal(pack.ftcBusinessDays)} business day after the transaction; Saturdays count, Sundays and federal holidays do not`;
}

function refundTerm(pack: RulesPack): string {
  return `Refund after a cancellation: within ${pack.refundBusinessDays.toString()} business days${PENDING}`;
}

// ---------- the contract

/** A quote section's printed pieces: the contract's scope line is "<name>: <system>, <squares>, <pitch>"; the template prints the same pieces. */
export function sectionParts(
  s: DocumentSection,
  language: PaperLanguage = "en",
): { readonly name: string; readonly system: string; readonly squares: string; readonly pitch: string } {
  if (language === "es") {
    // A33b3: "net area not known" and "pitch not measured" have no Spanish source: they print as they are and are listed (docs/changes/2026-12-13-A33b3.md).
    const w = paperWords("es");
    const squares = s.squares !== null ? `${s.squares.value} ${w.squares}` : s.areaRecorded ? "net area not known" : w.areaNotMeasured;
    const pitch = s.pitch === null ? "pitch not measured" : `${w.pitchWord} ${s.pitch.value}`;
    return { name: s.name, system: s.system, squares, pitch };
  }
  const squares = s.squares !== null ? `${s.squares.value} squares` : s.areaRecorded ? "net area not known" : "area not measured";
  const pitch = s.pitch === null ? "pitch not measured" : `pitch ${s.pitch.value}`;
  return { name: s.name, system: s.system, squares, pitch };
}

/** A quote section as the contract's scope prints it: the same text as the quote document's section line. */
function sectionText(s: DocumentSection): string {
  const p = sectionParts(s);
  return `${p.name}: ${p.system}, ${p.squares}, ${p.pitch}`;
}

export interface ContractInput {
  /** The version's stored customer document, decoded with documentFromCanonical(). */
  readonly quote: CustomerDocument;
  readonly versionNumber: bigint;
  /** The SHA-256 of the stored quote PDF (estimate_version.document_sha256). */
  readonly quoteSha256: string;
  readonly agreementId: string;
  readonly rulesPack: RulesPack;
  readonly contractor: S49Block;
  readonly signers: readonly { readonly name: Entered<string>; readonly relationship: SignerRelationship }[];
  readonly ownerCheck: { readonly source: OwnerCheckSource; readonly on: IsoDay } | null;
  readonly propertyText: Entered<string> | null;
  /** valid_until, "YYYY-MM-DD"; null while CLK-10 is unset. */
  readonly validUntil: IsoDay | null;
}

/**
 * The contract (S24, C13, S49). Scope and price come from the stored quote document; the terms print every
 * unset value as not set with its constant ID, and every term ends " - pending counsel".
 */
export function contractDocument(i: ContractInput): ContractDocument {
  if (i.quote.schema !== DOCUMENT_SCHEMA) throw new TypeError(`Not a customer quote document: ${String(i.quote.schema)}`);
  const version = assertVersion(i.versionNumber);
  if (i.quote.heading.version !== version) throw new RangeError(`The quote document is version ${i.quote.heading.version}, not ${version}`);
  assertSha("The quote document hash", i.quoteSha256);
  assertId("The agreement", i.agreementId);
  if (i.signers.length === 0) throw new RangeError("An agreement has at least one signer");
  if (i.validUntil !== null && !isIsoDay(i.validUntil)) throw new RangeError("valid_until is YYYY-MM-DD");
  if (i.ownerCheck !== null && !isIsoDay(i.ownerCheck.on)) throw new RangeError("The ownership check day is YYYY-MM-DD");
  const pack = i.rulesPack;
  const doc: Omit<ContractDocument, typeof contractBrand> = {
    schema: CONTRACT_SCHEMA,
    contractor: contractorText(i.contractor),
    heading: {
      title: "Roof replacement agreement",
      agreementId: i.agreementId,
      versionNumber: version,
      quoteSha256: i.quoteSha256,
      rulesPack: rulesPackLine(pack),
    },
    parties: {
      property: i.propertyText === null ? "address not recorded" : nfc(customerLine("property", i.propertyText).value),
      signers: i.signers.map((s) => ({ name: nfc(customerLine("signer", s.name).value), relationship: RELATIONSHIP_TEXT[s.relationship] })),
      ownerCheck: i.ownerCheck === null ? "not recorded" : `${OWNER_CHECK_TEXT[i.ownerCheck.source]} on ${formatLongDay(i.ownerCheck.on)}`,
    },
    scope: {
      sections: i.quote.sections.map(sectionText),
      extras: i.quote.extras.map((e) => `${e.name}: ${e.value}`),
      // As the quote prints it: the roof price before the extras, so the lines add up to the total (review F7).
      roof: i.quote.extras.length > 0 ? (i.quote.price.roof?.value ?? "not set") : null,
      price: i.quote.price.total?.value ?? "not set",
      workNotIncluded: [...i.quote.workNotIncluded],
    },
    terms: [
      `Price valid until: ${i.validUntil === null ? "not yet set (CLK-10)" : formatLongDay(i.validUntil)}${PENDING}`,
      `Material price changes: not yet set (CLK-11)${PENDING}`,
      `Hidden conditions (for example, deck sheets): unit prices and limit not yet set (PRC-10)${PENDING}`,
      `${TAXES_TERM}${PENDING}`,
      `Payment schedule: three installments (deposit, progress, final); amounts and due days not set (MNY-7)${PENDING}`,
      `Storm-damage scope: ${NOT_WRITTEN}`,
      `${sdRight(pack)}; see the attached two-copy notice${PENDING}`,
      `${ftcRight(pack)}; see the attached two-copy notice${PENDING}`,
      `Mailbox rule: ${NOT_WRITTEN}`,
      refundTerm(pack),
      `Restocking charge: amount not set${PENDING}`,
      `Emergency-repair charge: amount not set${PENDING}`,
      `Times are Central time (${pack.timeZone})${PENDING}`,
    ],
    footer: agreementFooter({ agreementId: i.agreementId, versionNumber: i.versionNumber, quoteSha256: i.quoteSha256 }),
  };
  return doc as ContractDocument;
}

// ---------- the notice of cancellation

export interface NoticeInput {
  readonly contractor: S49Block;
  readonly agreementId: string;
  readonly versionNumber: bigint;
  readonly quoteSha256: string;
  readonly rulesPack: RulesPack;
}

/**
 * The notice of cancellation (S24, SDCL 37-24-51, 16 CFR 429.1): one notice printed as two identical copies, with
 * the contractor's name and address to send to. The transaction day and the cancel-by day are blanks filled in
 * by hand; the computed days print on the execution record (counsel confirms this meets both rules).
 */
export function noticeDocument(i: NoticeInput): NoticeDocument {
  assertId("The agreement", i.agreementId);
  const pack = i.rulesPack;
  const doc: Omit<NoticeDocument, typeof noticeBrand> = {
    schema: NOTICE_SCHEMA,
    contractor: contractorText(i.contractor),
    agreementId: i.agreementId,
    versionNumber: assertVersion(i.versionNumber),
    clauses: [`${sdRight(pack)}${PENDING}`, `${ftcRight(pack)}${PENDING}`, `Mailbox rule: ${NOT_WRITTEN}`, refundTerm(pack)],
    statutory: `Statutory statement (SDCL 37-24-51; 16 CFR 429.1): ${NOT_WRITTEN}`,
    rulesPack: rulesPackLine(pack),
    footer: agreementFooter({ agreementId: i.agreementId, versionNumber: i.versionNumber, quoteSha256: i.quoteSha256 }),
  };
  return doc as NoticeDocument;
}

// ---------- the execution record

export interface ExecutionSigner {
  readonly name: Entered<string>;
  readonly relationship: SignerRelationship;
  readonly method: SignatureMethod;
  /** Only manual or live evidence executes (invariant 10); a simulated signature is refused here. */
  readonly mode: CapabilityMode;
  /** The signing time the evidence states, in CLK-1. */
  readonly signedAt: LocalTime;
  readonly acknowledgedAt: LocalTime | null;
  readonly returnedFileSha256: string | null;
  /** The manual e-records consent, or null when the signer signed on paper. */
  readonly eRecordsConsentAt: LocalTime | null;
}

export interface ExecutionInput {
  readonly contractor: S49Block;
  readonly agreementId: string;
  readonly versionNumber: bigint;
  readonly quoteSha256: string;
  readonly contractSha256: string;
  readonly noticeSha256: string;
  readonly paperOfRecord: PaperOfRecord;
  readonly signers: readonly ExecutionSigner[];
  readonly oralNotice: { readonly by: Entered<string>; readonly at: LocalTime } | null;
  readonly countersigner: Entered<string>;
  /** executed_at: the database time of the countersignature and execution, in CLK-1. */
  readonly executedAt: LocalTime;
  readonly clocks: {
    /** null: an agreement frozen unknown has no state window (migration 340); the record says it is not set. */
    readonly sdEndsAt: LocalTime | null;
    readonly ftc: Maybe<{ readonly days: readonly WalkedDay[]; readonly lastDay: IsoDay }>;
    readonly holdRelease: Maybe<LocalTime>;
  };
  readonly rulesPack: Pick<RulesPack, "version" | "counsel" | "signedBy">;
}

const SKIP_TEXT: Readonly<Record<WalkedDay["kind"], string>> = {
  business: "",
  sunday: "skipped (Sunday)",
  holiday: "skipped (federal holiday)",
  observed_holiday: "skipped (observed federal holiday, pending counsel)",
};

function walkText(days: readonly WalkedDay[]): string {
  return days.map((d) => `${formatShortDay(d.day)} ${d.n === null ? SKIP_TEXT[d.kind] : `day ${d.n.toString()}`}`).join("; ");
}

/** The execution record (§9, S24): who signed what, how, and when; the oral notice; the countersignature; the clocks. */
export function executionRecord(i: ExecutionInput): ExecutionRecord {
  assertId("The agreement", i.agreementId);
  assertSha("The quote document hash", i.quoteSha256);
  assertSha("The contract hash", i.contractSha256);
  assertSha("The notice hash", i.noticeSha256);
  if (i.signers.length === 0) throw new RangeError("An agreement has at least one signer");
  const signers = i.signers.map((s): ExecutionSignerText => {
    if (!satisfiesGate(s.mode)) throw new TypeError("A simulated signature never executes an agreement (invariant 10)");
    if (s.returnedFileSha256 !== null) assertSha("A returned file's hash", s.returnedFileSha256);
    return {
      name: nfc(customerLine("signer", s.name).value),
      relationship: RELATIONSHIP_TEXT[s.relationship],
      method: METHOD_TEXT[s.method],
      mode: s.mode,
      signedAt: localTimeText(s.signedAt),
      acknowledgedAt: s.acknowledgedAt === null ? "not recorded" : localTimeText(s.acknowledgedAt),
      returnedFile: s.returnedFileSha256 ?? "none",
      eRecordsConsent: s.eRecordsConsentAt === null ? "none (paper)" : localTimeText(s.eRecordsConsentAt),
    };
  });
  const ftc = i.clocks.ftc;
  const clocks = [
    ...(i.clocks.sdEndsAt === null
      ? [`State window from execution: not set (state rules unknown)${PENDING}`]
      : [
          `South Dakota window from execution ends ${localTimeText(i.clocks.sdEndsAt)}${PENDING}`,
          `South Dakota window from an insurer's denial: starts only if an insurer denies the claim${PENDING}`,
        ]),
    ftc.known
      ? `Federal window, day by day: ${walkText(ftc.value.days)}${PENDING}`
      : `Federal window: unknown - ${ftc.reason}${PENDING}`,
    ...(ftc.known ? [`Federal window ends at midnight ending ${formatWeekdayDay(ftc.value.lastDay)}${PENDING}`] : []),
    i.clocks.holdRelease.known
      ? `Order hold release: ${localTimeText(i.clocks.holdRelease.value)}${PENDING}`
      : `Order hold release: unknown - ${i.clocks.holdRelease.reason}${PENDING}`,
  ];
  const doc: Omit<ExecutionRecord, typeof executionBrand> = {
    schema: EXECUTION_SCHEMA,
    contractor: contractorText(i.contractor),
    reference: {
      agreementId: i.agreementId,
      versionNumber: assertVersion(i.versionNumber),
      quoteSha256: i.quoteSha256,
      contractSha256: i.contractSha256,
      noticeSha256: i.noticeSha256,
      paperOfRecord: PAPER_TEXT[i.paperOfRecord],
    },
    signers,
    oralNotice: i.oralNotice === null ? "not recorded" : `given by ${nfc(customerLine("oral notice by", i.oralNotice.by).value)} on ${localTimeText(i.oralNotice.at)}`,
    countersigner: nfc(customerLine("countersigner", i.countersigner).value),
    executedAt: localTimeText(i.executedAt),
    clocks,
    rulesPack: rulesPackLine(i.rulesPack),
    footer: agreementFooter({ agreementId: i.agreementId, versionNumber: i.versionNumber, quoteSha256: i.quoteSha256 }),
  };
  return doc as ExecutionRecord;
}

// ---------- the printed lines

const HEADING_GAP = 12;
const heading = (text: string): AgreementLine => ({ text, size: 12, bold: true, gap: HEADING_GAP });
const BLANK = "____________________";

export function contractorLines(c: ContractorText, withSignature = true): AgreementLine[] {
  return [
    { text: c.legalName === "not set" ? "Contractor: legal name not set" : c.legalName, size: 14, bold: true },
    { text: `Address: ${c.address}` },
    { text: `City license no.: ${c.cityLicense}` },
    { text: `SD excise license no.: ${c.exciseLicense}` },
    // A18b: the signature block, once the company's legal settings give one. The contract prints it at its countersignature line instead.
    ...(withSignature && c.signature ? [{ text: `Signed for the contractor as: ${c.signature}` }] : []),
  ];
}

function contractLines(d: ContractDocument): AgreementLine[] {
  const lines: AgreementLine[] = [
    ...contractorLines(d.contractor, false),
    { text: d.heading.title, size: 16, bold: true, gap: HEADING_GAP },
    { text: `Agreement ${d.heading.agreementId}` },
    { text: `For quote version ${d.heading.versionNumber}; quote document SHA-256 ${d.heading.quoteSha256}` },
    { text: d.heading.rulesPack },
    heading("Parties"),
    { text: `Property: ${d.parties.property}` },
    ...d.parties.signers.map((s): AgreementLine => ({ text: `Signer: ${s.name} (${s.relationship})` })),
    { text: `Ownership check: ${d.parties.ownerCheck}` },
    heading("Scope of work"),
  ];
  for (const s of d.scope.sections) lines.push({ text: s });
  if (d.scope.sections.length === 0) lines.push({ text: "None listed." });
  if (d.scope.roof !== null) lines.push({ text: `Roof replacement: ${d.scope.roof}` });
  for (const e of d.scope.extras) lines.push({ text: e });
  lines.push({ text: `${d.scope.roof !== null ? "Contract price (total)" : "Contract price"}: ${d.scope.price}`, size: 11, bold: true });
  lines.push(heading("Work not included"));
  for (const w of d.scope.workNotIncluded) lines.push({ text: w });
  if (d.scope.workNotIncluded.length === 0) lines.push({ text: "None listed." });
  lines.push(heading("Terms"));
  for (const t of d.terms) lines.push({ text: t });
  lines.push(heading("Signatures"));
  for (const s of d.parties.signers) {
    lines.push({ text: `${s.name} (${s.relationship})`, bold: true, gap: 8 });
    lines.push({ text: `Signature: ${BLANK}   date and time: ${BLANK}` });
    lines.push({ text: `I received two copies of the Notice of Cancellation: ${BLANK}${PENDING}` });
  }
  lines.push({ text: `For the contractor (${d.contractor.signature ?? d.contractor.legalName}), countersignature: ${BLANK}   date and time: ${BLANK}`, gap: 8 });
  lines.push({ text: FOOTNOTE, size: 8, gap: 16 });
  return lines;
}

function noticeLines(d: NoticeDocument): AgreementLine[] {
  const lines: AgreementLine[] = [];
  const copies = ["copy 1 of 2 (keep)", "copy 2 of 2 (to cancel, sign and send)"] as const;
  copies.forEach((copy, n) => {
    const label: AgreementLine = { text: `NOTICE OF CANCELLATION - ${copy}`, size: 14, bold: true };
    lines.push(n === 0 ? label : { ...label, pageBreak: true });
    lines.push({ text: `Send to: ${d.contractor.legalName}, ${d.contractor.address}` });
    lines.push({ text: `City license no.: ${d.contractor.cityLicense}; SD excise license no.: ${d.contractor.exciseLicense}` });
    lines.push({ text: `Agreement ${d.agreementId}, for quote version ${d.versionNumber}` });
    lines.push({ text: `Transaction date: ${BLANK}`, gap: 8 });
    const [sd, ftc, ...rest] = d.clauses;
    if (sd !== undefined) lines.push({ text: sd, gap: 8 });
    if (ftc !== undefined) lines.push({ text: ftc });
    lines.push({ text: `Cancel by: ${BLANK}` });
    for (const c of rest) lines.push({ text: c });
    lines.push({ text: d.statutory, size: 10, bold: true, gap: 8 });
    // The statutory form's sentence, not yet approved by counsel for this notice (review F33).
    lines.push({ text: `I HEREBY CANCEL THIS TRANSACTION.${PENDING}`, size: 11, bold: true, gap: 12 });
    lines.push({ text: `(date) ${BLANK}   (Buyer's signature) ${BLANK}` });
    lines.push({ text: d.rulesPack, size: 8, gap: 12 });
    lines.push({ text: FOOTNOTE, size: 8 });
  });
  return lines;
}

function executionLines(d: ExecutionRecord): AgreementLine[] {
  const r = d.reference;
  const lines: AgreementLine[] = [
    ...contractorLines(d.contractor),
    { text: "Execution record", size: 16, bold: true, gap: HEADING_GAP },
    { text: `Agreement ${r.agreementId}, for quote version ${r.versionNumber}` },
    { text: `Quote document SHA-256: ${r.quoteSha256}` },
    { text: `Contract SHA-256: ${r.contractSha256}` },
    { text: `Notice SHA-256: ${r.noticeSha256}` },
    { text: `Paper of record: ${r.paperOfRecord}` },
    heading("Signers"),
  ];
  for (const s of d.signers) {
    lines.push({ text: `${s.name} (${s.relationship})`, bold: true, gap: 6 });
    lines.push({ text: `Signed: ${s.signedAt}; ${s.method} (${s.mode})` });
    lines.push({ text: `Notice acknowledged: ${s.acknowledgedAt}` });
    lines.push({ text: `Returned file SHA-256: ${s.returnedFile}` });
    lines.push({ text: `E-records consent: ${s.eRecordsConsent}` });
  }
  lines.push(heading("Notice and execution"));
  lines.push({ text: `Oral notice of the right to cancel: ${d.oralNotice}` });
  lines.push({ text: `Countersigned and executed by: ${d.countersigner}` });
  lines.push({ text: `Executed: ${d.executedAt}` });
  lines.push(heading("Cancellation windows and order hold"));
  for (const c of d.clocks) lines.push({ text: c });
  lines.push({ text: d.rulesPack });
  lines.push({ text: FOOTNOTE, size: 8, gap: 16 });
  return lines;
}

/** The exact lines each document's PDF prints, in order. */
export function agreementLines(doc: ContractDocument | NoticeDocument | ExecutionRecord): readonly AgreementLine[] {
  switch (doc.schema) {
    case CONTRACT_SCHEMA:
      return contractLines(doc);
    case NOTICE_SCHEMA:
      return noticeLines(doc);
    case EXECUTION_SCHEMA:
      return executionLines(doc);
    default:
      throw new TypeError(`Not an agreement document: ${String((doc as { schema: unknown }).schema)}`);
  }
}

/** The fields holding text the PDF cannot print, as paths such as "parties.signers[0].name"; empty when all print. */
export function agreementUnprintable(doc: ContractDocument | NoticeDocument | ExecutionRecord): string[] {
  const out: string[] = [];
  const walk = (v: unknown, path: string): void => {
    if (typeof v === "string") {
      if (!printableText(v)) out.push(path);
    } else if (Array.isArray(v)) v.forEach((x: unknown, i) => walk(x, `${path}[${i}]`));
    else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, path === "" ? k : `${path}.${k}`);
  };
  walk(doc, "");
  return out;
}
