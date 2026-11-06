import { describe, expect, it } from "vitest";

import {
  CONSTANTS_VERSION,
  type DraftQuote,
  type DraftQuoteInput,
  type EngineSettings,
  type Maybe,
  type PriceEvent,
  type ProductConversion,
  type RecipeLineKey,
  dollars,
  draft,
  draftQuote,
  formatDollars,
  formatSquares,
  percent,
  settingsFromConstants,
} from "../src";
import { AT, type FixturePitch, type FixtureSection, type FixtureStructure, fixture, sectionInput, structureInput } from "./fixture-input";

const real = settingsFromConstants();
const HOUR = 3_600_000n;
const NOW = 1_767_225_600_000n + 24n * HOUR;

const money = (m: Maybe<bigint>): string | null => (m.known ? formatDollars(m.value) : null);

function build(sections: readonly FixtureSection[], structures: readonly FixtureStructure[], products: DraftQuoteInput["products"] = {}): DraftQuoteInput {
  return { sections: sections.map(sectionInput), structures: structures.map(structureInput), products, nowMs: NOW };
}

interface ExpectedWarning {
  code: string;
  sectionId?: string;
  structureId?: string;
  constant?: string | null;
  messageContains?: string;
}

function expectWarnings(q: DraftQuote, expected: readonly ExpectedWarning[]): void {
  for (const e of expected) {
    const found = q.warnings.filter(
      (w) =>
        w.code === e.code &&
        (e.sectionId === undefined || w.sectionId === e.sectionId) &&
        (e.structureId === undefined || w.structureId === e.structureId) &&
        (e.constant === undefined || w.constant === e.constant) &&
        (e.messageContains === undefined || w.message.includes(e.messageContains)),
    );
    expect(found.length, JSON.stringify(e)).toBeGreaterThan(0);
  }
}

/** Every object key anywhere in a value (the quote holds bigints, so no JSON.stringify). */
function keysDeep(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) keysDeep(v, out);
  else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysDeep(v, out);
    }
  }
  return out;
}

const noMoneyInWarnings = (q: DraftQuote) => {
  for (const w of q.warnings) expect(w.message).not.toContain("$");
};

describe("FX06 warning-only on draft quotes (fx06-warning-only.json)", () => {
  interface Fx06Expect {
    laborKnownTotal: string;
    laborComplete: boolean;
    cashBaseKnownPart: string;
    insuranceBaseKnownPart: string;
    directRateTotalKnown: boolean;
    complete?: boolean;
    shinglesKnown?: boolean;
    shinglesReasonContains?: string;
    warnings: ExpectedWarning[];
    noKeyMatching?: string;
  }
  interface Fx06 {
    constantsVersion: string;
    status: string;
    structures: FixtureStructure[];
    sections: FixtureSection[];
    expect: Fx06Expect;
    variants: { name: string; sectionId: string; pitch: FixturePitch; expect: Fx06Expect }[];
  }
  const f = fixture<Fx06>("fx06-warning-only.json");

  const check = (q: DraftQuote, e: Fx06Expect) => {
    expect(formatDollars(q.labor.knownTotal)).toBe(e.laborKnownTotal);
    expect(q.labor.complete).toBe(e.laborComplete);
    expect(formatDollars(q.directRate.cash.baseKnownPart)).toBe(e.cashBaseKnownPart);
    expect(formatDollars(q.directRate.insurance.baseKnownPart)).toBe(e.insuranceBaseKnownPart);
    expect(q.directRate.cash.total.known).toBe(e.directRateTotalKnown);
    expect(q.directRate.insurance.total.known).toBe(e.directRateTotalKnown);
    expect(q.directRate.cash.complete).toBe(false);
    expectWarnings(q, e.warnings);
    noMoneyInWarnings(q);
  };

  it("is a proposed fixture on the current constants version", () => {
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(f.status).toBe("proposed: awaiting Carson's sign-off");
  });

  it("warns without blocking: known parts, incomplete totals, and no acknowledgment anywhere", () => {
    const q = draftQuote(build(f.sections, f.structures), real);
    check(q, f.expect);
    expect(q.complete).toBe(f.expect.complete);
    const shingles = q.takeoff.lines.find((l) => l.key === "shingles")!;
    expect(shingles.quantity.known).toBe(f.expect.shinglesKnown);
    expect(!shingles.quantity.known && shingles.quantity.reason).toContain(f.expect.shinglesReasonContains);
    expect(keysDeep(q).filter((k) => new RegExp(f.expect.noKeyMatching!, "i").test(k))).toEqual([]);
    expect(q.constantsVersion).toBe(CONSTANTS_VERSION);
  });

  it("recomputes the same warnings on every read (they persist because they are recomputed)", () => {
    const runs = [1, 2, 3].map(() => draftQuote(build(f.sections, f.structures), real).warnings);
    expect(runs[1]).toEqual(runs[0]);
    expect(runs[2]).toEqual(runs[0]);
    expect(runs[0]!.length).toBeGreaterThan(0);
  });

  for (const v of f.variants) {
    it(v.name, () => {
      const sections = f.sections.map((s) => (s.id === v.sectionId ? { ...s, pitch: v.pitch } : s));
      check(draftQuote(build(sections, f.structures), real), v.expect);
    });
  }
});

