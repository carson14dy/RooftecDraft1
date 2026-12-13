import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  type ContractInput,
  type DocumentContext,
  DOCUMENT_TEMPLATES_ES,
  DOCUMENT_WORDING_MANIFEST,
  RULES_PACK,
  type S49Block,
  contractDocument,
  contractPaper,
  customerDocument,
  documentFromCanonical,
  documentToCanonical,
  entered,
  fingerprintMatches,
  formatLongDayIn,
  noticePaper,
  noticesRequired,
  paperWords,
  quoteFromSnapshot,
  renderTemplate,
  settingsFromConstants,
  storedLongDayIn,
} from "@rooftec/domain/server";

import { MAIN, ZEROS, choices, freeze, typed } from "../../packages/domain/test/quote-input";
import { renderContractPaperPdf, renderNoticePaperPdf } from "../../server/agreement-pdf";
import { byteOf, pdfLines, textPdf } from "../../server/pdf";
import { pdfText } from "../pdf-text";

// A33b3: the agreement and both notices print in Spanish from the Spanish templates (practice copies). Synthetic inputs only.
// Dated lines: docs/changes/2026-12-13-A33b3.md.

const AT = "2026-11-07T15:00:00Z";
const AGREEMENT = "3f2a9c1b-0000-4000-8000-000000000013";
const QUOTE_SHA = "5be0c4a1f2d3".padEnd(64, "0");
const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const context: DocumentContext = {
  companyName: entered("Synthetic Roofing Co", "company record", AT),
  propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", AT),
  preparedFor: entered("Synthetic Person", "primary project contact", AT),
  versionNumber: 1,
  reference: "00000000-0000-4000-8000-000000000001",
  dated: "2026-11-07",
  validUntil: null,
};
const quoteWith = (over: Record<string, unknown>) =>
  documentFromCanonical(
    documentToCanonical(
      customerDocument(quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: settingsFromConstants() }, choices({ mode: "direct-rate", basis: "cash" }, over))).customer, context),
    ),
  );
const quote = quoteWith({ extras: [{ description: typed("Gutter guards"), amount: typed(500_00n) }] });
const S49: S49Block = {
  legalName: entered("Synthetic Roofing LLC", "company record", AT),
  address: entered("200 Example St, Sioux Falls, SD 57104", "company record", AT),
  cityLicense: entered("CL-1234", "company record", AT),
  exciseLicense: entered("EX-5678", "company record", AT),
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
  ownerCheck: { source: "county_record", on: "2026-11-05" },
  propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "quote document", AT),
  validUntil: "2026-12-05",
});
const paperOf = (language: "en" | "es", over: Partial<Parameters<typeof contractPaper>[0]> = {}) => {
  const args = contractArgs();
  return contractPaper({
    language,
    contract: contractDocument(args),
    quote,
    rulesPack: RULES_PACK,
    ownerCheck: args.ownerCheck,
    validUntil: args.validUntil,
    companyDisplayName: "Synthetic Roofing",
    companyPhone: "605-555-0100",
    companyEmail: "office@example.test",
    signerName: "Pat Owner",
    signerTitle: "Member",
    jobNumber: 42,
    warrantyYears: 5,
    stormNoticeRequired: true,
    hash: sha,
    ...over,
  });
};
const noticeOf = (language: "en" | "es", over: Partial<Parameters<typeof noticePaper>[0]> = {}) =>
  noticePaper({
    language,
    kinds: noticesRequired({ storm: null, insurance: null }).kinds,
    contractor: S49,
    companyDisplayName: "Synthetic Roofing",
    companyPhone: "605-555-0100",
    companyEmail: "office@example.test",
    agreementId: AGREEMENT,
    signers: [entered("Pat Example", "project contact", AT)],
    rulesPack: { version: RULES_PACK.version },
    hash: sha,
    ...over,
  });
const pageCount = (lines: readonly { text: string }[]) => (Buffer.from(textPdf("fit", lines.map((l) => ({ ...l })))).toString("latin1").match(/\/Type \/Page /g) ?? []).length;
const formPages = (lines: readonly { text: string; pageBreak?: true }[]) => lines.filter((l, i) => i === 0 || l.pageBreak).length;

