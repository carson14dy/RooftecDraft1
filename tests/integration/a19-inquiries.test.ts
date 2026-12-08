import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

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
    const again = await file(id);
    expect(again.status).toBe(200);
    expect(again.body.project.id).toBe(a.body.project.id);
    expect((await w.pool.query("select filed_project_id from inquiry where id = $1", [id])).rows[0].filed_project_id).toBe(a.body.project.id);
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

  it("dismissing needs a reason and removes the inquiry from the list; a dismissed one cannot be filed", async () => {
    const id = await make("website_form", "4 Nope Ct");
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${id}/dismiss`, {})).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${id}/dismiss`, { reason: "Spam" })).status).toBe(200);
    expect((await w.request(w.ownerA, "GET", "/api/inquiries")).body.some((x: { id: string }) => x.id === id)).toBe(false);
    expect((await file(id)).status).toBe(409);
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${id}/dismiss`, { reason: "again" })).status).toBe(409);
  });

  it("Crew is refused; another company cannot file or see it; only Owner/Admin sets hours", async () => {
    const id = await make("storm_opportunity", "5 Closed Dr");
    expect((await w.request(w.crewA, "GET", "/api/inquiries")).status).toBe(403);
    expect((await w.request(w.crewA, "POST", `/api/inquiries/${id}/file`, body)).status).toBe(403);
    expect((await file(id, w.ownerB)).status).toBe(404);
    expect((await w.request(w.estimatorA, "PUT", "/api/company/business-hours", { week: [] })).status).toBe(403);
    expect((await w.request(w.ownerA, "PUT", "/api/company/business-hours", { week: [] })).status).toBe(400);
    const week = [null, ...Array(5).fill({ open: "07:00", close: "16:00" }), null];
    const set = await w.request(w.ownerA, "PUT", "/api/company/business-hours", { week });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect((await w.request(w.ownerA, "GET", "/api/company/business-hours")).body.week[1]).toEqual({ open: "07:00", close: "16:00" });
  });
});
