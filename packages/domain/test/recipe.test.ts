import { describe, expect, it } from "vitest";

import {
  CONSTANTS,
  DURATION_RECIPE,
  type EngineSettings,
  type ProductConversion,
  type Reading,
  type RecipeLineKey,
  type TakeoffSection,
  type TakeoffStructure,
  checkMapping,
  compareTakeoff,
  known,
  percent,
  settingsFromConstants,
  squares,
  takeoff,
  unknown,
} from "../src/server";

// Synthetic settings only here: QTY-3 is unset on the constants page.
const real = settingsFromConstants();
const synthetic: EngineSettings = { ...real, version: "synthetic-fx03", waste: percent("10") };

const product = (line: RecipeLineKey, unit: ProductConversion["packageUnit"], coverage: string | null): ProductConversion => ({
  productId: `p-${line}`,
  sku: `SYN-${line.toUpperCase().replace("_", "-")}`,
  name: `Synthetic ${line}`,
  packageUnit: unit,
  coverage,
  coverageSource: coverage === null ? null : "synthetic test value",
});

const PRODUCTS: Partial<Record<RecipeLineKey, ProductConversion>> = {
  shingles: product("shingles", "bundle", null),
  starter: product("starter", "bundle", "100"),
  hip_ridge: product("hip_ridge", "bundle", "30"),
  underlayment: product("underlayment", "roll", "1000"),
  ice_water: product("ice_water", "roll", "66"),
  drip_edge: product("drip_edge", "piece", "10"),
  vents: product("vents", "each", "1"),
  pipe_boots: product("pipe_boots", "each", "1"),
  fasteners: product("fasteners", "box", "2750"),
};

const r = <T>(value: T, id: string): Reading<T> => ({ value, measurementId: id, includesWaste: false });
const section = (over: Partial<TakeoffSection> & Pick<TakeoffSection, "id">): TakeoffSection => ({
  name: over.id,
  structureId: "house",
  scope: { kind: "in-scope" },
  area: known(squares("25.00")),
  areaIncludesWaste: false,
  measurementIds: [`${over.id}:roof_area`],
  ...over,
});
const house = (edges: Partial<Record<"eave" | "rake" | "hip" | "ridge" | "valley", bigint>>, counts: Partial<Record<"roof_vent" | "pipe_boot", bigint>> = {}): TakeoffStructure => ({
  id: "house",
  name: "House",
  edges: {
    eave: edges.eave === undefined ? null : r(edges.eave, "house:eave"),
    rake: edges.rake === undefined ? null : r(edges.rake, "house:rake"),
    hip: edges.hip === undefined ? null : r(edges.hip, "house:hip"),
    ridge: edges.ridge === undefined ? null : r(edges.ridge, "house:ridge"),
    valley: edges.valley === undefined ? null : r(edges.valley, "house:valley"),
  },
  counts: {
    roof_vent: counts.roof_vent === undefined ? null : r(counts.roof_vent, "house:roof_vent"),
    pipe_boot: counts.pipe_boot === undefined ? null : r(counts.pipe_boot, "house:pipe_boot"),
  },
});
const ALL_EDGES = { eave: 1200n, rake: 960n, hip: 0n, ridge: 480n, valley: 0n };
const line = (t: ReturnType<typeof takeoff>, key: RecipeLineKey) => t.lines.find((l) => l.key === key)!;

describe("the Duration recipe (A3)", () => {
  it("has exactly the nine c-asphalt.md lines, in order", () => {
    expect(DURATION_RECIPE.lines.map((l) => l.key)).toEqual([
      "shingles",
      "starter",
      "hip_ridge",
      "underlayment",
      "ice_water",
      "drip_edge",
      "vents",
      "pipe_boots",
      "fasteners",
    ]);
  });

  it("holds no numbers: conversion is MAT-2 or the product record", () => {
    for (const l of DURATION_RECIPE.lines) {
      for (const value of Object.values(l).flat()) {
        expect(typeof value).toBe("string");
        if (value !== l.conversion && value !== l.waste) expect(value).not.toMatch(/\d/);
      }
    }
  });

  it("keeps the proposed mapping (for the roofing reviewer)", () => {
    expect(DURATION_RECIPE.lines.map((l) => [l.key, l.drivers.join("+"), l.packageUnit, l.conversion, l.waste])).toEqual([
      ["shingles", "roof_area", "bundle", "MAT-2", "QTY-3"],
      ["starter", "eave+rake", "bundle", "product", "QTY-3"],
      ["hip_ridge", "hip+ridge", "bundle", "product", "QTY-3"],
      ["underlayment", "roof_area", "roll", "product", "QTY-3"],
      ["ice_water", "eave+valley", "roll", "product", "QTY-3"],
      ["drip_edge", "eave+rake", "piece", "product", "QTY-3"],
      ["vents", "roof_vent", "each", "product", "none"],
      ["pipe_boots", "pipe_boot", "each", "product", "none"],
      ["fasteners", "roof_area", "box", "product", "QTY-3"],
    ]);
    expect([DURATION_RECIPE.id, DURATION_RECIPE.version, DURATION_RECIPE.validated]).toEqual(["oc-duration", "r1-unvalidated", false]);
  });

  it("is written for the default product line (MAT-1)", () => {
    expect(DURATION_RECIPE.productLine).toBe(CONSTANTS["MAT-1"]);
  });

  it("refuses a mis-mapped product", () => {
    expect(checkMapping("drip_edge", "bundle")).toEqual({ ok: false, reason: "mis-mapped product: Drip edge is sold by the piece, not the bundle" });
    expect(checkMapping("drip_edge", "piece")).toEqual({ ok: true });
    expect(checkMapping("decking", "piece").ok).toBe(false);
  });
});

