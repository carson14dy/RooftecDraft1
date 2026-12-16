import { createHash, randomBytes, randomUUID } from "node:crypto";

import { JOB_NOT_ASSIGNED } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, type BuiltRoof, createWorld, hasDatabase, keysOf, type Member, type World } from "./helpers";
import { accept, addPrices, approved, CASH, ODD_PRICES, oneSection, prepared, syntheticFull } from "./quote-helpers";

// A30 (docs/briefs/a30-measure-engine.md): the Measure tab through the API. Checklist answers and findings (Owner/Admin, Sales, the Project
// manager; history kept), the General contractor's read without any customer amount and his writes by assignment, hidden conditions with their
// photos, order waste, the takeoff that carries a price only for a role that may read it, and, once a quote version is accepted, the lock on answers and findings (a measurement is re-measured for a change order; the version's pins are its lock).
// Every value is synthetic. Jaran is the company's only General contractor, so the "count" rule opens every job to him and the "assigned" rule
// is what the photo link and the hidden condition meet.
describe.skipIf(!hasDatabase)("A30: the inspection API", () => {
  let w: World;
  let jaran: Member;
  let eli: Member;
  let allen: Member;
  let sales: Member;
  let job: BuiltRoof; // the main job: sold by Sales (w.estimatorA)
  let jaransJob: BuiltRoof;
  let draftJob: BuiltRoof;
  let lockedJob: BuiltRoof;

  const get = (m: Member | null, path: string) => w.request(m, "GET", path);
  const post = (m: Member | null, path: string, body?: unknown) => w.request(m, "POST", path, body);
  const insp = (p: BuiltRoof, tail: string) => `/api/projects/${p.projectId}/inspection${tail}`;
  const jpeg = () => {
    const b = randomBytes(600);
    b.set([0xff, 0xd8, 0xff, 0xe0], 0);
    b.set([0xff, 0xd9], 598);
    return b;
  };
  /** A photo record on a job (the Owner makes it; the link is what the tests exercise). */
  const photoOn = async (p: BuiltRoof): Promise<string> => {
    const bytes = jpeg();
    const meta = { id: randomUUID(), projectId: p.projectId, stage: "inspection", capturedAt: new Date(Date.now() - 60_000).toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
    const r = await post(w.ownerA, "/api/photos", meta);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return meta.id;
  };
  const answer = (m: Member, p: BuiltRoof, body: Record<string, unknown>) => post(m, insp(p, "/answers"), body);
  const finding = (m: Member, p: BuiltRoof, body: Record<string, unknown>) => post(m, insp(p, "/findings"), body);
  const hidden = (m: Member, p: BuiltRoof, body: Record<string, unknown>) => post(m, insp(p, "/hidden-condition"), { what: "soft_decking", sectionId: null, ...body });
  const link = (m: Member, p: BuiltRoof, photoId: string, target: Record<string, unknown>) => post(m, insp(p, "/photos"), { photoId, target });
  const waste = (m: Member, p: BuiltRoof, body: Record<string, unknown> = { percent: "12.5", reason: "synthetic: cut-up roof" }) => post(m, insp(p, "/waste"), body);
  const view = async (m: Member, p: BuiltRoof) => {
    const r = await get(m, insp(p, ""));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a30") });
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    sales = w.estimatorA;
    await addPrices(w, w.ownerA, ODD_PRICES);
    job = await buildRoof(w, sales, "30 Inspect Ave", oneSection("2000", "6"));
    jaransJob = await buildRoof(w, sales, "31 Jaran Ave", oneSection("1500", "6"));
    lockedJob = await buildRoof(w, sales, "33 Locked Ave", oneSection("1800", "6"));
    // A section with a draft area only: no measured area.
    draftJob = await buildRoof(w, sales, "32 Draft Ave", { structures: oneSection("1", "6").structures, sections: [{ ...oneSection("1", "6").sections[0]!, roofSqFt: undefined }] });
    await w.pool.query(
      "insert into section_draft_value (company_id, section_id, kind, value, label, source, produced_at) values ($1, $2, 'roof_area', 1300, 'draft', 'synthetic lidar draft', now())",
      [w.companyA, draftJob.sections.A],
    );
  }, 240_000);
  afterAll(async () => w?.close());

  describe("the checklist and findings", () => {
    it("lets Owner/Admin and Sales answer, keeps the old answer when one is changed, and reads a line never answered as unknown", async () => {
      const first = await answer(sales, job, { line: "layers", answer: "issue", note: "Two layers on the south slope." });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      expect((await answer(w.ownerA, job, { line: "decking", answer: "ok" })).status).toBe(201);
      // A second answer for the same line without naming the current one is refused, and so is a stale one.
      const again = await answer(sales, job, { line: "layers", answer: "ok" });
      expect(again.status).toBe(409);
      expect(again.body.headId).toBe(first.body.answer.id);
      const changed = await answer(w.ownerA, job, { line: "layers", answer: "ok", note: "Re-checked: one layer.", supersedesId: first.body.answer.id });
      expect(changed.status, JSON.stringify(changed.body)).toBe(201);
      expect((await answer(sales, job, { line: "layers", answer: "issue", supersedesId: first.body.answer.id })).status).toBe(409);
      expect((await answer(sales, job, { line: "roof", answer: "ok" })).status).toBe(400);

      const v = await view(w.ownerA, job);
      expect(v.checklist.map((l: { line: string }) => l.line)).toEqual(["layers", "decking", "ventilation", "flashing", "gutters", "access"]);
      const layers = v.checklist[0];
      expect(layers.answer).toMatchObject({ known: true, value: { answer: "ok", note: "Re-checked: one layer." } });
      expect(layers.history.map((h: { answer: string }) => h.answer)).toEqual(["issue", "ok"]);
      expect(layers.history[0].id).toBe(first.body.answer.id);
      expect(v.checklist[4].answer).toEqual({ known: false, reason: "not answered" });
    });

    it("lets the Project manager answer and keeps a finding's corrections and its retraction", async () => {
      expect((await answer(allen, job, { line: "access", answer: "not_inspected" })).status).toBe(201);
      const f1 = await finding(sales, job, { kind: "pre_existing_damage", note: "Cracked flashing at the chimney." });
      expect(f1.status, JSON.stringify(f1.body)).toBe(201);
      const f2 = await finding(w.ownerA, job, { kind: "pre_existing_damage", note: "Cracked flashing and a stained soffit.", supersedesId: f1.body.finding.id });
      expect(f2.status).toBe(201);
      const stale = await finding(sales, job, { kind: "pre_existing_damage", note: "Late.", supersedesId: f1.body.finding.id });
      expect(stale.status).toBe(409);
      const other = await finding(sales, job, { kind: "access_limitation", note: "Locked gate on the east side." });
      expect(other.status).toBe(201);
      const gone = await finding(w.ownerA, job, { kind: "access_limitation", note: "Gate opened.", retracted: true, supersedesId: other.body.finding.id });
      expect(gone.status).toBe(201);
      expect((await finding(w.ownerA, job, { kind: "access_limitation", note: "x", retracted: true })).status).toBe(400);

      const v = await view(w.ownerA, job);
      expect(v.findings).toHaveLength(1);
      expect(v.findings[0].current.note).toBe("Cracked flashing and a stained soffit.");
      expect(v.findings[0].history.map((h: { note: string }) => h.note)).toEqual(["Cracked flashing at the chimney.", "Cracked flashing and a stained soffit."]);
      expect(v.withdrawnFindings).toHaveLength(1);
      expect(v.withdrawnFindings[0].history).toHaveLength(2);
    });

    it("a finding retried with the same key is one row", async () => {
      // A retry with the same key answers with the stored finding and adds no row; the same key with other content is refused.
      const key = `finding-${randomUUID()}`;
      const keyed = { kind: "pre_existing_damage", note: "Sagging ridge, synthetic.", key };
      const k1 = await finding(w.ownerA, draftJob, keyed);
      expect(k1.status, JSON.stringify(k1.body)).toBe(201);
      const k2 = await finding(w.ownerA, draftJob, keyed);
      expect(k2.status).toBe(200);
      expect(k2.body.finding).toEqual(k1.body.finding);
      expect((await w.pool.query("select count(*)::int as n from inspection_finding where project_id = $1 and idempotency_key = $2", [draftJob.projectId, key])).rows[0].n).toBe(1);
      const k3 = await finding(w.ownerA, draftJob, { ...keyed, note: "Something else." });
      expect(k3.status).toBe(409);
      expect(k3.body.error).toBe("key_reused");
    });

    it("refuses answers and findings from the General contractor and Crew, and hidden conditions from Sales, the Project manager and Crew", async () => {
      for (const m of [jaran, w.crewA]) {
        expect((await answer(m, job, { line: "gutters", answer: "ok" })).status, m.email).toBe(403);
        expect((await finding(m, job, { kind: "access_limitation", note: "x" })).status, m.email).toBe(403);
      }
      const photo = await photoOn(job);
      for (const m of [sales, allen, w.crewA]) expect((await hidden(m, job, { photoIds: [photo] })).status, m.email).toBe(403);
      expect((await waste(sales, job)).status).toBe(403);
      expect((await waste(allen, job)).status).toBe(403);
      expect((await waste(w.crewA, job)).status).toBe(403);
      expect((await get(w.crewA, insp(job, ""))).status).toBe(403);
    });

    it("answers 409 key_reused, never another job's row, when a key used on one job is sent to another", async () => {
      const fKey = `finding-${randomUUID()}`;
      const first = await finding(w.ownerA, draftJob, { kind: "access_limitation", note: "Low branch over the drive, synthetic.", key: fKey });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const crossed = await finding(w.ownerA, jaransJob, { kind: "access_limitation", note: "Low branch over the drive, synthetic.", key: fKey });
      expect(crossed.status, JSON.stringify(crossed.body)).toBe(409);
      expect(crossed.body.error).toBe("key_reused");
      expect((await w.pool.query("select count(*)::int as n from inspection_finding where idempotency_key = $1", [fKey])).rows[0].n).toBe(1);

      const wKey = `waste-${randomUUID()}`;
      const body = { percent: "11", reason: "synthetic: key reuse", key: wKey };
      expect((await waste(w.ownerA, lockedJob, body)).status).toBe(201);
      const wasteCrossed = await waste(w.ownerA, jaransJob, body);
      expect(wasteCrossed.status, JSON.stringify(wasteCrossed.body)).toBe(409);
      expect(wasteCrossed.body.error).toBe("key_reused");
      expect((await w.pool.query("select count(*)::int as n from project_waste where idempotency_key = $1", [wKey])).rows[0].n).toBe(1);
    });

    it("honours a Full on Measure the Owner stores for the General contractor: the store claims nothing the database refuses", async () => {
      const store = (level: string) => post(w.ownerA, "/api/permissions/roles", { role: "general_contractor", area: "measure", level });
      expect((await store("full")).status).toBe(201);
      try {
        const a = await answer(jaran, jaransJob, { line: "flashing", answer: "issue", note: "Synthetic: lifted step flashing." });
        expect(a.status, JSON.stringify(a.body)).toBe(201);
        const f = await finding(jaran, jaransJob, { kind: "pre_existing_damage", note: "Synthetic: cracked vent boot." });
        expect(f.status, JSON.stringify(f.body)).toBe(201);
      } finally {
        expect((await store("read")).status).toBe(201);
      }
      expect((await answer(jaran, jaransJob, { line: "gutters", answer: "ok" })).status).toBe(403); // back to his default
    });
  });

  describe("the General contractor reads Measure and changes none of it", () => {
    it("reads measurements and the inspection with no customer price anywhere, and a material price where his role sees supplier prices", async () => {
      expect((await get(jaran, `/api/projects/${job.projectId}/measurements`)).status).toBe(200);
      const r = await get(jaran, insp(job, ""));
      expect(r.status).toBe(200);
      const keys = keysOf(r.body);
      expect([...keys].filter((k) => /customer/i.test(k))).toEqual([]);
      expect(keys.has("customerPrice")).toBe(false);
      expect(JSON.stringify(r.body)).not.toMatch(/amountsWithheld/);
      // The takeoff's lines stay (quantities, area), and his material prices are there (plan row :283).
      expect(r.body.takeoff.lines).toHaveLength(1);
      expect(r.body.takeoff.lines[0].area.squares).toMatchObject({ known: true });
      expect("total" in r.body.takeoff).toBe(false);
      expect(r.body.takeoff.materials.find((m: { key: string }) => m.key === "shingles").price.unitPrice).toBeTruthy();
    });

    it("refuses his measurement write", async () => {
      const r = await post(jaran, `/api/projects/${job.projectId}/measurements`, { sectionId: job.sections.A, kind: "roof_area", value: "2100", method: "typed_report_total", source: "synthetic", supersedes: randomUUID(), reason: "x" });
      expect(r.status).toBe(403);
    });

    it("writes the order waste on a job with one General contractor (the count rule), and refuses a bad percent", async () => {
      const ok = await waste(jaran, jaransJob, { percent: "10", reason: "synthetic: simple gable" });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.waste.percent).toBe("10.00");
      for (const percent of ["101", "-1", "abc", "", "1.234"]) expect((await waste(jaran, jaransJob, { percent, reason: "synthetic" })).status, percent).toBe(400);
      expect((await waste(jaran, jaransJob, { percent: "10", reason: " " })).status).toBe(400);
    });

    it("refuses his photo link and hidden condition on a job not assigned to him, and takes both once the Owner assigns it", async () => {
      const photo = await photoOn(jaransJob);
      const refused = await link(jaran, jaransJob, photo, { line: "decking" });
      expect(refused.status).toBe(403);
      expect(refused.body.message).toBe(JOB_NOT_ASSIGNED);
      const refusedHidden = await hidden(jaran, jaransJob, { photoIds: [photo] });
      expect(refusedHidden.status).toBe(403);
      expect(refusedHidden.body.message).toBe(JOB_NOT_ASSIGNED);
      expect((await get(jaran, insp(jaransJob, ""))).status).toBe(200); // he still reads it
      expect((await post(w.ownerA, `/api/projects/${jaransJob.projectId}/gc-assignment`, { membershipId: jaran.membershipId })).status).toBe(201);
      const linked = await link(jaran, jaransJob, photo, { line: "decking" });
      expect(linked.status, JSON.stringify(linked.body)).toBe(201);
      const reported = await hidden(jaran, jaransJob, { what: "extra_layer", sectionId: jaransJob.sections.A, sheets: 12, note: "A third layer under the second.", photoIds: [photo] });
      expect(reported.status, JSON.stringify(reported.body)).toBe(201);
      expect(reported.body.hiddenCondition.current.value).toMatchObject({ what: "extra_layer", sheets: 12, sectionId: jaransJob.sections.A });
      expect(reported.body.hiddenCondition.current.value.photos.map((p: { photoId: string }) => p.photoId)).toEqual([photo]);
    });
  });

  describe("the takeoff carries a price only for a role that may read it", () => {
    it("gives Owner/Admin the customer price and the material prices (positive control)", async () => {
      const v = await view(w.ownerA, job);
      expect(v.takeoff.lines[0].customerPrice.cash.known).toBe(true);
      expect(v.takeoff.total.customerPrice.cash.known).toBe(true);
      expect(v.takeoff.materials.find((m: { key: string }) => m.key === "shingles").price.unitPrice).toBeTruthy();
      // The measurements and the takeoff are one computation: the stored section is the line's section.
      expect(v.measure.structures[0].sections[0].id).toBe(v.takeoff.lines[0].id);
    });

    it("gives Sales the customer price on the job they sold and none on a job they did not, and no supplier price without the grant", async () => {
      const own = await view(sales, job);
      expect(own.takeoff.lines[0].customerPrice.cash.known).toBe(true);
      const other = await view(eli, job);
      expect(keysOf(other).has("customerPrice")).toBe(false);
      expect(other.takeoff.lines[0].area.squares.known).toBe(true);
      expect(keysOf(other).has("unitPrice")).toBe(false);
      expect(other.takeoff.materials.every((m: Record<string, unknown>) => !("price" in m) && !("extended" in m))).toBe(true);
    });

    it("gives a section with only a draft value an unknown line and never a price", async () => {
      const v = await view(w.ownerA, draftJob);
      const line = v.takeoff.lines[0];
      expect(line.area.squares.known).toBe(false);
      expect(line.draftBeside.draft).not.toBeNull();
      expect(line.customerPrice.cash.known).toBe(false);
      expect(line.customerPrice.insurance.known).toBe(false);
      expect(v.takeoff.total.customerPrice.cash.known).toBe(false);
      expect(v.takeoff.complete).toBe(false);
    });
  });

  describe("hidden conditions", () => {
    it("warns on a report without a photo, refuses a photo of another job, and one with a stale chain; a second report supersedes the first", async () => {
      const a = await photoOn(job);
      const b = await photoOn(job);
      const elsewhere = await photoOn(lockedJob);
      // No photo is a warning with an Acknowledge (gates 3), not a refusal; a malformed list and another job's photo are still refused.
      for (const photoIds of [undefined, []]) {
        const r = await hidden(w.ownerA, job, photoIds === undefined ? {} : { photoIds });
        expect([r.status, r.body.error, r.body.warnings[0].key], JSON.stringify(photoIds)).toEqual([409, "acknowledge_required", "inspection.hidden_condition_without_photo"]);
      }
      for (const photoIds of ["x", [randomUUID()]]) {
        const r = await hidden(w.ownerA, job, { photoIds });
        expect([400, 404], JSON.stringify(photoIds)).toContain(r.status);
      }
      expect((await hidden(w.ownerA, job, { photoIds: [elsewhere] })).status).toBe(404);
      expect((await hidden(w.ownerA, job, { what: "rotten", photoIds: [a] })).status).toBe(400);
      const none = await view(w.ownerA, job);
      expect(none.hiddenCondition.current).toEqual({ known: false, reason: "none reported" });

      const first = await hidden(w.ownerA, job, { what: "soft_decking", sheets: 3, photoIds: [a] });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const firstId = first.body.hiddenCondition.current.value.id;
      const repeat = await hidden(w.ownerA, job, { what: "extra_layer", photoIds: [b] });
      expect(repeat.status).toBe(409);
      expect(repeat.body.headId).toBe(firstId);
      const second = await hidden(w.ownerA, job, { what: "extra_layer", sheets: 5, note: "Another layer.", photoIds: [b], supersedesId: firstId });
      expect(second.status, JSON.stringify(second.body)).toBe(201);

      const v = await view(w.ownerA, job);
      expect(v.hiddenCondition.current.value).toMatchObject({ what: "extra_layer", sheets: 5, supersedesId: firstId });
      expect(v.hiddenCondition.history.map((h: { what: string }) => h.what)).toEqual(["soft_decking", "extra_layer"]);
      expect(v.hiddenCondition.history[0].photos.map((p: { photoId: string }) => p.photoId)).toEqual([a]);
      expect(v.hiddenCondition.history[1].photos[0]).toMatchObject({ photoId: b, stage: "inspection", state: "pending" });
      // No price and no change order: the record carries no amount key at all.
      expect([...keysOf(v.hiddenCondition)].filter((k) => /price|amount|cents|total/i.test(k))).toEqual([]);
    });

    it("keeps the unknown sheet count unknown, never 0", async () => {
      const photo = await photoOn(draftJob);
      const r = await hidden(w.ownerA, draftJob, { what: "other", note: "Something odd.", photoIds: [photo] });
      expect(r.status).toBe(201);
      expect(r.body.hiddenCondition.current.value.sheets).toBeNull();
    });
  });

  describe("photo links", () => {
    it("links a photo of the job to a line, a finding or a hidden condition, and refuses a repeat, a double target, another job's photo and Crew", async () => {
      const photo = await photoOn(job);
      const f = (await view(w.ownerA, job)).findings[0].current.id;
      expect((await link(w.ownerA, job, photo, { line: "ventilation" })).status).toBe(201);
      expect((await link(w.ownerA, job, photo, { findingId: f })).status).toBe(201);
      expect((await link(w.ownerA, job, photo, { line: "ventilation" })).status).toBe(409);
      expect((await link(w.ownerA, job, photo, { line: "flashing", findingId: f })).status).toBe(400);
      expect((await link(w.ownerA, job, photo, {})).status).toBe(400);
      expect((await link(w.ownerA, job, photo, { line: "bogus" })).status).toBe(400);
      expect((await link(w.ownerA, job, await photoOn(lockedJob), { line: "gutters" })).status).toBe(404);
      expect((await link(w.crewA, job, photo, { line: "gutters" })).status).toBe(403);
      const v = await view(w.ownerA, job);
      expect(v.checklist.find((l: { line: string }) => l.line === "ventilation").photos.map((p: { photoId: string }) => p.photoId)).toEqual([photo]);
      expect(v.findings[0].photos.map((p: { photoId: string }) => p.photoId)).toEqual([photo]);
    });
  });

  describe("order waste", () => {
    it("is unknown until entered, then the latest entry is current and the earlier ones stay", async () => {
      expect((await view(w.ownerA, job)).waste.current).toEqual({ known: false, reason: "unknown: no waste entered for this job" });
      expect((await waste(w.ownerA, job, { percent: "12.5", reason: "synthetic: cut-up roof" })).status).toBe(201);
      expect((await waste(w.ownerA, job, { percent: 8, reason: "synthetic: simpler than it looked" })).status).toBe(201);
      const v = await view(w.ownerA, job);
      expect(v.waste.current.value).toMatchObject({ percent: "8.00", reason: "synthetic: simpler than it looked" });
      expect(v.waste.history.map((h: { percent: string }) => h.percent)).toEqual(["12.50", "8.00"]);
      expect((await waste(w.ownerA, job, { reason: "no percent" })).status).toBe(400);
    });

    it("a retry with the same key gives one row and the same answer; the same key with other content is refused", async () => {
      const key = `waste-${randomUUID()}`;
      const body = { percent: "9", reason: "synthetic: retry test", key };
      const first = await waste(w.ownerA, draftJob, body);
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const again = await waste(w.ownerA, draftJob, body);
      expect(again.status).toBe(200);
      expect(again.body.waste).toEqual(first.body.waste);
      expect(again.body.current).toEqual(first.body.current);
      expect((await w.pool.query("select count(*)::int as n from project_waste where project_id = $1 and idempotency_key = $2", [draftJob.projectId, key])).rows[0].n).toBe(1);
      const other = await waste(w.ownerA, draftJob, { ...body, percent: "10" });
      expect(other.status).toBe(409);
      expect(other.body.error).toBe("key_reused");
      expect((await w.pool.query("select count(*)::int as n from project_waste where project_id = $1", [draftJob.projectId])).rows[0].n).toBe(1);
      expect((await waste(w.ownerA, draftJob, { ...body, key: "short" })).status).toBe(400);
    });
  });

  describe("after a quote version is accepted", () => {
    it("takes a new measurement and keeps the pinned ones, refuses an answer and a finding with 409, and still takes a photo link, a hidden condition and waste", async () => {
      const p = lockedJob;
      const before = await answer(w.ownerA, p, { line: "layers", answer: "ok" });
      expect(before.status).toBe(201);
      const v = await prepared(w, sales, p.projectId, { pricing: CASH });
      await approved(w, w.ownerA, v.version.id);
      const acc = await accept(w, w.ownerA, v.version.id);
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);

      const propertyId = (await w.pool.query("select property_id from project where id = $1", [p.projectId])).rows[0].property_id;
      const pins = async () =>
        (await w.pool.query("select (select count(*) from measurement where property_id = $2)::int as measurements, snapshot_sha256, (select count(*) from estimate_version_measurement where version_id = $1)::int as pinned from estimate_version where id = $1", [v.version.id, propertyId])).rows[0];
      const pinned = await pins();
      expect(pinned.pinned).toBeGreaterThan(0);
      // The pin is the lock (2026-12-10): re-measuring after acceptance is allowed (FX07, a change order), the accepted version's pins never move.
      const detailBefore = await get(w.ownerA, `/api/quote-versions/${v.version.id}`);
      expect(detailBefore.status).toBe(200);
      const pinsBefore = detailBefore.body.pins;
      expect(pinsBefore.measurementIds.length).toBe(pinned.pinned);

      const head = (await w.pool.query<{ id: string }>(
        `select m.id from measurement m where m.property_id = $1 and m.section_id = $2 and m.kind = 'roof_area'
           and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`,
        [propertyId, p.sections.A],
      )).rows[0];
      expect(head, "a head roof_area measurement to correct").toBeTruthy();
      const m = await post(sales, `/api/projects/${p.projectId}/measurements`, { sectionId: p.sections.A, kind: "roof_area", value: "1900", method: "sloped_area_on_roof", source: "synthetic tape", supersedes: head!.id, reason: "synthetic: re-measured for a change order" });
      expect(m.status, JSON.stringify(m.body)).toBe(201);
      const newId = m.body.measurement.id as string;

      const a = await answer(w.ownerA, p, { line: "layers", answer: "issue", supersedesId: before.body.answer.id });
      expect(a.status).toBe(409);
      expect(a.body.error).toBe("locked_after_acceptance");
      expect((await answer(sales, p, { line: "access", answer: "ok" })).status).toBe(409);
      const f = await finding(w.ownerA, p, { kind: "pre_existing_damage", note: "Too late." });
      expect(f.status).toBe(409);
      expect(f.body.error).toBe("locked_after_acceptance");
      // What the work and the ordering still write.
      const photo = await photoOn(p);
      expect((await link(w.ownerA, p, photo, { line: "layers" })).status).toBe(201);
      expect((await hidden(w.ownerA, p, { what: "soft_decking", sheets: 2, photoIds: [photo] })).status).toBe(201);
      expect((await waste(w.ownerA, p)).status).toBe(201);
      expect((await waste(jaran, p, { percent: "9", reason: "synthetic: ordering" })).status).toBe(201);

      const after = await pins();
      expect(after.measurements).toBe(pinned.measurements + 1);
      const detailAfter = await get(w.ownerA, `/api/quote-versions/${v.version.id}`);
      expect(detailAfter.body.pins).toEqual(pinsBefore);
      expect(pinsBefore.measurementIds).not.toContain(newId);
      expect(detailAfter.body.hashes).toEqual(detailBefore.body.hashes);
      expect(after.snapshot_sha256).toBe(pinned.snapshot_sha256);
      expect(after.pinned).toBe(pinned.pinned);
      const read = await view(w.ownerA, p);
      expect(read.checklist[0].answer.value.answer).toBe("ok");
    });
  });
});
