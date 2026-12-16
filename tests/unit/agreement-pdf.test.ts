import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  type ContractDocument,
  type ContractInput,
  type DocumentContext,
  PENDING_COUNSEL,
  RULES_PACK,
  type S49Block,
  agreementFooter,
  agreementLines,
  contractDocument,
  contractPaper,
  contractToCanonical,
  customerDocument,
  documentFromCanonical,
  documentToCanonical,
  dollars,
  entered,
  executionRecord,
  executionRecordToCanonical,
  ftcWindow,
  known,
  noticeDocument,
  noticePaper,
  noticesRequired,
  quoteFromSnapshot,
  settingsFromConstants,
  unknown,
} from "@rooftec/domain/server";

import { MAIN, ZEROS, choices, freeze, typed } from "../../packages/domain/test/quote-input";
import { renderContractPaperPdf, renderContractPdf, renderExecutionRecordPdf, renderNoticePaperPdf } from "../../server/agreement-pdf";
import { type PdfLine, textPdf } from "../../server/pdf";
import { renderQuotePdf, sha256Hex } from "../../server/quote-pdf";
import { flat, pdfText } from "../pdf-text";

// The agreement's PDFs (T13, plan section 7): deterministic bytes in any time zone and locale, the notice as exactly two
// pages with their labels, the footer on every contract page, and textPdf's page break byte-neutral when unused, so
// every stored quote PDF still re-renders byte for byte. Synthetic inputs only.

const AT = "2026-11-07T15:00:00Z";
const AGREEMENT = "3f2a9c1b-0000-4000-8000-000000000013";
const context: DocumentContext = {
  companyName: entered("Synthetic Roofing Co", "company record", AT),
  propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", AT),
  preparedFor: entered("Synthetic Person", "primary project contact", AT),
  versionNumber: 1,
  reference: "00000000-0000-4000-8000-000000000001",
  dated: "2026-11-07",
  validUntil: null,
};
const workNotIncluded = Array.from({ length: 14 }, (_x, i) => typed(`Synthetic exclusion ${i + 1}: work the customer arranges separately, listed so the contract runs past one page`));
const quote = documentFromCanonical(
  documentToCanonical(
    customerDocument(
      quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: settingsFromConstants() }, choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded }))).customer,
      context,
    ),
  ),
);
const QUOTE_SHA = "5be0c4a1f2d3".padEnd(64, "0");
const S49: S49Block = {
  legalName: entered("Synthetic Roofing LLC", "company record", AT),
  address: entered("200 Example St, Sioux Falls, SD 57104", "company record", AT),
  cityLicense: null,
  exciseLicense: null,
};
const contractArgs = (): ContractInput => ({
  quote,
  versionNumber: 1n,
  quoteSha256: QUOTE_SHA,
  agreementId: AGREEMENT,
  rulesPack: RULES_PACK,
  contractor: S49,
  signers: [
    { name: entered("Pat Example", "project contact", AT), relationship: "owner" },
    { name: entered("Sam Tenant", "project contact", AT), relationship: "tenant" },
  ],
  ownerCheck: null,
  propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "quote document", AT),
  validUntil: null,
});
const contract = (): ContractDocument => contractDocument(contractArgs());
const notice = () => noticeDocument({ contractor: S49, agreementId: AGREEMENT, versionNumber: 1n, quoteSha256: QUOTE_SHA, rulesPack: RULES_PACK });
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
// A33b1: the notice prints from the notice templates, a copy pair per signer for each form the job needs.
const noticeArgs = (signers: number, storm: boolean | null = null) => ({
  kinds: noticesRequired({ storm, insurance: storm === null ? null : false }).kinds,
  contractor: S49,
  companyDisplayName: "Synthetic Roofing",
  companyPhone: "605-555-0100",
  companyEmail: "office@example.test",
  agreementId: AGREEMENT,
  signers: [entered("Pat Example", "project contact", AT), entered("Sam Tenant", "project contact", AT)].slice(0, signers),
  rulesPack: { version: RULES_PACK.version },
});
const noticePdf = (signers = 2, storm: boolean | null = null) => renderNoticePaperPdf(noticePaper({ ...noticeArgs(signers, storm), hash: sha }), AGREEMENT, notice().footer);
const record = () =>
  executionRecord({
    contractor: S49,
    agreementId: AGREEMENT,
    versionNumber: 1n,
    quoteSha256: QUOTE_SHA,
    contractSha256: "a".repeat(64),
    noticeSha256: "b".repeat(64),
    paperOfRecord: "rooftec_pdf",
    signers: [
      {
        name: entered("Pat Example", "agreement signer", AT),
        relationship: "owner",
        method: "pdf_returned",
        mode: "manual",
        signedAt: { day: "2027-05-28", hhmm: "16:40", zone: "CDT" },
        acknowledgedAt: { day: "2027-05-28", hhmm: "16:41", zone: "CDT" },
        returnedFileSha256: "c".repeat(64),
        eRecordsConsentAt: { day: "2027-05-27", hhmm: "09:00", zone: "CDT" },
      },
    ],
    oralNotice: { by: entered("Carson Example", "company member", AT), at: { day: "2027-05-28", hhmm: "16:30", zone: "CDT" } },
    countersigner: entered("Carson Example", "company member", AT),
    executedAt: { day: "2027-05-28", hhmm: "17:00", zone: "CDT" },
    clocks: {
      sdEndsAt: { day: "2027-05-31", hhmm: "17:00", zone: "CDT" },
      ftc: (() => {
        const w = ftcWindow("2027-05-28", RULES_PACK);
        return w.known ? known({ days: w.value.days, lastDay: w.value.lastDay }) : unknown(w.reason);
      })(),
      holdRelease: unknown("mail grace is not set (CLK-6)"),
    },
    rulesPack: RULES_PACK,
  });

