import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, hasDatabase, type Member, newProject, type World } from "./helpers";
import { paymentApiWorld } from "./payment-api-helpers";
import { oneSection } from "./quote-helpers";

// A48a part 3: GET /api/quality/draft-vs-measured (measurement.read). Draft against measured roof area per job and per roof, each with its
// label; a difference only when both are known; unknown stays unknown. Synthetic data only.
interface Side { roofAreaSqFt: string | null; label: string | null }
interface Roof { sectionId: string; name: string; draft: Side & { pitch: string | null }; measured: Side; differenceSqFt: string | null; differencePercent: string | null }
interface Job { jobId: string; jobNumber: string; draft: Side; measured: Side; differenceSqFt: string | null; differencePercent: string | null; roofs: Roof[]; studio: { roofAreaSqFt: string | null; label: string | null } | null }

describe.skipIf(!hasDatabase)("A48a part 3: draft against measured", () => {
  let w: World;
  let sales: Member;
  let gc: Member;
  const built = {} as Record<"both" | "noDraft" | "noMeasured" | "twoDrafts" | "studio" | "deleted" | "other", { projectId: string; sections: Record<string, string> }>;
  const get = (m: Member | null) => w.request(m, "GET", "/api/quality/draft-vs-measured");
  const jobOf = (jobs: Job[], id: string) => jobs.find((j) => j.jobId === id)!;
  const draft = (sectionId: string, kind: string, value: string, label: "draft" | "inferred" = "draft", producedAgo = "0 days") =>
    w.pool.query("insert into section_draft_value (company_id, section_id, kind, value, label, source, produced_at) select company_id, id, $2, $3, $4, 'synthetic draft', now() - $5::interval from roof_section where id = $1", [sectionId, kind, value, label, producedAgo]);

  beforeAll(async () => {
    w = await paymentApiWorld("a48adm");
    sales = await w.addMember(w.companyA, "estimator", "sales@dm-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@dm-a.test");
    const spec = (sqFt: string | undefined) => {
      const s = oneSection("2200", "6.00");
      if (sqFt === undefined) delete s.sections[0]!.roofSqFt; else s.sections[0]!.roofSqFt = sqFt;
      return s;
    };
    const make = async (k: keyof typeof built, sqFt: string | undefined, owner: Member = w.ownerA) => {
      const b = await buildRoof(w, owner, `${k} Draft Rd`, spec(sqFt), owner);
      built[k] = { projectId: b.projectId, sections: b.sections };
    };
    await make("both", "2200");
    await make("noDraft", "2200");
    await make("noMeasured", undefined);
    await make("twoDrafts", "1000");
    await make("studio", "2200");
    await make("deleted", "2200");
    await make("other", "2200", w.ownerB);
    await draft(built.both!.sections.A!, "roof_area", "2100.00");
    await draft(built.both!.sections.A!, "pitch", "5.00");
    await draft(built.noMeasured!.sections.A!, "roof_area", "1800.00", "inferred");
    await draft(built.twoDrafts!.sections.A!, "roof_area", "400.00");
    await draft(built.twoDrafts!.sections.A!, "roof_area", "500.00");
    await draft(built.twoDrafts!.sections.A!, "pitch", "5.00");
    await draft(built.twoDrafts!.sections.A!, "pitch", "6.00");
    // Inserted last but produced a day earlier: the latest by produced_at still wins, not the latest insert.
    await draft(built.twoDrafts!.sections.A!, "roof_area", "300.00", "inferred", "1 day");
    await draft(built.studio!.sections.A!, "roof_area", "2000.00");
    await draft(built.deleted!.sections.A!, "roof_area", "2000.00");
    await draft(built.other!.sections.A!, "roof_area", "2000.00");
    // A studio import's own roof-area line is a second source, never mixed into draft or measured.
    const forced = async (sql: string, p: unknown[] = []) => {
      const c = await w.pool.connect();
      try { await c.query("set session_replication_role = replica"); await c.query(sql, p); } finally { await c.query("reset session_replication_role"); c.release(); }
    };
    await forced(
      `insert into studio_import (id, company_id, project_id, property_id, blob_key, sha256, byte_size, file_name, studio_format, studio_version, studio_name, house_source, studio_tier, imported_by)
       select '00000000-0000-4000-8000-0000000000a1', company_id, id, property_id, 'blob/studio', repeat('b', 64), 10, 'house.json', 'rooftec-studio-project', 1, 'Synthetic house', 'preset', 'desk', $2 from project where id = $1`,
      [built.studio!.projectId, w.ownerA.userId],
    );
    await forced(
      `insert into studio_import_line (company_id, import_id, seq, kind, value, studio_value, unit, label) values
         ($1, '00000000-0000-4000-8000-0000000000a1', 0, 'roof_area', 2300.00, 2300.00, 'sq_ft', 'draft'),
         ($1, '00000000-0000-4000-8000-0000000000a1', 1, 'pitch', 5.00, 5.00, 'in12', 'draft')`,
      [w.companyA],
    );
    await forced("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [built.deleted!.projectId, w.ownerA.userId]);
  }, 300_000);
  afterAll(async () => { await w?.close(); });

  it("a roof with a draft and a measured area shows both, their labels and the difference", async () => {
    const r = await get(w.ownerA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const j = jobOf(r.body.jobs, built.both!.projectId);
    expect(j.jobNumber).toMatch(/^P-/);
    expect(j.draft).toEqual({ roofAreaSqFt: "2100.00", label: "draft" });
    expect(j.measured).toEqual({ roofAreaSqFt: "2200.00", label: "measured" });
    expect(j.differenceSqFt).toBe("100.00");
    expect(j.differencePercent).toBe("4.8");
    expect(j.roofs).toHaveLength(1);
    expect(j.roofs[0]).toMatchObject({ sectionId: built.both!.sections.A, draft: { roofAreaSqFt: "2100.00", label: "draft", pitch: "5.00" }, measured: { roofAreaSqFt: "2200.00", label: "measured" }, differenceSqFt: "100.00", differencePercent: "4.8" });
    expect(j.studio).toBeNull();
  });

  it("unknown stays unknown: no draft or no measurement gives no difference, never 0", async () => {
    const jobs = (await get(w.ownerA)).body.jobs;
    const nd = jobOf(jobs, built.noDraft!.projectId);
    expect(nd.draft).toEqual({ roofAreaSqFt: null, label: null });
    expect(nd.measured.roofAreaSqFt).toBe("2200.00");
    expect(nd.differenceSqFt).toBeNull();
    expect(nd.differencePercent).toBeNull();
    expect(nd.roofs[0]!.draft.pitch).toBeNull();
    const nm = jobOf(jobs, built.noMeasured!.projectId);
    expect(nm.draft).toEqual({ roofAreaSqFt: "1800.00", label: "inferred" });
    expect(nm.measured).toEqual({ roofAreaSqFt: null, label: null });
    expect(nm.differenceSqFt).toBeNull();
    expect(nm.roofs[0]!.differencePercent).toBeNull();
  });

  it("a re-run draft replaces the older one (latest produced_at per section and kind, not the sum); the pitch is the latest too", async () => {
    const j = jobOf((await get(w.ownerA)).body.jobs, built.twoDrafts!.projectId);
    expect(j.roofs[0]!.draft).toEqual({ roofAreaSqFt: "500.00", label: "draft", pitch: "6.00" });
    expect(j.differenceSqFt).toBe("500.00");
    expect(j.differencePercent).toBe("100.0");
  });

  it("a studio import's own roof-area line is a second source line, kept apart from draft and measured", async () => {
    const j = jobOf((await get(w.ownerA)).body.jobs, built.studio!.projectId);
    expect(j.studio).toMatchObject({ roofAreaSqFt: "2300.00", label: "draft" });
    expect(j.draft.roofAreaSqFt).toBe("2000.00");
    expect(j.measured.roofAreaSqFt).toBe("2200.00");
  });

  it("a deleted job and another company's jobs are left out", async () => {
    const a = (await get(w.ownerA)).body.jobs as Job[];
    expect(a.find((j) => j.jobId === built.deleted!.projectId)).toBeUndefined();
    expect(a.find((j) => j.jobId === built.other!.projectId)).toBeUndefined();
    const b = (await get(w.ownerB)).body.jobs as Job[];
    expect(b.map((j) => j.jobId)).toEqual([built.other!.projectId]);
  });

  it("follows measurement.read and carries no money keys or accuracy wording", async () => {
    for (const m of [sales, gc]) expect((await get(m)).status, m.email).toBe(200);
    expect((await get(w.crewA)).status).toBe(403);
    expect((await get(null)).status).toBe(401);
    expect(JSON.stringify((await get(w.ownerA)).body)).not.toMatch(/cents|price|accura/i);
  });
});
