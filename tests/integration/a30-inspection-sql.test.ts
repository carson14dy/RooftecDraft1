import { randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, sha256 } from "./agreement-helpers";
import { buildRoof, hasDatabase, type Member, type World } from "./helpers";
import { executedAt, paymentApiWorld } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key, oneSection } from "./quote-helpers";

// A30 (migrations 075 and 076): inspection records at the database layer. Raw SQL as rooftec_app through the signed tenant
// context. Append-only chains with no fork, the role rules, the lock once a quote version is accepted (answers and findings
// only), a hidden condition's photo checked at commit, and the inspection photo stage left out of the closeout stages. Synthetic.

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;

describe.skipIf(!hasDatabase)("A30: inspection records in SQL (migrations 075, 076)", () => {
  let w: World;
  let allen: Member; // Project manager
  let jaran: Member; // the only General contractor
  const as = <T>(m: Member, fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, m, fn);
  const tryAs = (m: Member, sql: string, params: unknown[]) => as(m, (c) => attemptWithMessage(c, sql, params));
  const ownerPool = (sql: string, params: unknown[] = []) => w.pool.query(sql, params);

  /** A project with a one-section roof, not yet quoted. */
  const open = async (label: string) => {
    const b = await buildRoof(w, w.ownerA, `${label} Inspection Way`, oneSection("2000", "6.00"));
    return { projectId: b.projectId, sectionId: b.sections.A! };
  };

  /** A photo of a stage on a project, written as the database owner (a pending capture, or a synced one). */
  async function addPhoto(projectId: string, stage: string, synced = false): Promise<string> {
    const id = randomUUID();
    if (!synced) {
      await ownerPool(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256) values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6)`,
        [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id)],
      );
      return id;
    }
    const ev = await ownerPool(
      "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id",
      [w.companyA, id],
    );
    await ownerPool(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0].id],
    );
    return id;
  }

  const ANSWER = "insert into inspection_answer (company_id, project_id, line, answer, note, supersedes_id) values ($1, $2, $3, $4, $5, $6) returning id";
  const answerParams = (projectId: string, o: { line?: string; answer?: string; supersedes?: string | null } = {}) => [
    w.companyA, projectId, o.line ?? "layers", o.answer ?? "ok", null, o.supersedes ?? null,
  ];
  const answer = (m: Member, projectId: string, o: Parameters<typeof answerParams>[1] = {}) =>
    as(m, async (c) => (await c.query<{ id: string }>(ANSWER, answerParams(projectId, o))).rows[0]!.id);
  const tryAnswer = (m: Member, projectId: string, o: Parameters<typeof answerParams>[1] = {}) => tryAs(m, ANSWER, answerParams(projectId, o));

  const FINDING = "insert into inspection_finding (company_id, project_id, kind, note, retracted, supersedes_id) values ($1, $2, $3, $4, $5, $6) returning id";
  const findingParams = (projectId: string, o: { retracted?: boolean; supersedes?: string | null } = {}) => [
    w.companyA, projectId, "pre_existing_damage", "Synthetic: cracked chimney flashing", o.retracted ?? false, o.supersedes ?? null,
  ];
  const finding = (m: Member, projectId: string, o: Parameters<typeof findingParams>[1] = {}) =>
    as(m, async (c) => (await c.query<{ id: string }>(FINDING, findingParams(projectId, o))).rows[0]!.id);
  const tryFinding = (m: Member, projectId: string, o: Parameters<typeof findingParams>[1] = {}) => tryAs(m, FINDING, findingParams(projectId, o));

  const HIDDEN = "insert into hidden_condition (company_id, project_id, what, section_id, sheets, note, supersedes_id) values ($1, $2, $3, $4, $5, $6, $7) returning id";
  const LINK = "insert into inspection_photo (company_id, project_id, photo_id, line, finding_id, hidden_condition_id) values ($1, $2, $3, $4, $5, $6)";
  interface HiddenOver { what?: string; section?: string | null; sheets?: number | null; supersedes?: string | null; photo?: string | null }
  /** A hidden condition and its photo link in one transaction (the photo is checked at commit). */
  const hidden = async (m: Member, projectId: string, o: HiddenOver = {}) => {
    const photo = o.photo === undefined ? await addPhoto(projectId, "inspection") : o.photo;
    return as(m, async (c) => {
      const id = (await c.query<{ id: string }>(HIDDEN, [w.companyA, projectId, o.what ?? "soft_decking", o.section ?? null, o.sheets === undefined ? 3 : o.sheets, "Synthetic: soft near the chimney", o.supersedes ?? null])).rows[0]!.id;
      if (photo) await c.query(LINK, [w.companyA, projectId, photo, null, null, id]);
      return id;
    });
  };
  const failure = async (p: Promise<unknown>) => p.then(() => "no error", (e: { code?: string; message?: string }) => `${e.code}: ${e.message}`);

  const WASTE = "insert into project_waste (company_id, project_id, percent, reason) values ($1, $2, $3, $4) returning id";
  const tryWaste = (m: Member, projectId: string, percent: number | string = 12) => tryAs(m, WASTE, [w.companyA, projectId, percent, "Synthetic: cut-up valleys"]);

  beforeAll(async () => {
    w = await paymentApiWorld("a30sql");
    allen = await w.addMember(w.companyA, "project_manager", "allen@a30.test");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@a30.test");
  }, 240_000);
  afterAll(async () => w?.close());

  describe("the inspection stage", () => {
    it("is a photo stage the database accepts", async () => {
      const { projectId } = await open("Stage");
      const id = await addPhoto(projectId, "inspection");
      expect((await ownerPool("select stage::text as s from photo where id = $1", [id])).rows[0].s).toBe("inspection");
    });
  });

  describe("checklist answers: one chain per project and line, append-only", () => {
    it("takes a root, a correction that keeps the old row, and refuses a second root, a fork and a change of line", async () => {
      const { projectId } = await open("Chain");
      const first = await answer(w.ownerA, projectId, { line: "decking", answer: "ok" });
      expect(await tryAnswer(w.ownerA, projectId, { line: "decking", answer: "issue" })).toMatch(/^23505: /);
      const second = await answer(w.ownerA, projectId, { line: "decking", answer: "issue", supersedes: first });
      expect(await tryAnswer(w.ownerA, projectId, { line: "decking", answer: "not_inspected", supersedes: first })).toMatch(/^23505: /);
      expect(await tryAnswer(w.ownerA, projectId, { line: "gutters", answer: "ok", supersedes: second })).toMatch(/^23514: .*keeps the project and the line/);
      expect(await tryAnswer(w.ownerA, projectId, { line: "decking", supersedes: randomUUID() })).toMatch(/^23503: /);
      const rows = (await ownerPool("select id, supersedes_id, answer from inspection_answer where project_id = $1 order by created_at, id", [projectId])).rows;
      expect(rows.map((r) => r.answer).sort()).toEqual(["issue", "ok"]);
      expect(rows.find((r) => r.id === second)!.supersedes_id).toBe(first);
      // A correction on another project's line is another chain.
      const other = await open("Chain two");
      expect(await tryAnswer(w.ownerA, other.projectId, { line: "decking", supersedes: first })).toMatch(/^23514: /);
    });

    it("refuses an unknown line or answer, and every update, delete and truncate (even the owner's)", async () => {
      const { projectId } = await open("Shape");
      expect(await tryAnswer(w.ownerA, projectId, { line: "chimney" })).toMatch(/^23514: /);
      expect(await tryAnswer(w.ownerA, projectId, { answer: "great" })).toMatch(/^23514: /);
      const id = await answer(w.ownerA, projectId);
      expect(await tryAs(w.ownerA, "update inspection_answer set answer = 'issue' where id = $1", [id])).toMatch(/^42501: /);
      expect(await tryAs(w.ownerA, "delete from inspection_answer where id = $1", [id])).toMatch(/^42501: /);
      // The database owner is held to it too: the append-only triggers answer in its place.
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        expect(await attemptWithMessage(c, "truncate inspection_answer")).toMatch(/^42501: .*append-only/);
        expect(await attemptWithMessage(c, "update inspection_answer set answer = 'issue' where id = $1", [id])).toMatch(/^42501: .*append-only/);
      } finally {
        await c.query("rollback");
        c.release();
      }
    });

    it("takes a pending value as written: a note is optional, never a default", async () => {
      const { projectId } = await open("Note");
      const id = await answer(w.estimatorA, projectId);
      expect((await ownerPool("select note, created_by from inspection_answer where id = $1", [id])).rows[0]).toEqual({ note: null, created_by: w.estimatorA.userId });
    });
  });

  describe("findings: a correction or a retraction is a new row", () => {
    it("keeps the old row, takes a retraction that names its finding, and refuses a bare retraction and a fork", async () => {
      const { projectId } = await open("Finding");
      const first = await finding(w.estimatorA, projectId);
      expect(await tryFinding(w.estimatorA, projectId, { retracted: true })).toMatch(/^23514: /);
      const retraction = await finding(w.estimatorA, projectId, { retracted: true, supersedes: first });
      expect(await tryFinding(w.estimatorA, projectId, { supersedes: first })).toMatch(/^23505: /);
      expect((await ownerPool("select retracted from inspection_finding where id = $1", [retraction])).rows[0].retracted).toBe(true);
      expect((await ownerPool("select count(*)::int as n from inspection_finding where project_id = $1", [projectId])).rows[0].n).toBe(2);
      expect(await tryAs(w.ownerA, "delete from inspection_finding where id = $1", [first])).toMatch(/^42501: /);
    });
  });

  describe("roles", () => {
    it("lets the Owner/Admin, Sales, the Project manager and the General contractor write answers and findings (the roles a measurement write accepts), and refuses Crew", async () => {
      const { projectId } = await open("Roles");
      for (const [i, m] of [w.ownerA, w.estimatorA, allen, jaran].entries()) {
        const line = ["layers", "decking", "ventilation", "flashing"][i]!;
        expect(await tryAnswer(m, projectId, { line }), m.email).toBe("no error");
        expect(await tryFinding(m, projectId), m.email).toBe("no error");
      }
      expect(await tryAnswer(w.crewA, projectId, { line: "gutters" }), w.crewA.email).toMatch(/^42501: only an active Owner\/Admin, Sales, Project manager or General contractor/);
      expect(await tryFinding(w.crewA, projectId), w.crewA.email).toMatch(/^42501: /);
    });

    it("sets order waste for the Owner/Admin and the General contractor only, between 0 and 100, with a reason", async () => {
      const { projectId } = await open("Waste");
      expect(await tryWaste(w.ownerA, projectId, "12.50")).toBe("no error");
      expect(await tryWaste(jaran, projectId, 0)).toBe("no error");
      for (const m of [w.estimatorA, allen, w.crewA]) expect(await tryWaste(m, projectId), m.email).toMatch(/^42501: /);
      for (const bad of [-1, 100.01, 101]) expect(await tryWaste(w.ownerA, projectId, bad), String(bad)).toMatch(/^2(3514|2003): /);
      expect(await tryAs(w.ownerA, WASTE, [w.companyA, projectId, 10, "   "])).toMatch(/^23514: /);
      expect(await tryAs(w.ownerA, "insert into project_waste (company_id, project_id, percent) values ($1, $2, null)", [w.companyA, projectId])).toMatch(/^23502: /);
      const first = await as(w.ownerA, async (c) => (await c.query<{ id: string }>(WASTE, [w.companyA, projectId, 8, "Synthetic: first"])).rows[0]!.id);
      const latest = (await ownerPool("select id, percent::text as p from project_waste where project_id = $1 order by created_at desc, id desc limit 1", [projectId])).rows[0];
      expect(latest).toEqual({ id: first, p: "8.00" });
      expect(await tryAs(w.ownerA, "update project_waste set percent = 1 where id = $1", [first])).toMatch(/^42501: /);
    });
  });

  describe("hidden conditions: one current per job, and a photo", () => {
    it("is refused at commit without a linked photo, and accepted with one", async () => {
      const { projectId } = await open("Hidden");
      const msg = await failure(hidden(w.ownerA, projectId, { photo: null }));
      expect(msg).toMatch(/^RT409: hidden_photo_missing: /);
      expect((await ownerPool("select count(*)::int as n from hidden_condition where project_id = $1", [projectId])).rows[0].n).toBe(0);
      await hidden(w.ownerA, projectId);
      expect((await ownerPool("select count(*)::int as n from hidden_condition where project_id = $1", [projectId])).rows[0].n).toBe(1);
    });

    it("supersedes the last report, keeps it in the history, and refuses a second root, a fork and a negative sheet count", async () => {
      const { projectId, sectionId } = await open("Hidden chain");
      const first = await hidden(w.ownerA, projectId, { what: "soft_decking", sheets: null });
      expect((await ownerPool("select sheets from hidden_condition where id = $1", [first])).rows[0].sheets).toBeNull();
      expect(await failure(hidden(w.ownerA, projectId))).toMatch(/^23505: /);
      const second = await hidden(w.ownerA, projectId, { what: "extra_layer", section: sectionId, sheets: 0, supersedes: first });
      expect(await failure(hidden(w.ownerA, projectId, { supersedes: first }))).toMatch(/^23505: /);
      expect(await failure(hidden(w.ownerA, projectId, { supersedes: second, sheets: -1 }))).toMatch(/^23514: /);
      expect(await failure(hidden(w.ownerA, projectId, { what: "mold", supersedes: second }))).toMatch(/^23514: /);
      const rows = (await ownerPool("select id, supersedes_id from hidden_condition where project_id = $1", [projectId])).rows;
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.id === second).supersedes_id).toBe(first);
    });

    it("names a section of the job's own roof only", async () => {
      const mine = await open("Hidden section");
      const theirs = await open("Another section");
      expect(await failure(hidden(w.ownerA, mine.projectId, { section: theirs.sectionId }))).toMatch(/^23514: .*section of the job's own roof/);
      expect(await failure(hidden(w.ownerA, mine.projectId, { section: mine.sectionId }))).toBe("no error");
    });

    it("is reported by the Owner/Admin or the assigned General contractor, not by Sales, the Project manager or Crew", async () => {
      const { projectId } = await open("Hidden roles");
      for (const m of [w.estimatorA, allen, w.crewA]) {
        expect(await failure(hidden(m, projectId)), m.email).toMatch(/^42501: /);
      }
    });
  });

  describe("inspection photos", () => {
    it("link a photo of the same project to exactly one of a line, a finding or a hidden condition", async () => {
      const a = await open("Photo link");
      const b = await open("Photo link other");
      const photoA = await addPhoto(a.projectId, "inspection");
      const photoB = await addPhoto(b.projectId, "inspection");
      const f = await finding(w.ownerA, a.projectId);
      const link = (m: Member, project: string, photo: string, line: string | null, finding: string | null, hid: string | null = null) =>
        tryAs(m, LINK, [w.companyA, project, photo, line, finding, hid]);
      expect(await link(w.ownerA, a.projectId, photoA, "decking", null)).toBe("no error");
      expect(await link(w.ownerA, a.projectId, photoA, null, f)).toBe("no error");
      expect(await link(w.ownerA, a.projectId, photoA, null, null)).toMatch(/^23514: /);
      expect(await link(w.ownerA, a.projectId, photoA, "decking", f)).toMatch(/^23514: /);
      expect(await link(w.ownerA, a.projectId, photoB, "decking", null)).toMatch(/^23514: .*same project/);
      expect(await link(w.ownerA, b.projectId, photoB, null, f)).toMatch(/^23514: .*finding of the same project/);
      expect(await link(w.ownerA, a.projectId, photoA, "roof", null)).toMatch(/^23514: /);
      // A required-stage photo may be linked too: the link is about the project, not the stage.
      expect(await link(w.estimatorA, a.projectId, await addPhoto(a.projectId, "before_work"), "access", null)).toBe("no error");
      expect(await link(allen, a.projectId, photoA, "gutters", null)).toBe("no error");
      expect(await link(w.crewA, a.projectId, photoA, "layers", null)).toMatch(/^42501: /);
      // A link is written once and never changes.
      await as(w.ownerA, (c) => c.query(LINK, [w.companyA, a.projectId, photoA, "layers", null, null]));
      expect(await link(w.ownerA, a.projectId, photoA, "layers", null)).toMatch(/^23505: /);
      expect(await tryAs(w.ownerA, "delete from inspection_photo where project_id = $1", [a.projectId])).toMatch(/^42501: /);
    });
  });

  describe("the lock after acceptance", () => {
    it("refuses answers and findings with RT409 once the project has an accepted quote version, and still takes a photo link, a hidden condition and waste", async () => {
      const e = await executedAt(w, "10000.00");
      const before = await open("Before the lock");
      expect(await tryAnswer(w.ownerA, before.projectId)).toBe("no error");
      // The accepted version's project.
      expect(await tryAnswer(w.ownerA, e.projectId)).toMatch(/^RT409: locked_after_acceptance:/);
      expect(await tryAnswer(allen, e.projectId, { line: "access" })).toMatch(/^RT409: locked_after_acceptance:/);
      expect(await tryFinding(w.ownerA, e.projectId)).toMatch(/^RT409: locked_after_acceptance:/);
      expect(await tryFinding(w.estimatorA, e.projectId)).toMatch(/^RT409: locked_after_acceptance:/);
      // The lock is the same for the database owner: no session writes a checklist line past acceptance.
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        expect(await attemptWithMessage(c, ANSWER, answerParams(e.projectId))).toMatch(/^RT409: locked_after_acceptance:/);
      } finally {
        await c.query("rollback");
        c.release();
      }
      // Not locked: a photo link on a line, a hidden condition (with its photo) and waste.
      const photo = await addPhoto(e.projectId, "inspection");
      expect(await tryAs(w.ownerA, LINK, [w.companyA, e.projectId, photo, "decking", null, null])).toBe("no error");
      expect(await failure(hidden(w.ownerA, e.projectId))).toBe("no error");
      expect(await tryWaste(w.ownerA, e.projectId, 10)).toBe("no error");
      // Another project of the same company is not locked by it.
      expect(await tryAnswer(w.ownerA, before.projectId, { line: "gutters" })).toBe("no error");
    });
  });

  describe("completion records: the inspection stage is not a required closeout stage", () => {
    const COMPLETION =
      "insert into completion_record (company_id, project_id, kind, idempotency_key, request_sha256, completed_on) values ($1, $2, 'physical', $3, $4, (select (now() at time zone c.time_zone)::date from company c where c.id = $1)) returning id";
    const complete = (projectId: string) => tryAs(w.ownerA, COMPLETION, [w.companyA, projectId, key("close"), sha256("synthetic-request")]);

    it("completes with the four required stages and no inspection photo, and does not count an inspection photo for a required stage", async () => {
      const e = await executedAt(w, "10000.00");
      for (const s of STAGES.slice(0, 3)) await addPhoto(e.projectId, s, true);
      await addPhoto(e.projectId, "inspection", true);
      expect(await complete(e.projectId)).toMatch(/^RT409: missing_stage_photo:finished_cleanup:/);
      await addPhoto(e.projectId, "finished_cleanup", true);
      expect(await complete(e.projectId)).toBe("no error");

      const plain = await executedAt(w, "11000.00");
      for (const s of STAGES) await addPhoto(plain.projectId, s, true);
      expect(await complete(plain.projectId)).toBe("no error");
    });

    it("keeps the General contractor's physical completion from 037", async () => {
      const e = await executedAt(w, "12000.00");
      for (const s of STAGES) await addPhoto(e.projectId, s, true);
      expect(await complete(e.projectId)).toBe("no error");
      expect(await tryAs(jaran, COMPLETION, [w.companyA, e.projectId, key("close"), sha256("synthetic-request")])).not.toMatch(/only an active Owner\/Admin records completion/);
    });
  });

  // Last: it adds a second General contractor, which changes the job-scope rule from "every job" to "the jobs assigned to him".
  describe("the General contractor and the job-scope rules", () => {
    it("with one General contractor in the company: his photo link and hidden condition are refused on an unassigned job and accepted on an assigned one", async () => {
      const { projectId, sectionId } = await open("Jaran job");
      const photo = await addPhoto(projectId, "inspection");
      const link = (p: string) => tryAs(jaran, LINK, [w.companyA, p, photo, "ventilation", null, null]);
      expect(await link(projectId)).toMatch(/^42501: not_assigned: /);
      expect(await failure(hidden(jaran, projectId, { section: sectionId }))).toMatch(/^42501: /);
      // One General contractor works every job's order waste (the "count" rule), but only assigned jobs take his photos and reports.
      expect(await tryWaste(jaran, projectId, 7)).toBe("no error");

      await as(w.ownerA, (c) =>
        c.query("insert into project_gc_assignment (company_id, project_id, membership_id, assigned_by) values ($1, $2, $3, $4)", [w.companyA, projectId, jaran.membershipId, w.ownerA.userId]));
      expect(await link(projectId)).toBe("no error");
      expect(await failure(hidden(jaran, projectId, { section: sectionId }))).toBe("no error");
      // His assignment is to this job only.
      const elsewhere = await open("Not Jaran's");
      expect(await failure(hidden(jaran, elsewhere.projectId))).toMatch(/^42501: /);
    });

    it("with two General contractors: waste follows the assignment", async () => {
      const kai = await w.addMember(w.companyA, "general_contractor", "kai@a30.test");
      const { projectId } = await open("Two GCs");
      expect(await tryWaste(jaran, projectId, 9)).toMatch(/^42501: not_assigned: /);
      expect(await tryWaste(kai, projectId, 9)).toMatch(/^42501: not_assigned: /);
      expect(await tryWaste(w.ownerA, projectId, 9)).toBe("no error");
      await as(w.ownerA, (c) =>
        c.query("insert into project_gc_assignment (company_id, project_id, membership_id, assigned_by) values ($1, $2, $3, $4)", [w.companyA, projectId, kai.membershipId, w.ownerA.userId]));
      expect(await tryWaste(kai, projectId, 9)).toBe("no error");
      expect(await tryWaste(jaran, projectId, 9)).toMatch(/^42501: not_assigned: /);
    });
  });

  describe("tenancy", () => {
    it("keeps company B out of company A's inspection records", async () => {
      const { projectId } = await open("Tenancy");
      await answer(w.ownerA, projectId);
      const seen = await as(w.ownerB, async (c) => (await c.query("select 1 from inspection_answer")).rowCount);
      expect(seen).toBe(0);
      expect(await tryAs(w.ownerB, ANSWER, [w.companyA, projectId, "layers", "ok", null, null])).toMatch(/^42501: /);
    });
  });
});
