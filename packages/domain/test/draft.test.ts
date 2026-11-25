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
  illustrative,
  inferred,
  known,
  percent,
  settingsFromConstants,
  squares,
  unknown,
  warn,
} from "../src/server";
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
  line?: string;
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
        (e.line === undefined || w.line === e.line) &&
        (e.constant === undefined || w.constant === e.constant) &&
        (e.messageContains === undefined || w.message.includes(e.messageContains)),
    );
    expect(found.length, JSON.stringify(e)).toBeGreaterThan(0);
  }
}

// A synthetic pricebook for every recipe line (test-only values, never a setting).
const observed = (price: string, atMs: bigint = NOW - HOUR): PriceEvent[] => [
  { seq: 1n, kind: "observed", cents: dollars(price), source: "synthetic test price", observedAtMs: atMs, storeRef: null },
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

  it("is a signed fixture on the current constants version", () => {
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(f.status).toBe("signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged");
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

  it("is a signed fixture on the current constants version", () => {
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(f.status).toBe("signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged");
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
    // Every in-scope section has a known area, so the billable squares are complete though the totals are not.
    expect(formatSquares(q.directRate.billableSquares.knownPart)).toBe(f.expect.directRate.billableSquares);
    expect(q.directRate.billableSquares.total).toEqual(known(squares(f.expect.directRate.billableSquares)));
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

describe("uncertain measurements raise a nonblocking warning (Dec. 6, review F10)", () => {
  const house: FixtureStructure = { id: "house", name: "House", kind: "house", edges: { eave: "1200" }, counts: { pipe_boot: "2" } };
  const a: FixtureSection = { ...main, roofSqFt: "1240" };
  const uncertain = (q: DraftQuote) => q.warnings.filter((w) => w.code === "measurement-uncertain");

  it("warns for an area, edge or count recorded with an uncertainty above 0, and changes no number", () => {
    const plain = build([a], [house]);
    const withU: DraftQuoteInput = {
      ...plain,
      sections: [{ ...plain.sections[0]!, uncertainty: { roof_area: "300.00" } }],
      structures: [{ ...plain.structures[0]!, uncertainty: { eave: "6.00", pipe_boot: "1.00", ridge: "0.00" } }],
    };
    const q = draftQuote(withU, real);
    const base = draftQuote(plain, real);
    expect(uncertain(base)).toEqual([]);
    expect(uncertain(q).map((w) => [w.sectionId ?? w.structureId, w.message])).toEqual([
      ["A", "A: roof area recorded with an uncertainty of ±300.00 sq ft; used as recorded"],
      ["house", "House: eave recorded with an uncertainty of ±6.00 in; used as recorded"],
      ["house", "House: pipe boots recorded with an uncertainty of ±1.00; used as recorded"],
    ]);
    // Nonblocking: the same totals, and no money in the warning.
    expect(q.labor.squares).toEqual(base.labor.squares);
    expect(q.directRate.cash.baseKnownPart).toBe(base.directRate.cash.baseKnownPart);
    noMoneyInWarnings(q);
  });

  it("warns for a pitch recorded as a range, even one wholly on one side of a threshold", () => {
    const q = draftQuote(build([{ ...a, pitch: { low: "4.00", high: "5.00", highInclusive: true } }], [house]), real);
    expect(uncertain(q)).toEqual([expect.objectContaining({ sectionId: "A", message: "A: pitch recorded as a range, 4.00 to 5.00/12" })]);
    expect(q.labor.complete).toBe(true);
    expect(uncertain(draftQuote(build([{ ...a, pitch: "4.50" }], [house]), real))).toEqual([]);
  });

  it("says nothing for an excluded section or a structure that carries no section in scope", () => {
    const plain = build([a, { ...a, id: "X", name: "X", structureId: "shed", excluded: "Customer keeps the shed" }], [house, { id: "shed", name: "Shed", kind: "other" }]);
    const q = draftQuote(
      {
        ...plain,
        sections: [plain.sections[0]!, { ...plain.sections[1]!, uncertainty: { roof_area: "50.00" } }],
        structures: [plain.structures[0]!, { ...plain.structures[1]!, uncertainty: { eave: "12.00" } }],
      },
      real,
    );
    expect(uncertain(q)).toEqual([]);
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
    expect(missing.floor.cash).toEqual(known("floor not checked"));
    expect(missing.floor.costDerived).toEqual(unknown("the cost-derived total is unknown"));
    expectWarnings(missing, [{ code: "price-missing", constant: null }, { code: "floor-not-checked" }]);
  });

  it("keeps D and S unknown while any labor is unknown, even with every material priced", () => {
    // B at two layers (LAB-5, no labor line at all) or at 9/12 (LAB-4, an unknown labor line).
    for (const over of [{ layers: 2 }, { pitch: "9.00" }]) {
      const q2 = draftQuote(build([main, { ...main, id: "B", name: "B", roofSqFt: "100", ...over }], [zeros], products), settings);
      expect(q2.materials.complete, JSON.stringify(over)).toBe(true);
      expect(q2.labor.complete).toBe(false);
      expect(formatDollars(q2.labor.knownTotal)).toBe("2500.00");
      expect(q2.directCost.value).toEqual(unknown("labor incomplete"));
      expect(q2.costDerived.total.known).toBe(false);
      expect(q2.complete).toBe(false);
    }
  });

  it("leaves the takeoff and materials incomplete while an in-scope section has no automatic takeoff (review F5, Dec. 2)", () => {
    for (const [system, why] of [
      ["metal", "unsupported roof system (Dec. 2)"],
      [null, "roof system not recorded"],
    ] as const) {
      const q2 = draftQuote(build([main, { ...main, id: "M", name: "M", system, roofSqFt: "800" }], [zeros], products), settings);
      // Every recipe line is known and priced for A, but M's materials are not in it.
      for (const l of q2.takeoff.lines) expect(l.extended.known, `${String(system)} ${l.key}`).toBe(true);
      expect(q2.takeoff.complete, String(system)).toBe(false);
      expect(q2.materials.complete).toBe(false);
      expect(formatDollars(q2.materials.knownTotal)).toBe("7500.00");
      expect(q2.materials.total).toEqual(unknown(`materials unknown for M (${why})`));
      expect(q2.directCost.value).toEqual(unknown("labor incomplete; materials incomplete"));
      expect(q2.complete).toBe(false);
    }
    // An excluded section is out of the job, so it leaves the materials complete.
    const kept = draftQuote(build([main, { ...main, id: "X", name: "X", system: "metal", roofSqFt: "800", excluded: "Customer keeps the metal porch" }], [zeros], products), settings);
    expect(kept.takeoff.complete).toBe(true);
    expect(kept.materials.complete).toBe(true);
    expect(money(kept.materials.total)).toBe("7500.00");
  });

  it("checks the floor on each known total once D is known (synthetic floor)", () => {
    const floored = draftQuote(build([main], [zeros], products), { ...settings, marginFloor: percent("20") });
    expect(floored.floor).toEqual({ cash: known("below floor"), insurance: known("below floor"), costDerived: known("at or above floor") });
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

});

describe("nothing in scope is unknown, never a known $0 (invariant 6)", () => {
  const synthetic: EngineSettings = { ...real, version: "synthetic-empty", waste: percent("10"), overhead: percent("10"), margin: percent("20") };
  const house: FixtureStructure = { id: "house", name: "House", kind: "house" };
  const NOTHING = "no roof section in scope";

  const expectAllUnknown = (q: DraftQuote) => {
    for (const basis of [q.directRate.cash, q.directRate.insurance]) {
      expect(basis.complete).toBe(false);
      expect(basis.total.known).toBe(false);
    }
    expect(q.labor.complete).toBe(false);
    expect(q.labor.total.known).toBe(false);
    for (const l of q.takeoff.lines) {
      expect(l.input.total.known, l.key).toBe(false);
      expect(l.quantity.known, l.key).toBe(false);
      expect(l.extended.known, l.key).toBe(false);
    }
    expect(q.takeoff.complete).toBe(false);
    expect(q.materials.complete).toBe(false);
    expect(q.materials.total.known).toBe(false);
    expect(q.directCost.value.known).toBe(false);
    expect(q.costDerived.total.known).toBe(false);
    expect(q.floor).toEqual({
      cash: unknown("the cash total is unknown"),
      insurance: unknown("the insurance total is unknown"),
      costDerived: unknown("the cost-derived total is unknown"),
    });
    // Squares summed over nothing are not a complete 0.00.
    expect(q.labor.squares.total.known).toBe(false);
    expect(q.directRate.billableSquares.total.known).toBe(false);
    expect(q.complete).toBe(false);
  };

  it("answers a new Project with no sections, every total unknown and the reason named", () => {
    for (const [settings, book] of [
      [real, {}],
      [synthetic, products],
    ] as const) {
      const q = draftQuote({ sections: [], structures: [], products: book, nowMs: NOW }, settings);
      expectAllUnknown(q);
      expect(q.directRate.cash.total).toEqual(unknown(NOTHING));
      expect(q.directRate.insurance.total).toEqual(unknown(NOTHING));
      expect(q.labor.total).toEqual(unknown(NOTHING));
      expect(q.labor.squares).toEqual({ knownPart: 0n, total: unknown(NOTHING) });
      expect(q.directRate.billableSquares).toEqual({ knownPart: 0n, total: unknown(NOTHING) });
      expectWarnings(q, [{ code: "area-missing", messageContains: "No asphalt shingle section in scope" }]);
    }
  });

  it("treats a job whose only sections are excluded the same way, listing them under work not included", () => {
    const porch: FixtureSection = { ...main, id: "P", name: "P", system: "low_slope", excluded: "Low-slope porch: membrane, not in this scope" };
    const q = draftQuote(build([porch], [zeros], products), synthetic);
    expectAllUnknown(q);
    expect(q.directRate.cash.total).toEqual(unknown(NOTHING));
    expect(q.workNotIncluded).toEqual([{ sectionId: "P", name: "P", reason: "Low-slope porch: membrane, not in this scope" }]);
  });

  it("leaves the takeoff unknown, not zero, when the only in-scope section has an unsupported system (Dec. 2)", () => {
    const q = draftQuote(build([{ ...main, system: "metal" }], [zeros], products), synthetic);
    expectAllUnknown(q);
    const shingles = q.takeoff.lines.find((l) => l.key === "shingles")!;
    expect(!shingles.quantity.known && shingles.quantity.reason).toContain("no asphalt shingle section in scope");
    expectWarnings(q, [{ code: "system-unsupported", sectionId: "A" }]);
  });

  it("leaves edges and counts unknown when an in-scope section's structure is not loaded", () => {
    const q = draftQuote(build([main], [], products), synthetic);
    for (const key of ["starter", "hip_ridge", "ice_water", "drip_edge", "vents", "pipe_boots"] as const) {
      const l = q.takeoff.lines.find((x) => x.key === key)!;
      expect(l.quantity.known, key).toBe(false);
      expect(l.extended.known, key).toBe(false);
      expect(l.input.missing.every((m) => m.endsWith("on the structure of A")), key).toBe(true);
    }
    expect(q.takeoff.lines.find((l) => l.key === "shingles")!.quantity.known).toBe(true);
    expect(q.materials.complete).toBe(false);
    expect(q.directCost.value.known).toBe(false);
    expectWarnings(q, [{ code: "primitive-missing", structureId: "house" }]);
  });

  it("still gives a known total for a measured job (the guard does not fire)", () => {
    const q = draftQuote(build([main], [house]), real);
    expect(q.directRate.cash.total).toEqual({ known: true, value: dollars("9250.00") });
    expect(q.labor.total).toEqual({ known: true, value: dollars("2500.00") });
    expect(q.labor.squares).toEqual({ knownPart: squares("25.00"), total: known(squares("25.00")) });
    expect(q.directRate.billableSquares).toEqual({ knownPart: squares("25.00"), total: known(squares("25.00")) });
  });

  it("gives partial squares a known part and an unknown total, never a complete figure (FX06 shape)", () => {
    const q = draftQuote(build([main, { ...main, id: "G", name: "Garage", roofSqFt: undefined }], [house]), real);
    expect(q.labor.squares.knownPart).toBe(squares("25.00"));
    expect(q.labor.squares.total).toEqual(unknown("not in labor: Garage (area not measured)"));
    expect(q.directRate.billableSquares.knownPart).toBe(squares("25.00"));
    expect(q.directRate.billableSquares.total).toEqual(unknown("not priced: Garage (area not measured)"));
  });
});

describe("a typed report total that includes waste (A2, P10)", () => {
  const house: FixtureStructure = { id: "house", name: "House", kind: "house" };
  const typed = (over: Partial<FixtureSection> = {}): FixtureSection => ({
    ...main,
    roofSqFt: "2750",
    roofLabel: "entered",
    roofIncludesWaste: true,
    ...over,
  });
  const synthetic: EngineSettings = { ...real, version: "synthetic-fx03", waste: percent("10") };

  it("leaves the net area, labor, billable squares and the customer price unknown, naming A2 and P10", () => {
    const q = draftQuote(build([typed()], [house]), real);
    const s = q.sections[0]!;
    expect(s.area.method).toBe("typed_report_total");
    expect(s.area.squares.known).toBe(false);
    expect(!s.area.squares.known && s.area.squares.reason).toContain("(A2, P10)");
    expect(s.labor?.known).toBe(false);
    expect(s.customer?.cash.base.known).toBe(false);
    expect(s.customer?.insurance.total.known).toBe(false);
    expect(q.labor.knownTotal).toBe(0n);
    expect(q.labor.complete).toBe(false);
    expect(!q.labor.total.known && q.labor.total.reason).toContain("(A2, P10)");
    expect(q.labor.squares.total.known).toBe(false);
    expect(q.directRate.billableSquares).toEqual({ knownPart: 0n, total: unknown(`not priced: A (${!s.area.squares.known && s.area.squares.reason})`) });
    for (const basis of [q.directRate.cash, q.directRate.insurance]) {
      expect(basis.baseKnownPart).toBe(0n);
      expect(basis.complete).toBe(false);
      expect(!basis.total.known && basis.total.reason).toContain("(A2, P10)");
    }
    // With real constants (QTY-3 unset) the section itself still says why.
    expectWarnings(q, [{ code: "area-missing", sectionId: "A", messageContains: "includes waste" }]);
    noMoneyInWarnings(q);
  });

  it("prices the net sections beside it and leaves only the typed one out", () => {
    const q = draftQuote(build([main, typed({ id: "B", name: "B", roofSqFt: "1100" })], [house]), real);
    expect(formatDollars(q.labor.knownTotal)).toBe("2500.00");
    expect(q.labor.complete).toBe(false);
    expect(formatSquares(q.directRate.billableSquares.knownPart)).toBe("25.00");
    expect(formatDollars(q.directRate.cash.baseKnownPart)).toBe("9250.00");
    expect(formatDollars(q.directRate.insurance.baseKnownPart)).toBe("10500.00");
    expect(q.directRate.cash.total.known).toBe(false);
  });

  it("still feeds the materials the waste-inclusive total, and warns when waste is applied again", () => {
    const eaves: DraftQuoteInput["structures"][number] = {
      ...structureInput({ ...zeros, edges: { ...zeros.edges, eave: "1200" } }),
      includesWaste: ["eave"],
    };
    const q = draftQuote({ ...build([typed()], [], products), structures: [eaves] }, synthetic);
    const shingles = q.takeoff.lines.find((l) => l.key === "shingles")!;
    expect(shingles.input.total).toEqual(known("2750"));
    // 2,750 × 1.10 ÷ 32.8 = 92.23, so 93: the waste lands on top of the waste already in the total.
    expect(shingles.quantity.known && [shingles.quantity.value.exactUnits, shingles.quantity.value.units]).toEqual(["92.23", 93n]);
    const twice = q.warnings.filter((w) => w.code === "waste-twice").map((w) => w.line);
    expect(twice).toEqual(["shingles", "starter", "underlayment", "ice_water", "drip_edge", "fasteners"]);
    // Labor and billable squares stay net, so they stay unknown.
    expect(q.labor.total.known).toBe(false);
    expect(q.directRate.billableSquares.total.known).toBe(false);
    expect(q.directCost.value.known).toBe(false);
  });

  it("does not compare a waste-inclusive total with the footprint, and does not blame QTY-6 for it", () => {
    // With QTY-6 unset (real) and with a synthetic tolerance, the cause named is the waste.
    for (const settings of [real, { ...real, version: "synthetic-two-mode", twoModeTolerance: { percentOfSloped: percent("1") } }]) {
      const q = draftQuote(build([typed({ pitch: "5.00", plan: { sqFt: "1136.00", edge: "drip_line" } })], [house]), settings);
      const s = q.sections[0]!;
      expect(s.twoMode?.agrees.known, settings.version).toBe(false);
      expect(!s.twoMode!.agrees.known && s.twoMode!.agrees.reason).toContain("includes waste");
      expect(s.area.squares.known).toBe(false);
      const twoMode = q.warnings.filter((w) => w.code.startsWith("two-mode"));
      expect(twoMode).toHaveLength(1);
      expect(twoMode[0]).toMatchObject({ code: "two-mode-not-run", sectionId: "A", constant: null });
      expect(twoMode[0]!.message).toContain("includes waste");
    }
  });
});

describe("two-mode warnings in the draft quote (S29)", () => {
  const house: FixtureStructure = { id: "house", name: "House", kind: "house" };
  const a: FixtureSection = { ...main, pitch: "5.00", roofSqFt: "1240", plan: { sqFt: "1136.00", edge: "drip_line" } };
  const withTolerance = (pct: string): EngineSettings => ({ ...real, version: "synthetic-two-mode", twoModeTolerance: { percentOfSloped: percent(pct) } });

  it("warns when the modes disagree beyond a synthetic 0.5%, naming QTY-6 and the difference", () => {
    const q = draftQuote(build([a], [house]), withTolerance("0.5"));
    expect(q.sections[0]!.twoMode?.agrees).toEqual(known(false));
    expectWarnings(q, [{ code: "two-mode-disagrees", sectionId: "A", constant: "QTY-6", messageContains: "9.33 sq ft" }]);
    // The disagreement is shown, never resolved: the sloped area still prices (D3).
    expect(q.sections[0]!.area.squares).toEqual(known(squares("12.40")));
  });

  it("raises no two-mode warning when they agree within a synthetic 1%", () => {
    const q = draftQuote(build([a], [house]), withTolerance("1"));
    expect(q.sections[0]!.twoMode?.agrees).toEqual(known(true));
    expect(q.warnings.filter((w) => w.code.startsWith("two-mode"))).toEqual([]);
  });
});

describe("the runtime label guard behind the input types (R8, invariant 3)", () => {
  it("refuses a draft, inferred or illustrative value cast past the types, as customerLine() does", () => {
    const base = build([{ ...main, plan: { sqFt: "2236.00" } }], [zeros]);
    const sec = base.sections[0]!;
    const st = base.structures[0]!;
    const cases: [string, DraftQuoteInput][] = [
      ["roof", { ...base, sections: [{ ...sec, roof: draft(2500n, "synthetic lidar draft", AT) as never }] }],
      ["plan", { ...base, sections: [{ ...sec, plan: inferred({ kind: "plan", sqFt: "2236.00" }, "synthetic public footprint", AT) as never }] }],
      ["pitch", { ...base, sections: [{ ...sec, pitch: draft({ kind: "exact", rise: "6.00" }, "synthetic lidar draft", AT) as never }] }],
      ["edge", { ...base, structures: [{ ...st, edges: { ...st.edges, eave: inferred(1200n, "synthetic", AT) as never } }] }],
      ["count", { ...base, structures: [{ ...st, counts: { ...st.counts, roof_vent: illustrative(2n, "synthetic scene", AT) as never } }] }],
    ];
    for (const [name, input] of cases) expect(() => draftQuote(input, real), name).toThrow("(R8)");
    // The same input with measured and entered values prices.
    expect(draftQuote(base, real).labor.total).toEqual(known(dollars("2500.00")));
  });
});

describe("warnings: typed text never breaks the quote or leaks a price (Dec. 6)", () => {
  const synthetic: EngineSettings = { ...real, version: "synthetic-warnings", waste: percent("10") };

  it("still refuses an engine message carrying a dollar sign", () => {
    expect(() => warn("cost-scope", "covers $5 of labor")).toThrow("money");
  });

  it("puts a typed name in front of the message as its subject, so a '$' in a name never throws", () => {
    expect(warn("layers-missing", "layers not recorded", { subject: "Garage ($ side)", sectionId: "G" })).toEqual({
      code: "layers-missing",
      constant: null,
      sectionId: "G",
      message: "Garage ($ side): layers not recorded",
    });
    const shed: FixtureStructure = { id: "house", name: "Shed $ side", kind: "house" };
    const section: FixtureSection = { ...main, name: "Garage ($ side)", layers: null, pitch: "5.00", plan: { sqFt: "1136.00", edge: "walls" }, roofSqFt: "1240" };
    const q = draftQuote(build([section], [shed], products), synthetic);
    expectWarnings(q, [
      { code: "layers-missing", sectionId: "A", messageContains: "Garage ($ side): layers not recorded" },
      { code: "two-mode-not-run", sectionId: "A", messageContains: "Garage ($ side): two-mode check not run" },
      { code: "primitive-missing", structureId: "house", messageContains: "Shed $ side: " },
    ]);
  });

  it("never copies a price flag's reason or a product's name into a warning", () => {
    const flagged = (kind: "marked_stale" | "marked_unavailable", reason: string) => ({
      ...products.shingles!,
      name: "Boot $5 synthetic",
      sku: null,
      events: [...observed("75.00"), { seq: 2n, kind, reason, enteredAtMs: NOW - HOUR }],
    });
    const cases = [
      ["marked_stale", "supplier says now $79", "price-stale"],
      ["marked_stale", "now 79.00 a bundle", "price-stale"],
      ["marked_unavailable", "back at 79.00 in May", "price-unavailable"],
    ] as const;
    for (const [kind, reason, code] of cases) {
      const q = draftQuote(build([main], [zeros], { ...products, shingles: flagged(kind, reason) }), real);
      const text = q.warnings.map((w) => w.message).join("\n");
      expect(text, reason).not.toContain("79");
      expect(text).not.toContain("Boot");
      noMoneyInWarnings(q);
      expectWarnings(q, [
        { code, line: "shingles", constant: null },
        { code: "sku-unset", line: "shingles" },
      ]);
    }
  });

  it("reads a price observed just after the server clock as freshness unknown instead of throwing", () => {
    const ahead = { ...products.underlayment!, events: observed("100.00", NOW + 3n * 60_000n) };
    const q = draftQuote(build([main], [zeros], { ...products, underlayment: ahead }), { ...synthetic, staleAfterHours: 720n });
    const line = q.takeoff.lines.find((l) => l.key === "underlayment")!;
    expect(line.price?.state).toBe("freshness-unknown");
    expect(line.extended).toEqual({ known: true, value: dollars("300.00") });
    expectWarnings(q, [{ code: "price-freshness-unknown", line: "underlayment", messageContains: "later than the server clock" }]);
  });
});

describe("LAB-6 and LAB-7 adjustments (T12): none by default, so the live draft is T11's", () => {
  const synthetic: EngineSettings = { ...real, version: "synthetic-adjust", waste: percent("10"), overhead: percent("10"), margin: percent("20") };
  const none = { overrides: [], steepAddOns: [] };
  const typedCents = (text: string) => ({ label: "entered" as const, value: dollars(text), source: "synthetic: typed by the Owner", at: AT });

  it("gives a deep-equal draft with no adjustments and with empty ones, for every fixture roof", () => {
    const fx06 = fixture<{ sections: FixtureSection[]; structures: FixtureStructure[] }>("fx06-warning-only.json");
    const hip = fixture<{ sections: FixtureSection[]; structures: FixtureStructure[] }>("hip-dormer.json");
    const two = fixture<{ cases: { slopedSqFt: string; planSqFt: string; pitch: string }[] }>("two-mode.json").cases[0]!;
    const twoMode: FixtureSection = { ...main, pitch: two.pitch, roofSqFt: two.slopedSqFt, plan: { sqFt: two.planSqFt, edge: "walls" } };
    const cases: [DraftQuoteInput, EngineSettings][] = [
      [build(fx06.sections, fx06.structures), real],
      [build(hip.sections, hip.structures), real],
      [build([twoMode], [zeros], products), synthetic],
      [build([], []), real],
      [build([main], [zeros], products), synthetic],
      [build([main, { ...main, id: "S", name: "S", pitch: "8.00", roofSqFt: "1000" }], [zeros], products), synthetic],
    ];
    for (const [input, s] of cases) {
      const plain = draftQuote(input, s);
      expect(draftQuote({ ...input, adjustments: none }, s)).toEqual(plain);
      expect(keysDeep(plain)).not.toContain("adjustments");
    }
  });

  it("LAB-6 replaces an 8.00/12 section's unknown labor line and its warning; LAB-7 adds per square", () => {
    const steep: FixtureSection = { ...main, pitch: "8.00" };
    const input = build([steep], [zeros], products);
    const base = draftQuote(input, synthetic);
    expect(base.labor.total.known).toBe(false);
    expect(base.directCost.value.known).toBe(false);
    expectWarnings(base, [{ code: "labor-band-unknown", sectionId: "A", constant: "LAB-4" }]);

    const lab6 = draftQuote({ ...input, adjustments: { overrides: [{ sectionId: "A", amount: typedCents("1234.57") }], steepAddOns: [] } }, synthetic);
    expect(money(lab6.labor.total)).toBe("1234.57");
    expect(lab6.sections[0]!.labor).toEqual(known(dollars("1234.57")));
    expect(money(lab6.directCost.value)).toBe("8734.57");
    expect(lab6.warnings.some((w) => w.code === "labor-band-unknown")).toBe(false);
    expectWarnings(lab6, [{ code: "labor-overridden", sectionId: "A", constant: "LAB-6" }]);
    // The direct-rate customer price never moves (PRC-3 unset at 8/12 here, so both stay unknown alike).
    expect(lab6.directRate).toEqual(base.directRate);
    expect(lab6.labor.squares).toEqual(base.labor.squares);

    const lab7 = draftQuote({ ...build([main], [zeros], products), adjustments: { overrides: [], steepAddOns: [{ sectionId: "A", perSquare: typedCents("17.19") }] } }, synthetic);
    // 2,500.00 + 25.00 × 17.19 = 2,929.75
    expect(money(lab7.labor.total)).toBe("2929.75");
    expect(money(lab7.directCost.value)).toBe("10429.75");
    expect(money(lab7.costDerived.total)).toBe("14340.91");
    expect(money(lab7.directRate.cash.total)).toBe("9250.00");
    expectWarnings(lab7, [{ code: "steep-add-on", sectionId: "A", constant: "LAB-7", messageContains: "on this section's area" }]);

    // On a line that stays unknown, the add-on cannot make it known.
    const still = draftQuote({ ...input, adjustments: { overrides: [], steepAddOns: [{ sectionId: "A", perSquare: typedCents("17.19") }] } }, synthetic);
    expect(still.labor.total.known).toBe(false);
    expectWarnings(still, [{ code: "steep-add-on", messageContains: "labor stays unknown" }, { code: "labor-band-unknown", sectionId: "A" }]);
    for (const q of [lab6, lab7, still]) noMoneyInWarnings(q);
  });

  it("refuses an ineligible, repeated, zero or untyped adjustment", () => {
    const steep = build([{ ...main, pitch: "8.00" }], [zeros], products);
    const flat = build([main], [zeros], products);
    const lab6 = (sectionId: string, amount = "1234.57") => ({ overrides: [{ sectionId, amount: typedCents(amount) }], steepAddOns: [] });
    expect(() => draftQuote({ ...flat, adjustments: lab6("A") }, synthetic)).toThrow(/\(LAB-6\)/);
    expect(() => draftQuote({ ...steep, adjustments: lab6("nope") }, synthetic)).toThrow(/\(LAB-6\)/);
    expect(() => draftQuote({ ...steep, adjustments: lab6("A", "0.00") }, synthetic)).toThrow("more than zero");
    expect(() => draftQuote({ ...steep, adjustments: { overrides: [...lab6("A").overrides, ...lab6("A").overrides], steepAddOns: [] } }, synthetic)).toThrow("one labor override");
    const excluded = build([main, { ...main, id: "X", name: "X", excluded: "Customer keeps it" }], [zeros], products);
    expect(() => draftQuote({ ...excluded, adjustments: { overrides: [], steepAddOns: [{ sectionId: "X", perSquare: typedCents("17.19") }] } }, synthetic)).toThrow(/\(LAB-7\)/);
    const measuredAmount = { ...typedCents("1234.57"), label: "measured" } as never;
    expect(() => draftQuote({ ...steep, adjustments: { overrides: [{ sectionId: "A", amount: measuredAmount }], steepAddOns: [] } }, synthetic)).toThrow(TypeError);
  });
});
