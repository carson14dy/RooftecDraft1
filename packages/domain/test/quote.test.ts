import { describe, expect, it } from "vitest";

import {
  CONSTANTS_VERSION,
  type EngineSettings,
  HUNDRED_PERCENT,
  type Maybe,
  QuoteInputError,
  type RecipeLineKey,
  type SnapshotProduct,
  VERSION_TRANSITIONS,
  acceptCheck,
  declineCheck,
  backSolveMargin,
  canTransition,
  dollars,
  draftQuote,
  exciseLine,
  formatDollars,
  formatSquares,
  freezeQuote,
  inferred,
  known,
  percent,
  pinnedIds,
  price,
  quoteFromSnapshot,
  settingsFromConstants,
  snapshotFromCanonical,
  snapshotToCanonical,
  squares,
  unknown,
} from "../src/server";
import { type FixturePitch, type FixtureSection, type FixtureStructure, fixture } from "./fixture-input";
import {
  FULL_PRICES,
  HOUR,
  type Live,
  MAIN,
  PRICED_AT,
  type SyntheticPrice,
  ZEROS,
  choices,
  freeze,
  liveDraftInput,
  snapshotInput,
  snapshotProducts,
  typed,
} from "./quote-input";

// T12 quote versions (P04): freezing, re-deriving and the lifecycle rules, on synthetic inputs. Fixtures: FX05,
// 25-square, FX04, fx06-warning-only, stale-price, the margin limit (PRC-9) and the domain half of FX07.

const real = settingsFromConstants();
const money = (m: Maybe<bigint>): string | null => (m.known ? formatDollars(m.value) : null);
/** A signed Percent as "20.0000" or "-10.0000". */
const pct = (m: Maybe<bigint>): string | null => {
  if (!m.known) return null;
  const abs = m.value < 0n ? -m.value : m.value;
  return `${m.value < 0n ? "-" : ""}${abs / 10_000n}.${(abs % 10_000n).toString().padStart(4, "0")}`;
};

/** FX05's synthetic cost inputs: D = $10,000 (labor $2,500 + materials $7,500), h = 10%, m = 20%. */
const costLive = (settings: Partial<EngineSettings> = {}, sections: FixtureSection[] = [MAIN]): Live => ({
  sections,
  structures: [ZEROS],
  products: snapshotProducts(FULL_PRICES),
  settings: { ...real, version: "synthetic-quote", waste: percent("10"), overhead: percent("10"), margin: percent("20"), ...settings },
});

describe("FX05 through a frozen version: one mode per version, never stacked (PRC-4)", () => {
  interface Fx05 {
    constantsVersion: string;
    directRate: { basis: "cash" | "insurance"; billableSquares: string; expectTotal: string }[];
    costDerived: { directCost: string; overhead: string; margin: string; expectTotal: string }[];
  }
  const fx05 = fixture<Fx05>("fx05-pricing.json");

  it("prices direct-rate at $9,250.00 cash and $10,500.00 insurance for 25.00 squares", () => {
    expect(fx05.constantsVersion).toBe(CONSTANTS_VERSION);
    for (const d of fx05.directRate) {
      const r = quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: d.basis })));
      expect(formatSquares(squares(d.billableSquares))).toBe("25.00");
      expect(money(r.base)).toBe(d.expectTotal);
      expect(money(r.total)).toBe(d.expectTotal);
      expect(r.extrasTotal).toBe(0n);
      expect(r.approvable).toEqual({ ok: true, reasons: [] });
      // Approvable although the draft is incomplete (no pricebook, overhead and margin unset): never draft.complete.
      expect(r.draft.complete).toBe(false);
    }
  });

  it("prices cost-derived at $13,750.00, and each version's total is its own mode's alone", () => {
    const cd = fx05.costDerived[0]!;
    const live = costLive();
    const results = {
      cash: quoteFromSnapshot(freeze(live, choices({ mode: "direct-rate", basis: "cash" }))),
      insurance: quoteFromSnapshot(freeze(live, choices({ mode: "direct-rate", basis: "insurance" }))),
      cost: quoteFromSnapshot(freeze(live, choices({ mode: "cost-derived" }))),
    };
    expect(money(results.cost.internal.directCost)).toBe(cd.directCost);
    expect(money(results.cost.total)).toBe(cd.expectTotal);
    expect(money(results.cash.total)).toBe("9250.00");
    expect(money(results.insurance.total)).toBe("10500.00");
    // The same draft carries both alternatives; a version takes exactly one of them.
    expect(money(results.cash.internal.costDerivedTotal)).toBe(cd.expectTotal);
    expect(results.cash.pricing).toEqual({ mode: "direct-rate", basis: "cash" });
  });
});

describe("the 25-square case at 7.00/12 under the recorded constants (25-square.json)", () => {
  it("leaves the total unknown and not approvable, naming PRC-3", () => {
    const f = fixture<{ constantsVersion: string; price: { pitch: string; expectTotalKnown: boolean }[] }>("25-square.json");
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    const section = { ...MAIN, pitch: f.price[0]!.pitch };
    for (const basis of ["cash", "insurance"] as const) {
      const r = quoteFromSnapshot(freeze({ sections: [section], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis })));
      expect(r.total.known).toBe(f.price[0]!.expectTotalKnown);
      expect(r.approvable.ok).toBe(false);
      expect(r.approvable.reasons).toContain("customer pitch add-on amount unset (PRC-3)");
      expect(r.warnings.some((w) => w.code === "addon-unset" && w.constant === "PRC-3")).toBe(true);
      // The customer view says only "not set": the reason, with its constant ID, stays internal (C.2).
      expect(r.customer.total).toEqual(unknown("not set"));
    }
  });
});

