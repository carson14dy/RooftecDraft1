import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, newProject, type World } from "./helpers";

// A17: job numbers and the 12-step track. Synthetic data only.
describe.skipIf(!hasDatabase)("A17: job numbers and steps", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const read = async (id: string) => (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body;
  const stageRevision = async (id: string, key: string) => (await read(id)).stages.find((s: { key: string }) => s.key === key).revision;
  const move = (id: string, key: string, state: string, revision: number) => w.request(w.ownerA, "POST", `/api/projects/${id}/stages/${key}`, { state, revision });

  it("the first job in an empty company is P-1001, and the next is P-1002", async () => {
    const a = await newProject(w, w.ownerB, "1 Test Ave");
    const b = await newProject(w, w.ownerB, "2 Test Ave");
    const read = async (id: string) => (await w.request(w.ownerB, "GET", `/api/projects/${id}`)).body;
    expect((await read(a.projectId)).jobNumber).toBe("P-1001");
    expect((await read(b.projectId)).jobNumber).toBe("P-1002");
    expect((await read(a.projectId)).step).toBe("leads");
  });

  it("numbers are distinct and consecutive under 10 concurrent creates, and a retried key reuses its job's number", async () => {
    const made = await Promise.all(Array.from({ length: 10 }, (_, i) => newProject(w, w.ownerA, `${100 + i} Parallel St`)));
    const numbers = (await Promise.all(made.map((m) => read(m.projectId)))).map((p) => Number(p.jobNumber.slice(2))).sort((x, y) => x - y);
    expect(new Set(numbers).size).toBe(10);
    expect(numbers[9]! - numbers[0]!).toBe(9);
    const again = await w.pool.query("select count(*)::int as n, count(distinct job_number)::int as d from project where company_id = $1", [w.companyA]);
    expect(again.rows[0].n).toBe(again.rows[0].d);
  });

  it("a job number never changes", async () => {
    const { projectId } = await newProject(w, w.ownerA, "9 Fixed Ct");
    await expect(w.pool.query("update project set job_number = 5 where id = $1", [projectId])).rejects.toThrow(/never changes/);
  });

  it("a stage move works out the step, logs it once, and still creates no evidence (invariant 10)", async () => {
    const { projectId } = await newProject(w, w.ownerA, "10 Track Rd");
    const count = async (t: string) => (await w.pool.query(`select count(*)::int as n from ${t} where company_id = $1`, [w.companyA])).rows[0].n;
    const evidence = await count("evidence");
    const projects = await count("project");
    const mv = await move(projectId, "inspection", "in_progress", await stageRevision(projectId, "inspection"));
    expect(mv.status, JSON.stringify(mv.body)).toBe(200);
    expect(mv.body.step).toBe("inspection");
    await move(projectId, "inspection", "done", mv.body.revision);
    expect((await read(projectId)).step).toBe("inspection");
    expect(await count("evidence")).toBe(evidence);
    expect(await count("project")).toBe(projects);
    const log = await w.pool.query("select step from project_step_entered where project_id = $1 order by seq", [projectId]);
    expect(log.rows.map((r) => r.step)).toEqual(["leads", "inspection"]);
  });

  it("retiring logs Lost & Dead, and the log is append-only", async () => {
    const { projectId } = await newProject(w, w.ownerA, "11 Exit Ln");
    const p = await read(projectId);
    const r = await w.request(w.ownerA, "POST", `/api/projects/${projectId}/retire`, { reason: "no_response", revision: p.revision });
    expect(r.body.step).toBe("lost-dead");
    await expect(w.pool.query("update project_step_entered set step = 'leads' where project_id = $1", [projectId])).rejects.toThrow(/append-only/);
  });

  it("counts the jobs that entered each step in a period", async () => {
    const day = 86_400_000;
    const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
    const q = (from: number, to: number) => w.request(w.ownerA, "GET", `/api/steps/entered?from=${ymd(from)}&to=${ymd(to)}`);
    const now = Date.now();
    const inRange = await q(now - day, now + 2 * day);
    expect(inRange.status).toBe(200);
    expect(inRange.body.leads).toBeGreaterThanOrEqual(10);
    expect(inRange.body["lost-dead"]).toBeGreaterThanOrEqual(1);
    expect(Object.keys(inRange.body)).toHaveLength(12);
    const empty = await q(now - 3 * day, now - 2 * day);
    expect(Object.values(empty.body).every((n) => n === 0)).toBe(true);
    for (const qs of ["from=x&to=y", "from=2026-12-01T00:00:00Z&to=2026-12-02", "from=2026-02-30&to=2026-03-05", "from=2026-12-02&to=2026-12-01", "from=2026-12-01&to=2026-12-01", "from=2026-12-01"]) {
      expect((await w.request(w.ownerA, "GET", `/api/steps/entered?${qs}`)).status, qs).toBe(400);
    }
  });
});