// English from code that has no Spanish source (docs/changes/2026-12-13-A33b3.md, "Dated lines (build)"): these print in English on a Spanish copy.
const UNTRANSLATED = ["owner", "tenant (not an owner)", "net area not known", "pitch not measured", "cut here", "Refund after a cancellation: ", "Restocking charge: "];
// English literals the builders print that DO have a Spanish source: none may appear in a Spanish paper.
const SOURCED_ENGLISH = [
  "not set", "not recorded", "unknown", "None listed", "Ownership checked", "county record", "squares", "Agreement ", "Page ", "of N", "Phone", "Email", "City license", "State excise",
  "pending counsel", "Signatures", "Signature:", "Terms", "The following is not part of this agreement", "Price valid until", "years", "November", "December",
];

describe("A33b3: Spanish notices", () => {
  it("print at 10 pt bold, one PDF page per form page, with the Spanish wording version recorded", () => {
    const es = noticeOf("es");
    expect(es.pages).toBe(6);
    expect(formPages(es.lines)).toBe(6);
    expect(pageCount(es.lines)).toBe(6);
    expect(es.lines.filter((l) => l.bold && l.size !== 12).every((l) => l.size === 10)).toBe(true);
    for (const w of es.wording) {
      const row = DOCUMENT_WORDING_MANIFEST.find((r) => r.kind === w.kind && r.language === "es")!;
      expect(w).toEqual({ kind: w.kind, docId: row.docId, language: "es", version: row.version, fingerprint: row.fingerprint });
      expect(row.approvedOn).toBeNull();
    }
    // English is unchanged: 11 pt bold, six pages.
    const en = noticeOf("en");
    expect(pageCount(en.lines)).toBe(6);
    expect(en.lines.filter((l) => l.bold && l.size !== 12).every((l) => l.size === 11)).toBe(true);
    expect(en.wording.every((w) => w.language === "en")).toBe(true);
  });

  it("carry the same field values as English, resolve every field, and drop the email lines when no email is set", () => {
    const es = noticeOf("es").lines.map((l) => l.text).join("\n");
    const en = noticeOf("en").lines.map((l) => l.text).join("\n");
    for (const v of ["Synthetic Roofing LLC", "200 Example St, Sioux Falls, SD 57104", "CL-1234", "EX-5678", "605-555-0100", "office@example.test", AGREEMENT, "Pat Example"]) {
      expect(es, v).toContain(v);
      expect(en, v).toContain(v);
    }
    expect(es).not.toMatch(/\{\{|\}\}/);
    const noEmail = noticeOf("es", { companyEmail: null });
    const text = noEmail.printed.map((p) => p.text).join("\n");
    expect(text).not.toMatch(/Se puede enviar un aviso electrónico|También aceptamos un correo/);
    expect(text).not.toContain("sin definir.");
    expect(noEmail.printed.every((p) => fingerprintMatches(p.text, p.fingerprint, sha))).toBe(true);
    // No sourced English literal in the Spanish notice; the licence footer is the template's Spanish line.
    for (const lit of ["An electronic notice", "Door-to-door", "Fingerprint", "Rules pack", "Keep this copy"]) expect(es).not.toContain(lit);
    // The licence numbers print on the cover page (the template's Spanish labels); the footer carries none: the labels would not fit one footer line.
    expect(noticeOf("es").licenceFooter).toBe("");
    expect(es).toContain("Licencia de contratista de la ciudad: CL-1234 · Licencia estatal de impuesto especial (excise): EX-5678");
    expect(noticeOf("es", { contractor: { ...S49, cityLicense: null } }).lines.map((l) => l.text).join("\n")).toContain("ciudad: sin definir");
    // The one English word left: the cut line's label (no Spanish source).
    expect(es).toContain("cut here");
  });
});

