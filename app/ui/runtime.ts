// Helpers the generated screens call (SPEC 4.2). Each one carries one runtime rule of the pinned design,
// so the ported markup renders the same DOM as the design. Real app code: it stays after the design logic is gone.
import { createElement, isValidElement, type CSSProperties, type ReactNode } from "react";

/**
 * The bag a generated screen reads: the board's props plus what its logic's renderVals() returns, and one row
 * of an sc-for list. The fields are not named yet (A3 types them screen by screen), so a field reads as `any`;
 * the screens themselves are typechecked.
 */
export type Bag = Readonly<Record<string, any>>;

/** Rule 1: a text hole. Nothing for null, undefined and booleans; elements and arrays as they are; else a span. */
export function I(x: unknown): ReactNode {
  if (x === null || x === undefined || typeof x === "boolean") return null;
  if (Array.isArray(x) || isValidElement(x)) return x as ReactNode;
  return createElement("span", { className: "sc-interp" }, String(x));
}

/**
 * Rule 1 for a typed value (a customer, an address, a next action, a person's name): the same span as a text hole, marked
 * data-sh-nw so the word walk (app/shell/words.ts) leaves it as it was typed in the person's language. Only for text holes:
 * an attribute (`cat()`) is a string, and a word row never matches the long sentences those hold.
 */
export function typedText(s: string): ReactNode {
  return createElement("span", { className: "sc-interp", "data-sh-nw": "" }, s);
}

/** An attribute built from text and holes: each hole `?? ""`, then joined as text. */
export function cat(...parts: unknown[]): string {
  let s = "";
  for (const p of parts) s += p === null || p === undefined ? "" : String(p);
  return s;
}

/**
 * A design link in a shared shell block (A4): the design file and its fragment, as `hr(v, "Pipeline", "#…")`. The
 * bag's `$link` gives the address: the office layout's is the app's address map (app/shell/links.ts); the bridge's
 * (app/ui/dc.ts, test builds only) writes the design's own link. The element stays a plain `<a href>`.
 */
export function hr(v: Bag, file: string, hash = ""): string | undefined {
  const link = v.$link as ((file: string, hash: string) => string) | undefined;
  return typeof link === "function" ? link(file, hash) : undefined;
}

/** Rule 9: an undefined `value` hole is "" (controlled). */
export function dv<T>(x: T): T | "" {
  return x === undefined ? "" : x;
}

/** Rule 9: an undefined `checked` hole is false (controlled). */
export function dc<T>(x: T): T | false {
  return x === undefined ? false : x;
}

const STYLE_CACHE_MAX = 1024;
const styleCache = new Map<string, CSSProperties>();

/** React style key of a CSS property name (custom properties unchanged). */
export function styleKey(name: string): string {
  if (name.startsWith("--")) return name;
  const n = name.startsWith("-ms-") ? "ms-" + name.slice(4) : name;
  return n.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
}

/** Split an inline style string into declarations: `;` outside quotes and parentheses, then the first `:`. */
export function parseStyle(text: string): CSSProperties {
  const out: Record<string, string> = {};
  let cur = "";
  let depth = 0;
  let quote: string | null = null;
  const flush = () => {
    const c = cur.indexOf(":");
    if (c >= 0) {
      const name = cur.slice(0, c).trim();
      if (name) out[styleKey(name)] = cur.slice(c + 1).trim();
    }
    cur = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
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
      flush();
      continue;
    }
    cur += ch;
  }
  flush();
  return out as CSSProperties;
}

/** Rule 8 for a hole-valued style: a string becomes a style object (cached), an object passes, anything else is no style. */
export function sx(s: unknown): CSSProperties | undefined {
  if (typeof s === "string") {
    let o = styleCache.get(s);
    if (!o) {
      if (styleCache.size >= STYLE_CACHE_MAX) styleCache.delete(styleCache.keys().next().value as string);
      o = parseStyle(s);
      styleCache.set(s, o);
    }
    return o;
  }
  if (s !== null && typeof s === "object") return s as CSSProperties;
  return undefined;
}

const REF_CACHE_MAX = 1024;
const refCache = new Map<string, (el: HTMLElement | SVGElement | null) => void>();

/**
 * B4: a hole-valued style is the element's whole cssText, applied again only when the string changes, so the
 * logic's own writes to `el.style` last until then. One callback per distinct string; React calls a new
 * callback only when the string (and so the callback) changes.
 */
export function cssRef(s: unknown): ((el: HTMLElement | SVGElement | null) => void) | undefined {
  if (typeof s !== "string") return undefined;
  let r = refCache.get(s);
  if (!r) {
    if (refCache.size >= REF_CACHE_MAX) refCache.delete(refCache.keys().next().value as string);
    r = (el) => {
      if (el) el.style.cssText = s;
    };
    refCache.set(s, r);
  }
  return r;
}

/**
 * The twelve stages of the design's stage palette (DESIGN.md, "Stage palette"; A2), in the order of work. Each id
 * names its colour token (`--st-<id>` in app/styles/tokens.css) and its badge symbols in the stage sprite
 * (app/ui/StageSprite.tsx): `rts-<id>` the small cut (14 to 20 px) and `rtr-<id>` the regular cut (22 px and up).
 */
export const STAGES = [
  "opportunity-leads",
  "leads",
  "inspection",
  "quote",
  "proposal",
  "agreement",
  "materials",
  "install",
  "closeout",
  "paid",
  "follow-up",
  "lost-dead",
] as const;
export type Stage = (typeof STAGES)[number];

/** The `href` of a stage's badge in the sprite: `#rts-<id>` small (the default) or `#rtr-<id>` regular. */
export function stageBadge(stage: Stage, cut: "small" | "regular" = "small"): string {
  return `#${cut === "regular" ? "rtr" : "rts"}-${stage}`;
}

/** The colour token of a stage, for a fill or a tree line: `var(--st-<id>)`. */
export function stageColor(stage: Stage): string {
  return `var(--st-${stage})`;
}
