// Regions and marked blocks of a pinned design file (SPEC 1.1, 1.2).
// Our own code (W9): it reads the file layout described in the port contract.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const PIN = path.join(ROOT, "design/canvas/v1");

/** The 29 pinned design files, sorted (28 boards plus `_Shell`). */
export function pinnedFiles(dir = PIN) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".dc.html"))
    .sort();
}

export const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");
export const bytes = (s) => Buffer.byteLength(s, "utf8");

export class PortError extends Error {
  constructor(file, line, message) {
    super(`${file}${line ? ":" + line : ""}: ${message}`);
    this.file = file;
    this.line = line;
  }
}

/** Line number (1-based) of an offset in a text. */
export function lineAt(text, offset) {
  let n = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
/** Decode the few entities an attribute or a title in the pin uses (plus numeric ones). */
export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(n);
    }
    return e in ENTITIES ? ENTITIES[e] : m;
  });
}

/**
 * Split one file into its regions. Offsets are kept so errors can name lines.
 * Returns { head, title, helmet, style, styleAt, template, templateAt, propsRaw, props, logic, logicAt, frame }.
 */
export function regions(file, src) {
  const need = (cond, msg) => {
    if (!cond) throw new PortError(file, 0, msg);
  };
  const xs = src.indexOf("<x-dc>");
  const xe = src.indexOf("</x-dc>");
  need(xs > 0 && xe > xs && src.indexOf("<x-dc>", xs + 1) < 0, "expected exactly one <x-dc> region");
  const inner0 = xs + "<x-dc>".length;
  const hs = src.indexOf("<helmet>", inner0);
  const he = src.indexOf("</helmet>", inner0);
  need(hs >= 0 && he > hs && he < xe, "expected one <helmet> inside <x-dc>");
  need(src.slice(inner0, hs).trim() === "", "text before <helmet>");
  const helmet = src.slice(hs + "<helmet>".length, he);
  const st = helmet.indexOf("<style>");
  const se = helmet.lastIndexOf("</style>");
  need(st >= 0 && se > st && helmet.indexOf("<style>", st + 1) < 0, "expected one <style> in <helmet>");
  const helmetRest = helmet.slice(0, st) + helmet.slice(se + "</style>".length);
  const links = helmetRest.match(/<link\b[^>]*>/g) || [];
  need(helmetRest.replace(/<link\b[^>]*>/g, "").trim() === "", "unexpected markup in <helmet>");
  const styleAt = hs + "<helmet>".length + st + "<style>".length;
  const style = helmet.slice(st + "<style>".length, se);
  const templateAt = he + "</helmet>".length;
  const template = src.slice(templateAt, xe);

  const open = '<script type="text/x-dc" data-dc-script data-props=\'';
  const so = src.indexOf(open, xe);
  need(so > 0, "logic script not found");
  const pe = src.indexOf("'>", so + open.length);
  const propsRaw = src.slice(so + open.length, pe);
  let props;
  try {
    props = JSON.parse(decodeEntities(propsRaw));
  } catch (e) {
    throw new PortError(file, lineAt(src, so), "data-props is not JSON: " + e.message);
  }
  const logicAt = pe + 2;
  const sc = src.indexOf("</script>", logicAt);
  need(sc > 0, "logic script not closed");
  const logic = src.slice(logicAt, sc);
  const head = src.slice(0, src.indexOf("<body>"));
  const tm = /<title>([\s\S]*?)<\/title>/.exec(head);
  need(tm, "no <title>");
  const headScripts = head.match(/<script\b[^>]*><\/script>/g) || [];
  const frame = {
    head: head.replace(/<title>[\s\S]*?<\/title>/, "<title></title>"),
    prelude: src.slice(src.indexOf("<body>"), xs),
    between: src.slice(xe + "</x-dc>".length, so),
    tail: src.slice(sc),
  };
  return {
    head,
    title: decodeEntities(tm[1]),
    headScripts,
    links,
    style,
    styleAt,
    template,
    templateAt,
    propsRaw,
    props,
    logic,
    logicAt,
    frame,
  };
}

const MARK = {
  css: /\/\* ([A-Z]+(?::[A-Z_-]+)?) (begin|end) \*\//g,
  html: /<!-- ([A-Z]+(?::[A-Z_-]+)?) (begin|end) -->/g,
  js: /^\/\/ ([A-Z]+(?::[A-Z_-]+)?) (begin|end)\b.*$/gm,
};

/**
 * Marked blocks of a region: CSS `/* NAME begin *\/`, markup `<!-- NAME begin -->`, logic `// NAME begin`.
 * Each block: { name, kind, body, depth, from, to, bodyFrom, bodyTo, parent }. `from`/`to` cover the markers.
 */
export function blocks(file, text, kind, baseOffset = 0, src = null) {
  const re = new RegExp(MARK[kind].source, MARK[kind].flags);
  const out = [];
  const stack = [];
  let m;
  while ((m = re.exec(text))) {
    if (m[2] === "begin") {
      stack.push({ name: m[1], from: m.index, bodyFrom: m.index + m[0].length });
    } else {
      const top = stack.pop();
      if (!top || top.name !== m[1]) {
        throw new PortError(file, src ? lineAt(src, baseOffset + m.index) : 0, `unbalanced ${kind} marker ${m[1]} end`);
      }
      out.push({
        name: m[1],
        kind,
        body: text.slice(top.bodyFrom, m.index),
        depth: stack.length,
        parent: stack.length ? stack[stack.length - 1].name : null,
        from: top.from,
        to: m.index + m[0].length,
        bodyFrom: top.bodyFrom,
        bodyTo: m.index,
      });
    }
  }
  if (stack.length) throw new PortError(file, 0, `unclosed ${kind} marker ${stack.map((s) => s.name).join(", ")}`);
  return out.sort((a, b) => a.from - b.from);
}

/** The region text with every top-level block replaced by `[[NAME]]`. */
export function skeleton(text, bs) {
  let s = "";
  let at = 0;
  for (const b of bs.filter((x) => x.depth === 0)) {
    s += text.slice(at, b.from) + "[[" + b.name + "]]";
    at = b.to;
  }
  return s + text.slice(at);
}

/** Load and split one pinned file. */
export function loadFile(file, dir = PIN) {
  const src = fs.readFileSync(path.join(dir, file), "utf8");
  const r = regions(file, src);
  return {
    file,
    name: file.replace(/\.dc\.html$/, ""),
    src,
    sha: sha256(src),
    ...r,
    css: blocks(file, r.style, "css", r.styleAt, src),
    html: blocks(file, r.template, "html", r.templateAt, src),
    js: blocks(file, r.logic, "js", r.logicAt, src),
  };
}

/** The first block of a name (optionally the n-th occurrence) in a list. */
export function block(bs, name, nth = 0) {
  return bs.filter((b) => b.name === name)[nth] || null;
}