describe("cost-derived on a version and the margin back-solve (A5)", () => {
  it("equals price(cost-derived) for the version's own D, including a LAB-7 add-on", () => {
    const plain = quoteFromSnapshot(freeze(costLive(), choices({ mode: "cost-derived" })));
    const d = plain.internal.directCost;
    expect(plain.total).toEqual(price({ mode: "cost-derived", directCost: d, overhead: percent("10"), margin: percent("20") }).total);
    // LAB-7 $17.19 a square on A's 25.00 squares adds $429.75: D $10,429.75, S = 10,429.75 × 1.10 / 0.80 = $14,340.91 (half-up).
    const add = quoteFromSnapshot(
      freeze(costLive(), choices({ mode: "cost-derived" }, { steepAddOns: [{ sectionId: "A", perSquare: typed(dollars("17.19")), reason: "synthetic: steep walk" }] })),
    );
    expect(money(add.internal.labor)).toBe("2929.75");
    expect(money(add.internal.directCost)).toBe("10429.75");
    expect(money(add.total)).toBe("14340.91");
    expect(add.total).toEqual(price({ mode: "cost-derived", directCost: add.internal.directCost, overhead: percent("10"), margin: percent("20") }).total);
  });

  it("back-solves 20.0000% at $13,750.00 and -10.0000% at $10,000.00 (D $10,000, h 10%)", () => {
    expect(pct(backSolveMargin(dollars("13750.00"), known(dollars("10000.00")), percent("10")))).toBe("20.0000");
    expect(pct(backSolveMargin(dollars("10000.00"), known(dollars("10000.00")), percent("10")))).toBe("-10.0000");
    expect(backSolveMargin(dollars("13750.00"), unknown("labor incomplete"), percent("10")).known).toBe(false);
    expect(backSolveMargin(dollars("13750.00"), known(dollars("10000.00")), null)).toEqual(unknown("overhead unset (PRC-5)"));
    expect(backSolveMargin(0n, known(dollars("10000.00")), percent("10")).known).toBe(false);
    expect(backSolveMargin(3n, known(0n), 0n)).toEqual(known(HUNDRED_PERCENT));
    // Half away from zero on both sides: N = 2·H − 1·(H + 1) = 999,999, m = 499,999.5 → 500,000;
    // N = 2·H − 3·(H + 1) = −1,000,003, m = −500,001.5 → −500,002.
    expect(backSolveMargin(2n, known(1n), 1n)).toEqual(known(500_000n));
    expect(backSolveMargin(2n, known(3n), 1n)).toEqual(known(-500_002n));
    const r = quoteFromSnapshot(freeze(costLive(), choices({ mode: "cost-derived" })));
    expect(pct(r.internal.impliedMargin)).toBe("20.0000");
  });
});

describe("PRC-9: a margin of 100% or more is rejected", () => {
  it("refuses a synthetic margin of 100% and of 100.0001%", () => {
    for (const margin of ["100", "100.0001"]) {
      expect(() => freeze(costLive({ margin: percent(margin) }), choices({ mode: "direct-rate", basis: "cash" }))).toThrow(
        new RangeError("A margin of 100% or more is rejected (PRC-9)"),
      );
    }
    expect(() => freeze(costLive({ margin: percent("99.9999") }), choices({ mode: "cost-derived" }))).not.toThrow();
  });

  it("refuses a negative synthetic margin, as the constants page and the margin_pct column do (PRC-6)", () => {
    for (const margin of [-1n, percent("10") * -1n]) {
      for (const pricing of [{ mode: "cost-derived" } as const, { mode: "final-entered", total: typed(dollars("11000.00")) } as const]) {
        expect(() => freeze(costLive({ margin }), choices(pricing))).toThrow(new RangeError("A margin below 0% is rejected (PRC-6)"));
      }
    }
    expect(() => freeze(costLive({ margin: 0n }), choices({ mode: "cost-derived" }))).not.toThrow();
  });
});

describe("a roof price of zero is no price (invariant 6): 0 sq ft measured", () => {
  const zero: FixtureSection = { ...MAIN, roofSqFt: "0" };
  const extra = { description: typed("Gutters"), amount: typed(dollars("500.00")) };

  it("leaves the total unknown and the version not approvable, with or without extras, and the customer sees 'not set'", () => {
    for (const extras of [[], [extra]]) {
      const r = quoteFromSnapshot(freeze({ sections: [zero], structures: [ZEROS], settings: real }, choices({ mode: "direct-rate", basis: "cash" }, { extras })));
      expect(r.base).toEqual(known(0n));
      expect(r.total).toEqual(unknown("the roof price is not more than zero"));
      expect(r.approvable).toEqual({ ok: false, reasons: ["the roof price is not more than zero"] });
      expect(r.customer.base).toEqual(unknown("not set"));
      expect(r.customer.total).toEqual(unknown("not set"));
    }
  });
});

