import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  DEV_LEGAL_SEED,
  DOCUMENT_KINDS,
  DOCUMENT_TEMPLATES,
  DOCUMENT_WORDING_MANIFEST,
  MEMBER_ROLES,
  NOT_SWITCHED_ON,
  type TemplateData,
  type TemplateKind,
  type TemplateNode,
  blankFingerprint,
  documentFingerprint,
  fingerprintMatches,
  internalFigureHits,
  known,
  mayOpen,
  paperLanguage,
  parseTemplate,
  partyLine,
  printMoney,
  renderTemplate,
  signatureBlock,
  stripComments,
  templateReferences,
  unknown,
} from "../../packages/domain/src";

// A32b: the English wording templates are copies of the approved drafts (docs/reference/legal/drafts/), rendered by one
// pure renderer. These tests guard the copy, the law's own words, the rules every customer paper keeps, and the renderer.

const KINDS = Object.keys(DOCUMENT_TEMPLATES) as TemplateKind[];
const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const statute = (name: string) => readFileSync(`docs/reference/legal/statutes/${name}.txt`, "utf8");
const words = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
const printed = (kind: TemplateKind) => stripComments(DOCUMENT_TEMPLATES[kind]);

/** Equal, or fail with the first place the two differ, so a statute difference can be reported exactly. */
function sameWords(label: string, template: string, law: string) {
  if (template === law) return;
  let i = 0;
  while (i < template.length && i < law.length && template[i] === law[i]) i++;
  throw new Error(`${label}: the template's words differ from the saved statute text at character ${i}.\n  template: ...${template.slice(Math.max(0, i - 60), i + 80)}\n  statute:  ...${law.slice(Math.max(0, i - 60), i + 80)}`);
}

/** The lines of a template's raw source between two marker comments (markers excluded). */
function between(kind: TemplateKind, begin: string, end: string): string {
  const lines = DOCUMENT_TEMPLATES[kind].split("\n");
  const a = lines.findIndex((l) => l.startsWith(begin));
  const b = lines.findIndex((l, i) => i > a && l.startsWith(end));
  expect(a, `${kind}: ${begin}`).toBeGreaterThanOrEqual(0);
  expect(b, `${kind}: ${end}`).toBeGreaterThan(a);
  return lines.slice(a + 1, b).join("\n");
}

/** A bold statute statement: the template line that starts with the words, and the comment line just before it. */
function statementLine(kind: TemplateKind, start: string) {
  const lines = DOCUMENT_TEMPLATES[kind].split("\n");
  const at = lines.findIndex((l) => l.startsWith(`**${start}`));
  expect(at, `${kind}: statement "${start}"`).toBeGreaterThan(0);
  return { line: lines[at] as string, comment: lines[at - 1] as string };
}

const STORM_STATEMENT = "You may cancel this contract within seventy-two hours after you:";
const BUYER_STATEMENT = "YOU, THE BUYER, MAY CANCEL THIS TRANSACTION";

