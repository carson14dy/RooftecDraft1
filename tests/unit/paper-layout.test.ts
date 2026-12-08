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
  it("is in the production route table, in the public tree, holding no route yet", () => {
    const routes = code("app/routes.ts");
    expect(routes).toContain('layout("routes/_paper.tsx", [])');
    // After the phones' layout and before the old public screens: tree 3 of plan 1.1.
    expect(routes.indexOf('layout("routes/_paper.tsx"')).toBeGreaterThan(routes.indexOf("old-screens-phone"));
    expect(routes.indexOf('layout("routes/_paper.tsx"')).toBeLessThan(routes.indexOf("old-screens-public"));
    // No production address changes: sign in, set password and the link page stay the old screens.
    for (const [path, file] of [
      ["sign-in", "sign-in"],
      ["set-password", "set-password"],
      ["l", "link"],
    ]) expect(routes).toContain(`route("${path}", "routes/${file}.tsx")`);
    expect(routes).not.toMatch(/_paper\.tsx",\s*\[\s*[^\]\s]/);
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