describe("PRC-8: a per-job overhead override, with a reason, at most the company maximum", () => {
  const over = (p: string, reason = "synthetic: crane day") => ({ percent: typed(percent(p)), reason });

  it("refuses every override while PRC-8 is unset (the recorded constants)", () => {
    expect(real.overheadOverrideMax).toBeNull();
    const attempt = () => freeze(costLive(), choices({ mode: "cost-derived" }, { overheadOverride: over("12") }));
    expect(attempt).toThrow(QuoteInputError);
    expect(attempt).toThrow("PRC-8 company maximum is unset: overrides are refused");
  });

  it("with a synthetic maximum of 15%: 12% with a reason passes, 16% and a blank reason are refused", () => {
    const live = costLive({ overheadOverrideMax: percent("15") });
    const ok = quoteFromSnapshot(freeze(live, choices({ mode: "cost-derived" }, { overheadOverride: over("12") })));
    // S = 10,000 × 1.12 / 0.80 = $14,000.00
    expect(money(ok.total)).toBe("14000.00");
    expect(ok.internal.overhead).toEqual({ pct: percent("12"), source: "override", reason: "synthetic: crane day" });
    expect(ok.warnings.some((w) => w.code === "overhead-overridden" && w.constant === "PRC-8")).toBe(true);
    const errorOf = (f: () => unknown) => {
      try {
        f();
      } catch (e) {
        return e;
      }
      return null;
    };
    const high = errorOf(() => freeze(live, choices({ mode: "cost-derived" }, { overheadOverride: over("16") })));
    expect(high).toBeInstanceOf(QuoteInputError);
    expect((high as QuoteInputError).constant).toBe("PRC-8");
    expect(() => freeze(live, choices({ mode: "cost-derived" }, { overheadOverride: over("12", "  ") }))).toThrow("needs a reason (PRC-8)");
    expect(() => freeze({ ...live, settings: { ...live.settings, overhead: null } }, choices({ mode: "cost-derived" }, { overheadOverride: over("12") }))).toThrow(
      "nothing to override",
    );
    const plain = quoteFromSnapshot(freeze(live, choices({ mode: "cost-derived" })));
    expect(plain.internal.overhead).toEqual({ pct: percent("10"), source: "PRC-5", reason: null });
  });
});

describe("PRC-11 and PRC-4: a typed final price above zero, and extras only on direct-rate", () => {
  it("refuses a typed price of zero or less", () => {
    for (const total of [0n, -1n]) {
      expect(() => freeze(costLive(), choices({ mode: "final-entered", total: typed(total) }))).toThrow(new RangeError("A typed final price must be more than zero (PRC-11)"));
    }
  });

  it("refuses a typed price that is not labeled entered", () => {
    const sneaky = inferred(dollars("12500.00"), "synthetic", "2026-11-06T15:00:00Z") as never;
    expect(() => freeze(costLive(), choices({ mode: "final-entered", total: sneaky }))).toThrow(TypeError);
  });

  it("adds extras to a direct-rate price and refuses them elsewhere", () => {
    const extra = { description: typed("Synthetic skylight reflash"), amount: typed(dollars("1234.57")) };
    const r = quoteFromSnapshot(freeze(costLive(), choices({ mode: "direct-rate", basis: "cash" }, { extras: [extra] })));
    expect([money(r.base), formatDollars(r.extrasTotal), money(r.total)]).toEqual(["9250.00", "1234.57", "10484.57"]);
    for (const pricing of [{ mode: "cost-derived" } as const, { mode: "final-entered", total: typed(dollars("12500.00")) } as const]) {
      expect(() => freeze(costLive(), choices(pricing, { extras: [extra] }))).toThrow("Extras are added only to a direct-rate price");
    }
    expect(() => freeze(costLive(), choices({ mode: "direct-rate", basis: "cash" }, { extras: [{ ...extra, amount: typed(0n) }] }))).toThrow("more than zero (PRC-4)");
  });
});

describe("the margin floor in every mode (A5): synthetic D $10,000 and floor 15%", () => {
  const live = costLive({ marginFloor: percent("15") });

  it("checks the typed price, cost-derived and direct-rate alike, and never blocks approval", () => {
    const typedAt = (dollarsText: string) => quoteFromSnapshot(freeze(live, choices({ mode: "final-entered", total: typed(dollars(dollarsText)) })));
    const low = typedAt("11000.00");
    expect(low.internal.floor).toEqual(known("below floor"));
    expect(low.approvable.ok).toBe(true);
    expect(pct(low.internal.impliedMargin)).toBe("0.0000");
    expect(typedAt("13750.00").internal.floor).toEqual(known("at or above floor"));
    expect(quoteFromSnapshot(freeze(live, choices({ mode: "cost-derived" }))).internal.floor).toEqual(known("at or above floor"));
    expect(quoteFromSnapshot(freeze(live, choices({ mode: "direct-rate", basis: "cash" }))).internal.floor).toEqual(known("below floor"));
  });

  it("reads 'floor not checked' while D is unknown, and stays unknown while the price is", () => {
    const { underlayment: _none, ...withoutUnderlayment } = FULL_PRICES;
    const missing = { ...live, products: snapshotProducts(withoutUnderlayment) };
    const r = quoteFromSnapshot(freeze(missing, choices({ mode: "final-entered", total: typed(dollars("11000.00")) })));
    expect(r.internal.directCost.known).toBe(false);
    expect(r.internal.floor).toEqual(known("floor not checked"));
    const steep = quoteFromSnapshot(freeze({ ...live, sections: [{ ...MAIN, pitch: "7.00" }] }, choices({ mode: "direct-rate", basis: "cash" })));
    expect(steep.internal.floor.known).toBe(false);
  });
});

