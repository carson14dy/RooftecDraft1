// collisions: the style-collision report for the page sheets of a screen task (A7b; app plan 4.1, "Tests: style-collision
// report"). The design files reuse class names with different rules from one page to the next, so a page sheet is loaded
// alone, after the shared sheets (app/sample/screen.tsx appends one `data-dc-page` link, last). This reports, for each
// board it is given, from the generated sheets in app/styles/:
//
//   - the page selectors that are also in another page sheet with different rules (harmless only while two page sheets
//     are never loaded in one document, which the unit test holds);
//   - the page selectors that are also in the shared sheets (shell.css, kit.css) with different rules: there the page sheet
//     wins by coming last, as in the design, where PAGE:STYLE follows the shared blocks.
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

/**
 * The collisions of `boards`: for each, its selector count, the selectors that another page sheet also has with different
 * rules, and those the shared sheets also have with different rules. `read(rel)` gives a repository file's text.
 */
export function collisionReport(boards, read, allPages) {
  const shared = new Map();
  for (const f of ["app/styles/shell.css", "app/styles/kit.css"]) for (const [sel, body] of rulesOf(read(f))) shared.set(sel, (shared.has(sel) ? shared.get(sel) + ";" : "") + body);
  const pages = new Map(allPages.map((b) => [b, rulesOf(read(`app/styles/pages/${b}.css`))]));
  return boards.map((board) => {
    const mine = pages.get(board);
    const otherPage = [];
    const sharedSheet = [];
    for (const [sel, body] of mine) {
      for (const [other, rules] of pages) if (other !== board && rules.has(sel) && rules.get(sel) !== body) { otherPage.push(sel); break; }
      if (shared.has(sel) && shared.get(sel) !== body) sharedSheet.push(sel);
    }
    return { board, selectors: mine.size, otherPage, sharedSheet };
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
  console.log("board | page selectors | differ from another page sheet | differ from the shared sheets (the page sheet comes last)");
  for (const r of rows) console.log(`${r.board} | ${r.selectors} | ${r.otherPage.length} | ${r.sharedSheet.length}`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
