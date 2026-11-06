import { parseScaled } from "./fixed";
import type { CountKind, EdgeKind, RoofSystem } from "./measurement";
import { type Basis, type LineQuantity, lineQuantity, materialQuantity } from "./quantity";
import type { EngineSettings } from "./settings";
import { type Count, type Inches, type Squares, formatSquares } from "./units";
import { type Maybe, known, unknown } from "./unknown";
import { type Warning, collectWarnings, warn } from "./warnings";

// The Duration recipe (A3). The section-to-product mapping lives here and holds no numbers; each
// product's conversion lives on its pricebook record (Dec. 11), except shingles, whose coverage is MAT-2.
// The mapping is a proposal for the roofing reviewer and stays unvalidated until a qualified human
// takeoff matches it line for line.

export type RecipeLineKey =
  | "shingles"
  | "starter"
  | "hip_ridge"
  | "underlayment"
  | "ice_water"
  | "drip_edge"
  | "vents"
  | "pipe_boots"
  | "fasteners";

export type PackageUnit = "bundle" | "roll" | "piece" | "box" | "each";
export type RecipeDriver = "roof_area" | EdgeKind | CountKind;

export interface RecipeLine {
  readonly key: RecipeLineKey;
  readonly label: string;
  readonly basis: Basis;
  /** What the line is driven by: roof area, edges summed per Structure, or per-structure counts. */
  readonly drivers: readonly RecipeDriver[];
  readonly packageUnit: PackageUnit;
  /** Where packages-per-input comes from: the constants page (MAT-2) or the product record. */
  readonly conversion: "MAT-2" | "product";
  readonly waste: "QTY-3" | "none";
}

export interface Recipe {
  readonly id: "oc-duration";
  readonly version: "r1-unvalidated";
  /** The product line the recipe is written for (MAT-1). */
  readonly productLine: string;
  readonly validated: false;
  readonly lines: readonly RecipeLine[];
}

export const RECIPE_LINE_KEYS: readonly RecipeLineKey[] = [
  "shingles",
  "starter",
  "hip_ridge",
  "underlayment",
  "ice_water",
  "drip_edge",
  "vents",
  "pipe_boots",
  "fasteners",
];

export const PACKAGE_UNITS: readonly PackageUnit[] = ["bundle", "roll", "piece", "box", "each"];

export const DURATION_RECIPE: Recipe = {
  id: "oc-duration",
  version: "r1-unvalidated",
  productLine: "Owens Corning TruDefinition Duration",
  validated: false,
  lines: [
    { key: "shingles", label: "Shingles", basis: "area", drivers: ["roof_area"], packageUnit: "bundle", conversion: "MAT-2", waste: "QTY-3" },
    { key: "starter", label: "Starter", basis: "linear", drivers: ["eave", "rake"], packageUnit: "bundle", conversion: "product", waste: "QTY-3" },
    { key: "hip_ridge", label: "Hip and ridge", basis: "linear", drivers: ["hip", "ridge"], packageUnit: "bundle", conversion: "product", waste: "QTY-3" },
    { key: "underlayment", label: "Underlayment", basis: "area", drivers: ["roof_area"], packageUnit: "roll", conversion: "product", waste: "QTY-3" },
    { key: "ice_water", label: "Ice and water", basis: "linear", drivers: ["eave", "valley"], packageUnit: "roll", conversion: "product", waste: "QTY-3" },
    { key: "drip_edge", label: "Drip edge", basis: "linear", drivers: ["eave", "rake"], packageUnit: "piece", conversion: "product", waste: "QTY-3" },
    { key: "vents", label: "Vents", basis: "count", drivers: ["roof_vent"], packageUnit: "each", conversion: "product", waste: "none" },
    { key: "pipe_boots", label: "Pipe boots", basis: "count", drivers: ["pipe_boot"], packageUnit: "each", conversion: "product", waste: "none" },
    { key: "fasteners", label: "Fasteners", basis: "area", drivers: ["roof_area"], packageUnit: "box", conversion: "product", waste: "QTY-3" },
  ],
};

/** A product's conversion as its pricebook record holds it. Shingles carry no coverage (MAT-2). */
export interface ProductConversion {
  readonly productId: string;
  readonly sku: string | null;
  readonly name: string;
  readonly packageUnit: PackageUnit;
  /** Basis units per package (sq ft, LF or each); null while not entered. */
  readonly coverage: string | null;
  readonly coverageSource: string | null;
}