describe("the templates are copies of the drafts (A32b)", () => {
  it("templates:check finds no drift between the drafts and the generated file", () => {
    expect(() => execFileSync("node", ["scripts/document-templates.mjs", "--check"], { stdio: "pipe" })).not.toThrow();
  });

  it("holds the 19 switched-on kinds, each with its wording version and a fingerprint equal to sha256 of the source", () => {
    expect(KINDS).toHaveLength(19);
    expect(DOCUMENT_WORDING_MANIFEST.filter((r) => r.language === "en")).toHaveLength(KINDS.length);
    expect(DOCUMENT_KINDS.map((k) => k.kind).sort()).toEqual([...KINDS].sort());
    for (const row of DOCUMENT_WORDING_MANIFEST.filter((r) => r.language === "en")) {
      expect(row.version).toBe(1);
      expect(row.approvedOn).toBe("2026-11-17");
      expect(row.translatedOn).toBeNull();
      expect(existsSync(row.source), row.source).toBe(true);
      expect(row.fingerprint, row.kind).toBe(sha256(DOCUMENT_TEMPLATES[row.kind]));
      const info = DOCUMENT_KINDS.find((k) => k.kind === row.kind);
      expect(row.docId).toBe(info?.docId);
      expect(row.source.endsWith(`/${info?.file}`)).toBe(true);
    }
  });

  it("builds no template for a kind that is not switched on", () => {
    expect(NOT_SWITCHED_ON.map((n) => n.docId).sort()).toEqual(["D06", "D11", "D12", "D15", "D18", "D22", "D23"]);
    const docIds = DOCUMENT_KINDS.map((k) => k.docId);
    for (const off of ["D12", "D18", "D22", "D23"]) expect(docIds).not.toContain(off);
    expect(KINDS.join(" ")).not.toMatch(/adjust|lien|emergency|subcontract|commencement/);
    const all = KINDS.map((k) => printed(k)).join("\n");
    for (const heading of ["Subcontract Terms for Roofing Crews", "Mechanic's Lien Statement", "Notice of Project Commencement", "Conditional Waiver and Release", "Emergency Work Authorization", "This invoice adjusts invoice", "Written consent for automated marketing calls"]) {
      expect(all, heading).not.toContain(heading);
    }
  });

  it("prints each kind's title", () => {
    // The spoken script, the letter and the reminder messages have no printed heading: their titles are labels.
    const NO_HEADING: readonly TemplateKind[] = ["oral_notice_record", "cancellation_letter", "payment_reminder"];
    for (const info of DOCUMENT_KINDS) {
      if (!NO_HEADING.includes(info.kind)) expect(printed(info.kind).toLowerCase(), info.kind).toContain(info.title.toLowerCase());
    }
  });

  it("parses every template: tags in the grammar, blocks closed", () => {
    for (const kind of KINDS) expect(() => parseTemplate(DOCUMENT_TEMPLATES[kind]), kind).not.toThrow();
  });
});

