// Attribute names, boolean attributes and the inline-style splitter for the converter (SPEC 3.3 rules 4 to 8, B5, B9).
// Written for this repository from the rules in the port contract; the lists are the names the pin uses
// plus their React spellings. An attribute the lists do not know is a converter error, so a new name in a
// later pin is added here on purpose rather than passed through by accident.

/** HTML and SVG attribute names whose React prop name differs from the markup name (rule 6). */
export const REACT_NAME = {
  class: "className",
  for: "htmlFor",
  tabindex: "tabIndex",
  colspan: "colSpan",
  rowspan: "rowSpan",
  maxlength: "maxLength",
  minlength: "minLength",
  autocomplete: "autoComplete",
  autocapitalize: "autoCapitalize",
  autofocus: "autoFocus",
  inputmode: "inputMode",
  enterkeyhint: "enterKeyHint",
  contenteditable: "contentEditable",
  spellcheck: "spellCheck",
  readonly: "readOnly",
  novalidate: "noValidate",
  datetime: "dateTime",
  accesskey: "accessKey",
  crossorigin: "crossOrigin",
  srcset: "srcSet",
  "accept-charset": "acceptCharset",
  "http-equiv": "httpEquiv",
  // SVG presentation attributes
  "fill-opacity": "fillOpacity",
  "fill-rule": "fillRule",
  "clip-rule": "clipRule",
  "clip-path": "clipPath",
  "paint-order": "paintOrder",
  "stop-color": "stopColor",
  "stop-opacity": "stopOpacity",
  "stroke-dasharray": "strokeDasharray",
  "stroke-dashoffset": "strokeDashoffset",
  "stroke-linecap": "strokeLinecap",
  "stroke-linejoin": "strokeLinejoin",
  "stroke-miterlimit": "strokeMiterlimit",
  "stroke-opacity": "strokeOpacity",
  "stroke-width": "strokeWidth",
  "vector-effect": "vectorEffect",
  "text-anchor": "textAnchor",
  "dominant-baseline": "dominantBaseline",
  "font-size": "fontSize",
  "font-weight": "fontWeight",
  "font-family": "fontFamily",
  "letter-spacing": "letterSpacing",
  "shape-rendering": "shapeRendering",
};

/** Markup names that React takes unchanged (single lowercase words and SVG names already in React's case). */
export const SAME_NAME = new Set(
  (
    "accept alt as cite cols dir download draggable headers height hidden href id inert lang list max min name " +
    "pattern placeholder rel role rows scope selected size span src start step style target title type value width wrap " +
    "checked disabled multiple open required " +
    // SVG
    "color cx cy d dx dy fill focusable fx fy gradientTransform gradientUnits mask offset opacity patternUnits " +
    "patternContentUnits points preserveAspectRatio r rx ry stroke transform viewBox x x1 x2 y y1 y2 " +
    // camelCase names written as React spells them (rule 4)
    "readOnly tabIndex colSpan maxLength autoComplete inputMode contentEditable spellCheck autoFocus"
  ).split(/\s+/),
);

/** React DOM event props the converter accepts (rule 5). Source names are already camelCase in the pin. */
export const EVENTS = new Set(
  (
    "onClick onDoubleClick onContextMenu onChange onInput onSubmit onReset onInvalid onKeyDown onKeyUp onKeyPress " +
    "onFocus onBlur onMouseDown onMouseUp onMouseEnter onMouseLeave onMouseMove onMouseOver onMouseOut " +
    "onPointerDown onPointerUp onPointerMove onPointerEnter onPointerLeave onPointerCancel onPointerOver onPointerOut " +
    "onGotPointerCapture onLostPointerCapture onTouchStart onTouchEnd onTouchMove onTouchCancel " +
    "onDragStart onDragEnd onDragEnter onDragLeave onDragOver onDrop onScroll onWheel onLoad onError " +
    "onAnimationStart onAnimationEnd onAnimationIteration onTransitionEnd onCopy onCut onPaste"
  ).split(/\s+/),
);

/** React's boolean props: a bare attribute of one of these becomes `={true}` (rule 7). */
export const BOOLEAN_PROPS = new Set(
  (
    "allowFullScreen async autoFocus autoPlay checked controls default defer disabled formNoValidate hidden inert " +
    "itemScope loop multiple muted noModule noValidate open playsInline readOnly required reversed selected"
  ).split(/\s+/),
);

