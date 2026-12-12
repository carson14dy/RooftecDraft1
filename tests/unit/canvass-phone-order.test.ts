import { describe, expect, it } from "vitest";

import { orderDoors } from "../../server/canvass/phone";

const d = (id: string, address: string | null, lat = 43.5, lng = -96.7) => ({ id, address, lat, lng });

describe("orderDoors (A42c)", () => {
  it("orders by street name, then house number, with no-address doors last by latitude then longitude", () => {
    const out = orderDoors([
      d("n2", null, 43.6, -96.7),
      d("b12", "12 Synthetic Ave"),
      d("n1", null, 43.5, -96.8),
      d("a20", "20 Alpha St"),
      d("b4", "4 Synthetic Ave"),
      d("a3", "3 Alpha St"),
      d("n0", "Unit rear", 43.5, -96.9),
    ]).map((x) => x.id);
    expect(out).toEqual(["a3", "a20", "b4", "b12", "n0", "n1", "n2"]);
  });
  it("sorts the house number as a number and keeps ties stable by id", () => {
    expect(orderDoors([d("z", "10 Beta Ct"), d("y", "9 Beta Ct"), d("x", "9 Beta Ct")]).map((x) => x.id)).toEqual(["x", "y", "z"]);
  });
  it("does not change its input", () => {
    const input = [d("b", "2 Beta Ct"), d("a", "1 Beta Ct")];
    orderDoors(input);
    expect(input.map((x) => x.id)).toEqual(["b", "a"]);
  });
});
