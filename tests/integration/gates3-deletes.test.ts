import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, newProject, type World } from "./helpers";
import { executedAt, paymentApiWorld } from "./payment-api-helpers";

// Gates 3, deletes: deleting an open job warns (index.delete_not_retired) and, once acknowledged, retires and deletes it in one step. An executed
// agreement is still refused first (no warning). (Delete for good keeps its refusal: tests/integration/a47-purge.test.ts.) Synthetic data.
describe.skipIf(!hasDatabase)("Gates 3: deleting an open job", () => {
  let w: World;
  const del = (id: string, b: Record<string, unknown> = {}) => w.request(w.ownerA, "POST", `/api/index/jobs/${id}/delete`, { idempotencyKey: `g3-${randomUUID()}`, ...b });
  const state = async (id: string) => (await w.pool.query("select status::text as status, retirement_reason::text as reason, lead_class_reason, deleted_at from project where id = $1", [id])).rows[0];

  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => w?.close());

  it("without Acknowledge: 409 acknowledge_required, nothing written; with it: retired and deleted, recorded, in the history", async () => {
    const { projectId } = await newProject(w, w.ownerA, "480 Open Delete Ln");
    const first = await del(projectId, { note: "wrong lead" });
    expect([first.status, first.body.error]).toEqual([409, "acknowledge_required"]);
    expect(first.body.warnings[0]).toMatchObject({ key: "index.delete_not_retired", text: "This job is still open. Deleting it retires it first, then deletes it; it can be restored." });
    expect(await state(projectId)).toMatchObject({ status: "open", deleted_at: null });
    expect((await w.pool.query("select 1 from warning_ack where project_id = $1", [projectId])).rowCount).toBe(0);

    const ok = await del(projectId, { note: "wrong lead", acknowledge: [first.body.warnings[0].fingerprint] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.job).toMatchObject({ id: projectId, status: "retired", deleted: true });
    expect(await state(projectId)).toMatchObject({ status: "retired", reason: "other", lead_class_reason: "No reason given (warning acknowledged)." });
    expect((await w.pool.query("select warning_key from warning_ack where project_id = $1", [projectId])).rows).toEqual([{ warning_key: "index.delete_not_retired" }]);
    const h = await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`);
    expect(h.body.history.some((x: { record: string }) => x.record.startsWith("Warning acknowledged"))).toBe(true);
    // Restore brings it back to the Archive, still retired.
    const r = await w.request(w.ownerA, "POST", `/api/index/jobs/${projectId}/restore`, { idempotencyKey: `g3-${randomUUID()}` });
    expect(r.body.job).toMatchObject({ status: "retired", deleted: false });
  });

  it("a reason named in the request is the retirement reason; a bad one is a 400", async () => {
    const { projectId } = await newProject(w, w.ownerA, "481 Open Delete Ln");
    expect((await del(projectId, { reason: "nonsense" })).status).toBe(400);
    const first = await del(projectId, { reason: "duplicate" });
    const ok = await del(projectId, { reason: "duplicate", acknowledge: [first.body.warnings[0].fingerprint] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(await state(projectId)).toMatchObject({ status: "retired", reason: "duplicate" });
  });

  it("a job already retired is deleted with no warning", async () => {
    const { projectId } = await newProject(w, w.ownerA, "482 Retired Delete Ln");
    const revision = (await w.pool.query("select revision from project where id = $1", [projectId])).rows[0].revision;
    expect((await w.request(w.ownerA, "POST", `/api/projects/${projectId}/retire`, { reason: "no_response", revision })).status).toBe(200);
    expect((await del(projectId)).status).toBe(201);
  });
});

describe.skipIf(!hasDatabase)("Gates 3: the executed agreement is refused first", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("g3del");
  }, 240_000);
  afterAll(async () => w?.close());

  it("an executed agreement: 409 agreement_executed, no warning, nothing written, even with a fingerprint", async () => {
    const job = await executedAt(w, "7000.00");
    const r = await w.request(w.ownerA, "POST", `/api/index/jobs/${job.projectId}/delete`, { idempotencyKey: `g3-${randomUUID()}`, acknowledge: ["x".repeat(64)] });
    expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "agreement_executed"]);
    expect(r.body.warnings).toBeUndefined();
    expect((await w.pool.query("select status::text as s, deleted_at from project where id = $1", [job.projectId])).rows[0]).toMatchObject({ s: "open", deleted_at: null });
    expect((await w.pool.query("select 1 from warning_ack where project_id = $1", [job.projectId])).rowCount).toBe(0);
  });
});
