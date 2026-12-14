// A8a (plan 1.1, tree 3): the paper and public layout exists, holds no page yet, and loads no office shell. The client
// bundle's side of it (no shell or Motion code in the layout's chunks) is in tests/unit/client-bundle.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
/** A file's code without its line comments. */
const code = (f: string) => read(f).replace(/^\s*\/\/.*$/gm, "");

describe("the paper layout (A8a, app/routes/_paper.tsx)", () => {
  it("is in the production route table, in the public tree, holding sign in, its second step (migration 131) and set password (A24; the front door at / is the Dashboard in the office layout since A25a)", () => {
    const routes = code("app/routes.ts");
    expect(routes).toContain('layout("routes/_paper.tsx", [route("sign-in", "routes/sign-in.tsx"), route("sign-in/code", "routes/sign-in-code.tsx"), route("set-password", "routes/set-password.tsx")])');
    // After the phones' layout and before the catch-all 404, which is its own module outside every layout (2026-12-14): tree 3 of plan 1.1.
    expect(routes).not.toContain("old-screens-public");
    expect(routes.indexOf('layout("routes/_paper.tsx"')).toBeGreaterThan(routes.indexOf("old-screens-phone"));
    expect(routes.indexOf('layout("routes/_paper.tsx"')).toBeLessThan(routes.indexOf('route("*", "routes/not-found.tsx")'));
    // The customer's link page is no old screen since A38 (its own route module, outside every layout); sign in and set password are no longer old screens either.
    const old = routes.slice(routes.indexOf('route("*"'));
    expect(routes).toContain('route("l", "routes/customer-link.tsx")');
    expect(old).not.toContain('route("l"');
    expect(old).not.toMatch(/sign-in|set-password|routes\/index/);
    // Nothing else is in the paper layout.
    expect([...routes.slice(routes.indexOf('layout("routes/_paper.tsx"')).split("\n")[0]!.matchAll(/route\("([^"]+)"/g)].map((m) => m[1])).toEqual(["sign-in", "sign-in/code", "set-password"]);
  });

  it("each paper page loads its own sheets, the layout none", () => {
    for (const f of ["app/routes/sign-in.tsx", "app/routes/set-password.tsx"]) {
      const src = code(f);
      expect(src, f).toMatch(/export const links = /);
      expect(src, f).toContain("pages/SignIn.css?url");
    }
  });

  it("renders its page and nothing else", () => {
    const src = code("app/routes/_paper.tsx");
    expect(src).toMatch(/export default function Paper\(\)\s*{\s*return <Outlet \/>;\s*}/);
  });

  it("imports no shell, no kit or shell sheet, no viewer, no Motion and no sample code, and has no loader", () => {
    const src = code("app/routes/_paper.tsx");
    const imports = [...src.matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]);
    expect(imports).toEqual(["react-router"]);
    expect(src).not.toMatch(/\.css/);
    expect(src).not.toMatch(/\b(kit|shell|viewer|motion|sample)\b/i);
    expect(src).not.toMatch(/export (async )?function (loader|clientLoader|action)/);
    expect(src).not.toMatch(/export const (links|loader)/);
  });

  it("is not the office layout: it shares no import with routes/_office.tsx beyond the router", () => {
    const office = [...code("app/routes/_office.tsx").matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]!).filter((m) => m !== "react-router");
    const paper = [...code("app/routes/_paper.tsx").matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]!);
    expect(office.length).toBeGreaterThan(5);
    expect(paper.filter((p) => office.includes(p))).toEqual([]);
  });
});
