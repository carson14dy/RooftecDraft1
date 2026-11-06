import pg from "pg";

let pool: pg.Pool | null | undefined;

/** The shared connection pool, or null when DATABASE_URL is not set. */
export function getPool(): pg.Pool | null {
  if (pool !== undefined) return pool;
  const url = process.env.DATABASE_URL;
  pool = url ? new pg.Pool({ connectionString: url, max: 5 }) : null;
  return pool;
}

export interface Tenant {
  /** From the session's membership, never from the request (invariant 8). */
  companyId: string;
  userId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/**
 * Runs `fn` in one transaction as the company's tenant (invariant 8).
 * - SET LOCAL ROLE rooftec_app: row-level security applies, as the second layer behind authorize().
 * - The tenant and actor are transaction-local settings, so a pooled connection never carries the
 *   previous request's company.
 * - Audit rows written by triggers take their actor from app.user_id.
 */
export async function withTenant<T>(db: pg.Pool, tenant: Tenant, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  if (!isUuid(tenant.companyId)) throw new Error("withTenant needs a company id from the session's membership");
  if (!tenant.userId) throw new Error("withTenant needs the acting user's id");
  const client = await db.connect();
  try {
    await client.query("begin");
    await client.query("set local role rooftec_app");
    await client.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [
      tenant.companyId,
      tenant.userId,
    ]);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
