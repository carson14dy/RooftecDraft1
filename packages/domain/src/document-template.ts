import { type Cents, formatDollars } from "./units";
import type { Maybe } from "./unknown";

// The one renderer for the customer documents' wording templates (A32b, plan 1.4e). Pure: no I/O, no clock, no
// hash of its own (the caller passes one in). A template is a draft's printed section, word for word:
//   <!-- ... -->                 a drafting comment; never printed
//   {{name}}                     a field
//   {{#if name}}..{{else}}..{{/if}}   a branch on a field that is set (non-empty text, non-zero number, true, non-empty list)
//   {{#each list}}..{{/each}}    the body once per item; a name is read from the item first, then the parent scopes
// Strict: a field the data does not hold throws with its name, so a missing value can never print as a blank.

export type TemplateScalar = string | number | boolean;
export interface TemplateData {
  readonly [name: string]: TemplateScalar | readonly TemplateData[] | undefined;
}

export type TemplateNode =
  | { readonly type: "text"; readonly text: string }
  | { readonly type: "field"; readonly name: string }
  | { readonly type: "if"; readonly name: string; readonly then: readonly TemplateNode[]; readonly otherwise: readonly TemplateNode[] }
  | { readonly type: "each"; readonly name: string; readonly body: readonly TemplateNode[] };

const NAME = /^[a-z][a-z0-9_]*$/;

/** Drops the drafting comments. A comment on a line of its own takes the whole line with it. */
export function stripComments(source: string): string {
  // The comment body may not hold "-->", so a whole-line comment never reaches across to a later one and eats the words between.
  return source.replace(/^[ \t]*<!--(?:(?!-->)[\s\S])*-->[ \t]*\n/gm, "").replace(/[ \t]*<!--(?:(?!-->)[\s\S])*-->/g, "");
}

