import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import { describe, expect, it } from "vitest";

import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";

// A25a re-pin rule: a text hole replaces a WHOLE text node, all the text between two element boundaries, never part of one.
// A hole next to literal text in the same run renders as several text nodes, and Chromium shapes the glyphs across them differently: the
// first re-pin moved 43 pixels in the clocks banner ("SD {{sd}} · FTC {{ftc}}") on every Dashboard case of the pixel gate.
// Two guards: (1) the generated source, where every hole is alone between two tags, so the JSX has the one child the design's text had;
// (2) the sample board rendered by the design's own logic, where each text hole is a lone span.sc-interp between two tags, holding the old run.
const HOLES = [
  "pgDateLine", "pgProdPeriod", "pgBoardHead", "pgNowLabel", "pgNowTime", "pgRevHead", "pgMatchWhat", "pgMatchBooking", "pgClockBanner?.job",
];
// Not holes, on purpose: the clocks banner's SD and FTC runs and the week agenda's "Now 10:12" stay the design's literal text, because
// ".sv-leg span" and ".sv-agnow span" in the page CSS would style a wrapper span (guard 3 below). A25b gives them data.

describe("every text hole in the Dashboard board is one whole text node (A25a re-pin rule)", () => {
  it("the generated source puts each text hole alone between two tags", () => {
    const lines = readFileSync("app/ui/generated/_pages/Artboard-brj7.tsx", "utf8").split("\n");
    for (const hole of HOLES) {
      const at = lines.flatMap((l, i) => (l.includes(`v.${hole}`) ? [i] : []));
      expect(at.length, `${hole} is in the page`).toBeGreaterThan(0);
      for (const i of at) {
        expect(lines[i], `${hole}: the whole line is the one expression`).toBe(`{I(v.${hole})}`);
        expect(lines[i - 1], `${hole}: an element boundary before`).toMatch(/^<[^!]/);
        expect(lines[i + 1], `${hole}: an element boundary after`).toMatch(/^<[^!]/);
      }
    }
  });

  it("the sample board renders the design's runs as lone text nodes between tags", async () => {
    const screens = import.meta.glob<{ default: Screen; meta: BoardMeta }>("../../app/ui/generated/Artboard-brj7.tsx");
    const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/Artboard-brj7.logic.ts");
    const s = await screens["../../app/ui/generated/Artboard-brj7.tsx"]!();
    const l = await logics["../../app/ui/legacy/Artboard-brj7.logic.ts"]!();
    const html = renderToString(createElement(DcHost, { file: "Artboard-brj7", Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs: "owner" }) }));
    const lone = (run: string) => `><span class="sc-interp">${run}</span><`;
    for (const run of [
      "P-1039", "Saturday, November 14 · 10:12 am Central", "Nov 1–14 vs all of October",
      "Leaderboard, November", "Now 10:12", "10:12",
    ]) expect(html, run).toContain(lone(run));
    // The banner's two runs stay the design's literal text, with no wrapper span in them; only the job number is a hole.
    expect(html).toContain('<b class="sv-num"><span class="sc-interp">P-1039</span></b> can cancel until <abbr title="South Dakota right to cancel, the state window">SD</abbr> Mon 2:10 pm · <abbr title="FTC cooling-off, the federal window">FTC</abbr> Tue 11:59 pm</span>');
    // No hole's text sits beside a React text-node separator.
    for (const m of html.match(/[^<>]{0,40}<!-- -->[^<>]{0,40}/g) ?? []) expect(m).not.toMatch(/10:12|November|Nov 1/);
  });
});