/** Whether a product sold by `unit` may sit on a recipe line, so a mis-mapped product fails to save. */
export function checkMapping(line: string, unit: string): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  const recipeLine = DURATION_RECIPE.lines.find((l) => l.key === line);
  if (!recipeLine) return { ok: false, reason: `mis-mapped product: "${line}" is not a line of the recipe` };
  if (recipeLine.packageUnit !== unit) {
    return { ok: false, reason: `mis-mapped product: ${recipeLine.label} is sold by the ${recipeLine.packageUnit}, not the ${unit}` };
  }
  return { ok: true };
}

// ---- Takeoff

export type SectionScope =
  | { readonly kind: "in-scope" }
  | { readonly kind: "excluded"; readonly reason: string }
  | { readonly kind: "unsupported"; readonly system: RoofSystem | null };

export interface TakeoffSection {
  readonly id: string;
  readonly name: string;
  readonly structureId: string;
  readonly scope: SectionScope;
  /** Roof surface in squares (1 sq ft resolution), or unknown with its reason. */
  readonly area: Maybe<Squares>;
  readonly areaIncludesWaste: boolean;
  readonly measurementIds: readonly string[];
}

/** One current edge or count reading. A missing reading is null, never 0. */
export interface Reading<T> {
  readonly value: T;
  readonly measurementId: string | null;
  readonly includesWaste: boolean;
}

export interface TakeoffStructure {
  readonly id: string;
  readonly name: string;
  readonly edges: Readonly<Record<EdgeKind, Reading<Inches> | null>>;
  readonly counts: Readonly<Record<CountKind, Reading<Count> | null>>;
}

export interface TakeoffInput {
  readonly sections: readonly TakeoffSection[];
  readonly structures: readonly TakeoffStructure[];
}

export interface TakeoffLine {
  readonly key: RecipeLineKey;
  readonly label: string;
  readonly basis: Basis;
  readonly drivers: readonly RecipeDriver[];
  /** The summed input in base units (sq ft for area, inches for linear, each for count), and what is missing. */
  readonly input: { readonly total: Maybe<string>; readonly missing: readonly string[] };
  readonly product: ProductConversion | null;
  readonly quantity: Maybe<LineQuantity>;
  readonly provenance: {
    readonly recipeVersion: string;
    readonly constantsVersion: string;
    readonly measurementIds: readonly string[];
    readonly constants: readonly string[];
  };
}

export interface Takeoff {
  readonly lines: readonly TakeoffLine[];
  /**
   * True only when every line's quantity is known and no section in the job is left out of the takeoff: a
   * section with an unsupported or unrecorded system still needs materials nobody has taken off (Dec. 2).
   */
  readonly complete: boolean;
  readonly warnings: readonly Warning[];
}

const DRIVER_LABELS: Record<RecipeDriver, string> = {
  roof_area: "roof area",
  eave: "eave",
  rake: "rake",
  hip: "hip",
  ridge: "ridge",
  valley: "valley",
  roof_vent: "roof vents",
  pipe_boot: "pipe boots",
};

/** The warning an out-of-scope system raises, shared with the draft quote so the summary lists it once. */
export function systemWarning(section: { readonly id: string; readonly name: string; readonly system: RoofSystem | null }): Warning {
  const place = { subject: section.name, sectionId: section.id };
  return section.system === null
    ? warn("system-missing", "roof system not recorded; no automatic takeoff", place)
    : warn("system-unsupported", `${section.system.replace("_", " ")} has no automatic takeoff in the pilot (Dec. 2)`, place);
}

/** The warning a section with no known area raises, shared with the draft quote. */
export function areaWarning(section: { readonly id: string; readonly name: string }, reason: string): Warning {
  return warn("area-missing", `area unknown; ${reason}`, { subject: section.name, sectionId: section.id });
}

/** Why every takeoff line is unknown when no asphalt shingle section is in scope: an empty sum is not 0. */
export const NO_SECTION_IN_SCOPE = "no asphalt shingle section in scope";

const isEdge = (d: RecipeDriver): d is EdgeKind => d === "eave" || d === "rake" || d === "hip" || d === "ridge" || d === "valley";

/**
 * Line-by-line quantities for the in-scope sections. Excluded sections contribute nothing and raise no
 * warning; an unsupported or unrecorded system contributes nothing and warns (Dec. 2). An unknown area
 * or a missing edge or count makes its line unknown, naming what is missing, and never 0. The shingles
 * line delegates to the unchanged materialQuantity(), so FX03 holds.
 */
