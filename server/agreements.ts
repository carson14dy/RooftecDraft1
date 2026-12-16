import { randomUUID } from "node:crypto";

import { recordStep } from "./steps";
import {
  type AgreementStoredState,
  formatDollars,
  type ExecutionSigner,
  type HoldInput,
  type HoldReason,
  type HoldState,
  type LocalTime,
  type PaperLanguage,
  OWNER_CHECK_SOURCES,
  type OwnerCheckSource,
  PAPERS_OF_RECORD,
  type PaperOfRecord,
  PHOTO_MAX_BYTES,
  type RulesPack,
  SIGNER_RELATIONSHIPS,
  type S49Block,
  type SignerRelationship,
  agreementShownState,
  agreementUnprintable,
  cancellationTimeliness,
  canonicalJson,
  classifyCancellationNotice,
  type InsurerDenialStatement,
  contractDocument,
  contractFromCanonical,
  CONTRACT_PAPER_SCHEMA,
  contractPaper,
  contractPaperToCanonical,
  documentFromCanonical,
  entered,
  executeCheck,
  executionRecord,
  executionRecordToCanonical,
  formatLongDay,
  holdState,
  isIsoDay,
  known,
  linkExpiryDay,
  localTimeText,
  noticeDocument,
  NoticeLayoutError,
  type NoticePaper,
  noticePaper,
  noticesRequired,
  type AgreementRuleSet,
  RULE_SET_UNKNOWN_CLOCK,
parseAgreementAnswer,
answerOfColumn,
answerText,
columnOfAnswer,
  paperLanguageFor,
  paperWords,
  paymentScheduleSet,
  practiceCopy,
  practiceReasonWordKey,
  refundLine,
  rulesPackLine,
  satisfiesGate,
  signatureCheck,
  signerWarnings,
  unknown,
  unprintableCharacters,
  NOT_SET,
  partyLine,
  ruleSetFor,
  signatureBlock,
} from "@rooftec/domain";
import express from "express";
import type { NextFunction, Request, Response } from "express";
import type pg from "pg";

import { storedLegal } from "./settings";
import { SAMPLE_PRICES_NOTE, projectIsSample } from "./sample-prices";
import { renderContractPaperPdf, renderExecutionRecordPdf, renderNoticePaperPdf } from "./agreement-pdf";
import { footerFits, textPdf } from "./pdf";
import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, can, HttpError, refuseCustomerPaper, refusesCustomerPaper } from "./authorize";
import { jobScopeFor, SALES_NOT_YOURS } from "./job-scope";
import { computeAgreementClocks, computeRefundClock, ISO_US, localTimes, nowMs } from "./clocks";
import { type CopyRequest, executedCopyBlock, executedCopyRefusal } from "./deliveries";
import { isUuid, withTenant } from "./db";
import type { RequestPool } from "./db-logins";
import { type Handler, headersOf, idParam, oneOf, revision, staleOrMissing, text } from "./http";
import { getProjectRef } from "./measurements";
import { createExecutionDraftOrder, registerMaterialRoutes } from "./materials";
import { loadLedgerIfKnown } from "./payment-ledger";
import { sha256Hex } from "./quote-pdf";
import { acknowledgedOn, requireAcknowledged, type Subject, type Warning, type WarningView, warningStates } from "./warnings";
import { getVersion, idempotency, lockedVersion, printable, projectHasAcceptedVersion, type VersionRow, versionHeader } from "./quotes";
import type { ResolvedRulesPack } from "./rules-pack";

/**
 * Agreements (T13, P04; S24, S31, S32, S49, C12, CG4, invariants 2, 3, 9 and 10). An agreement binds one quote version
 * and its document hash, the rules pack, the contract and the two-copy notice; Owner/Admin's prepare is its approval.
 * Signatures are Owner/Admin's records of returned signed paper (manual evidence) or the simulated signing page's
 * records, which never count. Execution is Owner/Admin's countersignature: one transaction that accepts the version
 * (through T12's checks), stores the execution record, writes the SD, FTC and hold clocks from the database time of
 * execution, and queues the executed copy for every signer. Orders stay held until the computed release, or an Owner
 * override after both windows end; a cancellation blocks them for good and sets the refund day (CLK-8).
 *
 * Every route that may move a version, or make a trigger take the quote-chain locks, takes them first through
 * lockedVersion() (the project's lock, then the option's). The database's guards hold every rule here as well.
 * Unapproved wording is labelled "pending counsel"; an unset constant stays unknown with its ID.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/**
 * The rule set a job runs under (A60c): the one pinned on the project when it was made, never the area's current rule set or the
 * default area. Unknown carries the reason in words; a company with no area rows keeps South Dakota.
 */
export async function projectRuleSet(c: pg.PoolClient, projectId: string) {
  const { rows } = await c.query<{ rule_set_key: string | null; has_area: boolean; state: string | null; company_has_areas: boolean }>(
    `select p.rule_set_key, p.area_id is not null as has_area, a.state, exists (select 1 from area) as company_has_areas
       from project p left join area a on a.id = p.area_id where p.id = $1`,
    [projectId],
  );
  const r = rows[0];
  if (!r) throw new HttpError(404, "not_found", "Not found.");
  return ruleSetFor({ ruleSetKey: r.rule_set_key, projectHasArea: r.has_area, areaState: r.state, companyHasAreas: r.company_has_areas });
}

/**
 * The rule set an agreement freezes at prepare (migration 340): 'SD' when the job's rule set is known, else 'unknown' (warn, don't block:
 * the agreement is prepared and executed with the federal rule only, and no state rule is applied).
 */
async function jobRuleSet(c: pg.PoolClient, projectId: string): Promise<AgreementRuleSet> {
  return (await projectRuleSet(c, projectId)).known ? "SD" : "unknown";
}

export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const HEX64 = /^[0-9a-f]{64}$/;

export function sha(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (typeof v !== "string" || !HEX64.test(v)) throw new HttpError(400, "invalid", `${key} is a SHA-256 in lowercase hex.`);
  return v;
}

export function uuidField(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (!isUuid(v)) throw new HttpError(400, "invalid", `${key} must be an id.`);
  return v.toLowerCase();
}

/**
 * An instant the client states, as ISO 8601 text with a zone; SQL reads it (never the process's clock or zone). The
 * offset is at most 14 hours, as every real zone's: PostgreSQL refuses beyond 15:59, which would otherwise answer 500.
 */
export function instantField(body: Record<string, unknown>, key: string, optional = false): string | null {
  const v = body[key];
  if (optional && (v === undefined || v === null)) return null;
  if (typeof v !== "string" || v.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-](0\d|1[0-3]):[0-5]\d|[+-]14:00)$/.test(v) || Number.isNaN(Date.parse(v))) {
    throw new HttpError(400, "invalid", `${key} is a time with its zone, for example 2027-05-28T17:00:00-05:00.`);
  }
  return v;
}

export function dayField(body: Record<string, unknown>, key: string, optional = false): string | null {
  const v = body[key];
  if (optional && (v === undefined || v === null)) return null;
  if (!isIsoDay(v)) throw new HttpError(400, "invalid", `${key} is a day, YYYY-MM-DD.`);
  return v;
}

const short = (sha256: string | null) => (sha256 === null ? null : sha256.slice(0, 12));

// ---------- rows ----------

export interface AgreementRow {
  id: string;
  project_id: string;
  option_id: string;
  version_id: string;
  version_number: number;
  quote_document_sha256: string;
  rules_pack_version: string;
  rules_pack_sha256: string;
  rules_pack_counsel: "pending counsel" | "signed";
  time_zone: string;
  paper_of_record: PaperOfRecord;
  owner_check_source: OwnerCheckSource | null;
  owner_checked_on: string | null;
  contract_sha256: string;
  notice_sha256: string;
  idempotency_key: string;
  request_sha256: string;
  state: AgreementStoredState;
  approved_by: string;
  approved_at: string;
  oral_notice_at: string | null;
  oral_notice_by: string | null;
  oral_notice_recorded_at: string | null;
  executed_at: string | null;
  executed_by: string | null;
  execution_key: string | null;
  acceptance_evidence_id: string | null;
  hold_released_at: string | null;
  /** hold_released_at in epoch milliseconds, read in the same statement as the row (review F10). */
  hold_released_ms: string | null;
  hold_release_kind: "computed_time" | "owner_override" | null;
  hold_override_reason: string | null;
  hold_released_by: string | null;
  cancellation_sent_at: string | null;
  cancellation_received_at: string | null;
  cancellation_method: string | null;
  cancellation_postmark_unreadable: boolean;
  cancellation_note: string | null;
  refund_due_by: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  void_reason: string | null;
  voided_by: string | null;
  voided_at: string | null;
  revision: number;
  /** A33c1: 'yes' or 'no'; null is unknown. Set at prepare and never changed. */
  storm_answer: "yes" | "no" | null;
  insurance_answer: "yes" | "no" | null;
  /** Migration 340: the rule set frozen at prepare, 'SD' or 'unknown'. Never changes. */
  rule_set: AgreementRuleSet;
}

export const AGREEMENT_SELECT = `
  select a.id, a.project_id, a.option_id, a.version_id, a.version_number, a.quote_document_sha256, a.rules_pack_version, a.rules_pack_sha256,
         a.rules_pack_counsel, a.time_zone, a.paper_of_record, a.owner_check_source, to_char(a.owner_checked_on, 'YYYY-MM-DD') as owner_checked_on,
         a.contract_sha256, a.notice_sha256, a.idempotency_key, a.request_sha256, a.state, a.approved_by, ${ISO_US("a.approved_at")} as approved_at,
         ${ISO_US("a.oral_notice_at")} as oral_notice_at, a.oral_notice_by, ${ISO_US("a.oral_notice_recorded_at")} as oral_notice_recorded_at,
         ${ISO_US("a.executed_at")} as executed_at, a.executed_by, a.execution_key, a.acceptance_evidence_id,
         ${ISO_US("a.hold_released_at")} as hold_released_at, floor(extract(epoch from a.hold_released_at) * 1000)::bigint::text as hold_released_ms,
         a.hold_release_kind,
         a.hold_override_reason, a.hold_released_by, ${ISO_US("a.cancellation_sent_at")} as cancellation_sent_at,
         ${ISO_US("a.cancellation_received_at")} as cancellation_received_at, a.cancellation_method, a.cancellation_postmark_unreadable, a.cancellation_note,
         to_char(a.refund_due_by, 'YYYY-MM-DD') as refund_due_by, a.cancelled_by, ${ISO_US("a.cancelled_at")} as cancelled_at,
         a.void_reason, a.voided_by, ${ISO_US("a.voided_at")} as voided_at, a.revision,
         a.storm_answer, a.insurance_answer, a.rule_set
    from agreement a`;