describe("A33b3: the Spanish contract", () => {
  it("prints from the Spanish template with the same field values as English and records the Spanish wording", () => {
    const es = paperOf("es");
    const en = paperOf("en");
    const row = DOCUMENT_WORDING_MANIFEST.find((r) => r.kind === "agreement" && r.language === "es")!;
    expect(es.wording).toEqual([{ kind: "agreement", docId: row.docId, language: "es", version: row.version, fingerprint: row.fingerprint }]);
    expect(fingerprintMatches(es.text, es.fingerprint, sha)).toBe(true);
    expect(es.text).not.toMatch(/\{\{|\}\}/);
    for (const k of ["seller_name", "seller_address", "company_phone", "company_email", "agreement_number", "job_number", "quote_version_number", "property_address", "total_price", "extras_total", "company_signer_name", "company_display_name"]) {
      expect(es.data[k], k).toEqual(en.data[k]);
      expect(es.text, k).toContain(String(es.data[k]));
    }
    expect(es.text).toContain("Contrato de techado");
  });

  it("carries no English literal that has a Spanish source, and the untranslated ones are exactly the listed ones", () => {
    const es = paperOf("es");
    const all = es.lines.map((l) => l.text);
    // The two carried-over terms lines are English with no Spanish source (excepted below); they hold "not set" and "pending counsel".
    const text = all.filter((t) => !/^(Refund after a cancellation|Restocking charge): /.test(t)).join("\n");
    for (const lit of SOURCED_ENGLISH) expect(text, lit).not.toContain(lit);
    // Spanish values in place of the English ones.
    expect(text).toContain("Titularidad verificada: registro del condado el 5 de noviembre de 2026");
    expect(text).toContain("7 de noviembre de 2026");
    expect(text).toContain("Precio válido hasta: 5 de diciembre de 2026");
    expect(text).toContain("Garantía de mano de obra: 5 años");
    expect(text).toContain("¿Este trabajo es para reparar daños por tormenta? desconocido");
    expect(text).toContain("cuadros");
    // The excepted literals (no Spanish source; dated line 2026-12-13 "English literals from code with no Spanish source") stay English.
    for (const lit of ["owner", "tenant (not an owner)"]) expect(text, lit).toContain(lit);
    for (const lit of ["Refund after a cancellation: ", "Restocking charge: "]) expect(all.join("\n"), lit).toContain(lit);
    // An empty work-not-included list prints the template's own "Ninguno."; no ownership check prints "no registrado".
    const bare = paperOf("es", { ownerCheck: null, validUntil: null, companyEmail: null, warrantyYears: null, jobNumber: null, signerName: null, signerTitle: null, companyPhone: null, companyDisplayName: null });
    const bareText = bare.lines.map((l) => l.text).filter((t) => !/^(Refund after a cancellation|Restocking charge): /.test(t)).join("\n");
    expect(bareText).toContain("Titularidad verificada: no registrado");
    expect(bareText).toContain("Precio válido hasta: sin definir");
    expect(bareText).not.toContain("Correo electrónico");
    for (const lit of SOURCED_ENGLISH) expect(bareText, lit).not.toContain(lit);
  });

  it("renders each English literal that has no Spanish source (the dated line's exceptions) and none that has one", () => {
    // A recorded area with an unknown net, an unmeasured pitch, an owner and a tenant signer, and the two carried-over terms lines.
    const section = quote.sections[0]!;
    const awkward = { ...quote, sections: [{ ...section, squares: null, areaRecorded: true, pitch: null }] } as typeof quote;
    const printed = paperOf("es", { quote: awkward, contract: contractDocument({ ...contractArgs(), quote: awkward }) }).lines.map((l) => l.text);
    const rendered = [...printed, ...noticeOf("es").lines.map((l) => l.text)].join("\n");
    for (const lit of UNTRANSLATED) expect(rendered, lit).toContain(lit);
    expect(printed.join("\n")).toContain(`${section.name}: ${section.system}, net area not known, pitch not measured`);
    // Every other English literal is sourced: a paper with none of those facts recorded prints the Spanish words in their place.
    const bare = { ...quote, sections: [], workNotIncluded: [] } as typeof quote;
    const sourced = paperOf("es", { quote: bare, contract: contractDocument({ ...contractArgs(), quote: bare, propertyText: null }), ownerCheck: null, validUntil: null, warrantyYears: null })
      .lines.map((l) => l.text)
      .filter((t) => !/^(Refund after a cancellation|Restocking charge): /.test(t))
      .join("\n");
    expect(sourced).toContain("Ninguno.");
    for (const lit of ["None listed.", "address not recorded", "unknown", "not set", "not recorded", ...SOURCED_ENGLISH]) expect(sourced, lit).not.toContain(lit);
    expect(rendered).not.toMatch(/\bPage \d+ of \d+|\bpage \d+ of \d+/);
  });

  it("prints 'Ninguno.' for an empty work-not-included list and keeps the cancel statement with each signature line", () => {
    const empty = quoteWith({ workNotIncluded: [] });
    const text = paperOf("es", { quote: empty }).lines.map((l) => l.text);
    const lead = text.indexOf("Lo siguiente no forma parte de este contrato:");
    expect(text[lead + 1]).toBe("Ninguno.");
    const lines = paperOf("es").lines;
    expect(lines.filter((l) => l.keepWithNext).length).toBe(2);
    expect(lines.find((l) => l.text.startsWith("Las líneas marcadas"))?.size).toBe(8);
  });

  it("stays byte for byte English when no language is given", () => {
    expect(paperOf("en").text).toBe(contractPaper({ ...(({ language: _l, ...r }) => r)({ ...paperArgsEn() }) }).text);
    expect(noticeOf("en").lines).toEqual(noticePaper({ ...(({ language: _l, ...r }) => r)({ ...noticeArgsEn() }) }).lines);
  });
});

