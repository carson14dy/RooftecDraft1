import { describe, expect, it } from "vitest";

import { exportPartAction, remainingParts } from "../../app/lib/export-parts";

const asOf = "2026-12-14T10:00:00.000Z";

describe("the records export's parts (T9)", () => {
  it("pins every part's address to the plan's asOf", () => {
    expect(exportPartAction(1, asOf)).toBe("/api/exports?part=1&asOf=2026-12-14T10%3A00%3A00.000Z");
    expect(exportPartAction(3, asOf)).toBe("/api/exports?part=3&asOf=2026-12-14T10%3A00%3A00.000Z");
  });
  it("lists no button for a one-part export, no plan, or a plan that is not whole", () => {
    expect(remainingParts(null)).toEqual([]);
    expect(remainingParts({ asOf, parts: 1 })).toEqual([]);
    expect(remainingParts({ asOf, parts: 0 })).toEqual([]);
    expect(remainingParts({ asOf, parts: 2.5 })).toEqual([]);
  });
  it("lists parts 2 to N after part 1 has started, each of the same plan", () => {
    expect(remainingParts({ asOf, parts: 3 })).toEqual([
      { part: 2, total: 3, action: "/api/exports?part=2&asOf=2026-12-14T10%3A00%3A00.000Z" },
      { part: 3, total: 3, action: "/api/exports?part=3&asOf=2026-12-14T10%3A00%3A00.000Z" },
    ]);
  });
});
