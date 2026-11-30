// collisions: the style-collision report for the page sheets of a screen task (A7b; app plan 4.1, "Tests: style-collision
// report"). The design files reuse class names with different rules from one page to the next, so a page sheet is loaded
// alone, after the shared sheets (app/sample/screen.tsx appends one `data-dc-page` link, last). This reports, for each
// board it is given, from the generated sheets in app/styles/:
//
//   - the page selectors that are also in another page sheet with different rules (harmless only while two page sheets
//     are never loaded in one document, which the unit test holds);
//   - the page selectors that are also in the shared sheets (shell.css, kit.css) with different rules, as the exact same
//     selector string: there the page sheet wins by coming last, as in the design, where PAGE:STYLE follows the shared
//     blocks. This column counts IDENTICAL selector strings only, so a 0 does not show the sheets are independent;
//   - the page selectors that name a class the shared sheets also style (".pg-tile .sv-btn", ".kit-dlg .pg-tall") and set a
//     property a shared rule on that class also sets: a different selector over the same element, which can override or be
//     overridden by specificity and by the order of the sheets. This is the column that shows how much the order decides.
//
//   node tools/port/collisions.mjs                   the ten boards of A7b (the default)
//   node tools/port/collisions.mjs Pipeline Reports  the named boards
//
// Reads files only; writes nothing. Exits 1 when a named board has no sheet.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { cssRules } from "./report.mjs";

const repo = fileURLToPath(new URL("../..", import.meta.url));

/** The nine project pages and the Pipeline: the boards of A7b. */
export const A7B_BOARDS = ["Pipeline", "Survey2-Project", "Project-Lead", "Project-Measure", "Survey2-Quote", "Project-Agreement", "Project-Payments", "Project-Materials", "Project-Production", "Project-Closeout"];

/** A sheet's rules by selector: a selector written twice in one sheet keeps both bodies, in order, so the compare is exact. */
export function rulesOf(css) {
  const m = new Map();
  for (const [sel, body] of cssRules(css)) m.set(sel, (m.has(sel) ? m.get(sel) + ";" : "") + body);
  return m;
}

const classesOf = (sel) => sel.match(/\.-?[A-Za-z_][\w-]*/g) ?? [];
const propsOf = (body) => new Set(body.split(";").map((d) => d.split(":")[0].trim().toLowerCase()).filter(Boolean));

/**
 * The collisions of `boards`: for each, its selector count, the selectors that another page sheet also has with different
 * rules, those the shared sheets also have (the identical selector string) with different rules, and those that name a
 * class the shared sheets style and set a property a shared rule on that class sets (`sharedClass`). `read(rel)` gives a
 * repository file's text.
 */
export function collisionReport(boards, read, allPages) {
  const shared = new Map();
  /** class token -> the properties the shared sheets set on a selector that names it */
  const sharedProps = new Map();
  for (const f of ["app/styles/shell.css", "app/styles/kit.css"]) {
    for (const [sel, body] of rulesOf(read(f))) {
      shared.set(sel, (shared.has(sel) ? shared.get(sel) + ";" : "") + body);
      for (const c of classesOf(sel)) {
        const set = sharedProps.get(c) ?? new Set();
        for (const p of propsOf(body)) set.add(p);
        sharedProps.set(c, set);
      }
    }
  }
  const pages = new Map(allPages.map((b) => [b, rulesOf(read(`app/styles/pages/${b}.css`))]));
  return boards.map((board) => {
    const mine = pages.get(board);
    const otherPage = [];
    const sharedSheet = [];
    const sharedClass = [];
    for (const [sel, body] of mine) {
      for (const [other, rules] of pages) if (other !== board && rules.has(sel) && rules.get(sel) !== body) { otherPage.push(sel); break; }
      if (shared.has(sel) && shared.get(sel) !== body) sharedSheet.push(sel);
      const mineProps = propsOf(body);
      if (!shared.has(sel) && classesOf(sel).some((c) => [...(sharedProps.get(c) ?? [])].some((p) => mineProps.has(p)))) sharedClass.push(sel);
    }
    return { board, selectors: mine.size, otherPage, sharedSheet, sharedClass };
  });
}

function main(argv) {
  const all = readdirSync(join(repo, "app/styles/pages")).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4)).sort();
  const boards = argv.length ? argv : A7B_BOARDS;
  const missing = boards.filter((b) => !existsSync(join(repo, "app/styles/pages", b + ".css")));
  if (missing.length) {
    console.error("collisions: no page sheet for " + missing.join(", "));
    return 1;
  }
  const rows = collisionReport(boards, (rel) => readFileSync(join(repo, rel), "utf8"), all);
  console.log("board | page selectors | differ from another page sheet | the same selector in the shared sheets, other rules (identical strings only) | name a shared class and set one of its properties");
  for (const r of rows) console.log(`${r.board} | ${r.selectors} | ${r.otherPage.length} | ${r.sharedSheet.length} | ${r.sharedClass.length}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
