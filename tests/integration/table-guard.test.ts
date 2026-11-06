import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { freshDatabase, hasDatabase } from "./helpers";

/**
 * The CI table guard (T4, invariant 1): every table in the public schema is company-owned and protected,
 * unless it is on this list of global tables with a reason. A new table without company_id, forced row-level
 * security and a tenant policy fails this test.
 */
const GLOBAL_TABLES: Record<string, string> = {
  schema_migrations: "migration bookkeeping, read only by the migrator",
  auth_user: "global identity (Better Auth); a user can belong to more than one company",
  auth_session: "Better Auth sessions; the session names its company",
  auth_account: "Better Auth credentials",
  auth_verification: "Better Auth one-time tokens",
  spatial_ref_sys: "PostGIS reference data",
  backup_run: "installation-wide nightly backup runs (T9); written by the backup command, read by Owner/Admin",
};

describe.skipIf(!hasDatabase)("table guard", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  beforeAll(async () => {
    db = await freshDatabase();
  });
  afterAll(async () => db?.drop());

  it("every company table has company_id, forced row-level security and a tenant policy", async () => {
    const { rows } = await db.pool.query<{
      table: string;
      has_company_id: boolean;
      company_id_not_null: boolean;
      rls: boolean;
      forced: boolean;
      policies: number;
    }>(`
      select c.relname as table,
             exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped) as has_company_id,
             exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'company_id' and a.attnotnull) as company_id_not_null,
             c.relrowsecurity as rls,
             c.relforcerowsecurity as forced,
             (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')
      order by c.relname`);
    const problems: string[] = [];
    for (const t of rows) {
      if (t.table in GLOBAL_TABLES) continue;
      const tenantKey = t.table === "company" ? true : t.has_company_id && t.company_id_not_null;
      if (!tenantKey) problems.push(`${t.table}: no NOT NULL company_id`);
      if (!t.rls) problems.push(`${t.table}: row-level security is off`);
      if (!t.forced) problems.push(`${t.table}: row-level security is not forced`);
      if (t.policies < 1) problems.push(`${t.table}: no policy`);
    }
    expect(problems).toEqual([]);
    expect(rows.map((r) => r.table)).toEqual(expect.arrayContaining(["company", "membership", "audit_event", "source_definition", "source_record", "evidence"]));
  });

  it("every foreign key between company tables includes company_id (invariant 8)", async () => {
    const { rows } = await db.pool.query<{ name: string; child: string; parent: string; cols: string[] }>(`
      select con.conname as name, ch.relname as child, pa.relname as parent,
             array(select a.attname::text from unnest(con.conkey) k join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k) as cols
      from pg_constraint con
      join pg_class ch on ch.oid = con.conrelid
      join pg_class pa on pa.oid = con.confrelid
      join pg_namespace n on n.oid = ch.relnamespace
      where con.contype = 'f' and n.nspname = 'public'`);
    const { rows: owned } = await db.pool.query<{ table: string }>(`
      select c.relname as table from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
        and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped)`);
    const companyTables = new Set(owned.map((r) => r.table));
    expect(companyTables.size).toBeGreaterThanOrEqual(15);
    const bad = rows.filter((r) => companyTables.has(r.child) && companyTables.has(r.parent) && !r.cols.includes("company_id"));
    expect(bad.map((r) => `${r.child} -> ${r.parent} (${r.name})`)).toEqual([]);
    expect(rows.find((r) => r.child === "source_record" && r.parent === "source_definition")?.cols).toEqual(["company_id", "source_definition_id"]);
    expect(rows.find((r) => r.child === "project" && r.parent === "property")?.cols).toEqual(["company_id", "property_id"]);
  });

  it("the runtime role cannot touch authentication tables or migration bookkeeping", async () => {
    const { rows } = await db.pool.query<{ table: string; privilege: string }>(`
      select table_name as table, privilege_type as privilege from information_schema.role_table_grants
      where grantee = 'rooftec_app' and table_name in ('auth_user', 'auth_session', 'auth_account', 'auth_verification', 'schema_migrations')`);
    expect(rows).toEqual([]);
  });

  it("the runtime role may only read and add audit and evidence rows", async () => {
    const { rows } = await db.pool.query<{ table: string; privilege: string }>(`
      select table_name as table, privilege_type as privilege from information_schema.role_table_grants
      where grantee = 'rooftec_app' and table_name in ('audit_event', 'evidence') order by 1, 2`);
    expect(rows.map((r) => `${r.table}:${r.privilege}`)).toEqual(["audit_event:INSERT", "audit_event:SELECT", "evidence:INSERT", "evidence:SELECT"]);
  });
});
