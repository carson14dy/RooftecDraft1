import { createHash, randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, type BuiltRoof, createWorld, hasDatabase, type Member, type World } from "./helpers";
import { accept, addPrices, approved, CASH, fixture, ODD_PRICES, oneSection, prepared, syntheticFull } from "./quote-helpers";

// A30, Carson's answers of 2026-12-10 ("just do recommended"): a measure editor (Owner/Admin, Sales, Project manager) links existing job photos to inspection records on an open job,
// Crew do not use that stage, and the job's order waste feeds the takeoff's order quantities while the customer's prices keep the company setting.
// QTY-3 is unset in this world (waste: null). Every value is synthetic.
describe.skipIf(!hasDatabase)("A30: the recommended answers", () => {
  let w: World;
  let sales: Member;
  let allen: Member;
  let open: BuiltRoof;
  let lockedJob: BuiltRoof;
  let fx03Job: BuiltRoof;
  let noWasteJob: BuiltRoof;

  const post = (m: Member, path: string, body?: unknown) => w.request(m, "POST", path, body);
  const get = (m: Member, path: string) => w.request(m, "GET", path);
  const insp = (p: BuiltRoof, tail: string) => `/api/projects/${p.projectId}/inspection${tail}`;
  const meta = (p: BuiltRoof, stage: string) => {
    const bytes = randomBytes(600);
    return { id: randomUUID(), projectId: p.projectId, stage, capturedAt: new Date(Date.now() - 60_000).toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
  };
  const shingles = (v: { takeoff: { materials: Array<{ key: string; quantity: unknown }> } }) => v.takeoff.materials.find((m) => m.key === "shingles")!.quantity as { known: boolean; value: { withWaste: string; units: string } };

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a30-rec", { waste: null }) });
    sales = w.estimatorA;
    allen = await w.addMember(w.companyA, "project_manager", "allen-rec@company-a.test");
    await addPrices(w, w.ownerA, ODD_PRICES);
    open = await buildRoof(w, sales, "40 Rec Ave", oneSection("2000", "6"));
    lockedJob = await buildRoof(w, sales, "41 Rec Locked Ave", oneSection("1800", "6"));
    fx03Job = await buildRoof(w, sales, "42 Rec Fx03 Ave", oneSection(String(Number(fixture<{ netSquares: string }>("fx03-quantities.json").netSquares) * 100), "6.00"));
    noWasteJob = await buildRoof(w, sales, "43 Rec Plain Ave", oneSection("2000", "6"));
  }, 240_000);
  afterAll(async () => w?.close());

  it("lets Sales and the Project manager link an existing job photo to a checklist line on an open job, but not upload one", async () => {
    for (const m of [sales, allen]) {
      const photo = meta(open, "inspection");
      expect((await post(w.ownerA, "/api/photos", photo)).status).toBe(201);
      const linked = await post(m, insp(open, "/photos"), { photoId: photo.id, target: { line: m === sales ? "decking" : "layers" } });
      expect(linked.status, JSON.stringify(linked.body)).toBe(201);
      // Uploading from the office stays held: POST /photos still needs photo.upload.
      expect((await post(m, "/api/photos", meta(open, "inspection"))).status).toBe(403);
      expect((await post(m, "/api/photos", meta(open, "before_work"))).status).toBe(403);
    }
  });

  it("refuses Crew the inspection stage", async () => {
    expect((await post(w.crewA, "/api/photos", meta(open, "inspection"))).status).toBe(403);
  });

  it("refuses the link with 409 locked_after_acceptance on a job with an accepted version, for a role without photo.upload", async () => {
    const early = meta(lockedJob, "inspection");
    expect((await post(w.ownerA, "/api/photos", early)).status).toBe(201);
    const v = await prepared(w, sales, lockedJob.projectId, { pricing: CASH });
    await approved(w, w.ownerA, v.version.id);
    expect((await accept(w, w.ownerA, v.version.id)).status).toBe(200);
    const linked = await post(allen, insp(lockedJob, "/photos"), { photoId: early.id, target: { line: "decking" } });
    expect(linked.status, JSON.stringify(linked.body)).toBe(409);
    expect(linked.body.error).toBe("locked_after_acceptance");
    // The Owner holds photo.upload and is not held by the lock.
    expect((await post(w.ownerA, insp(lockedJob, "/photos"), { photoId: early.id, target: { line: "decking" } })).status).toBe(201);
  });

  it("feeds the job's waste to the takeoff's order quantities (FX03's 10%), keeps the customer prices, and says which waste it used", async () => {
    const fx03 = fixture<{ expectMaterialSquares: string; lines: Array<{ expectUnits: string }> }>("fx03-quantities.json");
    const before = (await get(w.ownerA, insp(fx03Job, ""))).body;
    expect(before.takeoff.waste.source).toBe("company");
    expect(before.takeoff.waste.known).toBe(false);
    expect(shingles(before).known).toBe(false);

    expect((await post(w.ownerA, insp(fx03Job, "/waste"), { percent: "10", reason: "synthetic: FX03 waste" })).status).toBe(201);
    const after = (await get(w.ownerA, insp(fx03Job, ""))).body;
    expect(after.takeoff.waste).toMatchObject({ source: "job", known: true, percent: "10" });
    expect(shingles(after)).toMatchObject({ known: true, value: { units: fx03.lines[0]!.expectUnits, withWaste: fx03.expectMaterialSquares } });
    // Customer prices still come from the standard settings run.
    expect(after.takeoff.lines).toEqual(before.takeoff.lines);
    expect(after.takeoff.total).toEqual(before.takeoff.total);
  });

  it("names the job's entered waste in each order line's provenance, not QTY-3", async () => {
    const v = (await get(w.ownerA, insp(fx03Job, ""))).body;
    expect(v.takeoff.waste.source).toBe("job");
    const lines = v.takeoff.materials as Array<{ key: string; provenance: { constants: string[] } }>;
    const shingleLine = lines.find((m) => m.key === "shingles")!;
    expect(shingleLine.provenance.constants).toContain("job waste (entered)");
    expect(shingleLine.provenance.constants).not.toContain("QTY-3");
    // A job with no waste of its own keeps the engine's provenance untouched.
    const plain = (await get(w.ownerA, insp(noWasteJob, ""))).body.takeoff.materials as Array<{ key: string; provenance: { constants: string[] } }>;
    expect(plain.find((m) => m.key === "shingles")!.provenance.constants).toContain("QTY-3");
  });

  it("keeps the P10 waste-twice warning when the job's waste is applied to an area typed as a report total that includes waste", async () => {
    const spec = oneSection("2000", "6");
    spec.sections[0] = { ...spec.sections[0]!, roofLabel: "entered", roofIncludesWaste: true };
    const typed = await buildRoof(w, sales, "44 Rec Typed Ave", spec);
    const none = (await get(w.ownerA, insp(typed, ""))).body;
    expect(none.takeoff.warnings.some((x: { code: string }) => x.code === "waste-twice")).toBe(false);
    expect((await post(w.ownerA, insp(typed, "/waste"), { percent: "10", reason: "synthetic: waste over a typed total" })).status).toBe(201);
    const after = (await get(w.ownerA, insp(typed, ""))).body;
    expect(after.takeoff.warnings.some((x: { code: string; line?: string }) => x.code === "waste-twice" && x.line === "shingles")).toBe(true);
    // `complete` is the labor completeness (every in-scope section priced), which no waste changes: the job's waste never makes Measure read ready.
    expect(after.takeoff.complete).toBe(none.takeoff.complete);
  });

  it("reads a job with no waste of its own from the company setting: source company, unknown while QTY-3 is unset", async () => {
    const v = (await get(w.ownerA, insp(noWasteJob, ""))).body;
    expect(v.takeoff.waste.source).toBe("company");
    expect(v.takeoff.waste.known).toBe(false);
    expect(shingles(v).known).toBe(false);
  });
});