describe("hip plus dormer (hip-dormer.json, S30)", () => {
  interface Hip {
    constantsVersion: string;
    status: string;
    structures: FixtureStructure[];
    sections: FixtureSection[];
    expect: {
      pricedSections: string[];
      workNotIncluded: { sectionId: string; reason: string }[];
      areas: Record<string, { squares: string; method: string; exactSqFt: string | null }>;
      slopeFactors: Record<string, string>;
      labor: { knownTotal: string; complete: boolean; lines: Record<string, string | null>; unknownReasonContains: string };
      directRate: { billableSquares: string; cashBaseKnownPart: string; insuranceBaseKnownPart: string; totalKnown: boolean };
      warnings: ExpectedWarning[];
    };
  }
  const f = fixture<Hip>("hip-dormer.json");
  const q = draftQuote(build(f.sections, f.structures), real);
  const section = (id: string) => q.sections.find((s) => s.id === id)!;

  it("is a proposed fixture on the current constants version", () => {
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(f.status).toBe("proposed: awaiting Carson's sign-off");
  });

  it("prices exactly A, B, C and G, and lists the porch under work not included", () => {
    expect(q.sections.filter((s) => s.scope.kind === "in-scope").map((s) => s.id)).toEqual(f.expect.pricedSections);
    expect(q.workNotIncluded.map((w) => ({ sectionId: w.sectionId, reason: w.reason }))).toEqual(f.expect.workNotIncluded);
    expect(section("P").labor).toBeNull();
    expect(section("P").customer).toBeNull();
    expect(q.warnings.filter((w) => w.sectionId === "P")).toEqual([]);
  });

  it("takes each section's area from its own method (D3)", () => {
    for (const [id, a] of Object.entries(f.expect.areas)) {
      const s = section(id);
      expect(s.area.squares.known && formatSquares(s.area.squares.value)).toBe(a.squares);
      expect(s.area.method).toBe(a.method);
      expect(s.area.exactSqFt).toBe(a.exactSqFt);
    }
    // The porch's 180 sq ft never reaches the takeoff.
    const shingles = q.takeoff.lines.find((l) => l.key === "shingles")!;
    expect(shingles.input.total).toEqual({ known: true, value: "2938" });
  });

  it("shows each section's slope factor", () => {
    for (const [id, text] of Object.entries(f.expect.slopeFactors)) expect(section(id).slopeFactor).toEqual({ known: true, value: text });
  });

  it("prices labor per section and leaves the 9/12 dormer unknown (LAB-4)", () => {
    expect(formatDollars(q.labor.knownTotal)).toBe(f.expect.labor.knownTotal);
    expect(q.labor.complete).toBe(f.expect.labor.complete);
    for (const [id, amount] of Object.entries(f.expect.labor.lines)) {
      const labor = section(id).labor!;
      expect(money(labor)).toBe(amount);
      if (amount === null) expect(!labor.known && labor.reason).toContain(f.expect.labor.unknownReasonContains);
    }
  });

  it("gives the known base for both bases and leaves the totals unknown (PRC-3)", () => {
    expect(formatSquares(q.directRate.billableSquares)).toBe(f.expect.directRate.billableSquares);
    expect(formatDollars(q.directRate.cash.baseKnownPart)).toBe(f.expect.directRate.cashBaseKnownPart);
    expect(formatDollars(q.directRate.insurance.baseKnownPart)).toBe(f.expect.directRate.insuranceBaseKnownPart);
    expect(q.directRate.cash.total.known).toBe(f.expect.directRate.totalKnown);
    expect(q.directRate.insurance.total.known).toBe(f.expect.directRate.totalKnown);
    expectWarnings(q, f.expect.warnings);
    noMoneyInWarnings(q);
  });
});