describe("takeoff", () => {
  it("delegates shingles to materialQuantity: 84 bundles, never 83, and 27.50 material squares (FX03)", () => {
    const t = takeoff({ sections: [section({ id: "A" })], structures: [house(ALL_EDGES)] }, PRODUCTS, DURATION_RECIPE, synthetic);
    const q = line(t, "shingles").quantity;
    expect(q.known && [q.value.units, q.value.exactUnits, q.value.withWaste, q.value.net]).toEqual([84n, "83.84", "27.50", "25.00"]);
    expect(line(t, "shingles").provenance.constants).toEqual(["MAT-2", "QTY-2", "QTY-3"]);
  });

  it("stays unknown with real constants: waste is unset (QTY-3)", () => {
    const t = takeoff({ sections: [section({ id: "A" })], structures: [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n })] }, PRODUCTS, DURATION_RECIPE, real);
    for (const key of ["shingles", "starter", "hip_ridge", "underlayment", "ice_water", "drip_edge", "fasteners"] as const) {
      const q = line(t, key).quantity;
      expect(q.known).toBe(false);
      expect(!q.known && q.reason).toContain("QTY-3");
    }
    expect(t.warnings.filter((w) => w.code === "waste-unset")).toEqual([
      { code: "waste-unset", constant: "QTY-3", message: "Waste factor unset: material quantities stay unknown (QTY-3)" },
    ]);
    // Counts take no waste, so they stay known.
    const vents = line(t, "vents").quantity;
    expect(vents.known && vents.value.units).toBe(4n);
  });

  it("leaves a line unknown while its product's coverage is not entered", () => {
    const t = takeoff(
      { sections: [section({ id: "A" })], structures: [house(ALL_EDGES)] },
      { ...PRODUCTS, underlayment: product("underlayment", "roll", null) },
      DURATION_RECIPE,
      synthetic,
    );
    const q = line(t, "underlayment").quantity;
    expect(!q.known && q.reason).toBe("coverage not entered for Underlayment");
    expect(t.warnings.some((w) => w.code === "coverage-missing" && w.line === "underlayment")).toBe(true);
  });

  it("makes starter, ice and water and drip edge unknown when the eave is missing, naming it", () => {
    const { eave: _eave, ...noEave } = ALL_EDGES;
    const t = takeoff({ sections: [section({ id: "A" })], structures: [house(noEave)] }, PRODUCTS, DURATION_RECIPE, synthetic);
    for (const key of ["starter", "ice_water", "drip_edge"] as const) {
      const l = line(t, key);
      expect(l.quantity.known).toBe(false);
      expect(l.input.missing).toEqual(["eave on House"]);
    }
    expect(line(t, "hip_ridge").quantity.known).toBe(true);
    // Three lines need the eave; the summary lists it once.
    expect(t.warnings.filter((w) => w.code === "primitive-missing" && w.message.includes("eave"))).toHaveLength(1);
    expect(t.complete).toBe(false);
  });

  it("gives known zeros for measured zeros", () => {
    const t = takeoff(
      { sections: [section({ id: "A" })], structures: [house({ eave: 0n, rake: 0n, hip: 0n, ridge: 0n, valley: 0n }, { roof_vent: 0n, pipe_boot: 0n })] },
      PRODUCTS,
      DURATION_RECIPE,
      synthetic,
    );
    for (const key of ["starter", "hip_ridge", "ice_water", "drip_edge", "vents", "pipe_boots"] as const) {
      const q = line(t, key).quantity;
      expect(q.known && q.value.units).toBe(0n);
    }
    expect(t.complete).toBe(true);
  });

  it("sums neither excluded nor unsupported sections, and warns only for the unsupported one", () => {
    const t = takeoff(
      {
        sections: [
          section({ id: "A" }),
          section({ id: "P", area: known(180n), scope: { kind: "excluded", reason: "Low-slope porch, not in this scope" } }),
          section({ id: "M", area: known(300n), scope: { kind: "unsupported", system: "metal" } }),
        ],
        structures: [house(ALL_EDGES)],
      },
      PRODUCTS,
      DURATION_RECIPE,
      synthetic,
    );
    const q = line(t, "shingles").quantity;
    expect(q.known && q.value.net).toBe("25.00");
    expect(t.warnings.filter((w) => w.sectionId === "P")).toEqual([]);
    expect(t.warnings.some((w) => w.code === "system-unsupported" && w.sectionId === "M")).toBe(true);
    expect(t.warnings.some((w) => w.code === "edges-scope-check" && w.structureId === "house")).toBe(true);
  });

  it("is incomplete while a section in the job has no automatic takeoff, though every line is known (review F5)", () => {
    const structures = [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n })];
    for (const system of ["metal", null] as const) {
      const t = takeoff({ sections: [section({ id: "A" }), section({ id: "M", area: known(300n), scope: { kind: "unsupported", system } })], structures }, PRODUCTS, DURATION_RECIPE, synthetic);
      expect(t.lines.every((l) => l.quantity.known), String(system)).toBe(true);
      expect(t.complete, String(system)).toBe(false);
    }
    // An excluded section is out of the job and leaves the takeoff complete.
    const excluded = section({ id: "P", area: known(180n), scope: { kind: "excluded", reason: "Low-slope porch, not in this scope" } });
    expect(takeoff({ sections: [section({ id: "A" }), excluded], structures }, PRODUCTS, DURATION_RECIPE, synthetic).complete).toBe(true);
  });

  it("takes edges and counts only from structures that carry an in-scope section", () => {
    const reading = (id: string, value: bigint) => r(value, `garage:${id}`);
    const garage: TakeoffStructure = {
      id: "garage",
      name: "Garage",
      edges: { eave: reading("eave", 600n), rake: reading("rake", 480n), hip: reading("hip", 0n), ridge: reading("ridge", 240n), valley: reading("valley", 0n) },
      counts: { roof_vent: reading("roof_vent", 2n), pipe_boot: reading("pipe_boot", 1n) },
    };
    const shed: TakeoffStructure = {
      id: "shed",
      name: "Shed",
      edges: { eave: null, rake: null, hip: null, ridge: null, valley: null },
      counts: { roof_vent: null, pipe_boot: null },
    };
    const t = takeoff(
      {
        sections: [
          section({ id: "A" }),
          section({ id: "G", structureId: "garage", area: known(500n), scope: { kind: "excluded", reason: "Customer keeps the garage roof" } }),
        ],
        structures: [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n }), garage, shed],
      },
      PRODUCTS,
      DURATION_RECIPE,
      synthetic,
    );
    expect(line(t, "starter").input.total).toEqual(known("2160")); // the house's eave 1200 + rake 960 only
    expect(line(t, "starter").provenance.measurementIds).toEqual(["house:eave", "house:rake"]);
    expect(line(t, "hip_ridge").input.total).toEqual(known("480"));
    expect(line(t, "vents").input.total).toEqual(known("4"));
    expect(line(t, "pipe_boots").input.total).toEqual(known("2"));
    expect(t.warnings.filter((w) => w.structureId === "garage" || w.structureId === "shed")).toEqual([]);
    expect(t.complete).toBe(true);
  });

  it("fails closed when the default product line (MAT-1) is not the one the recipe is written for", () => {
    const other: EngineSettings = { ...synthetic, productLine: "Synthetic other shingle line" };
    const t = takeoff({ sections: [section({ id: "A" })], structures: [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n })] }, PRODUCTS, DURATION_RECIPE, other);
    for (const l of t.lines) {
      expect(l.quantity.known, l.key).toBe(false);
      expect(!l.quantity.known && l.quantity.reason, l.key).toContain("(MAT-1)");
    }
    expect(t.complete).toBe(false);
    expect(t.warnings).toContainEqual(expect.objectContaining({ code: "recipe-unvalidated", constant: "MAT-1" }));
    // The recipe's own product line is checked against the constants page at every takeoff, not only here.
    expect(takeoff({ sections: [section({ id: "A" })], structures: [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n })] }, PRODUCTS, DURATION_RECIPE, synthetic).complete).toBe(true);
  });

  it("makes area lines unknown when an in-scope area is unknown, never 0", () => {
    const t = takeoff(
      { sections: [section({ id: "A" }), section({ id: "G", name: "Garage", area: unknown("area not measured") })], structures: [house(ALL_EDGES)] },
      PRODUCTS,
      DURATION_RECIPE,
      synthetic,
    );
    for (const key of ["shingles", "underlayment", "fasteners"] as const) {
      expect(line(t, key).quantity.known).toBe(false);
      expect(line(t, key).input.missing).toEqual(["area of Garage"]);
    }
  });

  it("warns when an input already includes waste and waste is applied again (Double waste, P10)", () => {
    const wasteful = (st: TakeoffStructure): TakeoffStructure => ({
      ...st,
      edges: { ...st.edges, eave: st.edges.eave === null ? null : { ...st.edges.eave, includesWaste: true } },
    });
    const t = takeoff(
      { sections: [section({ id: "A", areaIncludesWaste: true })], structures: [wasteful(house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n }))] },
      PRODUCTS,
      DURATION_RECIPE,
      synthetic,
    );
    const twice = t.warnings.filter((w) => w.code === "waste-twice");
    // The area lines take the section's flag; the eave lines take the structure's; hip and ridge and the counts do not.
    expect(twice.map((w) => w.line)).toEqual(["shingles", "starter", "underlayment", "ice_water", "drip_edge", "fasteners"]);
    for (const w of twice) expect(w.constant).toBe("QTY-2");
    const shingles = line(t, "shingles").quantity;
    expect(shingles.known && shingles.value.warnings).toEqual(["Waste applied twice for Shingles (P10)"]);
    // The same job with net inputs raises no double-waste warning.
    const net = takeoff({ sections: [section({ id: "A" })], structures: [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n })] }, PRODUCTS, DURATION_RECIPE, synthetic);
    expect(net.warnings.filter((w) => w.code === "waste-twice")).toEqual([]);
  });

  it("makes a line unknown when its product is mis-mapped, even with coverage entered", () => {
    const t = takeoff(
      { sections: [section({ id: "A" })], structures: [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n })] },
      { ...PRODUCTS, drip_edge: product("drip_edge", "bundle", "10") },
      DURATION_RECIPE,
      synthetic,
    );
    const q = line(t, "drip_edge").quantity;
    expect(q.known).toBe(false);
    expect(!q.known && q.reason).toBe("mis-mapped product: Drip edge is sold by the piece, not the bundle");
    expect(line(t, "starter").quantity.known).toBe(true);
    expect(t.complete).toBe(false);
  });

  it("carries provenance on every line", () => {
    const t = takeoff({ sections: [section({ id: "A" })], structures: [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n })] }, PRODUCTS, DURATION_RECIPE, synthetic);
    expect(line(t, "starter").provenance).toEqual({
      recipeVersion: "oc-duration r1-unvalidated",
      constantsVersion: "synthetic-fx03",
      measurementIds: ["house:eave", "house:rake"],
      constants: ["QTY-2", "QTY-3"],
    });
    expect(line(t, "pipe_boots").provenance.constants).toEqual(["QTY-2"]);
    expect(line(t, "fasteners").provenance.measurementIds).toEqual(["A:roof_area"]);
    expect(t.warnings.some((w) => w.code === "recipe-unvalidated")).toBe(true);
  });
});