describe("excise (MNY-4): unknown while unset, and profit net of it", () => {
  it("is unknown under the recorded constants, with a warning", () => {
    const r = quoteFromSnapshot(freeze(costLive(), choices({ mode: "cost-derived" })));
    expect(real.excise).toBeNull();
    expect(r.internal.excise.known).toBe(false);
    expect(!r.internal.excise.known && r.internal.excise.reason).toContain("MNY-4");
    expect(r.internal.impliedMarginNetOfExcise.known).toBe(false);
    expect(r.warnings.some((w) => w.code === "excise-unset" && w.constant === "MNY-4")).toBe(true);
  });

  it("computes the line and the margin net of it with a synthetic 2.041%", () => {
    const r = quoteFromSnapshot(freeze(costLive({ excise: { rate: percent("2.041"), includeInBase: false } }), choices({ mode: "cost-derived" })));
    // 13,750.00 × 2.041% = 280.6375, half-up $280.64; (13,750 − 11,000 − 280.64) / 13,750 = 17.95898…% → 17.9590%.
    expect(money(r.internal.excise)).toBe("280.64");
    expect(pct(r.internal.impliedMargin)).toBe("20.0000");
    expect(pct(r.internal.impliedMarginNetOfExcise)).toBe("17.9590");
    expect(r.warnings.some((w) => w.code === "excise-unset")).toBe(false);
    expect(money(r.total)).toBe("13750.00");
  });
});

describe("LAB-6 and LAB-7 on a version: labor, D and the floor move; the direct-rate customer price never does", () => {
  // A synthetic customer pitch add-on, so the 8/12 direct-rate total is known and can be compared.
  const steep = (more: Partial<EngineSettings> = {}) => costLive({ pitchAddOnPerSquare: dollars("13.07"), ...more }, [{ ...MAIN, pitch: "8.00" }]);
  const lab6 = { sectionId: "A", amount: typed(dollars("1234.57")), reason: "synthetic: 8/12 crew quote" };
  const lab7 = { sectionId: "A", perSquare: typed(dollars("17.19")), reason: "synthetic: steep walk" };

  it("leaves 8.00/12 labor unknown without LAB-6, and fills it with LAB-6", () => {
    const none = quoteFromSnapshot(freeze(steep(), choices({ mode: "direct-rate", basis: "cash" })));
    expect(none.internal.labor.known).toBe(false);
    expect(none.internal.directCost.known).toBe(false);
    expect(none.warnings.some((w) => w.code === "labor-band-unknown" && w.constant === "LAB-4" && w.sectionId === "A")).toBe(true);

    const filled = quoteFromSnapshot(freeze(steep(), choices({ mode: "direct-rate", basis: "cash" }, { laborOverrides: [lab6] })));
    expect(money(filled.internal.labor)).toBe("1234.57");
    expect(money(filled.internal.directCost)).toBe("8734.57");
    // S = 8,734.57 × 1.10 / 0.80 = 12,010.03375 → $12,010.03
    expect(money(filled.internal.costDerivedTotal)).toBe("12010.03");
    expect(filled.warnings.filter((w) => w.sectionId === "A").map((w) => w.code)).toContain("labor-overridden");
    expect(filled.warnings.some((w) => w.code === "labor-band-unknown")).toBe(false);
    expect(filled.internal.laborOverrides).toEqual([lab6]);

    const both = quoteFromSnapshot(freeze(steep(), choices({ mode: "direct-rate", basis: "cash" }, { laborOverrides: [lab6], steepAddOns: [lab7] })));
    // 1,234.57 + 25.00 × 17.19 = 1,664.32; D 9,164.32; S = 9,164.32 × 1.375 = $12,600.94
    expect(money(both.internal.labor)).toBe("1664.32");
    expect(money(both.internal.costDerivedTotal)).toBe("12600.94");
    expect(both.warnings.some((w) => w.code === "steep-add-on" && w.constant === "LAB-7")).toBe(true);

    // 25.00 × (370.00 + 13.07) = $9,576.75 in all three.
    expect([none, filled, both].map((r) => money(r.total))).toEqual(["9576.75", "9576.75", "9576.75"]);
    expect([none, filled, both].map((r) => r.customer)).toEqual([none.customer, none.customer, none.customer]);
  });

  it("refuses LAB-6 where the band is known, above 12/12, across the threshold, on two layers, or once LAB-4 is set", () => {
    const refused = (sections: FixtureSection[], settings: Partial<EngineSettings> = {}) =>
      expect(() => freeze(costLive({ pitchAddOnPerSquare: dollars("13.07"), ...settings }, sections), choices({ mode: "cost-derived" }, { laborOverrides: [lab6] }))).toThrow(
        /\(LAB-6\)/,
      );
    refused([MAIN]);
    refused([{ ...MAIN, pitch: "12.50" }]);
    refused([{ ...MAIN, pitch: { low: "6.50", high: "7.50", highInclusive: true } }]);
    refused([{ ...MAIN, pitch: "8.00", layers: 2 }]);
    refused([{ ...MAIN, pitch: "8.00" }], { laborRates: { ...real.laborRates, schedule: { threshold: "7.00", firstBandUpper: { rise: "9.00", inclusive: true } } } });
    refused([{ ...MAIN, id: "B" }]);
    expect(() => freeze(steep(), choices({ mode: "cost-derived" }, { laborOverrides: [lab6, lab6] }))).toThrow("one labor override per section");
    expect(() => freeze(steep(), choices({ mode: "cost-derived" }, { laborOverrides: [{ ...lab6, reason: "" }] }))).toThrow("needs a reason (LAB-6)");
    // 12.00/12 is the top of LAB-6's band.
    expect(() => freeze(steep({}), choices({ mode: "cost-derived" }, { laborOverrides: [lab6] }))).not.toThrow();
    const top = costLive({}, [{ ...MAIN, pitch: "12.00" }]);
    expect(() => freeze(top, choices({ mode: "cost-derived" }, { laborOverrides: [lab6] }))).not.toThrow();
  });

  it("refuses LAB-7 outside scope: excluded, unsupported, without an area, or unknown", () => {
    const refused = (section: FixtureSection) =>
      expect(() => freeze(costLive({}, [MAIN, section]), choices({ mode: "cost-derived" }, { steepAddOns: [{ ...lab7, sectionId: "X" }] }))).toThrow(/\(LAB-7\)/);
    const x: FixtureSection = { ...MAIN, id: "X", name: "X porch", roofSqFt: "300" };
    refused({ ...x, excluded: "Customer keeps the porch" });
    refused({ ...x, system: "metal" });
    const { roofSqFt: _drop, ...noArea } = x;
    refused(noArea);
    expect(() => freeze(costLive(), choices({ mode: "cost-derived" }, { steepAddOns: [{ ...lab7, sectionId: "nope" }] }))).toThrow(/\(LAB-7\)/);
  });

  // Carson, 2026-12-14: build with the recommended option; he may change it later. A steep add-on of $0.00 is refused, not stored as a price.
  it("refuses a LAB-7 add-on of $0.00", () => {
    expect(() => freeze(costLive(), choices({ mode: "cost-derived" }, { steepAddOns: [{ ...lab7, perSquare: typed(0n) }] }))).toThrow("more than zero (LAB-7)");
  });
});

