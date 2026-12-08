// The style-collision report (plan 4.1, A7a to A7d: "style-collision report"). The design files reuse class names with
// different rules, so each page's style block becomes its own sheet (app/styles/pages/<File>.css), loaded only on that
// page after the shared sheets (plan 1.1, the page styles row). This report says, for the pages a screen task brings to
// parity, where such a sheet meets another sheet:
//
//   1. a page rule whose selector (with its @media context) is also a selector of a shared sheet (tokens.css,
//      shell.css, kit.css): the page sheet restyles a shared piece, so the frame or a kit piece looks different on
//      that page than on others, exactly as the design file draws it there;
//   2. a page rule whose subject (the last compound of its selector) names a class a shared sheet styles: the page
//      restyles that shared class inside its own markup (`.pg-tw .sv-t th`), or wherever the class is on its page;
//   3. a page rule whose selector is also in another page sheet with a different rule: the two page sheets must never
//      be loaded in the same document, or the later one would restyle the earlier page.
//
// Usage:
//   node tools/port/style-collisions.mjs                write docs/tasks/A7a-style-collisions.md for A7a's pages
//   node tools/port/style-collisions.mjs --check        fail when that file is not what the sheets give now
//   node tools/port/style-collisions.mjs --pages=A,B    print the report for other pages (a later screen task)
//
// It reads only the generated sheets in the repository; it changes nothing else. tests/unit/style-collisions.test.ts
// runs the check, so the committed report cannot go stale while the sheets change.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const STYLES = join(repo, "app/styles");
const PAGES_DIR = join(STYLES, "pages");
/** The shared sheets every office page loads before its own (app/sample/root.tsx; app/root.tsx loads the same three). */
export const SHARED = ["tokens.css", "shell.css", "kit.css"];
/** A7a's artboards (plan 4.1): the Dashboard, Reports and Settings. */
export const A7A = ["Artboard-brj7", "Reports", "Settings"];
export const REPORT = join(repo, "docs/tasks/A7a-style-collisions.md");

/** The rules of a sheet as [selector with its at-rule context, body], top level and inside @media, @supports, @container, @layer. */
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
      const body = s.slice(open + 1, j - 1).trim();
      if (/^@(media|supports|container|layer)\b/.test(sel)) parse(body, ctx + sel.replace(/\s+/g, " ") + " ");
      else if (!sel.startsWith("@")) for (const one of splitSelectors(sel)) rules.push([ctx + one.replace(/\s+/g, " "), body]);
      i = j;
    }
  };
  parse(t, "");
  return rules;
}

/** A selector list split on its top-level commas (not those inside :is(), :not(), :has() or [attr="a,b"]). */
function splitSelectors(sel) {
  const out = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (const ch of sel) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** selector → body, every rule of one selector joined in sheet order (a selector written twice keeps both bodies). */
function bySelector(text) {
  const m = new Map();
  for (const [sel, body] of cssRules(text)) m.set(sel, m.has(sel) ? m.get(sel) + ";" + body : body);
  return m;
}

const read = (p) => readFileSync(p, "utf8");

/** The class names in a selector (without the at-rule context). */
function classes(sel) {
  const bare = sel.replace(/^(@[^{]*?\)\s+)+/, "").replace(/\[[^\]]*\]/g, "");
  return [...bare.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]);
}

/** The last compound of a selector: what the rule styles (`.pg-tw .sv-t th` → `th`, `.a > .b:hover` → `.b:hover`). */
function subject(sel) {
  const bare = sel.replace(/^(@[^{]*?\)\s+)+/, "");
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < bare.length; i++) {
    const ch = bare[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (depth === 0 && (ch === " " || ch === ">" || ch === "+" || ch === "~")) cut = i + 1;
  }
  return bare.slice(cut).trim();
}

/** The facts the report prints, for `pages` (file names under app/styles/pages without .css). */
export function collisions(pages) {
  const shared = new Map();
  const sharedClasses = new Map();
  for (const f of SHARED) for (const [sel] of cssRules(read(join(STYLES, f)))) for (const c of classes(sel)) if (!sharedClasses.has(c)) sharedClasses.set(c, f);
  for (const f of SHARED) for (const [sel, body] of bySelector(read(join(STYLES, f)))) shared.set(sel, { sheet: f, body: shared.has(sel) ? shared.get(sel).body + ";" + body : body });
  const all = readdirSync(PAGES_DIR)
    .filter((f) => f.endsWith(".css"))
    .map((f) => f.slice(0, -4))
    .sort();
  const sheets = new Map(all.map((p) => [p, bySelector(read(join(PAGES_DIR, p + ".css")))]));
  return pages.map((page) => {
    if (!sheets.has(page)) throw new Error(`no page sheet app/styles/pages/${page}.css`);
    const mine = sheets.get(page);
    const overrides = [];
    const repeats = [];
    for (const [sel, body] of mine) {
      const s = shared.get(sel);
      if (!s) continue;
      (s.body === body ? repeats : overrides).push({ sel, sheet: s.sheet });
    }
    const inContext = new Map();
    for (const sel of mine.keys()) for (const c of classes(subject(sel))) if (sharedClasses.has(c)) inContext.set(c, (inContext.get(c) ?? 0) + 1);
    const others = [];
    for (const other of all) {
      if (other === page || other === "_Shell") continue;
      const theirs = sheets.get(other);
      const differ = [...mine].filter(([sel, body]) => theirs.has(sel) && theirs.get(sel) !== body).map(([sel]) => sel);
      if (differ.length) others.push({ other, differ });
    }
    return { page, rules: mine.size, overrides, repeats, inContext: [...inContext].sort(([a], [b]) => (a < b ? -1 : 1)).map(([cls, n]) => ({ cls, n, sheet: sharedClasses.get(cls) })), others };
  });
}

