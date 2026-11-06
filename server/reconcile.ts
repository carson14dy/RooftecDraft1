import type pg from "pg";

/**
 * Reconciles a restored database against its source (T9, backup-restore.md "Restore drill", FX13):
 *   * every table: the same row count and the same content hash (an order-free hash of each row's text);
 *   * the same foreign keys, all validated (relationships);
 *   * row-level security still enabled, forced and with its policies;
 *   * tenant access afterward: as rooftec_app, each company sees exactly its own rows, and an unknown
 *     company sees none.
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

// PostGIS reference data: installed by the extension, identical on both sides and large.
const SKIP = new Set(["spatial_ref_sys"]);

async function tables(db: pg.PoolClient): Promise<string[]> {
  const { rows } = await db.query<{ t: string }>(
    "select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1",
  );
  return rows.map((r) => r.t).filter((t) => !SKIP.has(t));
}

async function fingerprint(db: pg.PoolClient, table: string): Promise<{ rows: number; hash: string }> {
  const { rows } = await db.query<{ n: string; h: string }>(
    `select count(*) as n, md5(coalesce(string_agg(h, '' order by h), '')) as h from (select md5(t::text) as h from "${table}" t) s`,
  );
  return { rows: Number(rows[0]!.n), hash: rows[0]!.h };
}

async function foreignKeys(db: pg.PoolClient): Promise<Map<string, boolean>> {
  const { rows } = await db.query<{ name: string; validated: boolean }>(
    `select ch.relname || '.' || con.conname as name, con.convalidated as validated
     from pg_constraint con join pg_class ch on ch.oid = con.conrelid join pg_namespace n on n.oid = ch.relnamespace
     where con.contype = 'f' and n.nspname = 'public'`,
  );
  return new Map(rows.map((r) => [r.name, r.validated]));
}

async function protectedTables(db: pg.PoolClient): Promise<Map<string, string>> {
  const { rows } = await db.query<{ t: string; rls: boolean; forced: boolean; policies: number }>(
    `select c.relname as t, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
            (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
     from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r'`,
  );
  return new Map(rows.map((r) => [r.t, `${r.rls}/${r.forced}/${r.policies}`]));
}

export async function reconcile(source: pg.Pool, restored: pg.Pool): Promise<ReconcileReport> {
  const a = await source.connect();
  const b = await restored.connect();
  const problems: string[] = [];
  try {
    for (const c of [a, b]) await c.query("set timezone = 'UTC'");
    const sourceTables = await tables(a);
    const restoredTables = new Set(await tables(b));
    const checks: TableCheck[] = [];
    for (const t of sourceTables) {
      if (!restoredTables.has(t)) {
        problems.push(`table ${t} is missing from the restore`);
        continue;
      }
      const [x, y] = [await fingerprint(a, t), await fingerprint(b, t)];
      const check = { table: t, sourceRows: x.rows, restoredRows: y.rows, sameContent: x.hash === y.hash };
      checks.push(check);
      if (x.rows !== y.rows) problems.push(`${t}: ${x.rows} rows in the source, ${y.rows} restored`);
      else if (!check.sameContent) problems.push(`${t}: the same count but different content`);
    }

    const [fa, fb] = [await foreignKeys(a), await foreignKeys(b)];
    const missingFk = [...fa.keys()].filter((k) => !fb.has(k));
    const notValidated = [...fb.entries()].filter(([, v]) => !v).map(([k]) => k);
    for (const k of missingFk) problems.push(`foreign key ${k} is missing from the restore`);
    for (const k of notValidated) problems.push(`foreign key ${k} is not validated in the restore`);

    const [pa, pb] = [await protectedTables(a), await protectedTables(b)];
    const missingRls = [...pa.entries()].filter(([t, v]) => v.startsWith("true") && pb.get(t) !== v).map(([t]) => t);
    for (const t of missingRls) problems.push(`row-level security on ${t} differs in the restore`);

    // Tenant access afterward: each company sees exactly its rows; a stranger sees none.
    const tenantAccess: ReconcileReport["tenantAccess"] = [];
    const { rows: owned } = await a.query<{ t: string }>(
      `select c.relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r'
         and exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attname = 'company_id' and not x.attisdropped)
       order by 1`,
    );
    const companyTables = ["company", ...owned.map((r) => r.t)];
    const { rows: companies } = await a.query<{ id: string }>("select id from company order by id");
    const stranger = "00000000-0000-4000-8000-000000000000";
    for (const companyId of [...companies.map((c) => c.id), stranger]) {
      await b.query("begin");
      try {
        await b.query("set local role rooftec_app");
        await b.query("select set_config('app.company_id', $1, true)", [companyId]);
        for (const t of companyTables) {
          const key = t === "company" ? "id" : "company_id";
          const expected = companyId === stranger ? 0 : Number((await a.query(`select count(*) as n from "${t}" where ${key} = $1`, [companyId])).rows[0].n);
          const seen = Number((await b.query(`select count(*) as n from "${t}"`)).rows[0].n);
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
      foreignKeys: { source: fa.size, restored: fb.size, missing: missingFk, notValidated },
      rowLevelSecurity: { missing: missingRls },
      tenantAccess,
      problems,
    };
  } finally {
    a.release();
    b.release();
  }
}
