import { describe, expect, it } from "vitest";

import { type EngineSettings, type QuoteSnapshot, dollars, percent, settingsFromConstants } from "@rooftec/domain/server";
import { type ChangedPrice, changedPrices, withoutAmounts, withoutCostAmounts } from "@rooftec/domain/server";

import { FULL_PRICES, MAIN, ZEROS, choices, freeze, snapshotProducts, typed } from "../../packages/domain/test/quote-input";

// A31a engine: the changed-price list (plan 1.4c part 7). Synthetic settings only. "Default" is the signed or company value, never the previous version.

const real = settingsFromConstants();
const defaults: EngineSettings = {
  ...real,
  version: "synthetic-defaults",
  waste: percent("10"),
  overhead: percent("10"),
  margin: percent("20"),
  marginFloor: percent("15"),
  overheadOverrideMax: percent("15"),
  staleAfterHours: 72n,
};
const band = (rise: string, inclusive: boolean) => ({ rise, inclusive });
const PREPARED = { by: "Pat Preparer", at: "2026-12-10T09:00:00.000Z" };
const ORIGIN = { by: "Carson", at: "2026-12-01T10:00:00.000Z" };

const snap = (settings: EngineSettings, c = choices({ mode: "cost-derived" }), sections = [MAIN]): QuoteSnapshot =>
  freeze({ sections, structures: [ZEROS], products: snapshotProducts(FULL_PRICES), settings }, c);
const list = (snapshot: QuoteSnapshot, origins: Record<string, { by: string | null; at: string | null }> = {}) =>
  changedPrices({ snapshot, defaults, rateOrigins: origins, prepared: PREPARED });
const ids = (l: ChangedPrice[]) => l.map((p) => p.id);

describe("changedPrices", () => {
  it("is empty when nothing differs from the defaults", () => {
    expect(list(snap(defaults))).toEqual([]);
    expect(list(snap(defaults, choices({ mode: "direct-rate", basis: "cash" })))).toEqual([]);
  });

  it("PRC-1 is listed on a cash quote only, with its origin", () => {
    const s = { ...defaults, basePerSquare: { cash: dollars("401.00"), insurance: defaults.basePerSquare.insurance } };
    const got = list(snap(s, choices({ mode: "direct-rate", basis: "cash" })), { "PRC-1": ORIGIN });
    expect(got).toEqual([
      { id: "PRC-1", what: "Cash base rate per square", default: { known: true, value: `$${(Number(defaults.basePerSquare.cash) / 100).toFixed(2)}` }, value: "$401.00", ...ORIGIN, isCost: false, amountHidden: false },
    ]);
    expect(list(snap(s, choices({ mode: "direct-rate", basis: "insurance" })))).toEqual([]);
    expect(list(snap(s))).toEqual([]);
  });

  it("PRC-2 is listed on an insurance quote only", () => {
    const s = { ...defaults, basePerSquare: { cash: defaults.basePerSquare.cash, insurance: dollars("455.00") } };
    expect(ids(list(snap(s, choices({ mode: "direct-rate", basis: "insurance" }))))).toEqual(["PRC-2"]);
    expect(list(snap(s, choices({ mode: "direct-rate", basis: "cash" })))).toEqual([]);
  });

  it("LAB-1 to LAB-4 are listed only with a section in scope; LAB-1 and LAB-3 are costs", () => {
    const s: EngineSettings = {
      ...defaults,
      laborRates: {
        perSquare: dollars("123.00"),
        addOnPerSquare: dollars("9.00"),
        schedule: { threshold: "5.00", firstBandUpper: band("9.00", true) },
      },
    };
    const got = list(snap(s));
    expect(ids(got)).toEqual(["LAB-2", "LAB-4", "LAB-1", "LAB-3"]);
    expect(got.filter((p) => p.isCost).map((p) => p.id)).toEqual(["LAB-1", "LAB-3"]);
    const lab4 = got.find((p) => p.id === "LAB-4")!;
    expect(lab4.value).toBe("9.00/12 inclusive");
    // An excluded section is not in scope: the labor lines are not used.
    const excluded = snap(s, choices({ mode: "cost-derived" }), [{ ...MAIN, excluded: "Synthetic: not this job" }]);
    expect(ids(list(excluded))).toEqual([]);
    // A direct-rate quote with no section in scope still uses the pitch step.
    expect(ids(list(snap(s, choices({ mode: "direct-rate", basis: "cash" }), [{ ...MAIN, excluded: "Synthetic: not this job" }])))).toEqual(["LAB-2"]);
  });

  it("an unset default with a value used is a change, and its default reads unknown, never zero", () => {
    const unsetBand: EngineSettings = { ...defaults, laborRates: { ...defaults.laborRates, schedule: { ...defaults.laborRates.schedule, firstBandUpper: null } } };
    const used: EngineSettings = { ...unsetBand, laborRates: { ...unsetBand.laborRates, schedule: { ...unsetBand.laborRates.schedule, firstBandUpper: band("9.00", false) } } };
    const l = changedPrices({ snapshot: snap(used), defaults: unsetBand, rateOrigins: {}, prepared: PREPARED });
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ id: "LAB-4", default: { known: false, reason: "unset (LAB-4)" }, value: "9.00/12 exclusive", by: null, at: null });
    expect(JSON.stringify(l[0]!.default)).not.toMatch(/\b0\b|0\.00/);
  });

  it("LAB-6, LAB-7, PRC-8, PRC-11 and PRC-4 come from the version's own choices, with the preparer and time", () => {
    const more = {
      laborOverrides: [{ sectionId: MAIN.id, amount: typed(dollars("2100.00")), reason: "Synthetic: hand estimate" }],
      steepAddOns: [{ sectionId: MAIN.id, perSquare: typed(dollars("17.19")), reason: "Synthetic: slow access" }],
      overheadOverride: { percent: typed(percent("12")), reason: "Synthetic: repeat customer" },
    };
    // LAB-6 needs LAB-4 unset and a pitch above 7/12.
    const unset: EngineSettings = { ...defaults, laborRates: { ...defaults.laborRates, schedule: { ...defaults.laborRates.schedule, firstBandUpper: null } } };
    const steep = { ...MAIN, pitch: "9.00" };
    const got = changedPrices({ snapshot: snap(unset, choices({ mode: "cost-derived" }, more), [steep]), defaults: unset, rateOrigins: {}, prepared: PREPARED });
    expect(got.map((p) => [p.id, p.isCost, p.by, p.at])).toEqual([
      ["LAB-6", true, PREPARED.by, PREPARED.at],
      ["LAB-7", true, PREPARED.by, PREPARED.at],
      ["PRC-8", true, PREPARED.by, PREPARED.at],
    ]);
    expect(got[0]).toMatchObject({ default: { known: false }, value: "$2100.00", reason: "Synthetic: hand estimate" });
    expect(got[2]).toMatchObject({ default: { known: true, value: "10.0000%" }, reason: "Synthetic: repeat customer" });

    const final = list(snap(defaults, choices({ mode: "final-entered", total: typed(dollars("11111.00")) })));
    expect(final).toEqual([{ id: "PRC-11", what: "Typed final price", default: { known: false, reason: "calculated from the rates" }, value: "$11111.00", ...PREPARED, isCost: false, amountHidden: false }]);

    const extra = list(snap(defaults, choices({ mode: "direct-rate", basis: "cash" }, { extras: [{ description: typed("Synthetic gutter"), amount: typed(dollars("350.00")) }] })));
    expect(extra).toEqual([{ id: "PRC-4", what: "Extra: Synthetic gutter", default: { known: false, reason: "no extra by default" }, value: "$350.00", ...PREPARED, isCost: false, amountHidden: false }]);
  });

  it("lists no supplier price: the pricebook is the company list", () => {
    expect(ids(list(snap(defaults)))).not.toContain("SUPPLIER");
  });
});