describe("compareTakeoff (A3 check)", () => {
  const t = takeoff({ sections: [section({ id: "A" })], structures: [house(ALL_EDGES, { roof_vent: 4n, pipe_boot: 2n })] }, PRODUCTS, DURATION_RECIPE, synthetic);
  const units = (key: RecipeLineKey) => {
    const q = line(t, key).quantity;
    if (!q.known) throw new Error(q.reason);
    return q.value.units.toString();
  };

  it("matches line for line when every line agrees", () => {
    const reference = { source: "synthetic", lines: DURATION_RECIPE.lines.map((l) => ({ key: l.key, label: l.label, units: units(l.key) })) };
    expect(compareTakeoff(t.lines, reference).matchesLineForLine).toBe(true);
  });

  it("reports match, differs, unknown and missing", () => {
    const partial = takeoff({ sections: [section({ id: "A" })], structures: [house(ALL_EDGES)] }, { ...PRODUCTS, hip_ridge: undefined }, DURATION_RECIPE, synthetic);
    const result = compareTakeoff(partial.lines, {
      source: "synthetic",
      lines: [
        { key: "shingles", label: "Shingles", units: "84" },
        { key: "starter", label: "Starter", units: "9" },
        { key: "hip_ridge", label: "Hip and ridge", units: "2" },
        { key: null, label: "Decking per sheet", units: "10" },
      ],
    });
    expect(result.rows.slice(0, 4).map((row) => row.match)).toEqual(["match", "differs", "unknown", "missing"]);
    expect(result.rows.find((row) => row.label === "Underlayment")).toMatchObject({ theirs: null, match: "missing" });
    expect(result.matchesLineForLine).toBe(false);
  });
});
