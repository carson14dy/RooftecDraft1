import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { DEFAULT_MIGRATIONS_DIR, migrate } from "../../server/migrate";
import { createDatabase, endPool, freshDatabase, hasDatabase } from "./helpers";

// A60a (migrations 180 and 181): service areas, the area tag on every area-scoped table, the backfill, and the project pin.

const TAGGED = [
  "property", "project", "photo", "job_document", "job_model_file", "studio_import", "watched_address", "territory", "canvass_event",
  "city_refresh_run", "city_tag_change", "city_export_upload", "city_permit_export", "storm_day_notice_sent",
];

describe.skipIf(!hasDatabase)("A60a: areas", () => {
  describe("the backfill (migration 181 over a database at 171)", () => {
    it("tags every existing row with Sioux Falls, pins existing projects to SD, and leaves audit and revision alone", async () => {
      const db = await createDatabase();
      const pool = new pg.Pool({ connectionString: db.url, max: 2 });
      const upTo171 = mkdtempSync(join(tmpdir(), "rooftec-mig-171-"));
      try {
        for (const f of readdirSync(DEFAULT_MIGRATIONS_DIR).filter((f) => f < "180")) cpSync(join(DEFAULT_MIGRATIONS_DIR, f), join(upTo171, f));
        await migrate(pool, upTo171);
        const one = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0]!.id as string;
        const company = await one("insert into company (name) values ('Synthetic Area Co') returning id");
        const other = await one("insert into company (name) values ('Synthetic Other Co') returning id");
        const user = "synthetic-user-1";
        await pool.query(`insert into auth_user ("id", "name", "email", "emailVerified") values ($1, 'Synthetic', 'syn@area.test', true)`, [user]);
        const property = await one("insert into property (company_id, normalized_address) values ($1, '1 synthetic st') returning id", [company]);
        const project = await one(
          `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, accountable_user_id, next_action, next_action_due)
           values ($1, $2, 'repair', 'syn-key-0001', 'phone_call', $3, 'x', current_date) returning id`,
          [company, property, user],
        );
        await pool.query(
          `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256)
           values (gen_random_uuid(), $1, $2, 'before_work', $3, now(), 'image/jpeg', 10, repeat('a', 64))`,
          [company, project, user],
        );
        await pool.query("insert into watched_address (company_id, property_id) values ($1, $2)", [company, property]);
        await pool.query("insert into storm_day_notice_sent (company_id, storm_day, watched_count) values ($1, '2026-06-01', 1)", [company]);
        await pool.query("insert into city_refresh_run (company_id, layer, started_by) values ($1, 'permits', $2)", [company, user]);
        await pool.query("alter table territory disable trigger user");
        await pool.query(
          `insert into territory (company_id, name, area, created_by) values ($1, 'T1', st_makeenvelope(-97.0, 43.5, -96.9, 43.6, 4326), $2)`,
          [company, user],
        );
        await pool.query("alter table territory enable trigger user");
        // A second company's property proves the tag follows the company.
        await pool.query("insert into property (company_id, normalized_address) values ($1, '2 synthetic st')", [other]);
        const before = Number((await pool.query("select count(*) as n from audit_event where table_name in ('property', 'project', 'photo')")).rows[0].n);

        await migrate(pool);

        for (const c of [company, other]) {
          const areas = (await pool.query("select name, state, time_zone, is_default, rule_set_key, data_region_key from area where company_id = $1 order by name", [c])).rows;
          expect(areas).toEqual([
            { name: "Missoula, MT", state: "MT", time_zone: "America/Denver", is_default: true, rule_set_key: null, data_region_key: "us-mt-missoula" },
            { name: "Sioux Falls, SD", state: "SD", time_zone: "America/Chicago", is_default: false, rule_set_key: "SD", data_region_key: "us-sd-sioux-falls" },
          ]);
        }
        const sf = await one("select id from area where company_id = $1 and name = 'Sioux Falls, SD'", [company]);
        for (const t of TAGGED) {
          const { rows } = await pool.query(`select count(*)::int as n, count(*) filter (where area_id is null)::int as nulls, count(*) filter (where area_id = $2)::int as sf from ${t} where company_id = $1`, [company, sf]);
          expect(rows[0].nulls, `${t} has untagged rows`).toBe(0);
          expect(rows[0].sf, t).toBe(rows[0].n);
        }
        for (const t of ["property", "project", "photo", "watched_address", "storm_day_notice_sent", "city_refresh_run", "territory"]) {
          expect(Number((await pool.query(`select count(*) as n from ${t} where company_id = $1`, [company])).rows[0].n), `${t} was seeded`).toBeGreaterThan(0);
        }
        const p = (await pool.query("select rule_set_key, revision, area_id from project where id = $1", [project])).rows[0];
        expect(p).toMatchObject({ rule_set_key: "SD", revision: 1, area_id: sf });
        expect((await pool.query("select revision from property where id = $1", [property])).rows[0].revision).toBe(1);
        const after = Number((await pool.query("select count(*) as n from audit_event where table_name in ('property', 'project', 'photo')")).rows[0].n);
        expect(after).toBe(before);
        const otherSf = await one("select id from area where company_id = $1 and name = 'Sioux Falls, SD'", [other]);
        expect((await pool.query("select area_id from property where company_id = $1", [other])).rows[0].area_id).toBe(otherSf);
      } finally {
        rmSync(upTo171, { recursive: true, force: true });
        await endPool(pool);
        await db.drop();
      }
    }, 120_000);
  });

  describe("on a migrated database", () => {
    let db: Awaited<ReturnType<typeof freshDatabase>>;
    let a: string;
    let b: string;
    const USER = "synthetic-user-2";
    const as = <T>(company: string, fn: (c: pg.PoolClient) => Promise<T>) => withTenant(db.pool, { companyId: company, userId: USER }, fn);
    const areaId = async (company: string, name: string) => (await db.pool.query("select id from area where company_id = $1 and name = $2", [company, name])).rows[0].id as string;
    const newCompany = async (name: string) => {
      const id = (await db.pool.query("insert into company (name) values ($1) returning id", [name])).rows[0].id as string;
      // The migration ran before this company existed: it has no areas until it is given two, as the first-run code will.
      await db.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key)
         values ($1, 'Sioux Falls, SD', 'SD', 'America/Chicago', -96.73, 43.545, 11.5, st_makeenvelope(-97.05, 43.35, -96.45, 43.75, 4326), false, 'SD'),
                ($1, 'Missoula, MT', 'MT', 'America/Denver', -113.994, 46.872, 11.5, st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), true, null)`,
        [id],
      );
      return id;
    };
    const makeProperty = (company: string, lon: number | null, lat: number | null, address: string) =>
      as(company, async (c) =>
        (await c.query(
          `insert into property (company_id, normalized_address, location, location_source, location_label) values ($1, $2, case when $3::float8 is null then null else st_setsrid(st_makepoint($3::float8, $4::float8), 4326)::geography end, case when $3::float8 is null then 'none' else 'manual_pin' end::location_source, case when $3::float8 is null then null else 'entered' end::location_label) returning id, area_id`,
          [company, address, lon, lat],
        )).rows[0] as { id: string; area_id: string | null },
      );
    const makeProject = (company: string, property: string, key: string, extra = "") =>
      as(company, async (c) =>
        (await c.query(
          `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, accountable_user_id, next_action, next_action_due ${extra ? ", " + extra.split("=")[0] : ""})
           values ($1, $2, 'repair', $3, 'phone_call', $4, 'x', current_date ${extra ? ", " + extra.split("=")[1] : ""}) returning id, area_id, rule_set_key`,
          [company, property, key, USER],
        )).rows[0] as { id: string; area_id: string | null; rule_set_key: string | null },
      );

    beforeAll(async () => {
      db = await freshDatabase();
      await db.pool.query(`insert into auth_user ("id", "name", "email", "emailVerified") values ($1, 'Synthetic', 'syn2@area.test', true)`, [USER]);
      a = await newCompany("Synthetic A");
      b = await newCompany("Synthetic B");
    }, 120_000);
    afterAll(async () => db?.drop());

    it("RLS: company B cannot read, change or delete company A's areas, or insert one for A", async () => {
      const seenByB = await as(b, async (c) => (await c.query("select company_id from area")).rows);
      expect(seenByB.length).toBe(2);
      expect(seenByB.every((r) => r.company_id === b)).toBe(true);
      const aSf = await areaId(a, "Sioux Falls, SD");
      expect(await as(b, async (c) => (await c.query("update area set name = 'Hijacked' where id = $1", [aSf])).rowCount)).toBe(0);
      expect(await as(b, async (c) => (await c.query("delete from area where id = $1", [aSf])).rowCount)).toBe(0);
      await expect(
        as(b, (c) =>
          c.query(`insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox) values ($1, 'Billings, MT', 'MT', 'America/Denver', -108.5, 45.78, 11, st_makeenvelope(-108.8, 45.6, -108.3, 45.9, 4326))`, [a]),
        ),
      ).rejects.toThrow(/row-level security/);
      expect((await db.pool.query("select name from area where id = $1", [aSf])).rows[0].name).toBe("Sioux Falls, SD");
    });

    it("an area needs a real IANA time zone, a two-letter state and a valid rule set key", async () => {
      const add = (tz: string, state = "MT", rule: string | null = null) =>
        as(a, (c) =>
          c.query(`insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, rule_set_key) values ($1, $2, $3, $4, -108.5, 45.78, 11, st_makeenvelope(-108.8, 45.6, -108.3, 45.9, 4326), $5)`, [a, `Z ${tz} ${state} ${rule}`, state, tz, rule]),
        );
      await expect(add("Mars/Olympus")).rejects.toThrow(/time_zone_unknown/);
      await expect(add("America/Denver", "Montana")).rejects.toThrow();
      await expect(add("America/Denver", "MT", "sd")).rejects.toThrow();
      await add("America/Denver", "MT", "MT");
    });

    it("one default area per company: a second default fails; unset-then-set in one transaction works", async () => {
      const sf = await areaId(a, "Sioux Falls, SD");
      await expect(as(a, (c) => c.query("update area set is_default = true where id = $1", [sf]))).rejects.toThrow(/area_one_default_idx|duplicate key/);
      await as(a, async (c) => {
        await c.query("update area set is_default = false where company_id = $1 and is_default", [a]);
        await c.query("update area set is_default = true where id = $1", [sf]);
      });
      const defaults = (await db.pool.query("select name from area where company_id = $1 and is_default", [a])).rows;
      expect(defaults).toEqual([{ name: "Sioux Falls, SD" }]);
      // Company B has its own default.
      expect((await db.pool.query("select name from area where company_id = $1 and is_default", [b])).rows).toEqual([{ name: "Missoula, MT" }]);
      // Put A back: Missoula is the default for the rest of the file.
      await as(a, async (c) => {
        await c.query("update area set is_default = false where company_id = $1 and is_default", [a]);
        await c.query("update area set is_default = true where company_id = $1 and name = 'Missoula, MT'", [a]);
      });
    });

    it("the project pin: area and rule set come from the property's area at create, never change, and survive a change of default", async () => {
      const sf = await areaId(a, "Sioux Falls, SD");
      const mt = await areaId(a, "Missoula, MT");
      const inSd = await makeProperty(a, -96.73, 43.545, "10 sd st");
      expect(inSd.area_id).toBe(sf);
      const project = await makeProject(a, inSd.id, "pin-key-0001");
      expect(project).toMatchObject({ area_id: sf, rule_set_key: "SD" });

      // Change the default to Sioux Falls and back: the project keeps its pin.
      await as(a, async (c) => {
        await c.query("update area set is_default = false where company_id = $1 and is_default", [a]);
        await c.query("update area set is_default = true where id = $1", [sf]);
      });
      const kept = (await db.pool.query("select area_id, rule_set_key from project where id = $1", [project.id])).rows[0];
      expect(kept).toEqual({ area_id: sf, rule_set_key: "SD" });
      await as(a, async (c) => {
        await c.query("update area set is_default = false where company_id = $1 and is_default", [a]);
        await c.query("update area set is_default = true where id = $1", [mt]);
      });
      // Even the area's own rule set changing does not move the pinned project.
      await as(a, (c) => c.query("update area set rule_set_key = 'MT' where id = $1", [sf]));
      expect((await db.pool.query("select rule_set_key from project where id = $1", [project.id])).rows[0].rule_set_key).toBe("SD");
      await as(a, (c) => c.query("update area set rule_set_key = 'SD' where id = $1", [sf]));

      await expect(as(a, (c) => c.query("update project set area_id = $1 where id = $2", [mt, project.id]))).rejects.toThrow(/area_pinned/);
      await expect(as(a, (c) => c.query("update project set rule_set_key = null where id = $1", [project.id]))).rejects.toThrow(/area_pinned/);
      await expect(as(a, (c) => c.query("update project set rule_set_key = 'MT' where id = $1", [project.id]))).rejects.toThrow(/area_pinned/);
      // An ordinary update still works and bumps the revision.
      await as(a, (c) => c.query("update project set next_action = 'call back' where id = $1", [project.id]));

      // A property in the Missoula box gets Missoula, whose rules are unknown.
      const inMt = await makeProperty(a, -113.994, 46.872, "20 mt st");
      expect(inMt.area_id).toBe(mt);
      const mtProject = await makeProject(a, inMt.id, "pin-key-0002");
      expect(mtProject).toMatchObject({ area_id: mt, rule_set_key: null });

      // Outside every box, and with no location and no state: unknown, never the default area (Missoula here). The project is pinned unknown too.
      const outside = await makeProperty(a, -100.0, 40.0, "30 far st");
      expect(outside.area_id).toBeNull();
      const outsideProject = await makeProject(a, outside.id, "pin-key-0003");
      expect(outsideProject).toMatchObject({ area_id: null, rule_set_key: null });
      const noPoint = await makeProperty(a, null, null, "40 nowhere st");
      expect(noPoint.area_id).toBeNull();

      // A passed rule set is ignored: it comes from the area.
      const passed = await makeProperty(a, -96.73, 43.545, "50 sd st");
      const forced = await makeProject(a, passed.id, "pin-key-0004", "rule_set_key='MT'");
      expect(forced).toMatchObject({ area_id: sf, rule_set_key: "SD" });
    });

    it("no fallback: a property with no point takes the one area of its state, else stays unknown, and a later location fills a null (never moves a tag)", async () => {
      const sf = await areaId(a, "Sioux Falls, SD");
      const mt = await areaId(a, "Missoula, MT");
      // Missoula is the default here. A property with no location whose state is SD is Sioux Falls, and its job runs SD rules.
      const insertWith = (company: string, address: string, state: string | null, lon: number | null = null, lat: number | null = null) =>
        as(company, async (c) =>
          (await c.query(
            `insert into property (company_id, normalized_address, state, location, location_source, location_label)
             values ($1, $2, $3, case when $4::float8 is null then null else st_setsrid(st_makepoint($4::float8, $5::float8), 4326)::geography end,
                     case when $4::float8 is null then 'none' else 'manual_pin' end::location_source, case when $4::float8 is null then null else 'entered' end::location_label)
             returning id, area_id`,
            [company, address, state, lon, lat],
          )).rows[0] as { id: string; area_id: string | null },
        );
      const sd = await insertWith(a, "70 state sd st", " sd ");
      expect(sd.area_id).toBe(sf);
      expect(await makeProject(a, sd.id, "pin-key-0006")).toMatchObject({ area_id: sf, rule_set_key: "SD" });
      // Company A also holds the extra Montana area the zone test added, so MT alone does not choose.
      expect((await insertWith(a, "71 state mt st", "MT")).area_id).toBeNull();
      // The point wins over the state: a pin in the Missoula box with state SD is Missoula.
      expect((await insertWith(a, "72 pin beats state st", "SD", -113.994, 46.872)).area_id).toBe(mt);
      // An unknown state (or none) stays unknown.
      const zz = await insertWith(a, "73 state zz st", "ZZ");
      expect(zz.area_id).toBeNull();
      expect(await makeProject(a, zz.id, "pin-key-0007")).toMatchObject({ area_id: null, rule_set_key: null });
      const none = await insertWith(a, "74 no state st", null);
      expect(none.area_id).toBeNull();

      // Two areas of one state: the state does not choose between them.
      const c = await newCompany("Synthetic C");
      await db.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key)
         values ($1, 'Rapid City, SD', 'SD', 'America/Denver', -103.2, 44.08, 11, st_makeenvelope(-103.5, 43.9, -103.0, 44.3, 4326), false, 'SD')`,
        [c],
      );
      expect((await insertWith(c, "75 two sd areas st", "SD")).area_id).toBeNull();
      expect((await insertWith(c, "75b one mt area st", "MT")).area_id).toBe(await areaId(c, "Missoula, MT"));
      expect((await insertWith(c, "76 rapid pin st", "SD", -103.2, 44.08)).area_id).toBe(await areaId(c, "Rapid City, SD"));

      // A later geocode gives the null property its area: from a pin inside the SD box, and (state added later) from the state alone.
      await as(a, (x) => x.query("update property set location = st_setsrid(st_makepoint(-96.73, 43.545), 4326)::geography, location_source = 'manual_pin', location_label = 'entered' where id = $1", [zz.id]));
      expect((await db.pool.query("select area_id from property where id = $1", [zz.id])).rows[0].area_id).toBe(sf);
      await as(a, (x) => x.query("update property set state = 'sd' where id = $1", [none.id]));
      expect((await db.pool.query("select area_id from property where id = $1", [none.id])).rows[0].area_id).toBe(sf);
      // An update that changes neither leaves a null alone; a tagged property never moves when its location or state changes.
      const stay = await insertWith(a, "77 stays null st", "ZZ");
      await as(a, (x) => x.query("update property set unit = '2' where id = $1", [stay.id]));
      expect((await db.pool.query("select area_id from property where id = $1", [stay.id])).rows[0].area_id).toBeNull();
      await as(a, (x) => x.query("update property set state = 'MT', location = st_setsrid(st_makepoint(-113.994, 46.872), 4326)::geography, location_source = 'manual_pin', location_label = 'entered' where id = $1", [zz.id]));
      expect((await db.pool.query("select area_id from property where id = $1", [zz.id])).rows[0].area_id).toBe(sf);
    });

    it("the records of a project take its area; a property tag cannot cross companies; an area with rows cannot be deleted", async () => {
      const sf = await areaId(a, "Sioux Falls, SD");
      const p = await makeProperty(a, -96.73, 43.545, "60 sd st");
      const project = await makeProject(a, p.id, "pin-key-0005");
      const photo = await as(a, async (c) =>
        (await c.query(
          `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256)
           values (gen_random_uuid(), $1, $2, 'before_work', $3, now(), 'image/jpeg', 10, repeat('b', 64)) returning area_id`,
          [a, project.id, USER],
        )).rows[0],
      );
      expect(photo.area_id).toBe(sf);
      const watched = await as(a, async (c) => (await c.query("insert into watched_address (company_id, property_id) values ($1, $2) returning area_id", [a, p.id])).rows[0]);
      expect(watched.area_id).toBe(sf);
      const bSf = await areaId(b, "Sioux Falls, SD");
      await expect(as(a, (c) => c.query("insert into property (company_id, normalized_address, area_id) values ($1, 'cross', $2)", [a, bSf]))).rejects.toThrow(/foreign key|area_tag_fk/);
      await expect(as(a, (c) => c.query("delete from area where id = $1", [sf]))).rejects.toThrow(/foreign key|area_tag_fk/);
      // The City-store records have no fill: the writer passes the area, and none passed means unknown.
      const run = (await db.pool.query("insert into storm_day_notice_sent (company_id, storm_day, watched_count) values ($1, '2026-06-02', 1) returning area_id", [a])).rows[0];
      expect(run.area_id).toBeNull();
    });

    it("tags exist on every tagged table", async () => {
      const { rows } = await db.pool.query("select table_name from information_schema.columns where table_schema = 'public' and column_name = 'area_id' order by table_name");
      expect(rows.map((r) => r.table_name)).toEqual([...TAGGED].sort());
    });
  });
});