describe("labor conditions and scope", () => {
  const house: FixtureStructure = { id: "house", name: "House", kind: "house" };
  const asphalt = (id: string, over: Partial<FixtureSection> = {}): FixtureSection => ({
    id,
    structureId: "house",
    name: id,
    system: "asphalt_shingle",
    stories: 1,
    layers: 1,
    pitch: "6.00",
    roofSqFt: "1000",
    ...over,
  });

  it("leaves labor unknown for two layers (LAB-5) or unrecorded layers, while the base still prices", () => {
    const q = draftQuote(build([asphalt("A", { layers: 2 }), asphalt("B", { layers: null })], [house]), real);
    expect(q.sections.map((s) => s.labor?.known)).toEqual([false, false]);
    expect(q.labor.complete).toBe(false);
    expect(formatDollars(q.labor.knownTotal)).toBe("0.00");
    expectWarnings(q, [
      { code: "layers-not-one", sectionId: "A", constant: "LAB-5" },
      { code: "layers-missing", sectionId: "B" },
    ]);
    expect(formatDollars(q.directRate.cash.baseKnownPart)).toBe("7400.00");
    expect(q.directRate.cash.complete).toBe(true);
  });

  it("warns on an unsupported or unrecorded system in scope and leaves every total incomplete (Dec. 2)", () => {
    const q = draftQuote(build([asphalt("A"), asphalt("M", { system: "metal" }), asphalt("N", { system: null })], [house]), real);
    expectWarnings(q, [
      { code: "system-unsupported", sectionId: "M" },
      { code: "system-missing", sectionId: "N" },
    ]);
    expect(q.warnings.filter((w) => w.code === "system-unsupported")).toHaveLength(1);
    expect(formatDollars(q.labor.knownTotal)).toBe("1000.00");
    expect(q.labor.complete).toBe(false);
    expect(formatDollars(q.directRate.cash.baseKnownPart)).toBe("3700.00");
    expect(q.directRate.cash.complete).toBe(false);
    expect(q.directRate.cash.total.known).toBe(false);
    expect(q.sections.find((s) => s.id === "M")!.customer!.cash.base.known).toBe(false);
  });

  it("keeps an excluded section out of every total, with its reason under work not included", () => {
    const q = draftQuote(build([asphalt("A"), asphalt("X", { excluded: "Customer keeps the garage roof" })], [house]), real);
    expect(q.workNotIncluded).toEqual([{ sectionId: "X", name: "X", reason: "Customer keeps the garage roof" }]);
    expect(formatDollars(q.directRate.cash.baseKnownPart)).toBe("3700.00");
    expect(q.directRate.cash.complete).toBe(true);
    expect(q.labor.complete).toBe(true);
  });

  it("never lets a draft fill a measured value (N18-17)", () => {
    const input = build([asphalt("A", { roofSqFt: undefined })], [house]);
    const withDraft: DraftQuoteInput = { ...input, sections: [{ ...input.sections[0]!, draft: draft(1300n, "synthetic lidar draft", AT) }] };
    const q = draftQuote(withDraft, real);
    const s = q.sections[0]!;
    expect(s.area.squares.known).toBe(false);
    expect(s.draftBeside.draft).toBe(1300n);
    expect(s.draftBeside.measured.known).toBe(false);
    expect(s.labor?.known).toBe(false);
    expect(formatDollars(q.directRate.cash.baseKnownPart)).toBe("0.00");
    expect(q.directRate.cash.complete).toBe(false);
    expectWarnings(q, [{ code: "area-missing", sectionId: "A" }]);
  });

  it("runs the two-mode check only when both modes exist, and shows agreement unknown while QTY-6 is unset", () => {
    const q = draftQuote(build([asphalt("A", { pitch: "5.00", roofSqFt: "1240", plan: { sqFt: "1136.00", edge: "drip_line" } })], [house]), real);
    const s = q.sections[0]!;
    expect(s.area.method).toBe("sloped_area_on_roof");
    expect(s.twoMode?.difference).toEqual({ known: true, value: "9.33" });
    expect(s.twoMode?.agrees.known).toBe(false);
    expectWarnings(q, [{ code: "two-mode-not-run", sectionId: "A", constant: "QTY-6" }]);
  });
});

