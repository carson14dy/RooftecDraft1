// Logic modules (SPEC 5.4): the sample registry, the shared shell logic, the shared document logic and one
// module per page. The design's logic is copied verbatim between its own markers; this file only writes the
// module frame around it (imports, the live PAGE binding, the class headers).
import ts from "typescript";
import { PortError, block } from "./split.mjs";

/** Shared logic blocks in class-body order (SPEC 1.2). */
export const SHELL_LOGIC_BLOCKS = ["SHELL:LOGIC", "SHELL:KIT", "FRAME:PROJECT", "KIT:SHEETS", "KIT:PAPER", "KIT:MAP"];
const FRAME_NAMES = new Set(["PAGE", "Component", "ShellLogic", "DocsLogic", "setPage", "DCLogic"]);

/** Top-level names DATA declares, in source order. */
export function registryNames(file, data) {
  const sf = ts.createSourceFile("data.js", data, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const names = [];
  let loadTime = 0;
  for (const s of sf.statements) {
    if (ts.isVariableStatement(s)) {
      for (const d of s.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) throw new PortError(file, 0, "DATA uses a destructuring declaration");
        names.push(d.name.text);
      }
    } else if ((ts.isFunctionDeclaration(s) || ts.isClassDeclaration(s)) && s.name) names.push(s.name.text);
    else if (ts.isExpressionStatement(s)) loadTime++;
    else if (!ts.isEmptyStatement(s)) throw new PortError(file, 0, `DATA has a ${ts.SyntaxKind[s.kind]} at top level`);
  }
  for (const n of names) if (FRAME_NAMES.has(n)) throw new PortError(file, 0, `DATA declares ${n}, which the module frame uses`);
  return { names, loadTime };
}

const isAssignOp = (k) => k >= ts.SyntaxKind.FirstAssignment && k <= ts.SyntaxKind.LastAssignment;

/**
 * Identifiers of `known` that a piece of logic reads as free names, in first-use order, plus any that it
 * assigns without declaring (a converter error: an import cannot be assigned).
 * `wrapClass` parses the text as a class body.
 */
