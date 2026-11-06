import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkMapping, DURATION_RECIPE, PACKAGE_UNITS } from "@rooftec/domain";
import type pg from "pg";

import { CHAIN_HEAD_SQL } from "../../server/measurements";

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
  /** Runs statements in one transaction as rooftec_app in company A, as the app does (row-level security applies). */
  const asApp = async (sql: string | string[], params: unknown[] = []): Promise<pg.QueryResult> => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local role rooftec_app");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [A, ownerA]);
      const statements = Array.isArray(sql) ? sql : [sql];
      let r: pg.QueryResult | undefined;
      for (const s of statements) r = await c.query(s, s === statements.at(-1) ? params : []);
      await c.query("commit");
      return r!;
    } catch (error) {
      await c.query("rollback");
      throw error;
    } finally {
      c.release();
    }
  };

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

    it("refuses a row that supersedes itself, a row not yet added, or a loop of two in one insert (review F7)", async () => {
      // As rooftec_app, the way a bug in the app would reach the table: neither row is a root, so the root
      // indexes alone would let a loop in, and the Measurements screen and draft quote would then fail.
      const cols = "(id, company_id, property_id, structure_id, kind, value, method, label, source, supersedes_id, reason, measured_at, recorded_by)";
      const row = (n: number) => `($${n}, app_company_id(), $${n + 1}, $${n + 2}, 'rake', 100, 'tape', 'measured', 'synthetic tape', $${n + 3}, 'loop', now(), $${n + 4})`;
      const garage = roof.structures.garage!;
      const [c1, c2, self, ahead] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      await expect(asApp(`insert into measurement ${cols} values ${row(1)}, ${row(6)}`, [c1, roof.propertyId, garage, c2, ownerA, c2, roof.propertyId, garage, c1, ownerA])).rejects.toThrow(
        /already exists/,
      );
      await expect(asApp(`insert into measurement ${cols} values ${row(1)}`, [self, roof.propertyId, garage, self, ownerA])).rejects.toThrow(/already exists/);
      await expect(asApp(`insert into measurement ${cols} values ${row(1)}`, [randomUUID(), roof.propertyId, garage, ahead, ownerA])).rejects.toThrow(/already exists/);
      const { rows } = await w.pool.query("select count(*)::int as n from measurement where id = any($1)", [[c1, c2, self]]);
      expect(rows[0].n).toBe(0);
      // The check stands behind the trigger.
      await expect(area({ id: self, supersedes_id: self, reason: "x", value: "1" })).rejects.toThrow(/already exists|measurement_not_self/);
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

    it("keeps a labelled pitch's time and source with it (review F25)", async () => {
      await expect(setPitch({ pitch_at: null })).rejects.toThrow(/pitch_label_has_time/);
      await expect(setPitch({ pitch_source: null })).rejects.toThrow(/pitch_label_has_source/);
      await expect(setPitch({ pitch_source: "  " })).rejects.toThrow(/pitch_label_has_source/);
      await expect(setPitch({ pitch: null, pitch_low: null, pitch_high: null, pitch_high_inclusive: null, pitch_label: null })).rejects.toThrow(/pitch_label_has_time/);
    });
  });

  describe("clocks (review F25)", () => {
    it("refuses a measurement recorded, or a price entered, later than the database clock", async () => {
      const year = new Date(Date.now() + 365 * 24 * 3_600_000);
      await expect(edge({ structure_id: roof.structures.garage, kind: "hip", recorded_at: year, measured_at: year })).rejects.toThrow(/later than the database clock/);
      const month = new Date(Date.now() + 30 * 24 * 3_600_000);
      await expect(
        insert("price_event", { company_id: A, product_id: product, kind: "observed", price_cents: 4321, source: "synthetic shelf tag", observed_at: month, entered_at: month, store_label: "synthetic store", entered_by: ownerA }),
      ).rejects.toThrow(/later than the database clock/);
      await expect(insert("price_event", { company_id: A, product_id: product, kind: "marked_stale", reason: "x", entered_at: month, entered_by: ownerA })).rejects.toThrow(/later than the database clock/);
    });
  });

  it("finds a chain's head through an index on the Property, not a scan of every measurement (review F27)", async () => {
    // A company with 300 measured roofs, so the planner's choice reflects a real table, not an empty one.
    await w.pool.query(
      `with p as (insert into property (company_id, normalized_address) select $1, 'synthetic plan ' || g from generate_series(1, 300) g returning id),
            s as (insert into structure (company_id, property_id, name) select $1, id, 'House' from p returning id, property_id)
       insert into measurement (company_id, property_id, structure_id, kind, value, method, label, source, measured_at, recorded_by)
       select $1, s.property_id, s.id, k, 100, case when k in ('roof_vent', 'pipe_boot') then 'count' else 'tape' end::measurement_method,
              'measured', 'synthetic', now(), $2
         from s cross join unnest(array['eave', 'rake', 'hip', 'ridge', 'valley', 'roof_vent', 'pipe_boot']::measurement_kind[]) as k`,
      [A, ownerA],
    );
    await w.pool.query("analyze measurement");
    const plan = await asApp(["set local enable_seqscan = off", `explain (format json) ${CHAIN_HEAD_SQL}`], [roof.propertyId, roof.structures.house, null, "eave"]);
    const scans: Array<{ relation: string; cond: string }> = [];
    const walk = (n: Record<string, unknown>) => {
      if (n["Relation Name"] === "measurement" && n["Alias"] === "m") scans.push({ relation: String(n["Node Type"]), cond: String(n["Index Cond"] ?? "") });
      for (const child of (n.Plans as Array<Record<string, unknown>> | undefined) ?? []) walk(child);
    };
    walk((plan.rows[0] as { "QUERY PLAN": Array<{ Plan: Record<string, unknown> }> })["QUERY PLAN"][0]!.Plan);
    const text = JSON.stringify(plan.rows[0]);
    expect(scans, text).toHaveLength(1);
    expect(scans[0]!.cond, text).toMatch(/property_id/);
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
      // Whatever the domain's guard refuses, the database refuses first, so no stored row can fail a read (review F23).
      for (const ref of ["\t3192", "3192\n", "03192", " 3192", "32 01", ""]) {
        await expect(observed({ store_ref: ref }), JSON.stringify(ref)).rejects.toThrow(/never_east_store/);
      }
      expect((await observed({ store_ref: "3001" })).rowCount).toBe(1);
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

    it("never moves a product to another recipe line or package unit, even as rooftec_app (review F24)", async () => {
      const shingles = (await insert("product", { company_id: A, recipe_line: "shingles", name: "Synthetic shingles", package_unit: "bundle", active: false })).rows[0]!.id;
      await observed({ product_id: shingles });
      await expect(asApp("update product set recipe_line = 'starter' where id = $1", [shingles])).rejects.toThrow(/keeps its recipe line and package unit/);
      await expect(w.pool.query("update product set recipe_line = 'hip_ridge' where id = $1", [shingles])).rejects.toThrow(/keeps its recipe line and package unit/);
      const drip = (await insert("product", { company_id: A, recipe_line: "drip_edge", name: "Synthetic drip edge", package_unit: "piece", active: false })).rows[0]!.id;
      await expect(asApp("update product set package_unit = 'bundle', recipe_line = 'starter' where id = $1", [drip])).rejects.toThrow(/keeps its recipe line and package unit/);
      expect((await asApp("update product set name = 'Renamed', active = false where id = $1", [shingles])).rowCount).toBe(1);
    });

    it("refuses a recipe line the unit check does not name, rather than letting it pass as null (review F24)", async () => {
      await w.pool.query("alter type recipe_line add value if not exists 'synthetic_future_line'");
      await expect(insert("product", { company_id: A, recipe_line: "synthetic_future_line", name: "x", package_unit: "each", active: false })).rejects.toThrow(/line_unit_fits/);
    });

    it("keeps a priced product's SKU and coverage; an unset one may be filled in (review F4)", async () => {
      const priced = (await insert("product", { company_id: A, recipe_line: "starter", name: "Synthetic starter A", sku: "AAA-1", package_unit: "bundle", coverage: "33", coverage_source: "synthetic label A", active: false })).rows[0]!.id;
      await observed({ product_id: priced });
      for (const set of ["sku = 'BBB-2'", "sku = null", "coverage = 100", "coverage = null"]) {
        await expect(asApp(`update product set ${set} where id = $1`, [priced]), set).rejects.toThrow(/keeps its SKU and coverage/);
      }
      expect((await asApp("update product set coverage = 33.0000, coverage_source = 'synthetic label A, page 2', name = 'Renamed' where id = $1", [priced])).rowCount).toBe(1);
      const unset = (await insert("product", { company_id: A, recipe_line: "starter", name: "Synthetic starter B", package_unit: "bundle", active: false })).rows[0]!.id;
      await observed({ product_id: unset });
      expect((await asApp("update product set sku = 'CCC-3', coverage = 100, coverage_source = 'synthetic label C' where id = $1", [unset])).rowCount).toBe(1);
      await expect(asApp("update product set sku = 'DDD-4' where id = $1", [unset])).rejects.toThrow(/keeps its SKU and coverage/);
      // Before any price, both still change freely.
      const fresh = (await insert("product", { company_id: A, recipe_line: "starter", name: "Synthetic starter C", sku: "EEE-5", package_unit: "bundle", active: false })).rows[0]!.id;
      expect((await asApp("update product set sku = 'FFF-6', coverage = 50, coverage_source = 'synthetic label F' where id = $1", [fresh])).rowCount).toBe(1);
    });

    it("lets a retired product keep its SKU beside its active replacement, never two active ones (review F18)", async () => {
      await insert("product", { company_id: A, recipe_line: "ice_water", name: "Synthetic ice and water, retired", sku: "GGG-7", package_unit: "roll", active: false });
      expect((await insert("product", { company_id: A, recipe_line: "ice_water", name: "Synthetic ice and water", sku: "GGG-7", package_unit: "roll" })).rowCount).toBe(1);
      await expect(insert("product", { company_id: A, recipe_line: "vents", name: "Synthetic vent", sku: "GGG-7", package_unit: "each" })).rejects.toThrow(/product_sku_active/);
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
