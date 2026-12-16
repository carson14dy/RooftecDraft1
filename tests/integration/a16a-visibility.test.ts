import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Actor, HttpError } from "../../server/authorize";
import { COMPANY_TOTAL_KEY, requireRevenueTotals, REVENUE_OFF, totals } from "../../server/visibility";
import { readViewer } from "../../server/viewer";
import { attemptWithMessage } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// A16a (plan 4.1, Stage 3; plan 1.4, 1.4a, W3): Show revenue totals. One switch per role, stored on the server (migration 045), off for
// every role until the Owner or an Admin turns it on, the Owner's own included. The gate is `totals()` (server/visibility.ts), which every
// route that answers a company total is wrapped in; the sweeps in a15-sweeps.test.ts call every registered route with every switch off
// and fail on a company-total key in any answer. Synthetic data only.
describe.skipIf(!hasDatabase)("A16a: Show revenue totals", () => {
  let w: World;
  let allen: Member;
  let jaran: Member;
  let admin: Member;
  const ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor"] as const;

  beforeAll(async () => {
    w = await createWorld();
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const switches = async (m: Member = w.ownerA) => (await w.request(m, "GET", "/api/company/revenue-switch")).body.switches as Array<{ role: string; on: boolean; who: string }>;
  const set = (role: string, on: boolean, extra: object = { confirmed: true }) => w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role, on, ...extra });
  /** The gate as a route runs it: inside the person's tenant transaction, with the role the session's membership gives. */
  const gate = (m: Member, role: string) => asMember(w, m, async (c) => {
    try {
      await requireRevenueTotals(c, { role } as Actor);
      return "open";
    } catch (e) {
      return e instanceof HttpError ? `${e.status} ${e.code}` : "error";
    }
  });
  const ASSERT = [
    ["owner_admin", () => w.ownerA],
    ["project_manager", () => allen],
    ["estimator", () => w.estimatorA],
    ["general_contractor", () => jaran],
    ["crew", () => w.crewA],
  ] as const;

  it("shows every switch off by default except the Owner's, which is always on (Carson, 2026-12-16), and the totals gate refuses the other roles (Crew too)", async () => {
    expect((await switches()).map((s) => [s.role, s.on])).toEqual(ROLES.map((r) => [r, r === "owner_admin"]));
    for (const [role, who] of ASSERT) expect(await gate(who(), role), role).toBe(role === "owner_admin" ? "open" : "403 revenue_totals_off");
    expect((await w.request(w.ownerA, "GET", "/api/me")).body.revenueTotals).toBe(true);
    for (const m of [allen, w.estimatorA, jaran, w.crewA]) expect((await w.request(m, "GET", "/api/me")).body.revenueTotals, m.email).toBe(false);
  });

  it("answers a wrapped handler 403 with its one line until the switch is on, and runs the handler once it is", async () => {
    const handler = totals(async () => ({ body: { companyTotal: "unreached" } }));
    const run = (m: Member, role: string) => asMember(w, m, (c) => handler({} as never, { role } as Actor, c).then((r) => r.body, (e: HttpError) => ({ status: e.status, message: e.message })));
    expect(await run(w.ownerA, "owner_admin")).toEqual({ companyTotal: "unreached" });
    expect(await run(jaran, "general_contractor")).toEqual({ status: 403, message: REVENUE_OFF });
  });

  it("turns a role on only with the confirm, and the Owner can turn the General contractor's on; only that role changes", async () => {
    const noConfirm = await set("general_contractor", true, {});
    expect(noConfirm.status, JSON.stringify(noConfirm.body)).toBe(400);
    expect(noConfirm.body.error).toBe("confirm_required");
    expect((await set("general_contractor", true, { confirmed: false })).status).toBe(400);
    const on = await set("general_contractor", true);
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body.switches.map((s: { role: string; on: boolean }) => [s.role, s.on])).toEqual([["owner_admin", true], ["project_manager", false], ["estimator", false], ["general_contractor", true]]);
    expect(await gate(jaran, "general_contractor")).toBe("open");
    for (const [role, who] of ASSERT.filter(([r]) => r !== "general_contractor")) expect(await gate(who(), role), role).toBe(role === "owner_admin" ? "open" : "403 revenue_totals_off");
    // The next request reads it (FX02): his own /me says so; the others' do not.
    expect((await w.request(jaran, "GET", "/api/me")).body.revenueTotals).toBe(true);
    expect((await w.request(allen, "GET", "/api/me")).body.revenueTotals).toBe(false);
  });

  it("turns a role off with no question, keeps the history, and names who holds each role", async () => {
    expect((await set("project_manager", true)).status).toBe(200);
    expect(await gate(allen, "project_manager")).toBe("open");
    const off = await set("project_manager", false, {});
    expect(off.status).toBe(200);
    expect(await gate(allen, "project_manager")).toBe("403 revenue_totals_off");
    // Saying the same again adds no row.
    const before = Number((await w.pool.query("select count(*) as n from revenue_visibility")).rows[0].n);
    expect((await set("project_manager", false, {})).status).toBe(200);
    expect(Number((await w.pool.query("select count(*) as n from revenue_visibility")).rows[0].n)).toBe(before);
    const who = Object.fromEntries((await switches()).map((s) => [s.role, s.who]));
    expect(who.project_manager).toBe("allen");
    expect(who.general_contractor).toBe("jaran");
  });

  it("lets only the Owner or an Admin read or change it (the settings line): an Admin shares the Owner's row; nobody else, Crew included", async () => {
    for (const m of [allen, w.estimatorA, jaran, w.crewA]) {
      expect((await w.request(m, "GET", "/api/company/revenue-switch")).status, m.email).toBe(403);
      expect((await w.request(m, "POST", "/api/company/revenue-switch", { role: "estimator", on: true, confirmed: true })).status, m.email).toBe(403);
    }
    expect((await w.request(admin, "POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true })).status).toBe(200);
    expect(await gate(w.ownerA, "owner_admin")).toBe("open");
    expect(await gate(admin, "owner_admin")).toBe("open");
    expect((await w.request(admin, "GET", "/api/me")).body.revenueTotals).toBe(true);
    expect((await w.request(w.ownerA, "POST", "/api/company/revenue-switch", { role: "crew", on: true, confirmed: true })).status).toBe(400);
    // Turning the Owner's row off stores nothing and changes nothing: it is always on.
    expect((await set("owner_admin", false, {})).status).toBe(200);
    expect(await gate(w.ownerA, "owner_admin")).toBe("open");
  });

  it("is refused in the database for anyone but an active Owner/Admin, append-only, audited and in the record export", async () => {
    const insert = "insert into revenue_visibility (company_id, role, shown, created_by) values (app_company_id(), 'estimator', true, app_user_id())";
    for (const m of [allen, w.estimatorA, jaran, w.crewA]) expect(await asMember(w, m, (c) => attemptWithMessage(c, insert)), m.email).toMatch(/^42501/);
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, insert))).toBe("no error");
    expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "insert into revenue_visibility (company_id, role, shown, created_by) values (app_company_id(), 'crew', true, app_user_id())"))).toMatch(/^23514/);
    await expect(w.pool.query("update revenue_visibility set shown = false")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("delete from revenue_visibility")).rejects.toThrow(/append-only/);
    const n = Number((await w.pool.query("select count(*) as n from revenue_visibility where company_id = $1", [w.companyA])).rows[0].n);
    const audited = Number((await w.pool.query("select count(*) as n from audit_event where table_name = 'revenue_visibility' and company_id = $1", [w.companyA])).rows[0].n);
    expect(audited).toBe(n);
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    const csv = strFromU8(unzipSync(new Uint8Array(await res.arrayBuffer()))["csv/revenue_visibility.csv"]!);
    expect(csv.split("\r\n")[0]).toContain("shown");
    expect(csv).toContain("general_contractor");
  });

  it("keeps another company's switches apart, and sends the Owner's viewer the four rows and nobody else's", async () => {
    // Company A has its General contractor on (test 3): B's stays off, so a gate with no tenant filter would open here.
    expect(await gate(w.ownerB, "general_contractor")).toBe("403 revenue_totals_off");
    expect((await switches(w.ownerB)).map((s) => [s.role, s.on])).toEqual(ROLES.map((r) => [r, r === "owner_admin"]));
    const owner = await readViewer(w.auth, w.requests, new Headers({ cookie: w.ownerA.cookie }));
    expect(owner?.revenueSwitches?.map((s) => s.role)).toEqual([...ROLES]);
    expect(owner?.revenueTotals).toBe(true);
    for (const m of [allen, jaran, w.estimatorA]) expect((await readViewer(w.auth, w.requests, new Headers({ cookie: m.cookie })))?.revenueSwitches, m.email).toBeUndefined();
  });

  it("refuses a revoked Admin, through the route and through direct SQL", async () => {
    const gone = await w.addMember(w.companyA, "owner_admin", "gone@company-a.test");
    expect((await w.request(gone, "POST", "/api/company/revenue-switch", { role: "estimator", on: true, confirmed: true })).status).toBe(200);
    await w.pool.query("update membership set revoked_at = now() where id = $1", [gone.membershipId]);
    const r = await w.request(gone, "POST", "/api/company/revenue-switch", { role: "estimator", on: false });
    expect([401, 403]).toContain(r.status);
    expect(await asMember(w, gone, (c) => attemptWithMessage(c, "insert into revenue_visibility (company_id, role, shown, created_by) values (app_company_id(), 'estimator', false, app_user_id())"))).toMatch(/^(42501|P0001|\w+): /);
    expect((await switches()).find((s) => s.role === "estimator")?.on).toBe(true);
    await set("estimator", false, {});
  });

  it("answers 403 to a role whose switch is off on every dashboard and reports route, and never to the Owner (a new totals route without totals() fails here)", async () => {
    const stack = (w.runtime.router as unknown as { stack: Array<{ route?: { path: string; methods: Record<string, boolean> } }> }).stack;
    const paths = stack.flatMap((l) => (l.route && l.route.methods.get ? [l.route.path] : [])).filter((p) => /^\/(dashboard|reports)(\/|$)/.test(p));
    for (const p of paths) {
      const url = "/api" + p.replace(/:\w+/g, "00000000-0000-4000-8000-000000000000");
      const res = await w.request(allen, "GET", url);
      expect([res.status, res.body.error], p).toEqual([403, /cpa-export/.test(p) ? "forbidden" : "revenue_totals_off"]); // the CPA export is Owner/Admin only, before its switch
      const own = await w.request(w.ownerA, "GET", url);
      expect(own.body?.error, p).not.toBe("revenue_totals_off");
    }
  });

  it("names a company total by its key: the detector the sweeps use", () => {
    for (const k of ["companyTotal", "companyTotalPaid", "revenueTotal", "pipelineTotalCents", "paidTotal", "outstandingTotal"]) expect(COMPANY_TOTAL_KEY.test(k), k).toBe(true);
    for (const k of ["total", "contractTotal", "paid", "outstanding", "revenue"]) expect(COMPANY_TOTAL_KEY.test(k), k).toBe(false);
  });
});
