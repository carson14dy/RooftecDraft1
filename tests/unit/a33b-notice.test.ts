import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  DOCUMENT_TEMPLATES,
  DOCUMENT_TEMPLATES_ES,
  DOCUMENT_WORDING_MANIFEST,
  PENDING_COUNSEL_MARK,
  RULES_PACK,
  type S49Block,
  agreementLines,
  blankFingerprint,
  entered,
  fingerprintMatches,
  noticeDocument,
  NoticeLayoutError,
  NoticeMissingValueError,
  noticePaper,
  noticesRequired,
  parseTemplate,
  printableText,
  templateReferences,
} from "@rooftec/domain/server";

import { renderNoticePaperPdf } from "../../server/agreement-pdf";
import { type PdfLine, footerFits, textPdf } from "../../server/pdf";
import { flat, pdfText } from "../pdf-text";

// A33b1: the cancellation notices printed from the drafted notice templates. Synthetic inputs only.

const AT = "2026-11-07T15:00:00Z";
const AGREEMENT = "3f2a9c1b-0000-4000-8000-000000000013";
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const S49: S49Block = {
  legalName: entered("Synthetic Roofing LLC", "company record", AT),
  address: entered("200 Example St, Sioux Falls, SD 57104", "company record", AT),
  cityLicense: entered("CL-1234", "company record", AT),
  exciseLicense: entered("EX-5678", "company record", AT),
};
const PAT = entered("Pat Example", "project contact", AT);
const SAM = entered("Sam Tenant", "project contact", AT);
const input = (over: Partial<Parameters<typeof noticePaper>[0]> = {}): Parameters<typeof noticePaper>[0] => ({
  kinds: noticesRequired({ storm: false, insurance: false }).kinds,
  contractor: S49,
  companyDisplayName: "Synthetic Roofing",
  companyPhone: "605-555-0100",
  companyEmail: "office@example.test",
  agreementId: AGREEMENT,
  signers: [PAT],
  rulesPack: RULES_PACK,
  hash,
  ...over,
});
const texts = (over?: Parameters<typeof input>[0]) => noticePaper(input(over)).lines.map((l) => l.text);
const count = (list: readonly string[], text: string) => list.filter((t) => t === text).length;
/** The PDF pages of a paper, each as its printed lines. */
function pagesOf(lines: readonly PdfLine[]): string[][] {
  const raw = Buffer.from(textPdf("notice", lines.map((l) => ({ ...l })))).toString("latin1");
  return [...raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => pdfText(Buffer.from(m[1]!, "latin1")));
}

