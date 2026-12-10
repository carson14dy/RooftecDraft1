import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A23 engine: the shell's Calendar and Website counts. Every value is synthetic.

describe.skipIf(!hasDatabase)("A23: the Tools badges", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  const badges = (m: Member | null) => w.request(m, "GET", "/api/tools/badges");
  const inquiry = async (kind: string, n: number) =>
    (await w.pool.query("insert into inquiry (company_id, address_line, city, source_kind, received_at) values ($1, $2 || ' Badge Test Ln', 'Sioux Falls', $3, now()) returning id", [w.companyA, n, kind])).rows[0].id as string;
  const booking = (n: number) =>
    w.pool.query("insert into booking_request (company_id, event_type, requested_start, requested_end, address_line) values ($1, 'inspection', now() + make_interval(days => $2::int), now() + make_interval(days => $2::int, hours => 1), '1 Synthetic Badge Ln')", [w.companyA, n]);
  const setArea = (area: string, level: string) => w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area, level });

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("with nothing pending every count is 0", async () => {
    const r = await badges(w.ownerA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ bookings: 0, siteRequests: 0 });
  });

  it("counts pending bookings and open website_form inquiries, for the holders of the right that acts on them", async () => {
    await booking(10);
    await booking(11);
    await booking(12);
    await w.pool.query("update booking_request set state = 'declined', decline_reason = 'Synthetic', decided_by_membership_id = $1, decided_at = now() where id = (select id from booking_request order by requested_start limit 1)", [w.ownerA.membershipId]);
    const open = await inquiry("website_form", 1);
    await inquiry("website_form", 2);
    const filed = await inquiry("website_form", 3);
    const dismissed = await inquiry("website_form", 4);
    await inquiry("storm_opportunity", 5);
    await inquiry("booking_request", 6);
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${filed}/file`, { workType: "replacement", nextAction: "Call", nextActionDue: "2026-12-10" })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${dismissed}/dismiss`, { reason: "Synthetic duplicate" })).status).toBe(200);
    expect(open).toBeTruthy();

    for (const m of [w.ownerA, pm]) expect((await badges(m)).body, m.email).toEqual({ bookings: 2, siteRequests: 2 });
    const sales = await badges(w.estimatorA);
    expect(sales.status).toBe(200);
    expect(sales.body.siteRequests).toBe(2);
    const g = await badges(gc);
    expect(g.status).toBe(200);
    expect(g.body).toEqual({ bookings: 0, siteRequests: 0 });
  });

  it("Sales with a stored Tools level of Read hold no bookings count (the decide routes need calendar.write) but keep the site count; a Leads level of Read closes that; None on Tools is refused; Crew, signed-out and another company get nothing", async () => {
    const before = (await badges(w.estimatorA)).body;
    expect(before).toEqual({ bookings: 2, siteRequests: 2 });
    try {
      expect((await setArea("tools", "read")).status).toBe(201);
      expect((await badges(w.estimatorA)).body).toEqual({ bookings: 0, siteRequests: 2 });
      expect((await setArea("leads", "read")).status).toBe(201);
      expect((await badges(w.estimatorA)).body).toEqual({ bookings: 0, siteRequests: 0 });
      expect((await setArea("tools", "none")).status).toBe(201);
      expect((await badges(w.estimatorA)).status).toBe(403);
    } finally {
      expect((await setArea("tools", "full")).status).toBe(201);
      expect((await setArea("leads", "full")).status).toBe(201);
    }
    expect((await badges(w.estimatorA)).body).toEqual(before);
    expect((await badges(w.crewA)).status).toBe(403);
    expect((await badges(null)).status).toBe(401);
    expect((await badges(w.ownerB)).body).toEqual({ bookings: 0, siteRequests: 0 });
  });
});