describe("a snapshot is frozen, deterministic and alone decides its result", () => {
  const live = costLive({ staleAfterHours: 72n });
  const c = choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: [typed("Gutters")] });

  it("is deeply frozen", () => {
    const s = freeze(live, c);
    const frozenEverywhere = (v: unknown): boolean =>
      v === null || typeof v !== "object" ? true : Object.isFrozen(v) && Object.values(v).every(frozenEverywhere);
    expect(frozenEverywhere(s)).toBe(true);
    expect(s.schema).toBe("rooftec.quote-snapshot/1");
    expect(s.recipe).toEqual({ id: "oc-duration", version: "r1-unvalidated" });
  });

  it("gives a deep-equal result every time, and after a canonical round trip", () => {
    const s = freeze(live, c);
    const first = quoteFromSnapshot(s);
    expect(quoteFromSnapshot(s)).toEqual(first);
    const text = snapshotToCanonical(s);
    const back = snapshotFromCanonical(text);
    expect(back).toEqual(s);
    expect(quoteFromSnapshot(back)).toEqual(first);
    expect(snapshotToCanonical(back)).toBe(text);
  });

  it("does not move when the live input changes after the freeze", () => {
    // Its own live objects, since they are mutated below.
    const input = snapshotInput(costLive({ staleAfterHours: 72n }), c);
    const s = freezeQuote(input);
    const before = quoteFromSnapshot(s);
    const text = snapshotToCanonical(s);
    // Mutate the live objects the snapshot was made from (they are not frozen).
    (input.sections[0] as { name: string }).name = "renamed";
    (input.sections[0]!.measurementIds as string[]).push("m-late");
    (input.products.shingles!.events as unknown[]).push({ id: "ev-late", seq: 9n, kind: "observed", cents: 1n, source: "late", observedAtMs: PRICED_AT, storeRef: null });
    expect(snapshotToCanonical(s)).toBe(text);
    expect(quoteFromSnapshot(s)).toEqual(before);
  });

  it("keeps its price freshness at its own pricing clock (stale-price.json: MAT-7, synthetic 72 h)", () => {
    const sp = fixture<{ constantsVersion: string }>("stale-price.json");
    expect(sp.constantsVersion).toBe(CONSTANTS_VERSION);
    const s = freeze(live, c);
    const lineState = (q: { takeoff: { lines: readonly { key: string; price: { state: string } | null }[] } }) => q.takeoff.lines.find((l) => l.key === "shingles")?.price?.state;
    expect(lineState(quoteFromSnapshot(s).draft)).toBe("current");
    // The live draft read 100 hours later is stale; the version is still priced at its frozen clock.
    const later = draftQuote({ ...liveDraftInput(live), nowMs: PRICED_AT + 100n * HOUR }, live.settings);
    expect(lineState(later)).toBe("stale");
    expect(lineState(quoteFromSnapshot(s).draft)).toBe("current");
  });

  it("pins every measurement and every event of each product, sorted and unique", () => {
    const s = freeze(live, c);
    const pins = pinnedIds(s);
    expect(pins.measurementIds).toEqual(
      ["A:roof_area", "house:eave", "house:hip", "house:pipe_boot", "house:rake", "house:ridge", "house:roof_vent", "house:valley"].sort(),
    );
    expect(pins.priceEventIds).toEqual(Object.keys(FULL_PRICES).map((k) => `ev-${k}-1`).sort());
  });

  it("refuses a missing id, a draft slot and an inferred value", () => {
    const input = snapshotInput(live, c);
    expect(() => freezeQuote({ ...input, sections: [{ ...input.sections[0]!, measurementIds: [] }] })).toThrow(/no measurement id/);
    const st = input.structures[0]!;
    expect(() => freezeQuote({ ...input, structures: [{ ...st, measurementIds: { ...st.measurementIds, eave: undefined } }] })).toThrow(/eave on House has no id/);
    const products = { ...input.products, shingles: { ...input.products.shingles!, events: [{ ...input.products.shingles!.events[0]!, id: "" }] } } as Partial<Record<RecipeLineKey, SnapshotProduct>>;
    expect(() => freezeQuote({ ...input, products })).toThrow(/Price event 1 on shingles has no id/);
    expect(() => freezeQuote({ ...input, sections: [{ ...input.sections[0]!, draft: null } as never] })).toThrow(/never enters a quote version/);
    const lidar = inferred({ kind: "exact" as const, rise: "9.25" }, "synthetic lidar", "2026-11-06T15:00:00Z") as never;
    expect(() => freezeQuote({ ...input, sections: [{ ...input.sections[0]!, pitch: lidar }] })).toThrow(/R8/);
  });
});

