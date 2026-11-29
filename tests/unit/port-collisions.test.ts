// The style-collision report of the page sheets (A7b; tools/port/collisions.mjs). The design files reuse class names with
// different rules from page to page, so a page sheet is loaded alone, after the shared sheets. This holds the report
// against the port report's own counts, the shared sheets against the ten boards, and the sample build against the
// one-sheet-per-document rule.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// @ts-expect-error the tool is a plain .mjs file
import { A7B_BOARDS, collisionReport, rulesOf } from "../../tools/port/collisions.mjs";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");
type Row = { board: string; selectors: number; otherPage: string[]; sharedSheet: string[] };

describe("the style-collision report", () => {
  it("finds a selector written with other rules in another sheet, and one in the shared sheets", () => {
    const files: Record<string, string> = {
      "app/styles/shell.css": ".a{color:red}.s{color:blue}",
      "app/styles/kit.css": ".k{color:green}",
      "app/styles/pages/One.css": ".a{color:red}.b{color:red}.s{color:black}@media (max-width:600px){.k{color:red}}",
      "app/styles/pages/Two.css": ".b{color:blue}.c{color:red}.s{color:black}",
    };
    const rows = collisionReport(["One", "Two"], (rel: string) => files[rel]!, ["One", "Two"]) as Row[];
    expect(rows[0]).toEqual({ board: "One", selectors: 4, otherPage: [".b"], sharedSheet: [".s"] });
    // ".s" is in both pages with the same rule, so it is not a page collision; a media query is its own selector.
    expect(rows[1]).toEqual({ board: "Two", selectors: 3, otherPage: [".b"], sharedSheet: [".s"] });
    expect(rulesOf(".x{a:b}.x{c:d}").get(".x")).toBe("a:b;c:d");
  });

  it("matches the port report's counts for the ten boards of A7b", () => {
    const report = read("docs/tasks/A1b-port-report.md");
    const line = report.split("\n").find((l) => l.includes("Selectors with different rules, per board"))!;
    const rows = collisionReport(A7B_BOARDS, read, readdirOf()) as Row[];
    for (const r of rows) {
      const m = new RegExp(`${r.board} (\\d+)`).exec(line);
      expect(m, `${r.board} is in the port report`).not.toBeNull();
      expect(r.otherPage.length, r.board).toBe(Number(m![1]));
    }
  });

  it("finds no page selector that the shared sheets write with other rules", () => {
    const rows = collisionReport(A7B_BOARDS, read, readdirOf()) as Row[];
    for (const r of rows) expect(r.sharedSheet, r.board).toEqual([]);
  });

  it("loads one page sheet per document, after the shared sheets (the sample build)", () => {
    const screen = read("app/sample/screen.tsx");
    expect(screen.match(/setAttribute\("data-dc-page"/g)).toHaveLength(1);
    expect(screen.match(/document\.head\.appendChild\(link\)/g)).toHaveLength(1);
    expect(screen.match(/load\(sheets,/g)).toHaveLength(1);
  });
});

function readdirOf(): string[] {
  return readdirSync(path.join(ROOT, "app/styles/pages")).filter((f) => f.endsWith(".css")).map((f) => f.slice(0, -4));
}
