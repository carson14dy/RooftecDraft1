import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEV_LEGAL_SEED,
  DOCUMENT_KINDS,
  DOCUMENT_TEMPLATES,
  DOCUMENT_TEMPLATES_ES,
  DOCUMENT_WORDING_MANIFEST,
  PENDING_COUNSEL_MARK,
  type TemplateData,
  type TemplateKind,
  type TemplateNode,
  availableLanguages,
  internalFigureHits,
  known,
  paperLanguage,
  parseTemplate,
  partyLine,
  printMoney,
  renderTemplate,
  signatureBlock,
  stripComments,
  templateReferences,
  unknown,
  wordingFor,
} from "../../packages/domain/src";

// A32c: the Spanish wording versions (hand-written, practice mode, pending counsel). Same kinds, same tokens, same
// markers as the English twins, the same bans on printed text, and the sale's language is the paper's language.

const KINDS = Object.keys(DOCUMENT_TEMPLATES) as TemplateKind[];
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const es = (kind: TemplateKind) => DOCUMENT_TEMPLATES_ES[kind];
const printedEs = (kind: TemplateKind) => stripComments(es(kind));
const printedEn = (kind: TemplateKind) => stripComments(DOCUMENT_TEMPLATES[kind]);
const tokens = (text: string) => [...text.matchAll(/\{\{[^{}]*\}\}/g)].map((m) => m[0]);
const formMarkers = (source: string) => [...source.matchAll(/<!--\s*(FORM BEGINS|FORM ENDS)/g)].map((m) => m[1]);
const comments = (source: string) => source.match(/<!--[\s\S]*?-->/g) ?? [];
/** Printed words as a reader sees them: comments gone, bold marks dropped, whitespace collapsed, lower case. */
const norm = (text: string) => stripComments(text).replace(/\*\*/g, "").replace(/\s+/g, " ").trim().toLowerCase();
/**
 * The comments the Spanish rules keep: the markers the renderer, the form checks and the statute tests read, plus the
 * agreement's page-footer note and the warranty's two off-by-default option notes. Every other drafting comment is dropped.
 */
