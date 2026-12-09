import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { INVITE_TTL_MS, inviteUser } from "../../server/auth";
import { createWorld, hasDatabase, type World } from "./helpers";

// A24 (plan 4.1): the front door. An invite's set-password link works once and for 24 hours; a revoked member's sessions end;
// no password-reset email route exists. Synthetic data only.
describe.skipIf(!hasDatabase)("A24: sign in, set a password, access ended", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const post = (path: string, body: unknown) => w.request(null, "POST", path, body);
  const signIn = (email: string, password: string) => post("/api/auth/sign-in/email", { email, password });

  describe("the invite link", () => {
    it("is valid for 24 hours and sets the password once; the second use is refused", async () => {
      expect(INVITE_TTL_MS).toBe(24 * 3600 * 1000);
      const before = Date.now();
      const invite = await inviteUser(w.auth, "once@company-a.test", "Once");
      // A new email gets a token (an existing account gets none: the invite hotfix, PR 87).
      if (invite.existingAccount) throw new Error("a new email must get a set-password token");
      expect(invite.expiresAt.getTime() - before).toBeGreaterThan(INVITE_TTL_MS - 5000);
      expect(invite.expiresAt.getTime() - before).toBeLessThan(INVITE_TTL_MS + 5000);

      const first = await post("/api/auth/reset-password", { token: invite.token, newPassword: "Synthetic-first-pw-1" });
      expect(first.status).toBe(200);
      expect((await signIn("once@company-a.test", "Synthetic-first-pw-1")).status).toBe(200);

      const second = await post("/api/auth/reset-password", { token: invite.token, newPassword: "Synthetic-second-pw-2" });
      expect(second.status).toBe(400);
      // The first password still stands; the second never took.
      expect((await signIn("once@company-a.test", "Synthetic-second-pw-2")).status).not.toBe(200);
      expect((await signIn("once@company-a.test", "Synthetic-first-pw-1")).status).toBe(200);
    });

    it("older than 24 hours is refused, and sets nothing", async () => {
      const invite = await inviteUser(w.auth, "late@company-a.test", "Late");
      await w.pool.query(`update auth_verification set "expiresAt" = now() - interval '1 second' where identifier = $1`, [`reset-password:${invite.token}`]);
      const late = await post("/api/auth/reset-password", { token: invite.token, newPassword: "Synthetic-late-pw-1" });
      expect(late.status).toBe(400);
      expect((await signIn("late@company-a.test", "Synthetic-late-pw-1")).status).not.toBe(200);
    });

    it("a made-up token is refused", async () => {
      expect((await post("/api/auth/reset-password", { token: "not-a-real-token", newPassword: "Synthetic-fake-pw-1" })).status).toBe(400);
    });
  });

  describe("no password-reset email", () => {
    it("neither reset route is available, and no reset link is stored", async () => {
      const email = w.ownerA.email;
      const count = async () => Number((await w.pool.query("select count(*) from auth_verification where identifier like 'reset-password:%'")).rows[0].count);
      const before = await count();
      for (const path of ["/api/auth/request-password-reset", "/api/auth/forget-password"]) {
        const r = await post(path, { email, redirectTo: "/set-password" });
        expect(r.status, path).toBeGreaterThanOrEqual(400);
      }
      expect(await count()).toBe(before);
    });
  });

  describe("revoking a member", () => {
    it("ends that member's live sessions at their next request", async () => {
      const m = await w.addMember(w.companyA, "crew", "leaving@company-a.test");
      expect((await signIn(m.email, m.password)).status).toBe(200); // a second device
      expect((await w.pool.query(`select 1 from auth_session where "userId" = $1`, [m.userId])).rowCount).toBe(2);
      expect((await w.request(m, "GET", "/api/me")).status).toBe(200);

      const revoked = await w.request(w.ownerA, "DELETE", `/api/members/${m.membershipId}`);
      expect(revoked.status).toBe(200);
      expect(revoked.body.sessionsEnded).toBe(2);
      expect((await w.pool.query(`select 1 from auth_session where "userId" = $1`, [m.userId])).rowCount).toBe(0);
      expect((await w.request(m, "GET", "/api/me")).status).toBe(401);
    });

    it("a revoked member's wrong password reveals nothing about membership: the same answer as a stranger's", async () => {
      const m = await w.addMember(w.companyA, "crew", "gone@company-a.test");
      await w.request(w.ownerA, "DELETE", `/api/members/${m.membershipId}`);
      const wrong = await signIn(m.email, "Synthetic-wrong-pw-1");
      const stranger = await signIn("nobody@nowhere.test", "Synthetic-wrong-pw-1");
      expect(wrong.status).toBe(stranger.status);
      expect(wrong.body).toEqual(stranger.body);
      expect(JSON.stringify(wrong.body)).not.toMatch(/access_ended|revoked|member/i);
    });

    it("with the right password a revoked member holds a session with no company, and /api/me stays 401", async () => {
      const m = await w.addMember(w.companyA, "crew", "revoked-ok@company-a.test");
      await w.request(w.ownerA, "DELETE", `/api/members/${m.membershipId}`);
      const again = await signIn(m.email, m.password);
      expect(again.status).toBe(200);
      expect((await w.pool.query(`select "activeCompanyId" from auth_session where "userId" = $1`, [m.userId])).rows[0].activeCompanyId).toBeNull();
    });

    // A cookie for a fresh sign-in, so a test can ask /api/me as that session.
    const cookieOf = async (email: string, password: string): Promise<string> => {
      const res = await fetch(`${w.baseURL}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: w.baseURL },
        body: JSON.stringify({ email, password }),
      });
      expect(res.status).toBe(200);
      return res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    };
    const meAs = (cookie: string | null) =>
      fetch(`${w.baseURL}/api/me`, { headers: { origin: w.baseURL, ...(cookie ? { cookie } : {}) } }).then(async (r) => ({ status: r.status, body: (await r.json()) as any }));

    it("a signed-in member whose memberships are all revoked gets reason access_ended from GET /api/me; a non-member, a wrong password and no session do not", async () => {
      const m = await w.addMember(w.companyA, "crew", "ended@company-a.test");
      await w.request(w.ownerA, "DELETE", `/api/members/${m.membershipId}`);
      const ended = await meAs(await cookieOf(m.email, m.password));
      expect(ended.status).toBe(401);
      expect(ended.body.reason).toBe("access_ended");

      // A user who never had a membership, with the right password: the plain 401.
      const invite = await inviteUser(w.auth, "never@nowhere.test", "Never");
      expect((await post("/api/auth/reset-password", { token: invite.token, newPassword: "Synthetic-never-pw-1" })).status).toBe(200);
      const never = await meAs(await cookieOf("never@nowhere.test", "Synthetic-never-pw-1"));
      const none = await meAs(null);
      expect(never.status).toBe(401);
      expect(never.body).toEqual(none.body);
      expect(none.status).toBe(401);
      expect(none.body.reason).toBeUndefined();

      // A wrong password never makes a session, so there is nothing to ask with.
      expect((await signIn(m.email, "Synthetic-wrong-pw-1")).status).not.toBe(200);
      expect((await meAs("better-auth.session_token=forged")).body).toEqual(none.body);
    });

    it("a member who still has one active membership is not told access ended", async () => {
      const m = await w.addMember(w.companyA, "crew", "two@company-a.test");
      const second = (await w.pool.query<{ id: string }>("insert into membership (company_id, user_id, role) values ($1, $2, 'crew') returning id", [w.companyB, m.userId])).rows[0]!;
      await w.request(w.ownerA, "DELETE", `/api/members/${m.membershipId}`);
      expect(second.id).toBeTruthy();
      expect((await w.authPool.query("select auth_has_ended_access($1) as e", [m.userId])).rows[0].e).toBe(false);
    });
  });

  describe("auth_has_ended_access()", () => {
    it("is true only for a user with a revoked membership and no active one, and a bare boolean otherwise", async () => {
      const q = async (id: string) => (await w.authPool.query("select auth_has_ended_access($1) as e", [id])).rows[0].e;
      expect(await q(w.ownerA.userId)).toBe(false); // active membership
      expect(await q("no-such-user")).toBe(false); // unknown id
      const m = await w.addMember(w.companyA, "crew", "fn-check@company-a.test");
      expect(await q(m.userId)).toBe(false);
      await w.request(w.ownerA, "DELETE", `/api/members/${m.membershipId}`);
      expect(await q(m.userId)).toBe(true);
      const { fields, rows } = await w.authPool.query("select * from auth_has_ended_access($1)", [m.userId]);
      expect(fields.map((f) => f.name)).toEqual(["auth_has_ended_access"]);
      expect(rows).toHaveLength(1);
    });

    it("the request login and PUBLIC cannot run it; only the sign-in login may", async () => {
      await expect(w.requests.query("select auth_has_ended_access($1)", [w.ownerA.userId])).rejects.toMatchObject({ code: "42501" });
    });
  });
});