describe("FX07, the domain half (fx07-version-chain.json): v1 never moves while the live inputs do", () => {
  interface Fx07 {
    status: string;
    constantsVersion: string;
    settings: { version: string; priceHoldDays: string; staleAfterHours: string; waste: string };
    products: Partial<Record<RecipeLineKey, SyntheticPrice>>;
    structures: FixtureStructure[];
    sections: (FixtureSection & { pitch: FixturePitch })[];
    v1: { pricing: { mode: "direct-rate"; basis: "cash" }; expect: { billableSquares: string; total: string; insuranceDraftTotal: string } };
    changes: { kind: string; sectionId?: string; structureId?: string; measurement?: string; value?: string; line?: RecipeLineKey; price?: string; pitch?: string }[];
    expect: { live: { billableSquares: string; cashTotal: string; insuranceTotal: string }; v1Unchanged: { total: string } };
  }
  const f = fixture<Fx07>("fx07-version-chain.json");
  const settings: EngineSettings = {
    ...real,
    version: f.settings.version,
    priceHoldDays: BigInt(f.settings.priceHoldDays),
    staleAfterHours: BigInt(f.settings.staleAfterHours),
    waste: percent(f.settings.waste),
  };
  const live: Live = { sections: f.sections, structures: f.structures, products: snapshotProducts(f.products), settings };

  it("is a signed fixture on the current constants version", () => {
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(f.status).toBe("signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged");
  });

  it("prices v1 at $9,250.00, then the live draft moves to $9,620.00 and v1 stays", () => {
    const v1 = freeze(live, choices(f.v1.pricing));
    const before = quoteFromSnapshot(v1);
    const text = snapshotToCanonical(v1);
    expect(formatSquares(before.draft.directRate.billableSquares.knownPart)).toBe(f.v1.expect.billableSquares);
    expect(money(before.total)).toBe(f.v1.expect.total);
    expect(money(before.draft.directRate.insurance.total)).toBe(f.v1.expect.insuranceDraftTotal);
    expect(before.warnings.some((w) => w.code === "valid-until-unset")).toBe(false);

    // The four changes, applied to the live inputs: two corrected measurements, a new price event and a new pitch.
    let sections = [...f.sections];
    let structures = [...f.structures];
    const prices = { ...f.products };
    let extraEvent = false;
    for (const ch of f.changes) {
      if (ch.kind === "measurement" && ch.sectionId) sections = sections.map((s) => (s.id === ch.sectionId ? { ...s, roofSqFt: ch.value! } : s));
      if (ch.kind === "measurement" && ch.structureId) structures = structures.map((s) => (s.id === ch.structureId ? { ...s, edges: { ...s.edges, [ch.measurement!]: ch.value! } } : s));
      if (ch.kind === "price") extraEvent = true;
      if (ch.kind === "section") sections = sections.map((s) => (s.id === ch.sectionId ? { ...s, pitch: ch.pitch! } : s));
    }
    const products = snapshotProducts(prices);
    if (extraEvent) {
      const priceChange = f.changes.find((ch) => ch.kind === "price")!;
      const line = products[priceChange.line!]!;
      products[priceChange.line!] = {
        ...line,
        events: [...line.events, { id: "ev-shingles-2", seq: 2n, kind: "observed", cents: dollars(priceChange.price!), source: "synthetic shelf tag", observedAtMs: PRICED_AT, storeRef: null }],
      };
    }
    const moved: Live = { sections, structures, products, settings, pricedAtMs: PRICED_AT + HOUR };
    const liveDraft = draftQuote(liveDraftInput(moved), settings);
    expect(formatSquares(liveDraft.directRate.billableSquares.knownPart)).toBe(f.expect.live.billableSquares);
    expect(money(liveDraft.directRate.cash.total)).toBe(f.expect.live.cashTotal);
    expect(money(liveDraft.directRate.insurance.total)).toBe(f.expect.live.insuranceTotal);
    // The live shingle line took the new price; v1's did not.
    const shingleUnit = (q: typeof liveDraft) => q.takeoff.lines.find((l) => l.key === "shingles")?.price;
    expect(shingleUnit(liveDraft)).toMatchObject({ cents: dollars("73.19") });
    expect(shingleUnit(quoteFromSnapshot(v1).draft)).toMatchObject({ cents: dollars("71.37") });

    // v1: the same text, the same result, the same pins.
    expect(snapshotToCanonical(v1)).toBe(text);
    expect(quoteFromSnapshot(v1)).toEqual(before);
    expect(money(quoteFromSnapshot(snapshotFromCanonical(text)).total)).toBe(f.expect.v1Unchanged.total);
    expect(pinnedIds(v1).priceEventIds).toEqual(["ev-shingles-1", "ev-underlayment-1"]);
  });
});

