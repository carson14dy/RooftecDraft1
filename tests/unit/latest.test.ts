import { describe, expect, it } from "vitest";

import { createLatest } from "../../app/lib/latest";

// B1.1, FX01: a late answer for an earlier selection never reaches the screen.
describe("stale-response guard", () => {
  it("keeps only the newest request current", () => {
    const latest = createLatest();
    const a = latest.next();
    const b = latest.next();
    expect(latest.isCurrent(a)).toBe(false);
    expect(latest.isCurrent(b)).toBe(true);
  });

  it("drops a slow answer that arrives after a newer selection", async () => {
    const latest = createLatest();
    const shown: string[] = [];
    const load = (id: string, ms: number) => {
      const ticket = latest.next();
      return new Promise<void>((resolve) =>
        setTimeout(() => {
          if (latest.isCurrent(ticket)) shown.push(id);
          resolve();
        }, ms),
      );
    };
    await Promise.all([load("property A", 50), load("property B", 5)]);
    expect(shown).toEqual(["property B"]);
  });
});