/** Each page's drawn text, page by page. */
function pages(bytes: Uint8Array): string[][] {
  const raw = Buffer.from(bytes).toString("latin1");
  return [...raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => pdfText(Buffer.from(m[1]!, "latin1")));
}

/** The documents rendered in another Node process, at another time zone and locale, from their canonical text. */
function renderElsewhere(env: Record<string, string>): { contract: Buffer; notice: Buffer; record: Buffer } {
  const script = `
    import { createHash } from "node:crypto";
    import { registerHooks } from "node:module";
    registerHooks({
      resolve(specifier, context, next) {
        try {
          return next(specifier, context);
        } catch (error) {
          if (specifier.startsWith(".") && !specifier.endsWith(".ts")) return next(specifier + ".ts", context);
          throw error;
        }
      },
    });
    const { contractFromCanonical, noticePaper, executionRecordFromCanonical } = await import("@rooftec/domain/server");
    const pdf = await import("./server/agreement-pdf.ts");
    let input = "";
    process.stdin.on("data", (c) => (input += c));
    process.stdin.on("end", () => {
      const d = JSON.parse(input);
      const b64 = (u) => Buffer.from(u).toString("base64");
      process.stdout.write(JSON.stringify({
        contract: b64(pdf.renderContractPdf(contractFromCanonical(d.contract))),
        notice: b64(pdf.renderNoticePaperPdf(noticePaper({ ...d.notice, hash: (t) => createHash("sha256").update(t).digest("hex") }), d.notice.agreementId, d.footer)),
        record: b64(pdf.renderExecutionRecordPdf(executionRecordFromCanonical(d.record))),
      }));
    });`;
  const run = spawnSync(process.execPath, ["--input-type=module", "--no-warnings", "-e", script], {
    cwd: process.cwd(),
    input: JSON.stringify({ contract: contractToCanonical(contract()), notice: noticeArgs(2), footer: notice().footer, record: executionRecordToCanonical(record()) }),
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  expect(run.status, run.stderr).toBe(0);
  const out = JSON.parse(run.stdout) as Record<string, string>;
  return { contract: Buffer.from(out.contract!, "base64"), notice: Buffer.from(out.notice!, "base64"), record: Buffer.from(out.record!, "base64") };
}

describe("the agreement's PDFs (T13)", () => {
  it("a sample job's papers print the SAMPLE line first, on the first page only; without a note the bytes are exactly the real paper's", () => {
    const NOTE = "SAMPLE prices (synthetic test note)";
    const paper = noticePaper({ ...noticeArgs(1, false), hash: sha });
    const withNote = {
      contract: renderContractPdf(contract(), NOTE),
      notice: renderNoticePaperPdf(paper, AGREEMENT, notice().footer, "en", NOTE),
      record: renderExecutionRecordPdf(record(), NOTE),
    };
    const plain = { contract: renderContractPdf(contract()), notice: renderNoticePaperPdf(paper, AGREEMENT, notice().footer), record: renderExecutionRecordPdf(record()) };
    for (const kind of ["contract", "notice", "record"] as const) {
      const p = pages(withNote[kind]);
      expect(flat(p[0]!), kind).toContain(NOTE);
      expect(flat(p.flat()).split(NOTE).length - 1, kind).toBe(1);
      expect(flat(pages(plain[kind]).flat()), kind).not.toContain("SAMPLE");
    }
    // The notice does not gain a page: its first copy still starts on page 1.
    expect(pages(withNote.notice)).toHaveLength(pages(plain.notice).length);
    expect(Buffer.from(plain.contract).equals(Buffer.from(renderContractPdf(contract(), undefined)))).toBe(true);
  });

  it("give identical bytes here and in a process at TZ=Pacific/Kiritimati, LANG=tr_TR.UTF-8, with no date in them", () => {
    const here = { contract: Buffer.from(renderContractPdf(contract())), notice: Buffer.from(noticePdf()), record: Buffer.from(renderExecutionRecordPdf(record())) };
    for (const env of [{ TZ: "Pacific/Kiritimati", LANG: "tr_TR.UTF-8", LC_ALL: "tr_TR.UTF-8" }, { TZ: "America/Chicago", LANG: "C", LC_ALL: "C" }] as Record<string, string>[]) {
      const there = renderElsewhere(env);
      expect(there.contract.equals(here.contract), `contract ${env.TZ}`).toBe(true);
      expect(there.notice.equals(here.notice), `notice ${env.TZ}`).toBe(true);
      expect(there.record.equals(here.record), `record ${env.TZ}`).toBe(true);
    }
    for (const bytes of Object.values(here)) expect(bytes.toString("latin1")).not.toMatch(/CreationDate|ModDate|\/ID\s*\[/);
    expect(here.contract.toString("latin1")).toContain("/Title (Agreement 3f2a9c1b contract) /Producer (Rooftec)");
  });

  it("prints each required notice form as a copy pair per signer, three pages a signer, every page marked pending counsel", () => {
    for (const [signers, storm, forms] of [[1, false, 1], [2, false, 1], [1, null, 2], [2, true, 2]] as const) {
      const p = pages(noticePdf(signers, storm));
      expect(p, `${signers} signers, storm ${String(storm)}`).toHaveLength(3 * signers * forms);
      const all = p.map((page) => flat(page));
      for (const name of ["Pat Example", "Sam Tenant"].slice(0, signers)) {
        // Each signer gets both copies of each form: "copy 1 of 2" to keep, "copy 2 of 2" to cancel with.
        expect(all.filter((t) => t.toLowerCase().includes(`copy 1 of 2 for ${name.toLowerCase()}. keep`))).toHaveLength(forms);
        expect(all.filter((t) => t.toLowerCase().includes(`copy 2 of 2 for ${name.toLowerCase()}. use`))).toHaveLength(forms);
      }
      for (const page of all) expect(page).toContain("pending counsel");
      // The agreement's footer and page number print on every page.
      p.forEach((page, i) => expect(page.at(-1)).toBe(`${notice().footer} - City license not set - State excise license not set - page ${i + 1} of ${p.length}`));
    }
  });

  it("carries the agreement's footer, with its page number, on every page of the contract", () => {
    const doc = contract();
    const p = pages(renderContractPdf(doc));
    expect(p.length).toBeGreaterThanOrEqual(2);
    const base = agreementFooter({ agreementId: AGREEMENT, versionNumber: 1n, quoteSha256: QUOTE_SHA });
    expect(doc.footer).toBe(base);
    p.forEach((page, i) => expect(page.at(-1)).toBe(`${base} - page ${i + 1} of ${p.length}`));
    // Every line the document prints is on the pages, in order.
    expect(flat(p.flatMap((page) => page.slice(0, -1)))).toBe(flat(agreementLines(doc).map((l) => l.text)));
    expect(flat(p.flat())).toContain(`Payment schedule: three installments (deposit, progress, final); amounts and due days not set (MNY-7) - ${PENDING_COUNSEL}`);
    expect(flat(p.flat())).toContain("City license no.: not set");
  });

  // A33b2 done gate: the statutory statement stays on the page of the customer's signature line that follows it (SDCL 37-24-5.3(1)), for 1 to 10 signers.
  it("keeps the bold cancel statement and the customer's Signature: line on one page, for 1 to 10 signers", () => {
    for (let n = 1; n <= 10; n++) {
      const signers = Array.from({ length: n }, (_x, i) => ({ name: entered(`Synthetic Signer ${i + 1}`, "project contact", AT), relationship: i === 0 ? ("owner" as const) : ("tenant" as const) }));
      const doc = contractDocument({ ...contractArgs(), signers });
      const paper = contractPaper({
        contract: doc,
        quote,
        rulesPack: RULES_PACK,
        ownerCheck: null,
        validUntil: null,
        companyDisplayName: "Synthetic Roofing",
        companyPhone: "605-555-0100",
        companyEmail: "office@example.test",
        signerName: "Pat Owner",
        signerTitle: "Member",
        jobNumber: 42,
        warrantyYears: 5,
        stormNoticeRequired: true,
        hash: sha,
      });
      const p = pages(renderContractPaperPdf(paper, AGREEMENT, doc.footer));
      let statements = 0;
      for (const [pi, page] of p.entries()) {
        page.forEach((line, li) => {
          if (!line.startsWith("YOU, THE BUYER")) return;
          statements++;
          const rest = page.slice(li + 1);
          const sig = rest.findIndex((l) => l.startsWith("Signature:"));
          expect(sig, `${n} signers: the statement on page ${pi + 1} has its Signature: line on the same page`).toBeGreaterThanOrEqual(0);
          // Only the statement's own wrapped lines lie between them.
          expect(rest.slice(0, sig).every((l) => l === l.toUpperCase()), `${n} signers, page ${pi + 1}`).toBe(true);
        });
      }
      expect(statements, `${n} signers`).toBe(n);
    }
  });

  // Review F7: the quote PDF prints "Roof replacement" before its extras; the contract PDF printed only the extras.
  it("prints the roof price before the extras in the contract PDF, as the quote PDF does, so the amounts add up", () => {
    const extras = [
      { description: typed("Gutter guards"), amount: typed(dollars("500.00")) },
      { description: typed("Skylight reflash"), amount: typed(dollars("275.50")) },
    ];
    const withExtras = documentFromCanonical(
      documentToCanonical(
        customerDocument(quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: settingsFromConstants() }, choices({ mode: "direct-rate", basis: "cash" }, { extras }))).customer, context),
      ),
    );
    const quoteText = flat(pdfText(Buffer.from(renderQuotePdf(withExtras))));
    expect(quoteText).toContain("Roof replacement: $9,250.00");
    const doc = contractDocument({ ...contractArgs(), quote: withExtras });
    const contractText = flat(pages(renderContractPdf(doc)).flat());
    for (const line of ["Roof replacement: $9,250.00", "Gutter guards: $500.00", "Skylight reflash: $275.50", "Contract price (total): $10,025.50"]) expect(contractText).toContain(line);
    expect(contractText).toContain(`Taxes and the contractor's excise: pending CPA review - ${PENDING_COUNSEL}`);
  });

  it("leaves textPdf's bytes as they were when no line breaks a page, so every stored quote re-renders byte for byte", () => {
    const lines: PdfLine[] = [{ text: "One", size: 14, bold: true }, { text: "Two", gap: 8 }, { text: "Three" }];
    const plain = Buffer.from(textPdf("t", lines));
    expect(Buffer.from(textPdf("t", lines.map((l) => ({ ...l, pageBreak: false })))).equals(plain)).toBe(true);
    // A break on an empty page is no break.
    expect(Buffer.from(textPdf("t", [{ ...lines[0]!, pageBreak: true }, ...lines.slice(1)])).equals(plain)).toBe(true);
    expect(pages(textPdf("t", [lines[0]!, { ...lines[1]!, pageBreak: true }, lines[2]!]))).toEqual([["One"], ["Two", "Three"]]);
    // keepWithNext is no change when the pair fits, and moves the pair to the next page when it does not.
    expect(Buffer.from(textPdf("t", lines.map((l) => ({ ...l, keepWithNext: true })))).equals(plain)).toBe(true);
    const filler = Array.from({ length: 49 }, (_x, i) => ({ text: `Filler ${i}` }));
    const split = pages(textPdf("t", [...filler, { text: "Statement" }, { text: "Signature:" }]));
    expect(split.map((p) => p.length)).toEqual([50, 1]);
    const kept = pages(textPdf("t", [...filler, { text: "Statement", keepWithNext: true }, { text: "Signature:" }]));
    expect(kept.map((p) => p.length)).toEqual([49, 2]);
    // The customer quote of tests/unit/quote-pdf.test.ts, pinned to the hash T12's textPdf gave it before T13.
    const doc = customerDocument(
      quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: settingsFromConstants() }, choices({ mode: "direct-rate", basis: "cash" }))).customer,
      { ...context, versionNumber: 3, reference: "00000000-0000-4000-8000-000000000003", validUntil: "2026-12-07" },
    );
    expect(sha256Hex(renderQuotePdf(doc))).toBe(QUOTE_PDF_SHA256_BEFORE_T13);
  });
});

const QUOTE_PDF_SHA256_BEFORE_T13 = "8205fd0ff17d9c21a150e05f7bd8e571a447a7760ca552c06f36e73a82746c11";