describe("the version lifecycle", () => {
  it("has exactly the listed moves", () => {
    expect(VERSION_TRANSITIONS).toEqual({
      draft: ["approved", "returned", "voided"],
      returned: [],
      approved: ["issued", "accepted", "declined", "voided"],
      issued: ["accepted", "declined", "voided"],
      accepted: [],
      declined: [],
      voided: [],
    });
    expect(canTransition("draft", "approved")).toBe(true);
    expect(canTransition("approved", "accepted")).toBe(true);
    expect(canTransition("approved", "issued")).toBe(true);
    expect(canTransition("issued", "accepted")).toBe(true);
    expect(canTransition("issued", "declined")).toBe(true);
    expect(() => canTransition("accepted", "voided" as never)).toThrow("cannot become voided");
    expect(() => canTransition("returned", "approved" as never)).toThrow(RangeError);
    // T13: sending never accepts, and an issued version never goes back to approved; declined is final.
    expect(() => canTransition("issued", "approved" as never)).toThrow(RangeError);
    expect(() => canTransition("declined", "accepted" as never)).toThrow(RangeError);
  });

  it("accepts only an approved, current, unexpired version with a valid-until", () => {
    const base = { state: "approved" as const, superseded: false, validUntil: "2026-12-07", today: "2026-11-07" };
    expect(acceptCheck(base)).toEqual({ ok: true });
    expect(acceptCheck({ ...base, today: "2026-12-07" })).toEqual({ ok: true });
    expect(acceptCheck({ ...base, today: "2026-12-08" })).toEqual({ ok: false, code: "expired" });
    expect(acceptCheck({ ...base, superseded: true })).toEqual({ ok: false, code: "superseded" });
    expect(acceptCheck({ ...base, validUntil: null })).toEqual({ ok: false, code: "validity_unknown" });
    for (const state of ["draft", "returned", "accepted", "declined", "voided"] as const) expect(acceptCheck({ ...base, state })).toEqual({ ok: false, code: "not_approved" });
    expect(() => acceptCheck({ ...base, today: "Nov 7" })).toThrow(RangeError);
  });

  it("accepts an issued version on the same terms as an approved one (T13: sending is never acceptance)", () => {
    const base = { state: "issued" as const, superseded: false, validUntil: "2026-12-07", today: "2026-11-07" };
    expect(acceptCheck(base)).toEqual({ ok: true });
    expect(acceptCheck({ ...base, today: "2026-12-08" })).toEqual({ ok: false, code: "expired" });
    expect(acceptCheck({ ...base, superseded: true })).toEqual({ ok: false, code: "superseded" });
    expect(acceptCheck({ ...base, validUntil: null })).toEqual({ ok: false, code: "validity_unknown" });
  });

  it("records a decline only on an approved or issued version, with a reason (T13)", () => {
    expect(declineCheck({ state: "approved", reason: "Went with another bid" })).toEqual({ ok: true });
    expect(declineCheck({ state: "issued", reason: "Went with another bid" })).toEqual({ ok: true });
    expect(declineCheck({ state: "issued", reason: "   " })).toEqual({ ok: false, code: "reason_required" });
    for (const state of ["draft", "returned", "accepted", "declined", "voided"] as const) {
      expect(declineCheck({ state, reason: "No" })).toEqual({ ok: false, code: "not_approved" });
    }
  });
});

