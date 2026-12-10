// Template markup to JSX (SPEC 2.2, 3.3, 5.2). A fresh implementation of the runtime rules in the port
// contract: parse5 parses the fragment the way a browser's <template> does, and the emitter writes JSX
// that renders the same DOM through the helpers in app/ui/runtime.ts.
import { parseFragment } from "parse5";
import {
  reactName,
  isToolAttribute,
  isForbiddenAttribute,
  BOOLEAN_PROPS,
  NUMERIC_PROPS,
  isPlainNumber,
  CAMEL,
  splitStyle,
  VOID,
  RAW_TAGS,
  RAW_PREFIX,
  FORBIDDEN_TAGS,
} from "./attrs.mjs";
import { PortError, lineAt } from "./split.mjs";

export const LOGO_BLOB = "/_blob/4a5ddff1fc643e250a559e7b463dcc22";
const CALL_TAG = "x-port-call";

const HOLE_ALL = /\{\{([\s\S]+?)\}\}/g;
const WHOLE = /^\s*\{\{([\s\S]+?)\}\}\s*$/;
const NAME = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const PATH = /^[A-Za-z_$][A-Za-z0-9_$]*(?:\.(?:[A-Za-z_$][A-Za-z0-9_$]*|[0-9]+))*$/;

/**
 * Prepare template text for parsing: shared blocks become call placeholders (keeping their line count, so
 * error lines stay right), and the table and select tags are renamed (rule 3).
 * `calls` is [{ from, to, fn }] in text offsets (non-overlapping, any order).
 */
export function prepare(text, calls = []) {
  let out = "";
  let at = 0;
  for (const c of [...calls].sort((a, b) => a.from - b.from)) {
    const inner = text.slice(c.from, c.to);
    const nl = inner.replace(/[^\n]/g, "");
    out += text.slice(at, c.from) + `<${CALL_TAG} fn="${c.fn}">${nl}</${CALL_TAG}>`;
    at = c.to;
  }
  out += text.slice(at);
  const re = new RegExp(`(<\\/?)(${RAW_TAGS.join("|")})(?=[\\s>/])`, "gi");
  return out.replace(re, (_, a, t) => a + RAW_PREFIX + t.toLowerCase());
}

/** Compile one hole path to an expression in the given loop scope (SPEC 2.2). */
export function pathExpr(raw, scope, where) {
  const p = raw.trim();
  if (p === "true" || p === "false") return p;
  if (p === "$index") {
    if (!scope.length) throw where(`{{$index}} outside an sc-for`);
    return scope[scope.length - 1].index;
  }
  if (!PATH.test(p)) throw where(`hole {{${raw}}} is not a plain name or dotted path`);
  const parts = p.split(".");
  const head = parts[0];
  let expr = null;
  for (let i = scope.length - 1; i >= 0; i--) {
    if (scope[i].as === head) {
      expr = scope[i].param;
      break;
    }
  }
  if (expr === null) expr = "v." + head;
  for (const s of parts.slice(1)) expr += /^[0-9]+$/.test(s) ? `?.[${s}]` : `?.${s}`;
  return expr;
}

/** Parse an attribute value: { kind: "literal" | "whole" | "interp", parts, multiWhole }. */
export function attrValue(value) {
  if (!value.includes("{{")) return { kind: "literal", value };
  const w = WHOLE.exec(value);
  if (w && !w[1].includes("{{") && !w[1].includes("}}")) return { kind: "whole", path: w[1] };
  const parts = value.split(HOLE_ALL); // odd entries are hole paths
  return { kind: "interp", parts, multiWhole: Boolean(w) };
}

const js = (s) => JSON.stringify(s);

/**
 * Convert one template fragment. Returns { jsx, stats, uses } where jsx is a JSX fragment `<>…</>`.
 * opts: { file, src, offset (fragment start in src), calls, onRule10(line, name, value) }.
 */