const KEPT_COMMENT = /^<!--\s*(FORM BEGINS|FORM ENDS|statute's words|BEGIN PRINTED|END PRINTED|drafted\. Page footer on every page|counsel to confirm \(option [12], off by default\))/i;
const NO_FOOTER: readonly TemplateKind[] = ["work_order", "payment_reminder"];
const FOOTER_ES = "Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.";
const FOOTER_EN = "Lines marked pending counsel have not been reviewed by a lawyer yet.";

function formIn(source: string, kind: TemplateKind): string {
  const lines = source.split("\n");
  const a = lines.findIndex((l) => l.startsWith("<!-- FORM BEGINS"));
  const b = lines.findIndex((l, i) => i > a && l.startsWith("<!-- FORM ENDS"));
  expect(a, `${kind}: FORM BEGINS`).toBeGreaterThanOrEqual(0);
  expect(b, `${kind}: FORM ENDS`).toBeGreaterThan(a);
  return lines.slice(a + 1, b).join("\n");
}
const formOf = (kind: TemplateKind) => formIn(es(kind), kind);
/** Everything outside the form: the plain-words cover page. */
const coverOf = (source: string) => source.replace(/<!-- FORM BEGINS[\s\S]*?<!-- FORM ENDS\.?[^\n]*-->/, "");

/** A bold statute statement: the line that starts with the words, and the comment line just before it (as in A32b). */
function statementLine(source: string, kind: TemplateKind, start: string) {
  const lines = source.split("\n");
  const at = lines.findIndex((l) => l.startsWith(`**${start}`));
  return at > 0 ? { line: lines[at] as string, comment: lines[at - 1] as string } : undefined;
}

describe("the Spanish wording versions are stored with fingerprints (A32c)", () => {
  it("templates:check passes", () => {
    expect(() => execFileSync("node", ["scripts/document-templates.mjs", "--check"], { stdio: "pipe" })).not.toThrow();
  });

  it("every kind has a Spanish template, and the es folder holds no other file", () => {
    expect(Object.keys(DOCUMENT_TEMPLATES_ES).sort()).toEqual([...KINDS].sort());
    const files = readdirSync("packages/domain/src/document-templates/es").sort();
    expect(files).toEqual(KINDS.map((k) => `${k}.md`).sort());
    for (const kind of KINDS) expect(es(kind), kind).toBe(readFileSync(`packages/domain/src/document-templates/es/${kind}.md`, "utf8"));
  });

  it("the manifest holds one es row per kind, version 1, with a fingerprint equal to sha256 of the source", () => {
    const rows = DOCUMENT_WORDING_MANIFEST.filter((r) => r.language === "es");
    expect(rows).toHaveLength(KINDS.length);
    expect(DOCUMENT_WORDING_MANIFEST).toHaveLength(KINDS.length * 2);
    for (const row of DOCUMENT_WORDING_MANIFEST.filter((r) => r.language === "en")) {
      expect(row.source.startsWith("docs/reference/legal/drafts/"), row.source).toBe(true);
    }
    for (const row of rows) {
      expect(row.version).toBe(1);
      expect(row.approvedOn).toBeNull();
      expect(row.translatedOn).toBe("2026-12-10");
      expect(existsSync(row.source), row.source).toBe(true);
      expect(row.source.startsWith("packages/domain/src/document-templates/es/"), row.source).toBe(true);
      expect(row.source).toBe(`packages/domain/src/document-templates/es/${row.kind}.md`);
      expect(row.fingerprint, row.kind).toBe(sha256(es(row.kind)));
      expect(row.docId).toBe(DOCUMENT_KINDS.find((k) => k.kind === row.kind)?.docId);
      expect(row.fingerprint).not.toBe(wordingFor(row.kind, "en").fingerprint);
    }
  });

  it("wordingFor gives the source, version and fingerprint of a kind in a language", () => {
    for (const kind of KINDS) {
      for (const language of ["en", "es"] as const) {
        const w = wordingFor(kind, language);
        expect(w.version).toBe(1);
        expect(w.fingerprint).toMatch(/^[0-9a-f]{64}$/);
        const folder = language === "en" ? "docs/reference/legal/drafts/" : "packages/domain/src/document-templates/es/";
        expect(w.source.startsWith(folder), `${kind} ${language}: ${w.source}`).toBe(true);
      }
      expect(wordingFor(kind, "es").fingerprint).toBe(sha256(es(kind)));
      expect(wordingFor(kind, "en").fingerprint).toBe(sha256(DOCUMENT_TEMPLATES[kind]));
      expect(availableLanguages(kind)).toEqual(["en", "es"]);
      expect(paperLanguage("es", availableLanguages(kind))).toEqual({ ok: true, language: "es" });
      expect(paperLanguage("en", availableLanguages(kind))).toEqual({ ok: true, language: "en" });
    }
  });

  it("the pending-counsel mark is in the paper's language", () => {
    expect(PENDING_COUNSEL_MARK).toEqual({ en: " (pending counsel)", es: " (pendiente de abogado)" });
  });
});

describe("each Spanish template matches its English twin", () => {
  it("parses: tags in the grammar, blocks closed", () => {
    for (const kind of KINDS) expect(() => parseTemplate(es(kind)), kind).not.toThrow();
  });

  it("holds the same {{...}} tokens in the same order", () => {
    for (const kind of KINDS) expect(tokens(printedEs(kind)), kind).toEqual(tokens(printedEn(kind)));
  });

  it("keeps the form markers in the same order", () => {
    for (const kind of KINDS) expect(formMarkers(es(kind)), kind).toEqual(formMarkers(DOCUMENT_TEMPLATES[kind]));
  });

  it("keeps every marker comment (form, statute's words, printed-document markers), in order, equal to its English twin's, and no other", () => {
    for (const kind of KINDS) {
      const en = comments(DOCUMENT_TEMPLATES[kind]).filter((c) => KEPT_COMMENT.test(c));
      expect(comments(es(kind)), kind).toEqual(en);
      if (es(kind).includes("<!-- FORM BEGINS")) expect(en.length, kind).toBeGreaterThan(0);
    }
  });

  it("every twin that has the pending-counsel footer ends with the Spanish footer; the two crew and message papers have none", () => {
    for (const kind of KINDS) {
      const englishHasFooter = printedEn(kind).trimEnd().endsWith(FOOTER_EN);
      expect(englishHasFooter, kind).toBe(!NO_FOOTER.includes(kind));
      if (englishHasFooter) expect(printedEs(kind).trimEnd().split("\n").at(-1), kind).toBe(FOOTER_ES);
      else expect(printedEs(kind), kind).not.toContain(FOOTER_ES);
    }
  });

  it("{{pending_counsel}} is never inside a form", () => {
    for (const kind of KINDS) {
      if (!es(kind).includes("<!-- FORM BEGINS")) continue;
      expect(stripComments(formOf(kind)), kind).not.toContain("pending_counsel");
    }
  });

  it("'pendiente de abogado' is a field mark or the footer sentence and never typed elsewhere", () => {
    for (const kind of KINDS) {
      const typed = printedEs(kind).replace(/\{\{pending_counsel\}\}/g, "").replaceAll(FOOTER_ES, "");
      expect(typed, kind).not.toMatch(/pendientes? de abogado|pending counsel/i);
    }
  });
});

describe("what a Spanish paper never prints", () => {
  it("holds no $0.00, constant ID, card or bank line, late fee, brand, drafting note or 'doing business as'", () => {
    for (const kind of KINDS) {
      const text = printedEs(kind);
      expect(text.toLowerCase(), kind).not.toContain("$0.00");
      expect(internalFigureHits(JSON.stringify({ text })), kind).toEqual([]);
      expect(text, kind).not.toMatch(/tarjeta de cr[eé]dito|tarjeta de d[eé]bito|n[uú]mero de tarjeta|transferencia bancaria|\bACH\b|n[uú]mero de ruta|recargo por mora|cargo por pago tard[ií]o|finance charge|late fee/i);
      expect(text, kind).not.toMatch(/home\s+depot|menards|lowe'?s|abc\s+supply|\bbeacon\b|\bsrs\b|\bgaf\b|owens\s+corning|certainteed|\biko\b|\batlas\b|malarkey|tamko/i);
      expect(text, kind).not.toMatch(/counsel to confirm|header note/i);
      expect(text, kind).not.toMatch(/doing business as|haciendo negocios como/i);
      expect(text, kind).not.toMatch(/whichever is later|lo que ocurra despu[eé]s/i);
    }
  });

  it("D07 and D08 forms carry the caption and the cancel sentence", () => {
    for (const kind of ["door_to_door_notice", "storm_notice"] as const) {
      const form = stripComments(formOf(kind));
      expect(form, kind).toContain("AVISO DE CANCELACIÓN (NOTICE OF CANCELLATION)");
      expect(form, kind).toContain("POR LA PRESENTE CANCELO ESTA TRANSACCIÓN.");
    }
    const d07 = stripComments(formOf("door_to_door_notice"));
    expect(d07).toContain("AVISO ELECTRÓNICO");
    expect(d07).toContain("TELEGRAMA");
  });
});

describe("the Spanish numbers and deadlines are the law's (A32c)", () => {
  const D07_FORM = ["tres días hábiles", "diez días hábiles", "veinte días", "medianoche"];
  const D08_FORM = ["setenta y dos horas", "diez días hábiles"];
  const BUYER_ES = "USTED, EL COMPRADOR, PUEDE CANCELAR ESTA TRANSACCIÓN";
  const BUYER_EN = "YOU, THE BUYER, MAY CANCEL THIS TRANSACTION";
  const STORM_ES = "Usted puede cancelar este contrato dentro de las setenta y dos horas";
  const STORM_EN = "You may cancel this contract within seventy-two hours after you:";
  const count = (text: string, phrase: string) => text.split(phrase).length - 1;

  it("D07 form: three business days, ten business days, twenty days and midnight", () => {
    const form = norm(formOf("door_to_door_notice"));
    for (const phrase of D07_FORM) expect(form, phrase).toContain(phrase);
    // The English form's own count of each deadline is kept: one sentence each, not just somewhere on the paper.
    const en = norm(formIn(DOCUMENT_TEMPLATES.door_to_door_notice, "door_to_door_notice"));
    expect(count(form, "tres días hábiles")).toBe(count(en, "three business days"));
    expect(count(form, "diez días hábiles")).toBe(count(en, "ten business days"));
    expect(count(form, "veinte días")).toBe(count(en, "twenty days"));
    expect(count(form, "medianoche")).toBe(count(en, "midnight"));
  });

  it("D08 form: seventy-two hours and ten business days; the cover says 72 hours as the English cover does", () => {
    const form = norm(formOf("storm_notice"));
    for (const phrase of D08_FORM) expect(form, phrase).toContain(phrase);
    const en = norm(formIn(DOCUMENT_TEMPLATES.storm_notice, "storm_notice"));
    expect(count(form, "setenta y dos horas")).toBe(count(en, "seventy-two hours"));
    expect(count(form, "diez días hábiles")).toBe(count(en, "ten business days"));
    const coverEn = norm(coverOf(DOCUMENT_TEMPLATES.storm_notice));
    const coverEs = norm(coverOf(es("storm_notice")));
    expect(count(coverEn, "72 hours")).toBeGreaterThan(0);
    expect(count(coverEs, "72 horas")).toBe(count(coverEn, "72 hours"));
    expect(coverEs).toContain("tres días hábiles");
    expect(coverEs).not.toMatch(/\b(48|24|96) horas/);
  });

  it("D07 cover: ten business days and midnight, as the English cover", () => {
    const coverEn = norm(coverOf(DOCUMENT_TEMPLATES.door_to_door_notice));
    const coverEs = norm(coverOf(es("door_to_door_notice")));
    expect(count(coverEs, "diez días hábiles")).toBe(count(coverEn, "ten business days"));
    expect(count(coverEs, "medianoche")).toBe(count(coverEn, "midnight"));
    expect(coverEs).toContain("diez días hábiles");
  });

  it("each guard fails when one word of its number is changed", () => {
    const d07 = norm(formOf("door_to_door_notice"));
    expect(d07.replace("tres días hábiles", "cuatro días hábiles")).not.toContain("tres días hábiles");
    expect(d07.replace("diez días hábiles", "once días hábiles")).not.toContain("diez días hábiles");
    expect(d07.replace("veinte días", "treinta días")).not.toContain("veinte días");
    expect(d07.replace("medianoche", "mediodía")).not.toContain("medianoche");
    const d08 = norm(formOf("storm_notice"));
    expect(d08.replaceAll("setenta y dos horas", "cuarenta y ocho horas")).not.toContain("setenta y dos horas");
    expect(count(d08.replace("setenta y dos horas", "cuarenta y ocho horas"), "setenta y dos horas")).not.toBe(count(d08, "setenta y dos horas"));
  });

  it("the bold buyer statement (SDCL 37-24-5.3(1)) is in Spanish wherever the English twin has it, with its midnight deadline", () => {
    const withEnglish = KINDS.filter((k) => statementLine(DOCUMENT_TEMPLATES[k], k, BUYER_EN));
    expect(withEnglish).toEqual(["agreement", "change_order"]);
    for (const kind of KINDS) {
      const line = statementLine(es(kind), kind, BUYER_ES);
      expect(line !== undefined, `${kind}: Spanish buyer statement`).toBe(withEnglish.includes(kind));
      if (!line) continue;
      expect(line.comment, kind).toContain("statute's words: SDCL 37-24-5.3(1)");
      expect(line.line.endsWith("**"), kind).toBe(true);
      expect(norm(line.line), kind).toContain("antes de la medianoche del tercer día hábil después de la fecha de esta transacción");
      expect(norm(line.line.replace("MEDIANOCHE", "MEDIODÍA")), kind).not.toContain("medianoche del tercer día hábil");
      expect(norm(line.line.replace("TERCER", "CUARTO")), kind).not.toContain("medianoche del tercer día hábil");
    }
  });

  it("the bold storm statement (SDCL 37-24-51) is in Spanish wherever the English twin has it, with its 72 hours", () => {
    const withEnglish = KINDS.filter((k) => statementLine(DOCUMENT_TEMPLATES[k], k, STORM_EN));
    expect(withEnglish).toEqual(["agreement", "insurance_addendum", "change_order"]);
    for (const kind of KINDS) {
      const line = statementLine(es(kind), kind, STORM_ES);
      expect(line !== undefined, `${kind}: Spanish storm statement`).toBe(withEnglish.includes(kind));
      if (!line) continue;
      expect(line.comment, kind).toContain("statute's words: SDCL 37-24-51");
      expect(line.line.endsWith("**"), kind).toBe(true);
      const text = norm(line.line);
      expect(text, kind).toContain("dentro de las setenta y dos horas después de que usted: (a) haya celebrado el contrato; o (b) haya sido notificado");
      expect(text.replace("setenta y dos", "cuarenta y ocho"), kind).not.toContain("dentro de las setenta y dos horas");
    }
  });
});

// A filling built from a template's own field references (as in A32b's test).
const MONEY_NAME = /(^|_)(amount|price|paid|balance|credits|total|due_now)(_|$)|_to_date$/;
const FIXED: Record<string, string> = {
  seller_name: partyLine(DEV_LEGAL_SEED),
  signature_block: signatureBlock(DEV_LEGAL_SEED),
  company_display_name: "DeYoung Contracting",
  document_fingerprint: "f".repeat(64),
  pending_counsel: PENDING_COUNSEL_MARK.es,
  page: "1",
  pages: "1",
};
type Fill = string | boolean | TemplateData[];
function filling(nodes: readonly TemplateNode[], mode: "on" | "off"): TemplateData {
  const data: Record<string, Fill> = {};
  const value = (name: string) =>
    name in FIXED ? (FIXED[name] as string) : MONEY_NAME.test(name) ? (mode === "on" ? printMoney(known(123456n), "sin definir") : printMoney(unknown("synthetic"), "sin definir")) : mode === "on" ? `muestra ${name.replace(/_/g, " ")}` : "";
  const visit = (list: readonly TemplateNode[], into: Record<string, Fill>) => {
    for (const node of list) {
      if (node.type === "field") into[node.name] = value(node.name);
      else if (node.type === "if") {
        if (!(node.name in into)) into[node.name] = mode === "on";
        visit(node.then, into);
        visit(node.otherwise, into);
      } else if (node.type === "each") {
        const item: Record<string, Fill> = {};
        visit(node.body, item);
        into[node.name] = mode === "on" ? [item, item] : [];
        const rest: Record<string, Fill> = {};
        visit(node.body, rest);
        for (const [k, v] of Object.entries(rest)) if (!(k in into)) into[k] = v;
      }
    }
  };
  visit(nodes, data);
  return data;
}

describe("every Spanish template renders from a synthetic filling", () => {
  for (const kind of KINDS) {
    it(`${kind}: no throw, no $0.00, no field or comment left`, () => {
      const nodes = parseTemplate(es(kind));
      expect(templateReferences(nodes).length).toBeGreaterThan(0);
      for (const mode of ["on", "off"] as const) {
        const text = renderTemplate(es(kind), filling(nodes, mode));
        expect(text, `${kind} ${mode}`).not.toContain("$0.00");
        expect(text).not.toMatch(/\{\{|\}\}|<!--/);
        expect(internalFigureHits(JSON.stringify({ text })), `${kind} ${mode}`).toEqual([]);
      }
    });
  }
});

describe("a sale prints in its own language and never the other", () => {
  const render = (kind: TemplateKind, language: "en" | "es") => {
    const source = language === "en" ? DOCUMENT_TEMPLATES[kind] : DOCUMENT_TEMPLATES_ES[kind];
    expect(sha256(source)).toBe(wordingFor(kind, language).fingerprint);
    return renderTemplate(source, filling(parseTemplate(source), "on"));
  };

  it("agreement, door-to-door notice and storm notice", () => {
    const agreement = { en: render("agreement", "en"), es: render("agreement", "es") };
    expect(agreement.en).toContain("# Roofing Agreement");
    expect(agreement.en).not.toMatch(/Contrato de techado|AVISO DE CANCELACI/);
    expect(agreement.es).toContain("# Contrato de techado");
    expect(agreement.es).not.toMatch(/# Roofing Agreement|Lines marked pending counsel/);
    for (const kind of ["door_to_door_notice", "storm_notice"] as const) {
      const en = render(kind, "en");
      const sp = render(kind, "es");
      expect(en, kind).toContain("**NOTICE OF CANCELLATION**");
      expect(en, kind).not.toMatch(/AVISO|CANCELO ESTA/);
      expect(sp, kind).toContain("**AVISO DE CANCELACIÓN (NOTICE OF CANCELLATION)**");
      expect(sp, kind).toContain("POR LA PRESENTE CANCELO ESTA TRANSACCIÓN.");
      expect(sp, kind).not.toContain("I HEREBY CANCEL THIS TRANSACTION");
    }
  });

  it("a missing version is refused and never replaced by the other language", () => {
    expect(paperLanguage("es", ["en"]).ok).toBe(false);
    expect(paperLanguage("en", ["es"]).ok).toBe(false);
  });
});
