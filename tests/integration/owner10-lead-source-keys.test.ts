import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { LEAD_SOURCES } from "@rooftec/domain";
import pg from "pg";
import { describe, expect, it } from "vitest";

import { DEFAULT_MIGRATIONS_DIR, migrate } from "../../server/migrate";
import { createDatabase, endPool, freshDatabase, hasDatabase } from "./helpers";

// Owner 10 (migration 280; docs/briefs/owner10-lead-source-keys.md): project.lead_source is a key of the company's own list.
// Carson, 2026-12-14: build with the recommended option; he may change it later. All data here is synthetic.

const BUILT_INS = Object.entries(LEAD_SOURCES).map(([key, label]) => ({ key, label }));

describe.skipIf(!hasDatabase)("owner 10: lead sources as keys", () => {
  it("migration 280 over a filled database: every project keeps its source, added sources hold their key, nothing else moves", async () => {
    const db = await createDatabase();
    const pool = new pg.Pool({ connectionString: db.url, max: 2 });
    const below = mkdtempSync(join(tmpdir(), "rooftec-mig-280-"));
    try {
      for (const f of readdirSync(DEFAULT_MIGRATIONS_DIR).filter((f) => f < "280")) cpSync(join(DEFAULT_MIGRATIONS_DIR, f), join(below, f));
      await migrate(pool, below);
      const one = async (sql: string, args: unknown[] = []) => (await pool.query(sql, args)).rows[0]!.id as string;
      const company = await one("insert into company (name) values ('Synthetic Source Co') returning id");
      const other = await one("insert into company (name) values ('Synthetic Other Co') returning id");
      const user = "synthetic-user-280";
      await pool.query(`insert into auth_user ("id", "name", "email", "emailVerified") values ($1, 'Synthetic', 'syn@source.test', true)`, [user]);
      // The Owner's stored changes before 280: a renamed built-in, a retired built-in and an added source (191's shape).
      await pool.query("insert into company_lead_source (company_id, key, label, created_by) values ($1, 'ad', 'Advertising', $2)", [company, user]);
      await pool.query("insert into company_lead_source (company_id, key, label, created_by, retired_at, retired_by) values ($1, 'yard_sign', 'Yard sign', $2, now(), $2)", [company, user]);
      await pool.query("insert into company_lead_source (company_id, key, label, created_by) values ($1, 'custom_00000000abcd', 'Home show', $2)", [company, user]);
      let n = 0;
      const project = async (co: string, source: string, otherName: string | null) => {
        n += 1;
        const property = await one("insert into property (company_id, normalized_address) values ($1, $2) returning id", [co, `${n} synthetic st`]);
        return one(
          `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, lead_source_other, accountable_user_id, next_action, next_action_due)
           values ($1, $2, 'repair', $3, $4, $5, $6, 'x', current_date) returning id`,
          [co, property, `syn-key-280-${n}`, source, otherName, user],
        );
      };
      const builtIn = await project(company, "phone_call", null);
      const renamed = await project(company, "ad", null);
      const retired = await project(company, "yard_sign", null);
      const freeText = await project(company, "other", "Church bulletin");
      const added = await project(company, "other", "Home show");
      await pool.query("insert into project_lead_source (company_id, project_id, source_key) values ($1, $2, 'custom_00000000abcd')", [company, added]);
      const otherCo = await project(other, "referral", null);
      const all = [builtIn, renamed, retired, freeText, added, otherCo];
      const snapshot = async () =>
        (await pool.query("select id, updated_at, revision, area_id, rule_set_key, lead_source_other from project where id = any($1) order by id", [all])).rows;
      const before = await snapshot();
      const audits = async () => Number((await pool.query("select count(*) as n from audit_event where table_name in ('project', 'project_lead_source')")).rows[0].n);
      const auditsBefore = await audits();
      const plsBefore = (await pool.query("select * from project_lead_source order by id")).rows;

      await migrate(pool);

      const key = async (id: string) => (await pool.query("select lead_source from project where id = $1", [id])).rows[0].lead_source as string;
      expect(await key(builtIn)).toBe("phone_call");
      expect(await key(renamed)).toBe("ad");
      expect(await key(retired)).toBe("yard_sign");
      expect(await key(freeText)).toBe("other");
      expect(await key(added)).toBe("custom_00000000abcd");
      expect(await key(otherCo)).toBe("referral");
      // No project row was updated: same updated_at, revision, area, rule set and names; no new audit rows on project; history kept.
      expect(await snapshot()).toEqual(before);
      expect(await audits()).toBe(auditsBefore);
      expect((await pool.query("select * from project_lead_source order by id")).rows).toEqual(plsBefore);
      expect((await pool.query("select format_type(atttypid, atttypmod) as t from pg_attribute where attrelid = 'project'::regclass and attname = 'lead_source'")).rows[0].t).toBe("text");

      // Every company holds the 13 built-ins; the Owner's renamed and retired rows are his, unchanged.
      for (const co of [company, other]) {
        const rows = (await pool.query("select key, label, built_in, retired_at is not null as retired, created_by from company_lead_source where company_id = $1 and built_in order by key", [co])).rows;
        expect(rows.map((r) => r.key).sort()).toEqual(BUILT_INS.map((b) => b.key).sort());
      }
      const mine = new Map((await pool.query("select key, label, retired_at is not null as retired, created_by from company_lead_source where company_id = $1", [company])).rows.map((r) => [r.key, r]));
      expect(mine.get("ad")).toMatchObject({ label: "Advertising", retired: false, created_by: user });
      expect(mine.get("yard_sign")).toMatchObject({ retired: true, created_by: user });
      expect(mine.get("custom_00000000abcd")).toMatchObject({ label: "Home show", created_by: user });
      for (const b of BUILT_INS.filter((b) => b.key !== "ad" && b.key !== "yard_sign")) expect(mine.get(b.key)).toMatchObject({ label: b.label, retired: false, created_by: null });
      // The seed rows are in the history.
      expect(Number((await pool.query("select count(*) as n from audit_event where table_name = 'company_lead_source' and company_id = $1 and action = 'insert'", [other])).rows[0].n)).toBe(13);
    } finally {
      rmSync(below, { recursive: true, force: true });
      await endPool(pool);
      await db.drop();
    }
  });

  it("a new company starts with the built-ins, a project's key must be in its own company's list, and Other still needs a name", async () => {
    const db = await freshDatabase();
    try {
      const one = async (sql: string, args: unknown[] = []) => (await db.pool.query(sql, args)).rows[0]!.id as string;
      const a = await one("insert into company (name) values ('Synthetic A') returning id");
      const b = await one("insert into company (name) values ('Synthetic B') returning id");
      const seeded = (await db.pool.query("select key, label, built_in, created_by, revision from company_lead_source where company_id = $1", [a])).rows;
      expect(seeded.map((r) => ({ key: r.key, label: r.label })).sort((x, y) => x.key.localeCompare(y.key))).toEqual([...BUILT_INS].sort((x, y) => x.key.localeCompare(y.key)));
      expect(seeded.every((r) => r.built_in && r.created_by === null && r.revision === 1)).toBe(true);
      const user = "synthetic-user-280b";
      await db.pool.query(`insert into auth_user ("id", "name", "email", "emailVerified") values ($1, 'Synthetic', 'syn2@source.test', true)`, [user]);
      await db.pool.query("insert into company_lead_source (company_id, key, label, created_by) values ($1, 'custom_0000000000b1', 'B only', $2)", [b, user]);
      // An added source needs a person; a seeded built-in does not.
      await expect(db.pool.query("insert into company_lead_source (company_id, key, label) values ($1, 'custom_0000000000a1', 'Nobody')", [a])).rejects.toMatchObject({ code: "23514" });
      let n = 0;
      const insert = async (co: string, source: string, otherName: string | null = null) => {
        n += 1;
        const property = await one("insert into property (company_id, normalized_address) values ($1, $2) returning id", [co, `${n} fk st`]);
        return db.pool.query(
          `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, lead_source_other, accountable_user_id, next_action, next_action_due)
           values ($1, $2, 'repair', $3, $4, $5, $6, 'x', current_date)`,
          [co, property, `syn-fk-${n}`, source, otherName, user],
        );
      };
      expect((await insert(a, "canvass")).rowCount).toBe(1);
      expect((await insert(b, "custom_0000000000b1")).rowCount).toBe(1);
      await expect(insert(a, "custom_0000000000b1")).rejects.toMatchObject({ code: "23503" }); // another company's source
      await expect(insert(a, "door_knock")).rejects.toMatchObject({ code: "23503" }); // not in any list
      await expect(insert(a, "other")).rejects.toMatchObject({ code: "23514" }); // Other still needs its name
      expect((await insert(a, "other", "Church bulletin")).rowCount).toBe(1);
    } finally {
      await db.drop();
    }
  });
});
