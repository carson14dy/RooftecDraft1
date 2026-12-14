import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { resetPassword } from "../../server/app";
import { createWorld, hasDatabase, runtimeOn, type World } from "./helpers";

// Owner-only mode: only the company's Owner signs in or keeps a session. Synthetic data only.
describe.skipIf(!hasDatabase)("owner-only mode", () => {
  let w: World;
  let on: Awaited<ReturnType<typeof runtimeOn>>;
  beforeAll(async () => {
    w = await createWorld(); // mode off here: every role signs in, and these sessions exist before the mode turns on
    on = await runtimeOn(w, {}, { ownerOnly: true });
  }, 120_000);
  afterAll(async () => {
    await on?.close();
    await w?.close();
  });

  const signInRaw = (email: string, password: string) =>
    fetch(`${on.baseURL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: on.baseURL },
      body: JSON.stringify({ email, password }),
    }).then(async (r) => ({ status: r.status, cookies: r.headers.getSetCookie(), body: (await r.json().catch(() => null)) as any }));
  const sessions = async (userId: string) => Number((await w.pool.query(`select count(*) from auth_session where "userId" = $1`, [userId])).rows[0].count);

  it("the Owner signs in, reads, writes, manages a member, changes a setting and uses View as", async () => {
    const o = w.ownerA;
    const si = await signInRaw(o.email, o.password);
    expect(si.status).toBe(200);
    expect((await w.pool.query(`select "activeCompanyId" from auth_session where "userId" = $1 order by "createdAt" desc limit 1`, [o.userId])).rows[0].activeCompanyId).toBe(w.companyA);
    expect((await on.request(o, "GET", "/api/me")).body.isOwner).toBe(true);
    expect((await on.request(o, "GET", "/api/company")).status).toBe(200);
    const name = (await on.request(o, "GET", "/api/company")).body;
    expect((await on.request(o, "PATCH", "/api/company", { name: name.name, revision: name.revision, legalName: "Synthetic Roofing LLC" })).status).toBe(200);
    const members = await on.request(o, "GET", "/api/members");
    expect(members.status).toBe(200);
    const crew = members.body.find((m: any) => m.user_id === w.crewA.userId);
    expect((await on.request(o, "PATCH", `/api/members/${crew.id}`, { role: "crew", revision: crew.revision })).status).toBe(200);
    expect((await on.request(o, "GET", "/api/settings")).status).toBeLessThan(500);
    const pm = await w.addMember(w.companyA, "project_manager", "pm-a@company-a.test");
    expect((await on.request(o, "POST", "/api/view-as", { membershipId: pm.membershipId })).status).toBe(200);
    expect((await on.request(o, "GET", "/api/me")).status).toBe(200);
    expect((await on.request(o, "DELETE", "/api/view-as")).status).toBe(200);
  });

  it("every other role's sign-in is refused 403 OWNER_ONLY with no cookie and no session", async () => {
    const roles = ["project_manager", "estimator", "general_contractor", "crew"] as const;
    for (const role of roles) {
      const m = await w.addMember(w.companyA, role, `${role}-refused@company-a.test`);
      const before = await sessions(m.userId);
      const r = await signInRaw(m.email, m.password);
      expect(r.status, role).toBe(403);
      expect(r.body.code, role).toBe("OWNER_ONLY");
      expect(r.cookies, role).toEqual([]);
      expect(await sessions(m.userId), role).toBe(before);
    }
    const wrong = await signInRaw(w.crewA.email, "Synthetic-wrong-pw-1");
    expect(wrong.status).not.toBe(403);
  });

  it("an existing non-Owner session gets 401 owner_only, and View as cannot get past it", async () => {
    // The cookies were made on the mode-off runtime; the same database and secret make them live here.
    const withCookie = (m: { cookie: string }, method: string, path: string, body?: unknown) =>
      fetch(`${on.baseURL}${path}`, {
        method,
        headers: { "content-type": "application/json", origin: on.baseURL, cookie: m.cookie },
        body: body === undefined ? undefined : JSON.stringify(body),
      }).then(async (r) => ({ status: r.status, body: (await r.json().catch(() => null)) as any }));
    for (const m of [w.crewA, w.estimatorA]) {
      const r = await withCookie(m, "GET", "/api/me");
      expect(r.status).toBe(401);
      expect(r.body.reason).toBe("owner_only");
      expect(r.body.message).toBe("Rooftec is private to its Owner for now. Only the Owner signs in.");
    }
    expect((await withCookie(w.crewA, "GET", "/api/company")).status).toBe(401);
    expect((await withCookie(w.crewA, "POST", "/api/view-as", { membershipId: w.estimatorA.membershipId })).status).toBe(401);
  });

  const oldSession = async (email: string) => {
    const m = await w.addMember(w.companyA, "project_manager", email); // signed in on the mode-off runtime
    const live = async () => Number((await w.pool.query(`select count(*) from auth_session where "userId" = $1`, [m.userId])).rows[0].count);
    expect(await live()).toBe(1);
    return { m, live };
  };
  const withCookie = (cookie: string, method: string, path: string) =>
    fetch(`${on.baseURL}${path}`, { method, headers: { origin: on.baseURL, cookie } }).then(async (r) => ({ status: r.status, body: (await r.json().catch(() => null)) as any }));

  it("a session made before the mode was on is refused on Better Auth's own routes and deleted", async () => {
    const { m, live } = await oldSession("pm-old-1@company-a.test");
    const r = await withCookie(m.cookie, "GET", "/api/auth/get-session");
    expect(r.status).toBe(401);
    expect(r.body.reason).toBe("owner_only");
    expect(await live()).toBe(0);
  });

  it("the same session's /api/me answer deletes its row", async () => {
    const { m, live } = await oldSession("pm-old-2@company-a.test");
    const r = await withCookie(m.cookie, "GET", "/api/me");
    expect(r.status).toBe(401);
    expect(r.body.reason).toBe("owner_only");
    expect(await live()).toBe(0);
  });

  it("POST /members and POST /companies are refused 403 owner_only", async () => {
    const a = await on.request(w.ownerA, "POST", "/api/members", { email: "new@company-a.test", name: "New", role: "crew" });
    expect(a.status).toBe(403);
    expect(a.body.error ?? a.body.code).toBe("owner_only");
    const b = await on.request(w.ownerA, "POST", "/api/companies", { name: "Another Roofing" });
    expect(b.status).toBe(403);
  });

  it("switching to a company where the person is not the Owner is refused", async () => {
    const o = w.ownerA;
    // An Admin (not the Owner) of company B: the person's own membership there is not the Owner's.
    await w.pool.query("insert into membership (company_id, user_id, role) values ($1, $2, 'owner_admin')", [w.companyB, o.userId]);
    const r = await on.request(o, "POST", `/api/companies/${w.companyB}/switch`);
    expect(r.status).toBe(403);
    expect(r.body.error ?? r.body.code).toBe("owner_only");
    expect((await on.request(o, "GET", "/api/me")).status).toBe(200);
    expect((await on.request(o, "POST", `/api/companies/${w.companyA}/switch`)).status).toBe(200);
  });

  it("reset-password gives a token that sets a new password and ends old sessions; an unknown email is refused", async () => {
    // resetPassword reads DATABASE_URL (the owner pool), so point it at this world's database for the call.
    const saved = process.env.DATABASE_URL;
    process.env.DATABASE_URL = w.dbUrl;
    try {
      await expect(resetPassword({ email: "nobody@nowhere.test" })).rejects.toThrow(/No account/);
      const o = w.ownerB;
      const first = await resetPassword({ email: o.email });
      const second = await resetPassword({ email: o.email.toUpperCase() });
      expect((await w.pool.query("select 1 from auth_verification where identifier = $1", [`reset-password:${first.setPasswordToken}`])).rowCount).toBe(0);
      expect((await on.request(null, "POST", "/api/auth/reset-password", { token: first.setPasswordToken, newPassword: "Synthetic-old-token-1" })).status).toBe(400);
      expect(await sessions(o.userId)).toBeGreaterThan(0);
      const done = await on.request(null, "POST", "/api/auth/reset-password", { token: second.setPasswordToken, newPassword: "Synthetic-new-pw-1" });
      expect(done.status).toBe(200);
      expect(await sessions(o.userId)).toBe(0);
      expect((await signInRaw(o.email, o.password)).status).not.toBe(200);
      expect((await signInRaw(o.email, "Synthetic-new-pw-1")).status).toBe(200);
    } finally {
      process.env.DATABASE_URL = saved;
    }
  });

  it("a customer link still works", async () => {
    const r = await fetch(`${on.baseURL}/api/public/link/not-a-live-link`, { headers: { origin: on.baseURL } });
    expect(r.status).not.toBe(401); // the link path never resolves a session, so owner-only mode cannot refuse it
  });
});
