import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { COMPANY_TOTAL_KEY } from "../../server/visibility";
import { hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, type ExecutedAt, paymentApiWorld } from "./payment-api-helpers";

type Row = { key: string; thisMonth: number; lastMonth: number };
const KEYS = ["leads", "inspections", "proposals", "agreements", "installs", "calls"];

// A25b: the Dashboard's productivity counts on real data. Synthetic data only. Timestamps are written straight to the tables (the log rows
// are facts here), as SQL expressions in the company's own time zone.
describe.skipIf(!hasDatabase)("A25b: dashboard productivity", () => {
  let w: World;
  let gabe: Member;
  let jaran: Member;
  let gabes: ExecutedAt;
  let elis: ExecutedAt;
  const get = (m: Member | null) => w.request(m, "GET", "/api/home/productivity");
  const rowsOf = async (m: Member, mine = false): Promise<Record<string, Row>> => {
    const r = await get(m);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return Object.fromEntries(((mine ? r.body.mine : r.body.rows) as Row[]).map((x) => [x.key, x]));
  };
  /** Run SQL with triggers off, so a row's time can be set (the logs are written by the server at "now"). */
  const raw = async (sql: string, params: unknown[] = []) => {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      const r = await c.query(sql, params);
      await c.query("commit");
      return r;
    } catch (e) {
      await c.query("rollback");
      throw e;
    } finally {
      c.release();
    }
  };
  const tz = "America/Chicago";
  // 11:30 pm on the last day of last month, company time (in UTC that is already next month), and a day well inside last month.
  const LAST_EDGE = `((date_trunc('month', now() at time zone '${tz}') - interval '30 minutes') at time zone '${tz}')`;
  const LAST_MID = `((date_trunc('month', now() at time zone '${tz}') - interval '10 days') at time zone '${tz}')`;
  const call = (project: string, by: Member, at: string) =>
    raw(`insert into call_activity (company_id, project_id, at, by_user_id, outcome) values ($1, $2, ${at}, $3, 'answered')`, [w.companyA, project, by.userId]);
  const entered = (project: string, step: string, at: string) =>
    raw(`insert into project_step_entered (company_id, project_id, step, entered_at) values ($1, $2, $3, ${at})`, [w.companyA, project, step]);

  beforeAll(async () => {
    w = await paymentApiWorld("a25b");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    await w.pool.query("update company set time_zone = $2 where id = $1", [w.companyA, tz]);
  }, 180_000);
  afterAll(async () => {
    await w?.close();
  });

  it("answers the six rows in order with the period in the company's time zone, and nothing money", async () => {
    const r = await get(w.ownerA);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.rows.map((x: Row) => x.key)).toEqual(KEYS);
    const { rows } = await w.pool.query(
      `select to_char(date_trunc('month', now() at time zone $1), 'YYYY-MM-DD') as ts, to_char(now() at time zone $1, 'YYYY-MM-DD') as today,
              to_char(date_trunc('month', now() at time zone $1) - interval '1 month', 'YYYY-MM-DD') as ls,
              to_char(date_trunc('month', now() at time zone $1) - interval '1 day', 'YYYY-MM-DD') as le,
              extract(day from now() at time zone $1)::int as dom,
              extract(day from date_trunc('month', now() at time zone $1) + interval '1 month' - interval '1 day')::int as dim`,
      [tz],
    );
    expect(r.body.period).toEqual({ thisStart: rows[0].ts, thisEnd: rows[0].today, lastStart: rows[0].ls, lastEnd: rows[0].le, dayOfMonth: rows[0].dom, daysInMonth: rows[0].dim });
    expect(r.body.mine).toBeUndefined();
    const keys = JSON.stringify(r.body).match(/"[A-Za-z_]+":/g) ?? [];
    expect(keys.filter((k) => COMPANY_TOTAL_KEY.test(k.slice(1, -2)) || /amount|cents|price|contract|total/i.test(k))).toEqual([]);
  });

  it("each row counts this month and last month; a job re-entering a step counts once; the 11:30 pm edge is last month in company time", async () => {
    const before = await rowsOf(w.ownerA);
    const a = await newProject(w, w.ownerA, "1 Prod Rd");
    const b = await newProject(w, w.ownerA, "2 Prod Rd");
    await raw(`update project set created_at = ${LAST_EDGE} where id = $1`, [b.projectId]);
    await entered(a.projectId, "inspection", "now()");
    await entered(a.projectId, "inspection", "now()");
    await entered(b.projectId, "inspection", LAST_EDGE);
    await entered(b.projectId, "inspection", LAST_MID);
    await entered(a.projectId, "install", "now()");
    await entered(b.projectId, "install", LAST_MID);
    await call(a.projectId, w.ownerA, "now()");
    await call(a.projectId, w.ownerA, "now()");
    await call(b.projectId, w.ownerA, LAST_EDGE);
    const after = await rowsOf(w.ownerA);
    const d = (k: string) => [after[k]!.thisMonth - before[k]!.thisMonth, after[k]!.lastMonth - before[k]!.lastMonth];
    expect(d("leads")).toEqual([1, 1]);
    expect(d("inspections")).toEqual([1, 1]);
    expect(d("installs")).toEqual([1, 1]);
    expect(d("calls")).toEqual([2, 1]);
  });

  it("deleted jobs do not count", async () => {
    const before = await rowsOf(w.ownerA);
    const x = await newProject(w, w.ownerA, "3 Prod Rd");
    await entered(x.projectId, "inspection", "now()");
    await entered(x.projectId, "install", "now()");
    await call(x.projectId, w.ownerA, "now()");
    expect((await rowsOf(w.ownerA)).calls!.thisMonth).toBe(before.calls!.thisMonth + 1);
    await raw("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [x.projectId, w.ownerA.userId]);
    expect(await rowsOf(w.ownerA)).toEqual(before);
  });

  it("proposals are root versions issued in the period and agreements are executed root versions; change orders count in neither", async () => {
    const before = await rowsOf(w.ownerA);
    gabes = await executedAt(w, "10000.00");
    elis = await executedAt(w, "12000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [gabes.projectId, gabe.userId]);
    const issuer = async (versionId: string, at: string, by: Member) => {
      const v = (await w.pool.query("select issued_by, issued_delivery_id from estimate_version where id = $1", [versionId])).rows[0];
      expect(v.issued_by, "the executed version was issued").not.toBeNull();
      await raw(`update estimate_version set issued_at = ${at}, issued_by = $2 where id = $1`, [versionId, by.userId]);
    };
    // gabes: proposal issued this month by Gabe, agreement executed at the edge (last month). elis: a change order of gabes' version, issued and executed now.
    await issuer(gabes.versionId, "now()", gabe);
    await raw(`update agreement set executed_at = ${LAST_EDGE} where id = $1`, [gabes.agreementId]);
    await raw("update estimate_version set amends_id = $2 where id = $1", [elis.versionId, gabes.versionId]);
    await issuer(elis.versionId, "now()", w.ownerA);
    await raw("update agreement set executed_at = now() where id = $1", [elis.agreementId]);
    const after = await rowsOf(w.ownerA);
    const d = (k: string) => [after[k]!.thisMonth - before[k]!.thisMonth, after[k]!.lastMonth - before[k]!.lastMonth];
    expect(d("proposals")).toEqual([1, 0]);
    expect(d("agreements")).toEqual([0, 1]);
    // An agreement signed last month and cancelled since still counts as signed in its month (executed_at is kept on a cancelled agreement).
    await raw("update agreement set state = 'cancelled', cancelled_by = $2, cancelled_at = now(), cancelled_xact = txid_current(), cancellation_sent_at = now(), cancellation_received_at = now(), cancellation_method = 'email' where id = $1", [gabes.agreementId, w.ownerA.userId]);
    const later = await rowsOf(w.ownerA);
    expect([later.agreements!.thisMonth, later.agreements!.lastMonth]).toEqual([after.agreements!.thisMonth, after.agreements!.lastMonth]);
  });

  it("Sales also get Yours, by the job they sold or hold and by who issued the version and who made the call", async () => {
    const own = await newProject(w, w.ownerA, "4 Prod Rd");
    const other = await newProject(w, w.ownerA, "5 Prod Rd");
    await raw("update project set sold_by = $2 where id = $1", [own.projectId, gabe.userId]);
    await raw("update project set accountable_user_id = $2 where id = $1", [other.projectId, gabe.userId]);
    const third = await newProject(w, w.ownerA, "6 Prod Rd");
    const before = await rowsOf(gabe, true);
    await entered(own.projectId, "inspection", "now()");
    await entered(other.projectId, "inspection", LAST_MID);
    await entered(third.projectId, "inspection", "now()");
    await entered(own.projectId, "install", "now()");
    await call(own.projectId, gabe, "now()");
    await call(own.projectId, w.ownerA, "now()");
    await call(third.projectId, gabe, LAST_EDGE);
    const mine = await rowsOf(gabe, true);
    const co = await rowsOf(gabe);
    expect(Object.keys(mine)).toEqual(KEYS);
    const d = (k: string) => [mine[k]!.thisMonth - before[k]!.thisMonth, mine[k]!.lastMonth - before[k]!.lastMonth];
    expect(d("inspections")).toEqual([1, 1]);
    expect(d("installs")).toEqual([1, 0]);
    expect(d("calls")).toEqual([1, 1]);
    // Gabe issued gabes' version this month and sold that job (its agreement executed last month).
    expect(mine.proposals!.thisMonth).toBe(1);
    expect(mine.agreements!.lastMonth).toBe(1);
    // Yours is a subset of the company's.
    for (const k of KEYS) { expect(mine[k]!.thisMonth).toBeLessThanOrEqual(co[k]!.thisMonth); expect(mine[k]!.lastMonth).toBeLessThanOrEqual(co[k]!.lastMonth); }
    // The Owner does not get a Yours.
    expect((await get(w.ownerA)).body.mine).toBeUndefined();
  });

  it("the General contractor gets the company counts, Crew are refused, and another company never counts", async () => {
    const gc = await get(jaran);
    expect(gc.status, JSON.stringify(gc.body)).toBe(200);
    expect(gc.body.rows).toEqual((await get(w.ownerA)).body.rows);
    expect(gc.body.mine).toBeUndefined();
    expect(JSON.stringify(gc.body)).not.toMatch(/amount|cents|price|contract|total/i);
    expect((await get(w.crewA)).status).toBe(403);
    expect((await get(null)).status).toBe(401);
    const b0 = await rowsOf(w.ownerB);
    const a0 = await rowsOf(w.ownerA);
    const p = await newProject(w, w.ownerB, "1 Other St");
    await raw("insert into call_activity (company_id, project_id, by_user_id, outcome) values ($1, $2, $3, 'answered')", [w.companyB, p.projectId, w.ownerB.userId]);
    const b1 = await rowsOf(w.ownerB);
    expect(b1.leads!.thisMonth).toBe(b0.leads!.thisMonth + 1);
    expect(await rowsOf(w.ownerA)).toEqual(a0);
  });
});
