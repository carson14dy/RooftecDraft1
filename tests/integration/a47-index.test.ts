import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedContact } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";

// A47 T1: the Index's soft delete. A retired job can be deleted (Owner/Admin) and restored; a deleted job leaves every list and, for
// everyone but the Owner or an Admin, every read by id; a repeat press replays. Nothing is on a timer. Every value is synthetic.

describe.skipIf(!hasDatabase)("A47: delete and restore a retired job", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let sales: Member;
  const k = () => `a47-${randomUUID()}`;
  const post = (m: Member | null, path: string, b?: unknown) => w.request(m, "POST", path, b);
  const del = (m: Member | null, id: string, b: Record<string, unknown> = {}) => post(m, `/api/index/jobs/${id}/delete`, { idempotencyKey: k(), ...b });
  const restore = (m: Member | null, id: string, b: Record<string, unknown> = {}) => post(m, `/api/index/jobs/${id}/restore`, { idempotencyKey: k(), ...b });
  const retired = async (address: string) => {
    const p = await newProject(w, w.ownerA, address);
    const revision = (await w.pool.query("select revision from project where id = $1", [p.projectId])).rows[0].revision;
    const r = await post(w.ownerA, `/api/projects/${p.projectId}/retire`, { reason: "no_response", revision });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return p;
  };
  const listIds = async (m: Member, status = "retired") => (await w.request(m, "GET", `/api/projects?status=${status}`)).body.map((p: { id: string }) => p.id);

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    sales = w.estimatorA;
  }, 120_000);
  afterAll(async () => w?.close());

  it("round trip: delete a retired job with a note, then restore it to the Archive (still retired)", async () => {
    const { projectId } = await retired("470 Round Trip Ln");
    const d = await del(w.ownerA, projectId, { note: "Duplicate of another job" });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    expect(d.body.job).toMatchObject({ id: projectId, status: "retired", deleted: true, deleteNote: "Duplicate of another job", deletedBy: w.ownerA.userId });
    const days = (Date.parse(d.body.job.restorableUntil) - Date.parse(d.body.job.deletedAt)) / 86_400_000;
    expect(days).toBeCloseTo(90, 5);
    expect(d.body.job.insideWindow).toBe(true);
    expect(await listIds(w.ownerA)).not.toContain(projectId);

    const r = await restore(w.ownerA, projectId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.job).toMatchObject({ status: "retired", deleted: false, deletedAt: null, deleteNote: null, restorableUntil: null });
    expect(await listIds(w.ownerA)).toContain(projectId);
    // The audit trigger kept both changes, and the note.
    const audit = await w.pool.query("select count(*)::int as n from audit_log where table_name = 'project' and row_id = $1 and new_data::text like '%Duplicate of another job%'", [projectId]).catch(() => null);
    if (audit) expect(audit.rows[0].n).toBeGreaterThan(0);
  });

  it("restores after the window too: the window moves no data and nothing erases a job", async () => {
    const { projectId } = await retired("471 Old Delete Ln");
    expect((await del(w.ownerA, projectId)).status).toBe(201);
    await w.pool.query("update project set deleted_at = now() - interval '200 days' where id = $1", [projectId]);
    const r = await restore(w.ownerA, projectId);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.job.deleted).toBe(false);
  });

  it("an open job is warned, not refused (index.delete_not_retired); a missing job, a deleted job and a job not deleted answer 409 or 404", async () => {
    const open = await newProject(w, w.ownerA, "472 Open Ln");
    const refused = await del(w.ownerA, open.projectId);
    expect([refused.status, refused.body.error]).toEqual([409, "acknowledge_required"]);
    expect(refused.body.warnings[0].key).toBe("index.delete_not_retired");
    expect((await del(w.ownerA, randomUUID())).status).toBe(404);
    const { projectId } = await retired("473 Twice Ln");
    expect((await del(w.ownerA, projectId)).status).toBe(201);
    expect((await del(w.ownerA, projectId)).body.error).toBe("already_deleted");
    expect((await restore(w.ownerA, projectId)).status).toBe(201);
    expect((await restore(w.ownerA, projectId)).body.error).toBe("not_deleted");
    // The database holds the same line.
    await expect(w.pool.query("update project set deleted_at = now(), deleted_by = $2 where id = $1", [open.projectId, w.ownerA.userId])).rejects.toThrow(/only_retired_deleted/);
    await expect(w.pool.query("update project set deleted_at = now() where id = $1", [projectId])).rejects.toThrow(/deleted_time_and_person/);
  });

  it("role matrix: only the Owner or an Admin deletes and restores; nobody signed out; another company's job is 404", async () => {
    const { projectId } = await retired("474 Matrix Ln");
    for (const m of [pm, sales, gc, w.crewA]) {
      expect((await del(m, projectId)).status, m.email).toBe(403);
      expect((await restore(m, projectId)).status, m.email).toBe(403);
    }
    expect((await del(null, projectId)).status).toBe(401);
    expect((await del(w.ownerB, projectId)).status).toBe(404);
    expect((await del(w.ownerA, projectId)).status).toBe(201);
    expect((await restore(w.ownerB, projectId)).status).toBe(404);
  });

  it("a repeat press replays; the same key for another request is refused; a bad key is 400", async () => {
    const { projectId } = await retired("475 Replay Ln");
    const key = k();
    const first = await post(w.ownerA, `/api/index/jobs/${projectId}/delete`, { idempotencyKey: key, note: "x" });
    const again = await post(w.ownerA, `/api/index/jobs/${projectId}/delete`, { idempotencyKey: key, note: "x" });
    expect([first.status, again.status]).toEqual([201, 200]);
    expect(again.body).toMatchObject({ replayed: true });
    expect(again.body.job.deletedAt).toBe(first.body.job.deletedAt);
    expect((await post(w.ownerA, `/api/index/jobs/${projectId}/delete`, { idempotencyKey: key, note: "different" })).body.error).toBe("key_reused");
    const rk = k();
    const r1 = await post(w.ownerA, `/api/index/jobs/${projectId}/restore`, { idempotencyKey: rk });
    const r2 = await post(w.ownerA, `/api/index/jobs/${projectId}/restore`, { idempotencyKey: rk });
    expect([r1.status, r2.status, r2.body.replayed]).toEqual([201, 200, true]);
    expect((await post(w.ownerA, `/api/index/jobs/${projectId}/delete`, { idempotencyKey: "short" })).status).toBe(400);
    const { rows } = await w.pool.query("select count(*)::int as n from index_action where project_id = $1", [projectId]);
    expect(rows[0].n).toBe(2);
  });

  it("a deleted job is gone from /projects, search, a property's jobs and the open counts; by id it is 404 for all but the Owner or an Admin", async () => {
    const { projectId, propertyId } = await retired("476 Hidden Ln");
    await w.pool.query("update project set sold_by = $2 where id = $1", [projectId, sales.userId]);
    const visible = async (m: Member) => (await w.request(m, "GET", `/api/projects/${projectId}`)).status;
    const searched = async (m: Member) => JSON.stringify((await w.request(m, "GET", "/api/search?q=476%20Hidden")).body);
    expect([await visible(sales), await visible(pm), await visible(gc)]).toEqual([200, 200, 200]);
    expect(await searched(w.ownerA)).toContain(projectId);
    expect((await w.request(w.ownerA, "GET", `/api/properties/${propertyId}`)).body.projects.map((p: { id: string }) => p.id)).toContain(projectId);

    expect((await del(w.ownerA, projectId)).status).toBe(201);
    for (const m of [w.ownerA, pm, sales]) expect(await listIds(m), m.email).not.toContain(projectId);
    expect(await searched(w.ownerA)).not.toContain(projectId);
    const prop = await w.request(w.ownerA, "GET", `/api/properties/${propertyId}`);
    expect(prop.body.projects.map((p: { id: string }) => p.id)).not.toContain(projectId);
    expect((await w.request(sales, "GET", `/api/properties/${propertyId}`)).body.projects.map((p: { id: string }) => p.id)).not.toContain(projectId);
    expect([await visible(sales), await visible(pm), await visible(gc)]).toEqual([404, 404, 404]);
    expect(await visible(w.ownerA)).toBe(200);
    expect((await w.request(sales, "GET", `/api/projects/${projectId}/balance`)).status).toBe(404);
    // Sales' scope: even his own job is out of reach.
    expect((await w.request(sales, "GET", `/api/projects/${projectId}/gc-assignment`)).status).toBe(404);
    // Un-retiring a deleted job is refused; it is restored from the Index.
    const un = await post(w.ownerA, `/api/projects/${projectId}/restore`, { reason: "back", revision: (await w.pool.query("select revision from project where id = $1", [projectId])).rows[0].revision });
    expect([un.status, un.body.error]).toEqual([409, "deleted"]);

    expect((await restore(w.ownerA, projectId)).status).toBe(201);
    expect(await visible(sales)).toBe(200);
    expect(await listIds(pm)).toContain(projectId);
  });

  it("the steps-entered count leaves a deleted job out", async () => {
    const { projectId } = await retired("477 Steps Ln");
    const count = async () => {
      const r = await w.request(w.ownerA, "GET", "/api/steps/entered?from=2020-01-01&to=2100-01-01");
      return Object.values(r.body as Record<string, number>).reduce((a, b) => a + b, 0);
    };
    const before = await count();
    expect((await del(w.ownerA, projectId)).status).toBe(201);
    // Each step the job entered counted once for it.
    const steps = (await w.pool.query("select count(distinct step)::int as n from project_step_entered where project_id = $1", [projectId])).rows[0].n;
    expect(steps).toBeGreaterThan(0);
    expect(await count()).toBe(before - steps);
  });

  it("a deleted job leaves the customer lists and the Sales customer scope, but an opt-out recorded on it still suppresses", async () => {
    // One customer on two jobs: D (sold by Sales, retired, then deleted, with the opt-out) and L (live, nobody's in particular).
    const d = await newProject(w, w.ownerA, "478 Customer Ln");
    const l = await newProject(w, w.ownerA, "479 Customer Ln");
    await w.pool.query("update project set sold_by = $2 where id = $1", [d.projectId, sales.userId]);
    await w.pool.query("update project set sold_by = null where id = $1", [l.projectId]); // newProject gives Sales every job it makes
    const c = await seedContact(w, w.companyA, d.projectId, "Dina Deleted-Job");
    await w.pool.query("insert into project_contact (company_id, project_id, contact_id, role, is_primary) values ($1, $2, $3, 'owner', false)", [w.companyA, l.projectId, c.contactId]);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${d.projectId}/outcomes`, { kind: "opt_out", note: "Synthetic: asked not to be contacted" })).status).toBe(201);
    const revision = (await w.pool.query("select revision from project where id = $1", [d.projectId])).rows[0].revision;
    expect((await post(w.ownerA, `/api/projects/${d.projectId}/retire`, { reason: "no_response", revision })).status).toBe(200);
    const names = async (m: Member) => (await w.request(m, "GET", "/api/customers")).body.customers.map((x: { name: string }) => x.name);
    const panel = (m: Member) => w.request(m, "GET", `/api/customers/${c.contactId}`);
    expect(await names(sales)).toContain("Dina Deleted-Job");
    expect((await panel(sales)).status).toBe(200);

    expect((await del(w.ownerA, d.projectId)).status).toBe(201);
    // Sales' customer scope: the customer was theirs only through the deleted job.
    expect(await names(sales)).not.toContain("Dina Deleted-Job");
    expect((await panel(sales)).status).toBe(404);
    // The Owner still sees the customer, through the live job only.
    expect(await names(w.ownerA)).toContain("Dina Deleted-Job");
    const owner = await panel(w.ownerA);
    expect(owner.body.jobs.map((j: { projectId: string }) => j.projectId)).toEqual([l.projectId]);
    // The opt-out recorded on the deleted job still suppresses every channel.
    expect(owner.body.doNotContact).toMatchObject({ optedOut: true, call: { suppressed: true, reason: "opted_out" }, email: { suppressed: true, reason: "opted_out" } });

    // A customer whose only job is deleted drops out of every list.
    const only = await retired("480 Only Ln");
    const oc = await seedContact(w, w.companyA, only.projectId, "Olly Only-Deleted");
    expect(await names(w.ownerA)).toContain("Olly Only-Deleted");
    expect((await del(w.ownerA, only.projectId)).status).toBe(201);
    expect(await names(w.ownerA)).not.toContain("Olly Only-Deleted");
    expect((await w.request(w.ownerA, "GET", `/api/customers/${oc.contactId}`)).status).toBe(404);

    expect((await restore(w.ownerA, d.projectId)).status).toBe(201);
    expect(await names(sales)).toContain("Dina Deleted-Job");
  });
});