// ---- Guard 3: no page or shared CSS rule may style a hole's wrapper (A25a pixel-gate fix) ----
// A hole renders as <span class="sc-interp">text</span>, an extra span that the design's literal text did not have. A rule written for the
// design's own spans (".sv-agnow span{pill}", ".sv-leg span{...}") then styles the wrapper too: the first re-pin drew the week view's "Now"
// label as a second pill (case dashboard-week-1440x900, 892 px). So every text hole must sit where no rule ending in `span`, `*` or a bare
// pseudo-class can reach its wrapper; a hole that does stays the design's literal text (the test below names those).
// Checked: the four sheets the sample build loads for this board (app/sample/root.tsx: tokens, shell, kit; app/sample/screen.tsx: the page
// sheet; fonts.css has @font-face only). Selectors are matched on the design file's own tree (sc-if and sc-for are transparent), by tag,
// class, id and combinator; attribute and pseudo-class conditions are ignored, so a rule can only be over-reported, never missed.
type Node5 = DefaultTreeAdapterMap["element"];
interface El { tag: string; classes: string[]; id: string; parent: El | null; before: El[] }
const SHEETS = ["app/styles/tokens.css", "app/styles/shell.css", "app/styles/kit.css", "app/styles/pages/Artboard-brj7.css"];
/** Rules every element matches and a text wrapper cannot show: the reduced-motion reset (transition, animation, scroll-behavior) and the selection colours. */
const RESET = "transition:none!important;animation:none!important;scroll-behavior:auto!important";
const INERT = new Map<string, string>([
  ["@media (prefers-reduced-motion:reduce)|*", RESET],
  ["@media (prefers-reduced-motion:reduce)|*::before", RESET],
  ["@media (prefers-reduced-motion:reduce)|*::after", RESET],
  ["|::selection", "background:var(--selection);color:var(--ink)"],
]);

/** A sheet's rules as { at: the enclosing at-rule preludes, sel, body }, one per comma-separated selector. */
function flatRules(css: string, at = ""): Array<{ at: string; sel: string; body: string }> {
  const t = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Array<{ at: string; sel: string; body: string }> = [];
  let i = 0;
  while (i < t.length) {
    const open = t.indexOf("{", i);
    if (open < 0) break;
    const prelude = t.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < t.length && depth) { if (t[j] === "{") depth++; else if (t[j] === "}") depth--; j++; }
    const body = t.slice(open + 1, j - 1).trim();
    if (/^@(media|supports|container|layer)\b/.test(prelude)) out.push(...flatRules(body, at + prelude.replace(/\s+/g, " ") + " "));
    else if (!prelude.startsWith("@")) {
      let d = 0, from = 0;
      for (let k = 0; k <= prelude.length; k++) {
        const c = prelude[k];
        if (c === "(" || c === "[") d++; else if (c === ")" || c === "]") d--;
        else if ((c === "," && d === 0) || k === prelude.length) { out.push({ at: at.trim(), sel: prelude.slice(from, k).trim(), body }); from = k + 1; }
      }
    }
    i = j;
  }
  return out;
}

interface Compound { tag: string; classes: string[]; id: string; attrs: boolean; root: boolean; any: Compound[] | null }
/** The plain parts of one compound selector's text: tag, classes, id; `[attr]` and `:root` noted; `:is()` and `:where()` as alternatives. */
function compoundOf(text: string): Compound {
  const any = [...text.matchAll(/:(?:is|where)\(([^)]*)\)/g)].flatMap((m) => m[1]!.split(",").map((a) => compoundOf(a.trim().split(/[\s>+~]+/).pop()!)));
  const plain = text.replace(/:(?:is|where|not|has)\([^)]*\)/g, "").replace(/\[[^\]]*\]/g, "").replace(/::?[\w-]+(\([^)]*\))?/g, "");
  return {
    tag: plain.match(/^[\w*-]+/)?.[0] ?? "*", classes: [...plain.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!), id: plain.match(/#([\w-]+)/)?.[1] ?? "",
    attrs: /\[[^\]]*\]/.test(text.replace(/:(?:is|where|not|has)\([^)]*\)/g, "")), root: /:root\b/.test(text), any: any.length ? any : null,
  };
}
/** A selector as compounds joined by combinators (" ", ">", "+", "~"). */
function parseSelector(sel: string): { compounds: Compound[]; combs: string[] } {
  const compounds: Compound[] = [], combs: string[] = [];
  let cur = "", d = 0, pend = "";
  for (const c of sel.trim()) {
    if (c === "(" || c === "[") d++; else if (c === ")" || c === "]") d--;
    if (d === 0 && /[\s>+~]/.test(c)) { if (cur) { compounds.push(compoundOf(cur)); cur = ""; pend = ""; } if (c !== " ") pend = c; continue; }
    if (!cur && compounds.length) combs.push(pend || " ");
    cur += c; pend = "";
  }
  if (cur) compounds.push(compoundOf(cur));
  return { compounds, combs };
}

