import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, jsonWithoutIds, newProject, type World } from "./helpers";

// T11 measurements through the API (D1–D4): structures and sections with labelled pitches, append-only
// measurements with corrections and retractions, idempotent creates (invariant 4), revisions (invariant 7,
// FX07's old-revision conflict), tenancy (FX02), FX01's garage as its own structure, and the two-mode check.
describe.skipIf(!hasDatabase)("T11: structures, sections and measurements", () => {
  let w: World;
  let projectId: string;
  let propertyId: string;
  let house: { id: string; revision: number };
  let garage: { id: string };

  const post = (path: string, body: unknown, m = w.ownerA) => w.request(m, "POST", path, body);
  const measure = (body: Record<string, unknown>, m = w.ownerA) => post(`/api/projects/${projectId}/measurements`, body, m);
  const sectionOf = async (sectionId: string) => {
    const v = await w.request(w.ownerA, "GET", `/api/projects/${projectId}/measurements`);
    expect(v.status).toBe(200);
    for (const st of v.body.structures) for (const s of st.sections) if (s.id === sectionId) return s;
    throw new Error("section not found");
  };

  beforeAll(async () => {
    w = await createWorld();
    ({ projectId, propertyId } = await newProject(w, w.ownerA, "1420 Example Ave"));
    house = (await post(`/api/properties/${propertyId}/structures`, { name: "House", kind: "house" })).body;
    garage = (await post(`/api/properties/${propertyId}/structures`, { name: "Detached garage", kind: "detached_garage" })).body;
  });
  afterAll(async () => w?.close());

  describe("pitch is never rounded (QTY-4; the T6 defect)", () => {
    it("refuses 6.995 on create and edit, stores 7.00 exactly with its label, and still takes T6's numbers", async () => {
      expect((await post(`/api/structures/${house.id}/sections`, { name: "Bad", pitch: "6.995" })).status).toBe(400);
      expect((await post(`/api/structures/${house.id}/sections`, { name: "Bad", pitch: 6.995 })).status).toBe(400);
      const s = await post(`/api/structures/${house.id}/sections`, { name: "Main", pitch: "7.00", pitchLabel: "measured", pitchSource: "pitch gauge" });
      expect(s.status).toBe(201);
      expect(s.body).toMatchObject({ pitch: "7.00", pitchLabel: "measured", pitchSource: "pitch gauge", pitchLow: null });
      expect(s.body.pitchAt).not.toBeNull();
      const edit = await w.request(w.ownerA, "PATCH", `/api/sections/${s.body.id}`, { pitch: "6.995", revision: s.body.revision });
      expect(edit.status).toBe(400);
      for (const [name, pitch] of [["T6 rear", 6], ["T6 garage", 4]] as const) {
        const r = await post(`/api/structures/${house.id}/sections`, { name, pitch });
        expect(r.status).toBe(201);
        expect(r.body).toMatchObject({ pitch: `${pitch}.00`, pitchLabel: "entered", pitchSource: "entered" });
      }
      const { rows } = await w.pool.query("select pitch::text as pitch from roof_section where id = $1", [s.body.id]);
      expect(rows[0].pitch).toBe("7.00");
    });

    it("refuses a draft or inferred pitch label, both an exact pitch and a range, and an empty range", async () => {
      for (const pitchLabel of ["draft", "inferred"]) {
        expect((await post(`/api/structures/${house.id}/sections`, { name: "X", pitch: "6.00", pitchLabel })).status).toBe(400);
      }
      expect((await post(`/api/structures/${house.id}/sections`, { name: "X", pitch: "6.00", pitchLow: "6.50", pitchHigh: "7.50" })).status).toBe(400);
      expect((await post(`/api/structures/${house.id}/sections`, { name: "X", pitchLow: "7.00", pitchHigh: "7.00", pitchHighInclusive: false })).status).toBe(400);
      expect((await post(`/api/structures/${house.id}/sections`, { name: "X", pitchLow: "7.50", pitchHigh: "6.50" })).status).toBe(400);
      expect((await post(`/api/structures/${house.id}/sections`, { name: "X", pitchLow: "6.50" })).status).toBe(400);
    });

    it("stores ranges with the top included or excluded (C4)", async () => {
      const inclusive = await post(`/api/structures/${house.id}/sections`, { name: "Gauge range", pitchLow: "6.50", pitchHigh: "7.50", pitchLabel: "measured" });
      expect(inclusive.body).toMatchObject({ pitch: null, pitchLow: "6.50", pitchHigh: "7.50", pitchHighInclusive: true, pitchLabel: "measured" });
      const exclusive = await post(`/api/structures/${house.id}/sections`, { name: "Imported 7/12", pitchLow: "6.50", pitchHigh: "7.50", pitchHighInclusive: false });
      expect(exclusive.body).toMatchObject({ pitchLow: "6.50", pitchHigh: "7.50", pitchHighInclusive: false, pitchLabel: "entered" });
      const p = await w.request(w.ownerA, "GET", `/api/properties/${propertyId}`);
      const listed = p.body.structures.find((s: { id: string }) => s.id === house.id).sections.find((s: { id: string }) => s.id === exclusive.body.id);
      expect(listed).toMatchObject({ pitch: null, pitchLow: "6.50", pitchHigh: "7.50", pitchHighInclusive: false, pitchLabel: "entered", stories: null, layers: null, system: null });
    });
  });

  describe("sections and structures (S30, FX01)", () => {
    it("keeps the garage a separate structure with its own sections and edges", async () => {
      const g = await post(`/api/structures/${garage.id}/sections`, { name: "G", pitch: "4.00", stories: 1, layers: 1, system: "asphalt_shingle" });
      expect(g.status).toBe(201);
      expect(g.body).toMatchObject({ structureId: garage.id, stories: 1, layers: 1, system: "asphalt_shingle" });
      const v = await w.request(w.ownerA, "GET", `/api/projects/${projectId}/measurements`);
      expect(v.body.structures.map((s: { name: string; kind: string }) => [s.name, s.kind])).toEqual([
        ["House", "house"],
        ["Detached garage", "detached_garage"],
      ]);
      expect(v.body.structures[1].sections.map((s: { name: string }) => s.name)).toEqual(["G"]);
      expect(v.body.structures[1].edges.eave).toEqual({ current: { known: false, reason: "not measured" }, headId: null, versions: 0 });
    });

    it("edits a section with its revision: 409 when stale; excluding needs a reason; it never moves structure", async () => {
      const s = (await post(`/api/structures/${house.id}/sections`, { name: "Porch", pitch: "1.00", system: "low_slope", layers: 1, stories: 1 })).body;
      expect((await w.request(w.ownerA, "PATCH", `/api/sections/${s.id}`, { excluded: true, revision: s.revision })).status).toBe(400);
      expect((await w.request(w.ownerA, "PATCH", `/api/sections/${s.id}`, { structureId: garage.id, revision: s.revision })).status).toBe(400);
      const ok = await w.request(w.ownerA, "PATCH", `/api/sections/${s.id}`, { excluded: true, exclusionReason: "Low-slope porch: membrane, not in this scope", revision: s.revision });
      expect(ok.status).toBe(200);
      expect(ok.body).toMatchObject({ excluded: true, exclusionReason: "Low-slope porch: membrane, not in this scope", revision: s.revision + 1 });
      const stale = await w.request(w.ownerA, "PATCH", `/api/sections/${s.id}`, { name: "Porch roof", revision: s.revision });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("stale_revision");
      const range = await w.request(w.ownerA, "PATCH", `/api/sections/${s.id}`, { pitchLow: "0.50", pitchHigh: "1.50", pitchLabel: "measured", reason: "synthetic: re-read on the roof", revision: ok.body.revision });
      expect(range.body).toMatchObject({ pitch: null, pitchLow: "0.50", pitchHigh: "1.50", pitchHighInclusive: true, pitchLabel: "measured" });
      // The audit row keeps before and after.
      const { rows } = await w.pool.query(
        "select before->>'excluded_from_scope' as b, after->>'excluded_from_scope' as a from audit_event where table_name = 'roof_section' and record_id = $1 and action = 'update' order by id",
        [s.id],
      );
      expect(rows[0]).toEqual({ b: "false", a: "true" });
    });

    it("an edit that resends the same pitch keeps its source and time; a pitch edit names its label (review F6)", async () => {
      const made = await post(`/api/structures/${house.id}/sections`, { name: "Provenance", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", layers: 1 });
      expect(made.status).toBe(201);
      await w.pool.query("update roof_section set pitch_at = now() - interval '30 days' where id = $1", [made.body.id]);
      const read = async () =>
        (await w.pool.query("select pitch::text as pitch, pitch_label, pitch_source, pitch_at, layers, revision from roof_section where id = $1", [made.body.id])).rows[0];
      const before = await read();
      // Layers only, with the same pitch and label resent as the Edit form used to: source and time stay.
      const layers = await w.request(w.ownerA, "PATCH", `/api/sections/${made.body.id}`, { revision: before.revision, name: "Provenance", pitch: "6.00", pitchLabel: "measured", layers: 2 });
      expect(layers.status).toBe(200);
      const after = await read();
      expect(after).toMatchObject({ pitch: "6.00", pitch_label: "measured", pitch_source: "synthetic pitch gauge", layers: 2 });
      expect(after.pitch_at).toEqual(before.pitch_at);
      // A source sent with the same pitch corrects the source, and still not the time.
      const source = await w.request(w.ownerA, "PATCH", `/api/sections/${made.body.id}`, { revision: after.revision, pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic gauge, re-read" });
      expect(source.status).toBe(200);
      expect(source.body.pitchSource).toBe("synthetic gauge, re-read");
      expect((await read()).pitch_at).toEqual(before.pitch_at);
      // A pitch with no label is refused rather than relabelled as entered.
      const unlabelled = await w.request(w.ownerA, "PATCH", `/api/sections/${made.body.id}`, { revision: source.body.revision, pitch: "6.00" });
      expect(unlabelled.status).toBe(400);
      expect((await read()).pitch_label).toBe("measured");
      // A new pitch is a new reading: it takes the time now.
      const moved = await w.request(w.ownerA, "PATCH", `/api/sections/${made.body.id}`, { revision: source.body.revision, pitch: "6.50", pitchLabel: "measured", pitchSource: "synthetic gauge", reason: "synthetic: re-read on the roof" });
      expect(moved.status).toBe(200);
      expect(new Date((await read()).pitch_at).getTime()).toBeGreaterThan(new Date(before.pitch_at).getTime() + 86_400_000);
    });

    it("edits a structure with its revision", async () => {
      const r = await w.request(w.ownerA, "PATCH", `/api/structures/${garage.id}`, { name: "Garage", revision: 1 });
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ name: "Garage", kind: "detached_garage", revision: 2 });
      expect((await w.request(w.ownerA, "PATCH", `/api/structures/${garage.id}`, { name: "Old", revision: 1 })).status).toBe(409);
      expect((await w.request(w.ownerA, "PATCH", `/api/structures/${randomUUID()}`, { name: "None", revision: 1 })).status).toBe(404);
    });

    it("makes one structure, section and measurement per key, and refuses the key for anything else", async () => {
      const key = `structure-${randomUUID()}`;
      const a = await post(`/api/properties/${propertyId}/structures`, { name: "Shed", kind: "other", key });
      const b = await post(`/api/properties/${propertyId}/structures`, { name: "Shed", kind: "other", key });
      expect([a.status, b.status]).toEqual([201, 200]);
      expect(b.body.id).toBe(a.body.id);
      expect((await post(`/api/properties/${propertyId}/structures`, { name: "Barn", kind: "other", key })).status).toBe(409);
      const sk = `section-${randomUUID()}`;
      const body = { name: "Shed roof", pitch: "4.00", layers: 1, stories: 1, system: "asphalt_shingle", key: sk };
      const s1 = await post(`/api/structures/${a.body.id}/sections`, body);
      const s2 = await post(`/api/structures/${a.body.id}/sections`, body);
      expect([s1.status, s2.status]).toEqual([201, 200]);
      expect(s2.body.id).toBe(s1.body.id);
      expect((await post(`/api/structures/${a.body.id}/sections`, { ...body, pitch: "5.00" })).status).toBe(409);
      const mk = `measure-${randomUUID()}`;
      const m = { sectionId: s1.body.id, kind: "roof_area", value: "120", method: "sloped_area_on_roof", source: "synthetic tape", key: mk };
      const m1 = await measure(m);
      const m2 = await measure(m);
      expect([m1.status, m2.status]).toEqual([201, 200]);
      expect(m2.body.measurement.id).toBe(m1.body.measurement.id);
      expect((await measure({ ...m, value: "121" })).status).toBe(409);
      const { rows } = await w.pool.query("select count(*)::int as n from measurement where section_id = $1", [s1.body.id]);
      expect(rows[0].n).toBe(1);
    });
  });

  describe("measurements (D1–D4)", () => {
    let section: { id: string };
    beforeAll(async () => {
      section = (await post(`/api/structures/${house.id}/sections`, { name: "A main", pitch: "5.00", pitchLabel: "measured", stories: 1, layers: 1, system: "asphalt_shingle" })).body;
    });

    it("labels by method, never from the body: a typed report total is entered, a tape reading measured", async () => {
      const s = (await post(`/api/structures/${house.id}/sections`, { name: "Typed", pitch: "6.00" })).body;
      const typed = await measure({ sectionId: s.id, kind: "roof_area", value: "900", method: "typed_report_total", source: "synthetic report", label: "measured" });
      expect(typed.status).toBe(201);
      expect(typed.body.measurement).toMatchObject({ label: "entered", method: "typed_report_total", value: "900" });
      const taped = await measure({ structureId: house.id, kind: "rake", edge: { feet: "80", inches: "0" }, method: "tape", source: "synthetic tape", label: "draft" });
      expect(taped.status).toBe(201);
      expect(taped.body.measurement).toMatchObject({ label: "measured", value: "960", display: "80 ft 0 in" });
    });

    it("refuses extra precision, a wrong method, an area on a structure and an edge on a section", async () => {
      expect((await measure({ sectionId: section.id, kind: "roof_area", value: "1240.5", method: "sloped_area_on_roof", source: "x" })).status).toBe(400);
      expect((await measure({ sectionId: section.id, kind: "plan_area", value: "1136.005", method: "footprint", footprintEdge: "walls", source: "x" })).status).toBe(400);
      expect((await measure({ sectionId: section.id, kind: "plan_area", value: "1136.00", method: "footprint", source: "x" })).status).toBe(400);
      expect((await measure({ sectionId: section.id, kind: "roof_area", value: "1240", method: "tape", source: "x" })).status).toBe(400);
      expect((await measure({ structureId: house.id, kind: "roof_area", value: "1240", method: "sloped_area_on_roof", source: "x" })).status).toBe(400);
      expect((await measure({ sectionId: section.id, kind: "eave", edge: { feet: "10" }, method: "tape", source: "x" })).status).toBe(400);
      expect((await measure({ structureId: house.id, kind: "eave", edge: { feet: "10", inches: "12" }, method: "tape", source: "x" })).status).toBe(400);
      expect((await measure({ structureId: house.id, kind: "eave", edge: { lf: "10.05" }, method: "tape", source: "x" })).status).toBe(400);
      expect((await measure({ structureId: house.id, kind: "roof_vent", count: "2.5", method: "count", source: "x" })).status).toBe(400);
      expect((await measure({ structureId: house.id, kind: "roof_vent", count: "2", method: "count", source: "x", includesWaste: true })).status).toBe(400);
    });

    it("runs the two-mode check with agreement unknown while QTY-6 is unset (two-mode fixture)", async () => {
      expect((await measure({ sectionId: section.id, kind: "roof_area", value: "1240", method: "sloped_area_on_roof", source: "synthetic tape" })).status).toBe(201);
      const plan = await measure({ sectionId: section.id, kind: "plan_area", value: "1136.00", method: "footprint", footprintEdge: "walls", source: "synthetic footprint" });
      expect(plan.status).toBe(201);
      const s = plan.body.section;
      expect(s.area).toEqual({ squares: { known: true, value: "12.40" }, method: "sloped_area_on_roof", exactSqFt: null });
      expect(s.slopeFactor).toEqual({ known: true, value: "1.0833" });
      expect(s.twoMode.fromFootprint).toEqual({ known: true, value: "1230.67" });
      expect(s.twoMode.difference).toEqual({ known: true, value: "9.33" });
      expect(s.twoMode.differencePercent).toEqual({ known: true, value: "0.75" });
      expect(s.twoMode.agrees.known).toBe(false);
      expect(s.twoMode.agrees.reason).toContain("QTY-6");
      expect(plan.body.warnings.some((x: { code: string; constant: string }) => x.code === "two-mode-not-run" && x.constant === "QTY-6")).toBe(true);
      expect(s.planArea.current.value).toMatchObject({ value: "1136.00", footprintEdge: "walls", label: "measured", recordedBy: w.ownerA.userId });
    });

    it("refuses a second first row, and a correction of a row that is no longer the head (409)", async () => {
      const again = await measure({ sectionId: section.id, kind: "roof_area", value: "1250", method: "sloped_area_on_roof", source: "synthetic tape" });
      expect(again.status).toBe(409);
      expect(again.body.error).toBe("already_measured");
      const head = (await sectionOf(section.id)).roofArea;
      expect(again.body.headId).toBe(head.headId);
      const fix = await measure({ sectionId: section.id, kind: "roof_area", value: "1250", method: "sloped_area_on_roof", source: "re-taped", supersedes: head.headId, reason: "missed the dormer cheek" });
      expect(fix.status).toBe(201);
      expect(fix.body.section.roofArea).toMatchObject({ versions: 2, current: { known: true, value: { value: "1250", supersedesId: head.headId } } });
      const old = await measure({ sectionId: section.id, kind: "roof_area", value: "1260", method: "sloped_area_on_roof", source: "x", supersedes: head.headId, reason: "an old screen" });
      expect(old.status).toBe(409);
      expect(old.body.error).toBe("stale_revision");
      expect(old.body.headId).toBe(fix.body.measurement.id);
      expect((await measure({ sectionId: section.id, kind: "roof_area", value: "1260", method: "sloped_area_on_roof", source: "x", supersedes: fix.body.measurement.id })).status).toBe(409);
    });

    it("makes a retracted value unknown, never 0", async () => {
      const s = (await post(`/api/structures/${house.id}/sections`, { name: "Retracted", pitch: "6.00", layers: 1, stories: 1, system: "asphalt_shingle" })).body;
      const m = await measure({ sectionId: s.id, kind: "roof_area", value: "800", method: "sloped_area_on_roof", source: "synthetic tape" });
      const r = await measure({ sectionId: s.id, kind: "roof_area", method: "sloped_area_on_roof", source: "office", retract: true, supersedes: m.body.measurement.id, reason: "measured the neighbour's roof" });
      expect(r.status).toBe(201);
      expect(r.body.section.roofArea.current).toEqual({ known: false, reason: "retracted: measured the neighbour's roof" });
      expect(r.body.section.area.squares.known).toBe(false);
      expect(JSON.stringify(r.body.section.area)).not.toMatch(/"0(\.00)?"/);
      expect(r.body.warnings.some((x: { code: string; sectionId: string }) => x.code === "area-missing" && x.sectionId === s.id)).toBe(true);
    });

    it("keeps a measured 0 edge as a known 0, apart from an edge never measured", async () => {
      const zero = await measure({ structureId: house.id, kind: "valley", edge: { feet: "0" }, method: "tape", source: "none on this roof" });
      expect(zero.status).toBe(201);
      expect(zero.body.structure.edges.valley.current).toMatchObject({ known: true, value: { value: "0", display: "0 ft 0 in" } });
      expect(zero.body.structure.edges.hip.current).toEqual({ known: false, reason: "not measured" });
    });

    it("shows a draft beside the measured value and never lets it fill the area (N18-17)", async () => {
      const s = (await post(`/api/structures/${house.id}/sections`, { name: "Drafted", pitch: "6.00", layers: 1, stories: 1, system: "asphalt_shingle" })).body;
      // T16 writes drafts; T11 has no writer, so the test inserts one as the migration owner.
      await w.pool.query(
        "insert into section_draft_value (company_id, section_id, kind, value, label, source, produced_at) values ($1, $2, 'roof_area', 1300, 'draft', 'synthetic lidar draft', now())",
        [w.companyA, s.id],
      );
      let v = await sectionOf(s.id);
      expect(v.draft).toMatchObject({ value: "1300.00", label: "draft" });
      expect(v.draftBeside).toEqual({ draft: "13.00", measured: { known: false, reason: "area not measured" }, difference: { known: false, reason: "not measured: area not measured" } });
      expect(v.area.squares).toEqual({ known: false, reason: "area not measured" });
      await measure({ sectionId: s.id, kind: "roof_area", value: "1240", method: "sloped_area_on_roof", source: "synthetic tape" });
      v = await sectionOf(s.id);
      expect(v.draftBeside).toEqual({ draft: "13.00", measured: { known: true, value: "12.40" }, difference: { known: true, value: "-0.60" } });
      expect(v.area.squares).toEqual({ known: true, value: "12.40" });
    });
  });

  describe("tenancy and roles (FX02)", () => {
    it("company B gets 404 on A's project, structures and sections; Crew gets 403", async () => {
      const s = (await post(`/api/structures/${house.id}/sections`, { name: "Private", pitch: "6.00" })).body;
      expect((await w.request(w.ownerB, "GET", `/api/projects/${projectId}/measurements`)).status).toBe(404);
      expect((await w.request(w.ownerB, "POST", `/api/projects/${projectId}/measurements`, { sectionId: s.id, kind: "roof_area", value: "1", method: "sloped_area_on_roof", source: "x" })).status).toBe(404);
      expect((await w.request(w.ownerB, "POST", `/api/properties/${propertyId}/structures`, { name: "Shed" })).status).toBe(404);
      expect((await w.request(w.ownerB, "POST", `/api/structures/${house.id}/sections`, { name: "X" })).status).toBe(404);
      expect((await w.request(w.ownerB, "PATCH", `/api/sections/${s.id}`, { name: "Taken", revision: s.revision })).status).toBe(404);
      expect((await w.request(w.ownerB, "PATCH", `/api/structures/${house.id}`, { name: "Taken", revision: 1 })).status).toBe(404);
      // B's own project cannot reach A's sections either: the section must be on the project's property.
      const b = await newProject(w, w.ownerB, "2207 Example Ave");
      expect((await w.request(w.ownerB, "POST", `/api/projects/${b.projectId}/measurements`, { sectionId: s.id, kind: "roof_area", value: "1", method: "sloped_area_on_roof", source: "x" })).status).toBe(404);
      // Nor can A's other project on another property.
      const other = await newProject(w, w.ownerA, "1500 Other St");
      expect((await measure({ sectionId: s.id, kind: "roof_area", value: "1", method: "sloped_area_on_roof", source: "x" }, w.ownerA)).status).toBe(201);
      expect((await post(`/api/projects/${other.projectId}/measurements`, { structureId: house.id, kind: "eave", edge: { feet: "1" }, method: "tape", source: "x" })).status).toBe(404);
      for (const [method, path, body] of [
        ["GET", `/api/projects/${projectId}/measurements`],
        ["POST", `/api/projects/${projectId}/measurements`, { sectionId: s.id, kind: "roof_area", value: "1", method: "sloped_area_on_roof", source: "x" }],
        ["POST", `/api/properties/${propertyId}/structures`, { name: "Shed" }],
        ["POST", `/api/structures/${house.id}/sections`, { name: "X" }],
        ["PATCH", `/api/sections/${s.id}`, { name: "X", revision: 1 }],
        ["PATCH", `/api/structures/${house.id}`, { name: "X", revision: 1 }],
      ] as const) {
        expect((await w.request(w.crewA, method, path, body)).status, `${method} ${path}`).toBe(403);
      }
    });

    it("adds nothing to the crew job view: section names only, no measurements or prices", async () => {
      await w.request(w.ownerA, "POST", `/api/projects/${projectId}/crew`, { userId: w.crewA.userId });
      const jobs = await w.request(w.crewA, "GET", "/api/crew/jobs");
      expect(jobs.status).toBe(200);
      const job = jobs.body.find((j: { id: string }) => j.id === projectId);
      expect(Object.keys(job).sort()).toEqual(["address", "city", "hold", "id", "point", "sections", "stages", "workType"]);
      for (const s of job.sections) expect(Object.keys(s).sort()).toEqual(["id", "name"]);
      // Without the ids: a random id's hex digits can spell 1240 (a section id beginning 412405e2 did on 2026-11-07),
      // while a leak in a name is still caught.
      const leaks = /pitch|sq ft|squares|price|1240/i;
      expect(jsonWithoutIds(jobs.body)).not.toMatch(leaks);
      expect(jsonWithoutIds([{ id: "412405e2-6a5b-4c3d-8e1f-0a9b8c7d6e5f", sections: [{ id: "00000000-0000-4000-8000-000000001240", name: "House: Main" }] }])).not.toMatch(leaks);
      expect(jsonWithoutIds([{ id: "00000000-0000-4000-8000-000000000000", sections: [{ name: "House: Main, 1240 sq ft" }] }])).toMatch(leaks);
    });
  });

  it("warns, without blocking, on a value recorded with an uncertainty and on a pitch range (Dec. 6, review F10)", async () => {
    const r = await buildRoof(w, w.ownerA, "1610 Uncertain Ave", {
      structures: [{ id: "h", name: "House", kind: "house" }],
      sections: [
        { id: "A", structureId: "h", name: "A", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00" },
        { id: "B", structureId: "h", name: "B", system: "asphalt_shingle", stories: 1, layers: 1, pitch: { low: "4.00", high: "5.00", highInclusive: true }, roofSqFt: "500" },
      ],
    });
    const m = await post(`/api/projects/${r.projectId}/measurements`, { sectionId: r.sections.A, kind: "roof_area", value: "1240", method: "sloped_area_on_roof", source: "synthetic tape on the roof", uncertainty: "300" });
    expect(m.status).toBe(201);
    expect(m.body.measurement.uncertainty).toBe("300.00");
    const eave = await post(`/api/projects/${r.projectId}/measurements`, { structureId: r.structures.h, kind: "eave", edge: { feet: "100" }, method: "tape", source: "synthetic tape", uncertainty: "6" });
    expect(eave.status).toBe(201);
    const uncertain = (warnings: Array<{ code: string; sectionId?: string; structureId?: string; message: string }>) =>
      warnings.filter((x) => x.code === "measurement-uncertain").map((x) => [x.sectionId ?? x.structureId, x.message]);
    const expected = [
      [r.sections.A, "A: roof area recorded with an uncertainty of ±300.00 sq ft; used as recorded"],
      [r.sections.B, "B: pitch recorded as a range, 4.00 to 5.00/12"],
      [r.structures.h, "House: eave recorded with an uncertainty of ±6.00 in; used as recorded"],
    ];
    expect(uncertain(eave.body.warnings)).toEqual(expected);
    expect(uncertain((await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/measurements`)).body.warnings)).toEqual(expected);
    const q = await w.request(w.estimatorA, "GET", `/api/projects/${r.projectId}/draft-quote`);
    expect(uncertain(q.body.warnings)).toEqual(expected);
    // Nonblocking: A's 1240 sq ft still counts as recorded.
    expect(q.body.sections.find((s: { id: string }) => s.id === r.sections.A).area.squares).toEqual({ known: true, value: "12.40" });
  });

  it("builds a whole roof with the shared helper (hip plus dormer shape)", async () => {
    const r = await buildRoof(w, w.ownerA, "1600 Helper Ave", {
      structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "2550" }, counts: { pipe_boot: "2" } }],
      sections: [{ id: "A", structureId: "h", name: "A", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", plan: { sqFt: "1920.00", edge: "walls" } }],
    });
    const v = await w.request(w.ownerA, "GET", `/api/projects/${r.projectId}/measurements`);
    const st = v.body.structures[0];
    expect(st.edges.eave.current.value).toMatchObject({ value: "2550", display: "212 ft 6 in" });
    expect(st.counts.pipe_boot.current.value.value).toBe("2");
    expect(st.sections[0].area).toEqual({ squares: { known: true, value: "21.46" }, method: "footprint", exactSqFt: "2146.63" });
    expect(v.body.constantsVersion).toBe("0.6");
    expect(JSON.stringify(v.body)).not.toMatch(/\$|labor|price/i);
  });

  describe("review fixes", () => {
    it("refuses out-of-range numbers, dates and revisions with a 400 naming the field, never a 500 (F12)", async () => {
      const r = await buildRoof(w, w.ownerA, "1620 Overflow Ave", {
        structures: [{ id: "h", name: "House", kind: "house" }],
        sections: [{ id: "A", structureId: "h", name: "A", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00" }],
      });
      const at = (body: Record<string, unknown>) => post(`/api/projects/${r.projectId}/measurements`, { source: "synthetic", ...body });
      const cases: Array<[string, Record<string, unknown>]> = [
        ["roof_area", { sectionId: r.sections.A, kind: "roof_area", value: "999999999999", method: "sloped_area_on_roof" }],
        ["roof_area", { sectionId: r.sections.A, kind: "roof_area", value: "10000000000", method: "sloped_area_on_roof" }],
        ["plan_area", { sectionId: r.sections.A, kind: "plan_area", value: "99999999999", method: "footprint", footprintEdge: "walls" }],
        ["eave", { structureId: r.structures.h, kind: "eave", edge: { feet: "99999999999" }, method: "tape" }],
        ["rake", { structureId: r.structures.h, kind: "rake", edge: { lf: "9999999999" }, method: "tape" }],
        ["roof_vent", { structureId: r.structures.h, kind: "roof_vent", count: "99999999999", method: "count" }],
        ["measuredAt", { structureId: r.structures.h, kind: "hip", edge: { feet: "1" }, method: "tape", measuredAt: "-000001-01-01T00:00:00Z" }],
        ["measuredAt", { structureId: r.structures.h, kind: "hip", edge: { feet: "1" }, method: "tape", measuredAt: "0000-06-01T00:00:00Z" }],
      ];
      for (const [field, body] of cases) {
        const res = await at(body);
        expect(res.status, JSON.stringify(body)).toBe(400);
        expect(res.body.message, JSON.stringify(body)).toContain(field);
      }
      // The largest value numeric(12,2) holds still records.
      expect((await at({ sectionId: r.sections.A, kind: "roof_area", value: "9999999999", method: "sloped_area_on_roof" })).status).toBe(201);
      const s = (await post(`/api/structures/${r.structures.h}/sections`, { name: "B" })).body;
      for (const [path, body] of [
        [`/api/sections/${s.id}`, { name: "x", revision: 2147483648 }],
        [`/api/structures/${r.structures.h}`, { name: "x", revision: 2147483648 }],
        [`/api/sections/${s.id}`, { name: "x", revision: Number.MAX_SAFE_INTEGER }],
      ] as const) {
        const res = await w.request(w.ownerA, "PATCH", path, body);
        expect(res.status, path).toBe(400);
        expect(res.body.message).toContain("revision");
      }
    });

    it("refuses a pitch label or source sent without a pitch, and fields a create does not take (F16)", async () => {
      for (const extra of [{ pitchLabel: "measured", pitchSource: "gauge" }, { pitchSource: "gauge" }, { pitchHighInclusive: false }]) {
        const res = await post(`/api/structures/${house.id}/sections`, { name: "No pitch", ...extra });
        expect(res.status, JSON.stringify(extra)).toBe(400);
        expect(res.body.message).toMatch(/pitch/);
      }
      for (const extra of [{ eaveOverhangIn: "12" }, { eaveOverhangIn: "99999" }, { excluded: true, exclusionReason: "x" }, { exclusionReason: "x" }]) {
        const res = await post(`/api/structures/${house.id}/sections`, { name: "Extra", pitch: "6.00", ...extra });
        expect(res.status, JSON.stringify(extra)).toBe(400);
        expect(res.body.message).toMatch(/edit/);
      }
      // As before: no pitch at all is an unknown pitch, and the edit route sets the rest.
      const ok = await post(`/api/structures/${house.id}/sections`, { name: "Unknown pitch" });
      expect(ok.status).toBe(201);
      expect(ok.body).toMatchObject({ pitch: null, pitchLabel: null, pitchSource: null });
      const edited = await w.request(w.ownerA, "PATCH", `/api/sections/${ok.body.id}`, { eaveOverhangIn: "12", revision: ok.body.revision });
      expect(edited.body).toMatchObject({ eaveOverhangIn: "12.0" });
    });

    it("returns the row a key made when the create is retried after someone edited it (F17)", async () => {
      const key = `structure-${randomUUID()}`;
      const body = { name: "Pole barn", kind: "other", key };
      const a = await post(`/api/properties/${propertyId}/structures`, body);
      expect(a.status).toBe(201);
      expect((await w.request(w.ownerA, "PATCH", `/api/structures/${a.body.id}`, { name: "Pole barn, north", revision: a.body.revision })).status).toBe(200);
      const retry = await post(`/api/properties/${propertyId}/structures`, body);
      expect(retry.status).toBe(200);
      expect(retry.body).toMatchObject({ id: a.body.id, name: "Pole barn, north" });
      // On another property the key is still refused.
      const other = await newProject(w, w.ownerA, "1630 Retry Ave");
      expect((await post(`/api/properties/${other.propertyId}/structures`, body)).status).toBe(409);

      const sk = `section-${randomUUID()}`;
      const sbody = { name: "Barn roof", pitch: "4.00", key: sk };
      const s1 = await post(`/api/structures/${a.body.id}/sections`, sbody);
      expect(s1.status).toBe(201);
      expect((await w.request(w.ownerA, "PATCH", `/api/sections/${s1.body.id}`, { layers: 2, revision: s1.body.revision })).status).toBe(200);
      const s2 = await post(`/api/structures/${a.body.id}/sections`, sbody);
      expect(s2.status).toBe(200);
      expect(s2.body).toMatchObject({ id: s1.body.id, layers: 2 });
      expect((await post(`/api/structures/${house.id}/sections`, sbody)).status).toBe(409);

      const pk = `product-${randomUUID()}`;
      const pbody = { recipeLine: "hip_ridge", packageUnit: "bundle", name: "Synthetic ridge cap", key: pk };
      const p1 = await post("/api/pricebook/products", pbody);
      expect(p1.status).toBe(201);
      expect((await w.request(w.ownerA, "PATCH", `/api/pricebook/products/${p1.body.id}`, { name: "Synthetic ridge cap, renamed", revision: p1.body.revision })).status).toBe(200);
      const p2 = await post("/api/pricebook/products", pbody);
      expect(p2.status).toBe(200);
      expect(p2.body).toMatchObject({ id: p1.body.id, name: "Synthetic ridge cap, renamed" });
    });

    it("gives every concurrent retry of a measurement key its own row back, never a 409 (F30, invariant 4)", async () => {
      // Twenty retries at once, over several rounds: a request that misses the key on its first read and then finds
      // the row another retry just committed must replay it, both for a first row and for a correction.
      const burst = async (body: Record<string, unknown>, label: string) => {
        const rs = await Promise.all(Array.from({ length: 20 }, () => measure(body)));
        expect(rs.map((r) => r.status).sort(), label).toEqual([...Array<number>(19).fill(200), 201]);
        expect(new Set(rs.map((r) => r.body.measurement.id)).size, label).toBe(1);
        return rs.find((r) => r.status === 201)!.body.measurement.id as string;
      };
      for (let round = 0; round < 5; round++) {
        const s = (await post(`/api/structures/${house.id}/sections`, { name: `Race ${round}`, pitch: "6.00" })).body;
        const base = { sectionId: s.id, kind: "roof_area", method: "sloped_area_on_roof", source: "synthetic tape" };
        const root = await burst({ ...base, value: "1200", key: `race-${randomUUID()}` }, `first row, round ${round}`);
        await burst({ ...base, value: "1210", supersedes: root, reason: "re-taped", key: `race-fix-${randomUUID()}` }, `correction, round ${round}`);
        const { rows } = await w.pool.query("select count(*)::int as n from measurement where section_id = $1", [s.id]);
        expect(rows[0].n, `round ${round}`).toBe(2);
      }
    });
  });
});
