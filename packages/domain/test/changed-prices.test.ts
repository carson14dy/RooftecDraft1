import { describe, expect, it } from "vitest";

import { type ChangedPrice, changedPricesSheet, EVERY_PRICE_IS_A_DEFAULT } from "../src";

// A36b PR 2, P-84: what the change-order Approve sheet lists for one viewer. Synthetic entries only.

const entry = (over: Partial<ChangedPrice> & { id: string; isCost: boolean }): ChangedPrice => ({
  what: "A price",
  default: { known: true, value: "$100.00" },
  value: "$120.00",
  by: "Pat Owner",
  at: "2026-12-01T10:00:00.000Z",
  amountHidden: false,
  ...over,
});
const PRC1 = entry({ id: "PRC-1", isCost: false });
const LAB1 = entry({ id: "LAB-1", isCost: true, reason: "crew quoted more" });

describe("changedPricesSheet", () => {
  it("lists every changed price with its id, price used, who and when, for a viewer who sees costs", () => {
    const sheet = changedPricesSheet([PRC1, LAB1], true);
    expect(sheet.prices).toEqual([PRC1, LAB1]);
    expect(sheet.everyPriceIsADefault).toBe(false);
    expect(sheet.sentence).toBeNull();
  });

  it("lists a changed cost without its amounts for a viewer who may not see costs: absent, never zero", () => {
    const sheet = changedPricesSheet([PRC1, LAB1], false);
    expect(sheet.prices.map((p) => p.id)).toEqual(["PRC-1", "LAB-1"]);
    const hidden = sheet.prices[1]!;
    expect(hidden).toMatchObject({ id: "LAB-1", by: "Pat Owner", at: "2026-12-01T10:00:00.000Z", isCost: true, amountHidden: true });
    expect("value" in hidden || "default" in hidden || "reason" in hidden).toBe(false);
    expect(sheet.prices[0]).toEqual(PRC1); // a customer rate is not a cost
  });

  it("drops an entry equal to its default and reads the sentence when none differs", () => {
    const same = entry({ id: "PRC-2", isCost: false, default: { known: true, value: "$120.00" } });
    const sheet = changedPricesSheet([same], true);
    expect(sheet.prices).toEqual([]);
    expect(sheet.everyPriceIsADefault).toBe(true);
    expect(sheet.sentence).toBe("Every price on this version is a default.");
    expect(changedPricesSheet([], false).sentence).toBe(EVERY_PRICE_IS_A_DEFAULT);
  });

  it("keeps an entry whose default is unknown: a price used with no default is a change, not a default", () => {
    const unknownDefault = entry({ id: "LAB-7", isCost: true, default: { known: false, reason: "no add-on by default" } });
    expect(changedPricesSheet([unknownDefault], true).prices).toEqual([unknownDefault]);
  });
});
