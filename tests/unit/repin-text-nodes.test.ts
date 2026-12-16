import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { parse, type DefaultTreeAdapterMap } from "parse5";
import { describe, expect, it } from "vitest";

import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import { boardLogic } from "./rewritten-logic";

// A25a re-pin rule: a text hole replaces a WHOLE text node, all the text between two element boundaries, never part of one.
// A hole next to literal text in the same run renders as several text nodes, and Chromium shapes the glyphs across them differently: the
// first re-pin moved 43 pixels in the clocks banner ("SD {{sd}} · FTC {{ftc}}") on every Dashboard case of the pixel gate.
// Two guards: (1) the generated source, where every hole is alone between two tags, so the JSX has the one child the design's text had;
// (2) the sample board rendered by the design's own logic, where each text hole is a lone span.sc-interp between two tags, holding the old run.
interface Board {
  file: string;
  /** Where the generated source lives, when it is not app/ui/generated/_pages/<file>.tsx (a board with no shell column, "bare"). */
  source?: string;
  holes: string[];
  /** Runs the sample board renders as a lone span.sc-interp between two tags. */
  lone: string[];
  /** Assertions on the rendered sample that only this board has. */
  extra?: (html: string) => void;
  /** Design text that must stay literal because a rule would restyle a wrapper there (or, for Pipeline, because it is not a data value). */
  literals?: string[];
  /** Rules that reach a hole's wrapper and cannot show (named, approved exemptions). */
  exempt?: Record<string, string[]>;
}
// Dashboard: the clocks banner's SD and FTC runs (pgBannerSd, pgBannerFtc) and the Paperwork dates card's "times are Central" line
// (pgDatesSub) are holes since the A26 spike: the rules ".sv-leg span" became ".sv-leg > span", which styles the banner's own span and not a
// hole's wrapper inside it (guard 3 below). The week agenda's "Now 10:12" is the hole pgNowMark since A25b
// (coordinator, 2026-12-10): its rule is ".sv-agnow > span", which styles the pill and not the wrapper inside it.
// Pipeline (A27a re-pin, coordinator 2026-12-10): the date line and "As of 10:12 am" are the only holes; "Front end", "Back end" and
// "All 12 steps" stay the design's literal text. The as-of span is hidden in the sample (pgAsOf false), so only the source guard sees it.
const BOARDS: Board[] = [
  {
    file: "Artboard-brj7",
    holes: ["pgDateLine", "pgProdPeriod", "pgBoardHead", "pgNowLabel", "pgNowTime", "pgNowMark", "pgRevHead", "pgMatchWhat", "pgMatchBooking", "pgClockBanner?.job", "pgBannerSd", "pgBannerFtc", "pgDatesSub"],
    lone: ["P-1039", "Saturday, November 14 · 10:12 am Central", "Nov 1–14 vs all of October", "Leaderboard, November", "Now 10:12", "10:12", " Mon 2:10 pm · ", " Tue 11:59 pm", "Soonest first · times are Central"],
    extra: (html) => {
      // The banner: the job number and the two runs are whole-text-node holes, each a lone span.sc-interp between two tags (A26 spike).
      expect(html).toContain('<b class="sv-num"><span class="sc-interp">P-1039</span></b> can cancel until <abbr title="South Dakota right to cancel, the state window">SD</abbr><span class="sc-interp"> Mon 2:10 pm · </span><abbr title="FTC cooling-off, the federal window">FTC</abbr><span class="sc-interp"> Tue 11:59 pm</span></span>');
    },
  },
  {
    file: "Pipeline",
    holes: ["pgDateLine", "pgAsOfText"],
    lone: ["Saturday, November 14 · 10:12 am Central"],
    literals: [">Front end<", ">Back end<", ">All 12 steps<"],
  },
  {
    // A41b re-pin (coordinator, 2026-12-10): the date line and the two "As of 10:12 am" stamps. The stamps show only offline (pgAsOf, off in A41b), so only the
    // source guard sees them. Every other literal on the board is a fixed word of the design; its "14"s are svg sizes, not text.
    file: "Maps",
    holes: ["pgDateLine", "pgAsOfText"],
    lone: ["Saturday, November 14 · 10:12 am Central"],
  },
  {
    // A28 P2 re-pin (coordinator, 2026-12-10): the drawn sample job's name, address and job number as holes. The attribute holes (the thumb's and the
    // two roof sections' aria-labels, the four hrefs) are whole attribute values and are checked by the bundle test. The two section sizes stay literal.
    file: "Survey2-Project",
    holes: ["pgStreet", "pgThumbText", "pgAskText", "pgReplyLabel", "pgStillLine"],
    lone: ["W Kestrel Ct", "House: 12 photos, roof plan", "Pat Lindgren asked: “Signed the agreement yesterday. When can you start?”"],  // the reply label and the "still waiting" line show only while editing or after sending: the source guard sees them
    // ".pg-secl span{display:block}" reaches a wrapper inside the section links' span.pg-mono, so the two sizes stay the design's text.
    literals: ['<span class="pg-mono">14.60 sq · 6.00/12</span>', '<span class="pg-mono">8.20 sq<br>4.00/12</span>'],
  },
  {
    // A29 re-pin (2026-12-10): the offline banner and contact-log as-of lines, the stale-edit alert (every copy, one key) and the storm card's
    // three runs. The as-of lines and the alert are hidden in the sample; the storm runs show. ".pg-stl li/b" are plain rules (no span/*).
    file: "Project-Lead",
    holes: ["pgAsOfText", "pgLogAsOfText", "pgStaleText", "pgStHitB", "pgStHitT", "pgStRadarT", "pgSpNote"],
    lone: ["Times are Central. Business minutes count Mon to Fri 8:00 to 5:30 and Sat 9:00 to 5:00.", "Hail reported 1.4 km away on Fri Nov 13", " · 1.25 in reported · early report", "Radar estimate above zero at this spot on Nov 13: any size, even a trace. "],
  },
  {
    // A31a R re-pin (coordinator, 2026-12-10): the sample job's street, name and job number, the preparer's and the setter's names, the "As of" time and the
    // sent-for-approval time as holes; the five drawn-sample cards and the warranty fieldset behind show keys (pgShowPlan, pgShowScale, pgShowInsp,
    // pgShowAsk, pgShowMat, pgWarrShow). The fix-up added pgPrAdjShow (the prepare sheet's engine-less "Adjustments, Owner only" fieldset) and pgTpFloorShow (the typed-price sheet's margin-floor row), and
    // holes for the steep add-on's label, the typed-price fold's rule sentence and the floor row's text. The attribute holes (four placeholders and hrefs, two placeholders) are whole attribute values.
    file: "Survey2-Quote",
    holes: ["pgPlanStreet", "pgInspLink", "pgAskWho", "pgReturnLabel", "pgHoldRepText", "pgSubSentText", "pgAsOfText", "pgOhChip", "pgAccVer", "pgPrStLab", "pgFoldText", "pgTpFloorText"],
    lone: [],  // each sits in a branch the sample board does not draw (a sheet, a card behind its key, a role's control): the source guard sees them
  },
  {
    // A30 T1 re-pin (coordinator, 2026-12-10): "As of 10:12 am" (shown only offline) and the stale-edit alert in the page's seven sheets. Neither shows in
    // the sample (pgAsOf and kitStale are false), so only the source guard sees them. The kit's and the shell's own copies of the alert stay the design's text.
    file: "Project-Measure",
    holes: ["pgAsOfText", "pgStaleText"],
    lone: [],
  },
  {
    // A35a P2 re-pin (coordinator, 2026-12-10): the drawn sample job's own sentences, dates and times as holes. The two attribute holes (the sheets'
    // day placeholders pgPlDate and pgPlDay) are whole attribute values and are checked by the bundle test. The stale-edit banners are drawn only on a
    // conflict, and the Sales line, the Owner override note, "As of" and the price source note only in a story or role the sample board does not
    // open: the source guard sees them.
    file: "Project-Materials",
    holes: ["pgPlaceReadText", "pgOvrNote", "pgWarnHead", "pgWarnPrcText", "pgWarnStrip", "pgAsOfText", "pgPriceMetaText", "pgStaleLine", "pgStaleOrder", "pgStaleDel", "pgStaleSup", "pgStaleCosts"],
    lone: ["Warnings from quote v2", "Starter strip rounds up to a full bundle."],
  },
  {
    // A42b T0 re-pin (coordinator, 2026-12-10): the date line, the list's "As of" stamp (offline only), the licence hint, the building-index line and the
    // CSV popup's four lines that would be untrue live (door result, notes, the credit line, "Never in the file: names, phones or emails"). The popup and the
    // disclosure are closed in the sample, so the source guard sees most of them.
    file: "Canvass",
    holes: ["pgDateLine", "pgAsOfText", "pgLicHint", "pgIndexLine", "pgCsvResult", "pgCsvNotes", "pgCsvCredit", "pgCsvNever"],
    lone: ["Saturday, November 14 · 10:12 am Central"],
  },
  {
    // A43b re-pin (coordinator, 2026-12-12): the five "As of 10:12 am" stamps (offline only), the store's name and the page note's run (the daily check the app does not run), the
    // recipe tab's sentence, caption and last column heading (the sample job P-1036), the price history's note, the stale-edit alert in the four sheets and the import sheet's
    // "<file> · 11 rows" line. The stamps, the alert, the history note and the import line are not drawn in the sample, so only the source guard sees them.
    file: "Pricebook",
    holes: ["pgAsOfText", "pgStoreT", "pgNoteText", "pgRecipeNote", "pgRecipeCap", "pgRecipeCol", "pgHistNote", "pgStaleText", "pgImp?.fileLine"],
    lone: ["West store", "Prices are entered by hand or imported from a file. Last daily check 5:00 am: no price list to read."], // the recipe tab's three are behind the Recipe tab: the source guard sees them
  },
  {
    // A47 P2 re-pin (coordinator, 2026-12-10): the date line, the "As of 10:12 am" stamp (offline only) and the three sentences that say "90 days" (the
    // Archive note, the Deleted explanation and the "older" chip), which the page builds from the server's restore window. The tabs, the stamp and the
    // chip are not drawn in the sample's first tab, so only the source guard sees all but the date line.
    file: "Index",
    holes: ["pgDateLine", "pgAsOfText", "pgArchiveNote", "pgDeletedNote", "pgOldLabel"],
    lone: ["Saturday, November 14 · 10:12 am Central · Everything on file"],
  },
  {
    // A42c T0 re-pin (coordinator, 2026-12-12): the heading "East side", the map's street label, the order hint and "Times are Central." as holes.
    // The street label is aria-hidden and the board's other texts are bound already; no rule of the sample's sheets reaches a wrapper there.
    file: "Canvass-Phone",
    source: "app/ui/generated/Canvass-Phone.tsx",
    holes: ["pgHeading", "pgMapStreetLabel", "pgOrderHint", "pgTimesHint"],
    lone: ["East side", "S Sycamore Ave", "12 doors in street order. A struck door is Do not knock."],
  },
  {
    // A36a re-pin (coordinator, 2026-12-12): the "As of 10:12 am" stamp (offline only), the nine placeholder days and times (the sheets' inputs), the stale-edit
    // line in the eight page sheets, and every sentence that names the General contractor ("Jaran") or the Owner ("Carson") or the sample job P-1036: the page
    // fills each with the real person's name and the real job number. The placeholders are attributes, so only the source guard names them
    // (they are not text nodes). The sheets and the stamp are not drawn in the sample, so only the source and the CSS guards see them; the lien note renders.
    file: "Project-Production",
    holes: ["pgAsOfText", "pgDecGoText", "pgVersionNote", "pgLienNote", "pgStaleLine", "pgWoPublishLine", "pgDecTitle", "pgDecLegend", "pgNoNote", "pgCoPriceNote", "pgCoAmendNote", "pgWdCountNote", "pgSignTitle", "pgHcTitle"],
    lone: ["Only a day Carson accepts counts toward the lien date."],
  },
  {
    // A37 re-pin (coordinator, 2026-12-13): the "As of 10:12 am" stamp (offline only), the stale-edit line in the seven sheets, the follow-up's due date and the close
    // sheet's "Mon Dec 14" sentence (each holds the follow-up person's name too), the sample job P-1032 in five headings, the review request's sample contact
    // ("Lee Novak · (605) 555-0132", which the page fills with "unknown" or nothing for a role that must not see it), and the sentences that name the Owner
    // ("Carson", "Carson, Allen and Sales") or the customer ("Lee"). The two job links are attributes (no wrapper). The stamp and the sheets are not drawn in
    // the sample, so only the source and the CSS guards see them.
    file: "Project-Closeout",
    holes: ["pgAsOfText", "pgStaleLine", "pgFuDue", "pgCloseNote", "pgTrioTitle", "pgWkTitle", "pgRvTitle", "pgClTitle", "pgRvTo", "pgCertNote", "pgFuNote", "pgCallTitle"],
    lone: [],
  },
  {
    // A36a-1b re-pin (coordinator, 2026-12-13): the sentences on the Payments board that name the Owner ("Carson"): the work-day proposal rule, the hand-over
    // note and the hand-over sheet's draft note, beside the stale-edit line the board already held. The processing fee's aria-label is an attribute (key
    // `feeAria` on the ledger row: no wrapper, so only the generated source shows it). The sheets and the work-day proposal rule (shown only for a proposed day) are not drawn in the sample; the hand-over note renders.
    file: "Project-Payments",
    holes: ["pgStaleLine", "pgHandNote", "pgHoNote", "pgWdPropRule"],
    lone: ["Each hand-over starts as a draft Carson approves, then is marked handed. Reminders never go out by themselves."],
  },
];

