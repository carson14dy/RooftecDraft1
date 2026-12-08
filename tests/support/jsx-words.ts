import { readFileSync } from "node:fs";

import ts from "typescript";

// The fixed words an old screen draws, read from its source (A39a part 2). A text a screen draws is a JSX text, a string
// in a JSX expression (a conditional, a logical and, a template with values), a string in an attribute the walk reads, or a
// string held in a constant the screen shows (a label, a state word, a notice). Values ({n}) stay values: a template's
// `${x}` reads as a marker, and a line React splits around a value is joined with a marker where the value is.

export const READ_ATTRS = new Set(["aria-label", "placeholder", "title", "data-tip", "alt"]);

export interface Found {
  file: string;
  line: number;
  text: string;
  kind: "text" | "attr" | "expr" | "const";
}

const MARK = "\u0001";
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
/** The value marks of a text numbered in order: {1}, {2}. */
const numbered = (s: string) => {
  let i = 0;
  return squash(s.replace(new RegExp(MARK, "g"), () => `{${++i}}`));
};

/** A string-ish expression as text with value markers, or null when it is not fixed text. */
function textOf(e: ts.Expression): string[] | null {
  if (ts.isStringLiteralLike(e)) return [e.text];
  if (ts.isTemplateExpression(e)) return [e.head.text + e.templateSpans.map((s) => MARK + s.literal.text).join("")];
  if (ts.isParenthesizedExpression(e)) return textOf(e.expression);
  if (ts.isConditionalExpression(e)) {
    const a = textOf(e.whenTrue), b = textOf(e.whenFalse);
    return a || b ? [...(a ?? []), ...(b ?? [])] : null;
  }
  if (ts.isBinaryExpression(e)) {
    const k = e.operatorToken.kind;
    if (k === ts.SyntaxKind.AmpersandAmpersandToken || k === ts.SyntaxKind.BarBarToken || k === ts.SyntaxKind.QuestionQuestionToken) {
      const a = k === ts.SyntaxKind.AmpersandAmpersandToken ? null : textOf(e.left), b = textOf(e.right);
      return a || b ? [...(a ?? []), ...(b ?? [])] : null;
    }
    if (k === ts.SyntaxKind.PlusToken) {
      const a = textOf(e.left), b = textOf(e.right);
      if (a && b && a.length === 1 && b.length === 1) return [a[0]! + b[0]!];
    }
  }
  return null;
}

/** Fixed text in a JSX child list, where a value between two pieces of text is a marker: "Quote {n} of {m}" is one line. */
function lineOf(children: readonly ts.JsxChild[], sf: ts.SourceFile): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  let cur = "", at = 0, hasText = false;
  const flush = () => {
    const t = numbered(cur);
    if (hasText && /[A-Za-z]{2}/.test(t.replace(/\{\d\}/g, ""))) out.push({ text: t, line: at });
    cur = "";
    hasText = false;
  };
  for (const c of children) {
    const line = sf.getLineAndCharacterOfPosition(c.getStart(sf)).line + 1;
    if (ts.isJsxText(c)) {
      if (!cur) at = line;
      if (c.text.trim()) hasText = true;
      cur += c.text;
    } else if (ts.isJsxExpression(c) && c.expression) {
      const t = textOf(c.expression);
      if (t && t.length === 1 && !ts.isConditionalExpression(c.expression) && !ts.isBinaryExpression(c.expression)) {
        if (!cur) at = line;
        hasText = true;
        cur += t[0];
      } else {
        // a value, or a choice between texts: the text before it and after it stay one line with a marker
        if (!t) {
          if (cur.trim()) cur += MARK;
        } else flush();
      }
    } else {
      flush();
    }
  }
  flush();
  return out;
}

export function foundIn(file: string, source: string = readFileSync(file, "utf8")): Found[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const out: Found[] = [];
  const add = (kind: Found["kind"], text: string, node: ts.Node) => {
    const t = numbered(text);
    if (/[A-Za-z]{2}/.test(t.replace(/\{\d\}/g, ""))) out.push({ file, kind, text: t, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1 });
  };
  const visit = (n: ts.Node) => {
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) for (const l of lineOf(n.children, sf)) out.push({ file, kind: "text", text: l.text, line: l.line });
    if (ts.isJsxExpression(n) && n.expression && (ts.isJsxElement(n.parent) || ts.isJsxFragment(n.parent))) {
      const t = textOf(n.expression);
      if (t && (ts.isConditionalExpression(n.expression) || ts.isBinaryExpression(n.expression))) for (const x of t) add("expr", x, n);
    }
    if (ts.isJsxAttribute(n) && READ_ATTRS.has(n.name.getText(sf)) && n.initializer) {
      if (ts.isStringLiteral(n.initializer)) add("attr", n.initializer.text, n);
      else if (ts.isJsxExpression(n.initializer) && n.initializer.expression) for (const x of textOf(n.initializer.expression) ?? []) add("attr", x, n);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