export async function getAgreement(c: pg.PoolClient, id: string): Promise<AgreementRow> {
  const { rows } = await c.query<AgreementRow>(`${AGREEMENT_SELECT} where a.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return rows[0];
}

/** Reads the agreement, takes its version's quote-chain locks (project, then option), and reads both again. */
export async function lockedAgreement(c: pg.PoolClient, id: string): Promise<{ a: AgreementRow; v: VersionRow }> {
  const before = await getAgreement(c, id);
  const v = await lockedVersion(c, before.version_id);
  return { a: await getAgreement(c, id), v };
}

/** Member names, for who-and-when lines: this company's members only (company_member_names()). */
export async function memberNames(c: pg.PoolClient, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => typeof x === "string"))];
  if (wanted.length === 0) return new Map();
  const { rows } = await c.query<{ user_id: string; name: string }>("select user_id, name from company_member_names() where user_id = any($1)", [wanted]);
  return new Map(rows.map((r) => [r.user_id, r.name]));
}

// ---------- the company's identity block (S49) ----------

export interface CompanyIdentity {
  name: string;
  time_zone: string;
  legal_name: string | null;
  legal_address: string | null;
  city_license_no: string | null;
  excise_license_no: string | null;
  /** A18b: the signature block, from the legal settings (null with none stored). */
  signature: string | null;
  /** A18b: the legal values a company with legal settings still lacks (businessForm, legalName, signerName, signerTitle). */
  legal_missing: string[];
}

export async function companyIdentity(c: pg.PoolClient): Promise<CompanyIdentity> {
  const { rows } = await c.query<CompanyIdentity>("select name, time_zone, legal_name, legal_address, city_license_no, excise_license_no, null::text as signature, '{}'::text[] as legal_missing from company");
  const co = rows[0]!;
  // A18b: once the form, the signer's name or the signer's title has a row, the party line comes from all four ("Not set" is no name); before that the company is legacy: the legal name (row, else column) and no signature.
  const { legal, full } = await storedLegal(c, co.legal_name);
  if (!full) return { ...co, legal_name: legal.legalName };
  const party = partyLine(legal);
  const legal_missing = (Object.keys(legal) as (keyof typeof legal)[]).filter((k) => !legal[k]?.trim());
  return { ...co, legal_name: party === NOT_SET ? null : party, signature: party === NOT_SET ? null : signatureBlock(legal), legal_missing };
}

export function s49Block(co: CompanyIdentity): S49Block {
  const value = (v: string | null) => (v === null ? null : entered(v, "company record (S49)", ""));
  return {
    legalName: value(co.legal_name), address: value(co.legal_address), cityLicense: value(co.city_license_no), exciseLicense: value(co.excise_license_no),
    ...(co.signature === null ? {} : { signature: value(co.signature) }),
  };
}

export function s49View(co: CompanyIdentity, companyPhone: string | null) {
  const shown = (v: string | null) => v ?? "not set";
  const phoneSet = companyPhone !== null && companyPhone.trim() !== "";
  return {
    companyPhone: phoneSet ? companyPhone : "not set",
    legalName: shown(co.legal_name),
    legalAddress: shown(co.legal_address),
    cityLicenseNo: shown(co.city_license_no),
    exciseLicenseNo: shown(co.excise_license_no),
    notSet: [
      ...(co.legal_name === null ? ["legalName"] : []),
      ...(co.legal_address === null ? ["legalAddress"] : []),
      ...(co.city_license_no === null ? ["cityLicenseNo"] : []),
      ...(co.excise_license_no === null ? ["exciseLicenseNo"] : []),
      // The notice of cancellation never prints "not set" for the phone (A33b1): preparing needs it.
      ...(phoneSet ? [] : ["companyPhone"]),
    ],
  };
}

// ---------- the documents ----------

interface PrepareInput {
  readonly signers: readonly { readonly projectContactId: string; readonly relationship: SignerRelationship }[];
  readonly paperOfRecord: PaperOfRecord;
  readonly ownerCheck: { readonly source: OwnerCheckSource; readonly on: string } | null;
  /** A33c1: the storm and insurance answers (true yes, false no, null unknown), kept on the agreement at prepare. */
  readonly storm: boolean | null;
  readonly insurance: boolean | null;
}

function answerField(b: Record<string, unknown>, name: "stormAnswer" | "insuranceAnswer"): boolean | null {
  const r = parseAgreementAnswer(b[name]);
  if (!r.ok) throw new HttpError(400, "invalid", `${name} is "yes", "no" or "unknown" (or left out, which is unknown).`);
  return r.value;
}

function parsePrepare(b: Record<string, unknown>): PrepareInput {
  const list = b.signers;
  if (!Array.isArray(list) || list.length < 1 || list.length > 10) throw new HttpError(400, "invalid", "signers is a list of 1 to 10 signers.");
  const signers = list.map((s) => ({
    projectContactId: uuidField(obj(s), "projectContactId"),
    relationship: oneOf(obj(s), "relationship", SIGNER_RELATIONSHIPS),
  }));
  if (new Set(signers.map((s) => s.projectContactId)).size !== signers.length) throw new HttpError(400, "invalid", "Each signer is named once.");
  const paperOfRecord = oneOf(b, "paperOfRecord", PAPERS_OF_RECORD);
  let ownerCheck: PrepareInput["ownerCheck"] = null;
  if (b.ownerCheck !== undefined && b.ownerCheck !== null) {
    const o = obj(b.ownerCheck);
    ownerCheck = { source: oneOf(o, "source", OWNER_CHECK_SOURCES), on: dayField(o, "on")! };
  }
  return { signers, paperOfRecord, ownerCheck, storm: answerField(b, "stormAnswer"), insurance: answerField(b, "insuranceAnswer") };
}

/** The pages a textPdf has (its page objects). */
const pdfPageCount = (bytes: Uint8Array): number => (Buffer.from(bytes).toString("latin1").match(/\/Type \/Page /g) ?? []).length;

async function buildDocuments(c: pg.PoolClient, v: VersionRow, input: PrepareInput, agreementId: string, pack: RulesPack, ruleSet: AgreementRuleSet) {
  const co = await companyIdentity(c);
  const { rows: docs } = await c.query<{ document_json: string }>("select document_json from estimate_document where version_id = $1", [v.id]);
  if (!docs[0] || v.document_sha256 === null) throw new HttpError(409, "no_document", `Version ${v.number} has no stored customer document.`);
  const quote = documentFromCanonical(docs[0].document_json);
  const { rows: people } = await c.query<{ id: string; name: string }>(
    `select pc.id, ct.name from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id
      where pc.project_id = $1 and pc.id = any($2::uuid[]) and pc.role in ('owner', 'signer')`,
    [v.project_id, input.signers.map((s) => s.projectContactId)],
  );
  const byId = new Map(people.map((p) => [p.id, p.name]));
  input.signers.forEach((s, i) => {
    if (!byId.has(s.projectContactId)) throw new HttpError(400, "invalid", `signers[${i}] is not an owner or signer contact on this Project.`);
  });
  const contractor = s49Block(co);
  // A33b3: the papers print in the sale's language, chosen by the gate's own function (never the other language).
  const { rows: langRows } = await c.query<{ language: PaperLanguage }>("select sales_language::text as language from project where id = $1", [v.project_id]);
  const salesLanguage = langRows[0]?.language ?? "en";
  let language: PaperLanguage = salesLanguage;
  for (const kind of ["agreement", "door_to_door_notice", "storm_notice"] as const) {
    const chosen = paperLanguageFor(kind, salesLanguage);
    if (!chosen.ok) throw new HttpError(409, chosen.code, chosen.reason);
    language = chosen.language;
  }
  const words = paperWords(language);
  const contract = contractDocument({
    quote,
    versionNumber: BigInt(v.number),
    quoteSha256: v.document_sha256,
    agreementId,
    rulesPack: pack,
    contractor,
    signers: input.signers.map((s) => ({ name: entered(byId.get(s.projectContactId)!, "project contact", ""), relationship: s.relationship })),
    ownerCheck: input.ownerCheck,
    propertyText: quote.heading.property === null ? null : entered(quote.heading.property, "the quote document", ""),
    validUntil: v.valid_until,
  });
  const notice = noticeDocument({ contractor, agreementId, versionNumber: BigInt(v.number), quoteSha256: v.document_sha256, rulesPack: pack });
  // A33c1: the answers the Owner/Admin gave at prepare (none given: unknown, which counts as yes for the storm notice, 1.4e).
  const noticeKinds = noticesRequired({ storm: input.storm, insurance: input.insurance, ruleSet }).kinds;
  const stormNoticeRequired = noticeKinds.includes("storm_notice");
  const footerText = language === "es" ? words.agreementFooter(agreementId, String(v.number), v.document_sha256) : contract.footer;
  const unprintable = [...agreementUnprintable(contract).map((f) => `contract.${f}`), ...agreementUnprintable(notice).map((f) => `notice.${f}`)];
  const names = input.signers.map((s) => byId.get(s.projectContactId)!);
  // A33b1: the notices print from the notice templates, a copy pair per signer for each form the job needs (storm and insurance not both no: both).
  const { rows: contacts } = await c.query<{ field: string; value: string | null }>(
    "select distinct on (field) field, value from company_legal_value where field in ('company_phone', 'company_email') order by field, seq desc",
  );
  const contact = (f: string) => contacts.find((r) => r.field === f)?.value ?? null;
  // The company phone is never unknown on a notice (the drafts' field tables): without it nothing is printed, and the route refuses
  // with required_fields beside the legal name and address.
  const phone = contact("company_phone");
  // A33b2: the contract prints from the agreement template. The signer, the job number and the warranty years come from the database.
  const { legal } = await storedLegal(c, co.legal_name);
  const { rows: jobRows } = await c.query<{ job_number: number | null; years: number | null }>(
    "select p.job_number, (select c2.labor_warranty_years from company c2 where c2.id = app_company_id()) as years from project p where p.id = $1",
    [v.project_id],
  );
  const contractPrinted = contractPaper({
    language,
    contract,
    quote,
    rulesPack: pack,
    ownerCheck: input.ownerCheck,
    validUntil: v.valid_until,
    companyDisplayName: co.name,
    companyPhone: phone,
    companyEmail: contact("company_email"),
    signerName: legal.signerName,
    signerTitle: legal.signerTitle,
    jobNumber: jobRows[0]?.job_number ?? null,
    warrantyYears: jobRows[0]?.years ?? null,
    stormNoticeRequired,
    stormAnswer: input.storm,
    insuranceAnswer: input.insurance,
    hash: sha256Hex,
  });
  if (contractPrinted.lines.some((l) => unprintableCharacters(l.text).length > 0)) unprintable.push("contract.paper");
  const missingPhone = phone === null || phone.trim() === "";
  let noticePrinted: NoticePaper | null = null;
  if (!missingPhone) {
    try {
      noticePrinted = noticePaper({
        language,
        kinds: noticeKinds,
        contractor,
        companyDisplayName: co.name,
        companyPhone: phone,
        companyEmail: contact("company_email"),
        agreementId,
        signers: names.map((n) => entered(n, "project contact", "")),
        rulesPack: pack,
        hash: sha256Hex,
        fitsOnePage: (lines) => pdfPageCount(textPdf("fit", lines.map((l) => ({ ...l })))) === 1,
        // The PDF footer: the agreement's footer, the licence numbers and the widest page number ("page 99 of 99").
        fitsFooter: (licence) => footerFits(`${footerText}${words.join}${licence === "" ? "" : `${licence}${words.join}`}${words.pageFooter(99, 99)}`),
      });
    } catch (e) {
      if (e instanceof NoticeLayoutError) throw new HttpError(409, "notice_too_long", e.message, { fields: e.fields, form: e.form });
      throw e;
    }
    if (noticePrinted.lines.some((l) => unprintableCharacters(l.text).length > 0)) unprintable.push("notice.paper");
  }
  return { co, contract, contractPrinted, notice, noticePrinted, language, footerText, missingContact: missingPhone ? ["company_phone"] : [], unprintable, names };
}

/** The stored notice's schema once it prints from the notice templates (migration 113). */
export const NOTICE_TEMPLATE_SCHEMA = "rooftec.cancellation-notice/2";

/** The stored notice's canonical text: what was printed (the lines), the forms, and the wording used. */
function noticePaperToCanonical(built: Awaited<ReturnType<typeof buildDocuments>>, printed: NoticePaper): string {
  const n = built.notice;
  return canonicalJson({
    schema: NOTICE_TEMPLATE_SCHEMA,
    agreementId: n.agreementId,
    footer: n.footer,
    licenceFooter: printed.licenceFooter,
    signers: built.names,
    pages: printed.pages,
    wording: printed.wording,
    // Per form: the fingerprint and the rendered text it was computed over (fingerprintMatches(text, fingerprint) holds).
    printed: printed.printed,
    lines: printed.lines,
  });
}

async function insertDocument(c: pg.PoolClient, agreementId: string, kind: "contract" | "notice" | "execution_record", schema: string, json: string, pdf: Uint8Array, wording: readonly unknown[] | null = null) {
  await c.query(
    `insert into agreement_document (company_id, agreement_id, kind, schema, document_json, document_json_sha256, pdf, byte_size, sha256, wording_record)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [agreementId, kind, schema, json, sha256Hex(json), Buffer.from(pdf), pdf.length, sha256Hex(pdf), wording === null ? null : JSON.stringify(wording)],
  );
}

// ---------- clocks, the hold and the views ----------

interface ClockRowRead {
  kind: "sd_signing" | "ftc" | "hold" | "refund";
  starts_at: string;
  start_local_day: string;
  due_at: string | null;
  due_ms: string | null;
  due_local_day: string | null;
  unknown_reason: string | null;
  rule: Record<string, unknown>;
}

async function clocksOf(c: pg.PoolClient, agreementId: string): Promise<Map<string, ClockRowRead>> {
  const { rows } = await c.query<ClockRowRead>(
    `select kind, ${ISO_US("starts_at")} as starts_at, to_char(start_local_day, 'YYYY-MM-DD') as start_local_day, ${ISO_US("due_at")} as due_at,
            floor(extract(epoch from due_at) * 1000)::bigint::text as due_ms, to_char(due_local_day, 'YYYY-MM-DD') as due_local_day, unknown_reason, rule
       from deadline_clock where agreement_id = $1`,
    [agreementId],
  );
  return new Map(rows.map((r) => [r.kind, r]));
}

interface SignatureRead {
  id: string;
  project_contact_id: string;
  method: "pdf_returned" | "paper_in_person" | "signing_page";
  capability_mode: "simulated" | "manual" | "live";
  signed_at_stated: string;
  notice_acknowledged_at: string | null;
  typed_name: string | null;
  returned_sha256: string | null;
  ack_sha256: string | null;
  contract_sha256: string;
  notice_sha256: string;
  idempotency_key: string;
  request_sha256: string;
}

async function signaturesOf(c: pg.PoolClient, agreementId: string): Promise<SignatureRead[]> {
  const { rows } = await c.query<SignatureRead>(
    `select g.id, g.project_contact_id, g.method, g.capability_mode, ${ISO_US("g.signed_at_stated")} as signed_at_stated,
            ${ISO_US("g.notice_acknowledged_at")} as notice_acknowledged_at, g.typed_name, rf.sha256 as returned_sha256, af.sha256 as ack_sha256,
            g.contract_sha256, g.notice_sha256, g.idempotency_key, g.request_sha256
       from agreement_signature g
       left join agreement_return_file rf on rf.company_id = g.company_id and rf.id = g.returned_file_id
       left join agreement_return_file af on af.company_id = g.company_id and af.id = g.ack_returned_file_id
      where g.agreement_id = $1 order by g.recorded_at, g.id`,
    [agreementId],
  );
  return rows;
}

interface SignerRead {
  project_contact_id: string;
  display_name: string;
  relationship: SignerRelationship;
  position: number;
  contact_id: string;
}

async function signersOf(c: pg.PoolClient, agreementId: string): Promise<SignerRead[]> {
  const { rows } = await c.query<SignerRead>(
    `select s.project_contact_id, s.display_name, s.relationship, s.position, pc.contact_id from agreement_signer s
       join project_contact pc on pc.company_id = s.company_id and pc.id = s.project_contact_id
      where s.agreement_id = $1 order by s.position`,
    [agreementId],
  );
  return rows;
}

const msOf = (iso: string | null, clocks: Map<string, ClockRowRead>, kind: string) => {
  const r = clocks.get(kind);
  return r && r.due_ms !== null ? known(BigInt(r.due_ms)) : unknown(r?.unknown_reason ?? (iso === null ? "not executed" : "unknown"));
};

/**
 * The hold's facts from the database, and holdState() of them at SQL now(). The release comes from the row as read (never
 * read again), so a caller that reads the row and order_hold_allows() in one statement gets one answer (review F10).
 */
async function holdOf(c: pg.PoolClient, a: AgreementRow | null): Promise<{ state: HoldState; clocks: Map<string, ClockRowRead> }> {
  const now = await nowMs(c);
  if (a === null || a.state === "approved" || a.state === "voided") {
    const input: HoldInput = {
      agreement: a === null ? "none" : a.state,
      windowEndsMs: [],
      releaseAtMs: unknown("no executed agreement"),
      oralNoticeBeforeExecution: false,
      everySignerAcknowledged: false,
      released: null,
      nowMs: now,
    };
    return { state: holdState(input), clocks: new Map() };
  }
  const clocks = await clocksOf(c, a.id);
  const signatures = await signaturesOf(c, a.id);
  const counting = signatures.filter((s) => satisfiesGate(s.capability_mode));
  const input: HoldInput = {
    agreement: a.state,
    // An agreement frozen unknown has no state window (migration 340): only the federal window counts, and the override needs that one alone.
    windowEndsMs: a.rule_set === "unknown" ? [msOf(a.executed_at, clocks, "ftc")] : [msOf(a.executed_at, clocks, "sd_signing"), msOf(a.executed_at, clocks, "ftc")],
    releaseAtMs: msOf(a.executed_at, clocks, "hold"),
    // S24/P1: recorded with its actor before executed_at: the stated time and the time it was entered (review F5).
    oralNoticeBeforeExecution:
      a.oral_notice_at !== null && a.oral_notice_recorded_at !== null && a.executed_at !== null && a.oral_notice_at <= a.executed_at && a.oral_notice_recorded_at <= a.executed_at,
    everySignerAcknowledged: counting.length > 0 && counting.every((s) => s.notice_acknowledged_at !== null),
    released: a.hold_released_ms !== null ? { atMs: BigInt(a.hold_released_ms), kind: a.hold_release_kind! } : null,
    nowMs: now,
    ...(a.rule_set === "unknown" ? { storm: false } : {}),
  };
  return { state: holdState(input), clocks };
}

/** What each hold reason says on screen and in a 409 (the screens reuse these texts). */
export const HOLD_REASON_TEXT: Readonly<Record<HoldReason, string>> = {
  no_executed_agreement: "No executed agreement",
  windows_open: "Cancellation windows are still open",
  held_until: "Orders are held until the computed release time",
  mail_grace_unset: "Mail grace is not set (CLK-6), so the release time is unknown",
  oral_notice_missing: "Oral notice not recorded before execution",
  acknowledgment_missing: "Notice acknowledgment missing",
  holiday_table_gap: "A cancellation window is unknown: the holiday table (CLK-5) does not cover it",
  cancelled: "Cancelled by the customer",
};

