import { randomBytes } from "node:crypto";

import { strFromU8, unzipSync } from "fflate";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { revokeSessions } from "../../server/auth";
import { withTenant } from "../../server/db";
import { loginFacts, loginProblems, openRuntimePools } from "../../server/db-logins";
import { buildRoof, createWorld, freshDatabase, hasDatabase, signIn, TEST_LOGIN_SECRET, type World } from "./helpers";
import { CASH, ODD_PRICES, addPrices, oneSection, prepared, syntheticFull } from "./quote-helpers";

// The F12 review (2026-11-07). Request SQL that reaches a rooftec_web connection may still run anything rooftec_app
// may run; these tests pin what it can no longer do (escape-1 to escape-5), and that the start-up check refuses,
// reads every branch it claims to read, and survives two starts at once (tests-1, tests-3, tests-4).

const ident = (name: string) => pg.escapeIdentifier(name);

/** The SQLSTATE a statement fails with, or "no error"; always rolled back to a savepoint, so nothing it did stays. */
async function attempt(c: pg.PoolClient, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("savepoint f12r");
  try {
    await c.query(sql, params);
    return "no error";
  } catch (error) {
    return String((error as { code?: string }).code);
  } finally {
    await c.query("rollback to savepoint f12r");
  }
}

/** The SQLSTATE of the last statement after the setup statements run, all inside one rolled-back savepoint. */
async function after(c: pg.PoolClient, setup: Array<[string, unknown[]?]>, sql: string, params: unknown[] = []): Promise<string> {
  await c.query("savepoint f12r");
  try {
    for (const [s, p] of setup) await c.query(s, p);
    await c.query(sql, params);
    return "no error";
  } catch (error) {
    return String((error as { code?: string }).code);
  } finally {
    await c.query("rollback to savepoint f12r");
  }
}

