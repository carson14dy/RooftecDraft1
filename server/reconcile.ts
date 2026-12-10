import type pg from "pg";

/**
 * Reconciles a restored database against its source (T9, backup-restore.md "Restore drill", FX13):
 *   * every table: the same row count and the same content hash (an order-free hash of each row's text);
 *   * the same foreign keys, all validated (relationships);
 *   * row-level security still enabled, forced and with its policies;
 *   * tenant access afterward: as rooftec_app, each company sees exactly its own rows, and an unknown
 *     company sees none.
 *
 * The source side is a set of facts. They come from the live database (reconcile, the P01 check), or from the
 * nightly backup, taken inside the very snapshot that pg_dump saved (backup-snapshot), so a restore drill
 * compares the restore with exactly what was backed up, whatever changed on the live server since.
 * Read-only on both sides.
 */

export interface TableCheck {
  table: string;
  sourceRows: number;
  restoredRows: number;
  sameContent: boolean;
}

export interface ReconcileReport {
  ok: boolean;
  tables: TableCheck[];
  foreignKeys: { source: number; restored: number; missing: string[]; notValidated: string[] };
  rowLevelSecurity: { missing: string[] };
  tenantAccess: Array<{ companyId: string; table: string; expected: number; seen: number }>;
  problems: string[];
}

/** What a database holds, in a form that can be written beside a backup and compared later. */
export interface DatabaseFacts {
  format: "rooftec-database-facts/1";
  takenAt: string;
  tables: Record<string, { rows: number; hash: string }>;
  /** Foreign key name (table.constraint) to whether it is validated. */
  foreignKeys: Record<string, boolean>;
  /** Table to "rls/forced/policies", for tables with row-level security enabled. */
  rowLevelSecurity: Record<string, string>;
  /** The tables a tenant reaches: company and every table with company_id. */
  companyTables: string[];
  /** Company id to its row count in each company table. */
  tenantRows: Record<string, Record<string, number>>;
}

// PostGIS reference data: installed by the extension, identical on both sides and large.
const SKIP = new Set(["spatial_ref_sys"]);
const STRANGER = "00000000-0000-4000-8000-000000000000";

type Db = pg.PoolClient;

async function tables(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ t: string }>(
    "select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1",
  );
  return rows.map((r) => r.t).filter((t) => !SKIP.has(t));
}

async function fingerprint(db: Db, table: string): Promise<{ rows: number; hash: string }> {
  const { rows } = await db.query<{ n: string; h: string }>(
    `select count(*) as n, md5(coalesce(string_agg(h, '' order by h), '')) as h from (select md5(t::text) as h from "${table}" t) s`,
  );
  return { rows: Number(rows[0]!.n), hash: rows[0]!.h };
}

async function foreignKeys(db: Db): Promise<Record<string, boolean>> {
  const { rows } = await db.query<{ name: string; validated: boolean }>(
    `select ch.relname || '.' || con.conname as name, con.convalidated as validated
     from pg_constraint con join pg_class ch on ch.oid = con.conrelid join pg_namespace n on n.oid = ch.relnamespace
     where con.contype = 'f' and n.nspname = 'public'`,
  );
  return Object.fromEntries(rows.map((r) => [r.name, r.validated]));
}

async function protectedTables(db: Db): Promise<Record<string, string>> {
  const { rows } = await db.query<{ t: string; rls: boolean; forced: boolean; policies: number }>(
    `select c.relname as t, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
            (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
     from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`,
  );
  return Object.fromEntries(rows.map((r) => [r.t, `${r.rls}/${r.forced}/${r.policies}`]));
}

async function companyTables(db: Db): Promise<string[]> {
  const { rows } = await db.query<{ t: string }>(
    `select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r'
       and exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'company_id' and not x.attisdropped)
     order by 1`,
  );
  return ["company", ...rows.map((r) => r.t)];
}

/**
 * The facts of a database, read through `db` as it stands (inside a snapshot when the caller opened one).
 * Needs a role that sees every company's rows: the migration owner, as the backup and the CLI use.
 */
export async function describeDatabase(db: Db): Promise<DatabaseFacts> {
  await db.query("set timezone = 'UTC'");
  const facts: DatabaseFacts = {
    format: "rooftec-database-facts/1",
    takenAt: (await db.query<{ now: Date }>("select now() as now")).rows[0]!.now.toISOString(),
    tables: {},
    foreignKeys: await foreignKeys(db),
    rowLevelSecurity: {},
    companyTables: await companyTables(db),
    tenantRows: {},
  };
  for (const t of await tables(db)) facts.tables[t] = await fingerprint(db, t);
  for (const [t, v] of Object.entries(await protectedTables(db))) if (v.startsWith("true")) facts.rowLevelSecurity[t] = v;
  const owned = facts.companyTables;
  const { rows: companies } = await db.query<{ id: string }>("select id from company order by id");
  for (const { id } of companies) {
    facts.tenantRows[id] = {};
    for (const t of owned) {
      const key = t === "company" ? "id" : "company_id";
      facts.tenantRows[id]![t] = Number((await db.query(`select count(*) as n from "${t}" where ${key} = $1`, [id])).rows[0].n);
    }
  }
  return facts;
}