/** The order gate T15's material orders call: allowed only once the hold is released (work commenced recorded). */
export async function orderGate(c: pg.PoolClient, projectId: string): Promise<{ allowed: boolean; releaseAt: string; reasons: HoldReason[] }> {
  // The agreement row and order_hold_allows() in one statement, so one snapshot: a release or cancellation committing
  // between statements never makes the two disagree (review F10).
  const { rows } = await c.query<AgreementRow & { gate_ok: boolean; found: boolean }>(
    `select g.ok as gate_ok, x.id is not null as found, x.* from (select order_hold_allows(app_company_id(), $1) as ok) g
       left join lateral (${AGREEMENT_SELECT} where a.project_id = $1 and a.state <> 'voided'
                           order by case a.state when 'executed' then 0 when 'cancelled' then 1 else 2 end, a.created_at desc limit 1) x on true`,
    [projectId],
  );
  const a = rows[0]!.found ? rows[0]! : null;
  const { state, clocks } = await holdOf(c, a);
  const allowed = state.status === "released";
  if (allowed !== rows[0]!.gate_ok) throw new Error("internal: the order gate and order_hold_allows() disagree");
  const hold = clocks.get("hold");
  const releaseAt =
    state.status === "released"
      ? "released"
      : state.status === "cancelled"
        ? "never: cancelled by the customer"
        : hold?.due_at
          ? localTimeText((await localTimes(c, a!.time_zone, [hold.due_at]))[0]!)
          : (hold?.unknown_reason ?? "no executed agreement");
  const reasons: HoldReason[] = state.status === "held" ? [...state.reasons] : state.status === "cancelled" ? ["cancelled"] : [];
  return { allowed, releaseAt, reasons };
}

type Local = (iso: string | null) => string | null;

async function localizer(c: pg.PoolClient, timeZone: string, instants: readonly (string | null)[]): Promise<Local> {
  const list = [...new Set(instants.filter((x): x is string => typeof x === "string"))];
  const texts = await localTimes(c, timeZone, list);
  const map = new Map(list.map((iso, i) => [iso, localTimeText(texts[i]!)]));
  return (iso) => (iso === null ? null : (map.get(iso) ?? null));
}


/**
 * A33a (rows W40, W59), A33b3: the money papers (an invoice, a payment reminder, a receipt, a credit memo) print in English until A34b, so a
 * job whose sales language is Spanish is refused their link and, for a receipt, any hand-over. The agreement is no longer refused with this
 * reason: it prepares in Spanish and answers refuseSpanishAgreement's lawyer reason when sent or executed. The words are in both word files.
 */
export const SPANISH_PAPERS_NOT_BUILT = { code: "spanish_papers_not_built", wordKey: "app.agreement-spanish-papers-not-built", text: "The Spanish papers are not built yet." } as const;
export async function refuseSpanishPapers(c: pg.PoolClient, projectId: string): Promise<void> {
  const { rows } = await c.query<{ language: string | null }>("select sales_language::text as language from project where id = $1", [projectId]);
  if (rows[0]?.language === "es") throw new HttpError(409, SPANISH_PAPERS_NOT_BUILT.code, SPANISH_PAPERS_NOT_BUILT.text, { wordKey: SPANISH_PAPERS_NOT_BUILT.wordKey });
}

/**
 * A33b3: a Spanish agreement paper is a practice copy until a lawyer approves the Spanish wording (A33a, rows W40 and W59): it can be
 * prepared and previewed, never executed and never sent. The refusal reads both the language the stored paper was printed in (its wording
 * record) and the job's sales language now: a Spanish paper stays held after a switch to English, and an English paper is held once the
 * job is switched to Spanish, until a paper in the job's language is prepared.
 * A paper stored before the wording record (a null record) is English.
 */
export const SPANISH_WORDING_NOT_APPROVED = {
  code: "spanish_wording_not_lawyer_approved",
  wordKey: practiceReasonWordKey("spanish_wording_not_lawyer_approved"),
  text: "A lawyer has not approved the Spanish wording yet.",
} as const;
export async function agreementPaperIsSpanish(c: pg.PoolClient, agreementId: string): Promise<boolean> {
  const { rows } = await c.query<{ spanish: boolean }>(
    `select exists (select 1 from agreement_document d, jsonb_array_elements(case when jsonb_typeof(d.wording_record) = 'array' then d.wording_record else '[]'::jsonb end) w
                     where d.agreement_id = $1 and w ->> 'language' = 'es') as spanish`,
    [agreementId],
  );
  return rows[0]!.spanish;
}
/** The facts of the Spanish hold on one agreement: the job's sales language now, and whether the stored paper was printed in Spanish. */
async function spanishFacts(c: pg.PoolClient, agreementId: string): Promise<{ salesLanguage: string; paperSpanish: boolean; held: boolean }> {
  // Held when the stored paper is Spanish, or when the job's sales language is Spanish now (A33a line 12: a sale not held in English
  // never makes an English paper the paper of record), until a paper in the job's language is prepared. No word row says "the paper's
  // language does not match the sale", so both cases use the lawyer-approval reason.
  const { rows } = await c.query<{ language: string | null }>(
    "select p.sales_language::text as language from agreement a join project p on p.id = a.project_id where a.id = $1",
    [agreementId],
  );
  const paperSpanish = await agreementPaperIsSpanish(c, agreementId);
  const salesLanguage = rows[0]?.language ?? "en";
  return { salesLanguage, paperSpanish, held: salesLanguage === "es" || paperSpanish };
}
export async function refuseSpanishAgreement(c: pg.PoolClient, agreementId: string): Promise<void> {
  if ((await spanishFacts(c, agreementId)).held) throw new HttpError(409, SPANISH_WORDING_NOT_APPROVED.code, SPANISH_WORDING_NOT_APPROVED.text, { wordKey: SPANISH_WORDING_NOT_APPROVED.wordKey });
}

/**
 * The executed copy's hand-off: only a Spanish paper (by its stored wording record) is held. The job's sales language now does not hold an
 * English paper that was executed and is already the paper of record; handing it over sends no new paper.
 */
export async function refuseSpanishPaper(c: pg.PoolClient, agreementId: string): Promise<void> {
  if (await agreementPaperIsSpanish(c, agreementId)) throw new HttpError(409, SPANISH_WORDING_NOT_APPROVED.code, SPANISH_WORDING_NOT_APPROVED.text, { wordKey: SPANISH_WORDING_NOT_APPROVED.wordKey });
}

// ---------- legal warnings that do not stop the action (legal1; docs/spec/acknowledge.md) ----------

/** One subject's warnings. */
interface WarningGroup {
  subject: Subject;
  warnings: Warning[];
}

/** Rule set unknown (a job outside South Dakota's rules): the warning, on the project; none for a South Dakota job. */
async function ruleSetGroup(c: pg.PoolClient, projectId: string): Promise<WarningGroup[]> {
  const rs = await projectRuleSet(c, projectId);
  if (rs.known) return [];
  return [
    {
      subject: { table: "project", id: projectId, projectId },
      warnings: [
        {
          key: "legal.rule_set_unknown",
          text: `The job's state rules are not set (${rs.reason}). Only the federal cancellation rule runs; no state rule or state window is applied.`,
          values: { reason: rs.reason },
        },
      ],
    },
  ];
}

/** A Spanish paper executed: the lawyer has not approved the Spanish wording. Sending a link or a delivery on it stays refused. */
async function spanishGroup(c: pg.PoolClient, a: Pick<AgreementRow, "id" | "project_id">): Promise<WarningGroup[]> {
  const f = await spanishFacts(c, a.id);
  if (!f.held) return [];
  return [
    {
      subject: { table: "agreement", id: a.id, projectId: a.project_id },
      warnings: [
        {
          key: "legal.spanish_wording_not_lawyer_approved",
          text: `${SPANISH_WORDING_NOT_APPROVED.text} This paper is a practice copy in Spanish; executing it records it as it is.`,
          values: { salesLanguage: f.salesLanguage, paperSpanish: f.paperSpanish },
        },
      ],
    },
  ];
}

/** The Owner's override of the hold: each unmet condition is a warning on the agreement, with the facts as stored. */
function holdGroup(a: AgreementRow, state: HoldState, clocks: Map<string, ClockRowRead>, signatures: readonly SignatureRead[]): WarningGroup[] {
  if (state.status !== "held") return [];
  const reasons = state.reasons;
  const warnings: Warning[] = [];
  const end = (kind: string) => clocks.get(kind)?.due_at ?? "not set";
  if (reasons.includes("windows_open") || reasons.includes("holiday_table_gap")) {
    warnings.push({
      key: "legal.hold.windows_open",
      text: "The cancellation windows have not both ended, or one is not set. Releasing the hold now is the Owner's override; the windows themselves are not changed.",
      values: { stateWindowEnds: end("sd_signing"), federalWindowEnds: end("ftc") },
    });
  }
  if (reasons.includes("oral_notice_missing")) {
    warnings.push({
      key: "legal.hold.oral_notice_missing",
      text: "The oral notice of the right to cancel was not recorded at or before execution (S24).",
      values: { oralNoticeAt: a.oral_notice_at ?? "not set", executedAt: a.executed_at ?? "not set" },
    });
  }
  if (reasons.includes("acknowledgment_missing")) {
    warnings.push({
      key: "legal.hold.acknowledgment_missing",
      text: "A signer's acknowledgment of the notice of cancellation is not recorded (S24).",
      values: { signersWithoutAcknowledgment: signatures.filter((g) => satisfiesGate(g.capability_mode) && g.notice_acknowledged_at === null).map((g) => g.project_contact_id).sort() },
    });
  }
  return warnings.length === 0 ? [] : [{ subject: { table: "agreement", id: a.id, projectId: a.project_id }, warnings }];
}

/**
 * Every group's warnings must be acknowledged before the action goes ahead. Each group goes through requireAcknowledged; when any is pending the
 * answer is one 409 acknowledge_required listing every group's warnings (the transaction rolls back, so no press is recorded by a refused call).
 */
async function requireGroupsAcknowledged(c: pg.PoolClient, groups: readonly WarningGroup[], body: unknown): Promise<WarningView[]> {
  const all: WarningView[] = [];
  let refused: HttpError | null = null;
  for (const g of groups) {
    try {
      all.push(...(await requireAcknowledged(c, g.subject, g.warnings, body)));
    } catch (e) {
      if (!(e instanceof HttpError) || e.code !== "acknowledge_required") throw e;
      all.push(...((e.extra.warnings as WarningView[] | undefined) ?? []));
      refused ??= e;
    }
  }
  if (refused) {
    const first = all.find((w) => !w.acknowledged) ?? all[0]!;
    throw new HttpError(409, "acknowledge_required", first.text, { warnings: all });
  }
  return all;
}

/**
 * The warnings the agreement read lists as pending: the rule set, and a Spanish paper before execution. The hold's warnings are not listed: they are asked
 * only through the Owner's override (its 409 acknowledge_required), so a held job shows no standing alert.
 */
async function readGroups(c: pg.PoolClient, projectId: string, a: AgreementRow | null): Promise<WarningGroup[]> {
  const groups = await ruleSetGroup(c, projectId);
  if (a === null || a.state !== "approved") return groups;
  return [...groups, ...(await spanishGroup(c, a))];
}

/**
 * What the agreement read returns: the pending ones above, and every warning acknowledged on the agreement (Spanish wording at execute, the hold's at the
 * override), kept visible after the agreement is executed and after the hold is released. A pending warning of those facts is never added here.
 */
async function readWarnings(c: pg.PoolClient, projectId: string, a: AgreementRow | null): Promise<WarningView[]> {
  const shown = await groupViews(c, await readGroups(c, projectId, a));
  if (a === null) return shown;
  const seen = new Set(shown.map((w) => w.fingerprint));
  return [...shown, ...(await acknowledgedOn(c, { table: "agreement", id: a.id }, "legal.")).filter((w) => !seen.has(w.fingerprint))];
}

/** The groups' warnings as the screen reads them: pending, or acknowledged with who and when. */
async function groupViews(c: pg.PoolClient, groups: readonly WarningGroup[]): Promise<WarningView[]> {
  const out: WarningView[] = [];
  for (const g of groups) out.push(...(await warningStates(c, g.subject, g.warnings)));
  return out;
}

/** The papers a sale prepares, for the language check: the agreement, both notices, the receipt. */
const GATE_KINDS = ["agreement", "door_to_door_notice", "storm_notice", "receipt"] as const;

/**
 * A33a: the practice-copy gate, the notices, the paper language and the wording version of each paper, from the stored facts.
 * The storm and insurance answers are the agreement's own, stored at prepare (115, A33c1); an unanswered one is unknown and the storm
 * notice is required unless both are no (1.4e).
 */
async function agreementRules(c: pg.PoolClient, a: AgreementRow) {
  const co = await companyIdentity(c);
  const { rows: facts } = await c.query<{ total: string | null; extras: string | null; valid_until: string | null; language: PaperLanguage; years: number | null; deposit_rule: unknown }>(
    `select v.total_cents::text as total, v.extras_cents::text as extras, to_char(v.valid_until, 'YYYY-MM-DD') as valid_until,
            (select p.sales_language::text from project p where p.id = $2) as language,
            (select c2.labor_warranty_years from company c2 where c2.id = app_company_id()) as years,
            (select ps.deposit_rule from payment_schedule ps where ps.agreement_id = $3 order by ps.schedule_number desc limit 1) as deposit_rule
       from estimate_version v where v.id = $1`,
    [a.version_id, a.project_id, a.id],
  );
  const f = facts[0]!;
  const gate = practiceCopy({
    cityLicenseNo: co.city_license_no,
    exciseLicenseNo: co.excise_license_no,
    legalName: co.legal_name,
    totalCents: f.total === null ? null : BigInt(f.total),
    extrasCents: f.extras === null ? null : BigInt(f.extras),
    paymentScheduleSet: paymentScheduleSet(f.deposit_rule === null ? null : { depositRule: f.deposit_rule }),
    validUntil: f.valid_until,
    warrantyYears: f.years,
    salesLanguage: f.language,
  });
  const notices = noticesRequired({ storm: answerOfColumn(a.storm_answer), insurance: answerOfColumn(a.insurance_answer), ruleSet: a.rule_set });
  const required = new Set<string>(["agreement", "receipt", ...notices.kinds]);
  return {
    gate: gate.practice ? { practice: true as const, reasons: gate.reasons.map((code) => ({ code, wordKey: practiceReasonWordKey(code) })) } : { practice: false as const },
    notices,
    salesLanguage: f.language,
    paper: GATE_KINDS.filter((k) => required.has(k)).map((kind) => {
      const r = paperLanguageFor(kind, f.language);
      return r.ok ? { kind, ok: true as const, language: r.language, wording: r.wording } : { kind, ok: false as const, code: r.code, language: r.language, reason: r.reason };
    }),
  };
}

/** A late cancellation request and its decisions, in the order made (owner6, migration 230). Times are ISO instants; the view localizes them. */
interface RequestRead {
  id: string;
  sent_at: string;
  received_at: string;
  method: string;
  postmark_unreadable: boolean;
  note: string | null;
  file_id: string | null;
  insurer_denial: "none_within_72_hours" | "denied_within_72_hours" | null;
  why: string;
  recorded_at: string;
  decisions: Array<{ decision: "release" | "hold"; costs_kept_cents: string | null; note: string | null; decided_by: string; decided_at: string }>;
}