function paperArgsEn() {
  const args = contractArgs();
  return {
    language: "en" as const,
    contract: contractDocument(args),
    quote,
    rulesPack: RULES_PACK,
    ownerCheck: args.ownerCheck,
    validUntil: args.validUntil,
    companyDisplayName: "Synthetic Roofing",
    companyPhone: "605-555-0100",
    companyEmail: "office@example.test",
    signerName: "Pat Owner",
    signerTitle: "Member",
    jobNumber: 42,
    warrantyYears: 5,
    stormNoticeRequired: true,
    hash: sha,
  };
}
function noticeArgsEn() {
  return {
    language: "en" as const,
    kinds: noticesRequired({ storm: null, insurance: null }).kinds,
    contractor: S49,
    companyDisplayName: "Synthetic Roofing",
    companyPhone: "605-555-0100",
    companyEmail: "office@example.test",
    agreementId: AGREEMENT,
    signers: [entered("Pat Example", "project contact", AT)],
    rulesPack: { version: RULES_PACK.version },
    hash: sha,
  };
}

describe("A33b3: Spanish dates and words", () => {
  it("formats days with Spanish month names and leaves English as it was", () => {
    expect(formatLongDayIn("2026-03-01", "es")).toBe("1 de marzo de 2026");
    expect(formatLongDayIn("2026-12-31", "es")).toBe("31 de diciembre de 2026");
    expect(formatLongDayIn("2026-11-07", "en")).toBe("November 7, 2026");
    expect(storedLongDayIn("November 7, 2026", "es")).toBe("7 de noviembre de 2026");
    expect(storedLongDayIn("set when approved", "es")).toBe("set when approved");
    expect(() => formatLongDayIn("2026-02-30", "es")).toThrow();
    expect(paperWords("es").notSet).toBe("sin definir");
  });
});

