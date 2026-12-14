import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, signIn, type Member, type World } from "./helpers";

// Settings, Your profile, finished: the server checks the name's limits whoever calls update-user, and a name or password change
// writes one audit row with no password material. Synthetic data only.
describe.skipIf(!hasDatabase)("Your profile: name limits and audit rows", () => {
  let w: World;
  let pm: Member;
  const call = async (cookie: string, path: string, body: unknown) => {
    const res = await fetch(`${w.baseURL}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: w.baseURL, cookie }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  const nameOf = async () => (await w.pool.query<{ name: string }>("select name from auth_user where id = $1", [pm.userId])).rows[0]!.name;
  const rows = async () =>
    (await w.pool.query<Record<string, unknown>>("select * from audit_event where table_name = 'auth_user' and record_id = $1 order by id", [pm.userId])).rows;

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "audit-pm@company-a.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("refuses a blank or over-long name sent straight to the route, with a sentence, and changes nothing", async () => {
    const own = (await signIn(w, pm.email, pm.password)).cookie;
    const before = await nameOf();
    for (const name of ["   ", "", "x".repeat(101), 42]) {
      const r = await call(own, "/api/auth/update-user", { name });
      expect(r.status, String(name)).toBe(400);
      expect(typeof r.body.message).toBe("string");
    }
    expect(await nameOf()).toBe(before);
    expect(await rows()).toHaveLength(0);
  });

  it("an update that carries no name passes through untouched: no refusal, no name change, no audit row", async () => {
    const own = (await signIn(w, pm.email, pm.password)).cookie;
    const before = await nameOf();
    const start = (await rows()).length;
    const r = await call(own, "/api/auth/update-user", { image: "https://example.test/pat.png" });
    expect(r.status).toBe(200);
    expect(await nameOf()).toBe(before);
    expect((await w.pool.query<{ image: string }>("select image from auth_user where id = $1", [pm.userId])).rows[0]!.image).toBe("https://example.test/pat.png");
    expect(await rows()).toHaveLength(start);
  });

  it("a session with no company is refused on both routes, with a sentence, and nothing changes", async () => {
    const lone = await w.addMember(w.companyA, "project_manager", "audit-lone@company-a.test");
    const own = (await signIn(w, lone.email, lone.password)).cookie;
    await w.pool.query(`update auth_session set "activeCompanyId" = null where "userId" = $1`, [lone.userId]);
    const nameBefore = (await w.pool.query<{ name: string }>("select name from auth_user where id = $1", [lone.userId])).rows[0]!.name;
    const named = await call(own, "/api/auth/update-user", { name: "Nobody Audited" });
    expect(named.status).toBe(403);
    expect(typeof named.body.message).toBe("string");
    const changed = await call(own, "/api/auth/change-password", { currentPassword: lone.password, newPassword: "Another-new-password-1" });
    expect(changed.status).toBe(403);
    expect((await w.pool.query<{ name: string }>("select name from auth_user where id = $1", [lone.userId])).rows[0]!.name).toBe(nameBefore);
    expect((await signIn(w, lone.email, lone.password)).status).toBe(200);
  });

  it("with no session at all, Better Auth's own 401 answers (sign in again), not the audit refusal, and nothing changes", async () => {
    const start = (await rows()).length;
    const before = await nameOf();
    const named = await call("", "/api/auth/update-user", { name: "No Session" });
    expect(named.status).toBe(401);
    const changed = await call("", "/api/auth/change-password", { currentPassword: pm.password, newPassword: "Another-new-password-2" });
    expect(changed.status).toBe(401);
    expect(await nameOf()).toBe(before);
    expect(await rows()).toHaveLength(start);
  });

  it("a good name change stores the trimmed name and writes exactly one audit row, before and after", async () => {
    const own = (await signIn(w, pm.email, pm.password)).cookie;
    const old = await nameOf();
    expect((await call(own, "/api/auth/update-user", { name: "  Pat Planner  " })).status).toBe(200);
    expect(await nameOf()).toBe("Pat Planner");
    const found = await rows();
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ company_id: w.companyA, actor_user_id: pm.userId, action: "update", before: { name: old }, after: { name: "Pat Planner" } });
  });

  it("a failed password change writes nothing; a good one writes one row with no password material", async () => {
    const own = (await signIn(w, pm.email, pm.password)).cookie;
    const start = (await rows()).length;
    const bad = await call(own, "/api/auth/change-password", { currentPassword: "not-the-password-1", newPassword: "A-new-password-123", revokeOtherSessions: true });
    expect(bad.status).toBeGreaterThanOrEqual(400);
    expect(await rows()).toHaveLength(start);

    const next = "A-new-password-123";
    expect((await call(own, "/api/auth/change-password", { currentPassword: pm.password, newPassword: next, revokeOtherSessions: true })).status).toBe(200);
    const found = await rows();
    expect(found).toHaveLength(start + 1);
    const row = found[found.length - 1]!;
    expect(row).toMatchObject({ company_id: w.companyA, actor_user_id: pm.userId, action: "update", before: null, after: { password: "changed", otherSessionsEnded: true } });
    const everything = JSON.stringify(row);
    expect(everything).not.toContain(pm.password);
    expect(everything).not.toContain(next);
    const hash = (await w.pool.query<{ password: string }>(`select password from auth_account where "userId" = $1 and password is not null`, [pm.userId])).rows[0]!.password;
    expect(everything).not.toContain(hash);
  });
});
