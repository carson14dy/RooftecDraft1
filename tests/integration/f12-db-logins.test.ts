import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { withTenant } from "../../server/db";
import { loginFacts, loginProblems } from "../../server/db-logins";
import { listMigrations } from "../../server/migrate";
import { buildRoof, createWorld, hasDatabase, type World } from "./helpers";
import { CASH, ODD_PRICES, accept, addPrices, approved, oneSection, prepared, syntheticFull } from "./quote-helpers";

// T12 review F12. The API's SQL runs on rooftec_web and Better Auth's on rooftec_auth: logins that own nothing, are no
// superuser and have no BYPASSRLS. So SQL that reaches a request connection and undoes withTenant's role switch is
// left with PUBLIC's rights, and T12's "an UPDATE on an accepted version fails even in SQL" holds for it too
// (P04, exit line C.1). Second half: a connection PostgreSQL ends is logged, never an uncaught exception.

/** The SQLSTATE a statement fails with, inside a savepoint so the open transaction survives; "no error" if it runs. */
async function refused(c: pg.PoolClient, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("savepoint f12");
  try {
    await c.query(sql, params);
    await c.query("release savepoint f12");
    return "no error";
  } catch (error) {
    await c.query("rollback to savepoint f12");
    return String((error as { code?: string }).code);
  }
}

const code = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "no error";
  } catch (error) {
    return String((error as { code?: string }).code);
  }
};

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10));
  expect(check(), what).toBe(true);
}