/** `strict` for the wrapper itself, whose only attribute is its class; an ancestor's attribute and state conditions are assumed to hold. */
const inCompound = (c: Compound, e: El, strict: boolean): boolean => {
  if (!((c.tag === "*" || c.tag === e.tag) && c.classes.every((k) => e.classes.includes(k)) && (!c.id || c.id === e.id))) return false;
  if (strict && (c.attrs || c.root)) return false;
  return !strict || !c.any || c.any.some((a) => inCompound(a, e, true));
};

/** Does the rule's selector reach `wrapper` (a span.sc-interp placed as the last child of its parent)? */
function reaches(sel: string, wrapper: El): boolean {
  const { compounds, combs } = parseSelector(sel);
  const up = (k: number, e: El): boolean => {
    if (!inCompound(compounds[k]!, e, e === wrapper)) return false;
    if (k === 0) return true;
    const comb = combs[k - 1]!;
    if (comb === ">") return !!e.parent && up(k - 1, e.parent);
    if (comb === "+") return e.before.length > 0 && up(k - 1, e.before[e.before.length - 1]!);
    if (comb === "~") return e.before.some((b) => up(k - 1, b));
    for (let a = e.parent; a; a = a.parent) if (up(k - 1, a)) return true;
    return false;
  };
  return compounds.length > 0 && up(compounds.length - 1, wrapper);
}

/** Every `{{name}}` that is a whole text node in the markup, as the wrapper span the sample would draw, with its parent chain. */
function holeWrappers(html: string, names: string[]): Array<{ name: string; wrapper: El }> {
  const found: Array<{ name: string; wrapper: El }> = [];
  const elOf = (n: Node5, parent: El | null, before: El[]): El => ({
    tag: n.tagName, classes: (n.attrs.find((a) => a.name === "class")?.value ?? "").split(/\s+/).filter((k) => k && !k.includes("{{")),
    id: n.attrs.find((a) => a.name === "id")?.value ?? "", parent, before,
  });
  /** The element children of `n`, sc-if/sc-for/template looked through. */
  const walk = (n: any, parent: El | null): void => {
    const sibs: El[] = [];
    const visit = (c: any): void => {
      if (c.nodeName === "#text") {
        const m = /^\s*\{\{([\w.]+)\}\}\s*$/.exec(c.value);
        if (m && names.includes(m[1]!) && parent) found.push({ name: m[1]!, wrapper: { tag: "span", classes: ["sc-interp"], id: "", parent, before: [...sibs] } });
        return;
      }
      if (!c.tagName) return;
      if (/^sc-|^template$/.test(c.tagName)) { for (const k of c.content?.childNodes ?? c.childNodes) visit(k); return; }
      if (["script", "style"].includes(c.tagName)) return;
      const e = elOf(c, parent, [...sibs]);
      walk(c, e);
      sibs.push(e);
    };
    for (const c of n.childNodes ?? []) visit(c);
  };
  walk(parse(html), null);
  return found;
}

/**
 * One hole may sit under a rule that reaches its wrapper, with the reason it cannot show: the banner's job number, `<b class="sv-num">` inside
 * the banner's `span`, which production cannot hold as a literal (client-bundle sentinel: "P-1039" in a shipped bundle).
 *   ".sv-leg span{min-width:0}": min-width does not apply to an inline box, and the wrapper is inline.
 *   ".sv-leg span{white-space:normal}" at 640 px and under: the outer span matches the same rule and the b inherits "normal" from it, so the
 *   wrapper computes the value it inherits anyway; nothing between them sets white-space (the sheets above have no rule for it on .sv-num).
 * Measured: the pixel A/B of the Dashboard cases at 1440 and 390 px (docs/changes/2026-12-09-a25a-dashboard.md).
 */