/** Compares a restored database with the facts of its source. */
export async function compareFacts(facts: DatabaseFacts, restored: pg.Pool): Promise<ReconcileReport> {
  const b = await restored.connect();
  const problems: string[] = [];
  try {
    await b.query("set timezone = 'UTC'");
    const restoredTables = new Set(await tables(b));
    const checks: TableCheck[] = [];
    for (const [t, x] of Object.entries(facts.tables)) {
      if (!restoredTables.has(t)) {
        problems.push(`table ${t} is missing from the restore`);
        continue;
      }
      const y = await fingerprint(b, t);
      const check = { table: t, sourceRows: x.rows, restoredRows: y.rows, sameContent: x.hash === y.hash };
      checks.push(check);
      if (x.rows !== y.rows) problems.push(`${t}: ${x.rows} rows in the source, ${y.rows} restored`);
      else if (!check.sameContent) problems.push(`${t}: the same count but different content`);
    }

    const fb = await foreignKeys(b);
    const missingFk = Object.keys(facts.foreignKeys).filter((k) => !(k in fb));
    const notValidated = Object.entries(fb).filter(([, v]) => !v).map(([k]) => k);
    for (const k of missingFk) problems.push(`foreign key ${k} is missing from the restore`);
    for (const k of notValidated) problems.push(`foreign key ${k} is not validated in the restore`);

    const pb = await protectedTables(b);
    const missingRls = Object.entries(facts.rowLevelSecurity).filter(([t, v]) => pb[t] !== v).map(([t]) => t);
    for (const t of missingRls) problems.push(`row-level security on ${t} differs in the restore`);

    // Tenant access afterward: each company sees exactly its rows; a stranger sees none.
    const tenantAccess: ReconcileReport["tenantAccess"] = [];
    const owned = facts.companyTables;
    for (const companyId of [...Object.keys(facts.tenantRows), STRANGER]) {
      await b.query("begin");
      try {
        await b.query("set local role rooftec_app");
        await b.query("select set_config('app.company_id', $1, true)", [companyId]);
        // A view that answers only to a member (migration 140: studio_import_estimate_visible, cost.read) is counted as the company's own
        // active Owner/Admin; a company with none counts nothing there, and the check reports it.
        const owner = (await b.query<{ user_id: string }>("select user_id from membership where role = 'owner_admin' and revoked_at is null order by created_at, user_id limit 1")).rows[0];
        if (owner) await b.query("select set_config('app.user_id', $1, true)", [owner.user_id]);
        // A table the runtime role may not read (migration 055: custom_rate and standing_price) is counted through its role-limited view.
        const viewOnly = new Set((await b.query<{ t: string }>("select c.relname as t from pg_class c where c.relname = any ($1) and c.relkind = 'r' and not has_any_column_privilege('rooftec_app', c.oid, 'select')", [owned])).rows.map((r) => r.t));
        for (const t of owned) {
          const expected = companyId === STRANGER ? 0 : (facts.tenantRows[companyId]![t] ?? 0);
          const seen = Number((await b.query(`select count(*) as n from "${viewOnly.has(t) ? `${t}_visible` : t}"`)).rows[0].n);
          tenantAccess.push({ companyId, table: t, expected, seen });
          if (expected !== seen) problems.push(`tenant ${companyId} sees ${seen} rows of ${t} in the restore, expected ${expected}`);
        }
      } finally {
        await b.query("rollback");
      }
    }

    return {
      ok: problems.length === 0,
      tables: checks,
      foreignKeys: { source: Object.keys(facts.foreignKeys).length, restored: Object.keys(fb).length, missing: missingFk, notValidated },
      rowLevelSecurity: { missing: missingRls },
      tenantAccess,
      problems,
    };
  } finally {
    b.release();
  }
}

/** Reconciles a restored database against its live source, as it stands now (the P01 check). */
export async function reconcile(source: pg.Pool, restored: pg.Pool): Promise<ReconcileReport> {
  const a = await source.connect();
  let facts: DatabaseFacts;
  try {
    facts = await describeDatabase(a);
  } finally {
    a.release();
  }
  return compareFacts(facts, restored);
}