export function freeNames(text, known, wrapClass) {
  const src = wrapClass ? `class __X {\n${text}\n}` : text;
  const sf = ts.createSourceFile("logic.js", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const used = [];
  const seen = new Set();
  const declared = new Set();
  const assigned = new Set();
  const visit = (n) => {
    if (ts.isIdentifier(n)) {
      const p = n.parent;
      const isName =
        (p && ts.isPropertyAccessExpression(p) && p.name === n) ||
        (p && ts.isPropertyAssignment(p) && p.name === n) ||
        (p && (ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p) || ts.isGetAccessor(p) || ts.isSetAccessor(p)) && p.name === n) ||
        (p && ts.isLabeledStatement(p)) ||
        (p && (ts.isBreakStatement(p) || ts.isContinueStatement(p)));
      if (p && (ts.isVariableDeclaration(p) || ts.isParameter(p) || ts.isFunctionDeclaration(p) || ts.isFunctionExpression(p) || ts.isClassDeclaration(p) || ts.isBindingElement(p)) && p.name === n) declared.add(n.text);
      if (!isName && known.has(n.text) && !seen.has(n.text)) {
        seen.add(n.text);
        used.push(n.text);
      }
    }
    if (ts.isBinaryExpression(n) && isAssignOp(n.operatorToken.kind) && ts.isIdentifier(n.left)) assigned.add(n.left.text);
    if ((ts.isPrefixUnaryExpression(n) || ts.isPostfixUnaryExpression(n)) && ts.isIdentifier(n.operand) &&
      (n.operator === ts.SyntaxKind.PlusPlusToken || n.operator === ts.SyntaxKind.MinusMinusToken)) assigned.add(n.operand.text);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  const badAssign = [...assigned].filter((x) => known.has(x) && !declared.has(x));
  const diags = sf.parseDiagnostics || [];
  return { used, badAssign, parseErrors: diags.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")) };
}

/** Member names of a class body text (methods, fields, accessors). */
export function memberNames(text) {
  const sf = ts.createSourceFile("m.js", `class __X {\n${text}\n}`, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const cls = sf.statements[0];
  const methods = [];
  const fields = [];
  for (const m of cls.members) {
    const name = m.name && (ts.isIdentifier(m.name) || ts.isStringLiteral(m.name) || ts.isPrivateIdentifier(m.name)) ? m.name.text : null;
    if (!name) continue;
    if (ts.isPropertyDeclaration(m)) fields.push(name);
    else methods.push(name);
  }
  return { methods, fields, all: [...methods, ...fields] };
}

const importLine = (names, from) =>
  names.length ? `import {\n${chunk(names).map((l) => "  " + l.join(", ") + ",").join("\n")}\n} from "${from}";\n` : "";
function chunk(xs, n = 8) {
  const out = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

const verbatim = (d, name) => {
  const b = block(d.js, name);
  return d.logic.slice(b.from, b.to);
};

/** Check the logic skeleton of one file (SPEC 1.2): PAGE, DATA, one class with the shared blocks, PAGE:LOGIC, optional PAGE:DOCS. */
export function checkLogicSkeleton(d) {
  const top = d.js.filter((b) => b.depth === 0);
  const names = top.map((b) => b.name);
  const want = ["PAGE", "DATA", ...SHELL_LOGIC_BLOCKS, "PAGE:LOGIC"];
  const docs = names.includes("PAGE:DOCS");
  if (docs) want.push("PAGE:DOCS");
  if (names.join(" ") !== want.join(" ")) throw new PortError(d.file, 0, `logic blocks ${names.join(" ")}; expected ${want.join(" ")}`);
  const gaps = [];
  let at = 0;
  for (const b of top) {
    gaps.push(d.logic.slice(at, b.from));
    at = b.to;
  }
  gaps.push(d.logic.slice(at));
  const norm = gaps.map((g) => g.replace(/\s+/g, " ").trim());
  const ok =
    norm[0] === "" && norm[1] === "" && norm[2] === "class Component extends DCLogic {" && norm.slice(3, -1).every((g) => g === "") && norm[norm.length - 1] === "}";
  if (!ok) throw new PortError(d.file, 0, `logic text outside the marked blocks: ${JSON.stringify(norm)}`);
  return { docs };
}

const header = (d, what) =>
  `// GENERATED by tools/port from design/canvas/v1/${d.file} (sha256 ${d.sha.slice(0, 16)})${what ? ", " + what : ""}. Do not edit: run npm run port.\n`;

/** fixtures/canvas/registry.ts */
export function registryModule(shell, names) {
  const data = verbatim(shell, "DATA");
  return (
    header(shell, "the DATA block (sample registry, test builds only)") +
    "// @ts-nocheck\n" +
    data +
    "\n\nexport {\n" +
    chunk(names).map((l) => "  " + l.join(", ") + ",").join("\n") +
    "\n};\n"
  );
}

/** app/ui/legacy/_shell.logic.ts */
export function shellModule(shell, regNames) {
  const body = shell.logic.slice(block(shell.js, SHELL_LOGIC_BLOCKS[0]).from, block(shell.js, SHELL_LOGIC_BLOCKS.at(-1)).to);
  const f = freeNames(body, new Set(regNames), true);
  if (f.parseErrors.length) throw new PortError(shell.file, 0, "shared logic does not parse: " + f.parseErrors[0]);
  if (f.badAssign.length) throw new PortError(shell.file, 0, "shared logic assigns registry names: " + f.badAssign.join(", "));
  return (
    header(shell, "the shared logic blocks " + SHELL_LOGIC_BLOCKS.join(", ")) +
    "// @ts-nocheck\n" +
    'import { DCLogic } from "../dc";\n' +
    importLine(f.used, "../../../fixtures/canvas/registry") +
    "\n// The page constant of the board on screen. Each board module sets it before its class is used (one board per document).\n" +
    "export let PAGE = null;\n" +
    "export function setPage(p) {\n  PAGE = p;\n}\n\n" +
    "export class ShellLogic extends DCLogic {\n" +
    body +
    "\n}\n"
  );
}

/** app/ui/legacy/_docs.logic.ts */
export function docsModule(doc, regNames) {
  const body = verbatim(doc, "PAGE:DOCS");
  const f = freeNames(body, new Set(regNames), true);
  if (f.parseErrors.length) throw new PortError(doc.file, 0, "PAGE:DOCS does not parse: " + f.parseErrors[0]);
  if (f.badAssign.length) throw new PortError(doc.file, 0, "PAGE:DOCS assigns registry names: " + f.badAssign.join(", "));
  return (
    header(doc, "the shared PAGE:DOCS block") +
    "// @ts-nocheck\n" +
    'import { ShellLogic, PAGE } from "./_shell.logic";\n' +
    importLine(f.used, "../../../fixtures/canvas/registry") +
    "\nexport class DocsLogic extends ShellLogic {\n" +
    body +
    "\n}\n"
  );
}

/** app/ui/legacy/<File>.logic.ts */
export function pageModule(d, regNames, docs) {
  const page = verbatim(d, "PAGE");
  const body = verbatim(d, "PAGE:LOGIC");
  const known = new Set(regNames);
  const f = freeNames(body, known, true);
  const fp = freeNames(page, known, false);
  for (const x of [f, fp]) {
    if (x.parseErrors.length) throw new PortError(d.file, 0, "page logic does not parse: " + x.parseErrors[0]);
    if (x.badAssign.length) throw new PortError(d.file, 0, "page logic assigns registry names: " + x.badAssign.join(", "));
  }
  const used = [...new Set([...fp.used, ...f.used])];
  const base = docs ? "DocsLogic" : "ShellLogic";
  return (
    header(d, "the PAGE and PAGE:LOGIC blocks") +
    "// @ts-nocheck\n" +
    (docs ? 'import { setPage } from "./_shell.logic";\nimport { DocsLogic } from "./_docs.logic";\n' : 'import { ShellLogic, setPage } from "./_shell.logic";\n') +
    importLine(used, "../../../fixtures/canvas/registry") +
    "\n" +
    page +
    "\nsetPage(PAGE);\n\n" +
    `export default class Component extends ${base} {\n` +
    body +
    "\n}\n" +
    // A6: the page constant rides on the class too, so code that is handed the class (the sample build's kit,
    // app/sample/kit.ts) reads this board's page and not the last one the shell logic was told about.
    "Component.page = PAGE;\n"
  );
}
