import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, hasDatabase, type Member, newProject, type World } from "./helpers";
import { paymentApiWorld } from "./payment-api-helpers";
import { approved, oneSection, prepared } from "./quote-helpers";

// A48a R3: the two timers, from stored events, per job: GET /api/timers/by-job (project.read). Synthetic data only.
// The company's hours are the default reading (Monday to Friday 08:00 to 17:00) in its own zone, read from the company row.
type Timer = { recorded: true; minutes: number } | { recorded: false; label: string };
type Row = { jobId: string; jobNumber: string; firstContact: Timer; arrivalToApproval: Timer };

describe.skipIf(!hasDatabase)("A48a: timers by job", () => {
  let w: World;
  let sales: Member;
  let gc: Member;
  let pm: Member;
  const ids: Record<"boundary" | "noContact" | "noArrival" | "noApproval" | "deleted" | "approvedJob" | "draftJob", string> = {} as never;
  const get = (m: Member | null) => w.request(m, "GET", "/api/timers/by-job");
  const rowOf = (rows: Row[], id: string) => rows.find((r) => r.jobId === id);

  beforeAll(async () => {
    w = await paymentApiWorld("a48atim");
    sales = await w.addMember(w.companyA, "estimator", "sales@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    for (const k of ["boundary", "noContact", "noArrival", "noApproval", "deleted"] as const) ids[k] = (await newProject(w, w.ownerA, `${k} Timer Rd`)).projectId;
    await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
    await w.pool.query("delete from business_hours where company_id = $1", [w.companyA]);
    const set = (id: string, received: string | null, contact: string | null) =>
      w.pool.query("update project set inquiry_received_at = $2, first_contact_at = $3 where id = $1", [id, received, contact]);
    // Friday 2026-03-06 16:30 Chicago (CST) to Monday 03-09 09:15 Chicago (CDT): 30 minutes Friday, 75 on Monday = 105.
    await set(ids.boundary, "2026-03-06T22:30:00Z", "2026-03-09T14:15:00Z");
    await set(ids.noContact, "2026-03-06T22:30:00Z", null);
    await set(ids.noArrival, "2026-03-06T22:30:00Z", "2026-03-09T14:15:00Z");
    await set(ids.noApproval, "2026-03-06T22:30:00Z", "2026-03-09T14:15:00Z");
    await set(ids.deleted, "2026-03-06T22:30:00Z", "2026-03-09T14:15:00Z");
    // The paperwork timer: first arrival to first approved quote version, wall clock. The table owner's writes keep the stored times.
    const forced = async (sql: string, p: unknown[] = []) => {
      const c = await w.pool.connect();
      try { await c.query("set session_replication_role = replica"); await c.query(sql, p); } finally { await c.query("reset session_replication_role"); c.release(); }
    };
    const visit = (id: string, startsAt: string, arrived: string | null) =>
      w.pool.query("insert into appointment (company_id, project_id, starts_at, arrived_at) select company_id, id, $2, $3 from project where id = $1", [id, startsAt, arrived]);
    await visit(ids.noApproval, "2026-03-02T15:00:00Z", "2026-03-02T15:10:00Z");
    await visit(ids.noArrival, "2026-03-02T15:00:00Z", null); // booked, never arrived
    // Quote versions through the real routes: boundary's is approved, noApproval's is only a draft. The approval time is then set so the
    // answer is known: 3 hours 25 minutes after boundary's first arrival (a stored time, so the replica session skips the lifecycle guard).
    const built = await buildRoof(w, w.ownerA, "approved Timer Rd", oneSection("2200", "6.00"), w.ownerA);
    const draft = await buildRoof(w, w.ownerA, "draft Timer Rd", oneSection("2200", "6.00"), w.ownerA);
    const v1 = await prepared(w, w.ownerA, built.projectId, { pricing: { mode: "final-entered", total: "9000.00" } });
    await approved(w, w.ownerA, v1.version.id);
    await prepared(w, w.ownerA, draft.projectId, { pricing: { mode: "final-entered", total: "9000.00" } });
    ids.approvedJob = built.projectId;
    ids.draftJob = draft.projectId;
    await visit(ids.approvedJob, "2026-03-02T15:00:00Z", "2026-03-02T15:10:00Z");
    await visit(ids.approvedJob, "2026-03-03T15:00:00Z", "2026-03-03T15:00:00Z");
    await visit(ids.draftJob, "2026-03-02T15:00:00Z", "2026-03-02T15:10:00Z");
    await forced("update estimate_version set approved_at = '2026-03-02T18:35:00Z' where id = $1", [v1.version.id]);
    await forced("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [ids.deleted, w.ownerA.userId]);
  }, 240_000);
  afterAll(async () => { await w?.close(); });

  it("first contact is the Pipeline's business-minutes count across a weekend and a clock change; a missing contact is not recorded", async () => {
    const r = await get(w.ownerA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(Object.keys(r.body)).toEqual(["rows"]);
    expect(rowOf(r.body.rows, ids.boundary)!.firstContact).toEqual({ recorded: true, minutes: 105 });
    expect(rowOf(r.body.rows, ids.noContact)!.firstContact).toEqual({ recorded: false, label: "not recorded" });
    // The same number as the Pipeline's own: an inquiry-wait function over the same hours (one source, so the two screens cannot differ).
    expect(rowOf(r.body.rows, ids.approvedJob)!.jobNumber).toMatch(/^P-/);
  });

  it("arrival to approval is wall-clock minutes from the FIRST arrival to the first approved version; a missing end or start is not recorded", async () => {
    const r = await get(w.ownerA);
    // 15:10Z to 18:35Z is 3 hours 25 minutes.
    expect(rowOf(r.body.rows, ids.approvedJob)!.arrivalToApproval).toEqual({ recorded: true, minutes: 205 });
    const nr = { recorded: false, label: "not recorded" };
    expect(rowOf(r.body.rows, ids.draftJob)!.arrivalToApproval).toEqual(nr); // a draft has no approval time
    expect(rowOf(r.body.rows, ids.noApproval)!.arrivalToApproval).toEqual(nr); // arrived, no quote
    expect(rowOf(r.body.rows, ids.noArrival)!.arrivalToApproval).toEqual(nr); // booked, never arrived
    expect(rowOf(r.body.rows, ids.boundary)!.arrivalToApproval).toEqual(nr);
  });

  it("a deleted job is left out", async () => {
    const r = await get(w.ownerA);
    expect(rowOf(r.body.rows, ids.deleted)).toBeUndefined();
    expect(rowOf(r.body.rows, ids.boundary)).toBeDefined();
  });

  it("follows the Pipeline's scope: every role with project.read sees every job's timers; Crew and anonymous are refused; no money keys", async () => {
    const owner = (await get(w.ownerA)).body.rows.map((x: Row) => x.jobId).sort();
    for (const m of [sales, gc, pm]) {
      const r = await get(m);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(r.body.rows.map((x: Row) => x.jobId).sort()).toEqual(owner);
    }
    expect((await get(w.crewA)).status).toBe(403);
    expect((await get(null)).status).toBe(401);
    expect(JSON.stringify((await get(w.ownerA)).body)).not.toMatch(/cents|amount|price|total/i);
  });

  it("another company's jobs are never listed", async () => {
    const a = (await get(w.ownerA)).body.rows.map((x: Row) => x.jobId);
    const b = (await get(w.ownerB)).body.rows.map((x: Row) => x.jobId);
    expect(a.filter((id: string) => b.includes(id))).toEqual([]);
  });
});
