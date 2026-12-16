import { createHash, randomBytes, randomUUID } from "node:crypto";

import { formatDollars } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { materialsTotal } from "../../server/inspection";
import { buildRoof, type BuiltRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { accept, addPrices, approved, CASH, ODD_PRICES, oneSection, prepared, syntheticFull } from "./quote-helpers";

// A30, the engine contract the Measure screen codes against (docs/briefs/a30-measure-screen.md, "Engine contract for the screen"): the lock card,
// the `may` flags (each equal to whether the matching write goes through), the materials total, the 409 details, a pitch's reason and the batch of
// edges and counts. Every value is synthetic.
describe.skipIf(!hasDatabase)("A30: the engine contract for the Measure screen", () => {
  let w: World;
  let sales: Member;
  let eli: Member;
  let allen: Member;
  let jaran: Member;
  let open: BuiltRoof; // sold by Sales
  let assignedJob: BuiltRoof; // Jaran's
  let lockedJob: BuiltRoof;
  let batchJob: BuiltRoof;
  let pitchJob: BuiltRoof;

  const get = (m: Member, path: string) => w.request(m, "GET", path);
  const post = (m: Member, path: string, body?: unknown) => w.request(m, "POST", path, body);
  const insp = (p: BuiltRoof, tail = "") => `/api/projects/${p.projectId}/inspection${tail}`;
  const view = async (m: Member, p: BuiltRoof) => {
    const r = await get(m, insp(p));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body;
  };
  const photoOn = async (p: BuiltRoof): Promise<string> => {
    const bytes = randomBytes(600);
    const meta = { id: randomUUID(), projectId: p.projectId, stage: "inspection", capturedAt: new Date(Date.now() - 60_000).toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
    expect((await post(w.ownerA, "/api/photos", meta)).status).toBe(201);
    return meta.id;
  };
  const structureOf = (p: BuiltRoof) => Object.values(p.structures)[0]!;
  /** The current row of a structure's edge or count chain (buildRoof records every kind at zero). */
  const headId = async (p: BuiltRoof, kind: string): Promise<string> =>
    (await w.pool.query<{ id: string }>(
      `select m.id from measurement m where m.property_id = $1 and m.structure_id = $2 and m.kind = $3 and m.section_id is null
         and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`,
      [p.propertyId, structureOf(p), kind],
    )).rows[0]!.id;
  const allowed = (status: number) => status !== 401 && status !== 403;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a30-contract") });
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran-contract@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli-contract@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen-contract@company-a.test");
    sales = w.estimatorA;
    await addPrices(w, w.ownerA, ODD_PRICES);
    open = await buildRoof(w, sales, "50 Contract Ave", oneSection("2000", "6"));
    assignedJob = await buildRoof(w, sales, "51 Contract Assigned Ave", oneSection("1500", "6"));
    lockedJob = await buildRoof(w, sales, "52 Contract Locked Ave", oneSection("1800", "6"));
    batchJob = await buildRoof(w, sales, "53 Contract Batch Ave", oneSection("1700", "6"));
    pitchJob = await buildRoof(w, sales, "54 Contract Pitch Ave", oneSection("1600", "6"));
    expect((await post(w.ownerA, `/api/projects/${assignedJob.projectId}/gc-assignment`, { membershipId: jaran.membershipId })).status).toBe(201);
  }, 300_000);
  afterAll(async () => w?.close());

  describe("may: each flag equals whether the matching write goes through", () => {
    const who = (): Array<[string, Member, BuiltRoof]> => [
      ["owner", w.ownerA, open],
      ["estimator on his own job", sales, open],
      ["estimator not on his own job", eli, open],
      ["project manager", allen, open],
      ["general contractor, job not assigned", jaran, open],
      ["general contractor, job assigned", jaran, assignedJob],
    ];
    const KINDS = ["eave", "rake", "hip", "ridge", "valley", "roof_vent"];
    const LINES = ["layers", "decking", "access", "flashing", "ventilation", "other"];

    it("agrees with the routes, role by role, on an open job", async () => {
      const seen: Record<string, unknown> = {};
      let i = 0;
      for (const [name, m, p] of who()) {
        i++;
        // A fresh job per attempt would be slow: each attempt names its own chain (kind, line) so a write that goes through does not collide.
        const may = (await view(m, p)).may as Record<string, boolean>;
        seen[name] = may;
        const kind = KINDS[i % KINDS.length]!;
        const body = kind === "roof_vent" ? { count: "2" } : { edge: { feet: "10", inches: "0" } };
        const edit = await post(m, `/api/projects/${p.projectId}/measurements`, { kind, method: kind === "roof_vent" ? "count" : "tape", structureId: structureOf(p), source: `synthetic ${name}`, supersedes: await headId(p, kind), reason: "synthetic: contract", ...body });
        expect(allowed(edit.status), `${name}: editMeasure ${edit.status} ${JSON.stringify(edit.body)}`).toBe(may.editMeasure);
        const rec = await post(m, insp(p, "/answers"), { line: LINES[i % LINES.length], answer: "ok" });
        expect(allowed(rec.status), `${name}: recordInspection ${rec.status} ${JSON.stringify(rec.body)}`).toBe(may.recordInspection);
        const link = await post(m, insp(p, "/photos"), { photoId: await photoOn(p), target: { line: "decking" } });
        expect(allowed(link.status), `${name}: linkPhoto ${link.status} ${JSON.stringify(link.body)}`).toBe(may.linkPhoto);
        const head = (await view(w.ownerA, p)).hiddenCondition.current;
        const hid = await post(m, insp(p, "/hidden-condition"), { what: "soft_decking", photoIds: [await photoOn(p)], ...(head.known ? { supersedesId: head.value.id } : {}) });
        expect(allowed(hid.status), `${name}: reportHidden ${hid.status} ${JSON.stringify(hid.body)}`).toBe(may.reportHidden);
        const waste = await post(m, insp(p, "/waste"), { percent: "10", reason: "synthetic: contract" });
        expect(allowed(waste.status), `${name}: setWaste ${waste.status} ${JSON.stringify(waste.body)}`).toBe(may.setWaste);
        // A write that is allowed went through (2xx), not merely past the authorization.
        for (const [flag, r] of [["editMeasure", edit], ["recordInspection", rec], ["linkPhoto", link], ["reportHidden", hid], ["setWaste", waste]] as const) {
          if (may[flag]) expect(r.status, `${name}: ${flag}`).toBeLessThan(300);
        }
      }
      // The matrix the screen draws from, so a change of rule shows here.
      expect(seen).toMatchObject({
        owner: { editMeasure: true, recordInspection: true, linkPhoto: true, reportHidden: true, setWaste: true },
        "estimator on his own job": { editMeasure: true, recordInspection: true, linkPhoto: true, reportHidden: false, setWaste: false },
        "general contractor, job not assigned": { editMeasure: false, recordInspection: false, linkPhoto: false, reportHidden: false, setWaste: true },
        "general contractor, job assigned": { editMeasure: false, recordInspection: false, linkPhoto: true, reportHidden: true, setWaste: true },
      });
    });

    it("turns editMeasure and recordInspection off on a locked job and keeps the other flags", async () => {
      const v = await prepared(w, sales, lockedJob.projectId, { pricing: CASH });
      await approved(w, w.ownerA, v.version.id);
      expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
      for (const m of [w.ownerA, sales, allen]) {
        const may = (await view(m, lockedJob)).may;
        expect(may.editMeasure).toBe(false);
        expect(may.recordInspection).toBe(false);
      }
      const may = (await view(w.ownerA, lockedJob)).may;
      expect(may).toMatchObject({ linkPhoto: true, reportHidden: true, setWaste: true });
      // The route still refuses the checklist (409), which is what recordInspection=false says.
      expect((await post(w.ownerA, insp(lockedJob, "/answers"), { line: "layers", answer: "ok" })).status).toBe(409);
    });
  });

  describe("locked", () => {
    it("is null while no version is accepted", async () => {
      expect((await view(w.ownerA, batchJob)).locked).toBeNull();
    });

    it("carries the accepted version's sections, prices and total, for a reader of the amounts only, and does not move when the roof is re-measured", async () => {
      const owner = await view(w.ownerA, lockedJob);
      const l = owner.locked;
      expect(l.versionNumber).toBe(1);
      expect(typeof l.acceptedAt).toBe("string");
      expect(l.sections).toHaveLength(1);
      expect(l.sections[0]).toMatchObject({ id: lockedJob.sections.A, structureId: structureOf(lockedJob), name: "A main", pitch: { known: true, value: "6.00/12" }, squares: { known: true, value: "18.00" }, method: "sloped_area_on_roof" });
      // Sample 4: the locked table says how each pinned area was measured (the pinned roof-area measurement's method).
      expect(l.sections[0].customerPrice.cash.known).toBe(true);
      const detail = await get(w.ownerA, `/api/quote-versions/${(await w.pool.query("select id from estimate_version where project_id = $1 and state = 'accepted'", [lockedJob.projectId])).rows[0].id}`);
      expect(l.total.customerPrice).toEqual(detail.body.version.total);
      // The pinned rows are the ones the card is drawn from.
      expect((await w.pool.query("select count(*)::int as n from estimate_version_measurement where version_id = $1", [detail.body.version.id])).rows[0].n).toBe(detail.body.pins.measurementIds.length);
      // Sales on his own job read the amounts; the General contractor does not: no key, not null.
      expect((await view(sales, lockedJob)).locked.total).toBeTruthy();
      const gc = (await view(jaran, lockedJob)).locked;
      expect(gc.sections[0]).not.toHaveProperty("customerPrice");
      expect(gc).not.toHaveProperty("total");
      expect(gc.sections[0].squares).toEqual(l.sections[0].squares);
      // A later re-measure (a change order) leaves the card as it was.
      const head = (await w.pool.query<{ id: string }>(
        `select m.id from measurement m where m.property_id = $1 and m.section_id = $2 and m.kind = 'roof_area'
           and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`,
        [lockedJob.propertyId, lockedJob.sections.A],
      )).rows[0]!;
      const re = await post(sales, `/api/projects/${lockedJob.projectId}/measurements`, { sectionId: lockedJob.sections.A, kind: "roof_area", value: "1500", method: "sloped_area_on_roof", source: "synthetic tape", supersedes: head.id, reason: "synthetic: re-measured" });
      expect(re.status, JSON.stringify(re.body)).toBe(201);
      expect((await view(w.ownerA, lockedJob)).locked).toEqual(l);
    });
  });

  describe("locked: how each pinned area was measured (sample 4)", () => {
    it("names the pinned roof area's method (a typed report total), and footprint for a section pinned by its plan area only", async () => {
      const spec = oneSection("1500", "6");
      spec.sections[0] = { ...spec.sections[0]!, roofLabel: "entered" };
      spec.sections.push({ id: "B", structureId: "h", name: "B plan", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "5", plan: { sqFt: "800" } });
      const job = await buildRoof(w, sales, "57 Contract Method Ave", spec);
      const v = await prepared(w, sales, job.projectId, { pricing: CASH });
      await approved(w, w.ownerA, v.version.id);
      expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
      const byName = Object.fromEntries(((await view(w.ownerA, job)).locked.sections as Array<{ name: string; method: string | null }>).map((s) => [s.name, s.method]));
      expect(byName).toEqual({ "A main": "typed_report_total", "B plan": "footprint" });
    });
  });

  describe("locked: a rate change after acceptance", () => {
    it("leaves the card's prices, squares, pitch and total as they were when a rate the pricing reads changes and a section is re-measured", async () => {
      const job = await buildRoof(w, sales, "56 Contract Rate Ave", oneSection("1900", "6"));
      const v = await prepared(w, sales, job.projectId, { pricing: CASH });
      await approved(w, w.ownerA, v.version.id);
      expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
      const l = (await view(w.ownerA, job)).locked;
      expect(l.sections[0].customerPrice.cash.known).toBe(true);
      const draft = async () => (await get(w.ownerA, `/api/projects/${job.projectId}/draft-quote`)).body.directRate.cash.baseKnownPart;
      const priceBefore = await draft();
      const set = await w.request(w.ownerA, "PUT", "/api/rates/PRC-1", { value: "999.00" });
      try {
        expect(set.status, JSON.stringify(set.body)).toBe(201);
        // The rate is live: a new draft reads it.
        expect(await draft()).not.toBe(priceBefore);
        const head = (await w.pool.query<{ id: string }>(
          `select m.id from measurement m where m.property_id = $1 and m.section_id = $2 and m.kind = 'roof_area'
             and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`,
          [job.propertyId, job.sections.A],
        )).rows[0]!;
        const re = await post(sales, `/api/projects/${job.projectId}/measurements`, { sectionId: job.sections.A, kind: "roof_area", value: "2600", method: "sloped_area_on_roof", source: "synthetic tape", supersedes: head.id, reason: "synthetic: re-measured after a rate change" });
        expect(re.status, JSON.stringify(re.body)).toBe(201);
        const after = (await view(w.ownerA, job)).locked;
        expect(after.sections.map((x: { customerPrice: unknown }) => x.customerPrice)).toEqual(l.sections.map((x: { customerPrice: unknown }) => x.customerPrice));
        expect(after.sections.map((x: { squares: unknown }) => x.squares)).toEqual(l.sections.map((x: { squares: unknown }) => x.squares));
        expect(after.sections.map((x: { pitch: unknown }) => x.pitch)).toEqual(l.sections.map((x: { pitch: unknown }) => x.pitch));
        expect(after.total).toEqual(l.total);
      } finally {
        await w.request(w.ownerA, "POST", "/api/rates/PRC-1/restore", {});
      }
    });
  });

  describe("locked: a section left out of the scope (SF3)", () => {
    it("carries scope per section, for every reader, so the card leaves a left-out section out of its totals", async () => {
      const base = oneSection("1800", "6");
      const spec = { ...base, sections: [...base.sections, { id: "B", structureId: "h", name: "B shed", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "4", roofSqFt: "700", excluded: "Not part of this job" }] };
      const job = await buildRoof(w, sales, "55 Contract Left Out Ave", spec);
      expect((await view(w.ownerA, job)).locked).toBeNull();
      const v = await prepared(w, sales, job.projectId, { pricing: CASH });
      await approved(w, w.ownerA, v.version.id);
      expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
      for (const m of [w.ownerA, sales, jaran]) {
        const l = (await view(m, job)).locked;
        expect(l.sections.map((x: { id: string; scope: string }) => [x.id, x.scope]), "a left-out section is marked out, the rest in").toEqual([[job.sections.A, "in"], [job.sections.B, "out"]]);
      }
      // The Owner reads the amounts: the left-out section is not priced.
      expect((await view(w.ownerA, job)).locked.sections[1].customerPrice.known).toBe(false);
    });
  });

  describe("takeoff.materialsTotal", () => {
    it("is the sum of the extended lines for a supplier-price reader and absent for the rest", async () => {
      const v = await view(w.ownerA, open);
      const total = v.takeoff.materialsTotal;
      expect(total.known).toBe(true);
      const cents = (s: string) => BigInt(s.replace(/[^0-9]/g, ""));
      const lines = v.takeoff.materials.filter((m: { extended: { known: boolean } }) => m.extended.known);
      expect(lines.length).toBe(v.takeoff.materials.length);
      expect(cents(total.value)).toBe(lines.reduce((n: bigint, m: { extended: { value: string } }) => n + cents(m.extended.value), 0n));
      expect(await view(jaran, open)).toHaveProperty("takeoff.materialsTotal.known", true);
      expect((await view(sales, open)).takeoff).not.toHaveProperty("materialsTotal");
    });

    it("is unknown as soon as one line is, never a partial sum", () => {
      expect(materialsTotal([{ known: true, value: 100n }, { known: false, reason: "no price" }]).known).toBe(false);
      expect(materialsTotal([{ known: true, value: 100n }, { known: true, value: 250n }])).toEqual({ known: true, value: formatDollars(350n) });
    });
  });

  describe("409 details", () => {
    it("names who changed a checklist line and when on already_recorded and stale_revision", async () => {
      const first = await post(sales, insp(batchJob, "/answers"), { line: "layers", answer: "ok" });
      expect(first.status).toBe(201);
      const again = await post(allen, insp(batchJob, "/answers"), { line: "layers", answer: "issue" });
      expect(again.status).toBe(409);
      expect(again.body.error).toBe("already_recorded");
      expect(again.body.details.changedBy).toBe("estimator-a");
      expect(Number.isNaN(Date.parse(again.body.details.changedAt))).toBe(false);
      const second = await post(sales, insp(batchJob, "/answers"), { line: "layers", answer: "issue", supersedesId: first.body.answer.id });
      expect(second.status).toBe(201);
      const stale = await post(allen, insp(batchJob, "/answers"), { line: "layers", answer: "ok", supersedesId: first.body.answer.id });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("stale_revision");
      expect(stale.body.details).toMatchObject({ changedBy: expect.any(String), changedAt: expect.any(String) });
    });

    it("names who changed a finding, a measurement and a section", async () => {
      const f1 = await post(sales, insp(batchJob, "/findings"), { kind: "pre_existing_damage", note: "Cracked flashing." });
      expect((await post(sales, insp(batchJob, "/findings"), { kind: "pre_existing_damage", note: "Cracked flashing, east.", supersedesId: f1.body.finding.id })).status).toBe(201);
      const staleF = await post(allen, insp(batchJob, "/findings"), { kind: "pre_existing_damage", note: "Other.", supersedesId: f1.body.finding.id });
      expect(staleF.status).toBe(409);
      expect(staleF.body.details.changedBy).toBeTruthy();

      const mPath = `/api/projects/${batchJob.projectId}/measurements`;
      const body = { kind: "valley", method: "tape", structureId: structureOf(batchJob), source: "synthetic", edge: { feet: "9", inches: "0" } };
      const dup = await post(allen, mPath, body); // buildRoof recorded every kind already: a repeat without supersedes
      expect(dup.status).toBe(409);
      expect(dup.body.error).toBe("already_measured");
      expect(dup.body.details).toMatchObject({ changedBy: expect.any(String), changedAt: expect.any(String) });

      const sec = await get(w.ownerA, `/api/properties/${batchJob.propertyId}`);
      const section = sec.body.structures[0].sections[0];
      const staleS = await w.request(w.ownerA, "PATCH", `/api/sections/${section.id}`, { name: "Renamed", revision: section.revision + 5 });
      expect(staleS.status).toBe(409);
      expect(staleS.body.details).toMatchObject({ changedBy: expect.any(String), changedAt: expect.any(String) });
    });
  });

  describe("a pitch correction or retraction", () => {
    const section = async () => (await get(w.ownerA, `/api/properties/${pitchJob.propertyId}`)).body.structures[0].sections[0];
    const patch = (body: Record<string, unknown>) => w.request(w.ownerA, "PATCH", `/api/sections/${pitchJob.sections.A}`, body);

    it("keeps a reason when one is sent; a change or retraction of a pitch on file with none warns, and Acknowledge stores that none was given", async () => {
      const NONE = "No reason given (warning acknowledged).";
      const acks = async () => (await w.pool.query("select * from warning_ack where subject_table = 'roof_section' and subject_id = $1 and warning_key = 'measurement.pitch_without_reason'", [pitchJob.sections.A])).rows;
      let s = await section();
      const first = { pitch: "8.00", pitchLabel: "measured", pitchSource: "synthetic gauge" };
      // The section has a pitch (6): no reason is a warning, and nothing is written before the press.
      const warned = await patch({ ...first, revision: s.revision });
      expect(warned.status, JSON.stringify(warned.body)).toBe(409);
      expect(warned.body.error).toBe("acknowledge_required");
      expect(warned.body.warnings[0]).toMatchObject({ key: "measurement.pitch_without_reason", values: { pitch: "8.00", revision: s.revision }, acknowledged: null });
      expect(await acks()).toHaveLength(0);
      const unchanged = await section();
      expect([unchanged.pitch, unchanged.revision, unchanged.pitchReason]).toEqual([s.pitch, s.revision, null]);
      const noReason = await patch({ ...first, revision: s.revision, acknowledge: [warned.body.warnings[0].fingerprint] });
      expect(noReason.status, JSON.stringify(noReason.body)).toBe(200);
      expect(noReason.body).toMatchObject({ pitch: "8.00", pitchReason: NONE });
      expect(await acks()).toHaveLength(1);
      const changed = await patch({ pitch: "9.00", pitchLabel: "measured", pitchSource: "synthetic gauge", revision: noReason.body.revision, reason: "synthetic: re-read on the roof" });
      expect(changed.status, JSON.stringify(changed.body)).toBe(200);
      expect(changed.body).toMatchObject({ pitch: "9.00", pitchReason: "synthetic: re-read on the roof" });
      // The same pitch again is not a change: no warning, and the kept reason stays.
      const same = await patch({ pitch: "9.00", pitchLabel: "measured", revision: changed.body.revision });
      expect(same.status).toBe(200);
      expect(same.body.pitchReason).toBe("synthetic: re-read on the roof");
      // A retraction with no reason warns the same way; after Acknowledge it goes through.
      const retractWarn = await patch({ pitch: null, revision: same.body.revision });
      expect(retractWarn.status).toBe(409);
      expect(retractWarn.body.warnings[0]).toMatchObject({ key: "measurement.pitch_without_reason", values: { pitch: "retract" } });
      expect((await section()).pitch).toBe("9.00");
      const cleared = await patch({ pitch: null, revision: same.body.revision, acknowledge: [retractWarn.body.warnings[0].fingerprint] });
      expect(cleared.status, JSON.stringify(cleared.body)).toBe(200);
      expect(cleared.body).toMatchObject({ pitch: null, pitchReason: NONE });
      expect(await acks()).toHaveLength(2);
      // A first pitch on a section with none is not a correction: no warning, no reason.
      const entered = await patch({ pitch: "5.00", pitchLabel: "entered", revision: cleared.body.revision });
      expect(entered.status, JSON.stringify(entered.body)).toBe(200);
      expect(entered.body.pitchReason).toBeNull();
      const retracted = await patch({ pitch: null, revision: entered.body.revision, reason: "synthetic: the gauge was wrong" });
      expect(retracted.status, JSON.stringify(retracted.body)).toBe(200);
      expect(retracted.body).toMatchObject({ pitch: null, pitchReason: "synthetic: the gauge was wrong" });
      const fresh = await patch({ pitch: "5.00", pitchLabel: "entered", revision: retracted.body.revision });
      expect(fresh.body.pitchReason).toBeNull();
      s = await section();
      expect(s.pitch).toBe("5.00");
      expect(s.pitchReason).toBeNull();
      const history = (await w.pool.query("select after->>'pitch_reason' as reason from audit_event where table_name = 'roof_section' and record_id = $1 and action = 'update' order by id", [pitchJob.sections.A])).rows.map((r) => r.reason);
      expect(history).toContain("synthetic: re-read on the roof");
      expect(history).toContain("synthetic: the gauge was wrong");
      expect(history).toContain(NONE);
    });
  });

  describe("POST /projects/:id/measurements/batch", () => {
    const path = () => `/api/projects/${batchJob.projectId}/measurements/batch`;
    const edge = (kind: string, feet: string) => ({ kind, method: "tape", edge: { feet, inches: "0" }, source: "synthetic tape" });
    const count = (kind: string, n: string) => ({ kind, method: "count", count: n, source: "synthetic count" });
    const rows = async () => (await w.pool.query("select count(*)::int as n from measurement where property_id = $1 and structure_id = $2", [batchJob.propertyId, structureOf(batchJob)])).rows[0].n as number;

    it("saves the values together, replays on its key and answers a different body on that key with key_reused", async () => {
      const before = await rows();
      const key = `batch-${randomUUID()}`;
      const body = async () => ({
        structureId: structureOf(batchJob),
        key,
        reason: "synthetic: re-taped",
        items: [{ ...edge("eave", "40"), supersedes: await headId(batchJob, "eave") }, { ...edge("rake", "30"), supersedes: await headId(batchJob, "rake") }, { ...count("pipe_boot", "3"), supersedes: await headId(batchJob, "pipe_boot") }],
      });
      const sent = await body();
      const r = await post(sales, path(), sent);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.measurements).toHaveLength(3);
      expect(r.body.measurements.map((m: { reason: string }) => m.reason)).toEqual(Array(3).fill("synthetic: re-taped"));
      expect(r.body.structure.edges.eave.current).toBeTruthy();
      expect(await rows()).toBe(before + 3);
      const replay = await post(sales, path(), sent);
      expect(replay.status, JSON.stringify(replay.body)).toBe(200);
      expect(replay.body.measurements.map((m: { id: string }) => m.id)).toEqual(r.body.measurements.map((m: { id: string }) => m.id));
      expect(await rows()).toBe(before + 3);
      const other = await post(sales, path(), { ...sent, items: [{ ...sent.items[0], edge: { feet: "41", inches: "0" } }, sent.items[1], sent.items[2]] });
      expect(other.status).toBe(409);
      expect(other.body.error).toBe("key_reused");
      expect(await rows()).toBe(before + 3);
    });

    it("asks for the shared reason for a correction: without one the server warns (acknowledge_required) and writes none", async () => {
      const before = await rows();
      const r = await post(sales, path(), { structureId: structureOf(batchJob), items: [{ ...edge("hip", "22"), supersedes: await headId(batchJob, "hip") }] });
      expect([r.status, r.body.error, r.body.warnings[0].key]).toEqual([409, "acknowledge_required", "measurement.correction_without_reason"]);
      expect(await rows()).toEqual(before);
    });

    it("refuses a value that repeats a measured kind without supersedes, and writes none of the batch", async () => {
      const before = await rows();
      const r = await post(allen, path(), { structureId: structureOf(batchJob), reason: "synthetic: repeat", items: [{ ...edge("hip", "22"), supersedes: await headId(batchJob, "hip") }, edge("valley", "50")] });
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("already_measured");
      expect(r.body.details).toMatchObject({ changedBy: expect.any(String), changedAt: expect.any(String) });
      expect(await rows()).toBe(before);
    });

    it("is all or nothing: one stale value refuses the batch with 409 details and writes none", async () => {
      const staleId = await headId(batchJob, "roof_vent");
      expect((await post(sales, path(), { structureId: structureOf(batchJob), reason: "synthetic: first fix", items: [{ ...count("roof_vent", "3"), supersedes: staleId }] })).status).toBe(201);
      const before = await rows();
      const r = await post(allen, path(), {
        structureId: structureOf(batchJob),
        reason: "synthetic: too late",
        items: [{ ...edge("hip", "99"), supersedes: await headId(batchJob, "hip") }, { ...count("roof_vent", "9"), supersedes: staleId }, { ...edge("valley", "50"), supersedes: await headId(batchJob, "valley") }],
      });
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("stale_revision");
      expect(r.body.details).toMatchObject({ changedBy: expect.any(String), changedAt: expect.any(String) });
      expect(await rows()).toBe(before);
    });

    it("refuses more than six values, a repeated kind, a role that may not write and an unknown structure", async () => {
      const six = ["eave", "rake", "hip", "ridge", "valley"].map((k) => edge(k, "10"));
      expect((await post(sales, path(), { structureId: structureOf(batchJob), items: [...six, count("roof_vent", "1"), count("pipe_boot", "1")] })).status).toBe(400);
      expect((await post(sales, path(), { structureId: structureOf(batchJob), items: [edge("eave", "1"), edge("eave", "2")] })).status).toBe(400);
      expect((await post(sales, path(), { structureId: structureOf(batchJob), items: [] })).status).toBe(400);
      expect((await post(w.crewA, path(), { structureId: structureOf(batchJob), items: [edge("eave", "1")] })).status).toBe(403);
      expect((await post(sales, path(), { structureId: randomUUID(), items: [edge("eave", "1")] })).status).toBe(404);
    });
  });
});