describe("FX05 with a synthetic pricebook: the modes never stack (PRC-4)", () => {
  interface Fx05 {
    directRate: { basis: "cash" | "insurance"; expectTotal: string }[];
    costDerived: { directCost: string; overhead: string; margin: string; expectTotal: string }[];
  }
  const fx05 = fixture<Fx05>("fx05-pricing.json");
  const cd = fx05.costDerived[0]!;
  const settings: EngineSettings = { ...real, version: "synthetic-fx05", waste: percent("10"), overhead: percent(cd.overhead), margin: percent(cd.margin) };
  const observed = (price: string): PriceEvent[] => [
    { seq: 1n, kind: "observed", cents: dollars(price), source: "synthetic test price", observedAtMs: NOW - HOUR, storeRef: null },
  ];
  const product = (line: RecipeLineKey, unit: ProductConversion["packageUnit"], coverage: string | null, price: string) => ({
    productId: `p-${line}`,
    sku: `SYN-${line.length}`,
    name: `Synthetic ${line}`,
    packageUnit: unit,
    coverage,
    coverageSource: coverage === null ? null : "synthetic test value",
    events: observed(price),
  });
  const products: DraftQuoteInput["products"] = {
    shingles: product("shingles", "bundle", null, "75.00"),
    underlayment: product("underlayment", "roll", "1000", "100.00"),
    fasteners: product("fasteners", "box", "2750", "900.00"),
    starter: product("starter", "bundle", "100", "40.00"),
    hip_ridge: product("hip_ridge", "bundle", "30", "50.00"),
    ice_water: product("ice_water", "roll", "66", "90.00"),
    drip_edge: product("drip_edge", "piece", "10", "8.00"),
    vents: product("vents", "each", "1", "20.00"),
    pipe_boots: product("pipe_boots", "each", "1", "15.00"),
  };
  const zeros: FixtureStructure = {
    id: "house",
    name: "House",
    kind: "house",
    edges: { eave: "0", rake: "0", hip: "0", ridge: "0", valley: "0" },
    counts: { roof_vent: "0", pipe_boot: "0" },
  };
  const main: FixtureSection = { id: "A", structureId: "house", name: "A", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "2500" };
  const q = draftQuote(build([main], [zeros], products), settings);

  it("computes D from labor and the priced takeoff: $10,000, and S = $13,750 from fx05-pricing.json", () => {
    expect(formatDollars(q.labor.knownTotal)).toBe("2500.00");
    expect(formatDollars(q.materials.knownTotal)).toBe("7500.00");
    expect(q.materials.complete).toBe(true);
    expect(money(q.directCost.value)).toBe(cd.directCost);
    expect(q.directCost.scope).toBe("labor and materials only");
    expect(money(q.costDerived.total)).toBe(cd.expectTotal);
    const units = Object.fromEntries(q.takeoff.lines.map((l) => [l.key, l.quantity.known ? l.quantity.value.units.toString() : null]));
    expect(units).toEqual({ shingles: "84", starter: "0", hip_ridge: "0", underlayment: "3", ice_water: "0", drip_edge: "0", vents: "0", pipe_boots: "0", fasteners: "1" });
  });

  it("keeps direct-rate at its own FX05 values, never added to cost-derived", () => {
    for (const d of fx05.directRate) expect(money(q.directRate[d.basis].total)).toBe(d.expectTotal);
    const totals = [q.directRate.cash.total, q.directRate.insurance.total, q.costDerived.total].map(money);
    expect(totals).toEqual([fx05.directRate[0]!.expectTotal, fx05.directRate[1]!.expectTotal, cd.expectTotal]);
    expect(keysDeep(q).some((k) => /combined|stacked|sum/i.test(k))).toBe(false);
  });

  it("makes D and S unknown when one price is missing, and the floor not checked", () => {
    const missing = draftQuote(build([main], [zeros], { ...products, underlayment: { ...products.underlayment!, events: [] } }), {
      ...settings,
      marginFloor: percent("20"),
    });
    const underlayment = missing.takeoff.lines.find((l) => l.key === "underlayment")!;
    expect(underlayment.price).toEqual({ state: "missing" });
    expect(underlayment.extended.known).toBe(false);
    expect(missing.materials.complete).toBe(false);
    expect(missing.directCost.value.known).toBe(false);
    expect(missing.costDerived.total.known).toBe(false);
    expect(missing.floor.cash).toBe("floor not checked");
    expectWarnings(missing, [{ code: "price-missing", constant: null }, { code: "floor-not-checked" }]);
  });

  it("checks the floor on each known total once D is known (synthetic floor)", () => {
    const floored = draftQuote(build([main], [zeros], products), { ...settings, marginFloor: percent("20") });
    expect(floored.floor).toEqual({ cash: "below floor", insurance: "below floor", costDerived: "at or above floor" });
  });

  it("shows prices as freshness unknown while MAT-7 is unset, still known", () => {
    for (const l of q.takeoff.lines) expect(l.price?.state).toBe("freshness-unknown");
    expectWarnings(q, [{ code: "price-freshness-unknown", constant: "MAT-7" }, { code: "store-unverified", constant: "MAT-4" }]);
  });

  it("traces every known number to measurements, constants and the recipe version", () => {
    expect(q.constantsVersion).toBe("synthetic-fx05");
    for (const l of q.takeoff.lines) {
      expect(l.quantity.known).toBe(true);
      expect(l.provenance.recipeVersion).toBe("oc-duration r1-unvalidated");
      expect(l.provenance.constantsVersion).toBe("synthetic-fx05");
      expect(l.provenance.constants.length).toBeGreaterThan(0);
      expect(l.provenance.measurementIds.length).toBeGreaterThan(0);
    }
    for (const s of q.sections) if (s.area.squares.known) expect(s.measurementIds.length).toBeGreaterThan(0);
    noMoneyInWarnings(q);
  });

  it("never throws on missing data: an empty job still answers, with its unknowns named", () => {
    const empty = draftQuote({ sections: [], structures: [], products: {}, nowMs: NOW }, real);
    expect(empty.labor.complete).toBe(true);
    expect(empty.takeoff.complete).toBe(false); // waste unset (QTY-3), no products
    expect(empty.costDerived.total.known).toBe(false);
  });
});
