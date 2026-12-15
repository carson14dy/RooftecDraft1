import { createOTP } from "@better-auth/utils/otp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { twoFactorOff } from "../../server/app";
import { createWorld, hasDatabase, runtimeOn, type World } from "./helpers";

// Owner two-factor sign-in (G11, migration 131): Better Auth's twoFactor plugin, opt-in. Synthetic data only.
describe.skipIf(!hasDatabase)("owner two-factor sign-in", () => {
  let w: World;
  let on: Awaited<ReturnType<typeof runtimeOn>>;
  beforeAll(async () => {
    w = await createWorld();
    on = await runtimeOn(w, {}, { ownerOnly: true });
  }, 120_000);
  afterAll(async () => {
    await on?.close();
    await w?.close();
  });

  /** A browser's cookies: name to value; a cleared cookie leaves the jar. */
  class Jar {
    private c = new Map<string, string>();
    take(res: Response) {
      for (const line of res.headers.getSetCookie()) {
        const [pair, ...attrs] = line.split(";");
        const eq = pair!.indexOf("=");
        const name = pair!.slice(0, eq);
        const value = pair!.slice(eq + 1);
        const gone = value === "" || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a));
        if (gone) this.c.delete(name);
        else this.c.set(name, value);
      }
    }
    get header() {
      return [...this.c].map(([k, v]) => `${k}=${v}`).join("; ");
    }
    has(part: string) {
      return [...this.c.keys()].some((k) => k.includes(part));
    }
  }
  const post = async (jar: Jar, path: string, body: unknown) => {
    const res = await fetch(`${on.baseURL}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: on.baseURL, ...(jar.header ? { cookie: jar.header } : {}) },
      body: JSON.stringify(body),
    });
    jar.take(res);
    return { status: res.status, body: (await res.json().catch(() => null)) as any };
  };
  const me = async (jar: Jar) => {
    const res = await fetch(`${on.baseURL}/api/me`, { headers: { origin: on.baseURL, ...(jar.header ? { cookie: jar.header } : {}) } });
    return res.status;
  };
  const sessions = async (userId: string) => Number((await w.pool.query(`select count(*) from auth_session where "userId" = $1`, [userId])).rows[0].count);
  const signIn = (jar: Jar, email: string, password: string) => post(jar, "/api/auth/sign-in/email", { email, password });
  /** The code an authenticator app shows: the setup key's base32 decoded to the raw key. */
  const codeFrom = async (totpURI: string) => {
    const key = new URL(totpURI).searchParams.get("secret")!;
    const { base32 } = await import("@better-auth/utils/base32");
    return createOTP(new TextDecoder().decode(base32.decode(key))).totp();
  };

  const o = () => w.ownerA;
  let backup: string[] = [];

  it("an account without two-factor signs in exactly as before", async () => {
    const jar = new Jar();
    const r = await signIn(jar, o().email, o().password);
    expect(r.status).toBe(200);
    expect(r.body.twoFactorRedirect).toBeUndefined();
    expect(await me(jar)).toBe(200);
    // Not turned on until the first code is proven: enabling alone changes nothing at sign-in.
    const en = await post(jar, "/api/auth/two-factor/enable", { password: o().password });
    expect(en.status).toBe(200);
    expect(en.body.method).toBe("totp");
    expect(en.body.totpURI).toMatch(/^otpauth:\/\/totp\/Rooftec:/);
    expect(en.body.backupCodes).toHaveLength(10);
    backup = en.body.backupCodes;
    expect((await w.pool.query(`select "twoFactorEnabled" from auth_user where id = $1`, [o().userId])).rows[0].twoFactorEnabled).toBe(false);
    const again = new Jar();
    expect((await signIn(again, o().email, o().password)).body.twoFactorRedirect).toBeUndefined();
    // The secret is stored encrypted, not as the key in the setup link.
    const stored = (await w.pool.query(`select "secret", "verified" from auth_two_factor where "userId" = $1`, [o().userId])).rows[0];
    expect(stored.verified).toBe(false);
    expect(en.body.totpURI).not.toContain(stored.secret);
    // A wrong first code refuses, the right one turns it on and gives a fresh session.
    expect((await post(jar, "/api/auth/two-factor/verify-totp", { code: "000000" })).status).toBe(401);
    expect((await w.pool.query(`select "twoFactorEnabled" from auth_user where id = $1`, [o().userId])).rows[0].twoFactorEnabled).toBe(false);
    const ok = await post(jar, "/api/auth/two-factor/verify-totp", { code: await codeFrom(en.body.totpURI) });
    expect(ok.status).toBe(200);
    expect((await w.pool.query(`select "twoFactorEnabled" from auth_user where id = $1`, [o().userId])).rows[0].twoFactorEnabled).toBe(true);
    expect(await me(jar)).toBe(200);
    uri = en.body.totpURI;
  });
  let uri = "";

  it("sign-in then answers twoFactorRedirect and no session; a wrong code is refused; the right code gives a session", async () => {
    const jar = new Jar();
    await w.pool.query(`delete from auth_session where "userId" = $1`, [o().userId]);
    const r = await signIn(jar, o().email, o().password);
    expect(r.status).toBe(200);
    expect(r.body.twoFactorRedirect).toBe(true);
    expect(r.body.twoFactorMethods).toEqual(["totp"]);
    expect(await sessions(o().userId)).toBe(0);
    expect(await me(jar)).toBe(401);
    const wrong = await post(jar, "/api/auth/two-factor/verify-totp", { code: "123456" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.code).toBe("INVALID_CODE");
    expect(await sessions(o().userId)).toBe(0);
    const right = await post(jar, "/api/auth/two-factor/verify-totp", { code: await codeFrom(uri) });
    expect(right.status).toBe(200);
    expect(await sessions(o().userId)).toBe(1);
    expect(await me(jar)).toBe(200);
    // The challenge is spent: the same code cannot start a second session without signing in again.
    const spent = await post(new Jar(), "/api/auth/two-factor/verify-totp", { code: await codeFrom(uri) });
    expect(spent.status).toBe(401);
    expect(spent.body.code).toBe("INVALID_TWO_FACTOR_COOKIE");
  });

  it("a backup code works once and not twice", async () => {
    const first = new Jar();
    expect((await signIn(first, o().email, o().password)).body.twoFactorRedirect).toBe(true);
    const used = await post(first, "/api/auth/two-factor/verify-backup-code", { code: backup[0] });
    expect(used.status).toBe(200);
    expect(await me(first)).toBe(200);
    const second = new Jar();
    expect((await signIn(second, o().email, o().password)).body.twoFactorRedirect).toBe(true);
    const twice = await post(second, "/api/auth/two-factor/verify-backup-code", { code: backup[0] });
    expect(twice.status).toBe(401);
    expect(twice.body.code).toBe("INVALID_BACKUP_CODE");
    expect(await me(second)).toBe(401);
    expect((await post(second, "/api/auth/two-factor/verify-backup-code", { code: backup[1] })).status).toBe(200);
  });

  it("new backup codes need the password and replace the old ones", async () => {
    const jar = new Jar();
    await signIn(jar, o().email, o().password);
    await post(jar, "/api/auth/two-factor/verify-backup-code", { code: backup[2] });
    expect((await post(jar, "/api/auth/two-factor/generate-backup-codes", { password: "Synthetic-wrong-pw-1" })).status).toBe(400); // secret-scan: allow (synthetic wrong password)
    const fresh = await post(jar, "/api/auth/two-factor/generate-backup-codes", { password: o().password });
    expect(fresh.status).toBe(200);
    expect(fresh.body.backupCodes).toHaveLength(10);
    const old = new Jar();
    await signIn(old, o().email, o().password);
    expect((await post(old, "/api/auth/two-factor/verify-backup-code", { code: backup[3] })).status).toBe(401);
    expect((await post(old, "/api/auth/two-factor/verify-backup-code", { code: fresh.body.backupCodes[0] })).status).toBe(200);
  });

  it("in owner-only mode a non-Owner still gets 403 OWNER_ONLY, with or without two-factor", async () => {
    const crew = await w.addMember(w.companyA, "crew", "crew-2fa@company-a.test");
    const r = await signIn(new Jar(), crew.email, crew.password);
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("OWNER_ONLY");
    await w.pool.query(`update auth_user set "twoFactorEnabled" = true where id = $1`, [crew.userId]);
    const r2 = await signIn(new Jar(), crew.email, crew.password);
    expect(r2.status).toBe(403);
    expect(r2.body.code).toBe("OWNER_ONLY");
  });

  it("two-factor-off restores the plain sign-in, forgets trusted devices and ends sessions; an unknown email is refused", async () => {
    // A device trusted earlier and a signed-in session (the lost phone) must not outlive the command.
    await w.pool.query(`insert into auth_verification (id, identifier, value, "expiresAt", "createdAt", "updatedAt") values ($1, $2, $3, now() + interval '30 days', now(), now())`, [
      "tf-off-trust-1",
      "trust-device-synthetic-1",
      o().userId,
    ]);
    const signedIn = new Jar();
    await signIn(signedIn, o().email, o().password);
    const saved = process.env.DATABASE_URL;
    process.env.DATABASE_URL = w.dbUrl;
    try {
      await expect(twoFactorOff({ email: "nobody@nowhere.test" })).rejects.toThrow(/No account/);
      const out = await twoFactorOff({ email: o().email.toUpperCase() });
      expect(out.removed).toBe(1);
      expect(out.sessionsEnded).toBeGreaterThan(0);
      expect((await twoFactorOff({ email: o().email })).removed).toBe(0);
    } finally {
      process.env.DATABASE_URL = saved;
    }
    expect((await w.pool.query(`select count(*) from auth_two_factor where "userId" = $1`, [o().userId])).rows[0].count).toBe("0");
    expect((await w.pool.query(`select "twoFactorEnabled" from auth_user where id = $1`, [o().userId])).rows[0].twoFactorEnabled).toBe(false);
    expect((await w.pool.query(`select count(*) from auth_verification where identifier like 'trust-device-%' and value = $1`, [o().userId])).rows[0].count).toBe("0");
    expect((await w.pool.query(`select count(*) from auth_session where "userId" = $1`, [o().userId])).rows[0].count).toBe("0");
    expect(await me(signedIn)).toBe(401);
    const jar = new Jar();
    const r = await signIn(jar, o().email, o().password);
    expect(r.status).toBe(200);
    expect(r.body.twoFactorRedirect).toBeUndefined();
    expect(await me(jar)).toBe(200);
  });

  it("turning it off with the password removes it too", async () => {
    const jar = new Jar();
    await signIn(jar, o().email, o().password);
    const en = await post(jar, "/api/auth/two-factor/enable", { password: o().password });
    await post(jar, "/api/auth/two-factor/verify-totp", { code: await codeFrom(en.body.totpURI) });
    expect((await post(jar, "/api/auth/two-factor/disable", { password: "Synthetic-wrong-pw-1" })).status).toBe(400); // secret-scan: allow (synthetic wrong password)
    expect((await post(jar, "/api/auth/two-factor/disable", { password: o().password })).status).toBe(200);
    expect(await me(jar)).toBe(200);
    expect((await signIn(new Jar(), o().email, o().password)).body.twoFactorRedirect).toBeUndefined();
  });
});