describe.skipIf(!hasDatabase)("F12: requests and sign-in on logins that own nothing; ended connections never crash", () => {
  let w: World;
  let tenant: { companyId: string; userId: string };
  /** One accepted quote version in company A. */
  let accepted: string;
  /** The role that owns public.company: the migration owner. */
  let owner: string;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("f12") });
    tenant = { companyId: w.companyA, userId: w.ownerA.userId };
    await addPrices(w, w.ownerA, ODD_PRICES);
    const built = await buildRoof(w, w.ownerA, "12 Login Split Ave", oneSection("2500", "6.00"));
    const v = await prepared(w, w.ownerA, built.projectId, { pricing: CASH });
    await approved(w, w.ownerA, v.version.id);
    const r = await accept(w, w.ownerA, v.version.id);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    accepted = v.version.id;
    owner = (await w.pool.query<{ owner: string }>("select pg_get_userbyid(relowner) as owner from pg_class where oid = 'public.company'::regclass")).rows[0]!.owner;
  });
  afterAll(async () => w?.close());

  it("withTenant on the request pool logs in as rooftec_web and acts as rooftec_app; both logins pass the start-up check", async () => {
    const who = await withTenant(w.requests, tenant, async (c) => (await c.query("select session_user::text as s, current_user::text as c")).rows[0]);
    expect(who).toEqual({ s: "rooftec_web", c: "rooftec_app" });
    expect(loginProblems(await loginFacts(w.requests), "requests")).toEqual([]);
    expect(loginProblems(await loginFacts(w.authPool), "auth")).toEqual([]);
  });

  it("a role reset inside withTenant leaves the session no stronger than rooftec_app (P04, C.1)", async () => {
    const ident = pg.escapeIdentifier(owner);
    const before = (await w.pool.query("select total_cents, revision, document_sha256 from estimate_version where id = $1", [accepted])).rows[0];
    await withTenant(w.requests, tenant, async (c) => {
      await c.query("reset role");
      const { rows } = await c.query<{ s: string; c: string; super: boolean; bypass: boolean }>(
        `select session_user::text as s, current_user::text as c, r.rolsuper as super, r.rolbypassrls as bypass
           from pg_roles r where r.rolname = current_user`,
      );
      expect(rows[0]).toEqual({ s: "rooftec_web", c: "rooftec_web", super: false, bypass: false });
      const statements: Array<[string, unknown[]?]> = [
        ["select count(*) from company"],
        [`set role ${ident}`],
        [`set session authorization ${ident}`],
        ["set session_replication_role = replica"],
        ["alter table estimate_version disable trigger estimate_version_guard"],
        ["drop trigger estimate_version_guard on estimate_version"],
        ["alter table company no force row level security"],
        ["create table public.f12_x ()"],
        ["create schema f12_x"],
        ["select from auth_user"],
        ["select from schema_migrations"],
        ["select detail from backup_run"],
        ["update estimate_version set total_cents = 1 where id = $1", [accepted]],
        ["delete from estimate_version where id = $1", [accepted]],
        ["truncate audit_event"],
        ["select auth_first_company_id($1)", [w.ownerA.userId]],
      ];
      const results: Record<string, string> = {};
      for (const [sql, params] of statements) results[sql] = await refused(c, sql, params);
      expect(results).toEqual(Object.fromEntries(statements.map(([sql]) => [sql, "42501"])));

      // The most the login can become.
      await c.query("set local role rooftec_app");
      await c.query("savepoint f12");
      await c.query("set local row_security = off");
      expect(await code(c.query("select count(*) from company"))).toBe("42501");
      await c.query("rollback to savepoint f12");
      expect(await refused(c, "update estimate_version set total_cents = 1 where id = $1", [accepted])).toBe("42501");
      await c.query("savepoint f12");
      await expect(c.query("update estimate_version set state = 'voided', state_reason = 'x' where id = $1", [accepted])).rejects.toThrow(/accepted and never changes/);
      await c.query("rollback to savepoint f12");
    });
    expect((await w.pool.query("select total_cents, revision, document_sha256 from estimate_version where id = $1", [accepted])).rows[0]).toEqual(before);
    const guard = await w.pool.query("select tgenabled from pg_trigger where tgname = 'estimate_version_guard'");
    expect(guard.rows).toEqual([{ tgenabled: "O" }]);
    const forced = await w.pool.query("select relforcerowsecurity as forced from pg_class where oid = 'public.company'::regclass");
    expect(forced.rows).toEqual([{ forced: true }]);
  });

  it("the API runs its SQL on the request pool and Better Auth on the sign-in pool, never on the owner's", async () => {
    expect(w.requests).not.toBe(w.authPool);
    expect(w.requests).not.toBe(w.pool);
    const counts = { requests: 0, auth: 0, owner: 0 };
    const on = { requests: () => (counts.requests += 1), auth: () => (counts.auth += 1), owner: () => (counts.owner += 1) };
    w.requests.on("acquire", on.requests);
    w.authPool.on("acquire", on.auth);
    w.pool.on("acquire", on.owner);
    try {
      const r = await w.request(w.ownerA, "GET", "/api/members");
      expect(r.status).toBe(200);
    } finally {
      w.requests.off("acquire", on.requests);
      w.authPool.off("acquire", on.auth);
      w.pool.off("acquire", on.owner);
    }
    expect(counts.requests, "resolveActor and the route").toBeGreaterThanOrEqual(2);
    expect(counts.auth, "getSession").toBeGreaterThanOrEqual(1);
    expect(counts.owner).toBe(0);
  });

  it("sign-in works on rooftec_auth, which cannot reach a company table; rooftec_web cannot reach the auth tables", async () => {
    // Every member in createWorld signed in through auth_first_company_id on this pool.
    expect((await w.request(w.ownerA, "GET", "/api/me")).body.companyId).toBe(w.companyA);
    expect(await code(w.authPool.query("select from membership"))).toBe("42501");
    expect(await code(w.authPool.query("select from project"))).toBe("42501");
    expect((await w.authPool.query("select auth_first_company_id($1) as c", [w.ownerA.userId])).rows[0].c).toBe(w.companyA);
    expect(await code(w.requests.query("select from auth_user"))).toBe("42501");
    expect(await code(w.requests.query("select auth_first_company_id($1)", [w.ownerA.userId]))).toBe("42501");

    // An invite (inviteUser) and a revocation (revokeSessions) run on the sign-in pool.
    const invited = await w.request(w.ownerA, "POST", "/api/members", { email: "f12-crew@company-a.test", name: "F12 Crew", role: "crew" });
    expect(invited.status, JSON.stringify(invited.body)).toBe(201);
    const password = `F12-${invited.body.setPasswordToken.slice(0, 12)}`;
    const reset = await fetch(`${w.baseURL}/api/auth/reset-password`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: w.baseURL },
      body: JSON.stringify({ token: invited.body.setPasswordToken, newPassword: password }),
    });
    expect(reset.status).toBe(200);
    const signIn = await fetch(`${w.baseURL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: w.baseURL },
      body: JSON.stringify({ email: "f12-crew@company-a.test", password }),
    });
    expect(signIn.status).toBe(200);
    const revoked = await w.request(w.ownerA, "DELETE", `/api/members/${invited.body.member.id}`);
    expect(revoked.status).toBe(200);
    expect(revoked.body.sessionsEnded).toBe(1);
  });

  it("the start-up check names every unsafe login: rights of its own, strong attributes, ownership, other roles", async () => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("create role f12_probe nologin noinherit");
      await c.query("grant rooftec_app to f12_probe with inherit false, set true");
      const asRequests = async () => loginProblems(await loginFacts(c, "f12_probe"), "requests").join("; ");
      const variant = async (sql: string, kind: "requests" | "auth" = "requests") => {
        await c.query("savepoint probe");
        try {
          await c.query(sql);
          return loginProblems(await loginFacts(c, "f12_probe"), kind).join("; ");
        } finally {
          await c.query("rollback to savepoint probe");
        }
      };
      // The probe's facts read as the login's own, apart from its name.
      expect(await asRequests()).toBe("logs in as f12_probe, not rooftec_web");
      expect(await variant("grant select on project to f12_probe")).toMatch(/rights of its own: table project SELECT/);
      expect(await variant("grant update (state) on estimate_version to f12_probe")).toMatch(/rights of its own: column estimate_version\.state UPDATE/);
      expect(await variant("alter role f12_probe bypassrls")).toMatch(/superuser or has BYPASSRLS/);
      expect(await variant("create table f12_probe_owned (); alter table f12_probe_owned owner to f12_probe")).toMatch(/owns objects/);
      const grantOwner = await variant(`grant ${pg.escapeIdentifier(owner)} to f12_probe`);
      expect(grantOwner).toMatch(/superuser or has BYPASSRLS/);
      expect(grantOwner).toMatch(new RegExp(`reaches .*${owner}`));
      expect(await variant("revoke rooftec_app from f12_probe; grant select on project to f12_probe", "auth")).toMatch(/more than sign-in needs: table project SELECT/);
      // The owner itself, as a request login: a superuser that owns everything and reaches every role.
      const ownerProblems = loginProblems(await loginFacts(c), "requests").join("; ");
      expect(ownerProblems).toMatch(/superuser/);
      expect(ownerProblems).toMatch(/owns objects/);
      expect(ownerProblems).toMatch(/reaches .*rooftec_web/);
    } finally {
      await c.query("rollback");
      c.release();
    }
    expect((await w.pool.query("select count(*)::int as n from pg_roles where rolname = 'f12_probe'")).rows[0].n).toBe(0);
  });

  it("a connection PostgreSQL ends is logged and dropped, never an uncaught exception (F12, second half)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      // Idle: pg-pool re-emits the client's error on the pool.
      const idle = await w.requests.connect();
      const idlePid = (await idle.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]!.pid;
      let removed = false;
      const onRemove = (client: pg.PoolClient) => {
        if (client === idle) removed = true;
      };
      w.requests.on("remove", onRemove);
      idle.release();
      await w.pool.query("select pg_terminate_backend($1)", [idlePid]);
      await until(() => removed, "the pool dropped the terminated idle client");
      w.requests.off("remove", onRemove);
      await until(() => spy.mock.calls.some((a) => /rooftec-web.*connection ended/.test(String(a[0]))), "the idle client's end was logged");
      expect((await w.requests.query("select 1 as one")).rows[0].one).toBe(1);

      // Checked out: pg-pool takes its own listener off the client, so the pool's per-client listener is the one left.
      spy.mockClear();
      const inside = withTenant(w.requests, tenant, async (c) => {
        expect(c.listenerCount("error")).toBeGreaterThan(0);
        const pid = (await c.query<{ pid: number }>("select pg_backend_pid() as pid")).rows[0]!.pid;
        await w.pool.query("select pg_terminate_backend($1)", [pid]);
        await until(() => spy.mock.calls.some((a) => /rooftec-web.*connection ended/.test(String(a[0]))), "the checked-out client's end was logged");
        await expect(c.query("select 1")).rejects.toThrow();
        return c.query("select 1");
      });
      await expect(inside).rejects.toThrow();
      const again = await withTenant(w.requests, tenant, async (c) => (await c.query("select current_user::text as u")).rows[0].u);
      expect(again).toBe("rooftec_app");
    } finally {
      spy.mockRestore();
    }
  });

  it("migration 010 restates the logins when it runs again", async () => {
    const m010 = listMigrations().find((m) => m.version === "010");
    expect(m010?.name).toBe("010_runtime_logins.sql");
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("alter role rooftec_web createdb inherit");
      await c.query(m010!.sql);
      const { rows } = await c.query("select rolcreatedb, rolinherit, rolcanlogin from pg_roles where rolname = 'rooftec_web'");
      // LOGIN is left as the server set it.
      expect(rows).toEqual([{ rolcreatedb: false, rolinherit: false, rolcanlogin: true }]);
      const members = await c.query(
        `select r.rolname, m.inherit_option, m.set_option, m.admin_option from pg_auth_members m join pg_roles r on r.oid = m.roleid
          where m.member = 'rooftec_web'::regrole`,
      );
      expect(members.rows).toEqual([{ rolname: "rooftec_app", inherit_option: false, set_option: true, admin_option: false }]);
    } finally {
      await c.query("rollback");
      c.release();
    }
  });
});
