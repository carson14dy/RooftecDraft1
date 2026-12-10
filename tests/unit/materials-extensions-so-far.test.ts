import { extensionsSoFar, known, unknown } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

describe("extensionsSoFar: known so far, and a total only when every line is known", () => {
  it("sums every known line and keeps the total unknown while one is not", () => {
    const r = extensionsSoFar([{ unit: known(3950n), qty: 20n }, { unit: unknown("no price"), qty: 4n }, { unit: known(100n), qty: null }]);
    expect(r.soFar).toBe(79000n);
    expect(r.total).toEqual({ known: false, reason: "no price" });
  });
  it("gives the total when all lines are known", () => {
    const r = extensionsSoFar([{ unit: known(3950n), qty: 20n }, { unit: known(6200n), qty: 4n }]);
    expect(r).toEqual({ total: { known: true, value: 103800n }, soFar: 103800n });
  });
  it("never reads an unknown as zero: nothing known is an unknown total", () => {
    expect(extensionsSoFar([{ unit: unknown("x"), qty: 1n }]).total.known).toBe(false);
    expect(extensionsSoFar([]).total.known).toBe(false);
  });
});
