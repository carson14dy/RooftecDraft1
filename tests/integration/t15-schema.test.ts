import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_MIGRATIONS_DIR } from "../../server/migrate";
import { freshDatabase, hasDatabase } from "./helpers";

// A9, A10 and A11: the platform template on every table and function that migrations 025 to 031 add (the later T15 migrations add their own tables and functions to these lists when A12a lands). A check that finds a
// defect reports it here; the migration is not edited to satisfy the check, and the check is not weakened to pass.

/** The tables A9 (026), A10 (028, 029) and A11 (030, 031) add. */
const T15_TABLES = [
  "change_order", "change_order_return_file", "job_document", "crew_member", "crew_document", "material_day", "schedule_entry", "permit",
  "site_review", "work_order_version", "work_order_acceptance", "supplier", "material_order", "material_order_line",
  "material_event", "supplier_cost_event", "cost_entry", "readiness_signoff",
];
// Revisioned rows are updated in place under a revision counter and never deleted; every other table here is append-only.
const REVISIONED = ["crew_member", "supplier"];
const APPEND_ONLY = T15_TABLES.filter((t) => !REVISIONED.includes(t));
// The column update grants of rooftec_app, copied from 028 (crew_member) and 030 (supplier).
const UPDATE_GRANTS: Record<string, string[]> = {
  crew_member: ["display_name", "trades", "user_id", "pay_to", "payment_terms", "rate_override_cents", "form_1099", "active"],
  supplier: ["name", "kind", "store_ref", "phone", "email", "address_line", "note", "active"],
};

