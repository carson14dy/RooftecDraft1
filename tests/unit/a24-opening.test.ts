// A24: the index page's loading heading is one constant. The page draws it, and the stack job's "Home page renders" step
// greps the server's first answer for the same markup.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { OPENING_HEADING, OPENING_MARKUP } from "../../app/paper/opening";

const ROOT = join(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("the index page's loading panel (A24)", () => {
  it("the markup is the constant's heading in the design's h1", () => {
    expect(OPENING_HEADING).toBe("Opening Rooftec");
    expect(OPENING_MARKUP).toBe(`<h1 class="pg-h1">${OPENING_HEADING}</h1>`);
  });

  it("the page draws the constant, as an h1", () => {
    const src = read("app/routes/index.tsx");
    expect(src).toContain("OPENING_HEADING");
    expect(src).toContain('from "../kit/PanelState"');
    expect(src).toMatch(/<h1 className="pg-h1">\{OPENING_HEADING\}<\/h1>/);
  });

  it("the stack job's grep for GET / holds the constant's markup", () => {
    const ci = read(".github/workflows/ci.yml");
    const step = ci.slice(ci.indexOf("Home page renders"));
    const grep = /curl -fsS http:\/\/127\.0\.0\.1:3000\/\)\s+echo "\$body" \| grep -q '<title>Rooftec<\/title>'\s+echo "\$body" \| grep -q '([^']+)'/.exec(step);
    expect(grep, "the step's greps").not.toBeNull();
    expect(grep![1]).toBe(OPENING_MARKUP);
  });

  it("both word files hold the heading", () => {
    for (const l of ["en", "es"]) expect(Object.keys(JSON.parse(read(`public/words/${l}.json`)))).toContain("app.opening-rooftec");
    expect(Object.values(JSON.parse(read("public/words/en.json")))).toContain(OPENING_HEADING);
  });
});