describe("the law's own words equal the saved statute text (1.4e, rule 3)", () => {
  const FORM_545 = (() => {
    const text = statute("sdcl-37-24-5.4");
    const from = text.indexOf("NOTICE OF CANCELLATION\n(enter date of transaction)");
    const endLabel = "(Buyer's signature)";
    return words(text.slice(from, text.indexOf(endLabel, from) + endLabel.length));
  })();
  const FORM_5151 = (() => {
    const text = statute("sdcl-37-24-51");
    const from = text.indexOf('"NOTICE OF CANCELLATION\nYou may cancel this contract for any reason') + 1;
    const endLabel = "(Insured's signature)";
    return words(text.slice(from, text.indexOf(endLabel, from) + endLabel.length));
  })();
  const STORM_STATUTE = (() => {
    const text = statute("sdcl-37-24-51");
    const from = text.indexOf(`"${STORM_STATEMENT}`) + 1;
    const end = 'explanation of this right."';
    return words(text.slice(from, text.indexOf(end, from) + end.length - 1));
  })();
  const BUYER_STATUTE = (() => {
    const text = statute("sdcl-37-24-5.3");
    const from = text.indexOf(`"${BUYER_STATEMENT}`) + 1;
    const end = 'EXPLANATION OF THIS RIGHT."';
    return words(text.slice(from, text.indexOf(end, from) + end.length - 1));
  })();

  it("reads the four saved statute texts", () => {
    expect(FORM_545.startsWith("NOTICE OF CANCELLATION (enter date of transaction) (Date) YOU MAY CANCEL")).toBe(true);
    expect(FORM_5151.startsWith("NOTICE OF CANCELLATION You may cancel this contract for any reason")).toBe(true);
    expect(STORM_STATUTE.endsWith("explanation of this right.")).toBe(true);
    expect(BUYER_STATUTE.endsWith("EXPLANATION OF THIS RIGHT.")).toBe(true);
    expect(existsSync("docs/reference/legal/statutes/cfr-16-429.1.txt")).toBe(true);
  });

  it("the two allowed D07 differences and the buyer statement are the federal rule's own words (16 CFR 429.1)", () => {
    const federal = words(statute("cfr-16-429.1")).toLowerCase();
    // 429.1(b): "at your residence" and "or send a telegram"; 429.1(a): the buyer statement, in mixed case.
    expect(federal).toContain("make available to the seller at your residence, in substantially as good condition");
    expect(federal).toContain("or any other written notice, or send a telegram, to [name of seller]");
    expect(federal).toContain(BUYER_STATUTE.toLowerCase());
    expect(federal).not.toContain("at you residence");
  });

  it("D07 form equals SDCL 37-24-5.4(1) apart from exactly two named differences", () => {
    // The two allowed differences (1.4e, rule 3): the federal rule's "YOUR RESIDENCE" for the State's misprint, and the
    // federal words "OR SEND A TELEGRAM". Nothing else may differ.
    const ALLOWED: readonly (readonly [string, string])[] = [
      ["AT YOU RESIDENCE,", "AT YOUR RESIDENCE,"],
      ["OR SEND AN ELECTRONIC NOTICE, TO (Name of seller)", "OR SEND AN ELECTRONIC NOTICE, OR SEND A TELEGRAM, TO (Name of seller)"],
    ];
    const form = stripComments(between("door_to_door_notice", "<!-- FORM BEGINS", "<!-- FORM ENDS"))
      .replaceAll("{{transaction_date}}", "(enter date of transaction)")
      .replaceAll("{{seller_name}}", "(Name of seller)")
      .replaceAll("{{seller_address}}", "(address of seller's place of business)")
      .replaceAll("{{cancel_by_date}}", "__________");
    expect(form, "an unfilled field is left in the form").not.toContain("{{");
    let law = FORM_545;
    for (const [state, template] of ALLOWED) {
      expect(law, `the saved State text no longer holds "${state}"`).toContain(state);
      law = law.replace(state, template);
    }
    sameWords("D07 form vs SDCL 37-24-5.4(1)", words(form), law);
  });

  it("D08 form equals the SDCL 37-24-51(2) form with no difference", () => {
    const form = stripComments(between("storm_notice", "<!-- FORM BEGINS", "<!-- FORM ENDS"))
      .replaceAll("{{seller_name}}", "(name of contractor)")
      .replaceAll("{{seller_address}}", "(address of contractor's place of business)");
    expect(form).not.toContain("{{");
    sameWords("D08 form vs SDCL 37-24-51(2)", words(form), FORM_5151);
  });

  it("the bold signature statement on D02 and D05 equals SDCL 37-24-5.3(1)", () => {
    for (const kind of ["agreement", "change_order"] as const) {
      const { line, comment } = statementLine(kind, BUYER_STATEMENT);
      expect(comment).toContain("statute's words: SDCL 37-24-5.3(1)");
      sameWords(`${kind} signature statement vs SDCL 37-24-5.3(1)`, words(line), BUYER_STATUTE);
    }
  });

  it("the bold storm statement on D02, D03 and D05 equals SDCL 37-24-51(1)", () => {
    for (const kind of ["agreement", "insurance_addendum", "change_order"] as const) {
      const { line, comment } = statementLine(kind, STORM_STATEMENT);
      expect(comment).toContain("statute's words: SDCL 37-24-51");
      sameWords(`${kind} storm statement vs SDCL 37-24-51(1)`, words(line), STORM_STATUTE);
    }
  });

  it("pins where a template carries a statute's-words comment, so a new block cannot appear unchecked", () => {
    const withBlocks = KINDS.filter((k) => /statute's words/i.test(DOCUMENT_TEMPLATES[k]));
    expect(withBlocks.sort()).toEqual(["agreement", "change_order", "door_to_door_notice", "insurance_addendum", "storm_notice", "warranty"]);
    // The blocks compared above: D02 two, D03 one, D05 two, D07 the form, D08 the form.
    expect((DOCUMENT_TEMPLATES.agreement.match(/^\*\*(YOU, THE BUYER|You may cancel this contract within seventy-two)/gm) ?? []).length).toBe(2);
    expect((DOCUMENT_TEMPLATES.change_order.match(/^\*\*(YOU, THE BUYER|You may cancel this contract within seventy-two)/gm) ?? []).length).toBe(2);
    expect((DOCUMENT_TEMPLATES.insurance_addendum.match(/^\*\*(YOU, THE BUYER|You may cancel this contract within seventy-two)/gm) ?? []).length).toBe(1);
  });

  it("the warranty's three 16 CFR 701.3(a)(7), (a)(8), (a)(9) sentences are found verbatim in the saved rule text", () => {
    const rule = words(statute("cfr-16-701.3"));
    const printedWarranty = words(printed("warranty"));
    const SENTENCES = [
      "Some States do not allow limitations on how long an implied warranty lasts, so the above limitation may not apply to you.",
      "Some States do not allow the exclusion or limitation of incidental or consequential damages, so the above limitation or exclusion may not apply to you.",
      "This warranty gives you specific legal rights, and you may also have other rights which vary from State to State.",
    ];
    for (const sentence of SENTENCES) {
      // as the template prints it (bold markers dropped, whitespace collapsed) ...
      expect(printedWarranty, `the warranty template no longer prints: ${sentence}`).toContain(sentence);
      // ... and as the rule has it
      expect(rule, `not in the saved 16 CFR 701.3 text: ${sentence}`).toContain(sentence);
      // non-vacuous: a one-word change is not found
      const mutated = sentence.replace(/\b(allow|legal)\b/, "XX");
      expect(mutated).not.toBe(sentence);
      expect(rule).not.toContain(mutated);
    }
  });

  it("no pending-counsel mark sits inside a statute's words or a form", () => {
    const blocks = [
      between("door_to_door_notice", "<!-- FORM BEGINS", "<!-- FORM ENDS"),
      between("storm_notice", "<!-- FORM BEGINS", "<!-- FORM ENDS"),
      ...(["agreement", "change_order"] as const).map((k) => statementLine(k, BUYER_STATEMENT).line),
      ...(["agreement", "insurance_addendum", "change_order"] as const).map((k) => statementLine(k, STORM_STATEMENT).line),
    ];
    for (const block of blocks) expect(stripComments(block)).not.toMatch(/pending[_ ]counsel/);
  });
});

/** The printed text of a template with the law's own words taken out, and each field replaced by a plain marker. */
function nonStatuteText(kind: TemplateKind): string {
  let text: string = DOCUMENT_TEMPLATES[kind];
  if (kind === "door_to_door_notice" || kind === "storm_notice") {
    text = text.replace(/<!-- FORM BEGINS[\s\S]*?<!-- FORM ENDS\. -->/, "");
  }
  text = text
    .split("\n")
    .filter((l) => !l.startsWith(`**${STORM_STATEMENT}`) && !l.startsWith(`**${BUYER_STATEMENT}`))
    .join("\n");
  return stripComments(text).replace(/\{\{[^{}]*\}\}/g, "FIELD");
}
const sentences = (text: string) => text.split(/(?<=[.!?:])\s+|\n+/).map((s) => s.trim()).filter(Boolean);

describe("rules every customer paper keeps", () => {
  it("prints the United States spelling outside the law's own words", () => {
    for (const kind of KINDS) expect(nonStatuteText(kind), kind).not.toMatch(/\b(licence|licences|colour|colours|honour|honours|honoured|programme|programmes|neighbour|neighbours|cancelled|cancelling)\b/i);
  });

  it("holds no 'doing business as', no 'whichever is later', no confession of judgment", () => {
    for (const kind of KINDS) {
      const text = printed(kind);
      expect(text, kind).not.toMatch(/doing business as|\bd\/b\/a\b/i);
      expect(text, kind).not.toMatch(/whichever is later/i);
      expect(text, kind).not.toMatch(/confess(ion)?\s+(of\s+)?judg?ment|cognovit/i);
    }
  });

  it("holds no waiver of a cancellation right", () => {
    for (const kind of KINDS) {
      for (const s of sentences(nonStatuteText(kind).replace(/lien waivers?/gi, "LIENPAPER"))) {
        const waives = /\b(waive|waives|waived|waiver|give up|gives up|forfeit|forfeits|surrender|relinquish)\b/i.test(s) || /agree(s)? not to cancel/i.test(s);
        expect(waives && /\bcancel/i.test(s), `${kind}: ${s}`).toBe(false);
      }
    }
  });

  it("holds no card or bank payment line, no late fee, no store or brand name", () => {
    for (const kind of KINDS) {
      const text = printed(kind);
      expect(text, kind).not.toMatch(/credit card|debit card|payment card|card number|bank transfer|routing number/i);
      expect(text, kind).not.toMatch(/\bACH\b|\bwire\b/i);
      expect(text, kind).not.toMatch(/late fees?|late charge|interest charge|finance charge/i);
      expect(text, kind).not.toMatch(/home\s+depot|menards|lowe'?s|abc\s+supply|\bbeacon\b|\bsrs\b|\bgaf\b|owens\s+corning|certainteed|\biko\b|\batlas\b|malarkey|tamko/i);
    }
  });

  it("no printed text carries a drafting note", () => {
    for (const kind of KINDS) expect(printed(kind), kind).not.toMatch(/counsel to confirm|header note|drafting note|outline section/i);
  });

  it("D11 prints the pending-counsel mark where the draft had its counsel note", () => {
    expect(printed("contact_consent")).toContain("not only a spoken yes{{pending_counsel}}.");
  });

  it("every sentence that names the deductible is a negative one", () => {
    let seen = 0;
    for (const kind of KINDS) {
      for (const line of nonStatuteText(kind).split("\n")) {
        if (!/deductible/i.test(line) || line.startsWith("#")) continue; // a heading names the topic and promises nothing
        for (const s of sentences(line)) {
        if (!/deductible/i.test(s)) continue;
        seen++;
        const heading = /:\s*(FIELD)?$/.test(s);
        const negative = /\b(not|never|no|nobody|void)\b/i.test(s) || /\bpay your own deductible\b/i.test(s);
        expect(heading || negative, `${kind}: ${s}`).toBe(true);
        }
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  // The work order is a crew paper and the reminders are messages: their drafts carry no two-line footer (found 2026-12-10).
  const NO_FOOTER: readonly TemplateKind[] = ["work_order", "payment_reminder"];

  it("every template ends with the footer and its pending-counsel sentence; the two exceptions are exactly those two drafts", () => {
    const sentence = "Lines marked pending counsel have not been reviewed by a lawyer yet.";
    for (const kind of KINDS) {
      const lines = printed(kind).trimEnd().split("\n");
      if (NO_FOOTER.includes(kind)) {
        expect(printed(kind), kind).not.toContain(sentence);
        continue;
      }
      expect(lines.at(-1), kind).toBe(sentence);
      const first = lines.at(-2) ?? "";
      expect(first, kind).toContain("{{company_display_name}}");
      expect(first, kind).toContain("Fingerprint {{document_fingerprint}}");
      expect(first, kind).toContain("{{pending_counsel}} · Page {{page}} of {{pages}}");
    }
  });

  it("'pending counsel' is a field mark or the footer sentence and never typed elsewhere", () => {
    for (const kind of KINDS) {
      const typed = printed(kind).replace(/\{\{pending_counsel\}\}/g, "").replaceAll("Lines marked pending counsel have not been reviewed by a lawyer yet.", "");
      expect(typed, kind).not.toMatch(/pending counsel/i);
    }
  });
});

// A filling built from a template's own field references. "on" sets every flag and fills every list; "off" clears them
// and makes every amount unknown.
const MONEY_NAME = /(^|_)(amount|price|paid|balance|credits|total|due_now)(_|$)|_to_date$/;
const FIXED: Record<string, string> = {
  seller_name: partyLine(DEV_LEGAL_SEED),
  signature_block: signatureBlock(DEV_LEGAL_SEED),
  company_display_name: "DeYoung Contracting",
  document_fingerprint: "f".repeat(64),
  pending_counsel: " (pending counsel)",
  page: "1",
  pages: "1",
};
function filling(nodes: readonly TemplateNode[], mode: "on" | "off"): TemplateData {
  const data: Record<string, string | boolean | TemplateData[]> = {};
  const value = (name: string) =>
    name in FIXED ? (FIXED[name] as string) : MONEY_NAME.test(name) ? (mode === "on" ? printMoney(known(123456n), "not set") : printMoney(unknown("synthetic"), "not set")) : mode === "on" ? `sample ${name.replace(/_/g, " ")}` : "";
  const visit = (list: readonly TemplateNode[], into: Record<string, string | boolean | TemplateData[]>) => {
    for (const node of list) {
      if (node.type === "field") into[node.name] = value(node.name);
      else if (node.type === "if") {
        if (!(node.name in into)) into[node.name] = mode === "on";
        visit(node.then, into);
        visit(node.otherwise, into);
      } else if (node.type === "each") {
        const item: Record<string, string | boolean | TemplateData[]> = {};
        visit(node.body, item);
        into[node.name] = mode === "on" ? [item, item] : [];
        // a name the item does not hold is read from the parent
        const rest: Record<string, string | boolean | TemplateData[]> = {};
        visit(node.body, rest);
        for (const [k, v] of Object.entries(rest)) if (!(k in into)) into[k] = v;
      }
    }
  };
  visit(nodes, data);
  return data;
}

describe("every template renders from a synthetic filling", () => {
  it("prints the party line and the signature from the company's legal settings", () => {
    expect(partyLine(DEV_LEGAL_SEED)).toBe("DeYoung Contracting LLC");
    expect(signatureBlock(DEV_LEGAL_SEED)).toBe("DeYoung Contracting LLC, by Carson DeYoung, Member");
  });

  for (const kind of KINDS) {
    it(`${kind}: no $0.00, no constant ID, no internal key, no 'simulated', no 'doing business as', no field left`, () => {
      const nodes = parseTemplate(DOCUMENT_TEMPLATES[kind]);
      const refs = templateReferences(nodes);
      for (const mode of ["on", "off"] as const) {
        const text = renderTemplate(DOCUMENT_TEMPLATES[kind], filling(nodes, mode));
        expect(text, `${kind} ${mode}`).not.toContain("$0.00");
        expect(text).not.toMatch(/\{\{|\}\}|<!--/);
        expect(text).not.toMatch(/doing business as/i);
        expect(internalFigureHits(JSON.stringify({ text })), `${kind} ${mode}`).toEqual([]);
        if (refs.some((r) => r.name === "seller_name")) expect(text).toContain("DeYoung Contracting LLC");
        if (mode === "off" && refs.some((r) => MONEY_NAME.test(r.name) && r.kind === "value")) expect(text).toContain("not set");
      }
    });

    it(`${kind}: its fingerprint can be rebuilt from the stored text`, () => {
      const nodes = parseTemplate(DOCUMENT_TEMPLATES[kind]);
      const data = filling(nodes, "on");
      if (!templateReferences(nodes).some((r) => r.name === "document_fingerprint")) {
        // the reminder messages carry no fingerprint line (their draft has none)
        expect(kind).toBe("payment_reminder");
        return;
      }
      const made = documentFingerprint((fp) => renderTemplate(DOCUMENT_TEMPLATES[kind], { ...data, document_fingerprint: fp }), sha256);
      expect(made.fingerprint).toMatch(/^[0-9a-f]{64}$/);
      expect(made.text).toContain(made.fingerprint);
      expect(fingerprintMatches(made.text, made.fingerprint, sha256)).toBe(true);
    });
  }
});

describe("the renderer", () => {
  it("a comment never takes printed words with it", () => {
    expect(stripComments("<!-- a --> kept <!-- b -->\nnext")).toBe(" kept\nnext");
    expect(stripComments("<!-- a -->\n<!-- b -->\nnext")).toBe("next");
    for (const kind of KINDS) {
      const plain = DOCUMENT_TEMPLATES[kind].replace(/<!--[\s\S]*?-->/g, "");
      expect(words(stripComments(DOCUMENT_TEMPLATES[kind])), kind).toBe(words(plain));
    }
  });

  it("strips comments, fills fields, and throws on a missing field with its name", () => {
    expect(renderTemplate("Hello {{name}}. <!-- a {{note}} -->\n<!-- whole line -->\nBye", { name: "Pat" })).toBe("Hello Pat.\nBye");
    expect(() => renderTemplate("Hello {{name}} {{phone}}", { name: "Pat" })).toThrow(/phone/);
    expect(() => renderTemplate("{{#if tender}}x{{/if}}", {})).toThrow(/tender/);
    expect(() => renderTemplate("{{#each rows}}x{{/each}}", {})).toThrow(/rows/);
  });

  it("branches with if and else, on text, numbers, flags and lists", () => {
    const t = "{{#if a}}yes{{else}}no{{/if}}";
    expect(renderTemplate(t, { a: true })).toBe("yes");
    expect(renderTemplate(t, { a: "text" })).toBe("yes");
    expect(renderTemplate(t, { a: "" })).toBe("no");
    expect(renderTemplate(t, { a: false })).toBe("no");
    expect(renderTemplate(t, { a: 0 })).toBe("no");
    expect(renderTemplate(t, { a: [] })).toBe("no");
    expect(renderTemplate(t, { a: [{}] })).toBe("yes");
  });

  it("repeats each body per item, reading the item first and then the parent", () => {
    const t = "{{#each rows}}{{name}} of {{company}};{{/each}}";
    expect(renderTemplate(t, { company: "Acme", rows: [{ name: "A" }, { name: "B", company: "Own" }] })).toBe("A of Acme;B of Own;");
  });

  it("nests blocks, and a line holding only a block tag leaves no blank line", () => {
    const t = "Start\n{{#each rows}}\n{{#if show}}\nrow {{n}}\n{{else}}\nhidden\n{{/if}}\n{{/each}}\nEnd\n";
    expect(renderTemplate(t, { rows: [{ n: "1", show: true }, { n: "2", show: false }] })).toBe("Start\nrow 1\nhidden\nEnd\n");
    expect(renderTemplate("{{#each a}}{{#each b}}{{x}}{{/each}}|{{/each}}", { a: [{ b: [{ x: "1" }, { x: "2" }] }, { b: [{ x: "3" }] }] })).toBe("12|3|");
  });

  it("refuses a broken template", () => {
    expect(() => parseTemplate("{{#if a}}open")).toThrow();
    expect(() => parseTemplate("{{/if}}")).toThrow();
    expect(() => parseTemplate("{{Bad Name}}")).toThrow();
    expect(() => renderTemplate("{{rows}}", { rows: [] })).toThrow(/rows/);
  });

  it("lists the fields a template reads", () => {
    const refs = templateReferences(parseTemplate("{{a}}{{#if b}}{{c}}{{/if}}{{#each d}}{{e}}{{/each}}"));
    expect(refs.map((r) => `${r.name}:${r.kind}:${r.inList ?? "-"}`)).toEqual(["a:value:-", "b:flag:-", "c:value:-", "d:list:-", "e:value:d"]);
  });

  it("prints an unknown amount as plain words, never $0.00", () => {
    expect(printMoney(unknown("no price"), "not set")).toBe("not set");
    expect(() => printMoney(unknown("no price"), "$0.00")).toThrow();
    expect(() => printMoney(unknown("no price"), "")).toThrow();
    for (const zero of ["0", "0.00", "$0", "$0.00", "$ 0.00 owed", "0.00 due"]) expect(() => printMoney(unknown("no price"), zero), zero).toThrow();
    for (const word of ["not set", "unknown", "10 days", "$0.50"]) expect(printMoney(unknown("no price"), word)).toBe(word);
    expect(printMoney(known(925000n), "not set")).toBe("$9,250.00");
    expect(printMoney(known(5), "not set")).toBe("$0.05");
    expect(printMoney(known(-12345), "not set")).toBe("-$123.45");
  });

  it("makes a fingerprint that the stored text gives back by blanking it", () => {
    const source = "Total {{total}}\nFingerprint {{document_fingerprint}} end\n";
    const render = (fp: string) => renderTemplate(source, { total: "$1.00", document_fingerprint: fp });
    const made = documentFingerprint(render, sha256);
    expect(made.fingerprint).toBe(sha256(render("").normalize("NFC")));
    expect(made.text).toBe(render(made.fingerprint));
    expect(blankFingerprint(made.text, made.fingerprint)).toBe(render(""));
    expect(fingerprintMatches(made.text, made.fingerprint, sha256)).toBe(true);
    expect(fingerprintMatches(made.text.replace("$1.00", "$2.00"), made.fingerprint, sha256)).toBe(false);
    // the hash is taken over NFC text
    const accented = documentFingerprint((fp) => `café ${fp}`, sha256);
    expect(accented.fingerprint).toBe(sha256("café "));
  });
});

describe("who opens what, and in which language", () => {
  it("the General contractor opens the pick list, work order, inspection report, certificate and warranty only", () => {
    for (const kind of ["pick_list", "work_order", "inspection_report", "certificate", "warranty"] as const) expect(mayOpen("general_contractor", kind), kind).toBe(true);
    for (const kind of ["quote", "agreement", "change_order", "invoice", "receipt", "credit_memo"] as const) expect(mayOpen("general_contractor", kind), kind).toBe(false);
    for (const kind of KINDS) {
      if (!["work_order", "certificate", "warranty"].includes(kind)) expect(mayOpen("general_contractor", kind), kind).toBe(false);
    }
  });

  // Open item: what the Owner or an Admin, the Project manager, Sales and Crew open is decided by A32's role filter, not here.
  it("every role has an answer for every kind", () => {
    for (const role of MEMBER_ROLES) for (const kind of KINDS) expect(typeof mayOpen(role, kind)).toBe("boolean");
  });

  it("a paper prints in the sale's language and never falls back to the other", () => {
    expect(paperLanguage("en", ["en", "es"])).toEqual({ ok: true, language: "en" });
    expect(paperLanguage("es", ["en", "es"])).toEqual({ ok: true, language: "es" });
    const spanishSaleEnglishOnly = paperLanguage("es", ["en"]);
    expect(spanishSaleEnglishOnly.ok).toBe(false);
    if (!spanishSaleEnglishOnly.ok) expect(spanishSaleEnglishOnly.reason).toMatch(/Spanish/);
    const englishSaleSpanishOnly = paperLanguage("en", ["es"]);
    expect(englishSaleSpanishOnly.ok).toBe(false);
    expect(paperLanguage("en", []).ok).toBe(false);
  });
});
