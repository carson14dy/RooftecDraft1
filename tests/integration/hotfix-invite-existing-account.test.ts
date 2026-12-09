import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { inviteUser } from "../../server/auth";
import { createWorld, hasDatabase, type World } from "./helpers";

// Hotfix: an invite for an email that already has an account must never hand out a set-password token, or the
// inviting company's admin could set that person's password (cross-company account takeover). Synthetic data only.
describe.skipIf(!hasDatabase)("hotfix: invite of an existing account", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
    process.env.DATABASE_URL = w.dbUrl; // bootstrapOwner reads the owner pool from here
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  const resetRows = async (userId: string) =>
    Number(
      (await w.pool.query("select count(*)::int as n from auth_verification where identifier like 'reset-password:%' and value = $1", [userId]))
        .rows[0].n,
    );
  const signIn = (email: string, password: string) => w.request(null, "POST", "/api/auth/sign-in/email", { email, password });

  it("POST /members for another company's user: membership, no token, no verification row, old password intact", async () => {
    const before = await resetRows(w.ownerB.userId);
    const r = await w.request(w.ownerA, "POST", "/api/members", { email: w.ownerB.email.toUpperCase(), name: "Takeover", role: "crew" });
    expect(r.status).toBe(201);
    expect(r.body.setPasswordToken).toBeNull();
    expect(r.body.expiresAt).toBeNull();
    expect(r.body.existingAccount).toBe(true);
    expect(r.body.member.user_id).toBe(w.ownerB.userId);
    expect(await resetRows(w.ownerB.userId)).toBe(before);
    expect((await signIn(w.ownerB.email, w.ownerB.password)).status).toBe(200);
    const guess = await w.request(null, "POST", "/api/auth/reset-password", { token: "guessed-token-value", newPassword: "Attacker-pass-12345" });
    expect(guess.status).not.toBe(200);
    expect((await signIn(w.ownerB.email, "Attacker-pass-12345")).status).not.toBe(200);
    expect((await signIn(w.ownerB.email, w.ownerB.password)).status).toBe(200);
  });

  it("Better Auth's own request-password-reset is off and returns no token", async () => {
    const r = await w.request(null, "POST", "/api/auth/request-password-reset", { email: w.ownerB.email });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toMatch(/token/i);
    const f = await w.request(null, "POST", "/api/auth/forget-password", { email: w.ownerB.email });
    expect(f.status).not.toBe(200);
    expect(await resetRows(w.ownerB.userId)).toBe(0);
  });

  it("a brand-new email still gets a working one-time token", async () => {
    const r = await w.request(w.ownerA, "POST", "/api/members", { email: "fresh@company-a.test", name: "Fresh", role: "crew" });
    expect(r.status).toBe(201);
    expect(r.body.existingAccount).toBe(false);
    expect(typeof r.body.setPasswordToken).toBe("string");
    const set = await w.request(null, "POST", "/api/auth/reset-password", { token: r.body.setPasswordToken, newPassword: "Fresh-member-pass-1" });
    expect(set.status).toBe(200);
    expect((await signIn("fresh@company-a.test", "Fresh-member-pass-1")).status).toBe(200);
  });

  it("inviteUser returns null token for an existing user and writes no row", async () => {
    const out = await inviteUser(w.auth, w.crewA.email, "x");
    expect(out).toEqual({ userId: w.crewA.userId, token: null, expiresAt: null, existingAccount: true });
    expect(await resetRows(w.crewA.userId)).toBe(0);
  });

  it("bootstrap with an existing email gives no token and leaves the password alone", async () => {
    const { bootstrapOwner } = await import("../../server/app");
    const out = await bootstrapOwner({ company: "Bootstrap Co", email: w.ownerB.email, name: "Anyone" });
    expect(out.setPasswordToken).toBeNull();
    expect(out.expiresAt).toBeNull();
    expect(out.existingAccount).toBe(true);
    expect(out.userId).toBe(w.ownerB.userId);
    expect(await resetRows(w.ownerB.userId)).toBe(0);
    expect((await signIn(w.ownerB.email, w.ownerB.password)).status).toBe(200);
    const fresh = await bootstrapOwner({ company: "Bootstrap Two", email: "boot-new@company-a.test", name: "New" });
    expect(fresh.existingAccount).toBe(false);
    expect(typeof fresh.setPasswordToken).toBe("string");
  });
});