// Approved by the coordinator on 2026-12-10 (pull request 95, merged as 04ebe51); A25b owns the banner when it goes live.
const EXEMPT: Record<string, string[]> = {
  "pgClockBanner.job": [".sv-leg span {min-width:0}", "@media (max-width:640px) .sv-leg span {white-space:normal}"],
};
/** The rules that reach a wrapper, less the inert and exempt ones: "<at> <selector> {body}". */
function offenders(wrapper: El, sheets: string[], hole = ""): string[] {
  const hits: string[] = [];
  for (const css of sheets) for (const r of flatRules(css)) {
    if (!reaches(r.sel, wrapper)) continue;
    if (INERT.get(`${r.at.replace(/\s+\(/g, " (")}|${r.sel}`.replace(/\s+/g, " ").replace(/\|\s+/, "|")) === r.body.replace(/\s+/g, "")) continue;
    const text = `${r.at ? r.at + " " : ""}${r.sel} {${r.body.slice(0, 60)}}`;
    if (!(EXEMPT[hole] ?? []).includes(text)) hits.push(text);
  }
  return hits;
}

describe("no CSS rule styles a text hole's wrapper span (A25a re-pin rule, pixel-gate fix)", () => {
  const sheets = SHEETS.map((f) => readFileSync(f, "utf8"));
  const design = readFileSync("design/canvas/v1/Artboard-brj7.dc.html", "utf8");
  const NAMES = HOLES.map((h) => h.replace("?.", "."));

  it("every text hole in the design file sits where no rule reaches its wrapper", () => {
    const wrappers = holeWrappers(design, NAMES);
    expect(new Set(wrappers.map((w) => w.name)), "every listed hole is found in the design file").toEqual(new Set(NAMES));
    for (const { name, wrapper } of wrappers) {
      const chain: string[] = [];
      for (let e = wrapper.parent; e; e = e.parent) chain.unshift(e.tag + e.classes.map((k) => "." + k).join(""));
      expect(offenders(wrapper, sheets, name), `${name} under ${chain.slice(-3).join(" > ")}`).toEqual([]);
    }
  });

  it("the guard sees the rules it exists for", () => {
    const html = '<ul><li class="sv-agnow"><span class="sv-tab">{{pgNowLabel}}</span></li></ul><p class="a"><b>{{pgMatchWhat}}</b>{{pgMatchBooking}}</p>';
    const [now, what, booking] = holeWrappers(html, ["pgNowLabel", "pgMatchWhat", "pgMatchBooking"]).map((w) => w.wrapper);
    expect(offenders(now!, [".sv-agnow span{color:red}"])).toHaveLength(1);
    expect(offenders(now!, [".sv-agnow > span > span{color:red}", "@media (max-width:640px){li span{x:y}}", "ul *{x:y}", "span:first-child{x:y}"])).toHaveLength(4);
    expect(offenders(now!, [".sv-agnow>span{x:y}", ".other span{x:y}", ".sv-agnow .sv-tab{x:y}", "span.sv-tab{x:y}"])).toEqual([]);
    expect(offenders(booking!, [".a b+span{x:y}"])).toHaveLength(1);
    expect(offenders(what!, [".a b+span{x:y}"])).toEqual([]);
  });

  it("the texts a rule would restyle stay the design's literal text", () => {
    // sv-agnow: ".sv-agnow span" (pill); the banner's runs: ".sv-leg span" (min-width, and white-space at 640 px and under). A25b gives them data.
    // (includes(), not toContain(): a failure would print the whole design file.)
    expect(design.includes('<li class="sv-agnow"><span class="sv-tab">Now 10:12</span></li>'), "sv-agnow literal").toBe(true);
    expect(design.includes('<span><b class="sv-num">{{pgClockBanner.job}}</b> can cancel until <abbr title="South Dakota right to cancel, the state window">SD</abbr> Mon 2:10 pm · <abbr title="FTC cooling-off, the federal window">FTC</abbr> Tue 11:59 pm</span>'), "banner runs literal").toBe(true);
  });
});