/**
 * Props React's DOM types declare as numbers. A literal value that is a plain number (its own canonical
 * spelling, such as "-1" or "500") is emitted as a number literal: React writes the same attribute text.
 */
export const NUMERIC_PROPS = new Set(
  (
    "tabIndex colSpan rowSpan maxLength minLength rows cols size span start " +
    "aria-valuemin aria-valuemax aria-valuenow aria-level aria-setsize aria-posinset " +
    "aria-colcount aria-colindex aria-colspan aria-rowcount aria-rowindex aria-rowspan"
  ).split(/\s+/),
);

/** True when `s` is a finite number written exactly as JavaScript prints it, so `{s}` renders the same text. */
export function isPlainNumber(s) {
  return /^-?\d+(\.\d+)?$/.test(s) && String(Number(s)) === s;
}

/** Attributes that only steer the design tool's streaming preview or editor (B10): never emitted. */
export function isToolAttribute(name) {
  return name === "hint-placeholder-val" || name === "hint-placeholder-count" || name === "hint-size" || name.startsWith("data-dc-") || name === "sc-name";
}

/** Attribute names the pin must never use (SPEC 2.1, "absent"). */
export function isForbiddenAttribute(name) {
  return (
    name === "ref" ||
    name === "key" ||
    /^dangerouslysetinnerhtml$/i.test(name) ||
    name.startsWith("style-") ||
    name.startsWith("data-keyframes-") ||
    name.startsWith("sc-camel-")
  );
}

/** A camelCase source name the parser would lowercase (rule 4): lowercase letters, then a capital. */
export const CAMEL = /^[a-z]+[A-Z][A-Za-z0-9]*$/;

/**
 * The React prop name of one markup attribute, or null when the converter does not know it.
 * `source` is the name as written in the file, `parsed` the parser's (lowercased, SVG-adjusted) name.
 */
export function reactName(source, parsed) {
  if (source.startsWith("aria-") || source.startsWith("data-")) return parsed;
  if (CAMEL.test(source)) {
    if (source.startsWith("on")) return EVENTS.has(source) ? source : null;
    return SAME_NAME.has(source) || Object.values(REACT_NAME).includes(source) ? source : null;
  }
  if (/^on/i.test(parsed) && parsed.length > 2 && /^on[a-z]+$/.test(parsed)) return null; // lowercase on… is an error (rule 5)
  if (parsed in REACT_NAME) return REACT_NAME[parsed];
  if (SAME_NAME.has(parsed)) return parsed;
  return null;
}

/**
 * Split an inline style string into [property, value] pairs (rule 8). Splits on `;` outside quotes and
 * parentheses, then at the first `:`. Custom properties keep their name; others are camelCased the way
 * React expects (`-webkit-x` to `WebkitX`, `-ms-x` to `msX`). Throws on `!important` (B5).
 */
export function splitStyle(text) {
  const decls = [];
  let cur = "";
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && i + 1 < text.length) cur += text[++i];
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === ";" && depth === 0) {
      decls.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  decls.push(cur);
  const out = [];
  for (const d of decls) {
    const c = d.indexOf(":");
    if (c < 0) continue;
    const name = d.slice(0, c).trim();
    const value = d.slice(c + 1).trim();
    if (!name) continue;
    if (/!\s*important/i.test(value)) throw new Error(`!important in inline style (${name})`);
    out.push([styleKey(name), value]);
  }
  return out;
}

/** React style key of a CSS property name. */
export function styleKey(name) {
  if (name.startsWith("--")) return name;
  if (name.startsWith("-ms-")) name = "ms-" + name.slice(4);
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

/** True when an inline style holds `;` inside quotes or parentheses (the verifier counts these; SPEC 2.1). */
export function styleHasNestedSemicolon(text) {
  let depth = 0;
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
      else if (ch === ";") return true;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth = Math.max(0, depth - 1);
    else if (ch === ";" && depth > 0) return true;
  }
  return false;
}

/** HTML void elements: emitted self-closed. */
export const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));

/** Tags renamed before parsing so the parser keeps `sc-if`/`sc-for` where they are written (rule 3). */
export const RAW_TAGS = ["select", "table", "tbody", "thead", "tfoot", "tr", "td", "th", "caption"];
export const RAW_PREFIX = "x-port-";

/** Tags the template must never hold (SPEC 2.1, B9). */
export const FORBIDDEN_TAGS = new Set("script style link meta title template base iframe object embed helmet dc-import x-import".split(" "));
