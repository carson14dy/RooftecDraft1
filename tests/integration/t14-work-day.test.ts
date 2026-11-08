import { createHash, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { approvedProject, attemptWithMessage, execute, prepareAgreement, readyToExecute, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// The contractor's work-day log (T14, C11, CLK-9): Owner/Admin only, on an executed agreement, between the executed
// local day and today in the agreement's zone, append-only, a correction naming the one row it replaces.

describe.skipIf(!hasDatabase)("T14: work_day (migration 020)", () => {
  let w: World;
  let a1: string;
  let a2: string;
  let approvedOnly: string;
  let first: string;
  let today: string;
  const hash = createHash("sha256").update("synthetic").digest("hex");
  const k = () => `wd-${randomUUID()}`;

  const as = <T>(m: Member, fn: (c: pg.PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: m.userId }, fn);
  const owner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => as(w.ownerA, fn);
  const insert = (agreementId: string, day: string, over: { corrects?: string | null; key?: string; by?: string } = {}) =>
    [
      `insert into work_day (company_id, agreement_id, work_day, corrects_id, idempotency_key, request_sha256, entered_by)
       values ($1, $2, $3::date, $4, $5, $6, $7) returning id`,
      [w.companyA, agreementId, day, over.corrects ?? null, over.key ?? k(), hash, over.by ?? w.ownerA.userId],
    ] as const;
  const add = async (agreementId: string, day: string, over: Parameters<typeof insert>[2] = {}) => {
    const [sql, params] = insert(agreementId, day, over);
    return owner(async (c) => (await c.query<{ id: string }>(sql, [...params])).rows[0]!.id);
  };
  const attempt = (m: Member, agreementId: string, day: string, over: Parameters<typeof insert>[2] = {}) => {
    const [sql, params] = insert(agreementId, day, over);
    return as(m, (c) => attemptWithMessage(c, sql, [...params]));
  };

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("t14wd") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    for (const id of ["a1", "a2"]) {
      const r = await readyToExecute(w);
      const ran = await execute(w, r.agreement, r.owner);
      expect(ran.status, JSON.stringify(ran.body)).toBe(200);
      expect(ran.body.agreement.state).toBe("executed");
      if (id === "a1") a1 = ran.body.agreement.id;
      else a2 = ran.body.agreement.id;
    }
    const p = await approvedProject(w, false);
    approvedOnly = (await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }])).id;
    const { rows } = await w.pool.query<{ today: string; executed: string }>(
      "select to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') as today, to_char((executed_at at time zone time_zone)::date, 'YYYY-MM-DD') as executed from agreement where id = $1",
      [a1],
    );
    today = rows[0]!.today;
    first = rows[0]!.executed;
  });
  afterAll(async () => w?.close());

  const shift = async (day: string, days: number) =>
    (await w.pool.query<{ d: string }>("select to_char($1::date + $2::int, 'YYYY-MM-DD') as d", [day, days])).rows[0]!.d;

  it("1: the runtime role may only select and insert, nothing to the web login, and the five triggers are on", async () => {
    const grants = await w.pool.query("select grantee, privilege_type from information_schema.role_table_grants where table_name = 'work_day' and grantee not in ('rooftec')");
    expect(grants.rows.map((r) => `${r.grantee}:${r.privilege_type}`).sort()).toEqual(["rooftec_app:INSERT", "rooftec_app:SELECT"]);
    const cols = await w.pool.query("select grantee, column_name from information_schema.column_privileges where table_name = 'work_day' and privilege_type = 'UPDATE' and grantee in ('rooftec_app', 'rooftec_web', 'PUBLIC')");
    expect(cols.rows).toEqual([]);
    const web = await w.pool.query("select 1 from information_schema.column_privileges where table_name = 'work_day' and grantee = 'rooftec_web'");
    expect(web.rows).toEqual([]);
    const triggers = await w.pool.query("select tgname, tgenabled from pg_trigger where tgrelid = 'work_day'::regclass and not tgisinternal order by 1");
    expect(triggers.rows).toEqual([
      { tgname: "refuse_link_writes", tgenabled: "O" },
      { tgname: "work_day_append_only", tgenabled: "O" },
      { tgname: "work_day_audit", tgenabled: "O" },
      { tgname: "work_day_guard", tgenabled: "O" },
      { tgname: "work_day_no_truncate", tgenabled: "O" },
    ]);
  });

  it("2: update, delete and truncate are refused to the Owner", async () => {
    await add(a1, today);
    await owner(async (c) => {
      expect(await attemptWithMessage(c, "update work_day set note = 'x'")).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, "delete from work_day")).toMatch(/^42501: /);
      expect(await attemptWithMessage(c, "truncate work_day")).toMatch(/^42501: /);
    });
  });

  it("3: the executed day and today are accepted; entered_by is forced; the insert is audited", async () => {
    first = await add(a1, first, { by: w.crewA.userId }).then(async (id) => {
      const { rows } = await w.pool.query("select entered_by, entered_xact, entered_at from work_day where id = $1", [id]);
      expect(rows[0].entered_by).toBe(w.ownerA.userId);
      expect(rows[0].entered_xact).not.toBeNull();
      const audit = await w.pool.query("select action, table_name from audit_event where record_id = $1 and table_name = 'work_day'", [id]);
      expect(audit.rows).toEqual([{ action: "insert", table_name: "work_day" }]);
      return id;
    });
    const t = await add(a2, today);
    expect(t).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("4: the day before the executed day and tomorrow are refused", async () => {
    const { rows } = await w.pool.query<{ d: string }>("select to_char((executed_at at time zone time_zone)::date - 1, 'YYYY-MM-DD') as d from agreement where id = $1", [a1]);
    expect(await attempt(w.ownerA, a1, rows[0]!.d)).toMatch(/^23514: /);
    expect(await attempt(w.ownerA, a1, await shift(today, 1))).toMatch(/^23514: /);
  });

  it("5: a correction is accepted once; a second is 23505; another agreement's row is 23514; not_self exists", async () => {
    const x = await add(a1, today);
    const fix = await add(a1, today, { corrects: x });
    expect(fix).not.toBe(x);
    expect(await attempt(w.ownerA, a1, today, { corrects: x })).toMatch(/^23505: /);
    const other = await add(a2, today);
    expect(await attempt(w.ownerA, a1, today, { corrects: other })).toMatch(/^23514: /);
    const def = await w.pool.query("select pg_get_constraintdef(oid) as d from pg_constraint where conrelid = 'work_day'::regclass and conname = 'not_self'");
    expect(def.rows[0].d).toMatch(/corrects_id IS DISTINCT FROM id/);
  });

  it("6: an agreement that is only approved refuses a work day with RT409 not_executed", async () => {
    expect(await attempt(w.ownerA, approvedOnly, today)).toMatch(/^RT409: not_executed: /);
  });

  it("7: Crew and Estimator are refused; company B sees none of A's rows", async () => {
    expect(await attempt(w.crewA, a1, today)).toMatch(/^42501: /);
    expect(await attempt(w.estimatorA, a1, today)).toMatch(/^42501: /);
    expect((await w.pool.query("select count(*)::int as n from work_day")).rows[0].n).toBeGreaterThan(0);
    const seen = await withTenant(w.requests, { companyId: w.companyB, userId: w.ownerB.userId }, async (c) => (await c.query("select count(*)::int as n from work_day")).rows[0].n);
    expect(seen).toBe(0);
  });

  it("8: the same idempotency key twice is 23505", async () => {
    const key = k();
    await add(a1, today, { key });
    expect(await attempt(w.ownerA, a1, today, { key })).toMatch(/^23505: /);
  });
});
