// The A51 inventory (docs/plan/a51-inventory.md) is the list A51 retires the old (Cream) screens from. This fails when a
// route registered under the old-screens layout has no row in its table, so a new old route cannot slip past A51.
// One way only: a row may outlive its route (A33 or A41 moving a route must not break this).
import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import routes from "../../app/routes";

const ROOT = path.resolve(__dirname, "../..");
const OLD_LAYOUT = "routes/_old-screens.tsx";

interface Node {
  file?: string;
  path?: string;
  index?: boolean;
  children?: Node[];
}

/** Every route path under an old-screens layout instance, as an address ("/crew", "/*"). */
function oldRoutes(nodes: Node[], underOld = false, prefix = ""): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    const old = underOld || n.file === OLD_LAYOUT;
    const here = n.path ? `${prefix}/${n.path}`.replace(/\/+/g, "/") : prefix;
    if (old && n.file !== OLD_LAYOUT && (n.path || n.index)) out.push(here || "/");
    if (n.children) out.push(...oldRoutes(n.children, old, here));
  }
  return out;
}

/** The backticked first cells of the inventory's main table (the rows under "## The table"). */
function inventoryPaths(): Set<string> {
  const md = readFileSync(path.join(ROOT, "docs/plan/a51-inventory.md"), "utf8");
  const start = md.indexOf("## The table");
  const section = md.slice(start, md.indexOf("\n## ", start + 1));
  const out = new Set<string>();
  for (const m of section.matchAll(/^\| `([^`]+)` \|/gm)) out.add(m[1]!);
  return out;
}

describe("the A51 inventory", () => {
  it("finds the old routes in app/routes.ts", () => {
    // One route from each old-screens instance whose replacement is parked or not planned (office, phone, public).
    expect(oldRoutes(routes as Node[])).toEqual(expect.arrayContaining(["/projects/:id/studio-import", "/crew", "/*"]));
  });

  it("has a row for every route under the old-screens layout", () => {
    const listed = inventoryPaths();
    expect(oldRoutes(routes as Node[]).filter((p) => !listed.has(p))).toEqual([]);
  });

  it("would catch a missing row", () => {
    const extra: Node[] = [{ file: OLD_LAYOUT, children: [{ file: "routes/x.tsx", path: "not-in-the-inventory" }] }];
    expect(oldRoutes(extra).filter((p) => !inventoryPaths().has(p))).toEqual(["/not-in-the-inventory"]);
  });
});
