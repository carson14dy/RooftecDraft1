// The port report (SPEC 5.8, 5.9; A1b "Done when"): written to docs/tasks/A1b-port-report.md by npm run port.
// Measures come from the pinned files; the sentence and region lists are found by the patterns below and are
// a reading aid for the tasks that rewrite each screen, not a legal review.
import ts from "typescript";
import { parseFragment } from "parse5";
import { block, bytes } from "./split.mjs";
import { prepare } from "./template.mjs";
import { SHELL_LOGIC_BLOCKS } from "./logic.mjs";

const KB40 = 40000; // "about 40 KB" (plan 4.1), counted as 40,000 bytes

// Sentence patterns
const DAYS =
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen|fifteen|twenty|thirty|forty-five|sixty|ninety)[- ](?:full |whole |business |calendar |working )?days?\b/i;
const LEGAL =
  /\b(?:law|laws|legal|legally|lien|liens|SDCL|statute|codified|FTC|CFR|right to cancel|cancel(?:s|led|lation)?|rescind|rescission|cooling[- ]off|warrant(?:y|ies)|licen[cs]e[ds]?|consent|notice of|regulat\w*|federal|South Dakota|attorney|court|binding|signature|e-sign\w*|ESIGN|UETA|privacy)\b/i;
const CREDIT =
  /(?:©|\(c\)|OpenStreetMap|OpenFreeMap|OpenMapTiles|\bdata (?:from|by|courtesy|source)|\bsources?:|courtesy of|City of Sioux Falls|NOAA|National Weather Service|\bNWS\b|\bSPC\b|Storm Prediction|MRMS|USGS|Census|footprints?|imagery|\bEsri\b|attribution|contributors|Overture)/i;

function classify(s) {
  const k = [];
  if (LEGAL.test(s)) k.push("legal");
  if (DAYS.test(s)) k.push("days");
  if (CREDIT.test(s)) k.push("credit");
  return k;
}

/** Literal text runs of a markup fragment, holes shown as {path}; one run per element's direct text. */
function markupRuns(text) {
  const frag = parseFragment(prepare(text));
  const runs = [];
  const walk = (n) => {
    const kids = n.content ? n.content.childNodes : n.childNodes || [];
    let cur = "";
    let prevEl = false;
    for (const c of kids) {
      if (c.nodeName === "#text") {
        cur += c.value;
        prevEl = false;
      } else if (c.tagName && ["b", "i", "em", "strong", "span", "a", "abbr", "time", "s", "kbd", "wbr", "br"].includes(c.tagName)) {
        cur += (prevEl ? " " : "") + inlineText(c);
        prevEl = true;
      } else {
        prevEl = false;
        if (cur.trim()) runs.push(cur);
        cur = "";
        if (c.tagName) walk(c);
      }
    }
    if (cur.trim()) runs.push(cur);
  };
  walk(frag);
  return runs.map((r) => r.replace(/\{\{\s*([^}]+?)\s*\}\}/g, "{$1}").replace(/\s+/g, " ").trim()).filter((r) => /[A-Za-z]{3}/.test(r));
}
function inlineText(n) {
  let s = "";
  let prevEl = false;
  for (const c of n.childNodes || []) {
    if (c.nodeName === "#text") {
      s += c.value;
      prevEl = false;
    } else if (c.tagName && c.tagName !== "sc-if" && c.tagName !== "sc-for") {
      s += (prevEl ? " " : "") + inlineText(c);
      prevEl = true;
    }
  }
  return s;
}

