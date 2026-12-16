import { readFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, type BuiltRoof, createWorld, hasDatabase, type World } from "./helpers";
import { oneSection, syntheticFull } from "./quote-helpers";

// Gates 3, measuring: the stops that became warnings with an Acknowledge (docs/spec/acknowledge.md). Each: without the fingerprint a 409
// acknowledge_required with the warning key and nothing written; with it the action goes through, a warning_ack row exists and the job's
// History lists "Warning acknowledged". Every value is synthetic.
const NO_REASON = "No reason given (warning acknowledged).";
const MEDIA = "application/vnd.rooftec-studio+json";
const V1 = readFileSync(new URL("../../fixtures/studio/synthetic-v1.rooftec.json", import.meta.url), "utf8");
const V1_CHANGED = JSON.stringify({ ...JSON.parse(V1), measured: { ...JSON.parse(V1).measured, areaSqft: 2500, eaveFt: 130 } });

describe.skipIf(!hasDatabase)("Gates 3: measuring warnings", () => {
  let w: World;
  const prints = (r: { body: { warnings: { fingerprint: string }[] } }) => r.body.warnings.map((x) => x.fingerprint);
  const post = (path: string, body: unknown) => w.request(w.ownerA, "POST", path, body);
  const count = async (table: string, projectId: string) => (await w.pool.query(`select count(*)::int as n from ${table} where project_id = $1`, [projectId])).rows[0].n as number;
  const acks = async (projectId: string, key: string) => (await w.pool.query("select * from warning_ack where project_id = $1 and warning_key = $2", [projectId, key])).rows;
  const inHistory = async (projectId: string) => {
    const r = await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`);
    expect(r.status).toBe(200);
    return r.body.history.filter((h: { record: string }) => h.record.startsWith("Warning acknowledged")).length as number;
  };
  const house = (name: string) => buildRoof(w, w.ownerA, name, { structures: [{ id: "h", name: "House", kind: "house" }], sections: [{ ...oneSection("1", "6").sections[0]!, roofSqFt: undefined }, { ...oneSection("1", "6").sections[0]!, id: "B", name: "B garage", roofSqFt: undefined }] });

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("g3m") });
  }, 240_000);
  afterAll(async () => w?.close());

  describe("a correction or retraction without a reason", () => {
    let job: BuiltRoof;
    beforeAll(async () => {
      job = await buildRoof(w, w.ownerA, "70 Warn Ave", oneSection("1200", "6"));
    });
    const head = async () => (await w.pool.query("select id, value::text as value from measurement where project_id = $1 and kind = 'roof_area' and not exists (select 1 from measurement n where n.supersedes_id = measurement.id)", [job.projectId])).rows[0];
    const fix = (supersedes: string, extra: Record<string, unknown> = {}) =>
      ({ sectionId: job.sections.A, kind: "roof_area", value: "1250", method: "sloped_area_on_roof", source: "synthetic tape", supersedes, ...extra });

    it("warns, writes nothing, and with the fingerprint stores the plain 'no reason' text", async () => {
      const before = await head();
      const total = await count("measurement", job.projectId);
      const r = await post(`/api/projects/${job.projectId}/measurements`, fix(before.id));
      expect([r.status, r.body.error, r.body.warnings[0].key]).toEqual([409, "acknowledge_required", "measurement.correction_without_reason"]);
      expect(await count("measurement", job.projectId)).toBe(total);
      const ok = await post(`/api/projects/${job.projectId}/measurements`, fix(before.id, { acknowledge: prints(r) }));
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.measurement.reason).toBe(NO_REASON);
      expect((await acks(job.projectId, "measurement.correction_without_reason")).length).toBe(1);
      expect(await inHistory(job.projectId)).toBeGreaterThan(0);
    });

    it("a retraction without a reason warns too, and the batch asks once for all its corrections", async () => {
      const cur = await head();
      const r = await post(`/api/projects/${job.projectId}/measurements`, fix(cur.id, { retract: true, value: undefined }));
      expect(r.status).toBe(409);
      expect(r.body.warnings[0].key).toBe("measurement.correction_without_reason");
      const ok = await post(`/api/projects/${job.projectId}/measurements`, fix(cur.id, { retract: true, value: undefined, acknowledge: prints(r) }));
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.measurement).toMatchObject({ retracted: true, reason: NO_REASON });

      const headOf = async (kind: string) => (await w.pool.query("select m.id from measurement m where m.project_id = $1 and m.kind = $2 and not exists (select 1 from measurement n where n.supersedes_id = m.id)", [job.projectId, kind])).rows[0].id as string;
      const ids = [await headOf("eave"), await headOf("ridge")];
      const corr = { structureId: job.structures.h, items: [{ kind: "eave", edge: { feet: "110", inches: "0" }, method: "tape", source: "synthetic", supersedes: ids[0] }, { kind: "ridge", edge: { feet: "45", inches: "0" }, method: "tape", source: "synthetic", supersedes: ids[1] }] };
      const total = await count("measurement", job.projectId);
      const refused = await post(`/api/projects/${job.projectId}/measurements/batch`, corr);
      expect([refused.status, refused.body.warnings.length]).toEqual([409, 1]);
      expect(await count("measurement", job.projectId)).toBe(total);
      const done = await post(`/api/projects/${job.projectId}/measurements/batch`, { ...corr, acknowledge: prints(refused) });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(done.body.measurements.map((m: { reason: string }) => m.reason)).toEqual([NO_REASON, NO_REASON]);
    });
  });

  describe("studio import", () => {
    const base = (p: BuiltRoof) => `/api/projects/${p.projectId}/studio-imports`;
    const save = async (p: BuiltRoof, text: string) => (await w.send(w.ownerA, "POST", base(p), Buffer.from(text), { "content-type": MEDIA })).body.set;
    const confirm = (p: BuiltRoof, set: { id: string }, body: Record<string, unknown>) => post(`${base(p)}/${set.id}/confirm`, { structureId: p.structures.h, sectionId: p.sections.A, ...body });
    const roofLine = (set: { lines: { id: string; kind: string }[] }) => set.lines.find((l) => l.kind === "roof_area")!.id;
    const heads = async (p: BuiltRoof) => (await w.pool.query(
      `select m.id, m.value::text as value, m.reason, m.section_id from measurement m where m.property_id = $1 and m.kind = 'roof_area'
          and not exists (select 1 from measurement n where n.supersedes_id = m.id) order by m.value`, [p.propertyId])).rows;

    it("confirming over a measured value warns with the value, and Acknowledge replaces it with the plain 'no reason' text", async () => {
      const job = await house("71 Warn Ave");
      const one = await save(job, V1);
      const two = await save(job, V1_CHANGED);
      expect((await confirm(job, one, { lineIds: [roofLine(one)] })).status).toBe(200);
      const [before] = await heads(job);
      const r = await confirm(job, two, { lineIds: [roofLine(two)] });
      expect([r.status, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, ["studio.already_measured"]]);
      expect(r.body.warnings[0].text).toContain(Number(before.value).toString());
      expect((await heads(job))[0].id).toBe(before.id);
      const ok = await confirm(job, two, { lineIds: [roofLine(two)], acknowledge: prints(r) });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const [after] = await heads(job);
      expect(Number(after.value)).toBe(2500);
      expect(after.reason).toBe(NO_REASON);
      expect((await acks(job.projectId, "studio.already_measured")).length).toBe(1);
      expect(await inHistory(job.projectId)).toBeGreaterThan(0);
    });

    it("replace without a reason warns; Acknowledge stores the plain 'no reason' text", async () => {
      const job = await house("72 Warn Ave");
      const one = await save(job, V1);
      const two = await save(job, V1_CHANGED);
      await confirm(job, one, { lineIds: [roofLine(one)] });
      const r = await confirm(job, two, { lineIds: [roofLine(two)], replace: true });
      expect([r.status, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, ["studio.replace_without_reason"]]);
      const ok = await confirm(job, two, { lineIds: [roofLine(two)], replace: true, acknowledge: prints(r) });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect((await heads(job))[0].reason).toBe(NO_REASON);
      expect((await acks(job.projectId, "studio.replace_without_reason")).length).toBe(1);
    });

    it("a roof area beside another section's warns in plain words, and Acknowledge keeps both sections", async () => {
      const job = await house("73 Warn Ave");
      const one = await save(job, V1);
      const two = await save(job, V1_CHANGED);
      expect((await confirm(job, one, { lineIds: [roofLine(one)] })).status).toBe(200);
      const r = await confirm(job, two, { lineIds: [roofLine(two)], sectionId: job.sections.B });
      expect([r.status, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, ["studio.would_double_count"]]);
      expect(r.body.warnings[0].text).toMatch(/counts both sections/);
      expect(await heads(job)).toHaveLength(1);
      const ok = await confirm(job, two, { lineIds: [roofLine(two)], sectionId: job.sections.B, acknowledge: prints(r) });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect((await heads(job)).map((h) => Number(h.value))).toEqual([2413, 2500]);
      expect((await acks(job.projectId, "studio.would_double_count")).length).toBe(1);
      // Every reader shows both sections: the Measure table lists each section's area, none dropped.
      const view = await w.request(w.ownerA, "GET", `/api/projects/${job.projectId}/measurements`);
      expect(view.status).toBe(200);
      const areas = view.body.structures.flatMap((s: any) => s.sections.map((x: any) => x.roofArea.current.value?.value));
      expect(areas.sort()).toEqual(["2413", "2500"]);
      // The draft quote counts both sections and says so with its own, non-blocking warning.
      const q = await w.request(w.ownerA, "GET", `/api/projects/${job.projectId}/draft-quote`);
      expect(q.status, JSON.stringify(q.body).slice(0, 300)).toBe(200);
      expect(q.body.warnings.some((x: { code: string; sectionId?: string }) => x.code === "whole-roof-may-double-count")).toBe(true);
      // Both sections are priced: 24.13 and 25.00 squares, none dropped.
      expect(q.body.sections.map((x: { area: { squares: { value: string } } }) => x.area.squares.value)).toEqual(["24.13", "25.00"]);
    });
  });

  describe("a hidden condition without a photo", () => {
    it("warns, writes nothing, and with the fingerprint is recorded with no photo (the database lets it through)", async () => {
      const job = await buildRoof(w, w.ownerA, "74 Warn Ave", oneSection("1500", "6"));
      const path = `/api/projects/${job.projectId}/inspection/hidden-condition`;
      const r = await post(path, { what: "soft_decking", sectionId: null });
      expect([r.status, r.body.error, r.body.warnings[0].key]).toEqual([409, "acknowledge_required", "inspection.hidden_condition_without_photo"]);
      expect(await count("hidden_condition", job.projectId)).toBe(0);
      const ok = await post(path, { what: "soft_decking", sectionId: null, photoIds: [], acknowledge: prints(r) });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.hiddenCondition.current.value.photos).toEqual([]);
      expect(await count("hidden_condition", job.projectId)).toBe(1);
      expect((await acks(job.projectId, "inspection.hidden_condition_without_photo")).length).toBe(1);
      expect(await inHistory(job.projectId)).toBeGreaterThan(0);
    });

    it("a second photoless report with the same description in the same section asks again and gets its own warning_ack row", async () => {
      const job = await buildRoof(w, w.ownerA, "75 Warn Ave", oneSection("1500", "6"));
      const path = `/api/projects/${job.projectId}/inspection/hidden-condition`;
      const first = { what: "soft_decking", sectionId: job.sections.A, note: "first look" };
      const r1 = await post(path, first);
      expect([r1.status, r1.body.error]).toEqual([409, "acknowledge_required"]);
      const ok1 = await post(path, { ...first, acknowledge: prints(r1) });
      expect(ok1.status, JSON.stringify(ok1.body)).toBe(201);
      const firstId = ok1.body.hiddenCondition.current.value.id;
      expect(firstId).toBeTruthy();
      // The same description and section, a different report (it changes the first): one Acknowledge never covers it.
      const second = { what: "soft_decking", sectionId: job.sections.A, note: "second look", supersedesId: firstId };
      const r2 = await post(path, second);
      expect([r2.status, r2.body.error, r2.body.warnings[0].key]).toEqual([409, "acknowledge_required", "inspection.hidden_condition_without_photo"]);
      expect(prints(r2)).not.toEqual(prints(r1));
      expect(await count("hidden_condition", job.projectId)).toBe(1);
      expect((await post(path, { ...second, acknowledge: prints(r2) })).status).toBe(201);
      expect((await acks(job.projectId, "inspection.hidden_condition_without_photo")).length).toBe(2);
      // Over the same current report, a different note is a different report: its own fingerprint (the values carry what the report says).
      const cur = (await w.pool.query("select id from hidden_condition h where project_id = $1 and not exists (select 1 from hidden_condition n where n.supersedes_id = h.id)", [job.projectId])).rows[0].id;
      const r3a = await post(path, { ...second, supersedesId: cur, note: "third look" });
      const r3b = await post(path, { ...second, supersedesId: cur, note: "another note" });
      expect([r3a.status, r3b.status]).toEqual([409, 409]);
      expect(prints(r3a)).not.toEqual(prints(r3b));
    });
  });
});
