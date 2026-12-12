// A8b (plan 1.1, tree 2): the phone layout exists, holds no page yet, and loads no office shell. The client bundle's side
// of it (no shell or Motion code and no shared style sheet in the layout's chunks) is in tests/unit/client-bundle.test.ts.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "../..");
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
/** A file's code without its line comments. */
const code = (f: string) => read(f).replace(/^\s*\/\/.*$/gm, "");

describe("the phone layout (A8b, app/routes/_phone.tsx)", () => {
  it("is in the production route table, in the phone tree, holding the canvass phone only (A42c)", () => {
    const routes = code("app/routes.ts");
    expect(routes).toContain('layout("routes/_phone.tsx", [route("canvass/phone", "routes/canvass-phone.tsx")])');
    // After the office layout's tree and before the old crew screen and the public tree: tree 2 of plan 1.1.
    expect(routes.indexOf('layout("routes/_phone.tsx"')).toBeLessThan(routes.indexOf("old-screens-phone"));
    expect(routes.indexOf('layout("routes/_phone.tsx"')).toBeGreaterThan(routes.indexOf('route("pricebook"'));
    // No production address changes: /crew stays the old screen (A39 retires it), and no sales or canvass phone address exists.
    expect(routes).toContain('route("crew", "routes/crew.tsx")');
    expect(routes).not.toMatch(/route\("sales/); // the sales phone (A40) is not routed yet; A42c routes the canvass phone and nothing else here
    expect(code("app/routes.ts").match(/layout\("routes\/_phone\.tsx", \[([^\]]*)\]/)?.[1]).toBe('route("canvass/phone", "routes/canvass-phone.tsx")');
  });

  it("renders its page and nothing else", () => {
    expect(code("app/routes/_phone.tsx")).toMatch(/export default function Phone\(\)\s*{\s*return <Outlet \/>;\s*}/);
  });

  it("imports no shell, no kit or shell sheet, no viewer, no Motion and no sample code, and has no loader", () => {
    const src = code("app/routes/_phone.tsx");
    const imports = [...src.matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]);
    expect(imports).toEqual(["react-router"]);
    expect(src).not.toMatch(/\.css/);
    expect(src).not.toMatch(/\b(kit|shell|viewer|motion|sample)\b/i);
    expect(src).not.toMatch(/export (async )?function (loader|clientLoader|action)/);
    expect(src).not.toMatch(/export const (links|loader)/);
  });

  it("is not the office layout: it shares no import with routes/_office.tsx beyond the router", () => {
    const office = [...code("app/routes/_office.tsx").matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]!).filter((m) => m !== "react-router");
    const phone = [...code("app/routes/_phone.tsx").matchAll(/^import .* from "([^"]+)";/gm)].map((m) => m[1]!);
    expect(office.length).toBeGreaterThan(5);
    expect(phone.filter((p) => office.includes(p))).toEqual([]);
  });
});