describe("A33b3: the PDF font holds every Spanish character", () => {
  const encodes = (text: string) => [...text].filter((ch) => ch !== "\n" && byteOf(ch) === 0x3f && ch !== "?");
  it("every character of the Spanish papers' printed lines encodes (no '?' stand-in)", () => {
    const lines = [...paperOf("es").lines, ...noticeOf("es").lines, ...noticeOf("es", { companyEmail: null }).lines].map((l) => l.text);
    expect(encodes(lines.join("\n"))).toEqual([]);
    // The templates' words, rendered with every field and branch (comments and the cut mark are not printed text).
    for (const kind of ["agreement", "door_to_door_notice", "storm_notice"] as const) {
      const text = [...DOCUMENT_TEMPLATES_ES[kind].replace(/<!--[\s\S]*?-->/g, "").replace(/\{\{[^}]*\}\}/g, "")].filter((c) => c !== "✂" && c !== "\n");
      expect(encodes(text.join("")), kind).toEqual([]);
    }
  });

  it("a Spanish agreement PDF prints ñ, ¿ and ¡ and its Spanish footer", () => {
    const paper = paperOf("es", { companyDisplayName: "¡Techos del Norte! Ñandú" });
    const doc = contractDocument(contractArgs());
    const bytes = renderContractPaperPdf(paper, AGREEMENT, paperWords("es").agreementFooter(AGREEMENT, "1", QUOTE_SHA), "es");
    const raw = Buffer.from(bytes).toString("latin1");
    expect(raw).toContain("\\321"); // Ñ
    expect(raw).toContain("\\277"); // ¿
    expect(raw).toContain("\\241"); // ¡
    expect(raw).toContain("\\361"); // ñ
    const streams = [...raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => pdfText(Buffer.from(m[1]!, "latin1")));
    expect(streams.length).toBeGreaterThan(1);
    streams.forEach((page, i) => expect(page.at(-1)).toBe(`Contrato 3f2a9c1b · Versión 1 de la cotización · 5be0c4a1f2d3 · Página ${i + 1} de ${streams.length}`));
    expect(raw).toContain("/Title (Contrato 3f2a9c1b)");
    expect(doc.footer).toContain("Agreement"); // the English typed footer is not what a Spanish PDF prints
    const notice = renderNoticePaperPdf(noticeOf("es"), AGREEMENT, paperWords("es").agreementFooter(AGREEMENT, "1", QUOTE_SHA), "es");
    const pages = [...Buffer.from(notice).toString("latin1").matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => pdfText(Buffer.from(m[1]!, "latin1")));
    expect(pages).toHaveLength(6);
    pages.forEach((page, i) => expect(page.at(-1)).toBe(`Contrato 3f2a9c1b · Versión 1 de la cotización · 5be0c4a1f2d3 · Página ${i + 1} de 6`));
    expect(renderTemplate("{{a}}", { a: "x" })).toBe("x");
  });
});

describe("A33b3: no notice text prints below 10 pt", () => {
  for (const language of ["en", "es"] as const) {
    it(`${language}: every notice line is 10 pt or more; only the page footer (8 pt, one per page) is smaller; English bold stays 11 pt`, () => {
      const paper = noticeOf(language);
      // The lines as laid out before the PDF: a line with no size prints at the PDF's default of 10 pt.
      for (const l of paper.lines) expect(l.size ?? 10, l.text).toBeGreaterThanOrEqual(10);
      // The lines as printed, read back from the PDF bytes.
      const w = paperWords(language);
      const printed = pdfLines(renderNoticePaperPdf(paper, AGREEMENT, w.agreementFooter(AGREEMENT, "1", QUOTE_SHA), language));
      const small = printed.filter((l) => (l.size ?? 10) < 10);
      expect(small.length, "one page footer per page").toBe(paper.pages);
      for (const l of small) expect([l.size, l.bold ?? false, l.text.startsWith(language === "es" ? "Contrato " : "Agreement ")], l.text).toEqual([8, false, true]);
      const body = printed.filter((l) => (l.size ?? 10) >= 10);
      expect(body.length).toBeGreaterThan(paper.pages);
      const bodySizes = new Set(body.map((l) => l.size ?? 10));
      expect([...bodySizes].every((n) => n === 10 || n === (language === "es" ? 10 : 11) || n === 12), [...bodySizes].join()).toBe(true);
      expect(body.filter((l) => l.bold && l.size !== 12).every((l) => (l.size ?? 10) === (language === "en" ? 11 : 10))).toBe(true);
    });
  }
});

