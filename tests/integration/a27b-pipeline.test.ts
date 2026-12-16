import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { oneSection, prepared } from "./quote-helpers";

// A27b ticket 1: POST /api/pipeline/:id/move, and the Leads-step fields and the Archive on GET /api/pipeline. Synthetic data only.
// Readings (2026-12-10): a move writes stage statuses and one step-log entry, and nothing else but the audit trail; the token is the
// job's revision plus its stages' revisions (moveRevision on every row); Sales (Pipeline at Full) move up to Agreement and never past it.
describe.skipIf(!hasDatabase)("A27b: pipeline moves", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let sales: Member;
  const list = (m: Member, q = "") => w.request(m, "GET", `/api/pipeline${q}`);
  type Row = { id: string; step: string; moveRevision: number; lastContactAt?: string | null; nextVisitAt?: string | null };
  const row = async (m: Member, id: string, q = ""): Promise<Row> => ((await list(m, q)).body.rows as Row[]).find((r) => r.id === id)!;
  const fresh = async (name: string, owner: Member = w.ownerA) => (await newProject(w, owner, `${name} Move Rd`)).projectId;
  const move = async (m: Member, id: string, step: string, token?: number) =>
    w.request(m, "POST", `/api/pipeline/${id}/move`, { step, revision: token ?? (await row(w.ownerA, id)).moveRevision });
  const stages = async (id: string) =>
    Object.fromEntries((await w.pool.query("select stage_key, state from project_stage_status where project_id = $1", [id])).rows.map((r) => [r.stage_key, r.state]));
  const stepLog = async (id: string) => (await w.pool.query("select count(*)::int as n from project_step_entered where project_id = $1", [id])).rows[0].n as number;
  const setPipeline = (role: string, level: string) => w.request(w.ownerA, "POST", "/api/permissions/roles", { role, area: "pipeline", level });
  const TABLES = ["evidence", "photo", "job_document", "estimate_version", "agreement", "payment_event", "payment_document", "completion_record", "call_activity", "appointment", "project", "project_contact"];
  const counts = async () => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await w.pool.query(`select count(*)::int as n from ${t}`)).rows[0].n as number])));

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    sales = w.estimatorA;
  }, 240_000);
  afterAll(async () => {
    await w?.close();
  });

  it("the Owner moves a job forward and back; earlier stages stay as they are and are listed as open", async () => {
    const id = await fresh("owner");
    expect((await row(w.ownerA, id)).step).toBe("leads");
    const a = await move(w.ownerA, id, "quote");
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body).toMatchObject({ step: "quote", moved: true, writes: [{ stage: "quote", state: "in_progress" }], staysOpen: ["lead", "inspection"] });
    expect(await stages(id)).toMatchObject({ lead: "in_progress", inspection: "not_started", quote: "in_progress", agreement: "not_started" });
    expect((await row(w.ownerA, id)).step).toBe("quote");
    expect(a.body.moveRevision).toBe((await row(w.ownerA, id)).moveRevision);
    // Back: the in-progress quote stage is put back; the lead stage is left alone.
    const back = await move(w.ownerA, id, "inspection");
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(await stages(id)).toMatchObject({ lead: "in_progress", inspection: "in_progress", quote: "not_started" });
    // Back over a done stage is refused and names it.
    await w.pool.query("update project_stage_status set state = 'done' where project_id = $1 and stage_key = 'inspection'", [id]);
    expect((await move(w.ownerA, id, "agreement")).status).toBe(200);
    const refused = await move(w.ownerA, id, "leads");
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ error: "acknowledge_required", warnings: [{ key: "pipeline.move_resets_stage", values: { stage: "inspection" } }] });
    expect((await stages(id)).inspection).toBe("done");
    // A move never pays.
    const paid = await move(w.ownerA, id, "paid");
    expect(paid).toMatchObject({ status: 422, body: { reason: "needs_payment" } });
    expect((await stages(id)).paid).toBe("not_started");
    // Same step: nothing written, no step-log entry.
    const log = await stepLog(id);
    expect(await move(w.ownerA, id, "agreement")).toMatchObject({ status: 200, body: { moved: false, writes: [] } });
    expect(await stepLog(id)).toBe(log);
  });

  it("one move writes exactly one step-log entry, and creates no evidence, photo, document, quote, agreement or payment", async () => {
    const id = await fresh("evidence");
    const before = await counts();
    const log = await stepLog(id);
    const audit = (await w.pool.query("select count(*)::int as n from audit_event")).rows[0].n as number;
    const r = await move(w.ownerA, id, "agreement");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await counts()).toEqual(before);
    expect(await stepLog(id)).toBe(log + 1);
    expect((await w.pool.query("select step from project_step_entered where project_id = $1 order by seq desc limit 1", [id])).rows[0].step).toBe("agreement");
    expect((await w.pool.query("select count(*)::int as n from audit_event")).rows[0].n).toBeGreaterThan(audit);
  });

  it("the Project manager moves a job to any stage-reachable step, past Agreement too", async () => {
    const id = await fresh("pm");
    expect((await move(pm, id, "materials")).status).toBe(200);
    expect((await move(pm, id, "closeout")).status).toBe(200);
    expect((await row(pm, id)).step).toBe("closeout");
    expect((await move(pm, id, "install")).status).toBe(200);
  });

  it("Sales move nothing at their default permissions", async () => {
    const id = await fresh("sales-default");
    const r = await w.request(sales, "POST", `/api/pipeline/${id}/move`, { step: "inspection", revision: (await row(w.ownerA, id)).moveRevision });
    expect(r.status, JSON.stringify(r.body)).toBe(403);
    expect(await stages(id)).toMatchObject({ lead: "in_progress", inspection: "not_started" });
  });

  it("Sales with Pipeline at Full move up to Agreement and never past it, by a move or by the stage route", async () => {
    const id = await fresh("sales-full");
    expect((await setPipeline("estimator", "full")).status).toBe(201);
    try {
      expect((await move(sales, id, "agreement")).status).toBe(200);
      for (const step of ["materials", "install", "closeout", "paid", "follow-up"]) {
        const r = await move(sales, id, step);
        expect(r.status, step).toBe(403);
        expect(r.body.error).toBe("forbidden");
        expect(r.body.message).toMatch(/up to Agreement/);
      }
      expect(await stages(id)).toMatchObject({ agreement: "in_progress", materials: "not_started", paid: "not_started" });
      expect((await move(sales, id, "inspection")).status).toBe(200); // back to an earlier step is allowed
      // The stage route asks the same gate.
      const detail = (await w.request(sales, "GET", `/api/projects/${id}`)).body.stages as { key: string; revision: number }[];
      const rev = (k: string) => detail.find((s) => s.key === k)!.revision;
      for (const k of ["materials", "install", "closeout", "paid"]) {
        const r = await w.request(sales, "POST", `/api/projects/${id}/stages/${k}`, { state: "in_progress", revision: rev(k) });
        expect(r.status, k).toBe(403);
        expect(r.body.message).toMatch(/up to Agreement/);
      }
      expect((await w.request(sales, "POST", `/api/projects/${id}/stages/agreement`, { state: "done", revision: rev("agreement") })).status).toBe(200);
    } finally {
      expect((await setPipeline("estimator", "read")).status).toBe(201);
    }
  });

  it("the General contractor moves only a job already at Materials, Install or Closeout, to one of those three", async () => {
    const id = await fresh("gc");
    // A job at the Leads steps is not his to move, to anywhere.
    for (const step of ["leads", "inspection", "quote", "agreement", "materials", "install", "closeout", "paid", "lost-dead"]) {
      const r = await move(gc, id, step);
      expect(r.status, step).toBe(403);
      expect(r.body.error).toBe("forbidden");
    }
    expect(await stages(id)).toMatchObject({ lead: "in_progress", materials: "not_started" });
    expect((await move(pm, id, "materials")).status).toBe(200);
    // From Materials, only to the three.
    for (const step of ["leads", "inspection", "quote", "agreement", "paid", "follow-up", "lost-dead"]) expect((await move(gc, id, step)).status, step).toBe(403);
    expect((await move(gc, id, "install")).status).toBe(200);
    expect((await move(gc, id, "closeout")).status).toBe(200);
    expect((await move(gc, id, "install")).status).toBe(200);
    expect((await row(gc, id)).step).toBe("install");
    // The stage route stays limited to the same three stage keys.
    const detail = (await w.request(gc, "GET", `/api/projects/${id}`)).body.stages as { key: string; revision: number }[];
    const q = detail.find((s) => s.key === "quote")!;
    expect((await w.request(gc, "POST", `/api/projects/${id}/stages/quote`, { state: "done", revision: q.revision })).status).toBe(403);
    // Back past a done stage is refused for him as for anyone.
    await w.pool.query("update project_stage_status set state = 'done' where project_id = $1 and stage_key = 'install'", [id]);
    expect(await move(gc, id, "materials")).toMatchObject({ status: 409, body: { error: "acknowledge_required", warnings: [{ key: "pipeline.move_resets_stage" }] } });
    expect((await stages(id)).install).toBe("done");
  });

  // Express routes a trailing slash, an encoded letter in :key and any letter case to the stage handler; the role gate asks the decoded key there.
  const variants = (id: string, key: string) => {
    const enc = `%${key.charCodeAt(0).toString(16)}${key.slice(1)}`;
    return [`/api/projects/${id}/stages/${key}/`, `/api/projects/${id}/stages/${enc}`, `/api/Projects/${id}/Stages/${key}`];
  };

  it("Sales at Full cannot write a stage past Agreement by a trailing slash, an encoded key or another letter case", async () => {
    const id = await fresh("sales-variants");
    expect((await setPipeline("estimator", "full")).status).toBe(201);
    try {
      for (const key of ["materials", "install", "closeout", "paid"]) {
        for (const path of variants(id, key)) {
          const rev = ((await w.request(sales, "GET", `/api/projects/${id}`)).body.stages as { key: string; revision: number }[]).find((s) => s.key === key)!.revision;
          const r = await w.request(sales, "POST", path, { state: "in_progress", revision: rev });
          expect(r.status, path).toBe(403);
          expect(r.body.message, path).toMatch(/up to Agreement/);
        }
      }
      expect(await stages(id)).toMatchObject({ materials: "not_started", install: "not_started", closeout: "not_started", paid: "not_started" });
    } finally {
      expect((await setPipeline("estimator", "read")).status).toBe(201);
    }
  });

  it("the General contractor cannot write a stage outside Materials, Install and Closeout by any URL form (the path gate fails closed)", async () => {
    const id = await fresh("gc-variants");
    expect((await move(pm, id, "materials")).status).toBe(200);
    for (const key of ["lead", "inspection", "quote", "agreement", "paid"]) {
      for (const path of [`/api/projects/${id}/stages/${key}`, ...variants(id, key)]) {
        const rev = ((await w.request(gc, "GET", `/api/projects/${id}`)).body.stages as { key: string; revision: number }[]).find((s) => s.key === key)!.revision;
        const r = await w.request(gc, "POST", path, { state: "done", revision: rev });
        expect(r.status, path).toBe(403);
      }
    }
    expect(await stages(id)).toMatchObject({ lead: "in_progress", inspection: "not_started", quote: "not_started", agreement: "not_started", paid: "not_started" });
  });

  it("a stage written after the move's read cannot be reset by the move: 409, and the stage keeps its state", async () => {
    const id = await fresh("lost-update");
    expect((await move(w.ownerA, id, "install")).status).toBe(200);
    expect(await stages(id)).toMatchObject({ install: "in_progress" });
    const token = (await row(w.ownerA, id)).moveRevision;
    // A second connection sets Install done and holds the row until after the move has started: the move would plan Install back to not started.
    const other = await w.pool.connect();
    try {
      await other.query("begin");
      await other.query("update project_stage_status set state = 'done' where project_id = $1 and stage_key = 'install'", [id]);
      const pending = move(w.ownerA, id, "materials", token);
      await new Promise((r) => setTimeout(r, 700));
      await other.query("commit");
      const r = await pending;
      expect(r.status, JSON.stringify(r.body)).toBe(409);
      expect(r.body.error).toBe("stale_revision");
    } finally {
      other.release();
    }
    expect((await stages(id)).install).toBe("done");
  });

  it("a stage write and a move on one job at the same time never deadlock", async () => {
    const id = await fresh("no-deadlock");
    for (let i = 0; i < 6; i++) {
      const detail = (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body.stages as { key: string; revision: number }[];
      const tok = (await row(w.ownerA, id)).moveRevision;
      const rs = await Promise.all([
        w.request(w.ownerA, "POST", `/api/projects/${id}/stages/inspection`, { state: i % 2 ? "in_progress" : "not_started", revision: detail.find((s) => s.key === "inspection")!.revision }),
        w.request(pm, "POST", `/api/pipeline/${id}/move`, { step: i % 2 ? "leads" : "quote", revision: tok }),
      ]);
      for (const r of rs) expect([200, 409, 422], JSON.stringify(r.body)).toContain(r.status);
    }
  });

  it("Crew move nothing, and the unsigned move nothing", async () => {
    const id = await fresh("crew");
    expect((await w.request(w.crewA, "POST", `/api/pipeline/${id}/move`, { step: "quote", revision: 1 })).status).toBe(403);
    expect((await w.request(null, "POST", `/api/pipeline/${id}/move`, { step: "quote", revision: 1 })).status).toBe(401);
    expect(await stages(id)).toMatchObject({ inspection: "not_started" });
  });

  it("refuses Opportunity Leads, Proposal, Follow Up and Lost & Dead with their reasons, and a retired job", async () => {
    const id = await fresh("refuse");
    const why = async (step: string) => {
      const r = await move(w.ownerA, id, step);
      expect(r.status, step).toBe(422);
      return r.body.reason;
    };
    const warns = async (step: string) => {
      const r = await move(w.ownerA, id, step);
      expect(r.status, step).toBe(409);
      expect(r.body.error).toBe("acknowledge_required");
      return r.body.warnings[0].key;
    };
    expect(await why("opportunity-leads")).toBe("not_stage_step");
    expect(await why("proposal")).toBe("needs_quote");
    expect(await why("paid")).toBe("needs_payment");
    expect(await warns("follow-up")).toBe("pipeline.move_to_follow_up_before_closeout");
    expect(await warns("lost-dead")).toBe("pipeline.move_to_lost_without_reason");
    expect((await move(w.ownerA, id, "nope")).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", `/api/pipeline/${id}/move`, { step: "quote" })).status).toBe(400);
    expect(await stages(id)).toMatchObject({ lead: "in_progress", inspection: "not_started" });
    const rev = (await row(w.ownerA, id)).moveRevision;
    const retired = await w.request(w.ownerA, "POST", `/api/projects/${id}/retire`, { reason: "no_response", revision: (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body.revision });
    expect(retired.status, JSON.stringify(retired.body)).toBe(200);
    const r = await w.request(w.ownerA, "POST", `/api/pipeline/${id}/move`, { step: "quote", revision: (await row(w.ownerA, id, "?archive=1")).moveRevision });
    expect(r).toMatchObject({ status: 409, body: { error: "acknowledge_required", warnings: [{ key: "pipeline.move_retired_job" }] } });
    expect((await row(w.ownerA, id, "?archive=1")).step).toBe("lost-dead");
    expect(rev).toBeGreaterThan(0);
  });

  it("refuses a step a record pins the job past, and a held stage is not reset", async () => {
    const built = await buildRoof(w, w.ownerA, "pinned Move Rd", oneSection("2200", "6.00"), w.ownerA);
    await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "9000.00" } });
    expect((await row(w.ownerA, built.projectId)).step).toBe("quote");
    const pinned = await move(w.ownerA, built.projectId, "leads");
    expect(pinned).toMatchObject({ status: 422, body: { error: "move_refused", reason: "pinned" } });
    expect(await stages(built.projectId)).toMatchObject({ inspection: expect.any(String) });
    const held = await fresh("held");
    expect((await move(w.ownerA, held, "agreement")).status).toBe(200);
    await w.pool.query("update project_stage_status set state = 'held' where project_id = $1 and stage_key = 'agreement'", [held]);
    const r = await move(w.ownerA, held, "leads");
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ error: "acknowledge_required", warnings: [{ key: "pipeline.move_resets_stage" }] });
    expect((await stages(held)).agreement).toBe("held");
  });

  // Carson, 2026-12-16: these moves warn and go through on Acknowledge.
  const ackd = (body: any) => body.warnings.map((x: { fingerprint: string }) => x.fingerprint) as string[];
  const acked = async (id: string, step: string, extra: Record<string, unknown> = {}) => {
    const first = await w.request(w.ownerA, "POST", `/api/pipeline/${id}/move`, { step, revision: (await row(w.ownerA, id, "?archive=1").catch(() => undefined))?.moveRevision ?? (await row(w.ownerA, id)).moveRevision, ...extra });
    expect(first.status, JSON.stringify(first.body)).toBe(409);
    const again = await w.request(w.ownerA, "POST", `/api/pipeline/${id}/move`, { step, revision: first.body.revision ?? (await row(w.ownerA, id, "?archive=1").catch(() => undefined))?.moveRevision ?? (await row(w.ownerA, id)).moveRevision, ...extra, acknowledge: ackd(first.body) });
    return { first, again };
  };
  const history = async (id: string) => JSON.stringify((await w.request(w.ownerA, "GET", `/api/projects/${id}/history`)).body);

  it("a move back over a done stage: 409 writes nothing; Acknowledge resets it, records the press and shows in History", async () => {
    const id = await fresh("ack-reset");
    expect((await move(w.ownerA, id, "agreement")).status).toBe(200);
    await w.pool.query("update project_stage_status set state = 'done' where project_id = $1 and stage_key = 'agreement'", [id]);
    const first = await move(w.ownerA, id, "inspection");
    expect(first.status).toBe(409);
    expect(await stages(id)).toMatchObject({ agreement: "done" });
    expect((await w.pool.query("select count(*)::int as n from warning_ack where project_id = $1", [id])).rows[0].n).toBe(0);
    const ok = await w.request(w.ownerA, "POST", `/api/pipeline/${id}/move`, { step: "inspection", revision: (await row(w.ownerA, id)).moveRevision, acknowledge: ackd(first.body) });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(await stages(id)).toMatchObject({ agreement: "not_started", inspection: "in_progress" });
    expect((await w.pool.query("select warning_key from warning_ack where project_id = $1", [id])).rows).toEqual([{ warning_key: "pipeline.move_resets_stage" }]);
    expect(await history(id)).toContain("Warning acknowledged");
  });

  it("a retired job: Acknowledge restores it and moves it in one step", async () => {
    const id = await fresh("ack-retired");
    const detail = (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body;
    expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/retire`, { reason: "no_response", revision: detail.revision })).status).toBe(200);
    const { first, again } = await acked(id, "inspection");
    expect(first.body.warnings[0].key).toBe("pipeline.move_retired_job");
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body).toMatchObject({ step: "inspection", moved: true });
    expect((await w.pool.query("select status::text from project where id = $1", [id])).rows[0].status).toBe("open");
    expect((await row(w.ownerA, id)).step).toBe("inspection");
    expect(await history(id)).toContain("Warning acknowledged");
  });

  it("Lost & Dead without a reason: Acknowledge retires it as Other with the no-reason words; a reason in the request needs no warning", async () => {
    const id = await fresh("ack-dead");
    const { first, again } = await acked(id, "lost-dead");
    expect(first.body.warnings[0].key).toBe("pipeline.move_to_lost_without_reason");
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.step).toBe("lost-dead");
    expect((await w.pool.query("select status::text, retirement_reason::text as r, lead_class_reason from project where id = $1", [id])).rows[0]).toEqual({ status: "retired", r: "other", lead_class_reason: "No reason given (warning acknowledged)." });
    const id2 = await fresh("dead-reason");
    const ok = await w.request(w.ownerA, "POST", `/api/pipeline/${id2}/move`, { step: "lost-dead", reason: "duplicate", revision: (await row(w.ownerA, id2)).moveRevision });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect((await w.pool.query("select retirement_reason::text as r from project where id = $1", [id2])).rows[0].r).toBe("duplicate");
  });

  it("Follow Up before the closeout is recorded: the warning says so; Acknowledge moves it anyway (retired as completed)", async () => {
    const id = await fresh("ack-follow");
    const { first, again } = await acked(id, "follow-up");
    expect(first.body.warnings[0]).toMatchObject({ key: "pipeline.move_to_follow_up_before_closeout", text: expect.stringContaining("closeout is not recorded") });
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.step).toBe("follow-up");
    expect((await w.pool.query("select retirement_reason::text as r from project where id = $1", [id])).rows[0].r).toBe("completed");
    expect(await history(id)).toContain("Warning acknowledged");
  });

  it("a stale token answers 409 and writes nothing; the new token works", async () => {
    const id = await fresh("stale");
    const token = (await row(w.ownerA, id)).moveRevision;
    expect((await move(w.ownerA, id, "inspection", token)).status).toBe(200);
    const log = await stepLog(id);
    const stale = await move(w.ownerA, id, "quote", token);
    expect(stale.status).toBe(409);
    expect(stale.body.error).toBe("stale_revision");
    expect(await stepLog(id)).toBe(log);
    expect(await stages(id)).toMatchObject({ quote: "not_started" });
    expect((await move(w.ownerA, id, "quote")).status).toBe(200);
    // A write to the job itself moves the token too.
    const t2 = (await row(w.ownerA, id)).moveRevision;
    await w.pool.query("update project set next_action = 'Call' where id = $1", [id]);
    expect((await row(w.ownerA, id)).moveRevision).toBeGreaterThan(t2);
  });

  it("the Leads steps carry lastContactAt and nextVisitAt; other steps carry neither", async () => {
    const id = await fresh("leadfields");
    const bare = await row(w.ownerA, id);
    expect(bare).toMatchObject({ step: "leads", lastContactAt: null, nextVisitAt: null });
    const call = await w.request(w.ownerA, "POST", `/api/projects/${id}/calls`, { outcome: "answered", note: "Spoke" });
    expect(call.status, JSON.stringify(call.body)).toBe(201);
    const future = new Date(Date.now() + 3 * 86_400_000).toISOString();
    const soon = new Date(Date.now() + 1 * 86_400_000).toISOString();
    await w.request(w.ownerA, "POST", `/api/projects/${id}/appointments`, { startsAt: future });
    await w.request(w.ownerA, "POST", `/api/projects/${id}/appointments`, { startsAt: soon });
    await w.pool.query("insert into appointment (company_id, project_id, starts_at, state, cancel_reason) select company_id, id, now() + interval '2 hours', 'cancelled', 'no show' from project where id = $1", [id]);
    await w.pool.query("insert into appointment (company_id, project_id, starts_at) select company_id, id, now() - interval '2 days' from project where id = $1", [id]);
    const r = await row(w.ownerA, id);
    expect(r.lastContactAt).toBe(new Date(call.body.at).toISOString());
    expect(r.nextVisitAt).toBe(soon);
    expect((await move(w.ownerA, id, "inspection")).status).toBe(200);
    expect(await row(w.ownerA, id)).toHaveProperty("nextVisitAt", soon);
    expect((await move(w.ownerA, id, "quote")).status).toBe(200);
    const q = await row(w.ownerA, id);
    expect(q).not.toHaveProperty("lastContactAt");
    expect(q).not.toHaveProperty("nextVisitAt");
  });

  it("?archive=1 lists the retired jobs, and the default list and its chips never hold them", async () => {
    const id = await fresh("archive");
    const before = (await list(w.ownerA)).body;
    expect(before.rows.map((r: Row) => r.id)).toContain(id);
    const detail = (await w.request(w.ownerA, "GET", `/api/projects/${id}`)).body;
    expect((await w.request(w.ownerA, "POST", `/api/projects/${id}/retire`, { reason: "no_response", revision: detail.revision })).status).toBe(200);
    const after = (await list(w.ownerA)).body;
    expect(after.rows.map((r: Row) => r.id)).not.toContain(id);
    expect(after.chips.all).toBe(before.chips.all - 1);
    const arch = (await list(w.ownerA, "?archive=1")).body;
    expect(arch.rows.map((r: Row) => r.id)).toContain(id);
    expect(arch.rows.find((r: Row) => r.id === id).step).toBe("lost-dead");
    expect(arch.rows.every((r: Row) => ["lost-dead", "follow-up"].includes(r.step))).toBe(true);
    expect(arch.chips.all).toBe(arch.rows.length);
    expect((await list(w.ownerA, "?archive=1&step=lost-dead")).body.rows.map((r: Row) => r.id)).toContain(id);
    expect((await list(w.crewA, "?archive=1")).status).toBe(403);
  });

  it("another company's job never appears and never moves", async () => {
    const other = await fresh("other-company", w.ownerB);
    const rows = (await list(w.ownerA)).body.rows as Row[];
    expect(rows.map((r) => r.id)).not.toContain(other);
    expect((await list(w.ownerA, "?archive=1")).body.rows.map((r: Row) => r.id)).not.toContain(other);
    const r = await w.request(w.ownerA, "POST", `/api/pipeline/${other}/move`, { step: "quote", revision: 1 });
    expect(r.status).toBe(404);
    expect((await stages(other)).quote).toBe("not_started");
    expect((await w.request(w.ownerB, "POST", `/api/pipeline/${other}/move`, { step: "quote", revision: (await row(w.ownerB, other)).moveRevision })).status).toBe(200);
  });
});