// Where each reference of the four templates comes from (a: typed agreement document, other shape; b: database, not carried; c: no source).
// Recorded in docs/tasks/A33b.md; this test fails when a template gains or loses a reference, so the table is kept current.
type Source = "a" | "b" | "c";
const SOURCES: Record<string, readonly [Source, string]> = {
  pending_counsel: ["a", "PENDING_COUNSEL_MARK / agreement-document PENDING_COUNSEL"],
  company_display_name: ["b", "company.name"],
  seller_name: ["a", "contractor.legalName"],
  seller_address: ["a", "contractor.address"],
  company_phone: ["b", "company_legal_value company_phone"],
  company_email: ["b", "company_legal_value company_email"],
  city_licence_number: ["a", "contractor.cityLicense"],
  state_excise_licence_number: ["a", "contractor.exciseLicense"],
  agreement_number: ["a", "agreementId / heading.agreementId"],
  customer_name: ["a", "parties.signers[].name"],
  cancel_by_date: ["b", "deadline_clock (written at execution; blank at build)"],
  transaction_date: ["b", "agreement.executed_at (at execution; blank at build)"],
  emergency_authorization_on_job: ["c", "no D12 record"],
  issued_with_emergency_authorization: ["c", "no D12 record"],
  emergency_authorization_number: ["c", "no D12 record"],
  emergency_authorization_date: ["c", "no D12 record"],
  storm_notice_required: ["a", "noticesRequired().kinds"],
  copy_number: ["a", "derived by noticePaper"],
  copy_number_is_1: ["a", "derived by noticePaper"],
  document_fingerprint: ["a", "derived by documentFingerprint"],
  rules_pack_version: ["a", "NoticeDocument.rulesPack / RulesPack.version"],
  page: ["a", "derived by noticePaper"],
  pages: ["a", "derived by noticePaper"],
  // the contract and execution record, for A33b2 and A33b3
  signers: ["a", "parties.signers"],
  name: ["a", "parties.signers[].name"],
  relationship: ["a", "parties.signers[].relationship"],
  job_number: ["b", "project.job_number"],
  quote_version_number: ["a", "heading.versionNumber"],
  quote_approved_on: ["b", "estimate_version approved_at"],
  quote_fingerprint: ["a", "heading.quoteSha256"],
  property_address: ["a", "parties.property"],
  owner_check_source: ["a", "parties.ownerCheck (one string)"],
  owner_check_date: ["a", "parties.ownerCheck (one string)"],
  sections: ["a", "scope.sections (strings; CustomerDocument.sections)"],
  section_name: ["a", "CustomerDocument.sections[].name"],
  system: ["a", "CustomerDocument.sections[].system"],
  squares: ["a", "CustomerDocument.sections[].squares"],
  pitch: ["a", "CustomerDocument.sections[].pitch"],
  product: ["c", "no product choice on the quote document"],
  colour: ["c", "no colour choice anywhere"],
  material_lines: ["c", "no per-agreement material lines"],
  line_name: ["c", "no per-agreement material lines"],
  line_detail: ["c", "no per-agreement material lines"],
  items_to_choose: ["c", "no selection record"],
  extras_none: ["a", "scope.extras empty"],
  extras_set: ["a", "scope.extras non-empty"],
  extras: ["a", "scope.extras"],
  extra_name: ["a", "scope.extras (name: value string)"],
  extra_amount: ["a", "scope.extras (name: value string)"],
  work_not_included: ["a", "scope.workNotIncluded"],
  item: ["a", "scope.workNotIncluded[]"],
  reason: ["c", "no reason beside a work-not-included line"],
  roof_price: ["a", "scope.roof"],
  extras_total: ["c", "not carried (sum of extras)"],
  excise_line: ["c", "taxes term only (TAXES_TERM), no amount"],
  total_price: ["a", "scope.price"],
  payment_schedule_set: ["b", "payment_schedule (entered after execution, T14)"],
  installments: ["b", "installment"],
  installment_name: ["b", "installment.kind"],
  installment_amount: ["b", "installment amount"],
  due_upon: ["b", "installment due rule"],
  estimated_work_days: ["c", "no source"],
  estimated_completion: ["c", "no source"],
  permit_fee_treatment: ["c", "no source"],
  hidden_condition_prices_set: ["c", "PRC-10 unset"],
  hidden_condition_prices: ["c", "PRC-10 unset"],
  unit_price: ["c", "PRC-10 unset"],
  unit: ["c", "PRC-10 unset"],
  hidden_condition_limit: ["c", "PRC-10 unset"],
  material_price_change_rule: ["c", "CLK-11 unset"],
  disposal_treatment: ["c", "no source"],
  warranty_term: ["b", "company.labor_warranty_years (032)"],
  manufacturer_registration: ["c", "no source"],
  storm_answer: ["b", "agreement.storm_answer (115, A33c1)"],
  insurance_answer: ["b", "agreement.insurance_answer (115, A33c1)"],
  insurance_funded: ["c", "left false (A33c1 open item: no D03 addendum is stored)"],
  selection_sheet: ["c", "no selection record"],
  selection_sheet_date: ["c", "no selection record"],
  price_valid_until: ["a", "terms[0] (valid_until)"],
  company_signer_name: ["b", "company_legal_value signer_name; contractor.signature is the joined block"],
  company_signer_role: ["b", "company_legal_value signer_title; contractor.signature is the joined block"],
  contract_version_number: ["a", "ExecutionRecord.reference.versionNumber"],
  contract_fingerprint: ["a", "reference.contractSha256"],
  notice_d07_fingerprint: ["a", "reference.noticeSha256 (one hash for both forms today)"],
  notice_d08_fingerprint: ["a", "reference.noticeSha256 (one hash for both forms today)"],
  sales_talk_language: ["b", "project sales language (058)"],
  not_owner: ["a", "signers[].relationship"],
  d07_handed_at: ["c", "no hand-over time per notice form"],
  d08_handed_at: ["c", "no hand-over time per notice form"],
  oral_notice_by: ["a", "ExecutionRecord.oralNotice (one string)"],
  oral_notice_at: ["a", "ExecutionRecord.oralNotice (one string)"],
  oral_notice_record: ["b", "agreement oral notice columns (013)"],
  notice_acknowledged_at: ["a", "signers[].acknowledgedAt"],
  signed_at: ["a", "signers[].signedAt"],
  signing_method: ["a", "signers[].method"],
  erecords_consent_state: ["a", "signers[].eRecordsConsent"],
  executed_copy_delivery: ["b", "delivery rows (014)"],
  company_signed_at: ["a", "ExecutionRecord.executedAt"],
  executed_at: ["a", "ExecutionRecord.executedAt"],
  storm_signing_window_ends: ["b", "deadline_clock sd_signing"],
  insurer_denial_notified_at: ["c", "no denial record"],
  storm_denial_window_ends: ["c", "no denial record"],
  order_hold_release: ["b", "deadline_clock hold"],
  order_hold_override: ["b", "deadline_clock hold_release"],
  emergency_authorization: ["c", "no D12 record"],
  statement_received_at: ["c", "no source"],
  paper_of_record: ["a", "reference.paperOfRecord"],
  signed_page_photos: ["c", "no source"],
  originals_location: ["c", "no source"],
};
const MAPPED = ["agreement", "execution_record", "door_to_door_notice", "storm_notice"] as const;
const namesOf = (source: string) => [...new Set(templateReferences(parseTemplate(source)).map((r) => r.name))].sort();