describe.each(BOARDS)("every text hole in the $file board is one whole text node (A25a re-pin rule)", (B) => {
  it("the generated source puts each text hole alone between two tags", () => {
    const lines = readFileSync(B.source ?? `app/ui/generated/_pages/${B.file}.tsx`, "utf8").split("\n");
    for (const hole of B.holes) {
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
    const screens = import.meta.glob<{ default: Screen; meta: BoardMeta }>("../../app/ui/generated/*.tsx");
    const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/*.logic.ts");
    const s = await screens[`../../app/ui/generated/${B.file}.tsx`]!();
    const l = { default: await boardLogic(B.file, logics) };
    const html = renderToString(createElement(DcHost, { file: B.file, Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs: "owner" }) }));
    const lone = (run: string) => `><span class="sc-interp">${run}</span><`;
    for (const run of B.lone) expect(html, run).toContain(lone(run));
    B.extra?.(html);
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
const sheetsOf = (file: string) => ["app/styles/tokens.css", "app/styles/shell.css", "app/styles/kit.css", `app/styles/pages/${file}.css`];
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
/** The rules that reach a wrapper, less the inert and exempt ones: "<at> <selector> {body}". */
function offenders(wrapper: El, sheets: string[], hole = "", exempt: Record<string, string[]> = {}): string[] {
  const hits: string[] = [];
  for (const css of sheets) for (const r of flatRules(css)) {
    if (!reaches(r.sel, wrapper)) continue;
    if (INERT.get(`${r.at.replace(/\s+\(/g, " (")}|${r.sel}`.replace(/\s+/g, " ").replace(/\|\s+/, "|")) === r.body.replace(/\s+/g, "")) continue;
    const text = `${r.at ? r.at + " " : ""}${r.sel} {${r.body.slice(0, 60)}}`;
    if (!(exempt[hole] ?? []).includes(text)) hits.push(text);
  }
  return hits;
}

describe.each(BOARDS)("no CSS rule styles a text hole's wrapper span in $file (A25a re-pin rule, pixel-gate fix)", (B) => {
  const sheets = sheetsOf(B.file).map((f) => readFileSync(f, "utf8"));
  const design = readFileSync(`design/canvas/v1/${B.file}.dc.html`, "utf8");
  const NAMES = B.holes.map((h) => h.replace("?.", "."));

  it("every text hole in the design file sits where no rule reaches its wrapper", () => {
    const wrappers = holeWrappers(design, NAMES);
    expect(new Set(wrappers.map((w) => w.name)), "every listed hole is found in the design file").toEqual(new Set(NAMES));
    for (const { name, wrapper } of wrappers) {
      const chain: string[] = [];
      for (let e = wrapper.parent; e; e = e.parent) chain.unshift(e.tag + e.classes.map((k) => "." + k).join(""));
      expect(offenders(wrapper, sheets, name, B.exempt), `${name} under ${chain.slice(-3).join(" > ")}`).toEqual([]);
    }
  });

  it("the texts that are not holes stay the design's literal text", () => {
    // (includes(), not toContain(): a failure would print the whole design file.)
    for (const lit of B.literals ?? []) expect(design.includes(lit), `literal: ${lit}`).toBe(true);
  });
});

// A42b T0s re-pin (coordinator, 2026-12-10): the shell's building drawer P-101 (KIT:SHEETS) holes. They are in the shell, so every board carries them; the
// drawer is closed in every sample, so only the source and the CSS guards see them. The shell's three sheets are the ones every board loads.
describe("the shell's drawer holes (A42b T0s)", () => {
  const SHELL_HOLES = ["kitBdAddrLine", "kitBdClass", "kitBdImagery", "kitBdRadarLine", "kitBdAssignWho", "kitBdNoAddr"];
  it("the generated sheets draw each hole alone between two tags, or after the assignee hole", () => {
    const lines = readFileSync("app/ui/generated/_shell/Sheets.tsx", "utf8").split("\n");
    for (const hole of SHELL_HOLES) {
      const at = lines.flatMap((l, i) => (l.includes(`v.${hole}`) ? [i] : []));
      expect(at.length, `${hole} is in the sheets`).toBe(1);
      const i = at[0]!;
      if (hole === "kitBdAssignWho") expect(lines[i]).toBe('{"Assigned to "}{I(v.kitBd?.assignName)}{I(v.kitBdAssignWho)}');
      else {
        expect(lines[i], `${hole}: the whole line is the one expression`).toBe(`{I(v.${hole})}`);
        expect(lines[i - 1], `${hole}: an element boundary before`).toMatch(/^<[^!]/);
        expect(lines[i + 1], `${hole}: an element boundary after`).toMatch(/^<[^!]/);
      }
    }
  });
  it("the design logic returns the design's own words, and no rule styles a hole's wrapper", () => {
    const shell = readFileSync("design/canvas/v1/_Shell.dc.html", "utf8");
    for (const [hole, text] of [["kitBdAddrLine", "Not in the index"], ["kitBdImagery", "May 3, 2025"], ["kitBdAssignWho", ". Carson assigns buildings."], ["kitBdRadarLine", "Radar history starts Oct 14, 2020; before that, reports only."]] as const) {
      expect(shell.includes(`${hole}: '${text}'`), hole).toBe(true);
    }
    const sheets = ["app/styles/tokens.css", "app/styles/shell.css", "app/styles/kit.css"].map((f) => readFileSync(f, "utf8"));
    // "Assigned to {{kitBd.assignName}}{{kitBdAssignWho}}" is three text nodes already (the assignee hole was there before); it is checked as the lone hole in its paragraph.
    const html = shell.slice(shell.indexOf("<!-- KIT:SHEETS begin -->"), shell.indexOf("<!-- KIT:SHEETS end -->")).replace("Assigned to {{kitBd.assignName}}{{kitBdAssignWho}}", "{{kitBdAssignWho}}");
    const wrappers = holeWrappers(html, SHELL_HOLES);
    expect(new Set(wrappers.map((w) => w.name)), "every listed hole is found in the design file").toEqual(new Set(SHELL_HOLES));
    for (const { name, wrapper } of wrappers) expect(offenders(wrapper, sheets, name), name).toEqual([]);
  });
});

describe("the CSS guard", () => {
  it("the week agenda's marker pill is styled by a child rule, so pgNowMark's wrapper stays plain (A25b)", () => {
    const design = readFileSync("design/canvas/v1/Artboard-brj7.dc.html", "utf8");
    const page = readFileSync("app/styles/pages/Artboard-brj7.css", "utf8");
    expect(design.includes('<li class="sv-agnow"><span class="sv-tab">{{pgNowMark}}</span></li>')).toBe(true);
    for (const css of [design, page]) {
      expect(css.includes(".sv-agnow > span{")).toBe(true);
      expect(css.includes(".sv-agnow span")).toBe(false);
    }
  });
  it("the clocks banner's rules are child rules, so pgBannerSd, pgBannerFtc and the job hole's wrappers stay plain (A26 spike)", () => {
    const design = readFileSync("design/canvas/v1/Artboard-brj7.dc.html", "utf8");
    const page = readFileSync("app/styles/pages/Artboard-brj7.css", "utf8");
    expect(design.includes("</abbr>{{pgBannerSd}}<abbr")).toBe(true);
    for (const css of [design, page]) {
      expect(css.includes(".sv-leg > span{min-width:0}")).toBe(true);
      expect(css.includes(".sv-leg > span{white-space:normal}")).toBe(true);
      expect(css.includes(".sv-leg span")).toBe(false);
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
});
