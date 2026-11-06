import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type pg from "pg";

/**
 * Ordered SQL migrations from db/migrations (T4). Each file runs in its own transaction and is recorded in
 * schema_migrations with its SHA-256. An applied file that has changed, or a database that has a migration
 * this build lacks, stops the run: the fix is a new migration, never an edit.
 */

export interface Migration {
  version: string;
  name: string;
  sql: string;
  checksum: string;
}

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

/** One migrator at a time: a session-level advisory lock on a fixed key. */
const LOCK_KEY = 7_261_204;

export const DEFAULT_MIGRATIONS_DIR = join(process.cwd(), "db", "migrations");

export function listMigrations(dir: string = DEFAULT_MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((f) => /^\d{3}_[a-z0-9_]+\.sql$/.test(f))
    .sort()
    .map((name) => {
      const sql = readFileSync(join(dir, name), "utf8");
      return { version: name.slice(0, 3), name, sql, checksum: createHash("sha256").update(sql).digest("hex") };
    });
}

export async function migrate(pool: pg.Pool, dir: string = DEFAULT_MIGRATIONS_DIR): Promise<MigrationResult> {
  const files = listMigrations(dir);
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(`create table if not exists schema_migrations (
      version text primary key,
      name text not null,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`);
    const { rows } = await client.query<{ version: string; name: string; checksum: string }>(
      "select version, name, checksum from schema_migrations order by version",
    );
    const done = new Map(rows.map((r) => [r.version, r]));
    for (const version of done.keys()) {
      if (!files.some((f) => f.version === version)) {
        throw new Error(`The database has migration ${version}, which this build does not include.`);
      }
    }
    const result: MigrationResult = { applied: [], skipped: [] };
    for (const file of files) {
      const prior = done.get(file.version);
      if (prior) {
        if (prior.checksum !== file.checksum || prior.name !== file.name) {
          throw new Error(`Migration ${file.name} changed after it was applied. Add a new migration instead.`);
        }
        result.skipped.push(file.name);
        continue;
      }
      await client.query("begin");
      try {
        await client.query(file.sql);
        await client.query("insert into schema_migrations (version, name, checksum) values ($1, $2, $3)", [
          file.version,
          file.name,
          file.checksum,
        ]);
        await client.query("commit");
        result.applied.push(file.name);
      } catch (error) {
        await client.query("rollback");
        throw new Error(`Migration ${file.name} failed: ${(error as Error).message}`, { cause: error });
      }
    }
    return result;
  } finally {
    await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => undefined);
    client.release();
  }
}