export function takeoff(
  input: TakeoffInput,
  products: Partial<Record<RecipeLineKey, ProductConversion>>,
  recipe: Recipe,
  s: EngineSettings,
): Takeoff {
  const warnings: Warning[] = [];
  if (!recipe.validated) {
    warnings.push(warn("recipe-unvalidated", `Recipe ${recipe.id} ${recipe.version} has not been checked line for line against a qualified takeoff (A3)`));
  }
  // The recipe is written for one product line; it never quietly serves another default (MAT-1).
  const wrongLine =
    recipe.productLine === s.productLine
      ? null
      : `recipe ${recipe.id} ${recipe.version} is written for ${recipe.productLine}, not the default product line ${s.productLine} (MAT-1)`;
  if (wrongLine !== null) {
    warnings.push(warn("recipe-unvalidated", `The ${wrongLine}; no quantities until a recipe for that line exists`, { constant: "MAT-1" }));
  }
  if (s.waste === null && recipe.lines.some((l) => l.waste === "QTY-3")) {
    warnings.push(warn("waste-unset", "Waste factor unset: material quantities stay unknown (QTY-3)", { constant: "QTY-3" }));
  }

  const inScope = input.sections.filter((sec) => sec.scope.kind === "in-scope");
  for (const sec of input.sections) {
    if (sec.scope.kind === "unsupported") warnings.push(systemWarning({ id: sec.id, name: sec.name, system: sec.scope.system }));
  }
  for (const sec of inScope) if (!sec.area.known) warnings.push(areaWarning(sec, sec.area.reason));
  // Nothing in scope makes every line unknown: a sum over no sections or structures is not a measured 0.
  const empty = inScope.length === 0 ? NO_SECTION_IN_SCOPE : null;
  if (empty !== null) warnings.push(warn("area-missing", "No asphalt shingle section in scope: nothing to take off or price yet"));

  // Edges and counts belong to a Structure; only Structures that carry an in-scope section count.
  const carrying = new Set(inScope.map((sec) => sec.structureId));
  const structures = input.structures.filter((st) => carrying.has(st.id));
  // A carrying Structure missing from the input has unknown edges and counts, never zero ones.
  const loaded = new Set(structures.map((st) => st.id));
  const absent = [...carrying].filter((id) => !loaded.has(id)).map((id) => ({
    id,
    under: inScope.filter((sec) => sec.structureId === id).map((sec) => sec.name).join(", "),
  }));
  for (const st of structures) {
    if (input.sections.some((sec) => sec.structureId === st.id && sec.scope.kind !== "in-scope")) {
      warnings.push(
        warn("edges-scope-check", "edges are taken as entered; check they leave out the sections outside this scope", {
          subject: st.name,
          structureId: st.id,
        }),
      );
    }
  }
  for (const a of absent) {
    warnings.push(warn("primitive-missing", "the structure under this section was not loaded; its edges and counts are unknown", { subject: a.under, structureId: a.id }));
  }

  const lines: TakeoffLine[] = [];
  for (const line of recipe.lines) {
    const missing: string[] = [];
    const ids: string[] = [];
    let total = 0n;
    let includesWaste = false;
    if (line.basis === "area") {
      for (const sec of inScope) {
        if (!sec.area.known) {
          missing.push(`area of ${sec.name}`);
          continue;
        }
        total += sec.area.value;
        ids.push(...sec.measurementIds);
        includesWaste ||= sec.areaIncludesWaste;
      }
    } else {
      for (const st of structures) {
        for (const driver of line.drivers) {
          if (driver === "roof_area") continue;
          const reading = isEdge(driver) ? st.edges[driver] : st.counts[driver];
          if (reading === null) {
            missing.push(`${DRIVER_LABELS[driver]} on ${st.name}`);
            warnings.push(
              warn("primitive-missing", `${DRIVER_LABELS[driver]} not measured; enter 0 where there is none`, { subject: st.name, structureId: st.id }),
            );
            continue;
          }
          if (reading.value < 0n) throw new RangeError(`${st.name}: a ${driver} reading cannot be negative`);
          total += reading.value;
          if (reading.measurementId !== null) ids.push(reading.measurementId);
          includesWaste ||= reading.includesWaste;
        }
      }
      for (const a of absent) {
        for (const driver of line.drivers) if (driver !== "roof_area") missing.push(`${DRIVER_LABELS[driver]} on the structure of ${a.under}`);
      }
    }

    const product = products[line.key] ?? null;
    const mapping = product === null ? null : checkMapping(line.key, product.packageUnit);
    // Product names and sources are typed text from the pricebook; the line's own label names it here.
    if (product === null) {
      warnings.push(warn("product-missing", `No ${line.label} product in the pricebook`, { line: line.key }));
    } else {
      if (product.sku === null) warnings.push(warn("sku-unset", `${line.label}: SKU unset on the pricebook product`, { line: line.key }));
      if (line.conversion === "product" && product.coverage === null && mapping?.ok) {
        warnings.push(warn("coverage-missing", `${line.label}: coverage not entered on the pricebook product`, { line: line.key }));
      }
    }

    const reasons: string[] = [];
    if (wrongLine !== null) reasons.push(wrongLine);
    if (empty !== null) reasons.push(empty);
    if (missing.length > 0) reasons.push(`not measured: ${missing.join(", ")}`);
    if (mapping !== null && !mapping.ok) reasons.push(mapping.reason);
    if (line.conversion === "product") {
      if (product === null) reasons.push(`no ${line.label} product in the pricebook`);
      else if (mapping?.ok && product.coverage === null) reasons.push(`coverage not entered for ${line.label}`);
    }
    if (line.waste === "QTY-3" && s.waste === null) reasons.push(`waste factor unset for ${line.label} (QTY-3)`);

    let quantity: Maybe<LineQuantity>;
    if (reasons.length > 0) {
      quantity = unknown(reasons.join("; "));
    } else if (line.conversion === "MAT-2") {
      const result = materialQuantity([total], {
        product: line.label,
        coverage: { sqFtPerUnit: s.durationSqFtPerBundle },
        wastePercent: s.waste,
        inputIncludesWaste: includesWaste,
      });
      quantity = result.known
        ? known({ net: formatSquares(total), withWaste: result.value.materialSquares, exactUnits: result.value.exactUnits, units: result.value.units, warnings: result.value.warnings })
        : result;
    } else {
      quantity = lineQuantity({
        line: line.label,
        basis: line.basis,
        total,
        perUnit: product?.coverage ?? null,
        waste: line.waste === "none" ? "none" : s.waste,
        inputIncludesWaste: includesWaste,
      });
    }
    if (quantity.known && quantity.value.warnings.length > 0) {
      for (const message of quantity.value.warnings) warnings.push(warn("waste-twice", message, { constant: "QTY-2", line: line.key }));
    }

    lines.push({
      key: line.key,
      label: line.label,
      basis: line.basis,
      drivers: line.drivers,
      input: {
        total: empty !== null ? unknown(empty) : missing.length > 0 ? unknown(`not measured: ${missing.join(", ")}`) : known(total.toString()),
        missing,
      },
      product,
      quantity,
      provenance: {
        recipeVersion: `${recipe.id} ${recipe.version}`,
        constantsVersion: s.version,
        measurementIds: ids,
        constants: [...(line.conversion === "MAT-2" ? ["MAT-2"] : []), "QTY-2", ...(line.waste === "QTY-3" ? ["QTY-3"] : [])],
      },
    });
  }
  // A section in the job with no automatic takeoff leaves the job's takeoff incomplete, though every line
  // here is known for the asphalt sections (invariant 6: an unknown section leaves the total incomplete).
  const leftOut = input.sections.some((sec) => sec.scope.kind === "unsupported");
  return { lines, complete: !leftOut && lines.every((l) => l.quantity.known), warnings: collectWarnings(warnings) };
}

