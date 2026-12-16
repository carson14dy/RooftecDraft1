import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A23 engine, ticket 1: the Website tab. Every value is synthetic; no address or note here belongs to a person.

describe.skipIf(!hasDatabase)("A23: the Website tab", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  const website = (m: Member, range?: string) => w.request(m, "GET", `/api/tools/website${range ? `?range=${range}` : ""}`);
  const inquiry = async (kind: string, address: string, daysAgo = 0, notes: string | null = null) =>
    (await w.pool.query(
      "insert into inquiry (company_id, address_line, city, source_kind, received_at, notes) values ($1, $2, 'Sioux Falls', $3, now() - make_interval(days => $4::int), $5) returning id",
      [w.companyA, address, kind, daysAgo, notes],
    )).rows[0].id as string;
  const setSwitch = (role: string, on: boolean) => w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role, on, confirmed: true });

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("with no inquiries and no visit rows: the first-use state, no figures, no outside site named", async () => {
    const r = await website(w.ownerA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ range: "7d", firstUse: true, inquiries: { count: 0, bySource: [], list: [] } });
    expect(r.body.visits).toBeUndefined();
    expect(JSON.stringify(r.body)).not.toMatch(/https?:|www\.|\.com/i);
  });

  it("answers the company's time zone and what the viewer may do: file needs lead.create, and a stored Leads level of Read closes it for Sales, and a Tools level of None closes the route", async () => {
    const setArea = (area: string, level: string) => w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area, level });
    const canFile = async (m: Member) => (await website(m)).body;
    const owner = await canFile(w.ownerA);
    expect(owner.timeZone).toEqual(expect.stringMatching(/\S\/\S/));
    expect(owner.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(owner.can).toEqual({ file: true });
    expect((await canFile(pm)).can).toEqual({ file: true });
    expect((await canFile(w.estimatorA)).can).toEqual({ file: true });
    expect((await canFile(gc)).can).toEqual({ file: false });
    try {
      expect((await setArea("tools", "read")).status).toBe(201);
      expect((await canFile(w.estimatorA)).can).toEqual({ file: true }); // filing is a Leads right, not a Tools one
      expect((await setArea("leads", "read")).status).toBe(201);
      expect((await canFile(w.estimatorA)).can).toEqual({ file: false });
      expect((await setArea("tools", "none")).status).toBe(201);
      expect((await website(w.estimatorA)).status).toBe(403);
    } finally {
      expect((await setArea("tools", "full")).status).toBe(201);
      expect((await setArea("leads", "full")).status).toBe(201);
    }
    expect((await canFile(w.estimatorA)).can).toEqual({ file: true });
  });

  it("a range other than today, 7d or 30d is refused", async () => {
    expect((await website(w.ownerA, "year")).status).toBe(400);
  });

  let openId: string;
  let filedId: string;
  let dismissedId: string;
  it("counts by source and state, and the list, come from the inquiries in the range", async () => {
    openId = await inquiry("website_form", "11 Example Test Ln", 0, "Synthetic note one");
    filedId = await inquiry("website_form", "12 Example Test Ln", 1);
    dismissedId = await inquiry("website_form", "13 Example Test Ln", 2);
    await inquiry("storm_opportunity", "14 Example Test Ln", 3); // not the Website tab's: Opportunity leads
    await inquiry("booking_request", "17 Example Test Ln", 0); // not the Website tab's: the Calendar
    await inquiry("website_form", "15 Example Test Ln", 60); // outside 30 days
    const filed = await w.request(w.ownerA, "POST", `/api/inquiries/${filedId}/file`, { workType: "replacement", nextAction: "Call", nextActionDue: "2026-12-10" });
    expect(filed.status, JSON.stringify(filed.body)).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/inquiries/${dismissedId}/dismiss`, { reason: "Synthetic duplicate" })).status).toBe(200);

    const r = await website(w.ownerA, "7d");
    expect(r.status).toBe(200);
    expect(r.body.inquiries.count).toBe(3);
    const by = (s: string) => r.body.inquiries.bySource.find((x: { source: string }) => x.source === s);
    expect(r.body.inquiries.bySource).toHaveLength(1);
    expect(by("website_form")).toMatchObject({ open: 1, filed: 1, dismissed: 1, count: 3 });
    expect(by("booking_request")).toBeUndefined();
    expect(by("storm_opportunity")).toBeUndefined();
    expect(JSON.stringify(r.body.inquiries.list)).not.toMatch(/14 Example Test Ln|17 Example Test Ln/);
    expect(r.body.inquiries.list).toHaveLength(3);
    const item = (id: string) => r.body.inquiries.list.find((x: { id: string }) => x.id === id);
    expect(item(openId)).toMatchObject({ source: "website_form", state: "open", addressLine: "11 Example Test Ln", notes: "Synthetic note one", jobNumber: null });
    expect(item(filedId)).toMatchObject({ state: "filed" });
    expect(item(filedId).jobNumber).toMatch(/^P-\d+$/);
    expect(item(dismissedId).state).toBe("dismissed");
    // today holds only today's; 30d still leaves out the 60-day-old one
    expect((await website(w.ownerA, "today")).body.inquiries.count).toBe(1);
    expect((await website(w.ownerA, "30d")).body.inquiries.count).toBe(3);
  });

  it("the Project manager and Sales read the address and notes; the General contractor reads counts, sources, states, times and job numbers, and gets null address and notes", async () => {
    for (const m of [pm, w.estimatorA]) {
      const r = await website(m);
      expect(r.status, m.email).toBe(200);
      expect(r.body.inquiries.list.find((x: { id: string }) => x.id === openId)).toMatchObject({ addressLine: "11 Example Test Ln", notes: "Synthetic note one" });
    }
    const r = await website(gc);
    expect(r.status).toBe(200);
    expect(r.body.inquiries.count).toBe(3);
    for (const x of r.body.inquiries.list) {
      expect(x.addressLine).toBeNull();
      expect(x.notes).toBeNull();
      expect(x.inquiredAt).toEqual(expect.any(String));
    }
    expect(r.body.inquiries.list.find((x: { id: string }) => x.id === filedId).jobNumber).toMatch(/^P-\d+$/);
    expect(JSON.stringify(r.body)).not.toMatch(/Example Test Ln|Synthetic note/);
    // filing and dismissing stay A19's routes: refused to him
    const another = await inquiry("website_form", "16 Example Test Ln");
    expect((await w.request(gc, "POST", `/api/inquiries/${another}/file`, { workType: "replacement", nextAction: "Call", nextActionDue: "2026-12-10" })).status).toBe(403);
    expect((await w.request(gc, "POST", `/api/inquiries/${another}/dismiss`, { reason: "x" })).status).toBe(403);
    expect((await w.request(gc, "GET", "/api/inquiries")).status).toBe(403);
  });

  it("Crew and a signed-out caller are refused; another company's inquiries are not counted", async () => {
    expect((await website(w.crewA)).status).toBe(403);
    expect((await website(w.ownerB)).body.inquiries.count).toBe(0);
    expect((await w.request(null, "GET", "/api/tools/website")).status).toBe(401);
  });

  it("a filed inquiry's job number is null for a member without project.read, and null (the inquiry kept) once its job is soft-deleted", async () => {
    const projectId = (await w.pool.query("select filed_project_id from inquiry where id = $1", [filedId])).rows[0].filed_project_id as string;
    const jobNo = (await website(w.ownerA)).body.inquiries.list.find((x: { id: string }) => x.id === filedId).jobNumber as string;
    expect(jobNo).toMatch(/^P-\d+$/);
    const setPipeline = (level: string) => w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "pipeline", level });
    const before = (await website(w.ownerA)).body.inquiries.count as number;
    const entry = (b: { inquiries: { list: Array<{ id: string }> } }) => b.inquiries.list.find((x) => x.id === filedId);
    expect((await setPipeline("none")).status).toBe(201);
    try {
      const r = await website(w.estimatorA);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(entry(r.body)).toMatchObject({ state: "filed", jobNumber: null });
      expect(JSON.stringify(r.body)).not.toContain(jobNo);
      expect(JSON.stringify(r.body)).not.toContain(projectId);
    } finally {
      expect((await setPipeline("full")).status).toBe(201);
    }
    expect(entry((await website(w.estimatorA)).body)).toMatchObject({ jobNumber: jobNo });

    await w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [projectId, w.ownerA.userId]);
    for (const m of [w.ownerA, pm, w.estimatorA, gc]) {
      const r = await website(m);
      expect(r.status, m.email).toBe(200);
      expect(entry(r.body), m.email).toMatchObject({ state: "filed", jobNumber: null });
      expect(JSON.stringify(r.body), m.email).not.toContain(jobNo);
      expect(JSON.stringify(r.body), m.email).not.toContain(projectId);
    }
    expect((await website(w.ownerA)).body.inquiries.count).toBe(before);
  });

  it("the revenue line is absent with the switch off, present as unknown with a reason for the Owner always (Carson, 2026-12-16) and for the Project manager once on; never for the General contractor", async () => {
    const keys = (b: unknown) => Object.keys(b as object).filter((k) => /^revenueTotal/i.test(k));
    for (const m of [pm, gc]) expect(keys((await website(m)).body), m.email).toEqual([]);
    expect(JSON.stringify((await website(pm)).body)).not.toMatch(/revenue/i);
    expect((await website(w.ownerA)).body.revenueTotal).toBe("unknown");

    expect((await setSwitch("project_manager", true)).status).toBe(200);
    expect((await setSwitch("general_contractor", true)).status).toBe(200);
    for (const m of [w.ownerA, pm]) {
      const b = (await website(m)).body;
      expect(b.revenueTotal, m.email).toBe("unknown");
      expect(b.revenueTotalReasonCode, m.email).toBe("app.website-revenue-unknown");
      expect(b, m.email).not.toHaveProperty("revenueTotalReason");
      expect(JSON.stringify(b)).not.toMatch(/not defined yet/);
    }
    expect(keys((await website(gc)).body)).toEqual([]);
    // Sales hold no Customer amounts, so their own switch changes nothing for them.
    expect((await setSwitch("estimator", true)).status).toBe(200);
    expect(keys((await website(w.estimatorA)).body)).toEqual([]);

    expect((await setSwitch("owner_admin", false)).status).toBe(200);
    expect((await website(w.ownerA)).body.revenueTotal).toBe("unknown"); // the Owner's row stays on
  });

  it("a visit row seeded as the table's owner shows its figures for the range; a missing figure stays unknown, never zero", async () => {
    const today = (await website(w.ownerA)).body.today as string; // the company's local day
    const day = (n: number) => `'${today}'::date - ${n}`;
    await w.pool.query(
      `insert into website_visit_day (company_id, day, visitors, visits, views, bounce_rate, avg_duration_seconds, source_note) values
        ($1, ${day(0)}, 40, 55, 120, 42.50, 95, 'Synthetic note'),
        ($1, ${day(1)}, 30, 41, null, null, null, null),
        ($1, ${day(20)}, 10, 12, 30, 50.00, 60, null)`,
      [w.companyA],
    );
    const seven = (await website(w.ownerA, "7d")).body;
    expect(seven.firstUse).toBe(false);
    expect(seven.visits.days).toHaveLength(2);
    expect(seven.visits.days[1]).toMatchObject({ visitors: 30, visits: 41, views: null, bounceRate: null, avgDurationSeconds: null });
    expect(seven.visits.days[0]).toMatchObject({ visitors: 40, visits: 55, views: 120, bounceRate: 42.5, avgDurationSeconds: 95, sourceNote: "Synthetic note" });
    // 2 of the 7 days have a row: a day with no row is unknown, so no sum is given, however many figures are present
    expect(seven.visits.sums).toEqual({ visits: null, views: null });
    expect(seven.visits).toMatchObject({ daysCovered: 2, daysInRange: 7 });
    const thirty = (await website(gc, "30d")).body;
    expect(thirty.visits.days).toHaveLength(3);
    expect(thirty.visits.sums).toEqual({ visits: null, views: null });
    expect(thirty.visits).toMatchObject({ daysCovered: 3, daysInRange: 30 });
    // one day in the range, and it has a row: the sum is that day's figure (views are all there too)
    const one = (await website(w.ownerA, "today")).body;
    expect(one.visits.days).toHaveLength(1);
    expect(one.visits.sums).toEqual({ visits: 55, views: 120 });
    expect(one.visits).toMatchObject({ daysCovered: 1, daysInRange: 1 });
    expect((await website(w.ownerB, "30d")).body.firstUse).toBe(true);
  });

  it("the inquiry list says when it stops at 200", async () => {
    expect((await website(w.ownerA, "30d")).body.inquiries.truncated).toBe(false);
    await w.pool.query(
      "insert into inquiry (company_id, address_line, city, source_kind, received_at) select $1, n || ' Bulk Test Ln', 'Sioux Falls', 'website_form', now() from generate_series(1, 205) n",
      [w.companyA],
    );
    try {
      const r = (await website(w.ownerA, "today")).body.inquiries;
      expect(r.truncated).toBe(true);
      expect(r.list).toHaveLength(200);
      expect(r.count).toBeGreaterThan(200);
    } finally {
      await w.pool.query("delete from inquiry where address_line like '% Bulk Test Ln'");
    }
  });

  it("the app role only selects the table, and a request cannot write it", async () => {
    await expect(
      withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => c.query("insert into website_visit_day (company_id, day) values (app_company_id(), current_date - 100)")),
    ).rejects.toThrow(/permission denied/);
  });
});
