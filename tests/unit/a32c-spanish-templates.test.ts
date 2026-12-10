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
const NO_FOOTER: readonly TemplateKind[] = ["work_order", "payment_reminder"];
const FOOTER_ES = "Las líneas marcadas como pendientes de abogado aún no han sido revisadas por un abogado.";
const FOOTER_EN = "Lines marked pending counsel have not been reviewed by a lawyer yet.";

function formOf(kind: TemplateKind): string {
  const lines = es(kind).split("\n");
  const a = lines.findIndex((l) => l.startsWith("<!-- FORM BEGINS"));
  const b = lines.findIndex((l, i) => i > a && l.startsWith("<!-- FORM ENDS"));
  expect(a, `${kind}: FORM BEGINS`).toBeGreaterThanOrEqual(0);
  expect(b, `${kind}: FORM ENDS`).toBeGreaterThan(a);
  return lines.slice(a + 1, b).join("\n");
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
    for (const row of rows) {
      expect(row.version).toBe(1);
      expect(row.approvedOn).toBe("2026-12-10");
      expect(existsSync(row.source), row.source).toBe(true);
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
        expect(w.source.endsWith(`${kind}.md`) || w.source.includes("docs/reference/legal/drafts/")).toBe(true);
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