async function requestsOf(c: pg.PoolClient, agreementId: string): Promise<RequestRead[]> {
  const { rows } = await c.query<Omit<RequestRead, "decisions">>(
    `select id, ${ISO_US("sent_at")} as sent_at, ${ISO_US("received_at")} as received_at, method::text as method, postmark_unreadable, note, file_id,
            insurer_denial, why, ${ISO_US("recorded_at")} as recorded_at
       from cancellation_request where agreement_id = $1 order by seq`,
    [agreementId],
  );
  if (rows.length === 0) return [];
  const { rows: decisions } = await c.query<RequestRead["decisions"][number] & { request_id: string }>(
    `select request_id, decision, costs_kept_cents::text as costs_kept_cents, note, decided_by, ${ISO_US("decided_at")} as decided_at
       from cancellation_decision where request_id = any($1) order by seq`,
    [rows.map((r) => r.id)],
  );
  return rows.map((r) => ({ ...r, decisions: decisions.filter((d) => d.request_id === r.id) }));
}

/** One agreement as the Agreement screen reads it. Every time shown is SQL's local text in the agreement's zone. */
export async function agreementView(c: pg.PoolClient, a: AgreementRow, pack: ResolvedRulesPack) {
  const v = await getVersion(c, a.version_id);
  const signers = await signersOf(c, a.id);
  const signatures = await signaturesOf(c, a.id);
  const { rows: docs } = await c.query<{ kind: string; sha256: string; byte_size: number }>(
    "select kind, sha256, byte_size from agreement_document where agreement_id = $1 order by created_at, kind",
    [a.id],
  );
  const { rows: delivered } = await c.query<{ project_contact_id: string }>(
    `select distinct project_contact_id from delivery where agreement_id = $1 and purpose in ('agreement', 'reminder') and status = 'sent'
       and capability_mode in ('manual', 'live')`,
    [a.id],
  );
  const deliveredTo = new Set(delivered.map((d) => d.project_contact_id));
  // Each signer's latest executed copy, and whether any reached them (invariant 9): the page says when one did not.
  const { rows: copies } = await c.query<{ id: string; project_contact_id: string; status: string; suppressed_reason: string | null; failed_reason: string | null; sent: boolean }>(
    `select distinct on (d.project_contact_id) d.id, d.project_contact_id, d.status, d.suppressed_reason, d.failed_reason,
            exists (select 1 from delivery x where x.agreement_id = d.agreement_id and x.project_contact_id = d.project_contact_id
                      and x.purpose = 'executed_copy' and x.status = 'sent' and x.capability_mode in ('manual', 'live')) as sent
       from delivery d where d.agreement_id = $1 and d.purpose = 'executed_copy' order by d.project_contact_id, d.created_at desc, d.id desc`,
    [a.id],
  );
  const copyOf = new Map(copies.map((d) => [d.project_contact_id, d]));
  const hold = await holdOf(c, a);
  const clocks = hold.clocks;
  const requests = await requestsOf(c, a.id);
  const names = await memberNames(c, [a.approved_by, a.oral_notice_by, a.executed_by, a.hold_released_by, a.cancelled_by, a.voided_by, ...requests.flatMap((r) => r.decisions.map((d) => d.decided_by))]);
  const local = await localizer(c, a.time_zone, [
    ...requests.flatMap((r) => [r.sent_at, r.received_at, r.recorded_at, ...r.decisions.map((d) => d.decided_at)]),
    a.approved_at,
    a.oral_notice_at,
    a.executed_at,
    a.hold_released_at,
    a.cancellation_sent_at,
    a.cancellation_received_at,
    a.cancelled_at,
    a.voided_at,
    ...signatures.flatMap((s) => [s.signed_at_stated, s.notice_acknowledged_at]),
    ...[...clocks.values()].flatMap((k) => [k.starts_at, k.due_at]),
  ]);
  const counting = (contact: string) => signatures.filter((s) => s.project_contact_id === contact && satisfiesGate(s.capability_mode));
  const check = executeCheck({
    agreementState: a.state,
    versionState: v.state,
    versionSuperseded: v.superseded,
    validUntil: v.valid_until,
    today: v.today,
    contractSha256: a.contract_sha256,
    noticeSha256: a.notice_sha256,
    signers: signers.map((s) => ({
      signatures: signatures.filter((g) => g.project_contact_id === s.project_contact_id).map((g) => ({ mode: g.capability_mode, contractSha256: g.contract_sha256, noticeSha256: g.notice_sha256 })),
    })),
  });
  const ownerCheck = a.owner_check_source === null ? null : { source: a.owner_check_source, on: a.owner_checked_on! };
  const clockView = (kind: string) => {
    const k = clocks.get(kind);
    if (!k) return null;
    return {
      kind,
      startsAt: local(k.starts_at),
      startLocalDay: k.start_local_day,
      ends: k.due_at === null ? (k.due_local_day === null ? { known: false as const, reason: k.unknown_reason } : { known: true as const, day: formatLongDay(k.due_local_day) }) : { known: true as const, text: local(k.due_at) },
      dueLocalDay: k.due_local_day,
      rule: k.rule,
      label: "pending counsel",
    };
  };
  const postmark = a.cancellation_postmark_unreadable ? ("unreadable" as const) : ("readable" as const);
  const timeliness = (window: "sd_signing" | "ftc") => {
    const k = clocks.get(window);
    if (!k) return null;
    // A33a (question 57): a mailed cancellation whose postmark cannot be read counts as on time, whether or not a sent time was given.
    if (postmark === "unreadable") {
      const t = cancellationTimeliness({ method: "mail", postmark, sentAtMs: null, windowEndMs: unknown("") });
      return { window, known: true as const, withinWindow: t.known && t.onTime, because: "postmark_unreadable" as const, label: "pending counsel" };
    }
    if (a.cancellation_sent_at === null) return null;
    if (k.due_at === null) return { window, known: false as const, reason: k.unknown_reason, label: "pending counsel" };
    return { window, known: true as const, withinWindow: a.cancellation_sent_at <= k.due_at, label: "pending counsel" };
  };
  const rules = await agreementRules(c, a);
  // C2: the refund line (tenth business day, provisional) and, on a storm job, the storm target (unknown: no signed constant). The storm notice is required unless both stored answers are no (an unanswered one is unknown, A33c1).
  const refund =
    a.state !== "cancelled" || a.cancellation_received_at === null
      ? null
      : await (async () => {
          const [received, sent] = await localTimes(c, a.time_zone, a.cancellation_sent_at === null ? [a.cancellation_received_at!] : [a.cancellation_received_at!, a.cancellation_sent_at]);
          const line = refundLine({
            receivedDay: received!.day,
            pack: pack.pack,
            ...(rules.notices.stormBecause === null ? {} : { storm: true }),
          });
          return {
            receivedDay: received!.day,
            canceledDay: sent === undefined ? null : sent.day,
            day: line.day.known ? { known: true as const, day: line.day.value, text: formatLongDay(line.day.value) } : { known: false as const, reason: line.day.reason },
            provisional: line.provisional,
            stormTarget:
              line.stormTarget === undefined ? null : line.stormTarget.known ? { known: true as const, day: line.stormTarget.value, text: formatLongDay(line.stormTarget.value) } : { known: false as const, reason: line.stormTarget.reason },
          };
        })();
  return {
    id: a.id,
    versionId: a.version_id,
    versionNumber: a.version_number,
    version: versionHeader(v),
    state: a.state,
    shown: agreementShownState({
      stored: a.state,
      versionSuperseded: v.superseded,
      anySentDelivery: deliveredTo.size > 0,
      counting: BigInt(signers.filter((s) => counting(s.project_contact_id).length > 0).length),
      required: BigInt(signers.length),
    }),
    revision: a.revision,
    // Migration 340: the rule set frozen at prepare. On "unknown" no state rule applies; `federal` is the one cancellation window that does.
    ruleSet: a.rule_set,
    federal:
      a.rule_set !== "unknown" || a.executed_at === null
        ? null
        : (() => {
            const k = clocks.get("ftc");
            return k && k.due_at !== null && k.due_local_day !== null ? { lastDay: k.due_local_day, endsLocal: local(k.due_at), rule: "federal rule only" as const } : null;
          })(),
    paperOfRecord: a.paper_of_record,
    ownerCheck,
    // A33c1: the answers stored at prepare, "yes", "no" or "unknown".
    stormAnswer: answerText(answerOfColumn(a.storm_answer)),
    insuranceAnswer: answerText(answerOfColumn(a.insurance_answer)),
    warnings: signerWarnings(signers, ownerCheck),
    rulesPack: {
      version: a.rules_pack_version,
      counsel: a.rules_pack_counsel,
      sha256: a.rules_pack_sha256,
      current: a.rules_pack_sha256 === pack.sha256,
      line: a.rules_pack_counsel === "signed" ? `Rules pack v${a.rules_pack_version} - signed` : `Rules pack v${a.rules_pack_version} - pending counsel`,
    },
    timeZone: a.time_zone,
    hashes: { quote: a.quote_document_sha256, contract: a.contract_sha256, notice: a.notice_sha256 },
    documents: docs.map((d) => ({ kind: d.kind, sha256: d.sha256, short: short(d.sha256), byteSize: d.byte_size, url: `/api/agreements/${a.id}/documents/${d.kind}.pdf` })),
    approved: { by: a.approved_by, name: names.get(a.approved_by) ?? null, at: local(a.approved_at) },
    signers: signers.map((s) => {
      const own = signatures.filter((g) => g.project_contact_id === s.project_contact_id);
      const count = counting(s.project_contact_id);
      return {
        projectContactId: s.project_contact_id,
        contactId: s.contact_id,
        name: s.display_name,
        relationship: s.relationship,
        position: s.position,
        delivered: deliveredTo.has(s.project_contact_id),
        signed: count.length > 0,
        simulatedOnly: count.length === 0 && own.some((g) => g.capability_mode === "simulated"),
        acknowledged: count.length > 0 && count.every((g) => g.notice_acknowledged_at !== null),
        executedCopy: (() => {
          const d = copyOf.get(s.project_contact_id);
          return d ? { deliveryId: d.id, status: d.status, reason: d.suppressed_reason ?? d.failed_reason } : null;
        })(),
        executedCopyDelivered: copyOf.get(s.project_contact_id)?.sent ?? false,
      };
    }),
    signatures: signatures.map((g) => ({
      id: g.id,
      projectContactId: g.project_contact_id,
      method: g.method,
      mode: g.capability_mode,
      counts: satisfiesGate(g.capability_mode),
      note: satisfiesGate(g.capability_mode) ? null : "Simulated: never signs the agreement",
      signedAt: local(g.signed_at_stated),
      acknowledgedAt: local(g.notice_acknowledged_at),
      typedName: g.typed_name,
      returnedFileSha256: g.returned_sha256,
      acknowledgmentFileSha256: g.ack_sha256,
      contractSha256: g.contract_sha256,
      noticeSha256: g.notice_sha256,
    })),
    oralNotice: a.oral_notice_at === null ? null : { at: local(a.oral_notice_at), by: a.oral_notice_by, name: names.get(a.oral_notice_by!) ?? null, script: "pending counsel" },
    executed: a.executed_at === null ? null : { at: local(a.executed_at), by: a.executed_by, name: names.get(a.executed_by!) ?? null },
    clocks:
      a.executed_at === null
        ? { started: false as const, note: "Windows start when the agreement is executed" }
        : {
            started: true as const,
            sd: clockView("sd_signing"),
            ftc: clockView("ftc"),
            hold: clockView("hold"),
            refund: clockView("refund"),
            insurerDenial: "Insurance jobs only; not recorded (S26)",
          },
    hold: {
      status: hold.state.status,
      reasons: hold.state.status === "held" ? hold.state.reasons : hold.state.status === "cancelled" ? ["cancelled"] : [],
      reasonText: (hold.state.status === "held" ? hold.state.reasons : hold.state.status === "cancelled" ? (["cancelled"] as HoldReason[]) : []).map((r) =>
        r === "mail_grace_unset" && a.rule_set === "unknown" ? RULE_SET_UNKNOWN_CLOCK.hold : HOLD_REASON_TEXT[r],
      ),
      // legal1: the override is never withheld. While the hold is held on an executed agreement it is offered; each unmet condition is a warning to acknowledge.
      canOverride: hold.state.status === "held" && a.state === "executed",
      released:
        a.hold_released_at === null
          ? null
          : { at: local(a.hold_released_at), kind: a.hold_release_kind, by: a.hold_released_by, name: names.get(a.hold_released_by!) ?? null, overrideReason: a.hold_override_reason },
    },
    executeCheck: check,
    gate: rules.gate,
    notices: rules.notices,
    salesLanguage: rules.salesLanguage,
    paper: rules.paper,
    refund,
    cancellation:
      a.state !== "cancelled"
        ? null
        : {
            customerSentAt: local(a.cancellation_sent_at),
            receivedAt: local(a.cancellation_received_at),
            method: a.cancellation_method,
            note: a.cancellation_note,
            refundDueBy: a.refund_due_by === null ? { known: false, reason: clocks.get("refund")?.unknown_reason ?? "unknown" } : { known: true, day: a.refund_due_by, text: formatLongDay(a.refund_due_by) },
            refundLabel: "pending counsel",
            restocking: "amount not set - pending counsel",
            postmark,
            timeliness: [timeliness("sd_signing"), timeliness("ftc")],
            orders: "Orders permanently blocked",
            by: a.cancelled_by,
            name: names.get(a.cancelled_by!) ?? null,
            at: local(a.cancelled_at),
          },
    // owner6: late cancellation requests and the Owner's decisions, oldest first. The agreement stays executed while one is open or held.
    cancellationRequests: requests.map((r) => ({
      id: r.id,
      sentAt: local(r.sent_at),
      receivedAt: local(r.received_at),
      method: r.method,
      postmarkUnreadable: r.postmark_unreadable,
      note: r.note,
      insurerDenial: r.insurer_denial,
      recordedAt: local(r.recorded_at),
      why: r.why,
      decisions: r.decisions.map((d) => ({ decision: d.decision, costsKeptCents: d.costs_kept_cents, note: d.note, decidedAt: local(d.decided_at), decidedBy: names.get(d.decided_by) ?? null })),
    })),
    voided: a.state !== "voided" ? null : { reason: a.void_reason, by: a.voided_by, name: names.get(a.voided_by!) ?? null, at: local(a.voided_at) },
  };
}

// ---------- the routes ----------