describe.skipIf(!hasDatabase)("T15: the platform template holds on every table and function of migrations 025 to 031", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  beforeAll(async () => {
    db = await freshDatabase();
  });
  afterAll(async () => db?.drop());

  it("every A9, A10 and A11 table: company_id not null, row-level security enabled and forced, and exactly one policy named tenant", async () => {
    const problems: string[] = [];
    for (const t of T15_TABLES) {
      const { rows } = await db.pool.query<{ nullable: string | null; rls: boolean; force: boolean; policies: string[] }>(
        `select (select c.is_nullable from information_schema.columns c
                  where c.table_schema = 'public' and c.table_name = r.relname and c.column_name = 'company_id') as nullable,
                r.relrowsecurity as rls, r.relforcerowsecurity as force,
                coalesce((select array_agg(p.polname::text order by p.polname::text) from pg_policy p where p.polrelid = r.oid), '{}') as policies
           from pg_class r join pg_namespace n on n.oid = r.relnamespace
          where n.nspname = 'public' and r.relname = $1`,
        [t],
      );
      const r = rows[0];
      if (!r) {
        problems.push(`${t}: table missing`);
        continue;
      }
      if (r.nullable !== "NO") problems.push(`${t}: company_id is not NOT NULL`);
      if (!r.rls) problems.push(`${t}: row-level security not enabled`);
      if (!r.force) problems.push(`${t}: row-level security not forced`);
      if (JSON.stringify(r.policies) !== '["tenant"]') problems.push(`${t}: policies ${JSON.stringify(r.policies)}`);
    }
    expect(problems).toEqual([]);
  });

  it("rooftec_app holds exactly INSERT and SELECT on each A9, A10 and A11 table, and UPDATE on exactly the listed columns of crew_member and supplier", async () => {
    const problems: string[] = [];
    const { rows: tableGrants } = await db.pool.query<{ table_name: string; privs: string[] }>(
      `select table_name::text as table_name, array_agg(privilege_type::text order by privilege_type::text) as privs
         from information_schema.role_table_grants
        where grantee = 'rooftec_app' and table_schema = 'public' and table_name = any($1)
        group by table_name`,
      [T15_TABLES],
    );
    const byTable = new Map(tableGrants.map((r) => [r.table_name, r.privs]));
    for (const t of T15_TABLES) {
      const got = JSON.stringify(byTable.get(t) ?? []);
      if (got !== '["INSERT","SELECT"]') problems.push(`${t}: table privileges ${got}`);
    }
    const { rows: columnGrants } = await db.pool.query<{ table_name: string; column_name: string }>(
      `select table_name::text as table_name, column_name::text as column_name
         from information_schema.column_privileges
        where grantee = 'rooftec_app' and table_schema = 'public' and table_name = any($1) and privilege_type = 'UPDATE'
        order by 1, 2`,
      [T15_TABLES],
    );
    const updatable: Record<string, string[]> = {};
    for (const r of columnGrants) (updatable[r.table_name] ??= []).push(r.column_name);
    for (const t of T15_TABLES) {
      const got = JSON.stringify([...(updatable[t] ?? [])].sort());
      const want = JSON.stringify([...(UPDATE_GRANTS[t] ?? [])].sort());
      if (got !== want) problems.push(`${t}: UPDATE columns ${got}, want ${want}`);
    }
    expect(problems).toEqual([]);
  });

  it("every A9, A10 and A11 table has its refuse, truncate and audit triggers and refuses update and delete", async () => {
    const problems: string[] = [];
    const { rows } = await db.pool.query<{ t: string; names: string[] }>(
      `select c.relname::text as t, array_agg(g.tgname::text order by g.tgname::text) as names
         from pg_trigger g join pg_class c on c.oid = g.tgrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and not g.tgisinternal and g.tgenabled = 'O' and c.relname = any($1)
        group by c.relname`,
      [T15_TABLES],
    );
    const enabled = new Map(rows.map((r) => [r.t, new Set(r.names)]));
    for (const t of T15_TABLES) {
      const names = enabled.get(t) ?? new Set<string>();
      const need = ["refuse_link_writes", `${t}_no_truncate`, `${t}_audit`];
      if (APPEND_ONLY.includes(t)) need.push(`${t}_append_only`);
      if (REVISIONED.includes(t)) need.push(`${t}_revision`, `${t}_no_delete`);
      for (const name of need) if (!names.has(name)) problems.push(`${t}: missing trigger ${name}`);
      if (REVISIONED.includes(t) && names.has(`${t}_append_only`)) problems.push(`${t}: revisioned table has ${t}_append_only`);
    }
    expect(problems).toEqual([]);
  });

  it("every A9, A10 and A11 table with an idempotency_key column has a unique key on (company_id, idempotency_key)", async () => {
    const { rows: withKey } = await db.pool.query<{ table_name: string }>(
      "select table_name::text as table_name from information_schema.columns where table_schema = 'public' and column_name = 'idempotency_key' and table_name = any($1)",
      [T15_TABLES],
    );
    expect(withKey.length).toBeGreaterThan(15);
    const { rows: unique } = await db.pool.query<{ t: string; cols: string[] }>(
      `select c.relname::text as t, array_agg(a.attname::text order by k.ord) as cols
         from pg_index i
         join pg_class c on c.oid = i.indrelid
         cross join lateral unnest(i.indkey::int2[]) with ordinality as k(attnum, ord)
         join pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
        where i.indisunique and i.indpred is null and c.relname = any($1)
        group by i.indexrelid, c.relname`,
      [T15_TABLES],
    );
    const problems = withKey
      .filter((r) => !unique.some((u) => u.t === r.table_name && JSON.stringify(u.cols) === '["company_id","idempotency_key"]'))
      .map((r) => `${r.table_name}: no unique (company_id, idempotency_key)`);
    expect(problems).toEqual([]);
  });

  it("every foreign key from an A9, A10 or A11 table to a table with company_id includes company_id", async () => {
    const { rows } = await db.pool.query<{ t: string; ref: string; name: string; local_has_company: boolean; ref_has_company: boolean }>(
      `select c.relname::text as t, rc.relname::text as ref, co.conname::text as name,
              exists (select 1 from pg_attribute a where a.attrelid = co.conrelid and a.attnum = any(co.conkey) and a.attname = 'company_id') as local_has_company,
              exists (select 1 from pg_attribute a where a.attrelid = co.confrelid and a.attname = 'company_id' and not a.attisdropped) as ref_has_company
         from pg_constraint co
         join pg_class c on c.oid = co.conrelid
         join pg_class rc on rc.oid = co.confrelid
         join pg_namespace n on n.oid = c.relnamespace
        where co.contype = 'f' and n.nspname = 'public' and c.relname = any($1)`,
      [T15_TABLES],
    );
    expect(rows.length).toBeGreaterThan(40);
    const problems = rows
      .filter((r) => r.ref_has_company && !r.local_has_company)
      .map((r) => `${r.t} -> ${r.ref} (${r.name}): foreign key without company_id`);
    expect(problems).toEqual([]);
  });

  it("every function the migrations 025 to 033 create or replace is pinned to a search path, not security definer, and not executable by PUBLIC", async () => {
    const files = readdirSync(DEFAULT_MIGRATIONS_DIR)
      .filter((f) => /^(02[5-9]|03[0-3])_.*\.sql$/.test(f))
      .sort();
    expect(files.length).toBe(9);
    const names = new Set<string>();
    for (const f of files) {
      for (const m of readFileSync(join(DEFAULT_MIGRATIONS_DIR, f), "utf8").matchAll(/create (?:or replace )?function ([a-z_0-9]+)\(/g)) {
        names.add(m[1]!);
      }
    }
    expect(names.size).toBeGreaterThan(20);
    const { rows } = await db.pool.query<{ name: string; config: string[] | null; secdef: boolean; public_exec: boolean }>(
      `select p.proname::text as name, p.proconfig as config, p.prosecdef as secdef,
              exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                       where a.grantee = 0 and a.privilege_type = 'EXECUTE') as public_exec
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = any($1)`,
      [[...names]],
    );
    const problems: string[] = [];
    const found = new Set(rows.map((r) => r.name));
    for (const name of names) if (!found.has(name)) problems.push(`${name}: no pg_proc row in public`);
    for (const r of rows) {
      if (JSON.stringify(r.config) !== '["search_path=public, pg_temp"]') problems.push(`${r.name}: proconfig ${JSON.stringify(r.config)}`);
      if (r.secdef) problems.push(`${r.name}: security definer`);
      if (r.public_exec) problems.push(`${r.name}: EXECUTE granted to PUBLIC`);
    }
    expect(problems).toEqual([]);
  });

  it("crew_member holds no tax identifier column, and permit holds no permit holder, owner, contractor or contact column", async () => {
    const { rows } = await db.pool.query<{ t: string; c: string }>(
      "select table_name::text as t, column_name::text as c from information_schema.columns where table_schema = 'public' and table_name = any($1)",
      [["crew_member", "permit"]],
    );
    expect(rows.filter((r) => r.t === "crew_member").length).toBeGreaterThan(10);
    expect(rows.filter((r) => r.t === "permit").length).toBeGreaterThan(15);
    const problems = [
      ...rows.filter((r) => r.t === "crew_member" && /tin|ssn|ein|tax/i.test(r.c)).map((r) => `crew_member.${r.c}: tax identifier`),
      ...rows.filter((r) => r.t === "permit" && /holder|owner|contractor|contact|phone|email/i.test(r.c)).map((r) => `permit.${r.c}: holder, owner or contact data`),
    ];
    expect(problems).toEqual([]);
  });

  it("the delivery purpose enum includes change_order, completion_certificate and warranty", async () => {
    const { rows } = await db.pool.query<{ label: string }>(
      "select e.enumlabel::text as label from pg_enum e join pg_type t on t.oid = e.enumtypid where t.typname = 'delivery_purpose'",
    );
    expect(rows.map((r) => r.label)).toEqual(expect.arrayContaining(["change_order", "completion_certificate", "warranty"]));
  });
});
