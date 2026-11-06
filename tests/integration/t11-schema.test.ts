import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkMapping, DURATION_RECIPE, PACKAGE_UNITS } from "@rooftec/domain";

import { buildRoof, createWorld, hasDatabase, type World } from "./helpers";

// T11 migrations 007 and 008, adversarially, in raw SQL as the migration owner (row-level security does not
// apply to it, so only the constraints and triggers stand in the way). Each invariant is held by the database as
// well as by the domain types (FX02 for the cross-company keys).
describe.skipIf(!hasDatabase)("T11: the measurement and pricebook schema refuses what the rules forbid", () => {
  let w: World;
  let A: string;
  let B: string;
  let roof: Awaited<ReturnType<typeof buildRoof>>;
  let otherProperty: { projectId: string; propertyId: string; structureId: string; sectionId: string };
  let bRoof: { projectId: string; propertyId: string; structureId: string; sectionId: string };
  let secondSectionOnHouse: string;
  let product: string;
  let ownerA: string;

  const insert = (table: string, row: Record<string, unknown>) => {
    const cols = Object.keys(row);
    return w.pool.query<{ id: string }>(`insert into ${table} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning id`, Object.values(row));
  };
  /** A valid roof-area row on the house's first section, with any field overridden. */
  const area = (over: Record<string, unknown> = {}) =>
    insert("measurement", {
      company_id: A,
      property_id: roof.propertyId,
      structure_id: roof.structures.house,
      section_id: roof.sections.A,
      project_id: roof.projectId,
      kind: "roof_area",
      value: "1240",
      method: "sloped_area_on_roof",
      label: "measured",
      source: "synthetic tape on the roof",
      measured_at: new Date(),
      recorded_by: ownerA,
      ...over,
    });
  const edge = (over: Record<string, unknown> = {}) =>
    area({ section_id: null, kind: "eave", value: "1200", method: "tape", source: "synthetic tape", ...over });

  beforeAll(async () => {
    w = await createWorld();
    A = w.companyA;
    B = w.companyB;
    ownerA = w.ownerA.userId;
    roof = await buildRoof(w, w.ownerA, "1 Schema Test Ave", {
      structures: [
        { id: "house", name: "House", kind: "house" },
        { id: "garage", name: "Garage", kind: "detached_garage" },
      ],
      sections: [
        { id: "A", structureId: "house", name: "A", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00" },
        { id: "G", structureId: "garage", name: "G", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "4.00" },
      ],
    });
    secondSectionOnHouse = (await w.request(w.ownerA, "POST", `/api/structures/${roof.structures.house}/sections`, { name: "A2", pitch: "6.00" })).body.id;
    const other = await buildRoof(w, w.ownerA, "2 Schema Test Ave", {
      structures: [{ id: "s", name: "House", kind: "house" }],
      sections: [{ id: "s1", structureId: "s", name: "S", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00" }],
    });
    otherProperty = { projectId: other.projectId, propertyId: other.propertyId, structureId: other.structures.s!, sectionId: other.sections.s1! };
    const b = await buildRoof(
      w,
      w.ownerB,
      "3 Schema Test Ave",
      { structures: [{ id: "s", name: "House", kind: "house" }], sections: [{ id: "s1", structureId: "s", name: "S", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00" }] },
      w.ownerB,
    );
    bRoof = { projectId: b.projectId, propertyId: b.propertyId, structureId: b.structures.s!, sectionId: b.sections.s1! };
    product = (await insert("product", { company_id: A, recipe_line: "underlayment", name: "Synthetic underlayment", package_unit: "roll" })).rows[0]!.id;
  });
  afterAll(async () => w?.close());

  describe("append-only (invariant 5)", () => {
    it("refuses update and delete on measurement, section_draft_value and price_event", async () => {
      const m = (await edge({ kind: "rake" })).rows[0]!.id;
      await expect(w.pool.query("update measurement set value = 0 where id = $1", [m])).rejects.toThrow(/append-only/);
      await expect(w.pool.query("delete from measurement where id = $1", [m])).rejects.toThrow(/append-only/);
      const d = (await insert("section_draft_value", { company_id: A, section_id: roof.sections.A, kind: "roof_area", value: "1300", label: "draft", source: "synthetic draft", produced_at: new Date() })).rows[0]!.id;
      await expect(w.pool.query("update section_draft_value set value = 0 where id = $1", [d])).rejects.toThrow(/append-only/);
      await expect(w.pool.query("delete from section_draft_value where id = $1", [d])).rejects.toThrow(/append-only/);
      const e = (await insert("price_event", { company_id: A, product_id: product, kind: "observed", price_cents: 4321, source: "synthetic shelf tag", observed_at: new Date(), store_label: "synthetic store", entered_by: ownerA })).rows[0]!.id;
      await expect(w.pool.query("update price_event set price_cents = 1 where id = $1", [e])).rejects.toThrow(/append-only/);
      await expect(w.pool.query("delete from price_event where id = $1", [e])).rejects.toThrow(/append-only/);
    });
  });

  describe("labels (R8, N18-17)", () => {
    it("refuses a draft, inferred or illustrative label on a measurement, and a label that does not fit its method", async () => {
      for (const label of ["draft", "inferred", "illustrative"]) await expect(area({ label })).rejects.toThrow(/label_fits_method/);
      await expect(area({ method: "typed_report_total", label: "measured" })).rejects.toThrow(/label_fits_method/);
      await expect(area({ method: "sloped_area_on_roof", label: "entered" })).rejects.toThrow(/label_fits_method/);
    });

    it("refuses a draft or inferred pitch on a section", async () => {
      for (const label of ["draft", "inferred"]) {
        await expect(w.pool.query("update roof_section set pitch_label = $1 where id = $2", [label, roof.sections.A])).rejects.toThrow(/pitch_label_priced/);
      }
      await expect(w.pool.query("update roof_section set pitch_label = null where id = $1", [roof.sections.A])).rejects.toThrow(/pitch_has_label/);
    });

    it("refuses a measured or entered label on a draft value", async () => {
      for (const label of ["measured", "entered"]) {
        await expect(
          insert("section_draft_value", { company_id: A, section_id: roof.sections.A, kind: "roof_area", value: "1300", label, source: "synthetic", produced_at: new Date() }),
        ).rejects.toThrow(/section_draft_value_label_check/);
      }
    });
  });

  describe("where a measurement belongs (D4, invariant 8)", () => {
    it("refuses an area without a section, and an edge or count with one", async () => {
      await expect(area({ section_id: null })).rejects.toThrow(/area_on_section/);
      await expect(edge({ section_id: roof.sections.A })).rejects.toThrow(/area_on_section/);
      await expect(edge({ section_id: roof.sections.A, kind: "pipe_boot", method: "count", value: "2" })).rejects.toThrow(/area_on_section/);
    });

    it("refuses a section on another structure, a structure on another property and a project on another property", async () => {
      await expect(area({ section_id: roof.sections.G })).rejects.toThrow(/foreign key/);
      await expect(edge({ structure_id: otherProperty.structureId })).rejects.toThrow(/foreign key/);
      await expect(area({ project_id: otherProperty.projectId })).rejects.toThrow(/foreign key/);
    });

    it("refuses a cross-company foreign key", async () => {
      await expect(area({ company_id: B })).rejects.toThrow(/foreign key/);
      await expect(area({ structure_id: bRoof.structureId, section_id: bRoof.sectionId, property_id: bRoof.propertyId })).rejects.toThrow(/foreign key/);
      await expect(insert("section_draft_value", { company_id: B, section_id: roof.sections.A, kind: "roof_area", value: "1", label: "draft", source: "x", produced_at: new Date() })).rejects.toThrow(/foreign key/);
      await expect(insert("price_event", { company_id: B, product_id: product, kind: "marked_stale", reason: "x", entered_by: ownerA })).rejects.toThrow(/foreign key/);
    });

    it("refuses a method that does not fit the kind, fractions where units are whole, and a footprint without its edge", async () => {
      await expect(area({ method: "tape" })).rejects.toThrow(/method_fits_kind/);
      await expect(edge({ method: "count" })).rejects.toThrow(/method_fits_kind/);
      await expect(area({ value: "1240.50" })).rejects.toThrow(/whole_units/);
      await expect(edge({ value: "1200.25" })).rejects.toThrow(/whole_units/);
      await expect(area({ kind: "plan_area", method: "footprint", value: "1136.00" })).rejects.toThrow(/edge_on_footprint/);
      await expect(area({ footprint_edge: "walls" })).rejects.toThrow(/edge_on_footprint/);
      await expect(area({ includes_waste: true })).rejects.toThrow(/waste_only_typed/);
      await expect(area({ value: "-1" })).rejects.toThrow(/retract_shape/);
      await expect(area({ measured_at: new Date(Date.now() + 3_600_000) })).rejects.toThrow(/measured_not_future/);
      await expect(area({ source: "  " })).rejects.toThrow(/measurement_source_check/);
    });
  });

  describe("chains (D1, D2, invariant 7)", () => {
    it("refuses a second root, a fork, and a correction that changes its kind or section", async () => {
      const root = (await area()).rows[0]!.id;
      await expect(area({ value: "1300" })).rejects.toThrow(/measurement_section_root/);
      const first = (await area({ value: "1250", supersedes_id: root, reason: "re-taped the rake side" })).rows[0]!.id;
      await expect(area({ value: "1260", supersedes_id: root, reason: "a second correction of the same row" })).rejects.toThrow(/measurement_no_fork/);
      await expect(area({ kind: "plan_area", method: "footprint", value: "1136.00", footprint_edge: "walls", supersedes_id: first, reason: "x" })).rejects.toThrow(/correction keeps/);
      await expect(area({ section_id: secondSectionOnHouse, supersedes_id: first, reason: "x" })).rejects.toThrow(/correction keeps/);
      await expect(area({ value: "1255", supersedes_id: first })).rejects.toThrow(/correction_has_reason/);
      // A retraction is a correction with no value; never a value of 0 with no supersedes.
      await expect(area({ value: null, retracted: true })).rejects.toThrow(/retract_shape/);
      await expect(area({ value: "1", retracted: true, supersedes_id: first, reason: "x" })).rejects.toThrow(/retract_shape/);
      expect((await area({ value: null, retracted: true, supersedes_id: first, reason: "wrong roof" })).rowCount).toBe(1);
    });

    it("refuses a second root edge on the same structure", async () => {
      await edge({ structure_id: roof.structures.garage });
      await expect(edge({ structure_id: roof.structures.garage, value: "1300" })).rejects.toThrow(/measurement_structure_root/);
    });
  });

  describe("section pitch (S28, C4)", () => {
    const setPitch = (cols: Record<string, unknown>) =>
      w.pool.query(
        `update roof_section set ${Object.keys(cols).map((c, i) => `${c} = $${i + 1}`).join(", ")} where id = $${Object.keys(cols).length + 1}`,
        [...Object.values(cols), roof.sections.G],
      );
    it("refuses an exact pitch plus a range, an incomplete or empty range, and an end above 24", async () => {
      await expect(setPitch({ pitch_low: "6.50", pitch_high: "7.50", pitch_high_inclusive: true })).rejects.toThrow(/pitch_exact_or_range/);
      await expect(setPitch({ pitch: null, pitch_low: "6.50", pitch_high: "7.50", pitch_high_inclusive: null })).rejects.toThrow(/pitch_range_complete/);
      await expect(setPitch({ pitch: null, pitch_low: "7.00", pitch_high: "7.00", pitch_high_inclusive: false })).rejects.toThrow(/pitch_range_nonempty/);
      await expect(setPitch({ pitch: null, pitch_low: "20.00", pitch_high: "25.00", pitch_high_inclusive: true })).rejects.toThrow(/pitch_range_bounds/);
      expect((await setPitch({ pitch: null, pitch_low: "7.00", pitch_high: "7.00", pitch_high_inclusive: true })).rowCount).toBe(1);
    });

    it("refuses out-of-range stories and layers", async () => {
      await expect(setPitch({ stories: 0 })).rejects.toThrow(/stories/);
      await expect(setPitch({ layers: 6 })).rejects.toThrow(/layers/);
    });
  });

  describe("pricebook (A4, Dec. 11, MAT-4)", () => {
    const observed = (over: Record<string, unknown> = {}) =>
      insert("price_event", { company_id: A, product_id: product, kind: "observed", price_cents: 4321, source: "synthetic shelf tag", observed_at: new Date(), store_label: "synthetic store", entered_by: ownerA, ...over });
    it("refuses a price of 0 or less, a future observed time, store 3192, and an observed price without a source", async () => {
      await expect(observed({ price_cents: 0 })).rejects.toThrow(/observed_shape/);
      await expect(observed({ price_cents: -500 })).rejects.toThrow(/observed_shape/);
      await expect(observed({ observed_at: new Date(Date.now() + 3_600_000) })).rejects.toThrow(/observed_not_future/);
      await expect(observed({ store_ref: "3192" })).rejects.toThrow(/never_east_store/);
      await expect(observed({ store_ref: " 3192 " })).rejects.toThrow(/never_east_store/);
      await expect(observed({ source: " " })).rejects.toThrow(/observed_shape/);
      await expect(insert("price_event", { company_id: A, product_id: product, kind: "marked_stale", price_cents: 100, reason: "x", entered_by: ownerA })).rejects.toThrow(/observed_shape/);
      await expect(insert("price_event", { company_id: A, product_id: product, kind: "marked_unavailable", entered_by: ownerA })).rejects.toThrow(/flag_reason/);
      await expect(insert("price_event", { company_id: A, product_id: product, kind: "refresh_attempt", entered_by: ownerA })).rejects.toThrow(/attempt_outcome/);
      await expect(insert("price_event", { company_id: A, product_id: product, kind: "refresh_attempt", outcome: "worked", entered_by: ownerA })).rejects.toThrow(/attempt_outcome/);
    });

    it("refuses shingles with coverage, coverage without a source, a bad SKU and a second active product on a line", async () => {
      await expect(insert("product", { company_id: A, recipe_line: "shingles", name: "x", package_unit: "bundle", coverage: "32.8", coverage_source: "x", active: false })).rejects.toThrow(/shingle_coverage_from_constants/);
      await expect(insert("product", { company_id: A, recipe_line: "starter", name: "x", package_unit: "bundle", coverage: "100", active: false })).rejects.toThrow(/coverage_has_source/);
      await expect(insert("product", { company_id: A, recipe_line: "starter", name: "x", package_unit: "bundle", sku: "bad sku!", active: false })).rejects.toThrow(/product_sku_check/);
      await expect(insert("product", { company_id: A, recipe_line: "underlayment", name: "Second", package_unit: "roll" })).rejects.toThrow(/product_one_active_per_line/);
    });

    it("sells each recipe line by exactly the unit DURATION_RECIPE names: drip edge as a bundle fails to save", async () => {
      await expect(insert("product", { company_id: A, recipe_line: "drip_edge", name: "x", package_unit: "bundle", active: false })).rejects.toThrow(/line_unit_fits/);
      for (const line of DURATION_RECIPE.lines) {
        for (const unit of PACKAGE_UNITS) {
          const accepted = await insert("product", { company_id: A, recipe_line: line.key, name: `${line.key} by the ${unit}`, package_unit: unit, active: false }).then(
            () => true,
            (e: Error) => {
              expect(e.message).toMatch(/line_unit_fits/);
              return false;
            },
          );
          expect(accepted, `${line.key} by the ${unit}`).toBe(checkMapping(line.key, unit).ok);
        }
      }
    });
  });

  describe("grants (D8)", () => {
    it("refuses either grant on Crew or Owner/Admin", async () => {
      for (const id of [w.crewA.membershipId, w.ownerA.membershipId]) {
        await expect(w.pool.query("update membership set internal_cost_grant = true where id = $1", [id])).rejects.toThrow(/internal_cost_grant_estimator_only/);
        await expect(w.pool.query("update membership set history_confirm_grant = true where id = $1", [id])).rejects.toThrow(/history_confirm_grant_estimator_only/);
      }
      expect((await w.pool.query("update membership set internal_cost_grant = true, history_confirm_grant = true where id = $1", [w.estimatorA.membershipId])).rowCount).toBe(1);
      await w.pool.query("update membership set internal_cost_grant = false, history_confirm_grant = false where id = $1", [w.estimatorA.membershipId]);
    });
  });

  it("stores no slope factor and no computed area anywhere (QTY-4)", async () => {
    const { rows } = await w.pool.query<{ column_name: string; table_name: string }>(
      `select table_name, column_name from information_schema.columns
        where table_schema = 'public' and (column_name like '%slope%' or column_name like '%factor%' or column_name like '%squares%')`,
    );
    expect(rows).toEqual([]);
  });
});
