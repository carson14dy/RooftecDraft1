// Copies each switched-on customer document's printed section out of docs/reference/legal/drafts/<file>.md,
// word for word (HTML comments kept), into packages/domain/src/document-templates.generated.ts (A32b, plan 1.4e).
// The drafts are read, never edited. Parts that are not switched on are listed below with their reason and are
// proved to be left out of the output.
//
//   node scripts/document-templates.mjs --write   regenerate the TypeScript file
//   node scripts/document-templates.mjs --check   exit 1 when it is stale or a draft's markers moved
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const DRAFTS = "docs/reference/legal/drafts";
const OUT = "packages/domain/src/document-templates.generated.ts";
const APPROVED_ON = "2026-11-17";
// A32c: the hand-written Spanish wording, one file per kind. Translation date, practice mode, pending counsel.
const ES_DIR = "packages/domain/src/document-templates/es";
// A Spanish version is a translation, not an approved wording: it records the day it was written and carries no approval
// date until counsel or Carson approves it (A32c, 2026-12-10).
const ES_TRANSLATED_ON = "2026-12-10";

// Markers are exact line starts and each must match exactly once (inside its "after" window, when one is given).
// A segment runs from "from" to "to" (both lines included), "toBefore" (that line excluded) or the end of the file.
// A cut removes lines from "from" to "to" (included) or "toBefore" (excluded), or just the "from" line.
// "leftOut" names a marker that must exist in the draft and must not reach the template.
// "substitutions" are named, listed changes to printed text: "from" must appear exactly once in the extracted text
// (else the script exits 1) and is replaced by "to"; "reason" says why. Nothing else is changed from the draft.
const BEGIN = "<!-- BEGIN PRINTED DOCUMENT";
const END = "<!-- END PRINTED DOCUMENT";
const whole = (file, kind, docId) => ({ kind, docId, file, segments: [{ from: BEGIN, to: END }] });
const MANIFEST = [
  whole("roof-replacement-quote.md", "quote", "D01"),
  whole("roofing-agreement.md", "agreement", "D02"),
  whole("insurance-funded-job-addendum.md", "insurance_addendum", "D03"),
  whole("material-and-colour-selection-sheet.md", "selection_sheet", "D04"),
  whole("change-order.md", "change_order", "D05"),
  {
    kind: "work_order",
    docId: "D06",
    file: "crew-work-order-and-subcontract-terms.md",
    segments: [{ from: `${BEGIN}: PART 1, WORK ORDER -->`, to: `${END}: PART 1 -->` }],
    leftOut: [{ marker: `${BEGIN}: PART 2, SUBCONTRACT TERMS -->`, reason: "D06 part 2, the subcontract terms, is not switched on (plan A32)" }],
  },
  { kind: "door_to_door_notice", docId: "D07", file: "notice-of-cancellation-door-to-door.md", segments: [{ from: "<!-- Printed document starts here.", to: "EOF" }] },
  { kind: "storm_notice", docId: "D08", file: "notice-of-cancellation-storm-damage.md", segments: [{ from: "<!-- Printed document starts here.", to: "EOF" }] },
  { kind: "oral_notice_record", docId: "D09", file: "oral-notice-script-and-record.md", segments: [{ from: "<!-- Printed document starts here.", to: "EOF" }] },
  { kind: "electronic_consent", docId: "D10", file: "electronic-records-consent.md", segments: [{ from: "<!-- Printed document starts here.", to: "EOF" }] },
  {
    kind: "contact_consent",
    docId: "D11",
    file: "contact-consent-record.md",
    segments: [{ from: "<!-- Printed document starts here.", to: "EOF" }],
    cuts: [{ from: "## Part 3. Written consent for automated marketing calls and texts", toBefore: "<!-- Footer, regular type. -->" }],
    leftOut: [{ marker: "## Part 3. Written consent for automated marketing calls and texts", reason: "the app-sent part of the contact consent is not switched on (question 42)" }],
    substitutions: [
      {
        from: " (counsel to confirm, header note, item 6)",
        to: "{{pending_counsel}}",
        reason: "a drafting note must not print on a customer paper; the clause awaits counsel, which the drafts mark with {{pending_counsel}} (its value starts with a space, as in the footer line)",
      },
    ],
  },
  { kind: "execution_record", docId: "D13", file: "execution-record.md", segments: [{ from: "<!-- Printed record starts here.", to: "EOF" }] },
  {
    kind: "cancellation_letter",
    docId: "D14",
    file: "cancellation-acknowledgment-and-refund-notice.md",
    segments: [{ from: "<!-- Printed letter starts here.", to: "EOF" }],
    cuts: [{ from: "<!-- Part 2. The office record.", toBefore: "<!-- Footer, regular type" }],
    leftOut: [{ marker: "## Part 2. Office record (does not go to the customer)", reason: "the office record never prints on the customer's letter" }],
  },
  {
    kind: "invoice",
    docId: "D15",
    file: "invoice.md",
    segments: [{ from: BEGIN, to: END }],
    cuts: [
      { from: "{{#if adjustment}}", to: "{{else}}" },
      { from: "{{/if}}", after: "This invoice is for the {{installment_name}}" },
    ],
    leftOut: [{ marker: "This invoice adjusts invoice {{adjusts_invoice_number}}", reason: "the adjustment invoice is not switched on (question 49)" }],
  },
  whole("receipt.md", "receipt", "D16"),
  { kind: "credit_memo", docId: "D17", file: "credit-memo-and-refund-record.md", segments: [{ from: `${BEGIN}, PART A`, to: `${END}, PART B` }] },
  whole("certificate-of-completion-and-punch-list.md", "certificate", "D19"),
  { kind: "warranty", docId: "D20", file: "workmanship-warranty.md", segments: [{ from: BEGIN, to: END }] },
  { kind: "payment_reminder", docId: "D21", file: "payment-reminder-drafts.md", segments: [{ from: "<!-- BEGIN DRAFT 1.", to: "<!-- END TEXT MESSAGE VERSIONS -->" }] },
];
const TAG = /^(#if [a-z][a-z0-9_]*|else|\/if|#each [a-z][a-z0-9_]*|\/each|[a-z][a-z0-9_]*)$/;

function fail(message) {
  console.error(`templates: ${message}`);
  process.exit(1);
}

function locate(lines, marker, file, after = null) {
  let start = 0;
  if (after) start = locate(lines, after, file) + 1;
  const hits = [];
  for (let i = start; i < lines.length; i++) if (lines[i].startsWith(marker)) hits.push(i);
  if (after && hits.length >= 1) return hits[0]; // after a named anchor the next match is meant
  if (hits.length !== 1) fail(`${file}: marker ${JSON.stringify(marker)} matches ${hits.length} lines${after ? ` after ${JSON.stringify(after)}` : ""}, not exactly 1`);
  return hits[0];
}

function locateFrom(lines, marker, file, begin) {
  for (let i = begin; i < lines.length; i++) if (lines[i].startsWith(marker)) return i;
  return fail(`${file}: end marker ${JSON.stringify(marker)} not found after line ${begin + 1}`);
}

function extract(entry) {
  const path = `${DRAFTS}/${entry.file}`;
  if (!existsSync(path)) fail(`${path} is missing`);
  const lines = readFileSync(path, "utf8").split("\n");
  const removed = new Set();
  for (const cut of entry.cuts ?? []) {
    const from = locate(lines, cut.from, entry.file, cut.after ?? null);
    const to = cut.to ? locateFrom(lines, cut.to, entry.file, from) : cut.toBefore ? locateFrom(lines, cut.toBefore, entry.file, from) - 1 : from;
    for (let i = from; i <= to; i++) removed.add(i);
  }
  const kept = [];
  for (const seg of entry.segments) {
    const from = locate(lines, seg.from, entry.file);
    const to = seg.to === "EOF" ? lines.length - 1 : locateFrom(lines, seg.to, entry.file, from);
    for (let i = from; i <= to; i++) if (!removed.has(i)) kept.push(lines[i]);
  }
  let text = `${kept.join("\n").replace(/\s+$/, "")}\n`;
  for (const sub of entry.substitutions ?? []) {
    const count = text.split(sub.from).length - 1;
    if (count !== 1) fail(`${entry.file}: substitution source ${JSON.stringify(sub.from)} (${sub.reason}) found ${count} times in the printed text, not exactly 1`);
    text = text.replace(sub.from, () => sub.to);
  }
  for (const out of entry.leftOut ?? []) {
    locate(lines, out.marker, entry.file); // the left-out part is still in the draft ...
    if (text.includes(out.marker)) fail(`${entry.file}: left-out part "${out.marker}" reached the template`); // ... and not in the template
  }
  checkTags(text, entry.file);
  return text;
}

/** Every tag must be in the grammar and the blocks must nest. Comments are dropped first: they quote tags in prose. */
function checkTags(text, file) {
  const printed = text.replace(/<!--[\s\S]*?-->/g, "");
  const stack = [];
  for (const [, body] of printed.matchAll(/\{\{([^{}]*)\}\}/g)) {
    if (!TAG.test(body)) fail(`${file}: tag {{${body}}} is outside the template grammar`);
    if (body.startsWith("#")) stack.push(body.startsWith("#if") ? "if" : "each");
    else if (body === "/if" || body === "/each") {
      const open = stack.pop();
      if (open !== body.slice(1)) fail(`${file}: {{${body}}} closes ${open ?? "nothing"}`);
    } else if (body === "else" && stack[stack.length - 1] !== "if") fail(`${file}: {{else}} outside an if`);
  }
  if (stack.length) fail(`${file}: ${stack.length} block(s) never closed`);
  if (/\{\{|\}\}/.test(printed.replace(/\{\{[^{}]*\}\}/g, ""))) fail(`${file}: a stray brace pair is in the printed text`);
}

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");

/** The Spanish files: exactly one per kind, none missing, none extra; each read as it is and its tags checked. */
function spanish() {
  const kinds = new Set(MANIFEST.map((e) => e.kind));
  const files = existsSync(ES_DIR) ? readdirSync(ES_DIR).filter((f) => !f.startsWith(".")) : [];
  for (const f of files) if (!f.endsWith(".md") || !kinds.has(f.slice(0, -3))) fail(`${ES_DIR}/${f} is not a Spanish template of a switched-on kind`);
  return MANIFEST.map((entry) => {
    const path = `${ES_DIR}/${entry.kind}.md`;
    if (!existsSync(path)) fail(`${path} is missing`);
    const text = readFileSync(path, "utf8");
    checkTags(text, path);
    return { entry, path, text };
  });
}

function build() {
  const rows = MANIFEST.map((entry) => ({ entry, text: extract(entry) }));
  const es = spanish();
  const out = [
    "// Generated by `npm run templates` from docs/reference/legal/drafts/ (A32b). Do not edit by hand; CI fails when this file is stale.",
    "// The English wording templates of the switched-on customer documents, copied word for word (HTML comments kept).",
    "export const DOCUMENT_TEMPLATES = {",
    ...rows.map(({ entry, text }) => `  ${entry.kind}: ${JSON.stringify(text)},`),
    "} as const;",
    "",
    "/** The Spanish wording versions (A32c), the hand-written files in packages/domain/src/document-templates/es/. */",
    "export const DOCUMENT_TEMPLATES_ES = {",
    ...es.map(({ entry, text }) => `  ${entry.kind}: ${JSON.stringify(text)},`),
    "} as const;",
    "",
    "export type TemplateKind = keyof typeof DOCUMENT_TEMPLATES;",
    "",
    "export interface WordingVersion {",
    "  readonly kind: TemplateKind;",
    "  readonly docId: string;",
    '  readonly language: "en" | "es";',
    "  readonly version: 1;",
    "  /** The day Carson approved this wording (the English drafts, 2026-11-17); null for a translation nobody has approved yet. */",
    "  readonly approvedOn: string | null;",
    "  /** The day a translation was written; null for the approved English wording. */",
    "  readonly translatedOn: string | null;",
    "  readonly source: string;",
    "  readonly fingerprint: string;",
    "}",
    "",
    "/** One row per template: the stored wording version, with the sha256 of the template source as its fingerprint. */",
    "export const DOCUMENT_WORDING_MANIFEST: readonly WordingVersion[] = [",
    ...rows.map(({ entry, text }) => {
      const row = { kind: entry.kind, docId: entry.docId, language: "en", version: 1, approvedOn: APPROVED_ON, translatedOn: null, source: `${DRAFTS}/${entry.file}`, fingerprint: sha256(text) };
      return `  ${JSON.stringify(row)},`;
    }),
    ...es.map(({ entry, path, text }) => {
      const row = { kind: entry.kind, docId: entry.docId, language: "es", version: 1, approvedOn: null, translatedOn: ES_TRANSLATED_ON, source: path, fingerprint: sha256(text) };
      return `  ${JSON.stringify(row)},`;
    }),
    "];",
    "",
  ];
  return out.join("\n");
}

const mode = process.argv[2];
if (mode !== "--write" && mode !== "--check") fail("usage: node scripts/document-templates.mjs --write | --check");
const next = build();
if (mode === "--write") {
  writeFileSync(OUT, next);
  console.log(`templates: wrote ${OUT} (${MANIFEST.length} English and ${MANIFEST.length} Spanish templates)`);
} else {
  const current = existsSync(OUT) ? readFileSync(OUT, "utf8") : "";
  if (current !== next) fail(`${OUT} is stale: run npm run templates`);
  console.log(`templates: ${OUT} matches the ${MANIFEST.length} drafts and the ${MANIFEST.length} Spanish files`);
}