export function convertFragment(text, opts = {}) {
  const file = opts.file || "template";
  const src = opts.src ?? text;
  const base = opts.offset ?? 0;
  const prepared = prepare(text, opts.calls || []);
  const lineOf = (off) => lineAt(src, base) + (lineAt(prepared, off) - 1);
  const stats = { elements: 0, svg: 0, ifs: 0, fors: 0, textHoles: 0, attrHoles: 0, events: 0, calls: [], rule10: [], links: 0, logo: 0, keptSpaces: 0 };
  const uses = new Set();
  let loopDepth = 0;

  const frag = parseFragment(prepared, { sourceCodeLocationInfo: true });

  const nodeLine = (n) => (n.sourceCodeLocation ? lineOf(n.sourceCodeLocation.startOffset) : 0);
  const errAt = (n) => (msg) => new PortError(file, nodeLine(n), msg);

  const sourceName = (n, a) => {
    const locs = n.sourceCodeLocation && n.sourceCodeLocation.attrs;
    const key = (a.prefix ? a.prefix + ":" : "") + a.name;
    const loc = locs && (locs[key] || locs[key.toLowerCase()] || locs[a.name] || locs[a.name.toLowerCase()]);
    if (!loc) return key;
    const raw = prepared.slice(loc.startOffset, loc.endOffset);
    const m = /^[^\s=]+/.exec(raw);
    return m ? m[0] : key;
  };

  const emitText = (n, scope) => {
    const t = n.value;
    if (!t.includes("{{")) {
      if (!t.trim()) {
        if (!t.includes(" ")) return "";
        stats.keptSpaces++;
      }
      return `{${js(t)}}`;
    }
    const parts = t.split(HOLE_ALL);
    let out = "";
    parts.forEach((p, i) => {
      if (i % 2 === 0) {
        if (p !== "") out += `{${js(p)}}`;
      } else {
        stats.textHoles++;
        uses.add("I");
        out += `{I(${pathExpr(p, scope, errAt(n))})}`;
      }
    });
    return out;
  };

  const interpExpr = (parts, scope, n) => {
    uses.add("cat");
    const args = parts.map((p, i) => (i % 2 === 0 ? js(p) : pathExpr(p, scope, errAt(n))));
    // drop empty literal pieces at the ends; keep order
    return `cat(${args.filter((a, i) => !(i % 2 === 0 && a === '""')).join(", ")})`;
  };

  const emitAttrs = (n, tag, scope) => {
    const out = [];
    const err = errAt(n);
    for (const a of n.attrs) {
      const srcName = sourceName(n, a);
      const parsed = (a.prefix ? a.prefix + ":" : "") + a.name;
      if (isToolAttribute(parsed)) continue;
      if (isForbiddenAttribute(parsed) || isForbiddenAttribute(srcName)) throw err(`attribute ${srcName} is not allowed in a ported template`);
      const value = a.value;
      const v = attrValue(value);
      if (v.kind !== "literal") stats.attrHoles += v.kind === "whole" ? 1 : (v.parts.length - 1) / 2;
      // Events (rule 5)
      if (/^on/i.test(srcName) && srcName.length > 2) {
        const rn = reactName(srcName, parsed);
        if (!rn) throw err(`event attribute ${srcName} is not a camelCase React event`);
        if (v.kind !== "whole") throw err(`event attribute ${srcName} must be one whole hole`);
        stats.events++;
        out.push(`${rn}={${pathExpr(v.path, scope, err)}}`);
        continue;
      }
      const rn = reactName(srcName, parsed);
      if (!rn) throw err(`attribute ${srcName} is not in the converter's name list (tools/port/attrs.mjs)`);
      if (v.kind === "interp" && v.multiWhole) {
        stats.rule10.push({ line: nodeLine(n), name: srcName, value });
        if (opts.onRule10) opts.onRule10(nodeLine(n), srcName, value);
      }
      if (rn === "style") {
        if (v.kind === "literal") {
          let pairs;
          try {
            pairs = splitStyle(value);
          } catch (e) {
            throw err(e.message);
          }
          // A custom property (--name) is not a key of React's CSSProperties; the cast keeps the object as it is.
          const obj = `{${pairs.map(([k, x]) => `${js(k)}: ${js(x)}`).join(", ")}}`;
          if (pairs.some(([k]) => k.startsWith("--"))) {
            uses.add("CSSProperties");
            out.push(`style={${obj} as CSSProperties}`);
          } else out.push(`style={${obj}}`);
        } else {
          const e = v.kind === "whole" ? pathExpr(v.path, scope, err) : interpExpr(v.parts, scope, n);
          uses.add("sx");
          uses.add("cssRef");
          out.push(`style={sx(${e})}`, `ref={cssRef(${e})}`);
        }
        continue;
      }
      if (rn === "src" && v.kind === "literal" && value.startsWith("/_blob/")) {
        if (value !== LOGO_BLOB) throw err(`image ${value} is not the logo`);
        stats.logo++;
        uses.add("logo");
        out.push(`src={logo}`);
        continue;
      }
      // A25a: in the page parts a design link goes through hr() too, in any attribute: a literal (below) or a cat(...)
      // expression that starts with one (`Pipeline.dc.html#stage-{{g.slug}}`), its hash built from the original expression.
      if (opts.linkHelper && rn !== "style" && v.kind === "interp" && /^[A-Za-z0-9_-]+\.dc\.html(?:#|$)/.test(v.parts[0])) {
        const m = /^([A-Za-z0-9_-]+)\.dc\.html([\s\S]*)$/.exec(v.parts[0]);
        stats.links++;
        uses.add("hr");
        uses.add("cat");
        const args = [m[2], ...v.parts.slice(1)].map((p, i) => (i % 2 === 0 ? js(p) : pathExpr(p, scope, err)));
        out.push(`${rn}={hr(v, ${js(m[1])}, cat(${args.filter((a, i) => !(i % 2 === 0 && a === '""')).join(", ")}))}`);
        continue;
      }
      if ((rn === "href" || (opts.linkHelper && rn !== "style")) && v.kind === "literal" && /\.dc\.html(?:#|$)/.test(value)) {
        stats.links++;
        // A4: in the shared shell blocks a design link goes through hr(v, file, fragment), so the office layout can
        // give it its app address (app/shell/links.ts) and the generated text names no design file. It stays a plain
        // <a href>; with the design's own bag (the bridge's $link) it is the same text as written.
        if (opts.linkHelper) {
          const m = /^([A-Za-z0-9_-]+)\.dc\.html(#.*)?$/.exec(value);
          if (!m) throw err(`design link ${value} is not <File>.dc.html with an optional fragment`);
          uses.add("hr");
          out.push(`${rn}={hr(v, ${js(m[1])}${m[2] ? ", " + js(m[2]) : ""})}`);
          continue;
        }
      }
      if (v.kind === "literal") {
        if (value === "" && BOOLEAN_PROPS.has(rn)) {
          if (rn === "checked" && tag === "input") out.push(`defaultChecked={true}`);
          else out.push(`${rn}={true}`);
          continue;
        }
        if (rn === "checked" && tag === "input") {
          out.push(`defaultChecked={true}`);
          continue;
        }
        // React types these as numbers; a literal that is a plain number is written as one (same DOM text).
        if (NUMERIC_PROPS.has(rn) && isPlainNumber(value)) out.push(`${rn}={${value}}`);
        else out.push(`${rn}={${js(value)}}`);
        continue;
      }
      if (v.kind === "whole") {
        const e = pathExpr(v.path, scope, err);
        if (rn === "value") {
          uses.add("dv");
          out.push(`value={dv(${e})}`);
        } else if (rn === "checked") {
          uses.add("dc");
          out.push(`checked={dc(${e})}`);
        } else out.push(`${rn}={${e}}`);
        continue;
      }
      out.push(`${rn}={${interpExpr(v.parts, scope, n)}}`);
    }
    return out;
  };

  const children = (n, scope) => {
    const kids = n.content ? n.content.childNodes : n.childNodes || [];
    let out = "";
    for (const c of kids) {
      const s = emit(c, scope);
      if (s) out += s + "\n";
    }
    return out;
  };

  const emit = (n, scope) => {
    if (n.nodeName === "#text") return emitText(n, scope);
    if (n.nodeName === "#comment") return "";
    if (n.nodeName === "#documentType") throw errAt(n)("doctype in template");
    const tag0 = n.tagName;
    if (!tag0) return "";
    const err = errAt(n);
    if (tag0 === CALL_TAG) {
      const fn = n.attrs.find((a) => a.name === "fn").value;
      if (loopDepth > 0) throw err(`shared block ${fn} inside an sc-for`);
      stats.calls.push(fn);
      uses.add("call:" + fn);
      return `{${fn}(v)}`;
    }
    if (tag0 === "sc-if") {
      stats.ifs++;
      const val = n.attrs.find((a) => a.name === "value");
      if (!val) throw err("sc-if without value");
      const v = attrValue(val.value);
      if (v.kind !== "whole") throw err("sc-if value must be one whole hole");
      for (const a of n.attrs) if (a.name !== "value" && !isToolAttribute(a.name)) throw err(`sc-if attribute ${a.name}`);
      return `{(${pathExpr(v.path, scope, err)}) ? <>\n${children(n, scope)}</> : null}`;
    }
    if (tag0 === "sc-for") {
      stats.fors++;
      const list = n.attrs.find((a) => a.name === "list");
      const as = n.attrs.find((a) => a.name === "as");
      if (!list || !as) throw err("sc-for needs list and as");
      for (const a of n.attrs) if (!["list", "as"].includes(a.name) && !isToolAttribute(a.name)) throw err(`sc-for attribute ${a.name}`);
      const v = attrValue(list.value);
      if (v.kind !== "whole") throw err("sc-for list must be one whole hole");
      if (!NAME.test(as.value) || as.value.startsWith("$")) throw err(`sc-for as="${as.value}" is not a plain name`);
      const listExpr = pathExpr(v.path, scope, err);
      const depth = scope.length + 1;
      const param = "$" + as.value;
      const index = "$$" + depth;
      uses.add("Fragment");
      loopDepth++;
      const inner = children(n, [...scope, { as: as.value, param, index }]);
      loopDepth--;
      return `{Array.isArray(${listExpr}) ? (${listExpr}).map((${param}: Bag, ${index}: number) => <Fragment key={${index}}>\n${inner}</Fragment>) : null}`;
    }
    let tag = tag0;
    if (tag.startsWith(RAW_PREFIX)) tag = tag.slice(RAW_PREFIX.length);
    if (FORBIDDEN_TAGS.has(tag)) throw err(`<${tag}> is not allowed in a ported template`);
    if (tag.includes("-")) throw err(`custom tag <${tag}> (only sc-if and sc-for are known)`);
    if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(tag)) throw err(`tag <${tag}>`);
    stats.elements++;
    if (n.namespaceURI === "http://www.w3.org/2000/svg") stats.svg++;
    const attrs = emitAttrs(n, tag, scope);
    const open = `<${tag}${attrs.length ? " " + attrs.join(" ") : ""}`;
    if (VOID.has(tag)) {
      if ((n.childNodes || []).length) throw err(`void element <${tag}> has children`);
      return open + " />";
    }
    const kids = children(n, scope);
    if (tag === "textarea" && kids.trim()) throw err("textarea with text content (use value)");
    if (!kids) return open + " />";
    return `${open}>\n${kids}</${tag}>`;
  };

  const body = children(frag, []);
  return { jsx: `<>\n${body}</>`, stats, uses };
}