describe.skipIf(!hasDatabase)("F12 review: what request SQL can no longer do; the start-up check, tested", () => {
  let w: World;
  /** A draft quote version in company A, prepared by its Owner/Admin. */
  let draft: string;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("f12r") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    const built = await buildRoof(w, w.ownerA, "13 Signed Context Ave", oneSection("1800", "6.00"));
    draft = (await prepared(w, w.ownerA, built.projectId, { pricing: CASH })).version.id;
  });
  afterAll(async () => w?.close());

  // escape-1: the actor and company were transaction settings any SQL on the connection could overwrite, and
  // company_member_names() hands out every member's user id. A Crew member's request SQL could take the Owner/Admin's
  // identity for every database-layer role check, or another company's id for its reads.
  it("request SQL cannot take another member's identity or another company: the tenant context is signed (escape-1)", async () => {
    const crew = { companyId: w.companyA, userId: w.crewA.userId };
    const owner = { companyId: w.companyA, userId: w.ownerA.userId };
    const auditBefore = (await w.pool.query("select count(*)::int as n from audit_event where record_id = $1", [draft])).rows[0].n;
    // A context signed for company A's Owner/Admin, in a transaction of its own.
    const ownersContext = await withTenant(w.requests, owner, async (c) =>
      (await c.query<Record<string, string>>(
        "select current_setting('app.company_id') as company, current_setting('app.user_id') as user, current_setting('app.tenant_tag', true) as tag",
      )).rows[0]!,
    );
    const void_: [string, unknown[]] = ["update estimate_version set state = 'voided', state_reason = 'f12 review' where id = $1", [draft]];

    const out = await withTenant(w.requests, crew, async (c) => {
      const o: Record<string, string> = {};
      // The ids are no secret: company_member_names() lists every member's.
      const ids = (await c.query<{ user_id: string }>("select user_id from company_member_names()")).rows.map((r) => r.user_id);
      expect(ids).toContain(w.ownerA.userId);
      o.control = await attempt(c, ...void_);
      o.ownIdentity = (await c.query("select app_user_id() as u, app_company_id() as c")).rows.map((r) => `${r.u} ${r.c}`)[0]!;
      const asOwner: Array<[string, unknown[]]> = [["select set_config('app.user_id', $1, true)", [w.ownerA.userId]]];
      o.voidAsOwner = await after(c, asOwner, ...void_);
      o.readAsOwner = await after(c, asOwner, "select app_user_id()");
      o.otherCompany = await after(c, [["select set_config('app.company_id', $1, true)", [w.companyB]]], "select count(*) from company");
      o.otherCompanyAndOwner = await after(
        c,
        [["select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyB, w.ownerB.userId]]],
        "select count(*) from project",
      );
      o.noTag = await after(c, [["select set_config('app.tenant_tag', '', true)", []]], "select count(*) from project");
      o.replayed = await after(
        c,
        [["select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true), set_config('app.tenant_tag', $3, true)", [ownersContext.company, ownersContext.user, ownersContext.tag ?? ""]]],
        ...void_,
      );
      o.selfPromotion = await attempt(c, "update membership set role = 'owner_admin' where user_id = app_user_id()");
      o.newOwnerMember = await attempt(c, "insert into membership (company_id, user_id, role) values (app_company_id(), $1, 'owner_admin')", [w.ownerB.userId]);
      o.forgedAudit = await attempt(
        c,
        "insert into audit_event (company_id, actor_user_id, action, table_name, record_id) values (app_company_id(), $1, 'update', 'estimate_version', $2)",
        [w.ownerA.userId, draft],
      );
      o.ownAudit = await attempt(
        c,
        "insert into audit_event (company_id, actor_user_id, action, table_name, record_id) values (app_company_id(), app_user_id(), 'update', 'estimate_version', $1)",
        [draft],
      );
      return o;
    });
    expect(out).toEqual({
      control: "42501",
      ownIdentity: `${w.crewA.userId} ${w.companyA}`,
      voidAsOwner: "42501",
      readAsOwner: "42501",
      otherCompany: "42501",
      otherCompanyAndOwner: "42501",
      noTag: "42501",
      replayed: "42501",
      selfPromotion: "42501",
      newOwnerMember: "42501",
      forgedAudit: "42501",
      ownAudit: "no error",
    });
    const row = (await w.pool.query("select state, closed_by from estimate_version where id = $1", [draft])).rows[0];
    expect(row).toEqual({ state: "draft", closed_by: null });
    expect((await w.pool.query("select count(*)::int as n from audit_event where record_id = $1", [draft])).rows[0].n).toBe(auditBefore);
    expect((await w.pool.query("select role from membership where id = $1", [w.crewA.membershipId])).rows[0].role).toBe("crew");
  });

  it("the Owner/Admin's own request still manages members and voids; the owner's own sessions stay trusted (escape-1)", async () => {
    // Through the API, as the Owner/Admin: the signed context passes the membership guard.
    const invited = await w.request(w.ownerA, "POST", "/api/members", { email: "f12r-crew@company-a.test", name: "F12R Crew", role: "crew" });
    expect(invited.status, JSON.stringify(invited.body)).toBe(201);
    const promoted = await w.request(w.ownerA, "PATCH", `/api/members/${invited.body.member.id}`, { role: "estimator", revision: invited.body.member.revision });
    expect(promoted.status, JSON.stringify(promoted.body)).toBe(200);
    // At the database layer, as the owner's own session (migrations, the CLI, tests): unsigned settings are trusted.
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local role rooftec_app");
      await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, w.ownerA.userId]);
      expect((await c.query("select app_user_id() as u, app_company_id() as c")).rows[0]).toEqual({ u: w.ownerA.userId, c: w.companyA });
      expect(await attempt(c, "update membership set role = 'crew' where id = $1", [invited.body.member.id])).toBe("no error");
    } finally {
      await c.query("rollback");
      c.release();
    }
  });

  // tests-1: nothing made openRuntimePools() itself refuse.
  it("openRuntimePools refuses to start, and ends both pools, when a login holds more than it should (tests-1)", async () => {
    const ended = vi.spyOn(pg.Pool.prototype, "end");
    try {
      for (const [login, pattern] of [
        ["rooftec_web", /^Refusing to start: requests \(rooftec_web\) holds rights of its own: table project SELECT/],
        ["rooftec_auth", /^Refusing to start: sign-in \(rooftec_auth\) holds more than sign-in needs: table project SELECT/],
      ] as const) {
        ended.mockClear();
        await w.pool.query(`grant select on project to ${login}`);
        try {
          await expect(openRuntimePools(w.pool, w.dbUrl, TEST_LOGIN_SECRET)).rejects.toThrow(pattern);
        } finally {
          await w.pool.query(`revoke select on project from ${login}`);
        }
        const pools = ended.mock.contexts as pg.Pool[];
        expect(pools.map((p) => (p as unknown as { options: { application_name: string } }).options.application_name).sort()).toEqual(["rooftec-auth", "rooftec-web"]);
        for (const p of pools) expect(p.ending).toBe(true);
      }
    } finally {
      ended.mockRestore();
    }
  });

  // escape-3, tests-3 and escape-5: every branch of the facts query, on a probe role in one rolled-back transaction.
  it("the start-up check reads PUBLIC, parameters, large objects, CREATE rights, other logins and every kind of ownership and grant", async () => {
    const db = w.dbName;
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("create role f12r_probe nologin noinherit");
      await c.query("grant rooftec_app to f12r_probe with inherit false, set true");
      const problems = async (role: string, kind: "requests" | "auth") => loginProblems(await loginFacts(c, role), kind).join("; ");
      const variant = async (sql: string, kind: "requests" | "auth" = "requests", role = "f12r_probe") => {
        await c.query("savepoint probe");
        try {
          await c.query(sql);
          return await problems(role, kind);
        } finally {
          await c.query("rollback to savepoint probe");
        }
      };
      expect(await problems("f12r_probe", "requests")).toBe("logs in as f12r_probe, not rooftec_web");
      expect(await problems("rooftec_web", "requests")).toBe("");
      expect(await problems("rooftec_auth", "auth")).toBe("");

      // escape-3: PUBLIC's rights reach every login. A SECURITY DEFINER function left at PostgreSQL's default
      // EXECUTE-to-PUBLIC, or a table granted to PUBLIC, fails both logins.
      const definer = "create function f12r_definer() returns int language sql security definer set search_path = public, pg_temp as $$ select 1 $$";
      expect(await variant(definer, "requests", "rooftec_web")).toMatch(/PUBLIC, which every login inherits, holds function f12r_definer\(\) EXECUTE/);
      expect(await variant(definer, "auth", "rooftec_auth")).toMatch(/PUBLIC, which every login inherits, holds function f12r_definer\(\) EXECUTE/);
      expect(await variant(`${definer}; revoke all on function f12r_definer() from public`, "requests", "rooftec_web")).toBe("");
      expect(await variant("grant select on company to public", "auth", "rooftec_auth")).toMatch(/PUBLIC, which every login inherits, holds table company SELECT/);
      expect(await variant("grant update (name) on company to public", "requests", "rooftec_web")).toMatch(/PUBLIC, which every login inherits, holds column company\.name UPDATE/);
      expect(await variant(`grant create on database ${ident(db)} to public`, "requests", "rooftec_web")).toMatch(/may create schemas in this database/);
      expect(await variant("create schema f12r_s; grant create on schema f12r_s to public", "auth", "rooftec_auth")).toMatch(/PUBLIC, which every login inherits, holds schema f12r_s CREATE/);
      // F12 escape-6 (T13): TEMPORARY for PUBLIC fails both logins; for rooftec_app, the request login that reaches it.
      expect(await variant(`grant temporary on database ${ident(db)} to public`, "requests", "rooftec_web")).toMatch(/may create temporary tables/);
      expect(await variant(`grant temporary on database ${ident(db)} to public`, "auth", "rooftec_auth")).toMatch(/may create temporary tables/);
      expect(await variant(`grant temporary on database ${ident(db)} to rooftec_app`, "requests", "rooftec_web")).toMatch(/may create temporary tables/);
      expect(await variant(`grant temporary on database ${ident(db)} to rooftec_app`, "auth", "rooftec_auth")).toBe("");
      // A plain (invoker) function's default EXECUTE-to-PUBLIC is harmless and allowed.
      expect(await variant("create function f12r_plain() returns int language sql as $$ select 1 $$", "requests", "rooftec_web")).toBe("");

      // escape-5: parameter privileges, to the login, to a role it reaches, or to PUBLIC; large objects it owns.
      expect(await variant("grant set on parameter session_replication_role to f12r_probe")).toMatch(/may set server parameters: parameter session_replication_role SET/);
      expect(await variant("grant set on parameter session_replication_role to rooftec_app", "requests", "rooftec_web")).toMatch(/may set server parameters: parameter session_replication_role SET \(rooftec_app\)/);
      expect(await variant("grant alter system on parameter log_statement to public", "auth", "rooftec_auth")).toMatch(/may set server parameters: parameter log_statement ALTER SYSTEM \(PUBLIC\)/);
      expect(await variant("select lo_create(424242); alter large object 424242 owner to f12r_probe")).toMatch(/owns objects/);
      expect(await variant("select lo_create(424243); grant select on large object 424243 to public", "requests", "rooftec_web")).toMatch(/PUBLIC, which every login inherits, holds large object 424243 SELECT/);

      // tests-3: CREATE rights, other logins, and grants of every kind to the login itself.
      expect(await variant(`grant create on database ${ident(db)} to f12r_probe`)).toMatch(/may create schemas in this database/);
      expect(await variant("grant create on schema public to f12r_probe")).toMatch(/may create objects in schema public/);
      expect(await variant("create role f12r_login login; grant f12r_login to f12r_probe")).toMatch(/reaches another login role/);
      expect(await variant("create schema f12r_s; grant usage on schema f12r_s to f12r_probe")).toMatch(/rights of its own: schema f12r_s USAGE/);
      expect(await variant(`grant connect on database ${ident(db)} to f12r_probe`)).toMatch(new RegExp(`rights of its own: database ${db} CONNECT`));
      expect(await variant("create type f12r_t as enum ('a'); grant usage on type f12r_t to f12r_probe")).toMatch(/rights of its own: type f12r_t USAGE/);
      expect(await variant("create function f12r_fn() returns int language sql as $$ select 1 $$; grant execute on function f12r_fn() to f12r_probe")).toMatch(
        /rights of its own: function f12r_fn\(\) EXECUTE/,
      );
      // Ownership of each kind of object, one at a time.
      expect(await variant("create function f12r_fn() returns int language sql as $$ select 1 $$; alter function f12r_fn() owner to f12r_probe")).toMatch(/owns objects/);
      expect(await variant("create schema f12r_owned authorization f12r_probe")).toMatch(/owns objects/);
      expect(await variant("create type f12r_t as enum ('a'); alter type f12r_t owner to f12r_probe")).toMatch(/owns objects/);
      expect(await variant(`alter database ${ident(db)} owner to f12r_probe`)).toMatch(/owns objects/);
      // escape-4: role settings, in any database.
      expect(await variant("alter role rooftec_web set work_mem = '4MB'", "requests", "rooftec_web")).toMatch(/has role settings: work_mem=4MB/);
      expect(await variant(`alter role rooftec_auth in database ${ident(db)} set statement_timeout = '1ms'`, "auth", "rooftec_auth")).toMatch(/has role settings: statement_timeout=1ms/);
    } finally {
      await c.query("rollback");
      c.release();
    }
    expect((await w.pool.query("select count(*)::int as n from pg_roles where rolname like 'f12r\\_%'")).rows[0].n).toBe(0);
  });

  // escape-4 and escape-5: what a runtime login can set or make on its own (its role settings, its password, large
  // objects) is undone at every start and logged, so it never outlives a restart and never stops the server.
  it("at start, the owner clears the logins' own settings, restores their passwords and takes their large objects (escape-4, escape-5)", async () => {
    const tenant = { companyId: w.companyA, userId: w.ownerA.userId };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let oid = "";
    let pools: Awaited<ReturnType<typeof openRuntimePools>> | null = null;
    try {
      // As request SQL after a role reset, committed: a setting for this test database only, a password and a large object.
      oid = await withTenant(w.requests, tenant, async (c) => {
        await c.query("reset role");
        await c.query(`alter role rooftec_web in database ${ident(w.dbName)} set default_transaction_read_only = on`);
        await c.query(`alter role rooftec_web password ${pg.escapeLiteral(`f12r-${randomBytes(12).toString("hex")}`)}`);
        return (await c.query<{ oid: string }>("select lo_from_bytea(0, convert_to('f12r', 'UTF8'))::text as oid")).rows[0]!.oid;
      });
      await w.authPool.query(`alter role rooftec_auth in database ${ident(w.dbName)} set statement_timeout = '1ms'`);

      pools = await openRuntimePools(w.pool, w.dbUrl, TEST_LOGIN_SECRET);
      const settings = await w.pool.query("select setrole::regrole::text as r from pg_db_role_setting where setrole in ('rooftec_web'::regrole, 'rooftec_auth'::regrole)");
      expect(settings.rows).toEqual([]);
      const warned = warn.mock.calls.map((a) => String(a[0])).join("\n");
      expect(warned).toMatch(/cleared role settings on rooftec_web: default_transaction_read_only=on/);
      expect(warned).toMatch(/cleared role settings on rooftec_auth: statement_timeout=1ms/);
      expect(warned).toMatch(new RegExp(`took ownership of large object ${oid} from rooftec_web`));
      expect((await w.pool.query("select pg_get_userbyid(lomowner) = current_user as mine from pg_largeobject_metadata where oid = $1::oid", [oid])).rows[0].mine).toBe(true);
      // New connections of the new pools work, and write.
      const fresh = await pools.requests.connect();
      try {
        expect((await fresh.query("show default_transaction_read_only")).rows[0].default_transaction_read_only).toBe("off");
      } finally {
        fresh.release();
      }
      expect((await pools.auth.query("show statement_timeout")).rows[0].statement_timeout).toBe("0");
    } finally {
      warn.mockRestore();
      if (pools) await Promise.all([pools.requests.end(), pools.auth.end()]);
      await w.pool.query(`alter role rooftec_web in database ${ident(w.dbName)} reset all`);
      await w.pool.query(`alter role rooftec_auth in database ${ident(w.dbName)} reset all`);
      if (oid) await w.pool.query("select lo_unlink($1::oid)", [oid]);
    }
    // The world's own pools still connect: the password is the derived one again.
    await w.pool.query("select pg_terminate_backend(pid) from pg_stat_activity where usename in ('rooftec_web', 'rooftec_auth') and datname = current_database()");
    await new Promise((r) => setTimeout(r, 200));
    expect(await withTenant(w.requests, tenant, async (c) => (await c.query("select current_user::text as u")).rows[0].u)).toBe("rooftec_app");
  });

  // F12 escape-6 (T13): a restore into a fresh database gets PUBLIC's default TEMPORARY back while its schema_migrations
  // says 013 ran, so every start takes it back and logs it.
  it("at start, the owner revokes TEMPORARY from PUBLIC again and logs it (F12 escape-6)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    let pools: Awaited<ReturnType<typeof openRuntimePools>> | null = null;
    const temporary = async () => (await w.pool.query("select has_database_privilege('public', current_database(), 'TEMPORARY') as t")).rows[0].t as boolean;
    try {
      await w.pool.query(`grant temporary on database ${ident(w.dbName)} to public`);
      expect(await temporary()).toBe(true);
      pools = await openRuntimePools(w.pool, w.dbUrl, TEST_LOGIN_SECRET);
      expect(warn.mock.calls.map((a) => String(a[0])).join("\n")).toMatch(new RegExp(`revoked TEMPORARY on database ${w.dbName} from PUBLIC`));
      expect(await temporary()).toBe(false);
    } finally {
      warn.mockRestore();
      if (pools) await Promise.all([pools.requests.end(), pools.auth.end()]);
      await w.pool.query(`revoke temporary on database ${ident(w.dbName)} from public`);
    }
  });

  // tests-4: every start and every test world sets the cluster-wide logins' passwords; two at once collided
  // ("tuple concurrently updated").
  it("two starts at once on one cluster both succeed, even when both change the passwords (tests-4)", async () => {
    const other = await freshDatabase();
    const failures: string[] = [];
    try {
      for (let round = 0; round < 6; round += 1) {
        // A new secret each round, so both starts must change both passwords.
        const secret = randomBytes(32).toString("hex");
        const results = await Promise.allSettled([openRuntimePools(w.pool, w.dbUrl, secret), openRuntimePools(other.pool, other.url, secret)]);
        for (const r of results) {
          if (r.status === "fulfilled") await Promise.all([r.value.requests.end(), r.value.auth.end()]);
          else failures.push(String((r.reason as Error).message));
        }
      }
    } finally {
      const back = await openRuntimePools(w.pool, w.dbUrl, TEST_LOGIN_SECRET);
      await Promise.all([back.requests.end(), back.auth.end()]);
      await other.drop();
    }
    expect(failures).toEqual([]);
  });

  // tests-2: the health check and Better Auth are built in server/runtime.ts, the same code server/app.ts runs; the
  // health check runs on the request login and sign-in on the sign-in login, never on the owner's pool.
  it("the runtime runs the health check on rooftec_web and sign-in on rooftec_auth, never on the owner (tests-2)", async () => {
    const counts = { requests: 0, auth: 0, owner: 0 };
    const on = { requests: () => (counts.requests += 1), auth: () => (counts.auth += 1), owner: () => (counts.owner += 1) };
    w.requests.on("acquire", on.requests);
    w.authPool.on("acquire", on.auth);
    w.pool.on("acquire", on.owner);
    try {
      expect(await w.runtime.health()).toMatchObject({ status: "ok", db: "ok" });
      expect(counts).toEqual({ requests: 1, auth: 0, owner: 0 });
      expect((await signIn(w, w.crewA.email, w.crewA.password)).status).toBe(200);
      expect(counts.auth, "sign-in").toBeGreaterThanOrEqual(1);
      expect(counts.owner).toBe(0);
    } finally {
      w.requests.off("acquire", on.requests);
      w.authPool.off("acquire", on.auth);
      w.pool.off("acquire", on.owner);
    }
    expect(w.runtime.requests).toBe(w.requests);
    expect(w.runtime.authPool).toBe(w.authPool);
  });

  // tests-5: the export reports the database's own schema version again, not the build's.
  it("the export's manifest reports the database's schema version (tests-5)", async () => {
    const manifestOf = async () => {
      const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
      expect(res.status).toBe(200);
      return JSON.parse(strFromU8(unzipSync(new Uint8Array(await res.arrayBuffer()))["manifest.json"]!));
    };
    const newest = (await w.pool.query<{ v: string }>("select max(version) as v from schema_migrations")).rows[0]!.v;
    expect((await manifestOf()).versions.schema).toBe(newest);
    // With the newest row gone, the database is at the one before, and the export says so.
    const row = (await w.pool.query("delete from schema_migrations where version = $1 returning *", [newest])).rows[0];
    try {
      const previous = (await w.pool.query<{ v: string }>("select max(version) as v from schema_migrations")).rows[0]!.v;
      expect(previous < newest).toBe(true);
      expect((await manifestOf()).versions.schema).toBe(previous);
    } finally {
      await w.pool.query("insert into schema_migrations (version, name, checksum, applied_at) values ($1, $2, $3, $4)", [row.version, row.name, row.checksum, row.applied_at]);
    }
  });

  // tests-6: revokeSessions ends the member's sessions in this company only.
  it("revokeSessions ends a member's sessions acting for this company only, not another company's (tests-6)", async () => {
    const second = await signIn(w, w.crewA.email, w.crewA.password);
    expect(second.status).toBe(200);
    // One of crewA's sessions now acts for company B (as a membership there would make it).
    const { rows } = await w.authPool.query<{ id: string }>(
      `update auth_session set "activeCompanyId" = $2 where id = (select id from auth_session where "userId" = $1 order by "createdAt" desc limit 1) returning id`,
      [w.crewA.userId, w.companyB],
    );
    expect(rows).toHaveLength(1);
    const before = (await w.authPool.query<{ c: string; n: number }>(`select "activeCompanyId" as c, count(*)::int as n from auth_session where "userId" = $1 group by 1 order by 1`, [w.crewA.userId])).rows;
    const inA = before.find((r) => r.c === w.companyA)?.n ?? 0;
    expect(inA).toBeGreaterThanOrEqual(1);
    expect(await revokeSessions(w.auth, w.crewA.userId, w.companyA)).toBe(inA);
    const left = (await w.authPool.query<{ id: string; c: string }>(`select id, "activeCompanyId" as c from auth_session where "userId" = $1`, [w.crewA.userId])).rows;
    expect(left).toEqual([{ id: rows[0]!.id, c: w.companyB }]);
  });
});