export function registerAgreementRoutes(api: express.Router, route: Route, options: { db: RequestPool; auth: Auth; rulesPack: ResolvedRulesPack }): void {
  const { db, auth } = options;
  const resolved = options.rulesPack;
  const pack = resolved.pack;

  const viewOf = async (c: pg.PoolClient, id: string) => agreementView(c, await getAgreement(c, id), resolved);

  // The Agreement screen's data. Crew 403 (authorize), another company's project 404 (RLS).
  api.get("/projects/:id/agreement", route("agreement.read", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const co = await companyIdentity(c);
    const { rows: versions } = await c.query<{ id: string; number: number; state: string; document_sha256: string | null; valid_until: string | null; superseded: boolean }>(
      `select v.id, v.number, v.state, v.document_sha256, to_char(v.valid_until, 'YYYY-MM-DD') as valid_until,
              exists (select 1 from estimate_version s where s.company_id = v.company_id and s.supersedes_id = v.id) as superseded
         from estimate_version v
         join estimate_option o on o.company_id = v.company_id and o.id = v.option_id
        where v.project_id = $1 and o.position = 1 and v.state in ('approved', 'issued', 'accepted') order by v.number`,
      [project.id],
    );
    const { rows: all } = await c.query<AgreementRow & { created_at: Date }>(
      `${AGREEMENT_SELECT} where a.project_id = $1 order by (a.state = 'voided'), a.created_at desc`,
      [project.id],
    );
    const live = all[0] ?? null;
    const gate = await orderGate(c, project.id);
    const ruleSet = await projectRuleSet(c, project.id);
    const { rows: contacts } = await c.query<{ id: string; contact_id: string; role: string; name: string }>(
      `select pc.id, pc.contact_id, pc.role, ct.name from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id
        where pc.project_id = $1 and pc.role in ('owner', 'signer') order by pc.created_at, pc.id`,
      [project.id],
    );
    // For the send and consent forms (T13 screens): each contact's phone and email, masked as the delivery log shows
    // them, with their channel consent, and the manual e-records consent already on file per channel (N18-7).
    const { rows: points } = await c.query<{ id: string; contact_id: string; kind: "phone" | "email"; normalized: string; may_text: boolean; may_email: boolean }>(
      // Text and email are offered by the one rule the project read's mayText uses (058): consent, no opt-out, no customer stop, merge group included.
      `select cp.id, cp.contact_id, cp.kind, cp.normalized,
              contact_point_may_contact(cp.id, 'text', $2) as may_text, contact_point_may_contact(cp.id, 'email', $2) as may_email
         from contact_point cp
        where cp.contact_id = any($1::uuid[]) and cp.normalized <> '' order by cp.created_at, cp.id`,
      [contacts.map((p) => p.contact_id), project.id],
    );
    const { rows: consents } = await c.query<{ contact_id: string; channel: string; at: string }>(
      `select pc.contact_id, e.detail ->> 'channel' as channel, ${ISO_US("min(e.captured_at)")} as at from evidence e
         join project_contact pc on pc.company_id = e.company_id and pc.id::text = e.subject_id
        where e.kind = 'e_records_consent' and e.capability_mode in ('manual', 'live') and e.subject_table = 'project_contact' and pc.project_id = $1
        group by pc.contact_id, e.detail ->> 'channel'`,
      [project.id],
    );
    // Local text needs Central time (CLK-1); a company on another zone (time_zone_mismatch) reads "on file".
    const consentLocal: Local =
      co.time_zone === pack.timeZone ? await localizer(c, co.time_zone, consents.map((r) => r.at)) : (iso) => (iso === null ? null : "on file");
    const masked = (kind: "phone" | "email", value: string) => {
      if (kind === "phone") return `phone ending ${value.slice(-4)}`;
      const at = value.indexOf("@");
      return at <= 0 ? "email" : `${value[0]}***${value.slice(at)}`;
    };
    const manage = can(actor, "agreement.manage");
    const { rows: members } = manage
      ? await c.query<{ user_id: string; name: string }>(
          "select n.user_id, n.name from company_member_names() n join membership m on m.user_id = n.user_id and m.revoked_at is null order by n.name, n.user_id",
        )
      : { rows: [] as { user_id: string; name: string }[] };
    // The page's day is the job's (project_time_zone: its area's, else the company's; A60e): it is the day a link's last day is held to.
    const { rows: today } = await c.query<{ day: string }>("select to_char((now() at time zone project_time_zone(app_company_id(), $1))::date, 'YYYY-MM-DD') as day", [project.id]);
    // The Payments line: collected and outstanding, for payment.read on an executed or cancelled agreement (T14).
    // The agreement is the one the Payments page shows (at most one per project), not the newest row on this page.
    const paid = can(actor, "payment.read")
      ? (await c.query<AgreementRow>(
          `${AGREEMENT_SELECT} where a.project_id = $1 and a.state in ('executed', 'cancelled') order by a.executed_at desc nulls last, a.created_at desc limit 1`,
          [project.id],
        )).rows[0] ?? null
      : null;
    const summary = paid !== null ? ((await loadLedgerIfKnown(c, paid))?.summary ?? null) : null; // null too while the contract total is unknown (no figure, never 0)
    const payments = summary === null ? null : { collected: formatDollars(summary.collected), outstanding: formatDollars(summary.outstanding), refunded: formatDollars(summary.refunded), reversed: formatDollars(summary.reversed), state: paid!.state as "executed" | "cancelled" };
    // A33c2: the job's sales language (before any agreement exists, the page names a Spanish sale's refusal) and, for attaching a signed copy, whether this person may: the Owner or an Admin,
    // or a Sales member who may hand over and sold this job (the returns route's own check, assertSalesMayAttach).
    const { rows: sale } = await c.query<{ language: string | null; sold_by: string | null }>("select sales_language::text as language, sold_by from project where id = $1", [project.id]);
    const attach = manage || (actor.role === "estimator" && can(actor, "delivery.handover") && sale[0]?.sold_by === actor.userId);
    // A33d2: Sales hand over on a job they sold only (job-scope's own-job rule refuses the rest); other roles by their grant.
    const handover = can(actor, "delivery.handover") && (actor.role !== "estimator" || sale[0]?.sold_by === actor.userId);
    // A32: the contract total is customer paper: the General contractor reads the page with no amount, unless the Owner or an Admin lifted it (his stored Customer amounts permission).
    // owner6: the late-request cards (and the costs the Owner kept) are for the Owner or an Admin; everyone else reads none.
    const full = live ? await agreementView(c, live, resolved) : null;
    const view = full !== null && !manage ? { ...full, cancellationRequests: [] as typeof full.cancellationRequests } : full;
    const agreement = view !== null && refusesCustomerPaper(actor, "amounts") ? { ...view, version: Object.fromEntries(Object.entries(view.version).filter(([k]) => k !== "total")) as Omit<typeof view.version, "total"> } : view;
    return {
      body: {
        project: { id: project.id, addressLine: project.address_line, unit: project.unit, city: project.city },
        can: { manage: can(actor, "agreement.manage"), send: can(actor, "delivery.send"), handover, payment: can(actor, "payment.read"), attach },
        salesLanguage: sale[0]?.language ?? "en",
        ruleSet: ruleSet.known ? { known: true, key: ruleSet.value } : { known: false, reason: ruleSet.reason },
        rulesPack: { version: pack.version, counsel: pack.counsel, line: rulesPackLine(pack), sha256: resolved.sha256 },
        company: { ...s49View(co, (await c.query<{ value: string | null }>("select value from company_legal_value where field = 'company_phone' order by seq desc limit 1")).rows[0]?.value ?? null), timeZone: co.time_zone, timeZoneMatches: co.time_zone === pack.timeZone },
        eligibleVersions: versions
          .filter((v) => !v.superseded)
          .map((v) => ({ id: v.id, number: v.number, state: v.state, documentSha256: v.document_sha256, validUntil: v.valid_until === null ? { known: false, reason: "unset (CLK-10)" } : { known: true, value: v.valid_until } })),
        contacts: contacts.map((p) => ({
          projectContactId: p.id,
          contactId: p.contact_id,
          role: p.role,
          name: p.name,
          points: points
            .filter((x) => x.contact_id === p.contact_id)
            .map((x) => ({ id: x.id, kind: x.kind, masked: masked(x.kind, x.normalized), consent: x.kind === "phone" ? x.may_text : x.may_email })),
          eRecords: {
            sms: consentLocal(consents.find((r) => r.contact_id === p.contact_id && r.channel === "sms")?.at ?? null),
            email: consentLocal(consents.find((r) => r.contact_id === p.contact_id && r.channel === "email")?.at ?? null),
          },
        })),
        members: members.map((m) => ({ userId: m.user_id, name: m.name })),
        today: today[0]!.day,
        agreement,
        history: all.map((x) => ({ id: x.id, state: x.state, versionNumber: x.version_number })),
        orderGate: gate,
        payments,
        // legal1: the legal warnings that apply now (pending, or acknowledged with who and when; acknowledged ones stay after execute and release), so the screen shows them.
        warnings: await readWarnings(c, project.id, live),
      },
    };
  }));

  // What prepare would print, with no write.
  api.post("/quote-versions/:id/agreements/preview", route("agreement.manage", async (req, _actor, c) => {
    const v = await getVersion(c, idParam(req));
    const input = parsePrepare(obj(req.body));
    const built = await buildDocuments(c, v, input, randomUUID(), pack, await jobRuleSet(c, v.project_id));
    return {
      body: {
        contract: { lines: built.contractPrinted.lines },
        notice: { lines: built.noticePrinted?.lines ?? [] },
        missing: built.missingContact,
        unprintable: built.unprintable,
        warnings: signerWarnings(input.signers, input.ownerCheck),
        // legal1: the legal warnings prepare would ask to acknowledge (WarningView[]); preview never refuses for them. `warnings` above stays the signer codes.
        legalWarnings: await groupViews(c, await ruleSetGroup(c, v.project_id)),
      },
    };
  }));

  // Prepare, which is also Owner/Admin's approval: the contract and notice rendered once and stored, the signers named.
  api.post("/quote-versions/:id/agreements", route("agreement.manage", async (req, _actor, c) => {
    const versionId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const input = parsePrepare(b);
    const requestSha256 = sha256Hex(canonicalJson({ versionId, signers: input.signers, paperOfRecord: input.paperOfRecord, ownerCheck: input.ownerCheck, ...(input.storm === null ? {} : { stormAnswer: input.storm }), ...(input.insurance === null ? {} : { insuranceAnswer: input.insurance }) }));
    const v = await lockedVersion(c, versionId);
    const { rows: replay } = await c.query<{ id: string; request_sha256: string }>("select id, request_sha256 from agreement where idempotency_key = $1", [key]);
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return { body: { agreement: await viewOf(c, replay[0].id) } };
    }
    const ruleSet = await jobRuleSet(c, v.project_id);
    if (!["approved", "issued", "accepted"].includes(v.state)) throw new HttpError(409, "version_closed", `Version ${v.number} is ${v.state}; only an approved, issued or accepted version gets an agreement.`);
    if (v.superseded) throw new HttpError(409, "superseded", `Version ${v.number} has a newer version.`);
    if (await projectHasAcceptedVersion(c, v.project_id, v.id)) throw new HttpError(409, "version_accepted", "Another version of this project is accepted; changes go through a change order.");
    if (v.state !== "accepted" && v.valid_until !== null && v.today > v.valid_until) throw new HttpError(409, "expired", `The price was valid until ${v.valid_until}.`);
    const { rows: live } = await c.query("select 1 from agreement where version_id = $1 and state <> 'voided'", [v.id]);
    if (live.length > 0) throw new HttpError(409, "agreement_exists", `Version ${v.number} already has a live agreement; void it first.`);
    const agreementId = randomUUID();
    const built = await buildDocuments(c, v, input, agreementId, pack, ruleSet);
    if (built.co.legal_name === null || built.co.legal_address === null || built.noticePrinted === null) {
      throw new HttpError(409, "required_fields", "Set the company's legal name, address and phone first (S49): the notice of cancellation must give them.", {
        fields: [
          ...(built.co.legal_name === null ? (built.co.legal_missing.length > 0 ? built.co.legal_missing : ["legalName"]) : []),
          ...(built.co.legal_address === null ? ["legalAddress"] : []),
          ...built.missingContact,
        ],
      });
    }
    if (built.co.time_zone !== pack.timeZone) {
      throw new HttpError(409, "time_zone_mismatch", `The company's time zone (${built.co.time_zone}) is not the rules pack's (${pack.timeZone}, CLK-1).`);
    }
    if (built.unprintable.length > 0) {
      throw new HttpError(409, "unprintable_text", "The agreement's PDF cannot print some of this text; correct it on the contact or company record.", { fields: built.unprintable });
    }
    // legal1: a job whose state rules are unknown prepares once its warning is acknowledged (every impossible case above has already said what to add).
    await requireGroupsAcknowledged(c, await ruleSetGroup(c, v.project_id), b);
    const contractJson = contractPaperToCanonical(built.contract, built.contractPrinted);
    const printedNotice = built.noticePrinted;
    const noticeJson = noticePaperToCanonical(built, printedNotice);
    const sampleNote = (await projectIsSample(c, v.project_id)) ? SAMPLE_PRICES_NOTE : undefined;
    const contractPdf = renderContractPaperPdf(built.contractPrinted, agreementId, built.footerText, built.language, sampleNote);
    const noticePdf = renderNoticePaperPdf(printedNotice, agreementId, built.footerText, built.language, sampleNote);
    await c.query(
      `insert into agreement (id, company_id, project_id, option_id, version_id, version_number, quote_document_sha256, rules_pack_version,
         rules_pack_sha256, rules_pack_counsel, time_zone, paper_of_record, owner_check_source, owner_checked_on, contract_sha256, notice_sha256,
         idempotency_key, request_sha256, storm_answer, insurance_answer, rule_set)
       values ($1, app_company_id(), $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::date, $14, $15, $16, $17, $18, $19, $20)`,
      [
        agreementId,
        v.project_id,
        v.option_id,
        v.id,
        v.number,
        v.document_sha256,
        pack.version,
        resolved.sha256,
        pack.counsel,
        pack.timeZone,
        input.paperOfRecord,
        input.ownerCheck?.source ?? null,
        input.ownerCheck?.on ?? null,
        sha256Hex(contractPdf),
        sha256Hex(noticePdf),
        key,
        requestSha256,
        columnOfAnswer(input.storm),
        columnOfAnswer(input.insurance),
        ruleSet,
      ],
    );
    for (const [i, s] of input.signers.entries()) {
      await c.query(
        "insert into agreement_signer (company_id, agreement_id, project_contact_id, display_name, relationship, position) values (app_company_id(), $1, $2, $3, $4, $5)",
        [agreementId, s.projectContactId, built.names[i], s.relationship, i + 1],
      );
    }
    await insertDocument(c, agreementId, "contract", CONTRACT_PAPER_SCHEMA, contractJson, contractPdf, built.contractPrinted.wording);
    await insertDocument(c, agreementId, "notice", NOTICE_TEMPLATE_SCHEMA, noticeJson, noticePdf, printedNotice.wording);
    return { status: 201, body: { agreement: await viewOf(c, agreementId) } };
  }));

  // Void, from approved only (a reason; Owner/Admin; the revision read).
  api.post("/agreements/:id/void", route("agreement.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const rev = revision(b);
    const reason = printable(text(b, "reason", 500), "reason");
    const { a } = await lockedAgreement(c, id);
    if (a.state !== "approved") throw new HttpError(409, "not_voidable", `This agreement is ${a.state}; only an approved agreement is voided.`);
    if (a.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${a.revision}.`);
    const { rows } = await c.query("update agreement set state = 'voided', void_reason = $1 where id = $2 and revision = $3 returning id", [reason, id, rev]);
    if (!rows[0]) return staleOrMissing(c, "agreement", id);
    return { body: { agreement: await viewOf(c, id) } };
  }));

  // Stored bytes, served as stored: the contract, the notice or the execution record open inline; a returned file is the
  // customer's own bytes, so it downloads as an attachment under a sandbox policy and never runs on the app's origin
  // (review F22).
  const bytesRoute =
    (action: Action, read: (req: Request, actor: Actor, c: pg.PoolClient) => Promise<{ bytes: Buffer; type: string; name: string; sha256: string }>, options: { foreign?: boolean } = {}) =>
    async (req: Request, res: Response, next: NextFunction) => {
      try {
        const actor = authorize(await resolveActor(auth, db, headersOf(req)), action);
        const out = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, async (c) => {
          await jobScopeFor(c, actor, action, req); // A15: a Sales person reads a job's amounts only on a job they sold
          return read(req, actor, c);
        });
        res.status(200);
        res.setHeader("content-type", out.type);
        res.setHeader("content-length", String(out.bytes.length));
        res.setHeader("content-disposition", `${options.foreign ? "attachment" : "inline"}; filename="${out.name}"`);
        if (options.foreign) res.setHeader("content-security-policy", "sandbox; default-src 'none'; frame-ancestors 'none'");
        res.setHeader("cache-control", "private, no-store");
        res.setHeader("etag", `"${out.sha256}"`);
        res.setHeader("x-rooftec-document-sha256", out.sha256);
        res.setHeader("x-content-type-options", "nosniff");
        res.end(out.bytes);
      } catch (error) {
        next(error);
      }
    };

  api.get("/agreements/:id/documents/:file", bytesRoute("agreement.read", async (req, actor, c) => {
    refuseCustomerPaper(actor, "amounts"); // A32: lifted by his stored Customer amounts permission
    const id = idParam(req);
    const kind = { "contract.pdf": "contract", "notice.pdf": "notice", "execution_record.pdf": "execution_record" }[String(req.params.file)];
    if (!kind) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query<{ pdf: Buffer; sha256: string }>("select pdf, sha256 from agreement_document where agreement_id = $1 and kind = $2", [id, kind]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return { bytes: rows[0].pdf, type: "application/pdf", name: `agreement-${id.slice(0, 8)}-${kind}.pdf`, sha256: rows[0].sha256 };
  }));

  // The oral notice of the right to cancel (S24): when and by whom, once.
  api.post("/agreements/:id/oral-notice", route("agreement.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const rev = revision(b);
    const givenAt = instantField(b, "givenAt")!;
    const givenBy = text(b, "givenBy", 200);
    const a = await getAgreement(c, id);
    if (a.oral_notice_at !== null) throw new HttpError(409, "already_recorded", "The oral notice is already recorded; it is recorded once.");
    if (a.state !== "approved" && a.state !== "executed") throw new HttpError(409, "agreement_closed", `This agreement is ${a.state}.`);
    const { rows: ok } = await c.query<{ past: boolean; member: boolean }>(
      "select $1::timestamptz <= now() as past, exists (select 1 from membership where user_id = $2 and revoked_at is null) as member",
      [givenAt, givenBy],
    );
    if (!ok[0]!.past) throw new HttpError(400, "invalid", "givenAt cannot be in the future.");
    if (!ok[0]!.member) throw new HttpError(400, "invalid", "givenBy is an active member of the company.");
    // The execution record prints "given by <name>": a name the PDF cannot print is refused now, while it can still be
    // corrected, never at execution once the notice is recorded for good (review F9).
    const giver = ((await memberNames(c, [givenBy])).get(givenBy) ?? "").normalize("NFC");
    const bad = unprintableCharacters(giver);
    if (bad.length > 0) {
      throw new HttpError(409, "unprintable_text", `The execution record cannot print ${bad.join(", ")} in this member's name; correct the name on the account first.`, { fields: ["givenBy"] });
    }
    if (a.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${a.revision}.`);
    const { rows } = await c.query("update agreement set oral_notice_at = $1::timestamptz, oral_notice_by = $2 where id = $3 and revision = $4 returning id", [givenAt, givenBy, id, rev]);
    if (!rows[0]) return staleOrMissing(c, "agreement", id);
    return { body: { agreement: await viewOf(c, id) } };
  }));

  // A returned file: the signed paper as a PDF, JPEG or PNG (PHO-3 at most), its SHA-256 checked. Idempotent by hash.
  const MEDIA = ["application/pdf", "image/jpeg", "image/png"] as const;
  const MAGIC: Record<(typeof MEDIA)[number], number[]> = {
    "application/pdf": [0x25, 0x50, 0x44, 0x46, 0x2d],
    "image/jpeg": [0xff, 0xd8, 0xff],
    "image/png": [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  };
  const rawReturn = express.raw({ type: [...MEDIA], limit: PHOTO_MAX_BYTES });
  const tooLarge = () =>
    new HttpError(413, "too_large", `A returned file is at most ${PHOTO_MAX_BYTES / 1_000_000} MB (PHO-3): scan it at a lower resolution, or send its pages as separate files.`);
  // Authorized before the body is read, as the photo chunks (T8): a stranger, Crew or an Estimator cannot make the server
  // buffer up to PHO-3 bytes (review F6). A declared length over PHO-3 is refused before reading too (review F38).
  // A33a (Files line): a Sales member attaches a signed copy for the Owner, on a job he sold, while the agreement is approved. Asked before the
  // body is read and again with the stored rows. Reading stays with agreement.manage; the database guard of migration 110 asks the same.
  async function assertSalesMayAttach(c: pg.PoolClient, actor: Actor, id: string, purpose: string): Promise<void> {
    const agreement = await getAgreement(c, id);
    const { rows: sold } = await c.query<{ sold_by: string | null }>("select sold_by from project where id = $1", [agreement.project_id]);
    if (sold[0]?.sold_by !== actor.userId) throw new HttpError(403, "not_your_job", SALES_NOT_YOURS);
    if (agreement.state !== "approved") throw new HttpError(403, "forbidden", `This agreement is ${agreement.state}; Sales attach a signed copy only while it is approved.`);
    if (purpose !== "signature") throw new HttpError(403, "forbidden", "Sales attach a signed copy of the agreement only.");
  }
  api.post("/agreements/:id/returns", async (req: Request, res: Response, next: NextFunction) => {
    try {
      // The Owner or an Admin (agreement.manage), or a Sales member who may hand an approved agreement over (his stored level, through can()) on a
      // job he sold. Everyone else, and a Sales member on a job that is not his or an agreement that is not approved, is refused before the body is read.
      const actor = authorize(await resolveActor(auth, db, headersOf(req)), "agreement.read");
      if (!can(actor, "agreement.manage")) {
        if (actor.role !== "estimator" || !can(actor, "delivery.handover")) throw new HttpError(403, "forbidden", "Your role does not allow this.");
        const purpose = oneOf(req.query, "purpose", ["signature", "acknowledgment", "cancellation"] as const);
        await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, (c) => assertSalesMayAttach(c, actor, idParam(req), purpose));
      }
      const declared = Number(req.headers["content-length"] ?? Number.NaN);
      if (Number.isFinite(declared) && declared > PHOTO_MAX_BYTES) throw tooLarge();
      await new Promise<void>((resolve, reject) =>
        rawReturn(req, res, (err?: unknown) => (err ? reject((err as { type?: string }).type === "entity.too.large" ? tooLarge() : err) : resolve())),
      );
      const out = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, (c) => storeReturn(req, actor, c));
      res.status(out.status ?? 200).json(out.body);
    } catch (error) {
      next(error);
    }
  });
  async function storeReturn(req: Request, actor: Actor, c: pg.PoolClient): Promise<{ status?: number; body: unknown }> {
    const id = idParam(req);
    const purpose = oneOf(req.query, "purpose", ["signature", "acknowledgment", "cancellation"] as const);
    const mediaType = String(req.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase() as (typeof MEDIA)[number];
    const bytes = req.body as unknown;
    if (!MEDIA.includes(mediaType) || !Buffer.isBuffer(bytes) || bytes.length < 5) throw new HttpError(400, "invalid", "Send the returned paper as a PDF, JPEG or PNG.");
    if (!MAGIC[mediaType].every((byte, i) => bytes[i] === byte)) throw new HttpError(400, "invalid", `The bytes are not a ${mediaType} file.`);
    const sha256 = sha256Hex(bytes);
    if (req.headers["x-rooftec-sha256"] !== sha256) throw new HttpError(400, "hash_mismatch", "x-rooftec-sha256 must be the SHA-256 of the bytes sent; the file changed on the way.");
    await getAgreement(c, id);
    if (!can(actor, "agreement.manage")) await assertSalesMayAttach(c, actor, id, purpose);
    // One row per hash and purpose: the same bytes returned for another purpose (a notice copy first filed as a
    // signature) get their own row, so they can still be the cancellation's file (review F40).
    const cols = "id, purpose, media_type, byte_size, sha256";
    const { rows } = await c.query(
      `insert into agreement_return_file (company_id, agreement_id, purpose, media_type, bytes, byte_size, sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6) on conflict (company_id, agreement_id, sha256, purpose) do nothing returning ${cols}`,
      [id, purpose, mediaType, bytes, bytes.length, sha256],
    );
    if (rows[0]) return { status: 201, body: { file: rows[0] } };
    const { rows: same } = await c.query(`select ${cols} from agreement_return_file where agreement_id = $1 and sha256 = $2 and purpose = $3`, [id, sha256, purpose]);
    return { body: { file: same[0] } };
  }

  api.get("/agreements/:id/returns/:fileId", bytesRoute("agreement.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const fileId = String(req.params.fileId);
    if (!isUuid(fileId)) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query<{ bytes: Buffer; media_type: string; sha256: string }>(
      "select bytes, media_type, sha256 from agreement_return_file where agreement_id = $1 and id = $2",
      [id, fileId.toLowerCase()],
    );
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const ext = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" }[rows[0].media_type] ?? "bin";
    return { bytes: rows[0].bytes, type: rows[0].media_type, name: `return-${rows[0].sha256.slice(0, 12)}.${ext}`, sha256: rows[0].sha256 };
  }, { foreign: true }));

  // A signed return, recorded by Owner/Admin: manual evidence bound to the contract and notice hashes (CG4).
  api.post("/agreements/:id/signatures", route("agreement.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const input = {
      projectContactId: uuidField(b, "projectContactId"),
      method: oneOf(b, "method", ["pdf_returned", "paper_in_person"] as const),
      returnedFileId: uuidField(b, "returnedFileId"),
      signedAtStated: instantField(b, "signedAtStated")!,
      noticeAcknowledgedAt: instantField(b, "noticeAcknowledgedAt", true),
      ackReturnedFileId: b.ackReturnedFileId === undefined || b.ackReturnedFileId === null ? null : uuidField(b, "ackReturnedFileId"),
      contractSha256: sha(b, "contractSha256"),
      noticeSha256: sha(b, "noticeSha256"),
    };
    const requestSha256 = sha256Hex(canonicalJson({ agreementId: id, ...input }));
    const { a, v } = await lockedAgreement(c, id);
    const { rows: replay } = await c.query<{ id: string; agreement_id: string; request_sha256: string }>(
      "select id, agreement_id, request_sha256 from agreement_signature where idempotency_key = $1",
      [key],
    );
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256 || replay[0].agreement_id !== id) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return { body: { signatureId: replay[0].id, agreement: await viewOf(c, id) } };
    }
    const { rows: facts } = await c.query<{ signer: boolean; delivered: boolean; signed: boolean; file: boolean; in_range: boolean; ack_ok: boolean }>(
      `select exists (select 1 from agreement_signer where agreement_id = $1 and project_contact_id = $2) as signer,
              exists (select 1 from delivery d where d.agreement_id = $1 and d.project_contact_id = $2 and d.purpose in ('agreement', 'reminder')
                        and d.status = 'sent' and d.capability_mode in ('manual', 'live') and d.sent_at <= $3::timestamptz) as delivered,
              exists (select 1 from agreement_signature g where g.agreement_id = $1 and g.project_contact_id = $2 and g.capability_mode in ('manual', 'live')) as signed,
              exists (select 1 from agreement_return_file f where f.agreement_id = $1 and f.id = $4) as file,
              ($3::timestamptz between (select approved_at from agreement where id = $1) and now()) as in_range,
              ($5::timestamptz is null or $5::timestamptz <= now()) as ack_ok`,
      [id, input.projectContactId, input.signedAtStated, input.returnedFileId, input.noticeAcknowledgedAt],
    );
    const f = facts[0]!;
    const check = signatureCheck({
      agreementState: a.state,
      versionState: v.state,
      versionSuperseded: v.superseded,
      agreement: { contractSha256: a.contract_sha256, noticeSha256: a.notice_sha256 },
      signed: { contractSha256: input.contractSha256, noticeSha256: input.noticeSha256 },
      isSigner: f.signer,
      mode: "manual",
      delivered: f.delivered,
      alreadySigned: f.signed,
    });
    // Carson, 2026-12-16 (legal 1, part 3): a signature before any confirmed delivery warns and goes ahead on Acknowledge. It is the only code that does;
    // every other code stays a refusal (record integrity: a signer of this agreement, one counting signature, this contract and notice).
    const notDeliveredOnly = !check.ok && check.codes.every((x) => x === "not_delivered");
    if (!check.ok && !notDeliveredOnly) {
      const messages: Record<string, string> = {
        late_signature: "This agreement is no longer open for signatures (voided, executed, or its version closed or superseded).",
        version_closed: "The quote version is closed.",
        document_mismatch: "The signed documents are not this agreement's contract and notice.",
        not_a_signer: "That contact does not sign this agreement.",
        not_delivered: "The agreement was not delivered to this signer (confirmed as sent) before the stated signing time.",
        already_signed: "This signer's signature is already recorded.",
      };
      // not_delivered is only a warning: when it comes with a refusal, the refusal is the answer.
      const first = check.codes.find((x) => x !== "not_delivered") ?? check.codes[0]!;
      throw new HttpError(409, first, messages[first] ?? "The signature cannot be recorded.", { codes: check.codes });
    }
    if (!f.file) throw new HttpError(404, "not_found", "That file was not returned for this agreement.");
    if (!f.in_range) throw new HttpError(400, "invalid", "signedAtStated falls between the agreement's approval and now.");
    if (!f.ack_ok) throw new HttpError(400, "invalid", "noticeAcknowledgedAt cannot be in the future.");
    if (notDeliveredOnly) {
      await requireAcknowledged(
        c,
        { table: "agreement", id, projectId: a.project_id },
        [{
          key: "legal.signature.not_delivered",
          text: "The agreement was not delivered to this signer (confirmed as sent) before the stated signing time. Acknowledge to record the signature anyway.",
          values: { projectContactId: input.projectContactId, signedAt: input.signedAtStated },
        }],
        req.body,
      );
    }
    const { rows } = await c.query<{ id: string }>(
      `insert into agreement_signature (company_id, agreement_id, version_id, project_contact_id, contract_sha256, notice_sha256, method, capability_mode,
         returned_file_id, signed_at_stated, notice_acknowledged_at, ack_returned_file_id, recorded_by, idempotency_key, request_sha256, created_xact)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, 'manual', $7, $8::timestamptz, $9::timestamptz, $10, app_user_id(), $11, $12, 0) returning id`,
      [id, a.version_id, input.projectContactId, input.contractSha256, input.noticeSha256, input.method, input.returnedFileId, input.signedAtStated, input.noticeAcknowledgedAt, input.ackReturnedFileId, key, requestSha256],
    );
    return { status: 201, body: { signatureId: rows[0]!.id, agreement: await viewOf(c, id) } };
  }));

  // The customer's acknowledgment of the two-copy notice (S24), once, on a counting signature.
  api.post("/agreements/:id/signatures/:sigId/acknowledgment", route("agreement.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const sigId = String(req.params.sigId);
    if (!isUuid(sigId)) throw new HttpError(404, "not_found", "Not found.");
    const b = obj(req.body);
    const at = instantField(b, "acknowledgedAt")!;
    const fileId = b.returnedFileId === undefined || b.returnedFileId === null ? null : uuidField(b, "returnedFileId");
    const { rows: found } = await c.query<{ mode: string; acked: boolean; future: boolean }>(
      "select capability_mode as mode, notice_acknowledged_at is not null as acked, $3::timestamptz > now() as future from agreement_signature where id = $1 and agreement_id = $2",
      [sigId.toLowerCase(), id, at],
    );
    const s = found[0];
    if (!s) throw new HttpError(404, "not_found", "Not found.");
    if (s.acked) throw new HttpError(409, "already_recorded", "The acknowledgment is already recorded; it is recorded once.");
    if (!satisfiesGate(s.mode as "manual")) throw new HttpError(409, "simulated_signature", "A simulated signature has no acknowledgment that counts.");
    if (s.future) throw new HttpError(400, "invalid", "acknowledgedAt cannot be in the future.");
    if (fileId !== null) {
      const { rows: file } = await c.query("select 1 from agreement_return_file where agreement_id = $1 and id = $2", [id, fileId]);
      if (!file[0]) throw new HttpError(404, "not_found", "That file was not returned for this agreement.");
    }
    await c.query("update agreement_signature set notice_acknowledged_at = $1::timestamptz, ack_returned_file_id = $2 where id = $3", [at, fileId, sigId.toLowerCase()]);
    return { body: { agreement: await viewOf(c, id) } };
  }));

  // Manual e-records consent for one contact and channel (N18-7; wording pending counsel). Delivery by SMS or email
  // needs it, beside the contact point's own channel consent. A create carries its idempotency key (invariant 4): a
  // replay returns the first row, a different request with the same key is refused (review F36).
  api.post("/contacts/:id/erecords-consent", route("agreement.manage", async (req, _actor, c) => {
    const contactId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const projectId = uuidField(b, "projectId");
    const channel = oneOf(b, "channel", ["sms", "email"] as const);
    const consentedAt = instantField(b, "consentedAt")!;
    const method = oneOf(b, "method", ["in_writing", "verbal"] as const);
    const requestSha256 = sha256Hex(canonicalJson({ contactId, projectId, channel, consentedAt, method }));
    // One request per key at a time: the second waits here and then finds the first row.
    await c.query("select pg_advisory_xact_lock(hashtextextended('erecords-consent:' || $1, 0))", [key]);
    const { rows: replay } = await c.query<{ id: string; subject_id: string; request_sha256: string | null }>(
      "select id, subject_id, detail ->> 'requestSha256' as request_sha256 from evidence where kind = 'e_records_consent' and capability_mode = 'manual' and detail ->> 'idempotencyKey' = $1",
      [key],
    );
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return { body: { evidenceId: replay[0].id, projectContactId: replay[0].subject_id, channel, wording: "pending counsel" } };
    }
    const { rows: pcs } = await c.query<{ id: string; future: boolean }>(
      `select pc.id, $3::timestamptz > now() as future from project_contact pc where pc.project_id = $1 and pc.contact_id = $2
        order by case pc.role when 'owner' then 0 when 'signer' then 1 else 2 end, pc.created_at, pc.id limit 1`,
      [projectId, contactId, consentedAt],
    );
    if (!pcs[0]) throw new HttpError(404, "not_found", "That contact is not on this Project.");
    if (pcs[0].future) throw new HttpError(400, "invalid", "consentedAt cannot be in the future.");
    const { rows } = await c.query<{ id: string }>(
      `insert into evidence (company_id, kind, capability_mode, captured_at, captured_by, subject_table, subject_id, detail)
       values (app_company_id(), 'e_records_consent', 'manual', $1::timestamptz, app_user_id(), 'project_contact', $2, $3) returning id`,
      [consentedAt, pcs[0].id, JSON.stringify({ channel, consentedAt, method, wording: "pending counsel", contactId, projectId, idempotencyKey: key, requestSha256 })],
    );
    return { status: 201, body: { evidenceId: rows[0]!.id, projectContactId: pcs[0].id, channel, wording: "pending counsel" } };
  }));

  // Countersign and execute: one transaction. A replay with the execution key returns the same result; concurrent calls
  // serialize on the quote-chain locks and produce one execution.
  api.post("/agreements/:id/execute", route("agreement.manage", async (req, actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const rev = revision(b);
    const enteredExpiry = dayField(b, "linkExpiresOn", true);
    const list = b.executedCopyTo;
    if (!Array.isArray(list) || list.length < 1 || list.length > 10) throw new HttpError(400, "invalid", "executedCopyTo names the channel for every signer.");
    // Executed copies are manual deliveries: a simulated copy satisfies no gate (invariant 10; review F2).
    const copies: CopyRequest[] = list.map((r) => {
      const o = obj(r);
      if (o.mode !== undefined && o.mode !== "manual") throw new HttpError(400, "invalid", "An executed copy is a manual delivery; a simulated copy satisfies no gate (invariant 10).");
      const channel = oneOf(o, "channel", ["sms_carson_phone", "email_carson_mailbox", "in_person"] as const);
      const contactPointId = channel === "in_person" ? null : uuidField(o, "contactPointId");
      return { projectContactId: uuidField(o, "projectContactId"), channel, contactPointId };
    });
    // Every executed copy row stores this request's hash, so a replay with the same key and another body is refused.
    const requestSha256 = sha256Hex(canonicalJson({ key, revision: rev, linkExpiresOn: enteredExpiry, copies }));
    const { a, v } = await lockedAgreement(c, id);
    if (a.execution_key !== null) {
      if (a.execution_key === key) {
        const { rows: first } = await c.query<{ request_sha256: string }>(
          "select request_sha256 from delivery where agreement_id = $1 and purpose = 'executed_copy' and idempotency_key like 'execute:%' limit 1",
          [id],
        );
        if (first[0]?.request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", "This key was already used for a different execution request.");
        return { body: { agreement: await viewOf(c, id), replayed: true } };
      }
      throw new HttpError(409, "already_executed", "This agreement is already executed.");
    }
    // A60c: a draft prepared under other rules than the job's now (a rule set pinned or set since) never starts clocks under a guessed rule set.
    if (a.rule_set !== (await jobRuleSet(c, a.project_id))) throw new HttpError(409, "rule_set_changed", "This agreement was prepared under other rules; void it and prepare again.");
    if (a.state !== "approved") throw new HttpError(409, "not_approved", `This agreement is ${a.state}.`);
    if (a.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${a.revision}.`);
    if (a.rules_pack_sha256 !== resolved.sha256) {
      throw new HttpError(409, "rules_pack_changed", `This agreement froze rules pack v${a.rules_pack_version}; the server now runs v${pack.version}. Void it and prepare again.`);
    }
    const signers = await signersOf(c, id);
    const signatures = await signaturesOf(c, id);
    const check = executeCheck({
      agreementState: a.state,
      versionState: v.state,
      versionSuperseded: v.superseded,
      validUntil: v.valid_until,
      today: v.today,
      contractSha256: a.contract_sha256,
      noticeSha256: a.notice_sha256,
      signers: signers.map((s) => ({
        signatures: signatures.filter((g) => g.project_contact_id === s.project_contact_id).map((g) => ({ mode: g.capability_mode, contractSha256: g.contract_sha256, noticeSha256: g.notice_sha256 })),
      })),
    });
    if (!check.ok) {
      const messages: Record<string, string> = {
        not_approved: "This agreement is not open for execution.",
        version_closed: "The quote version is closed.",
        superseded: "The quote version has a newer version.",
        validity_unknown: "Price-hold days are unset (CLK-10), so nothing can execute yet.",
        expired: `The price was valid until ${v.valid_until ?? "unknown"}.`,
        document_mismatch: "A signature is bound to other documents than this agreement's contract and notice.",
        simulated_only: "Simulated signatures never execute an agreement (invariant 10).",
        signature_missing: "Every signer needs a recorded signed return.",
      };
      throw new HttpError(409, check.codes[0]!, messages[check.codes[0]!] ?? "The agreement cannot execute.", { codes: check.codes });
    }
    // The executed copy goes to every signer, once each.
    const signerIds = new Set(signers.map((s) => s.project_contact_id));
    const named = new Set(copies.map((x) => x.projectContactId));
    if (copies.length !== signers.length || named.size !== copies.length || [...named].some((x) => !signerIds.has(x))) {
      throw new HttpError(400, "invalid", "executedCopyTo names every signer exactly once.");
    }
    const electronic = copies.some((x) => x.channel !== "in_person");
    if (electronic) {
      const expiry = linkExpiryDay({ validUntil: null, enteredDay: enteredExpiry, today: v.today, purpose: "executed_copy" });
      if (!expiry.known) throw new HttpError(400, "invalid", `linkExpiresOn: ${expiry.reason}.`);
    }
    // The pre-send check (CG5) on the channel chosen for each copy, before anything commits: a copy its handoff would
    // suppress is refused now, so no signer is left without a deliverable executed copy (review F1).
    const blocked = [];
    for (const copy of copies) {
      const reason = await executedCopyBlock(c, a, copy, v.today);
      if (reason !== null) blocked.push({ ...copy, reason, name: signers.find((s) => s.project_contact_id === copy.projectContactId)!.display_name });
    }
    if (blocked.length > 0) throw executedCopyRefusal(blocked);
    // legal1: an unknown rule set and a Spanish paper warn; the press is recorded and the execution goes ahead (sending a Spanish paper stays refused).
    await requireGroupsAcknowledged(c, [...(await ruleSetGroup(c, a.project_id)), ...(await spanishGroup(c, a))], b);
    // (2) Accept the version through T12's checks, unless it already is: evidence bound to the document hash.
    let evidenceId = v.accepted_evidence_id;
    if (v.state === "approved" || v.state === "issued") {
      const counting = signatures.filter((g) => satisfiesGate(g.capability_mode));
      const { rows: ev } = await c.query<{ id: string }>(
        `insert into evidence (company_id, kind, capability_mode, captured_by, subject_table, subject_id, detail)
         values (app_company_id(), 'quote_acceptance', 'manual', app_user_id(), 'estimate_version', $1, $2) returning id`,
        [
          v.id,
          JSON.stringify({ documentSha256: v.document_sha256, method: "agreement_executed", agreementId: id, contractSha256: a.contract_sha256, noticeSha256: a.notice_sha256, signatureIds: counting.map((g) => g.id) }),
        ],
      );
      evidenceId = ev[0]!.id;
      const { rows: moved } = await c.query(
        "update estimate_version set state = 'accepted', accepted_evidence_id = $1, acceptance_key = $2 where id = $3 and revision = $4 returning id",
        [evidenceId, `agreement:${id}`, v.id, v.revision],
      );
      if (!moved[0]) return staleOrMissing(c, "estimate_version", v.id);
      await recordStep(c, a.project_id);
    }
    // (3) executed_at is this transaction's database time: the clocks are computed from it before anything moves.
    const { rows: at } = await c.query<{ iso: string }>(`select ${ISO_US("now()")} as iso`);
    const clocks = await computeAgreementClocks(c, { executedAt: at[0]!.iso, timeZone: a.time_zone, pack, ruleSet: a.rule_set });
    const names = await memberNames(c, [a.oral_notice_by, actor.userId]);
    const { rows: consents } = await c.query<{ contact_id: string; at: string }>(
      `select pc.contact_id, ${ISO_US("min(e.captured_at)")} as at from evidence e
         join project_contact pc on pc.company_id = e.company_id and pc.id::text = e.subject_id
        where e.kind = 'e_records_consent' and e.capability_mode in ('manual', 'live') and e.subject_table = 'project_contact' and pc.project_id = $1
        group by pc.contact_id`,
      [a.project_id],
    );
    const consentOf = new Map(consents.map((r) => [r.contact_id, r.at]));
    const counted = signers.map((s) => signatures.find((g) => g.project_contact_id === s.project_contact_id && satisfiesGate(g.capability_mode))!);
    const instants = [
      ...counted.flatMap((g) => [g.signed_at_stated, g.notice_acknowledged_at]),
      ...signers.map((s) => consentOf.get(s.contact_id) ?? null),
      a.oral_notice_at,
    ].filter((x): x is string => x !== null);
    const texts = await localTimes(c, a.time_zone, instants);
    const localOf = new Map(instants.map((iso, i) => [iso, texts[i]!]));
    const lt = (iso: string | null): LocalTime | null => (iso === null ? null : localOf.get(iso)!);
    const execSigners: ExecutionSigner[] = signers.map((s, i) => {
      const g = counted[i]!;
      return {
        name: entered(s.display_name, "agreement signer", ""),
        relationship: s.relationship,
        method: g.method,
        mode: g.capability_mode,
        signedAt: lt(g.signed_at_stated)!,
        acknowledgedAt: lt(g.notice_acknowledged_at),
        returnedFileSha256: g.returned_sha256,
        eRecordsConsentAt: g.method === "pdf_returned" ? lt(consentOf.get(s.contact_id) ?? null) : null,
      };
    });
    // The contractor block the customer signed: decoded from the stored contract, never the company row as it is now
    // (review F25). A value the contract printed as "not set" stays unset.
    const { rows: contractRow } = await c.query<{ document_json: string }>("select document_json from agreement_document where agreement_id = $1 and kind = 'contract'", [id]);
    const signed = contractFromCanonical(contractRow[0]!.document_json).contractor;
    const fromContract = (v: string) => (v === "not set" ? null : entered(v, "the stored contract", ""));
    const record = executionRecord({
      contractor: { legalName: fromContract(signed.legalName), address: fromContract(signed.address), cityLicense: fromContract(signed.cityLicense), exciseLicense: fromContract(signed.exciseLicense) },
      agreementId: id,
      versionNumber: BigInt(a.version_number),
      quoteSha256: a.quote_document_sha256,
      contractSha256: a.contract_sha256,
      noticeSha256: a.notice_sha256,
      paperOfRecord: a.paper_of_record,
      signers: execSigners,
      oralNotice: a.oral_notice_at === null ? null : { by: entered(names.get(a.oral_notice_by!) ?? a.oral_notice_by!, "company member", ""), at: lt(a.oral_notice_at)! },
      countersigner: entered(names.get(actor.userId) ?? actor.userId, "company member", ""),
      executedAt: clocks.executedLocal,
      clocks: {
        sdEndsAt: clocks.sd.known ? clocks.sd.value.local : null,
        ftc: clocks.ftc.known ? known({ days: clocks.ftc.value.window.days, lastDay: clocks.ftc.value.window.lastDay }) : unknown(clocks.ftc.reason),
        holdRelease: clocks.hold.known ? known(clocks.hold.value.local) : unknown(clocks.hold.reason),
      },
      rulesPack: { version: a.rules_pack_version, counsel: a.rules_pack_counsel, signedBy: null },
    });
    const unprintable = agreementUnprintable(record);
    if (unprintable.length > 0) throw new HttpError(409, "unprintable_text", "The execution record cannot print some of this text.", { fields: unprintable });
    const recordJson = executionRecordToCanonical(record);
    const recordPdf = renderExecutionRecordPdf(record, (await projectIsSample(c, a.project_id)) ? SAMPLE_PRICES_NOTE : undefined);
    await insertDocument(c, id, "execution_record", record.schema, recordJson, recordPdf);
    const { rows: moved } = await c.query(
      "update agreement set state = 'executed', execution_key = $1, acceptance_evidence_id = $2 where id = $3 and revision = $4 returning id",
      [key, evidenceId, id, rev],
    );
    if (!moved[0]) return staleOrMissing(c, "agreement", id);
    // The execution draft order (T15, A11): in this transaction, after the agreement is executed; a replay never reaches here.
    await createExecutionDraftOrder(c, id);
    for (const row of clocks.rows) {
      await c.query(
        `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, unknown_reason, rule,
           rules_pack_version, rules_pack_sha256)
         values (app_company_id(), $1, $2, $3, $4::timestamptz, $5::date, $6::timestamptz, $7::date, $8, $9, $10, $11)`,
        [id, row.kind, row.trigger, row.startsAt, row.startLocalDay, row.dueAt, row.dueLocalDay, row.unknownReason, JSON.stringify(row.rule), a.rules_pack_version, a.rules_pack_sha256],
      );
    }
    // (6) One queued executed copy per signer, carrying the contract, the notice and the execution record (invariant 9).
    const files = JSON.stringify([
      { kind: "contract", sha256: a.contract_sha256 },
      { kind: "notice", sha256: a.notice_sha256 },
      { kind: "execution_record", sha256: sha256Hex(recordPdf) },
    ]);
    for (const copy of copies) {
      await c.query(
        `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
           recipient_snapshot, files, link_expires_on, status, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3, 'executed_copy', $4, $5, $6, $7, '-', $8, $9::date, 'queued', $10, $11)`,
        [a.project_id, a.version_id, id, copy.channel, "manual", copy.projectContactId, copy.contactPointId, files, copy.channel === "in_person" ? null : enteredExpiry, `execute:${id}:${copy.projectContactId}`, requestSha256],
      );
    }
    return { body: { agreement: await viewOf(c, id) } };
  }));

  // Release the hold (work commenced): at or after the computed release, or by an Owner override after both windows end.
  api.post("/agreements/:id/release-hold", route("agreement.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const rev = revision(b);
    const override = b.override === undefined || b.override === null ? null : { reason: printable(text(obj(b.override), "reason", 500), "override.reason") };
    const a = await getAgreement(c, id);
    const { state } = await holdOf(c, a);
    if (state.status === "cancelled") throw new HttpError(409, "cancelled", "This agreement was cancelled; orders are blocked for good.");
    if (state.status === "released") throw new HttpError(409, "already_released", "The hold is already released.");
    if (a.state !== "executed") throw new HttpError(409, "not_executed", "Only an executed agreement's hold is released.", { reasons: ["no_executed_agreement"] });
    if (a.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${a.revision}.`);
    const reasons = state.status === "held" ? state.reasons : [];
    const refuse = (code: string, message: string): never => {
      throw new HttpError(409, code, message, { reasons, reasonText: reasons.map((r) => HOLD_REASON_TEXT[r]) });
    };
    if (override !== null) {
      if (state.status === "releasable") refuse("use_computed_release", "The computed release time has passed; release without an override.");
      // legal1: the override never waits. Each unmet condition is a warning; with every one acknowledged the release goes ahead (the database guard checks the rows).
      const { clocks } = await holdOf(c, a);
      await requireGroupsAcknowledged(c, holdGroup(a, state, clocks, await signaturesOf(c, id)), b);
    } else if (state.status !== "releasable") {
      if (reasons.includes("windows_open") || reasons.includes("holiday_table_gap")) refuse("hold_active", "Orders are held: a cancellation window is open or unknown.");
      if (reasons.includes("oral_notice_missing")) refuse("oral_notice_missing", "The oral notice was not recorded before execution (S24).");
      if (reasons.includes("acknowledgment_missing")) refuse("acknowledgment_missing", "A signer's acknowledgment of the notice is missing (S24).");
      if (reasons.includes("mail_grace_unset")) refuse("mail_grace_unset", "Mail grace is not set (CLK-6), so the release time is unknown; only an Owner override releases the hold.");
      refuse("hold_active", "Orders are held until the computed release time.");
    }
    const { rows } = await c.query(
      "update agreement set hold_release_kind = $1, hold_override_reason = $2 where id = $3 and revision = $4 returning id",
      [override === null ? "computed_time" : "owner_override", override?.reason ?? null, id, rev],
    );
    if (!rows[0]) return staleOrMissing(c, "agreement", id);
    return { body: { agreement: await viewOf(c, id), note: "Hold released; work commenced recorded. Material orders can now be placed." } };
  }));

  api.get("/projects/:id/order-gate", route("agreement.read", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    return { body: await orderGate(c, project.id) };
  }));

  // The writes of a cancellation, shared by the cancellation route and the release of a late request (owner6): the agreement moves to cancelled with
  // the refund day, and the CLK-8 refund clock is written in the same transaction (deadline_clock_guard, agreement_commit_check).
  const cancelExecuted = async (
    c: pg.PoolClient,
    a: AgreementRow,
    rev: number,
    n: { sentAt: string | null; receivedAt: string; method: string; note: string | null; fileId: string | null; postmarkUnreadable: boolean },
  ) => {
    const refund = await computeRefundClock(c, { receivedAt: n.receivedAt, timeZone: a.time_zone, pack });
    const { rows } = await c.query(
      `update agreement set state = 'cancelled', cancellation_sent_at = $1::timestamptz, cancellation_received_at = $2::timestamptz, cancellation_method = $3,
              cancellation_note = $4, cancellation_file_id = $5, refund_due_by = $6::date, cancellation_postmark_unreadable = $7
        where id = $8 and revision = $9 returning id`,
      [n.sentAt, n.receivedAt, n.method, n.note, n.fileId, refund.due.known ? refund.due.value : null, n.postmarkUnreadable, a.id, rev],
    );
    if (!rows[0]) return staleOrMissing(c, "agreement", a.id);
    const r = refund.row;
    await c.query(
      `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, unknown_reason, rule,
         rules_pack_version, rules_pack_sha256)
       values (app_company_id(), $1, 'refund', 'cancellation_received', $2::timestamptz, $3::date, null, $4::date, $5, $6, $7, $8)`,
      [a.id, r.startsAt, r.startLocalDay, r.dueLocalDay, r.unknownReason, JSON.stringify(r.rule), a.rules_pack_version, a.rules_pack_sha256],
    );
  };

  // The customer's cancellation, executed agreements only: the refund day on the CLK-4 calendar (CLK-8), pending counsel.
  // owner6: a notice sent after every window shown to have ended is not a cancellation: it is stored as a late request and the agreement stays executed.
  api.post("/agreements/:id/cancellation", route("agreement.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const rev = revision(b);
    const receivedAt = instantField(b, "receivedAt")!;
    const method = oneOf(b, "method", ["mail", "hand_delivery", "email", "other"] as const);
    // A33a (question 57): a mailed cancellation whose postmark cannot be read is honored as on time; the sent time is then not required.
    const postmark = b.postmark === undefined || b.postmark === null ? "readable" : oneOf(b, "postmark", ["readable", "unreadable"] as const);
    if (postmark === "unreadable" && method !== "mail") throw new HttpError(400, "invalid", "A postmark is read on a mailed cancellation only.");
    // No sent time with an unreadable postmark stays unknown (null): the received time is never copied into it.
    const sentAt = postmark === "unreadable" && (b.customerSentAt === undefined || b.customerSentAt === null) ? null : instantField(b, "customerSentAt")!;
    const typed = b.note === undefined || b.note === null ? null : printable(text(b, "note", 500), "note");
    const fileId = b.returnedFileId === undefined || b.returnedFileId === null ? null : uuidField(b, "returnedFileId");
    const insurerDenial: InsurerDenialStatement | null =
      b.insurerDenial === undefined || b.insurerDenial === null ? null : oneOf(b, "insurerDenial", ["none_within_72_hours", "denied_within_72_hours"] as const);
    const { a } = await lockedAgreement(c, id);
    if (a.state !== "executed") throw new HttpError(409, "not_executed", `This agreement is ${a.state}; only an executed agreement is cancelled.`);
    if (a.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${a.revision}.`);
    // Open item (T13 review): once a second pack ships, an older executed agreement's cancellation is refused here (and
    // by deadline_clock_guard), so old packs must stay loadable, or the refund clock needs a rule, before that release.
    if (a.rules_pack_sha256 !== resolved.sha256) throw new HttpError(409, "rules_pack_changed", `This agreement froze rules pack v${a.rules_pack_version}; the server now runs v${pack.version}.`);
    const { rows: ok } = await c.query<{ past: boolean; ordered: boolean; sent_ms: string | null }>(
      `select (coalesce($1::timestamptz <= now(), true) and $2::timestamptz <= now()) as past, coalesce($2::timestamptz >= $1::timestamptz, true) as ordered,
              floor(extract(epoch from $1::timestamptz) * 1000)::bigint::text as sent_ms`,
      [sentAt, receivedAt],
    );
    if (!ok[0]!.past) throw new HttpError(400, "invalid", "The stated times cannot be in the future.");
    if (!ok[0]!.ordered) throw new HttpError(400, "invalid", "receivedAt is no earlier than customerSentAt.");
    if (fileId !== null) {
      const { rows: file } = await c.query("select 1 from agreement_return_file where agreement_id = $1 and id = $2 and purpose = 'cancellation'", [id, fileId]);
      if (!file[0]) throw new HttpError(404, "not_found", "That file was not returned for this agreement's cancellation.");
    }
    // owner6 rule 1: late only when proven, from the stored clock rows and the stored storm and insurance answers.
    const clocks = await clocksOf(c, id);
    const windowEnd = (kind: "sd_signing" | "ftc") => {
      const k = clocks.get(kind);
      return k === undefined ? null : k.due_ms !== null ? known(BigInt(k.due_ms)) : unknown(k.unknown_reason ?? "unknown");
    };
    // Properly given = the oral notice recorded before execution and every counting signer's acknowledgment (the hold's own two facts); either missing: not given.
    const counting = (await signaturesOf(c, id)).filter((s) => satisfiesGate(s.capability_mode));
    const oralBefore =
      a.oral_notice_at !== null && a.oral_notice_recorded_at !== null && a.executed_at !== null && a.oral_notice_at <= a.executed_at && a.oral_notice_recorded_at <= a.executed_at;
    const verdict = classifyCancellationNotice({
      noticeProperlyGiven: oralBefore && counting.length > 0 && counting.every((s) => s.notice_acknowledged_at !== null),
      method,
      postmark,
      sentAtMs: ok[0]!.sent_ms === null ? null : BigInt(ok[0]!.sent_ms),
      sdEndMs: windowEnd("sd_signing"),
      ftcEndMs: windowEnd("ftc"),
      stormNoticeRequired: noticesRequired({ storm: answerOfColumn(a.storm_answer), insurance: answerOfColumn(a.insurance_answer), ruleSet: a.rule_set }).stormBecause !== null,
      insurerDenial,
    });
    if (verdict.kind === "late_request") {
      const { rows: open } = await c.query(
        "select 1 from cancellation_request r where r.agreement_id = $1 and not exists (select 1 from cancellation_decision d where d.request_id = r.id)",
        [id],
      );
      if (open[0]) throw new HttpError(409, "request_pending", "A late cancellation request on this agreement is waiting for a decision.");
      const { rows: made } = await c.query<{ id: string }>(
        `insert into cancellation_request (company_id, agreement_id, sent_at, received_at, method, postmark_unreadable, note, file_id, insurer_denial, why, recorded_by)
         values (app_company_id(), $1, $2::timestamptz, $3::timestamptz, $4, false, $5, $6, $7, $8, app_user_id()) returning id`,
        [id, sentAt, receivedAt, method, typed, fileId, insurerDenial, verdict.why],
      );
      const agreement = await viewOf(c, id);
      return { body: { agreement, lateRequest: agreement.cancellationRequests.find((r) => r.id === made[0]!.id) ?? null } };
    }
    await cancelExecuted(c, a, rev, { sentAt, receivedAt, method, note: typed, fileId, postmarkUnreadable: postmark === "unreadable" });
    return { body: { agreement: await viewOf(c, id) } };
  }));

  // owner6: the Owner's answer to a late cancellation request. Hold keeps the agreement executed; release cancels it through the cancellation's own
  // writes, from the request's stored times, method, note and file. The costs the Owner keeps are a record only: the refund owed is unchanged.
  api.post("/agreements/:id/cancellation-requests/:requestId/decision", route("agreement.manage", async (req, _actor, c) => {
    const id = idParam(req);
    const requestId = String(req.params.requestId);
    if (!isUuid(requestId)) throw new HttpError(404, "not_found", "Not found.");
    const b = obj(req.body);
    const rev = revision(b);
    const decision = oneOf(b, "decision", ["release", "hold"] as const);
    const note = b.note === undefined || b.note === null ? null : printable(text(b, "note", 500), "note");
    let costsKept: string | null = null;
    if (b.costsKeptCents !== undefined && b.costsKeptCents !== null) {
      if (decision !== "release") throw new HttpError(400, "invalid", "Costs kept are recorded with a release only.");
      const v = b.costsKeptCents;
      if (typeof v !== "string" || !/^(0|[1-9][0-9]{0,14})$/.test(v)) throw new HttpError(400, "invalid", "costsKeptCents is whole cents, as a string such as \"125000\".");
      costsKept = v;
    }
    const { a } = await lockedAgreement(c, id);
    const { rows: found } = await c.query<{ id: string; sent_at: string; received_at: string; method: string; note: string | null; file_id: string | null; postmark_unreadable: boolean }>(
      `select id, ${ISO_US("sent_at")} as sent_at, ${ISO_US("received_at")} as received_at, method::text as method, note, file_id, postmark_unreadable
         from cancellation_request where agreement_id = $1 and id = $2`,
      [id, requestId],
    );
    const request = found[0];
    if (!request) throw new HttpError(404, "not_found", "Not found.");
    if (a.state !== "executed") throw new HttpError(409, "not_executed", `This agreement is ${a.state}; only a request on an executed agreement takes a decision.`);
    const { rows: prior } = await c.query<{ decision: string }>("select decision from cancellation_decision where request_id = $1", [requestId]);
    if (prior.some((d) => d.decision === "release")) throw new HttpError(409, "already_released", "This request was released and takes no further decision.");
    // A held request is released or left held: a second hold would only repeat the record (a retried click).
    if (decision === "hold" && prior.some((d) => d.decision === "hold")) throw new HttpError(409, "already_held", "This request is already held to the contract.");
    if (a.revision !== rev) throw new HttpError(409, "stale_revision", `This record changed since you read it; it is now at revision ${a.revision}.`);
    if (decision === "release") {
      if (a.rules_pack_sha256 !== resolved.sha256) throw new HttpError(409, "rules_pack_changed", `This agreement froze rules pack v${a.rules_pack_version}; the server now runs v${pack.version}.`);
      await cancelExecuted(c, a, rev, {
        sentAt: request.sent_at,
        receivedAt: request.received_at,
        method: request.method,
        note: request.note,
        fileId: request.file_id,
        postmarkUnreadable: request.postmark_unreadable,
      });
    }
    await c.query(
      "insert into cancellation_decision (company_id, request_id, decision, costs_kept_cents, note, decided_by) values (app_company_id(), $1, $2, $3::bigint, $4, app_user_id())",
      [requestId, decision, costsKept, note],
    );
    return { body: { agreement: await viewOf(c, id) } };
  }));

  registerMaterialRoutes(api, route, { db, auth, orderGate });
}