/** String literals of a logic text (template strings with their holes shown as {…}). */
function logicStrings(text, classBody) {
  const src = classBody ? `class __X {\n${text}\n}` : text;
  const sf = ts.createSourceFile("x.js", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const out = [];
  const visit = (n) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.push(n.text);
    else if (ts.isTemplateExpression(n)) {
      out.push(n.head.text + n.templateSpans.map((s) => "{…}" + s.literal.text).join(""));
      return;
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out.filter((s) => s.length >= 12 && / /.test(s) && /[A-Za-z]{3}/.test(s) && !/^[.#\[\w-]+(?:\s*[,>]\s*[.#\[\w-]+)*$/.test(s));
}

/** Fixed sentences of a block of text runs that state a legal rule, a number of days or a data credit. */
function sentences(runs) {
  const seen = new Map();
  for (const r of runs) {
    for (const s of r.split(/(?<=[.!?])\s+(?=[A-Z"(])/)) {
      const t = s.trim();
      if (t.length < 8) continue;
      const k = classify(t);
      if (k.length && !seen.has(t)) seen.set(t, k);
    }
  }
  return [...seen].map(([text, kinds]) => ({ text, kinds }));
}

/** First-use regions of a markup fragment: each sc-if on a first-use value and the region it sits in. */
function firstUseRegions(text) {
  const frag = parseFragment(prepare(text));
  const ids = new Map();
  const collect = (n) => {
    if (n.attrs) {
      const id = n.attrs.find((a) => a.name === "id");
      if (id && !id.value.includes("{{")) ids.set(id.value, inlineAll(n));
    }
    for (const c of n.content ? n.content.childNodes : n.childNodes || []) collect(c);
  };
  collect(frag);
  const label = (n) => {
    if (!n.attrs) return null;
    const lb = n.attrs.find((a) => a.name === "aria-labelledby");
    if (lb && ids.has(lb.value.split(" ")[0])) return ids.get(lb.value.split(" ")[0]);
    const al = n.attrs.find((a) => a.name === "aria-label");
    if (al) return al.value;
    return null;
  };
  const out = [];
  const walk = (n, stack) => {
    if (n.tagName === "sc-if") {
      const v = (n.attrs.find((a) => a.name === "value") || { value: "" }).value;
      const path = v.replace(/[{}\s]/g, "");
      const firstChild = (n.childNodes || []).find((c) => c.tagName);
      const cls = firstChild && (firstChild.attrs.find((a) => a.name === "class") || { value: "" }).value;
      if (/first/i.test(path) || /\bfirst\b|-first\b/.test(cls || "")) {
        let where = firstChild && label(firstChild);
        if (!where && firstChild) {
          const h = findHeading(firstChild);
          if (h) where = h;
        }
        for (let i = stack.length - 1; !where && i >= 0; i--) where = label(stack[i]) || (["section", "aside", "article"].includes(stack[i].tagName) ? findHeading(stack[i]) : null);
        out.push({ path, region: clean(where || "(page)") });
      }
    }
    for (const c of n.content ? n.content.childNodes : n.childNodes || []) walk(c, n.tagName ? [...stack, n] : stack);
  };
  walk(frag, []);
  return out;
}
function inlineAll(n) {
  let s = "";
  for (const c of n.childNodes || []) s += c.nodeName === "#text" ? c.value : inlineAll(c);
  return s;
}
function findHeading(n) {
  for (const c of n.childNodes || []) {
    if (/^h[1-4]$/.test(c.tagName || "")) return inlineAll(c);
    if (c.tagName && c.tagName !== "sc-for") {
      const h = findHeading(c);
      if (h) return h;
    }
  }
  return null;
}
const clean = (s) => s.replace(/\{\{\s*([^}]+?)\s*\}\}/g, "{$1}").replace(/\s+/g, " ").trim();

/** CSS rules of a sheet as [selector-with-context, body] (top level and inside at-rules). */
export function cssRules(text) {
  const t = text.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = [];
  const parse = (s, ctx) => {
    let i = 0;
    while (i < s.length) {
      const open = s.indexOf("{", i);
      if (open < 0) break;
      const sel = s.slice(i, open).trim();
      let depth = 1;
      let j = open + 1;
      while (j < s.length && depth) {
        if (s[j] === "{") depth++;
        else if (s[j] === "}") depth--;
        j++;
      }
      const body = s.slice(open + 1, j - 1);
      if (sel.startsWith("@media") || sel.startsWith("@supports") || sel.startsWith("@container") || sel.startsWith("@layer")) parse(body, ctx + sel + " ");
      else if (!sel.startsWith("@")) for (const one of sel.split(",")) rules.push([ctx + one.trim(), body.trim()]);
      i = j;
    }
  };
  parse(t, "");
  return rules;
}

const fmt = (n) => n.toLocaleString("en-US");
const esc = (s) => s.replace(/\|/g, "\\|").replace(/</g, "&lt;");

export function buildReport({ files, by, stats, shellStats, panelStats, regNames, loadTime, verify, outputs }) {
  const L = [];
  const boards = files.filter((d) => d.name !== "_Shell");
  const shell = by["_Shell.dc.html"];

  // Per-file measures
  const rows = files.map((d) => {
    const pl = block(d.js, "PAGE:LOGIC");
    const panel = d.js.find((b) => b.name === "PANEL:CUSTOMER");
    const pageLogic = bytes(pl.body) - (panel ? bytes(panel.body) : 0);
    const docs = d.js.find((b) => b.name === "PAGE:DOCS");
    const pageConst = bytes(block(d.js, "PAGE").body);
    const cssPanel = d.css.find((b) => b.name === "PANEL:CUSTOMER");
    const pageCss = bytes(block(d.css, "PAGE:STYLE").body) - (cssPanel ? bytes(cssPanel.body) : 0);
    const pc = block(d.html, "PAGE:CONTENT");
    const pp = block(d.html, "PAGE:POPUPS");
    const nestedShared = d.html.filter((b) => b.depth > 0).reduce((n, b) => n + bytes(b.body), 0);
    const pageMarkup = bytes(pc.body) + bytes(pp.body) - nestedShared;
    const s = stats[d.name].stats;
    const shared = [docs ? `PAGE:DOCS ${fmt(bytes(docs.body))}` : null, panel ? `PANEL:CUSTOMER ${fmt(bytes(panel.body))} logic, ${fmt(bytes(cssPanel.body))} style` : null].filter(Boolean).join(", ");
    return { d, pageLogic, pageConst, pageCss, pageMarkup, s, shared, over: pageLogic > KB40 };
  });

  // Selector collisions between page sheets
  const selMap = new Map();
  for (const d of files) {
    const seen = new Map();
    for (const [sel, body] of cssRules(block(d.css, "PAGE:STYLE").body)) seen.set(sel, (seen.get(sel) ? seen.get(sel) + ";" : "") + body);
    for (const [sel, body] of seen) {
      if (!selMap.has(sel)) selMap.set(sel, new Map());
      selMap.get(sel).set(d.name, body);
    }
  }
  const multi = [...selMap].filter(([, m]) => m.size > 1);
  const differ = multi.filter(([, m]) => new Set(m.values()).size > 1);
  const collideBy = {};
  for (const [, m] of differ) for (const f of m.keys()) collideBy[f] = (collideBy[f] || 0) + 1;

  // Sample names in markup
  const sampleCount = (text) => {
    const runs = text.replace(/<!--[\s\S]*?-->/g, "");
    return {
      job: (runs.match(/\bP-10\d\d\b/g) || []).length,
      lindgren: (runs.match(/Lindgren/g) || []).length,
      larkspur: (runs.match(/Larkspur/g) || []).length,
    };
  };
  const pageMarkupText = (d) => {
    const pc = block(d.html, "PAGE:CONTENT");
    const pp = block(d.html, "PAGE:POPUPS");
    let t = d.template.slice(pc.bodyFrom, pc.bodyTo) + "\n" + d.template.slice(pp.bodyFrom, pp.bodyTo);
    for (const b of d.html.filter((x) => x.depth > 0)) t = t.replace(d.template.slice(b.from, b.to), "");
    return t;
  };

  L.push("# A1b port report");
  L.push("");
  L.push(
    "Generated by `npm run port` from `design/canvas/v1/` (do not edit; `npm run port:check` fails when this file is stale). Sizes are UTF-8 bytes. " +
      "\"Page logic\" is PAGE:LOGIC minus a nested PANEL:CUSTOMER: the number the 40 KB rule of plan 4.1 counts.",
  );
  L.push("");
  L.push("## The canvas checks (`npm run port:verify-canvas`)");
  L.push("");
  for (const c of verify.checks) L.push(`- ${c.ok ? "pass" : "FAIL"}, ${c.id}: ${esc(c.detail)}`);
  L.push("");
  const tot = (k) => Object.values(stats).reduce((n, x) => n + x.stats[k], 0) + Object.values(shellStats).reduce((n, x) => n + x[k], 0) + Object.values(panelStats).reduce((n, x) => n + x[k], 0);
  L.push("## What was converted");
  L.push("");
  L.push(
    `- 29 files: 28 boards and the shell template. Shared markup blocks converted once: ${Object.keys(shellStats).length} shell blocks from \`_Shell\` and the 2 customer panel blocks from \`CustomerDrawer\`.`,
  );
  L.push(
    `- Converted once each: ${fmt(tot("elements"))} elements (${fmt(tot("svg"))} SVG), ${fmt(tot("ifs"))} \`sc-if\`, ${fmt(tot("fors"))} \`sc-for\`, ${fmt(tot("textHoles"))} text holes, ${fmt(tot("attrHoles"))} attribute holes, ${fmt(tot("events"))} event props, ${fmt(tot("keptSpaces"))} kept whitespace texts.`,
  );
  L.push(`- Sample registry: ${regNames.length} top-level names and ${loadTime} load-time statements (DATA, ${fmt(bytes(block(shell.js, "DATA").body))} bytes; test builds only).`);
  L.push(
    `- Shared logic, once for all boards: ${SHELL_LOGIC_BLOCKS.map((n) => `${n} ${fmt(bytes(block(shell.js, n).body))}`).join(", ")}; PAGE:DOCS ${fmt(bytes(block(by["Document.dc.html"].js, "PAGE:DOCS").body))} for 3 boards; PANEL:CUSTOMER ${fmt(bytes(block(by["CustomerDrawer.dc.html"].js, "PANEL:CUSTOMER").body))} for 3 boards.`,
  );
  L.push("");
  L.push("## Page logic per design file");
  L.push("");
  L.push("| File | Layout | Page logic | PAGE const | Shared page logic | Page CSS | Page markup | Holes | `sc-if` | `sc-for` | Events | Board links | Over 40 KB |");
  L.push("|---|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---|");
  for (const r of rows) {
    const h = r.s.textHoles + r.s.attrHoles;
    L.push(
      `| ${r.d.name} | ${stats[r.d.name].layout} | ${fmt(r.pageLogic)} | ${fmt(r.pageConst)} | ${r.shared} | ${fmt(r.pageCss)} | ${fmt(r.pageMarkup)} | ${fmt(h)} | ${fmt(r.s.ifs)} | ${fmt(r.s.fors)} | ${fmt(r.s.events)} | ${fmt(r.s.links)} | ${r.over ? "yes" : ""} |`,
    );
  }
  const b28 = rows.filter((r) => r.d.name !== "_Shell");
  L.push(
    `| **28 boards** | | **${fmt(b28.reduce((n, r) => n + r.pageLogic, 0))}** | ${fmt(b28.reduce((n, r) => n + r.pageConst, 0))} | | ${fmt(b28.reduce((n, r) => n + r.pageCss, 0))} | ${fmt(b28.reduce((n, r) => n + r.pageMarkup, 0))} | | | | | | ${b28.filter((r) => r.over).length} boards |`,
  );
  L.push("");
  const over = b28.filter((r) => r.over).sort((a, b) => b.pageLogic - a.pageLogic);
  L.push(`Over 40 KB of page logic (${over.length} boards; each is split by card or tab under the size rule of plan 4.1): ${over.map((r) => `${r.d.name} ${fmt(r.pageLogic)}`).join(", ")}.`);
  L.push("");

  // Shared markup sizes
  L.push("## Shared markup blocks");
  L.push("");
  L.push("| Block | Generated as | Bytes | Elements | Holes | `sc-if` | `sc-for` | Events |");
  L.push("|---|---|---:|---:|---:|---:|---:|---:|");
  const SB = { "SHELL:SYMBOLS": "Symbols", "SHELL:HEADER": "Header", "SHELL:NAV": "Nav", "SHELL:FOOT": "Foot", "SHELL:RAIL": "Rail", "SHELL:POPUPS": "Popups", "SHELL:KIT": "Kit", "KIT:SHEETS": "Sheets", "KIT:MAP": "KitMap", "KIT:PAPER": "KitPaper", "FRAME:PROJECT": "ProjectFrame" };
  for (const [name, s] of Object.entries(shellStats))
    L.push(`| ${name} | \`_shell/${SB[name]}.tsx\` | ${fmt(s.bytes)} | ${fmt(s.elements)} | ${fmt(s.textHoles + s.attrHoles)} | ${fmt(s.ifs)} | ${fmt(s.fors)} | ${fmt(s.events)} |`);
  for (const [fn, s] of Object.entries(panelStats))
    L.push(`| PANEL:CUSTOMER #${fn === "PanelCustomer" ? 1 : 2} | \`_panels/${fn}.tsx\` | ${fmt(s.bytes)} | ${fmt(s.elements)} | ${fmt(s.textHoles + s.attrHoles)} | ${fmt(s.ifs)} | ${fmt(s.fors)} | ${fmt(s.events)} |`);
  L.push("");

  // Rule 10 and sample names
  L.push("## Canvas gaps the port renders (rule 10)");
  L.push("");
  L.push("A value that starts and ends with a hole is read by the design tool as one hole, so it shows nothing on the canvas. The port renders it as the designer wrote it (no pixel change: a tooltip and a label).");
  L.push("");
  for (const r of rows) for (const x of r.s.rule10) L.push(`- ${r.d.name}, line ${x.line}: \`${x.name}="${esc(x.value)}"\``);
  L.push("");
  L.push("## Sample text written into the markup");
  L.push("");
  L.push(
    "Job numbers and sample names written literally in the markup (text and attribute values), not as holes (SPEC 8, item 3). A generated screen that reaches a production route with one of these fails the sample-name sentinel, so each needs a design change to a hole or the task that wires the page replaces it.",
  );
  L.push("");
  L.push("| Where | `P-10xx` | Lindgren | Larkspur |");
  L.push("|---|---:|---:|---:|");
  const shellSample = sampleCount(SHELL_SHARED_TEXT(shell));
  L.push(`| Shared shell blocks (\`_Shell\`) | ${shellSample.job} | ${shellSample.lindgren} | ${shellSample.larkspur} |`);
  for (const d of files) {
    const c = sampleCount(pageMarkupText(d));
    if (c.job || c.lindgren || c.larkspur) L.push(`| ${d.name} | ${c.job} | ${c.lindgren} | ${c.larkspur} |`);
  }
  L.push("");
  L.push("## Page style selectors shared between boards");
  L.push("");
  L.push(
    `${fmt(multi.length)} page selectors appear in more than one page sheet, ${fmt(differ.length)} of them with different rules, so page sheets are never merged or loaded together (SPEC 5.3). Selectors with different rules, per board: ${Object.entries(collideBy)
      .sort()
      .map(([f, n]) => `${f} ${n}`)
      .join(", ")}.`,
  );
  L.push("");

  // First-use regions
  L.push("## Regions with a first-use state");
  L.push("");
  L.push(
    "Each `sc-if` on a first-use value (the panel state \"first use\" of the tweaks, `pn.first`, or a `…-first` region), with the region it sits in. Shared blocks are listed once.",
  );
  L.push("");
  const fuShared = [];
  for (const [name] of Object.entries(shellStats)) for (const x of firstUseRegions(block(shell.html, name).body)) fuShared.push(`${name}: ${x.region} (\`${x.path}\`)`);
  const drawer = by["CustomerDrawer.dc.html"];
  drawer.html.filter((b) => b.name === "PANEL:CUSTOMER").forEach((b, i) => {
    for (const x of firstUseRegions(b.body)) fuShared.push(`PANEL:CUSTOMER #${i + 1}: ${x.region} (\`${x.path}\`)`);
  });
  L.push(`- **Shared blocks:** ${fuShared.length ? uniq(fuShared).join("; ") : "none"}.`);
  for (const d of files) {
    const xs = uniq(firstUseRegions(pageMarkupText(d)).map((x) => `${x.region} (\`${x.path}\`)`));
    L.push(`- **${d.name}:** ${xs.length ? xs.join("; ") : "none in the page's own markup"}.`);
  }
  L.push("");

  // Type checking of the outputs
  L.push("## Type checking of the generated files");
  L.push("");
  {
    const paths = [...outputs.keys()].filter((p) => /\.tsx?$/.test(p));
    const off = paths.filter((p) => outputs.get(p).includes("// @ts-nocheck"));
    const gen = paths.filter((p) => p.startsWith("app/ui/generated/"));
    L.push(
      `- \`npm run typecheck\` checks all ${gen.length} files under \`app/ui/generated/\` (no \`@ts-nocheck\`): literal numeric attributes are number literals, every \`sc-for\` row and index is typed, and each screen takes \`v: Bag\` (\`app/ui/runtime.ts\`). The bag's fields are not named yet, so a field reads as \`any\` until A3 types each screen's bag.`,
    );
    L.push(
      `- ${off.length} files keep \`// @ts-nocheck\` and are not typechecked: the design logic in \`app/ui/legacy/\` (${off.filter((p) => p.startsWith("app/ui/legacy/")).length}, plain JavaScript from the pin, retired in Stage 2) and the sample registry \`fixtures/canvas/registry.ts\` (${off.filter((p) => p.startsWith("fixtures/")).length}, test builds only).`,
    );
  }
  L.push("");

  // Template words in the outputs
  L.push("## Template words in the generated files");
  L.push("");
  L.push(
    "`tests/unit/design-leftovers.test.ts` keeps the template's words out of the app, and skips the generated files: they are the pin's own words and ship only in test builds. Each hit is a count of lines, named by the word the test looks for (a \"DeYoung Contracting\" line also counts under \"DeYoung\"); the test checks this list against the files, and fails when an app file outside the generated folders imports a generated file that still has a hit. The task that wires a screen removes its words.",
  );
  L.push("");
  {
    const rows = leftoverHits(outputs);
    if (!rows.length) L.push("None found.");
    for (const r of rows) L.push(`- \`${r.path}\`: ${r.hits.map(([what, n]) => `${what} ${n}`).join("; ")}`);
  }
  L.push("");

  // Fixed sentences
  L.push("## Fixed sentences that state a legal rule, a number of days or a data credit");
  L.push("");
  L.push(
    "Literal sentences in the markup and in the logic's string literals, found by pattern (law, lien, cancel, warranty, licence, consent, notice and similar words; a count of days; a data source or credit). `{name}` is a hole and `{…}` a computed part. Each is tagged legal, days or credit. Shared blocks are listed once, under the block. The list is a finding aid for A1b's question 14 and for A32; whether a sentence matches the approved drafts is decided there.",
  );
  L.push("");
  const section = (title, runs) => {
    const ss = sentences(runs);
    L.push(`### ${title} (${ss.length})`);
    L.push("");
    if (!ss.length) L.push("None found.");
    for (const s of ss) L.push(`- [${s.kinds.join(", ")}] ${esc(s.text)}`);
    L.push("");
  };
  section(
    "Shared shell markup",
    Object.keys(shellStats).flatMap((n) => markupRuns(block(shell.html, n).body)),
  );
  section(
    "Shared shell logic",
    SHELL_LOGIC_BLOCKS.flatMap((n) => logicStrings(block(shell.js, n).body, true)),
  );
  section("Sample registry (DATA)", logicStrings(block(shell.js, "DATA").body, false));
  section("Shared document logic (PAGE:DOCS: Customer-Link, Document, Field-Sales)", logicStrings(block(by["Document.dc.html"].js, "PAGE:DOCS").body, true));
  section(
    "Customer panel (PANEL:CUSTOMER: CustomerDrawer, TeamHub, TeamHub-Customers)",
    [
      ...drawer.html.filter((b) => b.name === "PANEL:CUSTOMER").flatMap((b) => markupRuns(b.body)),
      ...logicStrings(block(drawer.js, "PANEL:CUSTOMER").body, true),
    ],
  );
  for (const d of files) {
    const pl = block(d.js, "PAGE:LOGIC");
    const panel = d.js.find((b) => b.name === "PANEL:CUSTOMER");
    let logicText = d.logic.slice(pl.bodyFrom, pl.bodyTo);
    if (panel) logicText = logicText.replace(d.logic.slice(panel.from, panel.to), "");
    section(d.name, [...markupRuns(pageMarkupText(d)), ...logicStrings(logicText, true)]);
  }
  void boards;
  return L.join("\n") + "\n";
}

function uniq(xs) {
  return [...new Set(xs)];
}

function SHELL_SHARED_TEXT(shell) {
  return shell.html
    .filter((b) => b.depth === 0 && !b.name.startsWith("PAGE:"))
    .map((b) => b.body)
    .join("\n");
}

/**
 * The design-leftovers patterns, in the test's order, with a short name each (tests/unit/design-leftovers.test.ts
 * checks the report's list against its own patterns, so the two cannot drift apart).
 */
export const LEFTOVER_PATTERNS = [
  ["Design template", /design template/i],
  ["Example data", /example data/i],
  ["Proposed layout", /proposed layout/i],
  ["Illustrative example", /illustrative example/i],
  ["Example only/property", /example (only|property)\b/i],
  ["DeYoung Contracting", /deyoung contracting/i],
  ["Satellite", /satellite/i],
  ["bell", /\bbell\b|\u{1F514}|notifications?["'`]/iu],
  ["#983e55", /#983e55/i],
  ["#064cff", /#064cff/i],
  ["DeYoung", /deyoung/i],
];

/** Files the leftovers test skips: the generated screens, the design logic and the page styles. The base sheets
 * (app/styles/tokens.css, shell.css, kit.css, A2) and the stage sprite are scanned like the app's own files. */
export const LEFTOVER_SKIPPED = /^(app\/ui\/generated\/|app\/ui\/legacy\/|app\/styles\/pages\/)/;

function leftoverHits(outputs) {
  const rows = [];
  for (const path of [...outputs.keys()].filter((p) => LEFTOVER_SKIPPED.test(p)).sort()) {
    const lines = outputs.get(path).split("\n");
    const hits = LEFTOVER_PATTERNS.map(([what, re]) => [what, lines.filter((l) => re.test(l)).length]).filter(([, n]) => n > 0);
    if (hits.length) rows.push({ path, hits });
  }
  return rows;
}
