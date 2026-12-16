import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, runtimeOn, type World } from "./helpers";
import { syntheticFull } from "./quote-helpers";

// The upgrade path (migration 311, docs/briefs/sample2-culdesac.md). CI migrates empty databases only, but migration 310 is on main, so a real database may
// already hold a 310-era sample: the one main job at 409 Woodford St (a sample-tagged project, made by the Owner's Add with the x-rooftec-sample header) and
// a sample storm report with no company. This test builds that state on a database migrated only up to 310, applies every later migration, and then
// walks Add and Remove. Everything is synthetic.

const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] };
const LEGACY_SENTENCE = "Remove the old sample job first, then Add.";

describe.skipIf(!hasDatabase)("311: a database that already holds a 310-era sample", () => {
  let w: World;
  let rt: Awaited<ReturnType<typeof runtimeOn>>;
  const owner = (): Member => w.ownerA;
  const api = (method: string, path: string, body?: unknown) => rt.request(owner(), method, path, body);
  const q = async (sql: string, params: unknown[] = []) => (await w.pool.query(sql, params)).rows;
  /** Every public table's row count (a hash of the rows cannot be compared across 311, which adds columns). */
  const counts = async () => {
    const out: Record<string, number> = {};
    for (const { t } of await q("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys', 'schema_migrations') order by 1")) {
      out[t] = (await q(`select count(*)::int as n from ${JSON.stringify(t)}`))[0].n as number;
    }
    return out;
  };
  const audits = async () => (await q("select count(*)::int as n from audit_event"))[0].n as number;
  // auth_session grows with each sign-in of the second runtime; a table a later migration made starts at zero rows.
  const differing = (a: Record<string, number>, b: Record<string, number>) => Object.keys({ ...a, ...b }).filter((t) => t !== "auth_session" && (a[t] ?? 0) !== (b[t] ?? 0));

  let baseline: Record<string, number> = {};
  let baselineAudits = 0;
  let legacyProject = "";

  beforeAll(async () => {
    w = await createWorld({
      engineSettings: syntheticFull("upgrade"),
      upgrade: {
        upTo: 310,
        seed: async (world) => {
          const post = async (path: string, body: unknown, sample: boolean) => {
            const res = await fetch(`${world.baseURL}${path}`, {
              method: "POST",
              headers: { "content-type": "application/json", origin: world.baseURL, cookie: world.ownerA.cookie, ...(sample ? { "x-rooftec-sample": "add" } : {}) },
              body: JSON.stringify(body),
            });
            return { status: res.status, body: (await res.json()) as any };
          };
          const area = await post("/api/areas", MISSOULA, false);
          expect(area.status, JSON.stringify(area.body)).toBe(201);
          const areaId = (area.body.area?.id ?? area.body.id) as string;
          // A real job, so Remove has something it must leave alone (written directly: see below).
          const c1 = await world.pool.connect();
          try {
            await c1.query("begin");
            await c1.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [world.companyA, world.ownerA.userId]);
            const prop = (await c1.query("insert into property (company_id, address_line, city, state, postal_code, normalized_address, normalized_unit, location, location_source, location_label, area_id) values ($1, '1 Real Rd', 'Missoula', 'MT', '59801', '1 real rd missoula', '', st_setsrid(st_makepoint(-113.99, 46.87), 4326)::geography, 'manual_pin', 'entered', $2) returning id", [world.companyA, areaId])).rows[0].id;
            await c1.query("insert into project (company_id, property_id, work_type, idempotency_key, lead_source, lead_source_other, accountable_user_id, next_action, next_action_due) values ($1, $2, 'replacement', 'upgrade-real-0001', 'other', 'Real', $3, 'Call back', '2026-12-30')", [world.companyA, prop, world.ownerA.userId]);
            await c1.query("commit");
          } finally {
            c1.release();
          }
          baseline = await countsOn(world.pool);
          baselineAudits = (await world.pool.query("select count(*)::int as n from audit_event")).rows[0].n as number;
          // The 310-era Add's main job, at 409 Woodford St: a project, its property, its contact and the link, written as the owner with the sample tag on and the
          // company set (the current routes need tables the 310 schema does not have, so the rows are written directly, with the columns 310 had).
          const c0 = await world.pool.connect();
          try {
            await c0.query("begin");
            await c0.query("select set_config('rooftec_sample.add', 'on', true), set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [world.companyA, world.ownerA.userId]);
            const prop = (await c0.query("insert into property (company_id, address_line, city, state, postal_code, normalized_address, normalized_unit, location, location_source, location_label, area_id) values ($1, '409 Woodford St', 'Missoula', 'MT', '59801', '409 woodford st missoula', '', st_setsrid(st_makepoint(-113.9959, 46.8786), 4326)::geography, 'manual_pin', 'entered', $2) returning id", [world.companyA, areaId])).rows[0].id;
            const contact = (await c0.query("insert into contact (company_id, name) values ($1, 'Sam Sample') returning id", [world.companyA])).rows[0].id;
            legacyProject = (await c0.query("insert into project (company_id, property_id, work_type, idempotency_key, lead_source, lead_source_other, accountable_user_id, next_action, next_action_due) values ($1, $2, 'replacement', 'sample-missoula-job', 'other', 'Sample', $3, 'Sample: try every screen', '2026-12-30') returning id", [world.companyA, prop, world.ownerA.userId])).rows[0].id;
            await c0.query("insert into project_contact (company_id, project_id, contact_id, role, is_primary) values ($1, $2, $3, 'owner', true)", [world.companyA, legacyProject, contact]);
            await c0.query("commit");
          } catch (error) {
            await c0.query("rollback").catch(() => undefined);
            throw error;
          } finally {
            c0.release();
          }
          // The 310-era storm report: sample-tagged, no company (the column did not exist).
          const c = await world.pool.connect();
          try {
            await c.query("begin");
            await c.query("select set_config('rooftec_sample.add', 'on', true)");
            await c.query(
              `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary, office)
               values ('us-mt-missoula', 'spc_daily', 'sample:2026-07-14:legacy', 'hail', '2026-07-14T21:00:00Z', 1.25, 'in', st_setsrid(st_makepoint(-113.9959, 46.8786), 4326)::geography, true, 'MSO')`,
            );
            await c.query("commit");
          } catch (error) {
            await c.query("rollback").catch(() => undefined);
            throw error;
          } finally {
            c.release();
          }
          expect((await world.pool.query("select count(*)::int as n from project where sample")).rows[0].n).toBe(1);
          expect((await world.pool.query("select count(*)::int as n from storm_report where sample")).rows[0].n).toBe(1);
        },
      },
    });
    rt = await runtimeOn(w, { engineSettings: syntheticFull("upgrade"), ownerPool: w.pool });
  }, 240_000);
  afterAll(async () => {
    await rt?.close();
    await w?.close();
  });

  const countsOn = async (pool: pg.Pool) => {
    const out: Record<string, number> = {};
    const { rows } = await pool.query<{ t: string }>("select relname as t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('audit_event', 'spatial_ref_sys', 'schema_migrations') order by 1");
    for (const { t } of rows) out[t] = (await pool.query(`select count(*)::int as n from ${JSON.stringify(t)}`)).rows[0].n as number;
    return out;
  };

  it("applies every migration after 310 over the legacy sample", async () => {
    const versions = (await q("select version from schema_migrations order by version")).map((r) => r.version as string);
    expect(versions).toContain("310");
    expect(versions).toContain("311");
    expect(versions.at(-1)! >= "311").toBe(true);
    // Migration 311 deletes the company-less sample storm (nothing references it); the sample project is kept.
    expect((await q("select count(*)::int as n from storm_report where sample"))[0].n).toBe(0);
    expect((await q("select count(*)::int as n from project where sample and id = $1", [legacyProject]))[0].n).toBe(1);
  });

  it("reads present, Add refuses with the plain sentence and writes nothing, no second main job", async () => {
    const read = await api("GET", "/api/sample-job");
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body).toMatchObject({ present: true, legacy: true, addressTaken: false });
    const before = await counts();
    const auditBefore = await audits();
    const refused = await api("POST", "/api/sample-job");
    expect(refused.status, JSON.stringify(refused.body)).toBe(409);
    expect(refused.body.error).toBe("sample_legacy_job");
    expect(refused.body.message).toBe(LEGACY_SENTENCE);
    expect(differing(before, await counts())).toEqual([]);
    expect(await audits()).toBe(auditBefore);
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(1);
    expect((await q("select count(*)::int as n from building_index where sample"))[0].n).toBe(0);
  });

  it("Remove takes the Woodford job and leaves every table as before it was made (the audit trail one row longer)", async () => {
    const gone = await api("DELETE", "/api/sample-job");
    expect(gone.status, JSON.stringify(gone.body)).toBe(200);
    expect(gone.body.status).toBe("removed");
    expect(differing(baseline, await counts())).toEqual([]);
    expect(await audits()).toBe(baselineAudits + 1);
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(0);
    const read = await api("GET", "/api/sample-job");
    expect(read.body).toMatchObject({ present: false, legacy: false });
  });

  it("then Add builds Sample Court normally: twelve buildings, the main job at 107 Sample Ct, and the real job untouched", async () => {
    const added = await api("POST", "/api/sample-job");
    expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect(added.body.lots).toHaveLength(12);
    expect((await q("select count(*)::int as n from building_index where sample and sample_company_id = $1", [w.companyA]))[0].n).toBe(12);
    expect((await q("select count(*)::int as n from storm_report where sample and sample_company_id = $1", [w.companyA]))[0].n).toBe(1);
    expect((await q("select pr.address_line from project p join property pr on pr.id = p.property_id where p.sample and p.id = $1", [added.body.projectId]))[0].address_line).toBe("107 Sample Ct");
    expect((await q("select count(*)::int as n from project where sample"))[0].n).toBe(12);
    expect((await q("select count(*)::int as n from property where address_line = '409 Woodford St'"))[0].n).toBe(0);
    expect((await q("select count(*)::int as n from project p join property pr on pr.id = p.property_id where not p.sample and pr.address_line = '1 Real Rd'"))[0].n).toBe(1);
  }, 240_000);
});