describe("A33b1: the template references, by source", () => {
  for (const kind of MAPPED) {
    it(`${kind}: every reference has a classed source, in English and Spanish alike`, () => {
      const en = namesOf(DOCUMENT_TEMPLATES[kind]);
      expect(namesOf(DOCUMENT_TEMPLATES_ES[kind])).toEqual(en);
      expect(en.filter((n) => !(n in SOURCES))).toEqual([]);
    });
  }
  it("a notice reference that is not class (a) or (b) is one the paper handles as a block that does not apply", () => {
    for (const kind of ["door_to_door_notice", "storm_notice"] as const) {
      const c = namesOf(DOCUMENT_TEMPLATES[kind]).filter((n) => SOURCES[n]![0] === "c");
      expect(c.sort()).toEqual(["emergency_authorization_date", "emergency_authorization_number", "emergency_authorization_on_job", "issued_with_emergency_authorization"].filter((n) => namesOf(DOCUMENT_TEMPLATES[kind]).includes(n)).sort());
    }
  });
});

describe("A33b1: the notice paper", () => {
  it("one signer, door-to-door only: a cover page and the copy pair, once", () => {
    const t = texts();
    expect(t.filter((x) => x === "NOTICE OF CANCELLATION")).toHaveLength(2);
    expect(t.filter((x) => x.startsWith("Copy ") && x.includes("of 2 for Pat Example."))).toEqual(["Copy 1 of 2 for Pat Example. Keep this copy.", "Copy 2 of 2 for Pat Example. Use this copy if you decide to cancel."]);
    expect(t.filter((x) => x.startsWith("## Cover") || x.startsWith("Cover page"))).toHaveLength(1);
    expect(noticePaper(input()).pages).toBe(3);
    expect(t.join("\n")).not.toContain("Storm damage notice for");
  });

  it("two signers: a copy pair and a cover page for each, in order", () => {
    const paper = noticePaper(input({ signers: [PAT, SAM] }));
    const t = paper.lines.map((l) => l.text);
    expect(t.filter((x) => x === "NOTICE OF CANCELLATION")).toHaveLength(4);
    const copies = t.filter((x) => /^Copy \d of 2 for /.test(x));
    expect(copies).toEqual([
      "Copy 1 of 2 for Pat Example. Keep this copy.",
      "Copy 2 of 2 for Pat Example. Use this copy if you decide to cancel.",
      "Copy 1 of 2 for Sam Tenant. Keep this copy.",
      "Copy 2 of 2 for Sam Tenant. Use this copy if you decide to cancel.",
    ]);
    expect(paper.pages).toBe(6);
    expect(pagesOf(paper.lines)).toHaveLength(6);
  });

  it("storm required prints both forms, each as a copy pair per signer; not required prints one", () => {
    const one = noticePaper(input());
    const both = noticePaper(input({ kinds: noticesRequired({ storm: true, insurance: false }).kinds, signers: [PAT, SAM] }));
    expect(one.wording.map((w) => w.kind)).toEqual(["door_to_door_notice"]);
    expect(both.wording.map((w) => w.kind)).toEqual(["door_to_door_notice", "storm_notice"]);
    const t = both.lines.map((l) => l.text);
    expect(t.filter((x) => x.startsWith("Storm damage roofing notice, copy "))).toHaveLength(4);
    expect(t.filter((x) => x.startsWith("Copy ") && x.includes(" of 2 for "))).toHaveLength(4);
    expect(both.pages).toBe(12);
    expect(pagesOf(both.lines)).toHaveLength(12);
    // the door-to-door cover points to the second notice only when it is required
    expect(texts().join("\n")).not.toContain("This job also has a second notice");
    expect(t.join("\n")).toContain("This job also has a second notice");
  });

  it("prints the pending-counsel mark whatever the manifest's approvedOn says: that date is Carson's approval, not counsel's", () => {
    // D07 and D08 carry approvedOn (Carson, 2026-11-17); no field records counsel's approval, so the mark is unconditional.
    const notices = DOCUMENT_WORDING_MANIFEST.filter((r) => r.language === "en" && (r.kind === "door_to_door_notice" || r.kind === "storm_notice"));
    expect(notices.length).toBe(2);
    expect(notices.every((r) => r.approvedOn !== null)).toBe(true);
    const paper = noticePaper(input({ kinds: ["door_to_door_notice", "storm_notice"], signers: [PAT] }));
    for (const page of pagesOf(paper.lines)) expect(flat(page)).toContain(PENDING_COUNSEL_MARK.en);
  });

  it("puts the practice mark and its meaning on every page, and every page's number in its footer", () => {
    const paper = noticePaper(input({ kinds: ["door_to_door_notice", "storm_notice"], signers: [PAT, SAM] }));
    const pages = pagesOf(paper.lines);
    expect(pages).toHaveLength(12);
    pages.forEach((page, n) => {
      const text = flat(page);
      expect(text, `page ${n + 1}`).toContain(`Rules pack v${RULES_PACK.version}${PENDING_COUNSEL_MARK.en}`);
      expect(text).toContain("Lines marked pending counsel have not been reviewed by a lawyer yet.");
      expect(text).toMatch(new RegExp(`Page ${(n % 6) + 1} of 6`));
    });
    // the first form's pages start on page boundaries: the cover is the first line of each third page
    expect(pages[0]![0]).toMatch(/Cover page: your right to cancel/);
    expect(pages[1]![0]).toMatch(/^Copy 1 of 2/);
    expect(pages[2]![0]).toMatch(/^Copy 2 of 2/);
    expect(pages[6]![0]).toMatch(/storm damage right to cancel/);
  });

  it("prints a value with no source as not set, and the blanks for the dates written at execution", () => {
    const t = texts({ contractor: { legalName: null, address: null, cityLicense: null, exciseLicense: null }, companyDisplayName: null, companyEmail: null }).join("\n");
    expect(t).toContain("not set");
    expect(t).toContain("City contractor license: not set · State excise license: not set");
    expect(t).toContain("Phone 605-555-0100 · Email not set");
    expect(t).not.toContain("An electronic notice may be sent to");
    const full = texts().join("\n");
    expect(full).toContain("City contractor license: CL-1234 · State excise license: EX-5678");
    expect(full).toContain("An electronic notice may be sent to office@example.test.");
    // no date is computed: the transaction and cancel-by days are blanks to fill in by hand
    expect(texts()).toContain("____________________");
    expect(full).not.toMatch(/\b20\d\d-\d\d-\d\d\b/);
    expect(full).not.toMatch(/\$0\.00|undefined|\[object/);
  });

  it("prints only what the PDF can print, and never a drafting note or a template tag", () => {
    const all = texts({ kinds: ["door_to_door_notice", "storm_notice"], signers: [PAT, SAM] });
    for (const line of all) expect(printableText(line), line).toBe(true);
    const text = all.join("\n");
    expect(text).not.toMatch(/\{\{|\}\}|<!--|counsel to confirm|header note|drafting note|outline section/i);
  });

  it("lists the wording versions used, equal to the manifest's rows with their fingerprints", () => {
    const paper = noticePaper(input({ kinds: ["door_to_door_notice", "storm_notice"] }));
    expect(paper.wording).toHaveLength(2);
    for (const w of paper.wording) {
      const row = DOCUMENT_WORDING_MANIFEST.find((r) => r.kind === w.kind && r.language === "en")!;
      expect(w).toEqual({ kind: row.kind, docId: row.docId, language: "en", version: row.version, fingerprint: row.fingerprint });
      expect(w.fingerprint).toBe(hash(DOCUMENT_TEMPLATES[w.kind]));
    }
    expect(paper.wording.map((w) => w.docId)).toEqual(["D07", "D08"]);
  });

  it("gives each form a printed fingerprint that rebuilds from the text on its pages", () => {
    const paper = noticePaper(input({ signers: [PAT, SAM] }));
    const [printed] = paper.printed;
    expect(printed!.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    const text = paper.lines.map((l) => l.text).join("\n");
    expect(text).toContain(printed!.fingerprint);
    expect(blankFingerprint(text, printed!.fingerprint)).not.toContain(printed!.fingerprint);
    expect(fingerprintMatches("x", "", hash)).toBe(false);
  });

  it("the storm cover's inline email sentence prints only when the email is set; the door-to-door line likewise", () => {
    const both = noticesRequired({ storm: true, insurance: false }).kinds;
    const withEmail = texts({ kinds: both }).join("\n");
    expect(withEmail).toContain("We also accept an email to office@example.test.");
    expect(withEmail).toContain("An electronic notice may be sent to office@example.test.");
    for (const companyEmail of [null, "", "  "]) {
      const paper = noticePaper(input({ kinds: both, companyEmail }));
      const t = paper.lines.map((l) => l.text).join("\n");
      expect(t).not.toMatch(/We also accept an email|An electronic notice may be sent/);
      expect(t).toContain("Email not set");
      // the sentence before it still ends the paragraph
      expect(t).toContain("and has a stamp.");
      expect(paper.printed.map((p) => p.text).join("")).not.toMatch(/We also accept an email|An electronic notice may be sent/);
    }
  });

  it("refuses to build without a company phone (the drafts say it is never unknown), naming the field", () => {
    for (const companyPhone of [null, "", "   "]) {
      for (const kinds of [noticesRequired({ storm: false, insurance: false }).kinds, noticesRequired({ storm: true, insurance: false }).kinds]) {
        let caught: unknown;
        try {
          noticePaper(input({ kinds, companyPhone }));
        } catch (e) {
          caught = e;
        }
        expect(caught).toBeInstanceOf(NoticeMissingValueError);
        expect((caught as NoticeMissingValueError).fields).toEqual(["company_phone"]);
      }
    }
  });

  it("the printed fingerprint is the hash of exactly the text stored for the form, with and without an email", () => {
    for (const companyEmail of ["office@example.test", null]) {
      const paper = noticePaper(input({ kinds: ["door_to_door_notice", "storm_notice"], signers: [PAT, SAM], companyEmail }));
      expect(paper.printed.map((p) => p.kind)).toEqual(["door_to_door_notice", "storm_notice"]);
      const printedLines = paper.lines.map((l) => l.text).join("\n");
      for (const p of paper.printed) {
        expect(fingerprintMatches(p.text, p.fingerprint, hash), `${p.kind}, email ${String(companyEmail)}`).toBe(true);
        expect(printedLines).toContain(p.fingerprint);
        // a changed word no longer matches
        expect(fingerprintMatches(p.text.replace("(pending counsel)", "(approved)"), p.fingerprint, hash)).toBe(false);
        // the dropped sentences are not in the hashed text either
        if (companyEmail === null) expect(p.text).not.toMatch(/We also accept an email|An electronic notice may be sent/);
      }
    }
  });

  it("refuses a form page that would not fit on one PDF page, naming the long entry", () => {
    const fits = (lines: readonly PdfLine[]) => pagesOf(lines).length === 1;
    expect(() => noticePaper(input({ fitsOnePage: fits, kinds: ["door_to_door_notice", "storm_notice"], signers: [PAT, SAM] }))).not.toThrow();
    const long = entered(`${"1601 S Discovery Avenue, Suite 400, Sioux Falls, South Dakota 57106, ".repeat(12)}`, "company record", AT);
    let caught: unknown;
    try {
      noticePaper(input({ fitsOnePage: fits, contractor: { ...S49, address: long } }));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(NoticeLayoutError);
    expect((caught as NoticeLayoutError).fields).toEqual(["legalAddress"]);
    // the message names the form and the field
    expect((caught as NoticeLayoutError).form).toBe("door_to_door_notice");
    expect((caught as NoticeLayoutError).message).toMatch(/door-to-door notice form does not fit on one page; shorten legalAddress\./);
    // a long signer name is named by its position
    const name = entered("Pat ".repeat(400).trim(), "project contact", AT);
    let signerError: unknown;
    try {
      noticePaper(input({ fitsOnePage: fits, signers: [PAT, name] }));
    } catch (e) {
      signerError = e;
    }
    expect(signerError).toBeInstanceOf(NoticeLayoutError);
    expect((signerError as NoticeLayoutError).fields).toEqual(["signers[1]"]);
  });

  it("measured limits (ordinary words, the other entries at their defaults): legal name 165 characters, address 180, signer name 154; unbroken capitals 58, 79 and 45", () => {
    const fits = (lines: readonly PdfLine[]) => pagesOf(lines).length === 1;
    const text = (unit: string, n: number) => unit.repeat(Math.ceil(n / unit.length)).slice(0, n);
    const ok = (over: { name?: string; addr?: string; signer?: string }) => {
      try {
        noticePaper(
          input({
            fitsOnePage: fits,
            kinds: ["door_to_door_notice", "storm_notice"],
            contractor: {
              ...S49,
              legalName: entered(over.name ?? "Synthetic Roofing LLC", "company record", AT),
              address: entered(over.addr ?? "200 Example St, Sioux Falls, SD 57104", "company record", AT),
            },
            signers: [entered(over.signer ?? "Pat Example", "project contact", AT)],
          }),
        );
        return true;
      } catch (e) {
        if (e instanceof NoticeLayoutError) return false;
        throw e;
      }
    };
    const words = { name: "Synthetic Roofing and Exteriors ", addr: "200 Example Street, Sioux Falls, SD 57104 ", signer: "Pat Example " };
    const limits = { name: [165, 58], addr: [180, 79], signer: [154, 45] } as const;
    for (const key of ["name", "addr", "signer"] as const) {
      for (const [unit, limit] of [[words[key], limits[key][0]], ["W", limits[key][1]]] as const) {
        expect(ok({ [key]: text(unit, limit) }), `${key} at ${limit}`).toBe(true);
        expect(ok({ [key]: text(unit, limit + 1) }), `${key} at ${limit + 1}`).toBe(false);
      }
    }
  });

  it("refuses a licence footer that would not fit one PDF footer line, naming both licence numbers and keeping the footer in the paper", () => {
    const fitsFooter = (licence: string) => footerFits(`Agreement 3f2a9c1b - quote v1 - 5be0c4a1f2d3 - ${licence} - page 99 of 99`);
    const paper = noticePaper(input({ fitsFooter }));
    expect(paper.licenceFooter).toBe("City license CL-1234 - State excise license EX-5678");
    let caught: unknown;
    try {
      noticePaper(input({ fitsFooter, contractor: { ...S49, cityLicense: entered("CL-".repeat(60), "company record", AT) } }));
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(NoticeLayoutError);
    expect((caught as NoticeLayoutError).fields).toEqual(["cityLicenseNo", "exciseLicenseNo"]);
    expect((caught as NoticeLayoutError).form).toBeNull();
    expect((caught as NoticeLayoutError).message).toMatch(/licence footer/);
  });

  it("refuses no signer and no form", () => {
    expect(() => noticePaper(input({ signers: [] }))).toThrow(/at least one signer/);
    expect(() => noticePaper(input({ kinds: [] }))).toThrow(/at least one form/);
  });
});

describe("A33b1: no value today's notice prints is lost", () => {
  const old = noticeDocument({ contractor: S49, agreementId: AGREEMENT, versionNumber: 1n, quoteSha256: "5be0c4a1f2d3".padEnd(64, "0"), rulesPack: RULES_PACK });
  const oldText = agreementLines(old).map((l) => l.text);
  const fresh = texts().join("\n");

  it("each value the notice has a source for appears in the printed lines and in the PDF", () => {
    const paper = noticePaper(input({ kinds: ["door_to_door_notice", "storm_notice"], signers: [PAT, SAM] }));
    const printed = paper.lines.map((l) => l.text).join("\n");
    // The notice carries no property address (neither the old notice nor the templates have a property field): not asserted here.
    for (const [what, value] of [
      ["agreement number", AGREEMENT],
      ["the first signer", "Pat Example"],
      ["the second signer", "Sam Tenant"],
      ["the company's display name", "Synthetic Roofing"],
      ["the legal name", "Synthetic Roofing LLC"],
      ["the seller address", "200 Example St, Sioux Falls, SD 57104"],
      ["the city licence", "CL-1234"],
      ["the excise licence", "EX-5678"],
      ["the phone", "605-555-0100"],
      ["the email", "office@example.test"],
      ["the rules pack", `Rules pack v${RULES_PACK.version}`],
      ["the form's sentence", "I HEREBY CANCEL THIS TRANSACTION."],
    ] as const) expect(printed, what).toContain(value);
    // The PDF footer of every page: the agreement's footer (with its quote version), the licence numbers and the page number.
    const footer = "Agreement 3f2a9c1b - quote v7 - 5be0c4a1f2d3";
    const pdf = Buffer.from(renderNoticePaperPdf(paper, AGREEMENT, footer));
    const raw = [...pdf.toString("latin1").matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => pdfText(Buffer.from(m[1]!, "latin1")));
    expect(raw).toHaveLength(12);
    raw.forEach((page, n) => expect(page.at(-1), `page ${n + 1}`).toBe(`${footer} - City license CL-1234 - State excise license EX-5678 - page ${n + 1} of 12`));
  });

  it("every old line that is not carried over word for word is replaced by template wording, listed here", () => {
    const REPLACED: Record<string, string> = {
      "NOTICE OF CANCELLATION - copy 1 of 2 (keep)": "Copy 1 of 2 for <name>. Keep this copy.",
      "NOTICE OF CANCELLATION - copy 2 of 2 (to cancel, sign and send)": "Copy 2 of 2 for <name>. Use this copy if you decide to cancel.",
      "Send to:": "the statutory form's 'TO <seller> AT <address> NOT LATER THAN MIDNIGHT OF'",
      "Agreement ": "agreement number on the cover page and the page footer (the quote version stays in the PDF's own page footer)",
      "Transaction date:": "'(Date)' blank above the form",
      "South Dakota right to cancel:": "the storm notice's seventy-two hours; the door-to-door form's three business days",
      "Federal right to cancel:": "'WITHIN THREE BUSINESS DAYS FROM THE ABOVE DATE' in the statutory form",
      "Cancel by:": "'NOT LATER THAN MIDNIGHT OF' blank",
      "Mailbox rule:": "the storm cover page's mailbox sentence",
      "Refund after a cancellation:": "'RETURNED WITHIN TEN BUSINESS DAYS' in the statutory form",
      "Statutory statement (": "the statutory form itself",
      "I HEREBY CANCEL THIS TRANSACTION.": "the form's own sentence, in bold, without the old \" - pending counsel\" tag (the footer carries the mark)",
      "(date)": "'(Date)' blanks",
      "Rules pack v": "the footer's 'Rules pack v<version> (pending counsel)'",
      "Lines marked pending counsel are not reviewed by counsel and are not final terms.": "'Lines marked pending counsel have not been reviewed by a lawyer yet.'",
      "City license no.:": "the identity block's 'City contractor license:' line",
    };
    const unaccounted = oldText.filter((line) => !fresh.includes(line) && !Object.keys(REPLACED).some((k) => line.startsWith(k) || line.includes(k)));
    expect(unaccounted).toEqual([]);
  });
});
