import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// T14 stage 4 (S4-O8). A34d2 ticket 3: the Payments route is registered at its address, in the office layout, served by the new page's route module. The old page's layout, gate and delivery tests are mapped in docs/tasks/A34d2.md. Synthetic values only.
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("payments page", () => {
  it("(a) route is registered", () => {
    expect(read("app/routes.ts")).toMatch(/route\("projects\/:id\/payments", "routes\/project-payments\.tsx"\)/);
    expect(read("app/routes.ts")).not.toContain("payments-next");
    expect(read("app/routes/project-payments.tsx")).toContain("../pages/project/payments/Payments");
  });
});