/** A line that holds only a block tag keeps the tag and loses its own line break, so the tag leaves no blank line. */
const STANDALONE = /^[ \t]*(\{\{(?:#if [a-z][a-z0-9_]*|else|\/if|#each [a-z][a-z0-9_]*|\/each)\}\})[ \t]*(?:\n|$)/gm;

export function parseTemplate(source: string): readonly TemplateNode[] {
  const text = stripComments(source).replace(STANDALONE, "$1");
  const tokens = text.split(/(\{\{[^{}]*\}\})/);
  let at = 0;
  const parse = (until: "end" | "block"): { nodes: TemplateNode[]; closed: string | null } => {
    const nodes: TemplateNode[] = [];
    while (at < tokens.length) {
      const token = tokens[at++] ?? "";
      if (!token.startsWith("{{")) {
        if (token !== "") nodes.push({ type: "text", text: token });
        continue;
      }
      const body = token.slice(2, -2);
      if (body === "else" || body === "/if" || body === "/each") {
        if (until === "end") throw new Error(`Template tag {{${body}}} has nothing to close`);
        return { nodes, closed: body };
      }
      const open = /^#(if|each) (.+)$/.exec(body);
      if (open) {
        const kind = open[1];
        const name = open[2] ?? "";
        if (!NAME.test(name)) throw new Error(`Template tag {{${body}}} has a bad name`);
        if (kind === "if") {
          const first = parse("block");
          let otherwise: TemplateNode[] = [];
          let closed = first.closed;
          if (closed === "else") {
            const second = parse("block");
            otherwise = second.nodes;
            closed = second.closed;
          }
          if (closed !== "/if") throw new Error(`Template block {{#if ${name}}} is never closed`);
          nodes.push({ type: "if", name, then: first.nodes, otherwise });
        } else {
          const inner = parse("block");
          if (inner.closed !== "/each") throw new Error(`Template block {{#each ${name}}} is never closed`);
          nodes.push({ type: "each", name, body: inner.nodes });
        }
        continue;
      }
      if (!NAME.test(body)) throw new Error(`Template tag {{${body}}} is not a field name`);
      nodes.push({ type: "field", name: body });
    }
    if (until === "block") throw new Error("Template block is never closed");
    return { nodes, closed: null };
  };
  return parse("end").nodes;
}

function lookup(scopes: readonly TemplateData[], name: string) {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const scope = scopes[i];
    if (scope && Object.hasOwn(scope, name) && scope[name] !== undefined) return scope[name];
  }
  throw new Error(`Template field "${name}" is missing from the data`);
}

// Callers pass a boolean (or an absent/empty value) to an {{#if}} block, never printMoney output: the word printed for an unknown amount is non-empty text and would read as set.
function truthy(value: TemplateScalar | readonly TemplateData[] | undefined): boolean {
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "string") return value.trim() !== "";
  if (typeof value === "number") return value !== 0;
  return value === true;
}

function walk(nodes: readonly TemplateNode[], scopes: readonly TemplateData[]): string {
  let out = "";
  for (const node of nodes) {
    if (node.type === "text") out += node.text;
    else if (node.type === "field") {
      const value = lookup(scopes, node.name);
      if (typeof value === "string" || typeof value === "number") out += String(value);
      else throw new Error(`Template field "${node.name}" is a ${Array.isArray(value) ? "list" : "flag"}, not text`);
    } else if (node.type === "if") out += walk(truthy(lookup(scopes, node.name)) ? node.then : node.otherwise, scopes);
    else {
      const list = lookup(scopes, node.name);
      if (!Array.isArray(list)) throw new Error(`Template field "${node.name}" is not a list`);
      for (const item of list as readonly TemplateData[]) out += walk(node.body, [...scopes, item]);
    }
  }
  return out;
}

/** The printed text of a template filled with the data. */
export function renderTemplate(source: string, data: TemplateData): string {
  return walk(parseTemplate(source), [data]).replace(/\n{3,}/g, "\n\n");
}

/** Every field name a template reads, with where it is read: as printed text, as a branch, or as a list. */
export function templateReferences(nodes: readonly TemplateNode[]): readonly { readonly name: string; readonly kind: "value" | "flag" | "list"; readonly inList: string | null }[] {
  const out: { name: string; kind: "value" | "flag" | "list"; inList: string | null }[] = [];
  const visit = (list: readonly TemplateNode[], inList: string | null) => {
    for (const node of list) {
      if (node.type === "field") out.push({ name: node.name, kind: "value", inList });
      else if (node.type === "if") {
        out.push({ name: node.name, kind: "flag", inList });
        visit(node.then, inList);
        visit(node.otherwise, inList);
      } else if (node.type === "each") {
        out.push({ name: node.name, kind: "list", inList });
        visit(node.body, node.name);
      }
    }
  };
  visit(nodes, null);
  return out;
}

const group = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/**
 * An amount for a customer document. Unknown is not zero (invariant 6): an unknown amount prints the plain word the
 * caller gives and is refused if that word reads as a zero amount. A known amount prints as dollars and cents.
 */
export function printMoney(m: Maybe<Cents | number>, unknownWord: string): string {
  if (!m.known) {
    // Refuses an empty word, a bare zero amount ("0", "$0.00", "0,00"), and any word that carries a zero amount ("$0", "0.00 owed").
    if (unknownWord.trim() === "" || /^\s*[$]?\s*0+([.,]0+)?\s*$/.test(unknownWord) || /\$\s*0+(\.0+)?(?![\d.,])|(?<![\d.,])0+\.0+(?!\d)/.test(unknownWord)) throw new RangeError("An unknown amount never prints as zero or as nothing");
    return unknownWord;
  }
  const cents = typeof m.value === "number" ? BigInt(Math.round(m.value)) : m.value;
  const [whole = "", fraction = ""] = formatDollars(cents < 0n ? -cents : cents).split(".");
  return `${cents < 0n ? "-" : ""}$${group(whole)}.${fraction}`;
}

/**
 * The fingerprint of a document: render it with the fingerprint left empty, hash that text (NFC), render again with the
 * hash. The stored text then gives its own fingerprint back by blanking it (see fingerprintMatches).
 */
export function documentFingerprint(render: (fingerprint: string) => string, hash: (text: string) => string): { readonly fingerprint: string; readonly text: string } {
  const fingerprint = hash(render("").normalize("NFC"));
  return { fingerprint, text: render(fingerprint).normalize("NFC") };
}

/** The stored text with its printed fingerprint blanked, the form that was hashed. */
export const blankFingerprint = (text: string, fingerprint: string): string => (fingerprint === "" ? text : text.split(fingerprint).join(""));

/** True when the stored text hashes to the fingerprint printed on it. */
export const fingerprintMatches = (text: string, fingerprint: string, hash: (text: string) => string): boolean =>
  fingerprint !== "" && text.includes(fingerprint) && hash(blankFingerprint(text, fingerprint).normalize("NFC")) === fingerprint;
