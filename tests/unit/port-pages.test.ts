// The page parts live in their own files (A49), so a live route that draws Page and PageAfter does not reach the shell blocks.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const DIR = path.join(__dirname, "../../app/ui/generated");
const PAGES = path.join(DIR, "_pages");
const read = (f: string) => readFileSync(f, "utf8");
const boards = readdirSync(PAGES).filter((f) => f.endsWith(".tsx"));

describe("page parts split from the board file (A49)", () => {
  it("has page files", () => expect(boards.length).toBeGreaterThan(0));

  for (const f of boards) {
    const name = f.replace(/\.tsx$/, "");
    it(`${name}: the board re-exports the _pages parts and defines none itself`, () => {
      const page = read(path.join(PAGES, f));
      const board = read(path.join(DIR, f));
      expect(existsSync(path.join(DIR, f))).toBe(true);
      const parts = [...page.matchAll(/^export function (Page\w*)\(/gm)].map((m) => m[1]);
      expect(parts).toContain("Page");
      expect(parts).toContain("PageAfter");
      const re = board.match(/^import \{ ([^}]+) \} from "\.\/_pages\/([^"]+)";$/m);
      expect(re?.[2]).toBe(name);
      expect(re?.[1]!.split(", ")).toEqual(parts);
      expect(board).toContain(`export { ${parts.join(", ")} };`);
      for (const p of parts) expect(board).not.toMatch(new RegExp(`function ${p}\\(`));
      expect(page).not.toMatch(/export default/);
      // The point of the split: the page parts never import the shell blocks the board's default export draws.
      expect(page).not.toMatch(/from "[^"]*_shell\/(Header|Nav|Foot|Rail)"/);
    });
  }

  it("Settings: the holds heading draws only when the setting has holds text", () => {
    const page = read(path.join(PAGES, "Settings.tsx"));
    const m = page.match(/\{v\.pgD\?\.holds \? <>\n<h3 className=\{"kit-h3"\}>\n\{"What it holds back"\}\n<\/h3>\n<p className=\{"kit-p"\}>\n\{I\(v\.pgD\?\.holds\)\}\n<\/p>\n<\/> : null\}/);
    expect(m).not.toBeNull();
    expect(page.match(/What it holds back/g)).toHaveLength(1);
  });
});
