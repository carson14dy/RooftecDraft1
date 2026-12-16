import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { parseStudioExport } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, sha256 } from "./agreement-helpers";
import { buildRoof, type BuiltRoof, createWorld, hasDatabase, type Member, type RoofSpec, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import { accept, addPrices, approved, CASH, ODD_PRICES, oneSection, prepared, syntheticFull } from "./quote-helpers";

// Roof Layer Studio intake, draft 1 (migration 140; docs/briefs/studio-intake-draft1.md): preview, save, read and confirm through the API.
// A draft line is not a measurement: it reaches a quote only after a person confirms it (method studio_model_total, label measured; draft 1 wrote typed report total, entered).
// Every file is synthetic (fixtures/studio/); the studio's own estimate is read only with cost.read.

const MEDIA = "application/vnd.rooftec-studio+json";
const fixtureText = (name: string) => readFileSync(new URL(`../../fixtures/studio/${name}`, import.meta.url), "utf8");
const V1 = fixtureText("synthetic-v1.rooftec.json");
const PRESET = fixtureText("synthetic-v1-preset.rooftec.json");
const DETAIL = fixtureText("synthetic-detail.json");
/** The v1 file with other numbers: a changed file, so a new set. */
const V1_CHANGED = JSON.stringify({ ...JSON.parse(V1), measured: { ...JSON.parse(V1).measured, areaSqft: 2500, eaveFt: 130 } });

/** A house with no measurement yet: one structure, one section with no area. */
const empty = (): RoofSpec => {
  const s = oneSection("1", "6");
  return { structures: [{ id: "h", name: "House", kind: "house" }], sections: [{ ...s.sections[0]!, roofSqFt: undefined }] };
};

describe.skipIf(!hasDatabase)("Studio intake (migration 140)", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let sales: Member;
  let jobA: BuiltRoof;
  let jobDetail: BuiltRoof;

  const base = (p: BuiltRoof) => `/api/projects/${p.projectId}/studio-imports`;
  const send = (m: Member | null, path: string, body: string | Uint8Array, headers: Record<string, string> = { "content-type": MEDIA }) =>
    w.send(m, "POST", path, typeof body === "string" ? Buffer.from(body) : body, headers);
  const preview = (m: Member | null, p: BuiltRoof, body: string) => send(m, `${base(p)}/preview`, body);
  const save = (m: Member | null, p: BuiltRoof, body: string) => send(m, base(p), body);
  const get = (m: Member | null, p: BuiltRoof) => w.request(m, "GET", base(p));
  const confirm = (m: Member | null, p: BuiltRoof, setId: string, body: Record<string, unknown>) =>
    w.request(m, "POST", `${base(p)}/${setId}/confirm`, { structureId: p.structures.h, sectionId: p.sections.A, ...body });
  const line = (set: { lines: { id: string; kind: string }[] }, kind: string) => set.lines.find((l) => l.kind === kind)!;
  const heads = async (p: BuiltRoof, kind: string) =>
    (await w.pool.query(
      `select m.* from measurement m where m.property_id = $1 and m.kind = $2
          and not exists (select 1 from measurement n where n.company_id = m.company_id and n.supersedes_id = m.id)`,
      [p.propertyId, kind],
    )).rows;
  const count = async (table: string) => (await w.pool.query(`select count(*)::int as n from ${table}`)).rows[0].n as number;
  const filesNamed = (dir: string, name: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesNamed(join(dir, e.name), name) : e.name === name ? [join(dir, e.name)] : []));

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("studio") });
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    sales = w.estimatorA;
    jobA = await buildRoof(w, w.ownerA, "50 Studio Ave", empty());
    jobDetail = await buildRoof(w, w.ownerA, "51 Studio Ave", empty());
  }, 240_000);
  afterAll(async () => w?.close());

  let set1: any;
  let set2: any;

  describe("preview and save", () => {
    it("refuses a file name in the address (it can hold the job's address, and the proxy logs the URL); the stored name says only the kind", async () => {
      const r = await send(w.ownerA, `${base(jobA)}/preview?fileName=1-main-st.rooftec.json`, V1);
      expect(r.status).toBe(400);
    });

    it("previews without writing anything, with the estimate for Owner/Admin and the confirmable flags", async () => {
      const r = await preview(w.ownerA, jobA, V1);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body).toMatchObject({ ok: true, format: "rooftec-studio-project", version: 1, name: "Synthetic test roof", houseSource: "glb", tier: "field-confirmed" });
      const area = r.body.lines.find((l: any) => l.kind === "roof_area");
      expect(area).toMatchObject({ value: 2413, unit: "sq_ft", label: "draft", confirmable: true });
      expect(r.body.lines.find((l: any) => l.kind === "hip")).toMatchObject({ value: null, studioZero: true, confirmable: false });
      expect(r.body.lines.find((l: any) => l.kind === "pitch").confirmable).toBe(false);
      expect(r.body.estimate.totals).toEqual([
        { store: "store-a", amountCents: 543210, status: "complete" },
        { store: "store-b", amountCents: null, status: "incomplete" },
      ]);
      expect(await count("studio_import")).toBe(0);
      expect(await count("studio_import_line")).toBe(0);
      expect(filesNamed(w.blobDir, sha256Of(V1))).toEqual([]);
    });

    it("refuses what is not a studio file, a version Rooftec does not read, a wrong media type and a file over 2 MB", async () => {
      const bad = await preview(w.ownerA, jobA, "{ not json");
      expect(bad.status).toBe(400);
      expect(bad.body.error).toBe("invalid_studio_file");
      expect(bad.body.errors.length).toBeGreaterThan(0);
      expect((await preview(w.ownerA, jobA, JSON.stringify({ hello: "world" }))).body.error).toBe("invalid_studio_file");
      const v2 = await save(w.ownerA, jobA, JSON.stringify({ ...JSON.parse(V1), version: 2 }));
      expect(v2.status).toBe(400);
      expect(v2.body.errors[0]).toMatch(/version 2/);
      expect((await send(w.ownerA, `${base(jobA)}/preview`, V1, { "content-type": "application/json" })).status).toBe(400);
      const big = await send(w.ownerA, `${base(jobA)}/preview`, Buffer.alloc(2_100_000, 97));
      expect(big.status).toBe(413);
      expect(await count("studio_import")).toBe(0);
    });

    it("saves the file unchanged under its SHA-256 and its rows; the same file again is the same set; a changed file is a new set", async () => {
      const r = await save(w.ownerA, jobA, V1);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      set1 = r.body.set;
      expect(set1).toMatchObject({ fileName: "project.rooftec.json", sha256: sha256Of(V1), version: 1, houseSource: "glb", source: "Roof Layer Studio v1, field-confirmed, 2026-12-10" });
      expect(set1.lines).toHaveLength(8);
      expect(set1.estimate.totals).toHaveLength(2);
      const files = filesNamed(w.blobDir, sha256Of(V1));
      expect(files).toHaveLength(1);
      expect(readFileSync(files[0]!, "utf8")).toBe(V1);
      expect(await count("studio_import_estimate")).toBe(2);

      const again = await save(w.ownerA, jobA, V1);
      expect(again.status).toBe(200);
      expect(again.body.set.id).toBe(set1.id);
      expect(await count("studio_import")).toBe(1);

      const changed = await save(w.ownerA, jobA, V1_CHANGED);
      expect(changed.status, JSON.stringify(changed.body)).toBe(201);
      set2 = changed.body.set;
      expect(set2.id).not.toBe(set1.id);
      expect(await count("studio_import")).toBe(2);
      // The address, coordinates and prices of the file stay in the blob: no row holds a product id or an item price.
      expect(JSON.stringify((await w.pool.query("select * from studio_import_line")).rows)).not.toMatch(/product-1|11\.11/);
    });

    it("refuses Sales, the Project manager, the General contractor and Crew, for preview and save alike", async () => {
      for (const m of [sales, pm, gc, w.crewA, null]) {
        const p = await preview(m, jobA, V1);
        expect(p.status, m?.email).toBe(m === null ? 401 : 403);
        const s = await save(m, jobA, V1);
        expect(s.status, m?.email).toBe(m === null ? 401 : 403);
      }
      expect(await count("studio_import")).toBe(2);
    });
  });

  describe("drafts are not measurements", () => {
    it("leaves the draft quote's roof area unknown until a line is confirmed", async () => {
      const q = await w.request(w.ownerA, "GET", `/api/projects/${jobA.projectId}/draft-quote`);
      expect(q.status).toBe(200);
      const s = q.body.sections.find((x: any) => x.id === jobA.sections.A);
      expect(s.area.squares.known).toBe(false);
      expect(s.customer.cash.total.known).toBe(false);
      expect(s.customer.insurance.total.known).toBe(false);
      expect(await heads(jobA, "roof_area")).toHaveLength(0);
    });
  });

  describe("confirming", () => {
    it("writes a measured studio_model_total by the confirmer with a confirmation row, and the draft quote then knows the area", async () => {
      const r = await confirm(sales, jobA, set1.id, { lineIds: [line(set1, "roof_area").id] });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const [m] = await heads(jobA, "roof_area");
      expect(m).toMatchObject({ label: "measured", method: "studio_model_total", recorded_by: sales.userId, includes_waste: false, section_id: jobA.sections.A, retracted: false });
      expect(Number(m.value)).toBe(2413);
      expect(m.source).toBe(`Roof Layer Studio v1, field-confirmed, 2026-12-10, import ${set1.id.slice(0, 8)}`);
      const conf = (await w.pool.query("select * from studio_import_confirmation where measurement_id = $1", [m.id])).rows;
      expect(conf).toHaveLength(1);
      expect(conf[0]).toMatchObject({ line_id: line(set1, "roof_area").id, confirmed_by: sales.userId, as_zero: false });
      const shown = r.body.set.lines.find((l: any) => l.kind === "roof_area");
      expect(shown.confirmable).toBe(false);
      expect(shown.confirmation).toMatchObject({ by: expect.any(String), measurementId: m.id, asZero: false });
      expect(shown.current[0]).toMatchObject({ scope: "section", id: jobA.sections.A, measurement: { id: m.id, value: "2413" } });
      const q = await w.request(w.ownerA, "GET", `/api/projects/${jobA.projectId}/draft-quote`);
      expect(q.body.sections.find((x: any) => x.id === jobA.sections.A).area.squares.known).toBe(true);
    });

    it("refuses a second confirm of the same line, an unknown line, a reference line and a line from another import", async () => {
      expect((await confirm(sales, jobA, set1.id, { lineIds: [line(set1, "roof_area").id] })).status).toBe(409);
      const again = await confirm(sales, jobA, set1.id, { lineIds: [line(set1, "roof_area").id] });
      expect(again.body.error).toBe("already_confirmed");
      const unknown = await confirm(sales, jobA, set1.id, { lineIds: [line(set1, "hip").id] });
      expect(unknown.status).toBe(400);
      expect(unknown.body.error).toBe("not_confirmable");
      expect((await confirm(sales, jobA, set1.id, { lineIds: [line(set1, "waste_pct").id] })).status).toBe(400);
      expect((await confirm(sales, jobA, set1.id, { lineIds: [line(set2, "eave").id] })).status).toBe(404);
      expect((await confirm(sales, jobA, set1.id, {})).status).toBe(400);
      expect((await confirm(sales, jobA, set1.id, { all: true, asZero: [line(set1, "hip").id] })).status).toBe(400);
      expect((await confirm(sales, jobA, set1.id, { lineIds: [line(set1, "eave").id], structureId: "00000000-0000-4000-8000-000000000000" })).status).toBe(404);
      expect(await heads(jobA, "eave")).toHaveLength(0);
    });

    it("confirms a line the file wrote as 0 only on purpose, as 0", async () => {
      const r = await confirm(sales, jobA, set1.id, { asZero: [line(set1, "hip").id] });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const [m] = await heads(jobA, "hip");
      expect(Number(m.value)).toBe(0);
      expect(m.label).toBe("measured");
      const conf = r.body.set.lines.find((l: any) => l.kind === "hip").confirmation;
      expect(conf.asZero).toBe(true);
      // A line with a value is not confirmed "as zero".
      expect((await confirm(sales, jobA, set1.id, { asZero: [line(set1, "eave").id] })).status).toBe(400);
    });

    it("confirms all the confirmable lines and lists the rest as skipped", async () => {
      const r = await confirm(sales, jobA, set1.id, { all: true });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.confirmed).toBe(4);
      const reasons = Object.fromEntries(r.body.skipped.map((s: any) => [s.kind, s.reason]));
      expect(reasons).toEqual({ roof_area: "already_confirmed", hip: "already_confirmed", waste_pct: "reference_only", pitch: "reference_only" });
      for (const [kind, inches] of [["eave", 1446], ["rake", 1011], ["ridge", 485], ["valley", 225]] as const) {
        const [m] = await heads(jobA, kind);
        expect(Number(m.value), kind).toBe(inches);
        expect(m.structure_id).toBe(jobA.structures.h);
        expect(m.section_id).toBeNull();
      }
    });

    it("a re-imported file's line is refused without replace, leaving the value; with replace and a reason it is a correction", async () => {
      const before = (await heads(jobA, "roof_area"))[0];
      const total = await count("measurement");
      const refused = await confirm(sales, jobA, set2.id, { lineIds: [line(set2, "roof_area").id] });
      expect(refused.status).toBe(409);
      expect(refused.body).toMatchObject({ error: "acknowledge_required" });
      expect(refused.body.warnings.map((x: { key: string }) => x.key)).toEqual(["studio.already_measured"]);
      expect(refused.body.warnings[0].values).toMatchObject({ headId: before.id, existing: before.value });
      expect(await count("measurement")).toBe(total);
      expect(Number((await heads(jobA, "roof_area"))[0].value)).toBe(2413);

      const noReason = await confirm(sales, jobA, set2.id, { lineIds: [line(set2, "roof_area").id], replace: true });
      expect(noReason.status).toBe(409);
      expect(noReason.body.warnings.map((x: { key: string }) => x.key)).toEqual(["studio.replace_without_reason"]);
      expect(await count("measurement")).toBe(total);
      const ok = await confirm(sales, jobA, set2.id, { lineIds: [line(set2, "roof_area").id], replace: true, reason: "Synthetic: re-run of the studio with the garage added." });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const [after] = await heads(jobA, "roof_area");
      expect(after).toMatchObject({ supersedes_id: before.id, reason: "Synthetic: re-run of the studio with the garage added.", label: "measured", method: "studio_model_total" });
      expect(Number(after.value)).toBe(2500);
      expect(await count("measurement")).toBe(total + 1);
      // The earlier row and its confirmation stay.
      expect((await w.pool.query("select count(*)::int as n from studio_import_confirmation where measurement_id = $1", [before.id])).rows[0].n).toBe(1);
    });

    it("a confirmed studio area is corrected and a confirmed studio edge retracted through the ordinary route, with the kind's ordinary method", async () => {
      const post = (body: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/projects/${jobA.projectId}/measurements`, body);
      const [area] = await heads(jobA, "roof_area");
      expect(area.method).toBe("studio_model_total");
      const fixed = await post({ sectionId: jobA.sections.A, kind: "roof_area", value: "2480", method: "sloped_area_on_roof", source: "Synthetic tape", supersedes: area.id, reason: "Synthetic: measured on the roof." });
      expect(fixed.status, JSON.stringify(fixed.body)).toBe(201);
      expect(fixed.body.measurement).toMatchObject({ value: "2480", method: "sloped_area_on_roof", label: "measured", supersedesId: area.id });
      const [eave] = await heads(jobA, "eave");
      expect(eave.method).toBe("studio_model_total");
      const gone = await post({ structureId: jobA.structures.h, kind: "eave", method: "tape", source: eave.source, retract: true, supersedes: eave.id, reason: "Synthetic: entered on the wrong structure." });
      expect(gone.status, JSON.stringify(gone.body)).toBe(201);
      expect(gone.body.measurement).toMatchObject({ retracted: true, value: null, supersedesId: eave.id });
    });
  });

  describe("a sample house, uncertainty and double counting", () => {
    it("keeps a preset house's lines illustrative and refuses to confirm any of them", async () => {
      const job = await buildRoof(w, w.ownerA, "52 Studio Ave", empty());
      const r = await save(w.ownerA, job, PRESET);
      expect(r.status).toBe(201);
      const set = r.body.set;
      expect(set.houseSource).toBe("preset");
      expect(set.lines.every((l: any) => l.label === "illustrative" && l.confirmable === false)).toBe(true);
      expect((await confirm(w.ownerA, job, set.id, { lineIds: [line(set, "roof_area").id] })).status).toBe(400);
      expect((await confirm(w.ownerA, job, set.id, { asZero: [line(set, "hip").id] })).status).toBe(400);
      const all = await confirm(w.ownerA, job, set.id, { all: true });
      expect(all.status).toBe(200);
      expect(all.body.confirmed).toBe(0);
      expect(all.body.skipped.length).toBe(set.lines.length);
      expect(await heads(job, "roof_area")).toHaveLength(0);
    });

    it("carries the measured model's uncertainty onto the measurement", async () => {
      const parsed = parseStudioExport(DETAIL);
      if (!parsed.ok) throw new Error("fixture");
      const sigma = (kind: string) => parsed.export.lines.find((l) => l.kind === kind)!.uncertainty;
      expect(sigma("roof_area")).toBeGreaterThan(0);
      const r = await save(w.ownerA, jobDetail, DETAIL);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.set).toMatchObject({ format: "property-model-pipeline-detail", tier: "measured model" });
      expect(r.body.set).toHaveProperty("estimate");
      const all = await confirm(w.ownerA, jobDetail, r.body.set.id, { all: true });
      expect(all.status, JSON.stringify(all.body)).toBe(200);
      expect(Number((await heads(jobDetail, "roof_area"))[0].uncertainty)).toBe(sigma("roof_area"));
      expect(Number((await heads(jobDetail, "eave"))[0].uncertainty)).toBe(sigma("eave"));
      expect((await heads(jobDetail, "ridge"))[0].uncertainty).toBeNull();
    });

    it("answers would_double_count when another section on the property has a roof area", async () => {
      const spec = oneSection("1800", "6");
      const job = await buildRoof(w, w.ownerA, "53 Studio Ave", {
        structures: [{ id: "h", name: "House", kind: "house" }],
        sections: [spec.sections[0]!, { ...spec.sections[0]!, id: "B", name: "B garage", roofSqFt: undefined }],
      });
      const set = (await save(w.ownerA, job, V1)).body.set;
      const r = await confirm(w.ownerA, job, set.id, { lineIds: [line(set, "roof_area").id], sectionId: job.sections.B });
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      expect(r.body.warnings.map((x: { key: string }) => x.key)).toEqual(["studio.would_double_count"]);
      expect(await heads(job, "roof_area")).toHaveLength(1);
      // Onto the section that already holds the area it is a plain "already measured" warning.
      const same = await confirm(w.ownerA, job, set.id, { lineIds: [line(set, "roof_area").id], sectionId: job.sections.A });
      expect(same.body.error).toBe("acknowledge_required");
      expect(same.body.warnings.map((x: { key: string }) => x.key)).toEqual(["studio.already_measured"]);
      // Another property's section is not found.
      expect((await confirm(w.ownerA, job, set.id, { lineIds: [line(set, "roof_area").id], sectionId: jobA.sections.A })).status).toBe(404);
    });

    it("warns whole-roof-may-double-count when an ordinary area is saved beside a studio total, on the save route and the draft quote", async () => {
      const spec = oneSection("1800", "6");
      const job = await buildRoof(w, w.ownerA, "60 Studio Ave", {
        structures: [{ id: "h", name: "House", kind: "house" }],
        sections: [{ ...spec.sections[0]!, roofSqFt: undefined }, { ...spec.sections[0]!, id: "B", name: "B garage", roofSqFt: undefined }],
      });
      const set = (await save(w.ownerA, job, V1)).body.set;
      const ok = await confirm(w.ownerA, job, set.id, { lineIds: [line(set, "roof_area").id] });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      const [studio] = await heads(job, "roof_area");
      expect(studio).toMatchObject({ method: "studio_model_total", label: "measured" });
      const post = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/measurements`, {
        sectionId: job.sections.B, kind: "roof_area", value: "400", method: "sloped_area_on_roof", source: "Synthetic tape",
      });
      expect(post.status, JSON.stringify(post.body)).toBe(201);
      const has = (ws: { code: string; sectionId?: string }[]) => ws.some((x) => x.code === "whole-roof-may-double-count" && x.sectionId === job.sections.A);
      expect(has(post.body.warnings)).toBe(true);
      const q = await w.request(w.ownerA, "GET", `/api/projects/${job.projectId}/draft-quote`);
      expect(has(q.body.warnings)).toBe(true);
    });

    it("keeps warning on a third section's area and after a hand correction of the studio total (the flag follows the chain)", async () => {
      const spec = oneSection("1800", "6");
      const blank = { ...spec.sections[0]!, roofSqFt: undefined };
      const job = await buildRoof(w, w.ownerA, "62 Studio Ave", {
        structures: [{ id: "h", name: "House", kind: "house" }],
        sections: [blank, { ...blank, id: "B", name: "B garage" }, { ...blank, id: "C", name: "C porch" }],
      });
      const set = (await save(w.ownerA, job, V1)).body.set;
      expect((await confirm(w.ownerA, job, set.id, { lineIds: [line(set, "roof_area").id] })).status).toBe(200);
      const has = (ws: { code: string; sectionId?: string }[]) => ws.some((x) => x.code === "whole-roof-may-double-count" && x.sectionId === job.sections.A);
      const area = (sectionId: string | undefined, value: string, extra: Record<string, unknown> = {}) =>
        w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/measurements`, { sectionId, kind: "roof_area", value, method: "sloped_area_on_roof", source: "Synthetic tape", ...extra });
      const b = await area(job.sections.B, "400");
      expect(b.status, JSON.stringify(b.body)).toBe(201);
      const c = await area(job.sections.C, "120");
      expect(c.status, JSON.stringify(c.body)).toBe(201);
      expect(has(c.body.warnings)).toBe(true);
      // A hand correction of the studio total is still a whole-roof total beside B's and C's areas.
      const studio = (await heads(job, "roof_area")).find((m) => m.section_id === job.sections.A)!;
      const fixed = await area(job.sections.A, "2000", { supersedes: studio.id, reason: "Synthetic: re-measured the whole roof" });
      expect(fixed.status, JSON.stringify(fixed.body)).toBe(201);
      expect(has(fixed.body.warnings)).toBe(true);
      expect(has((await w.request(w.ownerA, "GET", `/api/projects/${job.projectId}/draft-quote`)).body.warnings)).toBe(true);
      // Retract, then enter the section's own area by hand: that value is not a studio total, so the warning clears.
      const retracted = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/measurements`, {
        sectionId: job.sections.A, kind: "roof_area", method: "sloped_area_on_roof", source: "Synthetic tape", retract: true, supersedes: fixed.body.measurement.id, reason: "Synthetic: wrong roof",
      });
      expect(retracted.status, JSON.stringify(retracted.body)).toBe(201);
      const own = await area(job.sections.A, "900", { supersedes: retracted.body.measurement.id, reason: "Synthetic: the front section only" });
      expect(own.status, JSON.stringify(own.body)).toBe(201);
      expect(has(own.body.warnings)).toBe(false);
    });

    it("warns for a draft-1 studio total (typed_report_total, entered) beside another section's area", async () => {
      const spec = oneSection("1800", "6");
      const job = await buildRoof(w, w.ownerA, "63 Studio Ave", {
        structures: [{ id: "h", name: "House", kind: "house" }],
        sections: [{ ...spec.sections[0]!, roofSqFt: undefined }, { ...spec.sections[0]!, id: "B", name: "B garage", roofSqFt: undefined }],
      });
      const set = (await save(w.ownerA, job, V1)).body.set;
      const l = line(set, "roof_area") as { id: string; kind: string; value: string | null; uncertainty: string | null };
      const c = await w.pool.connect();
      try {
        const { rows } = await c.query<{ id: string }>(
          `insert into measurement (company_id, property_id, structure_id, section_id, project_id, kind, value, method, label, source, uncertainty, includes_waste, retracted, measured_at, recorded_by)
           values ($1, $2, $3, $4, $5, 'roof_area', $6, 'typed_report_total', 'entered', 'Synthetic draft 1', $7, false, false, now(), $8) returning id`,
          [w.companyA, job.propertyId, job.structures.h, job.sections.A, job.projectId, l.value, l.uncertainty, w.ownerA.userId],
        );
        await c.query("insert into studio_import_confirmation (company_id, line_id, measurement_id, confirmed_by, confirmed_at) values ($1, $2, $3, $4, now())", [
          w.companyA, l.id, rows[0]!.id, w.ownerA.userId,
        ]);
      } finally {
        c.release();
      }
      const post = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/measurements`, {
        sectionId: job.sections.B, kind: "roof_area", value: "400", method: "sloped_area_on_roof", source: "Synthetic tape",
      });
      expect(post.status, JSON.stringify(post.body)).toBe(201);
      expect(post.body.warnings.some((x: { code: string; sectionId?: string }) => x.code === "whole-roof-may-double-count" && x.sectionId === job.sections.A)).toBe(true);
    });

    it("keeps the 409 when an ordinary area is on section B first, and the ordinary route answers 400 for studio_model_total", async () => {
      const spec = oneSection("1800", "6");
      const job = await buildRoof(w, w.ownerA, "61 Studio Ave", {
        structures: [{ id: "h", name: "House", kind: "house" }],
        sections: [{ ...spec.sections[0]!, roofSqFt: undefined }, { ...spec.sections[0]!, id: "B", name: "B garage", roofSqFt: "400" }],
      });
      const set = (await save(w.ownerA, job, V1)).body.set;
      const r = await confirm(w.ownerA, job, set.id, { lineIds: [line(set, "roof_area").id] });
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      expect(r.body.warnings[0].key).toBe("studio.would_double_count");
      const bad = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/measurements`, {
        sectionId: job.sections.A, kind: "roof_area", value: "2413", method: "studio_model_total", source: "Synthetic",
      });
      expect(bad.status, JSON.stringify(bad.body)).toBe(400);
    });
  });

  describe("rounding to nothing, saved time, and concurrent whole-roof confirms", () => {
    it("keeps a positive value that rounds to 0 unknown, with studio_zero, and refuses to confirm it as a value", async () => {
      const job = await buildRoof(w, w.ownerA, "55 Studio Ave", empty());
      const tiny = JSON.stringify({ ...JSON.parse(V1), measured: { ...JSON.parse(V1).measured, areaSqft: 0.4, eaveFt: 0.03 } });
      const r = await save(w.ownerA, job, tiny);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      for (const k of ["roof_area", "eave"]) {
        expect(line(r.body.set, k), k).toMatchObject({ value: null, studioZero: true, confirmable: false });
      }
      const rows = (await w.pool.query("select kind, value, studio_zero, studio_value::float8 as sv from studio_import_line where import_id = $1 and kind in ('roof_area', 'eave') order by kind", [r.body.set.id])).rows;
      expect(rows).toEqual([
        { kind: "eave", value: null, studio_zero: true, sv: 0.03 },
        { kind: "roof_area", value: null, studio_zero: true, sv: 0.4 },
      ]);
      expect((await confirm(sales, job, r.body.set.id, { lineIds: [line(r.body.set, "eave").id] })).status).toBe(400);
      expect(await heads(job, "eave")).toHaveLength(0);
    });

    it("keeps the file's own date for a time written without a zone, and nothing for a year-only time", async () => {
      const job = await buildRoof(w, w.ownerA, "56 Studio Ave", empty());
      const late = JSON.stringify({ ...JSON.parse(V1), savedAt: "2026-12-10T23:50" });
      const r = await save(w.ownerA, job, late);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.set.savedAt).toBe("2026-12-10T23:50:00.000Z");
      expect(r.body.set.source).toBe("Roof Layer Studio v1, field-confirmed, 2026-12-10");
      expect((await w.pool.query("select to_char(studio_saved_at at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI') as t from studio_import where id = $1", [r.body.set.id])).rows[0].t).toBe("2026-12-10T23:50");
      const year = await save(w.ownerA, job, JSON.stringify({ ...JSON.parse(V1), savedAt: "2026" }));
      expect(year.status, JSON.stringify(year.body)).toBe(201);
      expect(year.body.set.savedAt).toBeNull();
      expect(year.body.set.source).toBe("Roof Layer Studio v1, field-confirmed, date unknown");
    });

    it("lets exactly one of two concurrent whole-roof confirms into two sections through without an Acknowledge", async () => {
      const spec = oneSection("1", "6");
      const job = await buildRoof(w, w.ownerA, "57 Studio Ave", {
        structures: [{ id: "h", name: "House", kind: "house" }],
        sections: [{ ...spec.sections[0]!, roofSqFt: undefined }, { ...spec.sections[0]!, id: "B", name: "B garage", roofSqFt: undefined }],
      });
      const one = (await save(w.ownerA, job, V1)).body.set;
      const two = (await save(w.ownerA, job, V1_CHANGED)).body.set;
      const results = await Promise.all([
        confirm(w.ownerA, job, one.id, { lineIds: [line(one, "roof_area").id], sectionId: job.sections.A }),
        confirm(w.ownerA, job, two.id, { lineIds: [line(two, "roof_area").id], sectionId: job.sections.B }),
      ]);
      expect(results.map((x) => x.status).sort(), JSON.stringify(results.map((x) => x.body))).toEqual([200, 409]);
      expect(results.find((x) => x.status === 409)!.body.warnings[0].key).toBe("studio.would_double_count");
      expect(await heads(job, "roof_area")).toHaveLength(1);
    });
  });

  describe("the job's model file (A28)", () => {
    it("links an import to the model file live on the job when it is saved, and to none when there is none", async () => {
      const job = await buildRoof(w, sales, "77 Model File Ave", oneSection("1800", "6"));
      const before = await save(w.ownerA, job, V1);
      expect(before.status, JSON.stringify(before.body)).toBe(201);
      expect(before.body.set.modelFile).toBeNull();
      const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 7)]);
      const model = await w.send(w.ownerA, "POST", `/api/projects/${job.projectId}/model-file`, png, { "content-type": "image/png", "x-rooftec-file-name": "model.png" });
      expect(model.status, JSON.stringify(model.body)).toBe(201);
      const live = (await w.pool.query<{ id: string }>("select id from job_model_file where project_id = $1 and ended_at is null", [job.projectId])).rows[0]!.id;
      const changed = JSON.stringify({ ...JSON.parse(V1), name: "Synthetic test roof, second save" });
      const after = await save(w.ownerA, job, changed);
      expect(after.status, JSON.stringify(after.body)).toBe(201);
      expect(after.body.set.modelFile).toMatchObject({ id: live, ended: false });
      // The earlier set keeps its own link (none); a link is fixed when the file is saved.
      const list = await w.request(w.ownerA, "GET", base(job));
      expect(list.body.sets.find((x: { id: string }) => x.id === before.body.set.id).modelFile).toBeNull();
    });
  });

  describe("after a quote version is accepted", () => {
    it("confirming still makes a new measurement and the accepted version's pinned measurements do not change", async () => {
      await addPrices(w, w.ownerA, ODD_PRICES);
      const job = await buildRoof(w, sales, "54 Studio Ave", oneSection("1800", "6"));
      const v = await prepared(w, sales, job.projectId, { pricing: CASH });
      await approved(w, w.ownerA, v.version.id);
      expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
      const pins = async () =>
        (await w.pool.query(
          `select p.measurement_id, m.value::text, m.kind from estimate_version_measurement p join measurement m on m.id = p.measurement_id
            where p.version_id = $1 order by p.measurement_id`,
          [v.version.id],
        )).rows;
      const before = await pins();
      expect(before.length).toBeGreaterThan(0);
      const total = await count("measurement");

      const set = (await save(w.ownerA, job, V1)).body.set;
      const r = await confirm(sales, job, set.id, { lineIds: [line(set, "eave").id], replace: true, reason: "Synthetic: studio edge length for the change order." });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(await count("measurement")).toBe(total + 1);
      expect(await pins()).toEqual(before);
    });
  });

  describe("who reads what", () => {
    it("Owner/Admin sees the estimate; the General contractor, Sales and the Project manager read the sets without it", async () => {
      const owner = await get(w.ownerA, jobA);
      expect(owner.status).toBe(200);
      expect(owner.body.sets).toHaveLength(2);
      expect(owner.body.sets[0].importedAt >= owner.body.sets[1].importedAt).toBe(true);
      expect(owner.body.sets[0].estimate.totals[0]).toEqual({ store: "store-a", amountCents: 543210, status: "complete" });
      for (const m of [gc, pm, sales]) {
        const r = await get(m, jobA);
        expect(r.status, m.email).toBe(200);
        expect(r.body.sets).toHaveLength(2);
        for (const s of r.body.sets) expect(s, m.email).not.toHaveProperty("estimate");
        expect(JSON.stringify(r.body), m.email).not.toMatch(/543210|store-a/);
      }
      expect((await get(null, jobA)).status).toBe(401);
    });

    it("refuses the General contractor's confirm, and a member of another company sees nothing", async () => {
      const set = (await get(w.ownerA, jobDetail)).body.sets[0];
      expect((await confirm(gc, jobDetail, set.id, { lineIds: [line(set, "valley").id] })).status).toBe(403);
      expect((await get(w.ownerB, jobA)).status).toBe(404);
      expect((await confirm(w.ownerB, jobA, set1.id, { all: true })).status).toBe(404);
    });
  });

  describe("the database", () => {
    const tables = ["studio_import", "studio_import_line", "studio_import_confirmation", "studio_import_estimate"];
    it("refuses an update or a delete on every studio table, for the owner and for the app role", async () => {
      for (const t of tables) {
        expect(await attempt(`update ${t} set company_id = company_id`), t).toMatch(/append|read-only|not allowed|permission/i);
        expect(await attempt(`delete from ${t}`), t).toMatch(/append|read-only|not allowed|permission/i);
        const asApp = await asMember(w, w.ownerA, (c) => attemptWithMessage(c, `update ${t} set company_id = company_id`));
        expect(asApp, t).toMatch(/permission denied/);
        expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, `delete from ${t}`)), t).toMatch(/permission denied/);
      }
    });

    it("keeps the estimate's base table closed to the app role and hides another company's sets", async () => {
      expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "select * from studio_import_estimate"))).toMatch(/permission denied/);
      const visible = await asMember(w, w.ownerA, async (c) => (await c.query("select count(*)::int as n from studio_import_estimate_visible")).rows[0].n);
      expect(visible).toBeGreaterThan(0);
      expect(await asMember(w, sales, async (c) => (await c.query("select count(*)::int as n from studio_import_estimate_visible")).rows[0].n)).toBe(0);
      expect(await asMember(w, gc, async (c) => (await c.query("select count(*)::int as n from studio_import_estimate_visible")).rows[0].n)).toBe(0);
      for (const t of ["studio_import", "studio_import_line", "studio_import_confirmation"]) {
        expect(await asMember(w, w.ownerB, async (c) => (await c.query(`select count(*)::int as n from ${t}`)).rows[0].n), t).toBe(0);
        expect(await asMember(w, w.ownerA, async (c) => (await c.query(`select count(*)::int as n from ${t}`)).rows[0].n), t).toBeGreaterThan(0);
      }
      expect(await asMember(w, w.ownerB, async (c) => (await c.query("select count(*)::int as n from studio_import_estimate_visible")).rows[0].n)).toBe(0);
    });

    it("refuses a confirmation whose measurement does not carry the line's value, at the database", async () => {
      const set = (await get(w.ownerA, jobA)).body.sets.find((s: any) => s.id === set2.id);
      const eave = line(set, "eave");
      const [m] = await heads(jobA, "ridge");
      const msg = await asMember(w, w.ownerA, (c) =>
        attemptWithMessage(c, "insert into studio_import_confirmation (company_id, line_id, measurement_id) values ($1, $2, $3)", [w.companyA, eave.id, m.id]),
      );
      expect(msg).toMatch(/kind and value|carries/);
    });
  });

  describe("the database guards", () => {
    it("refuses a known 0 on an area or edge line, and keeps 0% waste and a flat pitch possible", async () => {
      const set = (await get(w.ownerA, jobA)).body.sets[0];
      const ins = (kind: string, unit: string, value: string, extra = "") =>
        attempt(`insert into studio_import_line (company_id, import_id, seq, kind, value, unit, label) values ('${w.companyA}', '${set.id}', 40, '${kind}', ${value}, '${unit}', 'draft')${extra}`);
      expect(await ins("step_flashing", "in", "0")).toMatch(/value_known_or_unknown/);
      expect(await ins("roof_area", "sq_ft", "0")).toMatch(/value_known_or_unknown/);
      expect(await ins("headwall", "in", "-1")).toMatch(/value_known_or_unknown/);
      // 0 pitch passes the check (the next error is the duplicate kind on this import, not the check).
      expect(await ins("pitch", "in12", "0")).toMatch(/duplicate key|unique/);
    });

    it("refuses a confirmation whose measurement is neither a studio model total (measured) nor a draft-1 typed report total (entered)", async () => {
      const job = await buildRoof(w, w.ownerA, "58 Studio Ave", empty());
      const set = (await save(w.ownerA, job, V1)).body.set;
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        const { rows } = await c.query<{ id: string }>(
          `insert into measurement (company_id, property_id, structure_id, project_id, kind, value, method, label, source, includes_waste, retracted, measured_at, recorded_by)
           values ($1, $2, $3, $4, 'eave', 1446, 'tape', 'measured', 'Synthetic tape', false, false, now(), $5) returning id`,
          [w.companyA, job.propertyId, job.structures.h, job.projectId, w.ownerA.userId],
        );
        expect(await attemptWithMessage(c, "insert into studio_import_confirmation (company_id, line_id, measurement_id) values ($1, $2, $3)", [w.companyA, line(set, "eave").id, rows[0]!.id])).toMatch(/studio model total/);
      } finally {
        await c.query("rollback").catch(() => undefined);
        c.release();
      }
    });

    it("still inserts a draft-1 style typed_report_total/entered confirmation (restore)", async () => {
      const job = await buildRoof(w, w.ownerA, "59 Studio Ave", empty());
      const set = (await save(w.ownerA, job, V1)).body.set;
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        const { rows } = await c.query<{ id: string }>(
          `insert into measurement (company_id, property_id, structure_id, project_id, kind, value, method, label, source, includes_waste, retracted, measured_at, recorded_by)
           values ($1, $2, $3, $4, 'eave', 1446, 'typed_report_total', 'entered', 'Synthetic draft 1', false, false, now(), $5) returning id`,
          [w.companyA, job.propertyId, job.structures.h, job.projectId, w.ownerA.userId],
        );
        await c.query("insert into studio_import_confirmation (company_id, line_id, measurement_id, confirmed_by, confirmed_at) values ($1, $2, $3, $4, now())", [
          w.companyA,
          line(set, "eave").id,
          rows[0]!.id,
          w.ownerA.userId,
        ]);
      } finally {
        await c.query("rollback").catch(() => undefined);
        c.release();
      }
    });

    it("refuses as_zero for a line the file wrote with a value", async () => {
      const set = (await get(w.ownerA, jobA)).body.sets.find((x: any) => x.id === set2.id);
      const [m] = await heads(jobA, "hip");
      const msg = await asMember(w, w.ownerA, (c) =>
        attemptWithMessage(c, "insert into studio_import_confirmation (company_id, line_id, measurement_id, as_zero) values ($1, $2, $3, true)", [w.companyA, line(set, "eave").id, m.id]),
      );
      expect(msg).toMatch(/as_zero is for a line/);
    });
  });

  async function attempt(sql: string): Promise<string> {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      return await attemptWithMessage(c, sql);
    } finally {
      await c.query("rollback").catch(() => undefined);
      c.release();
    }
  }
});

function sha256Of(text: string): string {
  return sha256(text);
}
