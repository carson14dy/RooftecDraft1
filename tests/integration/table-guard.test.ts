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
  auth_sign_in_lock: "sign-in lockout counts and locks per hashed email or address (owner 9, migration 270); global, read and written only by sign-in and the Owner's clear",
  auth_two_factor: "Better Auth two-factor secrets and backup codes, encrypted (migration 131); opt-in per account, read only by sign-in",
  spatial_ref_sys: "PostGIS reference data",
  backup_run: "installation-wide nightly backup runs (T9); written by the backup command, read by Owner/Admin",
  restore_check: "installation-wide restore drill record (A50a, migration 081); written by the drill, read by Owner/Admin through backup.read",
  tenant_key: "the key the server signs each request's tenant context with (F12 review, migration 011); only the owner reads it",
  storm_report: "public NOAA storm reports, the same for every company (MX3, migration 021); written by the import, read-only to requests",
  storm_grid: "public NOAA MRMS radar hail estimates, the same for every company (MX3, migration 021); written by the import, read-only to requests",
  storm_source_check: "when each public storm source was last checked and what it held (MX3, migration 021); read-only to requests",
  building_index: "the shared building index from USA Structures, the same for every company (MX1, migration 022); written by the import, read-only to requests",
  city_permit: "the City's permit layer, copied whole, the same for every company (A15c, migration 051); written only by the Owner/Admin's refresh through city_store_permit_page, read only through the role-limited views",
  city_parcel: "the City's parcel layer with the owner on record, the same for every company (A15c, migration 051); written only through city_store_parcel_page, read only through the role-limited views",
  city_source: "when each City layer was last read completely and its \"data as of\" date (A15c, migration 051); written by the refresh, read through city_store_status (Owner/Admin)",
  canvass_result: "the door results and what each does (A42a-1, migration 152), the same for every company; written only by migrations, read-only to requests",
  data_region: "the public-data regions an area may name (A60a, migration 180), the same for every company; written only by migrations, read-only to requests",
  data_source: "the public-data sources per region and layer: line, credit, named fields, mailing (A60d, migration 220), the same for every company; written only by migrations, read-only to requests",
  building_source: "each building source's release, counts and credit (MX1, migration 022); read-only to requests",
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
      where grantee = 'rooftec_app' and table_name in ('auth_user', 'auth_session', 'auth_account', 'auth_verification', 'auth_two_factor', 'schema_migrations')`);
    expect(rows).toEqual([]);
  });

  // T12 review F12: the logins requests and sign-in use. rooftec_web holds nothing of its own; rooftec_auth holds the
  // four sign-in tables and one function, nothing else; and no SECURITY DEFINER function can be steered by a session's
  // temporary objects.
  it("rooftec_web holds no rights of its own, owns nothing, and is a member of rooftec_app only (inherit false, set true)", async () => {
    const q = async (sql: string) => (await db.pool.query(sql)).rows;
    expect(await q("select table_name from information_schema.role_table_grants where grantee = 'rooftec_web'")).toEqual([]);
    expect(await q("select table_name, column_name from information_schema.column_privileges where grantee = 'rooftec_web'")).toEqual([]);
    expect(await q("select routine_name from information_schema.routine_privileges where grantee = 'rooftec_web'")).toEqual([]);
    expect(await q("select relname from pg_class where relowner = 'rooftec_web'::regrole")).toEqual([]);
    expect(await q("select proname from pg_proc where proowner = 'rooftec_web'::regrole")).toEqual([]);
    expect(
      await q(`select r.rolname, m.inherit_option, m.set_option, m.admin_option from pg_auth_members m join pg_roles r on r.oid = m.roleid
                where m.member = 'rooftec_web'::regrole`),
    ).toEqual([{ rolname: "rooftec_app", inherit_option: false, set_option: true, admin_option: false }]);
    expect(await q("select rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication, rolinherit from pg_roles where rolname = 'rooftec_web'")).toEqual([
      { rolsuper: false, rolbypassrls: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolinherit: false },
    ]);
  });

  it("rooftec_auth may use exactly the six sign-in tables (the five Better Auth ones and the sign-in lock), and only it may run auth_first_company_id()", async () => {
    const { rows } = await db.pool.query<{ table: string; privilege: string }>(
      "select table_name as table, privilege_type as privilege from information_schema.role_table_grants where grantee = 'rooftec_auth' order by 1, 2",
    );
    expect(rows.map((r) => `${r.table}:${r.privilege}`)).toEqual(
      ["auth_account", "auth_session", "auth_sign_in_lock", "auth_two_factor", "auth_user", "auth_verification"].flatMap((t) => ["DELETE", "INSERT", "SELECT", "UPDATE"].map((p) => `${t}:${p}`)),
    );
    const { rows: columns } = await db.pool.query("select table_name from information_schema.column_privileges where grantee = 'rooftec_auth' and table_name not like 'auth\_%'");
    expect(columns).toEqual([]);
    const { rows: runners } = await db.pool.query<{ grantee: string }>(
      `select coalesce(r.rolname, 'PUBLIC') as grantee from pg_proc p, aclexplode(p.proacl) a left join pg_roles r on r.oid = a.grantee
        where p.oid = 'auth_first_company_id(text)'::regprocedure and a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner`,
    );
    expect(runners.map((r) => r.grantee)).toEqual(["rooftec_auth"]);
    const { rows: member } = await db.pool.query("select 1 from pg_auth_members where member = 'rooftec_auth'::regrole");
    expect(member).toEqual([]);
  });

  it("every SECURITY DEFINER function in public searches public, then pg_temp, and PUBLIC may not run it", async () => {
    const { rows } = await db.pool.query<{ fn: string; config: string[] | null; runners: string[] }>(
      `select p.oid::regprocedure::text as fn, p.proconfig as config,
              array(select coalesce(r.rolname, 'PUBLIC')::text from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                      left join pg_roles r on r.oid = a.grantee where a.privilege_type = 'EXECUTE' and a.grantee <> p.proowner order by 1) as runners
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef order by 1`,
    );
    expect(rows.map((r) => r.fn)).toEqual([
      "add_company(text)",
      "app_request_context()",
      "app_tenant_context()",
      "area_move_records(uuid,uuid)",
      "assign_area_region(text,text,numeric,numeric,geometry,text)",
      "auth_first_company_id(text)",
      "auth_has_ended_access(text)",
      "auth_owner_company_id(text)",
      "auth_owns_company(text,uuid)",
      "auth_sign_in_lock_audit(text,text,timestamp with time zone,integer)",
      "city_parcel_at(double precision,double precision)",
      "city_parcel_at(double precision,double precision,text)",
      "city_parcel_keys_at(double precision,double precision)",
      "city_same_parcel(double precision,double precision,double precision,double precision)",
      "city_store_parcel_page(uuid,jsonb,integer,boolean,date)",
      "city_store_permit_page(uuid,jsonb,integer,boolean,date)",
      "company_member_names()",
      "index_purge_project(uuid,text)",
      "my_companies()",
      "project_take_job_number()",
      "resolve_signed_link(text)",
      "sample_purge()",
      "schema_version()",
      "set_my_language(text)",
    ]);
    for (const r of rows) expect(r.config, r.fn).toEqual(["search_path=public, pg_temp"]);
    // escape-3: a new function's default is EXECUTE to PUBLIC, which every login inherits.
    expect(Object.fromEntries(rows.map((r) => [r.fn, r.runners]))).toEqual({
      "add_company(text)": ["rooftec_app"], // A13: an Owner/Admin adds a company; checked inside
      "index_purge_project(uuid,text)": ["rooftec_app"], // A47: delete for good; checks the company and that the job is deleted inside, and the foreign keys refuse the rest
      "my_companies()": ["rooftec_app"], // A13: the person's own live memberships, by app_user_id()
      "project_take_job_number()": [], // A17: a trigger function, not executable by any request role
      "city_parcel_at(double precision,double precision,text)": ["rooftec_app"], // A60e: the same, scoped to one data region
      "city_parcel_at(double precision,double precision)": ["rooftec_app"], // A41: the object ids of the stored parcels that cover a point, nothing else; the four office roles only (checked inside)
  "city_parcel_keys_at(double precision,double precision)": ["rooftec_app"], // A60d: the region and object id of the stored parcels that cover a point; the same four office roles (checked inside)
      "city_same_parcel(double precision,double precision,double precision,double precision)": ["rooftec_app"], // A15d: whether two points sit on one stored parcel; no owner or parcel row is returned, the four office roles only (checked inside)
      "city_store_parcel_page(uuid,jsonb,integer,boolean,date)": ["rooftec_app"], // A15c: a page of the Owner/Admin's own running refresh, checked inside
      "city_store_permit_page(uuid,jsonb,integer,boolean,date)": ["rooftec_app"], // A15c: the same, for permits
      "app_request_context()": ["rooftec_app"],
      "assign_area_region(text,text,numeric,numeric,geometry,text)": ["rooftec_app"], // A60e: the data region of a new area; an active Owner/Admin only (checked inside)
      "app_tenant_context()": ["rooftec_app"],
      "area_move_records(uuid,uuid)": ["rooftec_app"], // gates 3 A2 (363): moves an area's records to another of the company's areas before the area is deleted; an active Owner/Admin only (checked inside)
      "auth_first_company_id(text)": ["rooftec_auth"],
      "auth_has_ended_access(text)": ["rooftec_auth"], // A24: one boolean for one user id, asked only after a correct password
      "auth_owner_company_id(text)": ["rooftec_auth"], // owner-only mode: the one company the user owns
      "auth_owns_company(text,uuid)": ["rooftec_auth"], // owner-only mode: one boolean for the company switch
      "auth_sign_in_lock_audit(text,text,timestamp with time zone,integer)": ["rooftec_auth"], // owner 9: writes the one audit row of a lock start, which the sign-in login cannot write itself
      "company_member_names()": ["rooftec_app"],
      "resolve_signed_link(text)": ["rooftec_app"],
      "sample_purge()": ["rooftec_app"], // sample 2: deletes the company's sample records only; a signed-in member (checked inside)
      "schema_version()": ["rooftec_app"],
      "set_my_language(text)": ["rooftec_app"], // A39a: a member sets their own language, on their own live membership only
    });
    // T13: a link token's hash maps to its company, its id and its state, nothing more.
    const { rows: result } = await db.pool.query("select pg_get_function_result('resolve_signed_link(text)'::regprocedure) as r");
    expect(result[0].r).toBe("TABLE(company_id uuid, link_id uuid, link_state text)");
  });

  // F12 escape-6 (T13): a session's temporary schema is searched before public, so no request role may create a
  // temporary table, and every function pins its search path besides.
  it("PUBLIC, rooftec_app and rooftec_web may not create temporary tables here", async () => {
    const { rows } = await db.pool.query<{ r: string; t: boolean }>(
      "select r, has_database_privilege(r, current_database(), 'TEMPORARY') as t from unnest(array['public', 'rooftec_app', 'rooftec_web']) r",
    );
    expect(rows).toEqual([
      { r: "public", t: false },
      { r: "rooftec_app", t: false },
      { r: "rooftec_web", t: false },
    ]);
  });

  it("every plpgsql and sql function in public (PostGIS's apart) searches public, then pg_temp", async () => {
    const { rows } = await db.pool.query<{ fn: string; config: string[] | null }>(
      `select f.oid::regprocedure::text as fn, f.proconfig as config
         from pg_proc f join pg_namespace n on n.oid = f.pronamespace join pg_language l on l.oid = f.prolang
        where n.nspname = 'public' and l.lanname in ('plpgsql', 'sql')
          and not exists (select from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = f.oid and d.deptype = 'e')
        order by 1`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(123); // A13: four more functions (migration 035); measured on a fresh database: 123
    expect(rows.filter((r) => JSON.stringify(r.config) !== JSON.stringify(["search_path=public, pg_temp"])).map((r) => r.fn)).toEqual([]);
  });

  // T13 (the write half of F-D): a link session runs as rooftec_app with company-wide row-level security, so every table
  // it could write refuses it, except the three whose own guards check a link's rows.
  it("every row-level-security table but evidence, agreement_signature and audit_event refuses a link's writes", async () => {
    const { rows } = await db.pool.query<{ t: string; trigger: boolean }>(
      `select c.relname as t,
              exists (select 1 from pg_trigger g join pg_proc p on p.oid = g.tgfoid
                       where g.tgrelid = c.oid and g.tgname = 'refuse_link_writes' and p.proname = 'refuse_link_writes'
                         and g.tgenabled = 'O' and (g.tgtype & 1) = 0 and (g.tgtype & 2) = 2 and (g.tgtype & 28) = 28) as trigger
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity order by 1`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(72); // A13: the team table (migration 035); measured on a fresh database: 72
    const exempt = ["agreement_signature", "audit_event", "evidence"];
    expect(rows.filter((r) => !exempt.includes(r.t) && !r.trigger).map((r) => r.t)).toEqual([]);
    expect(rows.filter((r) => exempt.includes(r.t)).map((r) => `${r.t}:${r.trigger}`)).toEqual(exempt.map((t) => `${t}:false`));
  });

  // F12 review, escape-1: the key that signs each tenant context is the owner's alone, and every tenant policy reads the
  // (now signature-checking) company through a scalar subquery, once per statement.
  it("only the owner may read tenant_key, and every tenant policy reads app_company_id() once per statement", async () => {
    const { rows: acl } = await db.pool.query(
      `select distinct a.grantee = c.relowner as owner from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
        where c.oid = 'tenant_key'::regclass`,
    );
    expect(acl).toEqual([{ owner: true }]);
    expect((await db.pool.query("select count(*)::int as n from tenant_key")).rows[0].n).toBe(1);
    const { rows } = await db.pool.query<{ t: string; qual: string; chk: string }>(
      `select c.relname as t, pg_get_expr(p.polqual, p.polrelid) as qual, pg_get_expr(p.polwithcheck, p.polrelid) as chk
         from pg_policy p join pg_class c on c.oid = p.polrelid join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public'`,
    );
    expect(rows.length).toBeGreaterThanOrEqual(72); // A13: the team table (migration 035); measured on a fresh database: 72
    const shape = (col: string) => `(${col} = ( SELECT app_company_id() AS app_company_id))`;
    const bad = rows.filter((r) => {
      const col = r.t === "company" ? "id" : "company_id";
      return r.qual !== shape(col) || r.chk !== shape(col);
    });
    expect(bad.map((r) => `${r.t}: ${r.qual} / ${r.chk}`)).toEqual([]);
  });

  it("the runtime role may only read and add audit and evidence rows", async () => {
    const { rows } = await db.pool.query<{ table: string; privilege: string }>(`
      select table_name as table, privilege_type as privilege from information_schema.role_table_grants
      where grantee = 'rooftec_app' and table_name in ('audit_event', 'evidence') order by 1, 2`);
    expect(rows.map((r) => `${r.table}:${r.privilege}`)).toEqual(["audit_event:INSERT", "audit_event:SELECT", "evidence:INSERT", "evidence:SELECT"]);
  });
});
