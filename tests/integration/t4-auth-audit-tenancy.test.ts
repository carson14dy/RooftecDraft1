import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { satisfiesGate } from "@rooftec/domain";

import { withTenant } from "../../server/db";
import { inviteUser } from "../../server/auth";
import { createWorld, hasDatabase, signIn, type World } from "./helpers";

// T4 (§19): no public sign-up; a revoked session is denied; audit rows on every change; capability modes on
// source and evidence rows. Invariants 5 (append-only), 7 (expected revision), 8 (tenant context), 10 (modes).
describe.skipIf(!hasDatabase)("T4: authentication, audit and tenancy", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(async () => w?.close());

  describe("authentication (G11)", () => {
    it("has no public sign-up", async () => {
      const r = await w.request(null, "POST", "/api/auth/sign-up/email", { email: "stranger@elsewhere.test", password: "Long-enough-pass-1", name: "Stranger" }); // secret-scan: allow (a throwaway value for a sign-up that must be refused)
      expect(r.status).toBe(400);
      expect(r.body.code).toBe("EMAIL_PASSWORD_SIGN_UP_DISABLED");
      const { rowCount } = await w.pool.query("select 1 from auth_user where email = 'stranger@elsewhere.test'");
      expect(rowCount).toBe(0);
    });

    it("lets an invited member set a password once and sign in", async () => {
      const invite = await inviteUser(w.auth, "invited@company-a.test", "Invited");
      const first = await w.request(null, "POST", "/api/auth/reset-password", { token: invite.token, newPassword: "Invited-member-pass-1" });
      expect(first.status).toBe(200);
      const reuse = await w.request(null, "POST", "/api/auth/reset-password", { token: invite.token, newPassword: "Another-pass-2222" });
      expect(reuse.status).toBe(400);
      expect((await signIn(w, "invited@company-a.test", "Invited-member-pass-1")).status).toBe(200);
    });

    it("denies a session at its next request once it is revoked", async () => {
      const temp = await inviteUser(w.auth, "temp-crew@company-a.test", "Temp");
      const { rows } = await w.pool.query<{ id: string }>(
        "insert into membership (company_id, user_id, role) values ($1, $2, 'crew') returning id",
        [w.companyA, temp.userId],
      );
      await w.request(null, "POST", "/api/auth/reset-password", { token: temp.token, newPassword: "Temp-crew-pass-123" });
      const s = await signIn(w, "temp-crew@company-a.test", "Temp-crew-pass-123");
      const me = { email: "", password: "", userId: temp.userId, membershipId: rows[0]!.id, cookie: s.cookie };
      expect((await w.request(me, "GET", "/api/me")).status).toBe(200);

      const revoke = await w.request(w.ownerA, "DELETE", `/api/members/${rows[0]!.id}`);
      expect(revoke.status).toBe(200);
      expect(revoke.body.sessionsEnded).toBe(1);
      expect((await w.request(me, "GET", "/api/me")).status).toBe(401);
      // signing in again gives a session, but no active membership in the company
      const again = await signIn(w, "temp-crew@company-a.test", "Temp-crew-pass-123");
      expect((await w.request({ ...me, cookie: again.cookie }, "GET", "/api/me")).status).toBe(401);
    });

    it("denies a session revoked through Better Auth itself", async () => {
      const s = await signIn(w, w.crewA.email, w.crewA.password);
      const m = { ...w.crewA, cookie: s.cookie };
      expect((await w.request(m, "GET", "/api/me")).status).toBe(200);
      const token = (await w.request(m, "GET", "/api/auth/get-session")).body.session.token;
      expect((await w.request(m, "POST", "/api/auth/revoke-session", { token })).status).toBe(200);
      expect((await w.request(m, "GET", "/api/me")).status).toBe(401);
    });
  });

  describe("audit (G18, invariant 5)", () => {
    it("writes an audit row with the actor for every change", async () => {
      const created = await w.request(w.ownerA, "POST", "/api/sources", { namespace: "audit-check", name: "Audit check", capabilityMode: "manual" });
      expect(created.status).toBe(201);
      const id = created.body.id;
      const updated = await w.request(w.ownerA, "PATCH", `/api/sources/${id}`, { name: "Audit check 2", capabilityMode: "manual", revision: 1 });
      expect(updated.status).toBe(200);
      const { rows } = await w.pool.query("select action, actor_user_id, company_id from audit_event where record_id = $1 order by id", [id]);
      expect(rows.map((r) => r.action)).toEqual(["insert", "update"]);
      expect(rows.every((r) => r.actor_user_id === w.ownerA.userId && r.company_id === w.companyA)).toBe(true);
    });

    it("records a role change as its own kind of audit row", async () => {
      const temp = await inviteUser(w.auth, "role-change@company-a.test", "Role");
      const { rows } = await w.pool.query<{ id: string }>(
        "insert into membership (company_id, user_id, role) values ($1, $2, 'crew') returning id",
        [w.companyA, temp.userId],
      );
      const r = await w.request(w.ownerA, "PATCH", `/api/members/${rows[0]!.id}`, { role: "estimator", revision: 1 });
      expect(r.status).toBe(200);
      const audit = await w.pool.query("select action from audit_event where record_id = $1 order by id", [rows[0]!.id]);
      expect(audit.rows.map((a) => a.action)).toEqual(["insert", "role_change"]);
    });

    it("never updates, deletes or truncates audit rows, even for the owner role", async () => {
      await expect(w.pool.query("update audit_event set action = 'insert' where id = (select min(id) from audit_event)")).rejects.toThrow(/append-only/);
      await expect(w.pool.query("delete from audit_event")).rejects.toThrow(/append-only/);
      await expect(w.pool.query("truncate audit_event")).rejects.toThrow(/append-only/);
    });

    it("keeps evidence append-only too", async () => {
      const e = await w.request(w.crewA, "POST", "/api/evidence", { kind: "photo", capabilityMode: "manual" });
      expect(e.status).toBe(201);
      await expect(w.pool.query("update evidence set kind = 'x' where id = $1", [e.body.id])).rejects.toThrow(/append-only/);
      await expect(w.pool.query("delete from evidence where id = $1", [e.body.id])).rejects.toThrow(/append-only/);
    });
  });

  describe("tenancy (invariants 7 and 8)", () => {
    it("returns a conflict for an edit against an old revision (invariant 7)", async () => {
      const company = await w.request(w.ownerA, "GET", "/api/company");
      const ok = await w.request(w.ownerA, "PATCH", "/api/company", { name: "Company A Roofing LLC", revision: company.body.revision });
      expect(ok.status).toBe(200);
      expect(ok.body.revision).toBe(company.body.revision + 1);
      const stale = await w.request(w.ownerA, "PATCH", "/api/company", { name: "Overwrite", revision: company.body.revision });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("stale_revision");
      expect((await w.request(w.ownerA, "GET", "/api/company")).body.name).toBe("Company A Roofing LLC");
    });

    it("ignores a spoofed company_id in the body and the query (invariant 8)", async () => {
      const r = await w.request(w.ownerB, "POST", `/api/sources?company_id=${w.companyA}`, {
        namespace: "spoof",
        name: "Spoof",
        capabilityMode: "simulated",
        company_id: w.companyA,
        companyId: w.companyA,
      });
      expect(r.status).toBe(201);
      const { rows } = await w.pool.query("select company_id from source_definition where id = $1", [r.body.id]);
      expect(rows[0].company_id).toBe(w.companyB);
      const listA = await w.request(w.ownerA, "GET", "/api/sources");
      expect(listA.body.map((s: { id: string }) => s.id)).not.toContain(r.body.id);
    });

    it("rejects a cross-company foreign key, even in SQL (invariant 8)", async () => {
      const a = await w.request(w.ownerA, "POST", "/api/sources", { namespace: "fk-a", name: "FK A", capabilityMode: "manual" });
      await expect(
        withTenant(w.pool, { companyId: w.companyB, userId: w.ownerB.userId }, (c) =>
          c.query("insert into source_record (company_id, source_definition_id, raw_key, capability_mode) values ($1, $2, '0042', 'manual')", [
            w.companyB,
            a.body.id,
          ]),
        ),
      ).rejects.toMatchObject({ code: "23503" });
      // and through the API it is simply not found
      const viaApi = await w.request(w.ownerB, "POST", `/api/sources/${a.body.id}/records`, { rawKey: "0042", capabilityMode: "manual" });
      expect(viaApi.status).toBe(404);
    });

    it("keeps raw source keys as text, leading zeros intact (G13)", async () => {
      const s = await w.request(w.ownerA, "POST", "/api/sources", { namespace: "permits-test", name: "Permits", capabilityMode: "simulated" });
      const r = await w.request(w.ownerA, "POST", `/api/sources/${s.body.id}/records`, { rawKey: "000123", capabilityMode: "simulated" });
      expect(r.status).toBe(201);
      expect(r.body.raw_key).toBe("000123");
    });

    it("never lets a pooled connection carry the previous request's company", async () => {
      const { freshDatabase } = await import("./helpers");
      const one = await freshDatabase({ max: 1 });
      try {
        await one.pool.query("insert into company (id, name) values ('00000000-0000-4000-8000-00000000000a', 'Solo')");
        const inside = await withTenant(one.pool, { companyId: "00000000-0000-4000-8000-00000000000a", userId: "u1" }, async (c) =>
          (await c.query("select app_company_id() as c, current_user as r")).rows[0],
        );
        expect(inside).toEqual({ c: "00000000-0000-4000-8000-00000000000a", r: "rooftec_app" });
        // the same single connection, outside any tenant transaction
        const after = (await one.pool.query("select app_company_id() as c, current_setting('role') as r")).rows[0];
        expect(after.c).toBeNull();
        expect(after.r).toBe("none");
      } finally {
        await one.drop();
      }
    });

    it("shows no rows when the tenant is missing or another company's", async () => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local role rooftec_app");
        expect((await c.query("select count(*)::int as n from source_definition")).rows[0].n).toBe(0);
        expect((await c.query("select count(*)::int as n from membership")).rows[0].n).toBe(0);
        await c.query("rollback");
      } finally {
        c.release();
      }
    });
  });

  describe("capability modes (invariant 10, CG18)", () => {
    it("requires a mode on every source record and evidence row", async () => {
      const { rows } = await w.pool.query(`
        select table_name, is_nullable from information_schema.columns
        where table_schema = 'public' and column_name = 'capability_mode' order by table_name`);
      expect(rows).toEqual([
        // T13: a signature and a delivery carry the mode of their evidence; T14: an inbound event and a payment row carry theirs (invariant 10).
        { table_name: "agreement_signature", is_nullable: "NO" },
        { table_name: "delivery", is_nullable: "NO" },
        { table_name: "evidence", is_nullable: "NO" },
        { table_name: "inbound_event", is_nullable: "NO" },
        { table_name: "payment_event", is_nullable: "NO" },
        { table_name: "source_definition", is_nullable: "NO" },
        { table_name: "source_record", is_nullable: "NO" },
      ]);
      const bad = await w.request(w.crewA, "POST", "/api/evidence", { kind: "photo", capabilityMode: "pretend" });
      expect(bad.status).toBe(400);
    });

    it("writes a role change to the audit trail, including a move to a new role (A14)", async () => {
      const row = (await w.pool.query<{ id: string; revision: number }>("select id, revision from membership where user_id = $1 and company_id = $2", [w.estimatorA.userId, w.companyA])).rows[0]!;
      const moved = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "project_manager", revision: row.revision });
      expect(moved.status, JSON.stringify(moved.body)).toBe(200);
      const back = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", revision: moved.body.revision });
      expect(back.status).toBe(200);
      const audit = await w.pool.query<{ n: string }>("select count(*) as n from audit_event where action = 'role_change' and record_id = $1", [row.id]);
      expect(Number(audit.rows[0]!.n)).toBe(2);
    });

    it("lets only manual or live evidence satisfy a gate", () => {
      expect(satisfiesGate("manual")).toBe(true);
      expect(satisfiesGate("live")).toBe(true);
      expect(satisfiesGate("simulated")).toBe(false);
    });
  });
});
