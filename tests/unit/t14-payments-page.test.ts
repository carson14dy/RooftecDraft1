import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// T14 stage 4 (S4-O8). A34d2 ticket 2: the Payments route is registered at its address, whichever module serves it (A34d2 ticket 3 switches the module; it then
// tightens this to the new page's route module). The old page's layout, gate and delivery tests are mapped in docs/tasks/A34d2.md. Synthetic values only.
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("payments page", () => {
  it("(a) route is registered", () => {
    expect(read("app/routes.ts")).toMatch(/route\("projects\/:id\/payments", "routes\/[\w-]+\.tsx"\)/);
  });
});
