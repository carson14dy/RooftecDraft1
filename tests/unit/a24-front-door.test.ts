// A24, kept by A25a: a visitor at / is sent to the sign-in page (the Dashboard is the office's home now), and the stack job's
// "Home page renders" step follows that redirect and greps the sign-in page's own title and heading.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

describe("the front door (A24, A25a)", () => {
  const ci = read(".github/workflows/ci.yml");
  const step = ci.slice(ci.indexOf("Home page renders"), ci.indexOf("API needs a session"));
  const greps = [...step.matchAll(/grep -q '([^']+)'/g)].map((m) => m[1]!);

  it("the stack job follows the redirect from / and greps the sign-in page", () => {
    expect(step).toMatch(/curl -fsSL http:\/\/127\.0\.0\.1:3000\/\)/);
    expect(greps).toHaveLength(2);
  });

  it("the title it greps is the sign-in route's title", () => {
    const title = /title: "([^"]+)"/.exec(read("app/routes/sign-in.tsx"))![1]!;
    expect(greps[0]).toBe(`<title>${title}</title>`);
  });

  it("the heading it greps is the sign-in board's first heading, as the server writes it", () => {
    const board = read("app/ui/generated/SignIn.tsx");
    const h1 = /<h1 id=\{"pg-h1"\} className=\{"pg-h1"\} tabIndex=\{-1\}>\s*\{"([^"]+)"\}/.exec(board)![1]!;
    expect(greps[1]).toBe(`<h1 id="pg-h1" class="pg-h1" tabindex="-1">${h1}</h1>`);
  });

  it("the Dashboard owns / and the old front door is gone", () => {
    expect(read("app/routes.ts")).toMatch(/index\("routes\/dashboard\.tsx"\)/);
    expect(read("app/routes/_office.tsx")).toContain('url.pathname === "/" && !url.search ? "/sign-in"');
  });
});
