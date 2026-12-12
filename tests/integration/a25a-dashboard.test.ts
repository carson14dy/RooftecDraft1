import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { STEP_GROUPS } from "@rooftec/domain";
import { COMPANY_TOTAL_KEY } from "../../server/visibility";
import { hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, type ExecutedAt, paymentApiWorld } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";

// A25a: the Dashboard's three cards on real data. Routes are /api/home/*, not /dashboard (A16a's sweep treats /dashboard as totals).
// Synthetic data only.
describe.skipIf(!hasDatabase)("A25a: dashboard cards", () => {
  let w: World;
  let jaran: Member;
  let gabe: Member;
  let gabes: ExecutedAt;
  let elis: ExecutedAt;
  const get = (m: Member | null, path: string) => w.request(m, "GET", `/api/home/${path}`);
  const storm = (company: string, kind = "storm_opportunity", dismissedBy: string | null = null) =>
    w.pool.query(
      "insert into inquiry (company_id, address_line, city, source_kind, dismissed_at, dismissed_by, dismissed_reason) values ($1, '1 Storm Way', 'Sioux Falls', $2, $3::timestamptz, $4, $5)",
      [company, kind, dismissedBy ? new Date().toISOString() : null, dismissedBy, dismissedBy ? "duplicate" : null],
    );
  /** The audit row the API writes for a person's own change to a job, for a job the person did not create. */
  const touched = (m: Member, projectId: string, at: string) =>
    asMember(w, m, (c) => c.query("insert into audit_event (company_id, at, actor_user_id, action, table_name, record_id) values ($1, $2, $3, 'update', 'project', $4)", [w.companyA, at, m.userId, projectId]));

  beforeAll(async () => {
    w = await paymentApiWorld("a25a");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    gabes = await executedAt(w, "10000.00");
    elis = await executedAt(w, "12000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [gabes.projectId, gabe.userId]);
    await w.pool.query("update project set sold_by = null where id = $1", [elis.projectId]);
  }, 180_000);
  afterAll(async () => {
    await w?.close();
  });

  const stepsOfCompany = async (owner: Member) => {
    const open = (await w.request(owner, "GET", "/api/projects")).body as Array<{ step: string }>;
    const gone = (await w.request(owner, "GET", "/api/projects?status=retired")).body as Array<{ step: string }>;
    return [...open, ...gone].map((p) => p.step);
  };

  it("the strip's counts equal the step function over the seeded jobs, per group, with Lost & Dead on its own", async () => {
    const a = await newProject(w, w.ownerA, "1 Strip Rd");
    const b = await newProject(w, w.ownerA, "2 Strip Rd");
    await newProject(w, w.ownerA, "3 Strip Rd");
    const stage = (await w.request(w.ownerA, "GET", `/api/projects/${a.projectId}`)).body.stages.find((s: { key: string }) => s.key === "inspection");
    expect((await w.request(w.ownerA, "POST", `/api/projects/${a.projectId}/stages/inspection`, { state: "in_progress", revision: stage.revision })).status).toBe(200);
    const pb = (await w.request(w.ownerA, "GET", `/api/projects/${b.projectId}`)).body;
    expect((await w.request(w.ownerA, "POST", `/api/projects/${b.projectId}/retire`, { reason: "no_response", revision: pb.revision })).status).toBe(200);
    await storm(w.companyA);
    await storm(w.companyA, "website_form");
    await storm(w.companyA, "storm_opportunity", w.ownerA.userId);

    const r = await get(w.ownerA, "pipeline");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const steps = await stepsOfCompany(w.ownerA);
    const want = (list: readonly string[]) => list.reduce((n, s) => n + (s === "opportunity-leads" ? 1 : steps.filter((x) => x === s).length), 0);
    expect(r.body.groups.map((g: { key: string }) => g.key)).toEqual(STEP_GROUPS.map((g) => g.key));
    for (const g of STEP_GROUPS) {
      const got = r.body.groups.find((x: { key: string }) => x.key === g.key);
      expect(got.now, g.key).toBe(want(g.steps));
      for (const s of g.steps) expect(got.steps.find((x: { step: string }) => x.step === s).jobs, s).toBe(s === "opportunity-leads" ? 1 : steps.filter((x) => x === s).length);
    }
    expect(r.body.groups.find((g: { key: string }) => g.key === "lost-dead").now).toBeGreaterThanOrEqual(1);
    expect(r.body.groups.find((g: { key: string }) => g.key === "agreement").now).toBeGreaterThanOrEqual(2);
  });

  it("another company never counts", async () => {
    const before = await get(w.ownerB, "pipeline");
    await newProject(w, w.ownerB, "1 Other St");
    await storm(w.companyB);
    const after = await get(w.ownerB, "pipeline");
    expect(after.body.groups.find((g: { key: string }) => g.key === "leads").now).toBe(before.body.groups.find((g: { key: string }) => g.key === "leads").now + 2);
    const total = (g: Array<{ now: number }>) => g.reduce((n, x) => n + x.now, 0);
    expect(total(after.body.groups)).toBe((await stepsOfCompany(w.ownerB)).length + 1);
    const leadsB = await get(w.ownerB, "leads");
    expect(leadsB.body).toEqual({ opportunities: 1, inLeads: 1 });
  });

  it("the leads card counts open storm opportunities (not filed, not dismissed, not other kinds) and the jobs in Leads", async () => {
    const r = await get(w.ownerA, "leads");
    expect(r.status).toBe(200);
    expect(r.body.opportunities).toBe(1);
    const inLeads = (await stepsOfCompany(w.ownerA)).filter((s) => s === "leads").length;
    expect(r.body.inLeads).toBe(inLeads);
    const { rows } = await w.pool.query("select id from inquiry where company_id = $1 and source_kind = 'storm_opportunity' and dismissed_at is null", [w.companyA]);
    const filed = await w.request(w.ownerA, "POST", `/api/inquiries/${rows[0].id}/file`, { workType: "replacement", nextAction: "Call the owner", nextActionDue: "2026-12-10" });
    expect(filed.status, JSON.stringify(filed.body)).toBe(201);
    const after = await get(w.ownerA, "leads");
    expect(after.body).toEqual({ opportunities: 0, inLeads: inLeads + 1 });
    expect((await get(w.ownerA, "pipeline")).body.groups[0].steps[0]).toEqual({ step: "opportunity-leads", jobs: 0 });
  });

  it("Projects lists the last six jobs the person wrote to, newest first, with the job's own figure and unknown when unknown", async () => {
    for (let i = 0; i < 3; i++) await newProject(w, w.ownerA, `${i} Extra Rd`);
    const mine = await w.pool.query("select p.id from project p where p.company_id = $1 and p.status = 'open' order by p.created_at", [w.companyA]);
    const ids = mine.rows.map((x) => x.id as string);
    expect(ids.length).toBeGreaterThanOrEqual(7);
    for (const [i, id] of ids.entries()) await touched(w.ownerA, id, `2031-01-${String(10 + i).padStart(2, "0")}T12:00:00Z`);
    // The two executed jobs are the newest two and the oldest one is left off.
    await touched(w.ownerA, gabes.projectId, "2032-01-02T12:00:00Z");
    await touched(w.ownerA, elis.projectId, "2032-01-01T12:00:00Z");
    const r = await get(w.ownerA, "projects");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const list = r.body.projects as Array<{ id: string; jobNumber: string; contractCents: number | null; contractWord: string; step: string; address: string }>;
    expect(list).toHaveLength(6);
    expect(list.slice(0, 2).map((p) => p.id)).toEqual([gabes.projectId, elis.projectId]);
    expect(list[0]).toMatchObject({ contractCents: Number(gabes.totalCents), contractWord: "$10,000.00 contract", step: "agreement" });
    expect(list[1]!.contractCents).toBe(Number(elis.totalCents));
    // The figure is the one the job's own page shows.
    const own = await w.request(w.ownerA, "GET", `/api/projects/${gabes.projectId}/payments`);
    expect(own.body.summary.contract).toBe("10000.00");
    expect(list[0]!.contractWord).toBe("$10,000.00 contract"); // the display word is grouped; the summary field stays plain dollars
    const plain = list.slice(2);
    expect(plain.length).toBe(4);
    for (const p of plain.filter((x) => ids.includes(x.id))) {
      if (p.step === "agreement") continue;
      expect(p).toMatchObject({ contractCents: null, contractWord: "unknown" });
    }
    expect(plain.some((p) => p.contractWord === "unknown")).toBe(true);
    expect(new Set(list.map((p) => p.id)).size).toBe(6);
    // lastWorkedAt is the job's newest own write, in order.
    const at = (r.body.projects as Array<{ lastWorkedAt: string }>).map((p) => p.lastWorkedAt);
    expect(at[0]).toBe("2032-01-02T12:00:00.000Z");
    expect(at[1]).toBe("2032-01-01T12:00:00.000Z");
    expect([...at].sort().reverse()).toEqual(at);
    expect(list[0]!.jobNumber).toMatch(/^P-\d+$/);
    // Another person's writes and another company's jobs never show.
    expect((await get(w.crewA, "projects")).status).toBe(403);
    expect((await get(w.ownerB, "projects")).body.projects.every((p: { id: string }) => !ids.includes(p.id))).toBe(true);
  });

  it("Projects reads only the last 90 days of the person's own writes", async () => {
    const sam = await w.addMember(w.companyA, "estimator", "sam@company-a.test");
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    await touched(sam, gabes.projectId, daysAgo(120));
    const old = await get(sam, "projects");
    expect(old.status, JSON.stringify(old.body)).toBe(200);
    expect(old.body.projects).toEqual([]);
    await touched(sam, gabes.projectId, daysAgo(80));
    const recent = await get(sam, "projects");
    expect(recent.body.projects.map((p: { id: string }) => p.id)).toEqual([gabes.projectId]);
  });

  it("Sales see the figure on their own job only, and the General contractor none", async () => {
    await touched(gabe, gabes.projectId, "2033-01-02T12:00:00Z");
    await touched(gabe, elis.projectId, "2033-01-01T12:00:00Z");
    const r = await get(gabe, "projects");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const [mineJob, other] = r.body.projects;
    expect(mineJob.id).toBe(gabes.projectId);
    expect(mineJob.contractCents).toBe(Number(gabes.totalCents));
    expect(other.id).toBe(elis.projectId);
    expect(other).toMatchObject({ amountsWithheld: true });
    expect(other).not.toHaveProperty("contractCents");
    expect(other).not.toHaveProperty("contractWord");
    await touched(jaran, gabes.projectId, "2033-01-03T12:00:00Z");
    const g = await get(jaran, "projects");
    if (g.status === 200) for (const p of g.body.projects) expect(Object.keys(p).filter((k) => /contract/i.test(k))).toEqual([]);
    else expect(g.status).toBe(403);
  });

  it("with every revenue switch off, no /api/home answer carries a summed-money key, and the cards still answer", async () => {
    const keys = (v: unknown, out: string[] = []): string[] => {
      if (Array.isArray(v)) v.forEach((x) => keys(x, out));
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); keys(x, out); }
      return out;
    };
    for (const who of [w.ownerA, gabe, jaran]) {
      for (const p of ["pipeline", "projects", "leads"]) {
        const r = await get(who, p);
        if (r.status !== 200) { expect(r.status, `${who.email} ${p}`).toBe(403); continue; }
        expect(keys(r.body).filter((k) => COMPANY_TOTAL_KEY.test(k) || /^(companyTotal|revenueTotal|pipelineTotal|paidTotal|outstandingTotal)/i.test(k)), p).toEqual([]);
      }
    }
    expect((await get(w.ownerA, "pipeline")).status).toBe(200);
    expect((await get(null, "pipeline")).status).toBe(401);
  });
});