// ---- Takeoff check (A3)

export interface TakeoffReference {
  readonly source: string;
  readonly lines: readonly { readonly key: RecipeLineKey | null; readonly label: string; readonly units: string }[];
}

export interface TakeoffComparisonRow {
  readonly label: string;
  readonly ours: Maybe<bigint>;
  readonly theirs: bigint | null;
  readonly match: "match" | "differs" | "unknown" | "missing";
}

/**
 * Compares our order units with a qualified human takeoff, line for line. A reference line outside the
 * recipe (decking, for example) and a recipe line the reference lacks are both "missing".
 */
export function compareTakeoff(
  lines: readonly TakeoffLine[],
  reference: TakeoffReference,
): { readonly rows: readonly TakeoffComparisonRow[]; readonly matchesLineForLine: boolean } {
  const rows: TakeoffComparisonRow[] = [];
  const used = new Set<RecipeLineKey>();
  for (const ref of reference.lines) {
    const theirs = parseScaled(ref.units, 0);
    const ours = ref.key === null ? undefined : lines.find((l) => l.key === ref.key);
    if (ours === undefined) {
      rows.push({ label: ref.label, ours: unknown("not a line of the recipe"), theirs, match: "missing" });
      continue;
    }
    used.add(ours.key);
    if (!ours.quantity.known) {
      rows.push({ label: ref.label, ours: unknown(ours.quantity.reason), theirs, match: "unknown" });
      continue;
    }
    const units = ours.quantity.value.units;
    rows.push({ label: ref.label, ours: known(units), theirs, match: units === theirs ? "match" : "differs" });
  }
  for (const line of lines) {
    if (used.has(line.key)) continue;
    const ours: Maybe<bigint> = line.quantity.known ? known(line.quantity.value.units) : unknown(line.quantity.reason);
    rows.push({ label: line.label, ours, theirs: null, match: "missing" });
  }
  return { rows, matchesLineForLine: rows.length > 0 && rows.every((r) => r.match === "match") };
}