describe("FX06 on finalized quotes (fx06-finalized.json): warnings frozen with each version, never blocking", () => {
  interface Version {
    pricing: { mode: "direct-rate"; basis: "cash" } | { mode: "final-entered"; total: string };
    expect: { totalKnown?: boolean; total?: string; approvable: boolean; addedCodes: string[] };
  }
  interface Fx06Finalized {
    status: string;
    constantsVersion: string;
    roof: string;
    versions: { directRate: Version; typed: Version };
    expect: { draftCodes: string[]; noKeyMatching: string };
  }
  const f = fixture<Fx06Finalized>("fx06-finalized.json");
  const roof = fixture<{ structures: FixtureStructure[]; sections: FixtureSection[] }>(f.roof);
  const live = { sections: roof.sections, structures: roof.structures, settings: real };
  const keysDeep = (v: unknown, out: string[] = []): string[] => {
    if (Array.isArray(v)) for (const x of v) keysDeep(x, out);
    else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) (out.push(k), keysDeep(x, out));
    return out;
  };

  it("matches the live draft's codes, which the version keeps", () => {
    expect([f.status, f.constantsVersion]).toEqual(["signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged", CONSTANTS_VERSION]);
    const draftCodes = [...new Set(draftQuote(liveDraftInput(live), real).warnings.map((w) => w.code))];
    expect(draftCodes).toEqual(f.expect.draftCodes);
  });

  for (const [name, v] of Object.entries(f.versions)) {
    it(`${name}: the draft's codes plus the version's own, and no acknowledgment anywhere`, () => {
      const pricing = v.pricing.mode === "final-entered" ? { mode: "final-entered" as const, total: typed(dollars(v.pricing.total)) } : v.pricing;
      const r = quoteFromSnapshot(freeze(live, choices(pricing)));
      expect([...new Set(r.warnings.map((w) => w.code))]).toEqual([...f.expect.draftCodes, ...v.expect.addedCodes]);
      expect(r.approvable.ok).toBe(v.expect.approvable);
      if (v.expect.totalKnown !== undefined) expect(r.total.known).toBe(v.expect.totalKnown);
      if (v.expect.total !== undefined) expect(money(r.total)).toBe(v.expect.total);
      expect(keysDeep(r).filter((k) => new RegExp(f.expect.noKeyMatching, "i").test(k))).toEqual([]);
      for (const w of r.warnings) expect(w.message).not.toContain("$");
    });
  }
});

describe("money branches each pinned by a test that fails when it changes (review F37)", () => {
  const extra = (amount: string) => ({ description: typed("Synthetic skylight reflash"), amount: typed(dollars(amount)) });

  it("checks the floor on the roof price, never on the total with extras (open item 10)", () => {
    // D $10,000, floor 15%: the $9,250.00 cash roof is below the floor; with a $5,000.00 extra the total would pass it.
    const r = quoteFromSnapshot(freeze(costLive({ marginFloor: percent("15") }), choices({ mode: "direct-rate", basis: "cash" }, { extras: [extra("5000.00")] })));
    expect(money(r.total)).toBe("14250.00");
    expect(r.internal.floor).toEqual(known("below floor"));
  });

  it("bills excise on the total, extras included (MNY-4), and nets it against the roof price's margin", () => {
    const rate = percent("2.041");
    const r = quoteFromSnapshot(freeze(costLive({ excise: { rate, includeInBase: false } }), choices({ mode: "direct-rate", basis: "cash" }, { extras: [extra("1234.57")] })));
    // 10,484.57 × 2.041% = 213.98977…, half-up $213.99; the roof alone would be $188.79.
    expect(money(r.internal.excise)).toBe("213.99");
    expect(r.internal.excise).toEqual(exciseLine(dollars("10484.57"), rate));
    expect(r.internal.excise).not.toEqual(exciseLine(dollars("9250.00"), rate));
  });

  it("takes an overhead override exactly at the company maximum (PRC-8) and refuses one 0.0001% above it", () => {
    const live = costLive({ overheadOverrideMax: percent("15") });
    const over = (p: string) => ({ percent: typed(percent(p)), reason: "synthetic: crane day" });
    const at = quoteFromSnapshot(freeze(live, choices({ mode: "cost-derived" }, { overheadOverride: over("15") })));
    expect(at.internal.overhead).toEqual({ pct: percent("15"), source: "override", reason: "synthetic: crane day" });
    expect(() => freeze(live, choices({ mode: "cost-derived" }, { overheadOverride: over("15.0001") }))).toThrow("above the company maximum is refused (PRC-8)");
  });

  it("rounds a LAB-7 add-on half-up to the cent: 0.50 squares at $0.01 adds $0.01", () => {
    const small = [{ ...MAIN, roofSqFt: "50" }];
    const plain = quoteFromSnapshot(freeze(costLive({}, small), choices({ mode: "cost-derived" })));
    const added = quoteFromSnapshot(
      freeze(costLive({}, small), choices({ mode: "cost-derived" }, { steepAddOns: [{ sectionId: "A", perSquare: typed(dollars("0.01")), reason: "synthetic: steep walk" }] })),
    );
    expect(plain.internal.labor.known && added.internal.labor.known).toBe(true);
    if (plain.internal.labor.known && added.internal.labor.known) expect(added.internal.labor.value - plain.internal.labor.value).toBe(1n);
  });

  it("refuses LAB-6 at exactly 7.00/12, where labor is known, and takes it from 7.01/12 (LAB-6)", () => {
    const lab6 = { sectionId: "A", amount: typed(dollars("1234.57")), reason: "synthetic: crew quote" };
    const at = (pitch: string) => () => freeze(costLive({}, [{ ...MAIN, pitch }]), choices({ mode: "cost-derived" }, { laborOverrides: [lab6] }));
    expect(at("7.00")).toThrow(/\(LAB-6\)/);
    expect(quoteFromSnapshot(freeze(costLive({}, [{ ...MAIN, pitch: "7.00" }]), choices({ mode: "cost-derived" }))).internal.labor.known).toBe(true);
    expect(at("7.01")).not.toThrow();
  });
});