describe("withoutCostAmounts", () => {
  it("keeps who and when and drops default, value and reason on costs only", () => {
    const s: EngineSettings = { ...defaults, basePerSquare: { cash: dollars("401.00"), insurance: defaults.basePerSquare.insurance }, laborRates: { ...defaults.laborRates, perSquare: dollars("123.00") } };
    const c = choices({ mode: "direct-rate", basis: "cash" }, { steepAddOns: [{ sectionId: MAIN.id, perSquare: typed(dollars("17.19")), reason: "Synthetic: slow access" }] });
    const full = list(snap(s, c), { "PRC-1": ORIGIN, "LAB-1": ORIGIN });
    expect(ids(full)).toEqual(["PRC-1", "LAB-1", "LAB-7"]);
    const cut = withoutCostAmounts(full);
    expect(cut[0]).toEqual(full[0]); // a customer price keeps its amounts
    for (const p of cut.slice(1)) {
      expect(p).toMatchObject({ isCost: true, amountHidden: true });
      expect(p).not.toHaveProperty("default");
      expect(p).not.toHaveProperty("value");
      expect(p).not.toHaveProperty("reason");
    }
    expect(cut[1]).toMatchObject({ id: "LAB-1", what: "Labor per square", ...ORIGIN });
    expect(cut[2]).toMatchObject({ id: "LAB-7", ...PREPARED });
    expect(JSON.stringify(cut.slice(1))).not.toMatch(/123\.00|17\.19|slow access/);
  });
});

describe("withoutAmounts", () => {
  it("keeps id, words, who and when and drops default, value and reason on every line, customer prices and pitch lines included", () => {
    const s: EngineSettings = { ...defaults, basePerSquare: { cash: dollars("401.00"), insurance: defaults.basePerSquare.insurance }, laborRates: { ...defaults.laborRates, perSquare: dollars("123.00") } };
    const c = choices({ mode: "direct-rate", basis: "cash" }, { steepAddOns: [{ sectionId: MAIN.id, perSquare: typed(dollars("17.19")), reason: "Synthetic: slow access" }] });
    const full = list(snap(s, c), { "PRC-1": ORIGIN, "LAB-1": ORIGIN });
    const cut = withoutAmounts(full);
    expect(ids(cut)).toEqual(ids(full));
    for (const [i, p] of cut.entries()) {
      expect(p).toMatchObject({ id: full[i]!.id, what: full[i]!.what, by: full[i]!.by, at: full[i]!.at, isCost: full[i]!.isCost, amountHidden: true });
      expect(p).not.toHaveProperty("default");
      expect(p).not.toHaveProperty("value");
      expect(p).not.toHaveProperty("reason");
    }
    expect(JSON.stringify(cut)).not.toMatch(/401\.00|123\.00|17\.19|slow access/);
  });
});