const code = (s) => "`" + s.replace(/`/g, "\\`").replace(/\|/g, "\\|") + "`";

/** The report as Markdown. */
/** `test` is the unit-test file that holds this report, named in its text. */
export function report(pages = A7A, title = "A7a", test = "tests/unit/style-collisions.test.ts") {
  const facts = collisions(pages);
  const L = [];
  L.push(`# ${title} style-collision report`);
  L.push("");
  L.push(
    `Written by \`node tools/port/style-collisions.mjs\` from the generated sheets (do not edit; \`${test}\` fails when it is stale). The design files reuse class names with different rules, so each page's style block is its own sheet, \`app/styles/pages/<File>.css\`, loaded only on that page and after the shared sheets (${SHARED.map(code).join(", ")}), in the order the design file has them (plan 1.1). The sample build loads exactly one page sheet per document (\`app/sample/screen.tsx\`), so the collisions below draw each page as its design file does; the pixel gate holds that.`,
  );
  L.push("");
  L.push("| Page | Selectors in its sheet | Shared selectors it restyles | Shared selectors it repeats unchanged | Shared classes it restyles in its own rules | Other page sheets that give one of its selectors a different rule |");
  L.push("|---|---:|---:|---:|---:|---|");
  for (const f of facts) L.push(`| ${f.page} | ${f.rules} | ${f.overrides.length} | ${f.repeats.length} | ${f.inContext.length} | ${f.others.length ? f.others.map((o) => `${o.other} ${o.differ.length}`).join(", ") : "none"} |`);
  L.push("");
  L.push("What follows from it:");
  L.push("");
  L.push(
    "- **A page sheet that restyles a shared selector or class** changes that piece on its own page only, as the design file does there; the pixel gate holds it on each page. A shared piece is never restyled for every page from a page sheet.",
  );
  L.push(
    `- **Two page sheets with a different rule for one selector** must never be in one document. The sample build loads one page sheet per document and loads a new document to move to another page. No production route draws these pages yet (${title} changes no production address); the task that puts a page live loads its sheet on that route only, so a move between two office pages drops the last page's sheet.`,
  );
  for (const f of facts) {
    L.push("");
    L.push(`## ${f.page}`);
    L.push("");
    if (!f.overrides.length && !f.repeats.length) L.push("No selector of its sheet is a selector of a shared sheet: every rule is the page's own.");
    if (f.overrides.length) {
      L.push(`Shared selectors its sheet restyles (${f.overrides.length}):`);
      L.push("");
      for (const o of f.overrides) L.push(`- ${code(o.sel)} (${o.sheet})`);
    }
    if (f.repeats.length) {
      L.push("");
      L.push(`Shared selectors its sheet repeats with the same rule (${f.repeats.length}): ${f.repeats.map((o) => code(o.sel)).join(", ")}.`);
    }
    L.push("");
    if (!f.inContext.length) L.push("No rule of its sheet styles a class a shared sheet styles.");
    else L.push(`Shared classes its own rules style (the rule's last compound names the class; rules per class): ${f.inContext.map((c) => `${code("." + c.cls)} ${c.n} (${c.sheet})`).join(", ")}.`);
    L.push("");
    if (!f.others.length) L.push("No other page sheet gives one of its selectors a different rule.");
    else {
      L.push(`Selectors another page sheet gives a different rule, by sheet (${f.others.reduce((n, o) => n + o.differ.length, 0)} pairs):`);
      L.push("");
      for (const o of f.others) L.push(`- ${o.other} (${o.differ.length}): ${o.differ.map(code).join(", ")}`);
    }
  }
  L.push("");
  return L.join("\n");
}

function main(argv) {
  const pagesArg = argv.find((a) => a.startsWith("--pages="));
  if (pagesArg) {
    process.stdout.write(report(pagesArg.slice(8).split(","), "Style-collision"));
    return 0;
  }
  const text = report();
  if (argv.includes("--check")) {
    if (!existsSync(REPORT) || read(REPORT) !== text) {
      console.error("style-collisions: docs/tasks/A7a-style-collisions.md is not what the sheets give now; run node tools/port/style-collisions.mjs");
      return 1;
    }
    console.log("style-collisions: docs/tasks/A7a-style-collisions.md is current");
    return 0;
  }
  writeFileSync(REPORT, text);
  console.log("style-collisions: wrote docs/tasks/A7a-style-collisions.md");
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
