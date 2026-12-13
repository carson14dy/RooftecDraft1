import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildRoof, hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, paymentApiWorld } from "./payment-api-helpers";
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
    expect(Object.keys(r.body).sort()).toEqual(["medians", "rows"]); // part 3 adds medians beside rows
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

// A48a part 3: the other W1 stages (sections to approval, approval to sent, approval to signed, photo capture to durable) and the medians.
// Times are stored by direct SQL under session_replication_role = replica, so the lifecycle triggers keep them. Synthetic data only.
type Median = { recorded: true; minutes: number; jobs: number } | { recorded: false; label: string };
type Photos = { recorded: true; photos: number; medianMinutes: number; pending: number; clockSkewed: number } | { recorded: false; label: string; photos: 0; pending: number; clockSkewed: number };
type Row3 = Row & { sectionsToApproval: Timer; approvalToSent: Timer; approvalToSigned: Timer; captureToDurable: Photos };
const NR = { recorded: false, label: "not recorded" };

describe.skipIf(!hasDatabase)("A48a part 3: the speed measures by job", () => {
  let w: World;
  const ids = {} as Record<"full" | "reversed" | "bare", string>;
  const get = (m: Member | null) => w.request(m, "GET", "/api/timers/by-job");
  const rowOf = (rows: Row3[], id: string) => rows.find((r) => r.jobId === id)!;
  const forced = async (sql: string, p: unknown[] = []) => {
    const c = await w.pool.connect();
    try { await c.query("set session_replication_role = replica"); await c.query(sql, p); } finally { await c.query("reset session_replication_role"); c.release(); }
  };
  const visit = (id: string, arrived: string) =>
    w.pool.query("insert into appointment (company_id, project_id, starts_at, arrived_at) select company_id, id, $2, $2 from project where id = $1", [id, arrived]);
  const delivery = (projectId: string, versionId: string, purpose: string, sentAt: string | null) =>
    forced(
      `insert into delivery (company_id, project_id, version_id, purpose, channel, capability_mode, project_contact_id, recipient_snapshot, files, status, idempotency_key, request_sha256, created_by, created_xact, approved_by, approved_at, handed_by, handed_at, link_id, message_text, sent_at, sent_xact, outcome_by, outcome_at)
       select company_id, id, $2, $3, 'in_person', 'manual', gen_random_uuid(), '-', '[{"name":"quote.pdf"}]'::jsonb, 'sent', gen_random_uuid()::text, repeat('0', 64), $5, 1, $5, now(), $5, now(), gen_random_uuid(), 'x', $4, 1, $5, now() from project where id = $1`,
      [projectId, versionId, purpose, sentAt, w.ownerA.userId],
    );
  const sectionAt = (projectId: string, at: string, name: string) =>
    forced(
      `insert into roof_section (company_id, structure_id, name, created_at)
       select s.company_id, s.structure_id, $2, $3 from roof_section s join structure st on st.company_id = s.company_id and st.id = s.structure_id
        join project p on p.company_id = st.company_id and p.property_id = st.property_id where p.id = $1 limit 1`,
      [projectId, name, at],
    );
  const photo = (projectId: string, captured: string, durable: string | null) =>
    forced(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at, durable_at)
       select gen_random_uuid(), company_id, id, 'before_work', $2, $3, 'image/jpeg', 10, repeat('a', 64), $5, $6::photo_state, $7, $8, $9, $10, $4 from project where id = $1`,
      durable === null
        ? [projectId, w.crewA.userId, captured, null, 0, "pending", null, null, null, null]
        : [projectId, w.crewA.userId, captured, durable, 10, "synced", "blob/x" + captured, randomUUID(), w.crewA.userId, durable],
    );
  const approve = (versionId: string, at: string) => forced("update estimate_version set approved_at = $2 where id = $1", [versionId, at]);

  beforeAll(async () => {
    w = await paymentApiWorld("a48atim3");
    await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
    await w.pool.query("delete from business_hours where company_id = $1", [w.companyA]);

    // full: every stage recorded. Approved 18:00Z; sections entered 17:55Z (a later section, after the approval, is not "entered" for it).
    const full = await executedAt(w, "9000.00");
    ids.full = full.projectId;
    await approve(full.versionId, "2026-03-02T18:00:00Z");
    await forced("update roof_section set created_at = '2026-03-02T17:55:00Z' where company_id = $1 and structure_id in (select st.id from structure st join project p on p.property_id = st.property_id where p.id = $2)", [w.companyA, full.projectId]);
    await sectionAt(full.projectId, "2026-03-02T19:00:00Z", "Late");
    await visit(full.projectId, "2026-03-02T17:00:00Z");
    // The real agreement send, earlier than the quote's own: it must not count.
    await forced("update delivery set sent_at = '2026-03-02T18:01:00Z' where project_id = $1 and purpose = 'agreement'", [full.projectId]);
    await delivery(full.projectId, full.versionId, "quote", "2026-03-02T18:30:00Z");
    await delivery(full.projectId, full.versionId, "quote", "2026-03-02T18:07:00Z"); // the first quote send
    await forced("update agreement set executed_at = '2026-03-02T20:00:00Z' where id = $1", [full.agreementId]);
    await forced("update project set inquiry_received_at = '2026-03-09T15:00:00Z', first_contact_at = '2026-03-09T16:00:00Z' where id = $1", [full.projectId]);
    await photo(full.projectId, "2026-03-02T10:00:00Z", "2026-03-02T10:02:00Z");
    await photo(full.projectId, "2026-03-02T10:00:00Z", "2026-03-02T10:10:30Z");
    await photo(full.projectId, "2026-03-02T10:00:00Z", null);
    await photo(full.projectId, "2026-03-02T10:05:00Z", "2026-03-02T10:00:00Z");

    // reversed: every end is before its start (or its section came after the approval).
    const rev = await buildRoof(w, w.ownerA, "reversed Speed Rd", oneSection("2200", "6.00"), w.ownerA);
    ids.reversed = rev.projectId;
    const rv = await prepared(w, w.ownerA, rev.projectId, { pricing: { mode: "final-entered", total: "9000.00" } });
    await approved(w, w.ownerA, rv.version.id);
    await approve(rv.version.id, "2026-03-02T18:00:00Z");
    await forced("update roof_section set created_at = '2026-03-02T18:30:00Z' where company_id = $1 and structure_id in (select st.id from structure st join project p on p.property_id = st.property_id where p.id = $2)", [w.companyA, rev.projectId]);
    await visit(rev.projectId, "2026-03-02T17:30:00Z");
    await delivery(rev.projectId, rv.version.id, "quote", "2026-03-02T17:00:00Z");
    await photo(rev.projectId, "2026-03-02T10:05:00Z", "2026-03-02T10:00:00Z");

    // bare: approved, sections at 17:50Z, nothing else.
    const bare = await buildRoof(w, w.ownerA, "bare Speed Rd", oneSection("2200", "6.00"), w.ownerA);
    ids.bare = bare.projectId;
    const bv = await prepared(w, w.ownerA, bare.projectId, { pricing: { mode: "final-entered", total: "9000.00" } });
    await approved(w, w.ownerA, bv.version.id);
    await approve(bv.version.id, "2026-03-02T18:00:00Z");
    await forced("update roof_section set created_at = '2026-03-02T17:50:00Z' where company_id = $1 and structure_id in (select st.id from structure st join project p on p.property_id = st.property_id where p.id = $2)", [w.companyA, bare.projectId]);
  }, 300_000);
  afterAll(async () => { await w?.close(); });

  it("records each stage on a job that has them", async () => {
    const r = await get(w.ownerA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const f = rowOf(r.body.rows, ids.full);
    expect(f.arrivalToApproval).toEqual({ recorded: true, minutes: 60 });
    expect(f.sectionsToApproval).toEqual({ recorded: true, minutes: 5 });
    expect(f.approvalToSent).toEqual({ recorded: true, minutes: 7 });
    expect(f.approvalToSigned).toEqual({ recorded: true, minutes: 120 });
    expect(f.captureToDurable).toEqual({ recorded: true, photos: 2, medianMinutes: 6, pending: 1, clockSkewed: 1 });
    expect(rowOf(r.body.rows, ids.bare).sectionsToApproval).toEqual({ recorded: true, minutes: 10 });
  });

  it("a missing end reads not recorded, and no photo gives no median", async () => {
    const b = rowOf((await get(w.ownerA)).body.rows, ids.bare);
    expect(b.approvalToSent).toEqual(NR);
    expect(b.approvalToSigned).toEqual(NR);
    expect(b.captureToDurable).toEqual({ ...NR, photos: 0, pending: 0, clockSkewed: 0 });
  });

  it("a reversed end reads not recorded; a skewed photo is counted, not used", async () => {
    const r = rowOf((await get(w.ownerA)).body.rows, ids.reversed);
    expect(r.approvalToSent).toEqual(NR); // sent an hour before the approval
    expect(r.sectionsToApproval).toEqual(NR); // its only section came after the approval
    expect(r.approvalToSigned).toEqual(NR);
    expect(r.captureToDurable).toEqual({ ...NR, photos: 0, pending: 0, clockSkewed: 1 });
    expect(r.arrivalToApproval).toEqual({ recorded: true, minutes: 30 });
  });

  it("medians run over the jobs where the timer is recorded, with how many jobs fed each", async () => {
    const m = (await get(w.ownerA)).body.medians as Record<string, Median>;
    expect(Object.keys(m).sort()).toEqual(["approvalToSent", "approvalToSigned", "arrivalToApproval", "firstContact", "sectionsToApproval"]);
    expect(m.arrivalToApproval).toEqual({ recorded: true, minutes: 45, jobs: 2 }); // 60 and 30
    expect(m.sectionsToApproval).toEqual({ recorded: true, minutes: 7.5, jobs: 2 }); // 5 and 10
    expect(m.approvalToSent).toEqual({ recorded: true, minutes: 7, jobs: 1 });
    expect(m.approvalToSigned).toEqual({ recorded: true, minutes: 120, jobs: 1 });
    expect(m.firstContact).toEqual({ recorded: true, minutes: 60, jobs: 1 }); // business minutes, Monday 10:00 to 11:00 Chicago
  });

  it("a company with no recorded job has no medians, never 0; another company's jobs are absent", async () => {
    const b = (await get(w.ownerB)).body;
    expect(b.rows).toEqual([]);
    for (const k of ["firstContact", "arrivalToApproval", "sectionsToApproval", "approvalToSent", "approvalToSigned"]) expect(b.medians[k]).toEqual(NR);
    const a = (await get(w.ownerA)).body.rows.map((x: Row3) => x.jobId);
    expect(a).toContain(ids.full);
  });

  it("the new fields stay behind project.read and carry no money keys", async () => {
    expect((await get(w.crewA)).status).toBe(403);
    expect((await get(null)).status).toBe(401);
    expect(JSON.stringify((await get(w.ownerA)).body)).not.toMatch(/cents|amount|price|total/i);
  });
});