describe("A33b3: every Spanish word the builders hold has a Spanish source", () => {
  // The Spanish templates and the Spanish word file: the only places a Spanish word in agreement-words.ts may come from (no new translation).
  const templateDir = "packages/domain/src/document-templates/es";
  const templates = readdirSync(templateDir).filter((f) => f.endsWith(".md")).map((f) => readFileSync(`${templateDir}/${f}`, "utf8"));
  const wordFile = Object.values(JSON.parse(readFileSync("public/words/es.json", "utf8")) as Record<string, string>);
  const corpus = [...templates, ...Object.values(DOCUMENT_TEMPLATES_ES), ...wordFile].join("\n");
  const corpusLower = corpus.toLowerCase();
  const es = paperWords("es");

  /** The literal pieces of a word: a function's output split at its arguments, a pattern's source split at its wildcards. */
  const literals = (): Array<[string, string]> => {
    const out: Array<[string, string]> = [];
    const plain = ["join", "notSet", "notRecorded", "unknown", "noneListed", "squares", "areaNotMeasured", "pitchWord", "year", "years", "excludedLead", "termsHeading", "signaturesHeading", "pageTail", "ownerUnrecorded", "ownerUnrecordedPrinted", "pendingNote"] as const;
    for (const k of plain) out.push([k, es[k]]);
    for (const [k, v] of Object.entries(es.ownerCheck)) out.push([`ownerCheck.${k}`, v]);
    for (const k of ["emailPart", "noticeEmailLine", "noticeEmailSentence", "cancelStatement"] as const) {
      const pieces = es[k].source.replace(/\.\*\?/g, "\0").replace(/[()]/g, "").replace(/\\s\*/g, "\0").replace(/\\\./g, ".").replace(/[\^$]/g, "").split("\0");
      for (const piece of pieces) if (piece.trim() !== "") out.push([k, piece.trim()]);
    }
    const mark = (text: string, args: string[]) => args.reduce((acc, a) => acc.split(a).join("\0"), text).split("\0");
    out.push(...mark(es.agreementFooter("AAAAAAAA", "7", "SSSSSSSSSSSS"), ["AAAAAAAA", "7", "SSSSSSSSSSSS"]).map((t): [string, string] => ["agreementFooter", t]));
    out.push(...mark(es.pageFooter(3, 9), ["3", "9"]).map((t): [string, string] => ["pageFooter", t]));
    out.push(...mark(es.contractTitle("AAAAAAAA"), ["AAAAAAAA"]).map((t): [string, string] => ["contractTitle", t]));
    out.push(...mark(es.noticeTitle("AAAAAAAA"), ["AAAAAAAA"]).map((t): [string, string] => ["noticeTitle", t]));
    return out.map(([k, t]): [string, string] => [k, t.replace(/^[\s·]+|[\s·]+$/g, "")]).filter(([, t]) => t !== "");
  };

  // Not verbatim, and listed here exactly. CASE_FOLDED: the es.json word with its first letter's case changed for mid-sentence use (the
  // code comment says "lower case"). COMPOSED: template words joined with the paper's own "not set" / "not recorded" words, or a
  // template line shortened. A change to either list is a decision for the dated line, not a fix-up.
  const CASE_FOLDED: ReadonlyArray<readonly [string, string]> = [
    ["areaNotMeasured", "área sin medir"], // es.json "Área sin medir"
    ["ownerCheck.county_record", "registro del condado"], // es.json "Registro del condado"
    ["ownerCheck.deed", "escritura"], // es.json "Escritura"
    ["ownerCheck.owner_statement", "declaración del propietario"], // es.json "Declaración del propietario"
  ];
  const COMPOSED: ReadonlyArray<readonly [string, string]> = [
    ["pageTail", "Página n de N"], // the template footer's "Página {{page}} de {{pages}}" with the two fields as letters (the string the PDF footer replaces)
    ["ownerUnrecorded", "- Titularidad verificada: no registrado el no registrado"], // template section 2 line with both fields set to the "not recorded" word
    ["ownerUnrecordedPrinted", "- Titularidad verificada: no registrado"], // the same line after the unrecorded date part is dropped
    ["emailPart", "Correo electrónico sin definir"], // template header "Correo electrónico {{company_email}}" with the "not set" word
    ["noticeEmailSentence", "También aceptamos un correo electrónico a sin definir."], // storm cover sentence with {{company_email}} set to the "not set" word
  ];

  it("each Spanish string appears verbatim in an es template or public/words/es.json, or is listed as case-folded or composed", () => {
    const missing = literals().filter(([, t]) => !corpus.includes(t));
    expect(missing.filter(([, t]) => corpusLower.includes(t.toLowerCase()))).toEqual(CASE_FOLDED);
    expect(missing.filter(([, t]) => !corpusLower.includes(t.toLowerCase()))).toEqual(COMPOSED);
  });
});
