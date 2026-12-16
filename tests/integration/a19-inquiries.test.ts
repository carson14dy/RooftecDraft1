import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, newProject, type World } from "./helpers";

// A19: opportunity leads, business hours and wait timers. Synthetic data only.
describe.skipIf(!hasDatabase)("A19: inquiries", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const make = async (kind = "storm_opportunity", address = "1 Storm Way", receivedAt = "2026-12-01T16:00:00Z") =>
    (await w.pool.query(
      "insert into inquiry (company_id, address_line, city, source_kind, received_at) values ($1, $2, 'Sioux Falls', $3, $4) returning id",
      [w.companyA, address, kind, receivedAt],
    )).rows[0].id as string;
  const body = { workType: "replacement", nextAction: "Call the owner", nextActionDue: "2026-12-10" };
  const file = (id: string, who = w.ownerA) => w.request(who, "POST", `/api/inquiries/${id}/file`, body);

  it("an unfiled inquiry has no job number; filing makes one project with a P-number and a leads log row, storm source", async () => {
    const id = await make();
    expect((await w.pool.query("select count(*)::int as n from project where company_id = $1 and idempotency_key = $2", [w.companyA, `inquiry-${id}`])).rows[0].n).toBe(0);
    const a = await file(id);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.project.jobNumber).toMatch(/^P-\d+$/);
    expect(a.body.project.lead_source).toBe("storm_opportunity");
    const log = await w.pool.query("select step from project_step_entered where project_id = $1 order by seq", [a.body.project.id]);
    expect(log.rows.map((r) => r.step)).toEqual(["leads"]);
    expect(a.body.reason).toBe("created");
    const again = await file(id);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ created: false, reason: "already_filed", warnings: [] });
    expect(again.body.project.id).toBe(a.body.project.id);
    expect((await w.pool.query("select filed_project_id from inquiry where id = $1", [id])).rows[0].filed_project_id).toBe(a.body.project.id);
  });

  it("an inquiry for a house with an open project links to it and leaves its lead source alone", async () => {
    const { projectId, propertyId } = await newProject(w, w.ownerA, "6 Open Ave");
    const id = (await w.pool.query(
      "insert into inquiry (company_id, property_id, source_kind) values ($1, $2, 'storm_opportunity') returning id", [w.companyA, propertyId],
    )).rows[0].id as string;
    const r = await file(id);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ created: false, reason: "open_project_exists" });
    expect(r.body.project.id).toBe(projectId);
    expect(r.body.project.lead_source).toBe("phone_call");
    expect((await w.pool.query("select filed_project_id from inquiry where id = $1", [id])).rows[0].filed_project_id).toBe(projectId);
  });

  it("ten concurrent files make one project", async () => {
    const id = await make("booking_request", "2 Race Rd");
    const out = await Promise.all(Array.from({ length: 10 }, () => file(id)));
    expect(new Set(out.map((r) => r.body.project.id)).size).toBe(1);
    expect(out.filter((r) => r.status === 201)).toHaveLength(1);
    expect(out[0]!.body.project.lead_source).toBe("booking");
  });

  it("the list carries a business-minute wait and no price; the table has no price column", async () => {
    const id = await make("website_form", "3 Wait Ln");
    const r = await w.request(w.ownerA, "GET", "/api/inquiries");
    expect(r.status).toBe(200);
    const row = r.body.find((x: { id: string }) => x.id === id);
    expect(row.waitBusinessMinutes).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toMatch(/price|amount|total|cost/i);
    const cols = await w.pool.query("select column_name from information_schema.columns where table_name = 'inquiry'");
    expect(cols.rows.filter((c) => /price|amount|total|cost/.test(c.column_name))).toEqual([]);
  });

  it("dismissing needs a reason and removes the inquiry from the list; a dismissed one is filed or dismissed again only after Acknowledge", async () => {
    const id = await make("website_form", "4 Nope Ct");
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${id}/dismiss`, {})).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${id}/dismiss`, { reason: "Spam" })).status).toBe(200);
    expect((await w.request(w.ownerA, "GET", "/api/inquiries")).body.some((x: { id: string }) => x.id === id)).toBe(false);
    // Dismissing again warns, writes nothing, and replaces the dismissal after Acknowledge.
    const again = await w.request(w.ownerA, "POST", `/api/inquiries/${id}/dismiss`, { reason: "again" });
    expect([again.status, again.body.error, again.body.warnings[0].key]).toEqual([409, "acknowledge_required", "inquiry.already_dismissed"]);
    expect((await w.pool.query("select dismissed_reason from inquiry where id = $1", [id])).rows[0].dismissed_reason).toBe("Spam");
    const again2 = await w.request(w.ownerA, "POST", `/api/inquiries/${id}/dismiss`, { reason: "again", acknowledge: [again.body.warnings[0].fingerprint] });
    expect(again2.status, JSON.stringify(again2.body)).toBe(200);
    expect((await w.pool.query("select dismissed_reason from inquiry where id = $1", [id])).rows[0].dismissed_reason).toBe("again");
    // Filing warns and writes nothing; after Acknowledge the dismissal is cleared and the inquiry is filed in one step.
    const refused = await file(id);
    expect([refused.status, refused.body.error, refused.body.warnings[0].key]).toEqual([409, "acknowledge_required", "inquiry.dismissed"]);
    expect((await w.pool.query("select filed_project_id, dismissed_at from inquiry where id = $1", [id])).rows[0].filed_project_id).toBeNull();
    const filed = await w.request(w.ownerA, "POST", `/api/inquiries/${id}/file`, { ...body, acknowledge: [refused.body.warnings[0].fingerprint] });
    expect(filed.status, JSON.stringify(filed.body)).toBeLessThan(300);
    const row = (await w.pool.query("select filed_project_id, dismissed_at from inquiry where id = $1", [id])).rows[0];
    expect(row.filed_project_id).not.toBeNull();
    expect(row.dismissed_at).toBeNull();
    const acks = await w.pool.query("select warning_key from warning_ack where subject_table = 'inquiry' and subject_id = $1 order by warning_key", [id]);
    expect(acks.rows.map((r) => r.warning_key)).toEqual(["inquiry.already_dismissed", "inquiry.dismissed"]);
    // A filed inquiry cannot also be dismissed (the database keeps the two apart): that refusal stays.
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${id}/dismiss`, { reason: "late" })).status).toBe(409);
  });

  it("an unusable stored time zone leaves the wait null, not a 500", async () => {
    const id = await make("website_form", "7 Zone St");
    await w.pool.query("update company set time_zone = 'Nowhere/Land' where id = $1", [w.companyA]);
    try {
      const r = await w.request(w.ownerA, "GET", "/api/inquiries");
      expect(r.status).toBe(200);
      expect(r.body.find((x: { id: string }) => x.id === id).waitBusinessMinutes).toBeNull();
    } finally {
      await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
    }
  });

  it("Crew is refused; another company cannot file or see it; only Owner/Admin sets hours", async () => {
    const id = await make("storm_opportunity", "5 Closed Dr");
    expect((await w.request(w.crewA, "GET", "/api/inquiries")).status).toBe(403);
    expect((await w.request(w.crewA, "POST", `/api/inquiries/${id}/file`, body)).status).toBe(403);
    expect((await file(id, w.ownerB)).status).toBe(404);
    expect((await w.request(w.estimatorA, "PUT", "/api/company/business-hours", { week: [], revision: 0 })).status).toBe(403);
    expect((await w.request(w.ownerA, "PUT", "/api/company/business-hours", { week: [], revision: 0 })).status).toBe(400);
    const week = [null, ...Array(5).fill({ open: "07:00", close: "16:00" }), null];
    const set = await w.request(w.ownerA, "PUT", "/api/company/business-hours", { week, revision: 0 });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(set.body.revision).toBe(1);
    expect((await w.request(w.ownerA, "PUT", "/api/company/business-hours", { week, revision: 0 })).status).toBe(409);
    expect((await w.request(w.ownerA, "PUT", "/api/company/business-hours", { week })).status).toBe(400);
    expect((await w.request(w.ownerA, "PUT", "/api/company/business-hours", { week, revision: 1 })).body.revision).toBe(2);
    expect((await w.request(w.ownerA, "GET", "/api/company/business-hours")).body.week[1]).toEqual({ open: "07:00", close: "16:00" });
  });
});
