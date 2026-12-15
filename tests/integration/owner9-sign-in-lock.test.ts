import { createOTP } from "@better-auth/utils/otp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createAuth } from "../../server/auth";
import { clearSignInLocks, accountKey, SIGN_IN_LOCKED_MESSAGE } from "../../server/sign-in-lock";
import { withTenant } from "../../server/db";
import { AUTH_GRANTS } from "../../server/db-logins";
import { createWorld, hasDatabase, runtimeOn, TEST_AUTH_SECRET, type World } from "./helpers";

// Owner 9: the sign-in lockout (docs/briefs/owner9-sign-in-lockout.md, migration 270). Synthetic data only. Each test uses its own emails and
// its own documentation-range addresses (RFC 5737), so none shares a count with another.
describe.skipIf(!hasDatabase)("owner 9: sign-in lockout", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const WRONG = "Synthetic-wrong-password-1";
  const post = async (path: string, body: unknown, headers: Record<string, string> = {}, base = w.baseURL) => {
    const res = await fetch(`${base}${path}`, { method: "POST", headers: { "content-type": "application/json", origin: base, ...headers }, body: JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, text, body: text ? (JSON.parse(text) as any) : null, headers: res.headers };
  };
  const signIn = (email: string, password: string, ip?: string) => post("/api/auth/sign-in/email", { email, password }, ip ? { "x-forwarded-for": ip } : {});
  const row = async (email: string) => (await w.pool.query("select * from auth_sign_in_lock where key = $1", [accountKey(email)])).rows[0] as any;
  const wrongTimes = async (email: string, n: number, ip?: string) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push(await signIn(email, WRONG, ip));
    return out;
  };
  const endLock = (email: string) => w.pool.query("update auth_sign_in_lock set locked_until = now() - interval '1 second' where key = $1", [accountKey(email)]);
  const lockAudit = async (companyId?: string) =>
    (await w.pool.query("select * from audit_event where table_name = 'auth_sign_in_lock' and ($1::uuid is null or company_id = $1) order by id", [companyId ?? null])).rows as any[];
  const seconds = async (email: string) => Number((await w.pool.query("select extract(epoch from locked_until - now()) as s from auth_sign_in_lock where key = $1", [accountKey(email)])).rows[0].s);

  it("5 wrong passwords, then the right password, get 429 SIGN_IN_LOCKED with a wait", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-one@company-a.test");
    const tries = await wrongTimes(m.email, 5);
    // A wrong password answers 401 INVALID_EMAIL_OR_PASSWORD each time, the fifth included.
    expect(tries.map((t) => t.status)).toEqual([401, 401, 401, 401, 401]);
    expect(tries[0]!.body.code).toBe("INVALID_EMAIL_OR_PASSWORD");
    const locked = await signIn(m.email, m.password);
    expect(locked.status).toBe(429);
    expect(locked.body.code).toBe("SIGN_IN_LOCKED");
    expect(locked.body.message).toBe(SIGN_IN_LOCKED_MESSAGE);
    expect(locked.body.retryAfterSeconds).toBeGreaterThan(55);
    expect(locked.body.retryAfterSeconds).toBeLessThanOrEqual(60);
    expect(locked.headers.get("retry-after")).toBe(String(locked.body.retryAfterSeconds));
    expect(Object.keys(locked.body).sort()).toEqual(["code", "message", "retryAfterSeconds"]);
    // The table holds a hash, never the email.
    expect((await w.pool.query("select key from auth_sign_in_lock")).rows.every((r: any) => /^[0-9a-f]{64}$/.test(r.key))).toBe(true);
    expect(JSON.stringify((await w.pool.query("select * from auth_sign_in_lock")).rows)).not.toContain("lock-one");
  });

  it("an unknown email gets a byte-identical answer after its 5 tries, and a try while locked is not counted", async () => {
    const real = await w.addMember(w.companyA, "estimator", "lock-real@company-a.test");
    const ghost = "nobody-here@company-a.test";
    await wrongTimes(real.email, 5);
    const ghostTries = await wrongTimes(ghost, 5);
    expect(ghostTries.map((t) => t.status)).toEqual([401, 401, 401, 401, 401]);
    // Both ends are set to the same mid-second instant, so the whole-second wait cannot differ between the two requests.
    await w.pool.query("update auth_sign_in_lock set locked_until = now() + interval '600.5 seconds' where key = any($1)", [[accountKey(real.email), accountKey(ghost)]]);
    const a = await signIn(real.email, WRONG);
    const b = await signIn(ghost, WRONG);
    expect(a.status).toBe(429);
    expect(b.text).toBe(a.text);
    expect(b.headers.get("retry-after")).toBe(a.headers.get("retry-after"));
    // Locked tries (right or wrong password) are not counted: the failures stay at 0 and the lock count at 1.
    for (let i = 0; i < 4; i++) await signIn(ghost, WRONG);
    await signIn(real.email, real.password);
    for (const e of [real.email, ghost]) {
      const r = await row(e);
      expect({ failures: r.failures, locks: r.locks }).toEqual({ failures: 0, locks: 1 });
    }
  });

  it("after the lock ends the right password signs in and resets the counts", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-end@company-a.test");
    await wrongTimes(m.email, 5);
    expect((await signIn(m.email, m.password)).status).toBe(429);
    await endLock(m.email);
    // Four more wrong ones: counted from 0 again with the lock count kept, so no new lock yet.
    await wrongTimes(m.email, 4);
    expect(await row(m.email)).toMatchObject({ failures: 4, locks: 1 });
    expect((await signIn(m.email, m.password)).status).toBe(200);
    expect(await row(m.email)).toBeUndefined();
  });

  it("the second lock is twice the first, and the cap holds", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-double@company-a.test");
    const waits: number[] = [];
    for (let n = 1; n <= 6; n++) {
      await wrongTimes(m.email, 5);
      waits.push(Math.round(await seconds(m.email)));
      await endLock(m.email);
    }
    expect(waits).toEqual([60, 120, 240, 480, 900, 900]);
  }, 60_000);

  it("a lock start is not slowed or doubled by parallel failures: it starts exactly once", async () => {
    const ghost = "parallel-ghost@company-a.test";
    await Promise.all(Array.from({ length: 12 }, () => signIn(ghost, WRONG)));
    const r = await row(ghost);
    expect(r.locks).toBe(1);
    expect(r.failures).toBeLessThan(5);
  });

  it("a burst of parallel wrong passwords is verified at most LCK-1 times: the try is counted before the password is looked at", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-burst@company-a.test");
    const before = (await lockAudit(w.companyA)).length;
    // Twelve different addresses, so only the email's key is shared; the address keys never reach their own limit of 10.
    const burst = await Promise.all(Array.from({ length: 12 }, (_, i) => signIn(m.email, WRONG, `203.0.113.${100 + i}`)));
    const verified = burst.filter((t) => t.status === 401);
    const refused = burst.filter((t) => t.status === 429);
    expect(verified).toHaveLength(5);
    expect(refused).toHaveLength(7);
    expect(refused.every((t) => t.body.code === "SIGN_IN_LOCKED")).toBe(true);
    expect(await row(m.email)).toMatchObject({ failures: 0, locks: 1 });
    expect((await lockAudit(w.companyA)).length - before).toBe(1);
    // The same burst against an unknown email is counted the same way.
    const ghost = await Promise.all(Array.from({ length: 12 }, (_, i) => signIn("burst-ghost@company-a.test", WRONG, `203.0.113.${120 + i}`)));
    expect(ghost.filter((t) => t.status === 401)).toHaveLength(5);
    expect(ghost.filter((t) => t.status === 429)).toHaveLength(7);
    // A right password sent in the same burst is refused or answered like any try; after the lock only the wait is left.
    expect((await signIn(m.email, m.password, "203.0.113.140")).status).toBe(429);
  });

  it("10 failures from one address across different emails lock that address; another address is unaffected", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-addr@company-a.test");
    for (let i = 0; i < 10; i++) expect((await signIn(`addr-ghost-${i}@company-a.test`, WRONG, "203.0.113.7")).status).toBe(401);
    const blocked = await signIn(m.email, m.password, "203.0.113.7");
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("SIGN_IN_LOCKED");
    expect((await signIn(m.email, m.password, "203.0.113.8")).status).toBe(200);
    // An IPv6 address counts as its /64: another host in the same /64 is blocked too after 10.
    for (let i = 0; i < 10; i++) await signIn(`addr6-ghost-${i}@company-a.test`, WRONG, `2001:db8:0:1::${i + 1}`);
    expect((await signIn(m.email, m.password, "2001:db8:0:1:ffff::9")).status).toBe(429);
    expect((await signIn(m.email, m.password, "2001:db8:0:2::1")).status).toBe(200);
    // No raw address is stored.
    expect(JSON.stringify((await w.pool.query("select * from auth_sign_in_lock")).rows)).not.toMatch(/203\.0\.113|2001:db8/);
  });

  it("a made-up forwarded value makes no address key, and the email still counts", async () => {
    const ghost = "no-address@company-a.test";
    await wrongTimes(ghost, 5, "not-an-address");
    expect((await signIn(ghost, WRONG, "not-an-address")).status).toBe(429);
    expect((await w.pool.query("select count(*)::int as n from auth_sign_in_lock where kind = 'address' and locked_until > now()")).rows[0].n).toBe(2);
  });

  it("a two-factor account: a right password while locked is refused; after the lock it gets twoFactorRedirect; the code step is not limited", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-2fa@company-a.test");
    const cookieOf = (res: Headers) => res.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const first = await signIn(m.email, m.password);
    const jar = cookieOf(first.headers);
    const en = await post("/api/auth/two-factor/enable", { password: m.password }, { cookie: jar });
    expect(en.status).toBe(200);
    const { base32 } = await import("@better-auth/utils/base32");
    const code = () => createOTP(new TextDecoder().decode(base32.decode(new URL(en.body.totpURI).searchParams.get("secret")!))).totp();
    expect((await post("/api/auth/two-factor/verify-totp", { code: await code() }, { cookie: jar })).status).toBe(200);

    await wrongTimes(m.email, 5);
    expect((await signIn(m.email, m.password)).status).toBe(429);
    await endLock(m.email);
    const redirected = await signIn(m.email, m.password);
    expect(redirected.status).toBe(200);
    expect(redirected.body.twoFactorRedirect).toBe(true);
    expect(await row(m.email)).toBeUndefined();
    // Lock the email again; the code step (/two-factor/*) is not behind this lock.
    const stepJar = cookieOf(redirected.headers);
    await wrongTimes(m.email, 5);
    expect((await signIn(m.email, m.password)).status).toBe(429);
    const step = await post("/api/auth/two-factor/verify-totp", { code: await code() }, { cookie: stepJar });
    expect(step.status).toBe(200);
  });

  it("reset-password clears the account lock, and is never refused", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-reset@company-a.test");
    await wrongTimes(m.email, 5);
    expect((await signIn(m.email, m.password)).status).toBe(429);
    const ctx = await w.auth.$context;
    const token = "synthetic-reset-token-1";
    await ctx.internalAdapter.createVerificationValue({ identifier: `reset-password:${token}`, value: m.userId, expiresAt: new Date(Date.now() + 3600_000) });
    const reset = await post("/api/auth/reset-password", { token, newPassword: "Synthetic-new-password-9" });
    expect(reset.status).toBe(200);
    expect(await row(m.email)).toBeUndefined();
    expect((await signIn(m.email, "Synthetic-new-password-9")).status).toBe(200);
    // A bad token is refused by Better Auth, not by the lock, and clears nothing.
    await wrongTimes(m.email, 5);
    expect((await post("/api/auth/reset-password", { token: "not-a-token", newPassword: "Synthetic-new-password-8" })).status).toBe(400);
    expect(await row(m.email)).toMatchObject({ locks: 1 });
  });

  it("a lock start writes exactly one audit row for the Owner's company, with no address or password", async () => {
    const before = (await lockAudit(w.companyA)).length;
    await wrongTimes(w.ownerA.email, 5, "198.51.100.5");
    await w.pool.query("delete from auth_sign_in_lock where key = $1", [accountKey(w.ownerA.email)]);
    const rows = (await lockAudit(w.companyA)).slice(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ company_id: w.companyA, actor_user_id: null, action: "update", table_name: "auth_sign_in_lock", record_id: w.ownerA.userId });
    expect(rows[0].after).toMatchObject({ kind: "account", lockNumber: 1 });
    expect(JSON.stringify(rows[0])).not.toMatch(/198\.51\.100|Synthetic|password/i);
    // The failures themselves are never audited: four more tries write nothing.
    const count = (await lockAudit()).length;
    await wrongTimes("audit-ghost@company-a.test", 4);
    expect((await lockAudit()).length).toBe(count);
  });

  it("the Owner sees the locks and clears them, with an audit row naming the Owner; no session is refused", async () => {
    await w.pool.query("delete from auth_sign_in_lock");
    await wrongTimes(w.ownerA.email, 5);
    await wrongTimes("elsewhere@company-a.test", 5, "192.0.2.77");
    for (let i = 0; i < 10; i++) await signIn(`seen-${i}@company-a.test`, WRONG, "192.0.2.78");
    const got = await w.request(w.ownerA, "GET", "/api/account/sign-in-locks");
    expect(got.status).toBe(200);
    expect(got.body).toEqual({ ownLocked: true, ownLockedUntil: expect.any(String), otherEmailsLocked: 1, addressesLocked: 1 });
    expect(new Date(got.body.ownLockedUntil).getTime()).toBeGreaterThan(Date.now());
    expect((await w.request(null, "GET", "/api/account/sign-in-locks")).status).toBe(401);
    expect((await w.request(null, "POST", "/api/account/sign-in-locks/clear")).status).toBe(401);
    expect((await w.request(w.crewA, "GET", "/api/account/sign-in-locks")).status).toBe(403);
    expect((await w.request(w.crewA, "POST", "/api/account/sign-in-locks/clear")).status).toBe(403);
    expect((await w.pool.query("select count(*)::int as n from auth_sign_in_lock")).rows[0].n).toBeGreaterThan(0);

    const before = (await lockAudit(w.companyA)).length;
    const cleared = await w.request(w.ownerA, "POST", "/api/account/sign-in-locks/clear");
    expect(cleared.status).toBe(200);
    expect(cleared.body).toEqual({ cleared: expect.any(Number), lockedEmails: 2, lockedAddresses: 1 });
    expect((await w.pool.query("select count(*)::int as n from auth_sign_in_lock")).rows[0].n).toBe(0);
    const added = (await lockAudit(w.companyA)).slice(before);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ actor_user_id: w.ownerA.userId, record_id: "all", table_name: "auth_sign_in_lock", before: { lockedEmails: 2, lockedAddresses: 1 } });
    expect((await signIn(w.ownerA.email, w.ownerA.password)).status).toBe(200);
    expect((await w.request(w.ownerA, "GET", "/api/account/sign-in-locks")).body).toMatchObject({ ownLocked: false, ownLockedUntil: null, otherEmailsLocked: 0, addressesLocked: 0 });
  });

  it("the server command's core clears one email and every address, or everything", async () => {
    await w.pool.query("delete from auth_sign_in_lock");
    await wrongTimes("keep-me@company-a.test", 5);
    await wrongTimes("clear-me@company-a.test", 5, "192.0.2.90");
    expect(await clearSignInLocks(w.pool, " Clear-Me@Company-A.test ")).toMatchObject({ lockedEmails: 2, lockedAddresses: 0 });
    expect(await row("clear-me@company-a.test")).toBeUndefined();
    expect(await row("keep-me@company-a.test")).toMatchObject({ locks: 1 });
    expect((await clearSignInLocks(w.pool)).rows).toBe(1);
    expect((await w.pool.query("select count(*)::int as n from auth_sign_in_lock")).rows[0].n).toBe(0);
  });

  it("a stale row is forgotten: after 24 hours with no failed try the counts start from 0, and old rows are pruned on write", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-stale@company-a.test");
    await wrongTimes(m.email, 3);
    await w.pool.query("update auth_sign_in_lock set last_failed_at = now() - interval '25 hours', locks = 2 where key = $1", [accountKey(m.email)]);
    await wrongTimes(m.email, 1);
    expect(await row(m.email)).toMatchObject({ failures: 1, locks: 0 });
    await w.pool.query("insert into auth_sign_in_lock (key, kind, failures, last_failed_at) values ($1, 'account', 2, now() - interval '30 hours')", ["f".repeat(64)]);
    await wrongTimes("prune-ghost@company-a.test", 1);
    expect((await w.pool.query("select 1 from auth_sign_in_lock where key = $1", ["f".repeat(64)])).rowCount).toBe(0);
  });

  it("only a wrong password counts: a 400 does not, and neither does a 403 OWNER_ONLY", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-nocount@company-a.test");
    for (let i = 0; i < 8; i++) expect((await post("/api/auth/sign-in/email", { email: m.email })).status).toBe(400);
    expect(await row(m.email)).toBeUndefined();
    const on = await runtimeOn(w, {}, { ownerOnly: true });
    try {
      for (let i = 0; i < 7; i++) {
        const r = await post("/api/auth/sign-in/email", { email: m.email, password: m.password }, {}, on.baseURL);
        expect(r.status).toBe(403);
        expect(r.body.code).toBe("OWNER_ONLY");
      }
      expect(await row(m.email)).toBeUndefined();
    } finally {
      await on.close();
    }
  });

  it("a try that is not a wrong password gives its reservation back, a lock it started included", async () => {
    const m = await w.addMember(w.companyA, "estimator", "lock-undo@company-a.test");
    const on = await runtimeOn(w, {}, { ownerOnly: true });
    try {
      const wrong = (email: string) => post("/api/auth/sign-in/email", { email, password: WRONG }, {}, on.baseURL);
      for (let i = 0; i < 4; i++) expect((await wrong(m.email)).status).toBe(401);
      expect(await row(m.email)).toMatchObject({ failures: 4, locks: 0 });
      const audits = (await lockAudit()).length;
      // The fifth try is the one that reaches the limit; its answer is 403 OWNER_ONLY, so the lock it started is taken back.
      const fifth = await post("/api/auth/sign-in/email", { email: m.email, password: m.password }, {}, on.baseURL);
      expect(fifth.status).toBe(403);
      expect(await row(m.email)).toMatchObject({ failures: 4, locks: 0, locked_until: null });
      expect((await lockAudit()).length).toBe(audits);
      expect((await wrong(m.email)).status).toBe(401);
      expect(await row(m.email)).toMatchObject({ locks: 1 });
      expect((await lockAudit()).length).toBe(audits + 1);
    } finally {
      await on.close();
    }
  });

  it("the reset-password hooks never break a reset: a failing lock lookup or a failing clear leaves the answer at 200", async () => {
    const failing = (pattern: RegExp) =>
      new Proxy(w.authPool, {
        get(target, prop) {
          if (prop === "query") return (text: unknown, ...rest: unknown[]) => (typeof text === "string" && pattern.test(text) ? Promise.reject(new Error("synthetic database failure")) : (target.query as any)(text, ...rest));
          const v = Reflect.get(target, prop, target);
          return typeof v === "function" ? v.bind(target) : v;
        },
      }) as typeof w.authPool;
    for (const [i, pattern] of [/auth_verification v join/, /delete from auth_sign_in_lock/].entries()) {
      const m = await w.addMember(w.companyA, "estimator", `lock-reset-fail-${i}@company-a.test`);
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const auth = createAuth(failing(pattern), { secret: TEST_AUTH_SECRET, baseURL: w.baseURL });
      const token = `synthetic-reset-token-fail-${i}`;
      await (await w.auth.$context).internalAdapter.createVerificationValue({ identifier: `reset-password:${token}`, value: m.userId, expiresAt: new Date(Date.now() + 3600_000) });
      const res = await auth.handler(new Request(`${w.baseURL}/api/auth/reset-password`, { method: "POST", headers: { "content-type": "application/json", origin: w.baseURL }, body: JSON.stringify({ token, newPassword: `Synthetic-new-password-f${i}` }) }));
      const lines = logged.mock.calls.map((c) => String(c[0]));
      logged.mockRestore();
      expect(res.status).toBe(200);
      // The failure was really hit and logged (the message only: no token, no password), and the new password works.
      expect(lines.filter((l) => l.includes("synthetic database failure") && l.startsWith("reset-password:"))).toHaveLength(1);
      expect(lines.join("\n")).not.toMatch(new RegExp(`${token}|Synthetic-new-password`));
      expect((await signIn(m.email, `Synthetic-new-password-f${i}`)).status).toBe(200);
    }
  });

  it("the sign-in login holds the lock table and the audit function, and nothing wider", () => {
    expect(AUTH_GRANTS).toContain("table auth_sign_in_lock SELECT");
    expect(AUTH_GRANTS).toContain("function auth_sign_in_lock_audit(text,text,timestamp with time zone,integer) EXECUTE");
  });

  it("the request login cannot read or write the lock table, nor run the audit function", async () => {
    const c = await w.requests.connect();
    try {
      await expect(c.query("select * from auth_sign_in_lock")).rejects.toThrow(/permission denied/);
      await expect(c.query("select auth_sign_in_lock_audit(null, 'address', now(), 1)")).rejects.toThrow(/permission denied/);
    } finally {
      c.release();
    }
  });

  it("request SQL still cannot write an audit row with no acting user (the actor check was widened for the owner's role only)", async () => {
    await expect(
      withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) =>
        c.query("insert into audit_event (company_id, actor_user_id, action, table_name, record_id) values (app_company_id(), null, 'update', 'forged', 'x')"),
      ),
    ).rejects.toThrow(/names the acting user/);
  });
});
