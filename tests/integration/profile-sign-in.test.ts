import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, signIn, type Member, type World } from "./helpers";

// Settings, Your profile: a member changes their own name and password through Better Auth's own routes (/api/auth/update-user and
// /api/auth/change-password), the same calls the page makes. The refusal while viewing as is held by a16b-view-as.test.ts
// ("refuses Better Auth's own changes while previewing"). Synthetic data only.
describe.skipIf(!hasDatabase)("Your profile: own name and password", () => {
  let w: World;
  let pm: Member;
  const call = async (cookie: string, path: string, body: unknown) => {
    const res = await fetch(`${w.baseURL}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: w.baseURL, cookie }, body: JSON.stringify(body) });
    const text = await res.text();
    return { res, status: res.status, body: text ? JSON.parse(text) : null };
  };
  const me = async (cookie: string) => {
    const res = await fetch(`${w.baseURL}/api/me`, { headers: { cookie, origin: w.baseURL } });
    return { status: res.status, body: res.status === 200 ? await res.json() : null };
  };

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "profile-pm@company-a.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("changes the member's own name, and the app shows it", async () => {
    const own = (await signIn(w, pm.email, pm.password)).cookie;
    const r = await call(own, "/api/auth/update-user", { name: "Pat Planner" });
    expect(r.status).toBe(200);
    expect((await w.pool.query<{ name: string }>("select name from auth_user where id = $1", [pm.userId])).rows[0]!.name).toBe("Pat Planner");
    expect((await me(own)).body.name).toBe("Pat Planner");
  });

  it("refuses a wrong current password with the server's sentence and changes nothing", async () => {
    const own = (await signIn(w, pm.email, pm.password)).cookie;
    const r = await call(own, "/api/auth/change-password", { currentPassword: "not-the-password-1", newPassword: "A-new-password-123", revokeOtherSessions: true });
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(typeof r.body.message).toBe("string");
    expect((await signIn(w, pm.email, pm.password)).status).toBe(200);
  });

  it("changes the password with the current one: the old one then fails sign-in, the new one works, and another device's session ends", async () => {
    const other = (await signIn(w, pm.email, pm.password)).cookie; // another device
    const own = (await signIn(w, pm.email, pm.password)).cookie;
    expect((await me(other)).status).toBe(200);
    const next = "A-new-password-123";
    const r = await call(own, "/api/auth/change-password", { currentPassword: pm.password, newPassword: next, revokeOtherSessions: true });
    expect(r.status).toBe(200);
    expect((await signIn(w, pm.email, pm.password)).status).not.toBe(200);
    expect((await signIn(w, pm.email, next)).status).toBe(200);
    expect((await me(other)).status).toBe(401);
  });
});
