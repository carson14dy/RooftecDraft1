import pg from "pg";

let pool: pg.Pool | null | undefined;

/** The shared connection pool, or null when DATABASE_URL is not set. */
export function getPool(): pg.Pool | null {
  if (pool !== undefined) return pool;
  const url = process.env.DATABASE_URL;
  pool = url ? new pg.Pool({ connectionString: url, max: 5 }) : null;
  return pool;
}
