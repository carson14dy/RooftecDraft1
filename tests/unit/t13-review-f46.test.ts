import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Review F46 (plan section 0 and F-C): the customer's link token is never in a path, because a proxy's access log
// (Caddy's) records paths and masks only the header. This reads the link page's data source (A38: app/pages/customer-link/data.ts, where every call is) and holds every JSON or file
// call to a fixed /api/public/link URL with the token only in the x-rooftec-link header and no referrer sent. The live
// request check in a browser is the Playwright same-tab test.

const raw = readFileSync(join(process.cwd(), "app", "pages", "customer-link", "data.ts"), "utf8");
// Comments may name fetch( or a token; only code counts.
const SRC = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("review F46: the link page keeps the token out of every URL", () => {
  const calls = [...SRC.matchAll(/\bfetch\(/g)];

  it("makes at least one fetch call", () => {
    expect(calls.length).toBeGreaterThan(0);
  });

  it("gives every fetch a string or template literal URL that starts with /api/public/link", () => {
    const literals = [...SRC.matchAll(/\bfetch\(\s*(`[^`]*`|"[^"]*"|'[^']*')/g)].map((m) => m[1]!);
    expect(literals.length, "every fetch( takes a literal first argument").toBe(calls.length);
    for (const lit of literals) expect(lit.slice(1), lit).toMatch(/^\/api\/public\/link/);
  });

  it("puts no token, ?t= or #t= in any fetch URL literal", () => {
    for (const m of SRC.matchAll(/\bfetch\(\s*(`[^`]*`|"[^"]*"|'[^']*')/g)) {
      const lit = m[1]!;
      expect(lit.toLowerCase(), lit).not.toContain("token");
      expect(lit, lit).not.toContain("?t=");
      expect(lit, lit).not.toContain("#t=");
    }
  });

  it("sends the token in x-rooftec-link and a no-referrer policy on every call", () => {
    expect(SRC).toContain("x-rooftec-link");
    const policies = [...SRC.matchAll(/referrerPolicy:\s*"no-referrer"/g)].length;
    expect(policies).toBeGreaterThanOrEqual(calls.length);
  });
});
