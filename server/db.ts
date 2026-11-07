import { createHmac } from "node:crypto";

import pg from "pg";

/**
 * Every database pool in the server comes from here (T12 review F12; tests/unit/no-trigger-bypass.test.ts checks).
 *
 * Two listeners keep a connection that PostgreSQL ends (a restart, an administrator's terminate, a network cut) from
 * crashing the process with an uncaught 'error' event:
 * - on the pool: pg-pool re-emits an idle client's error there. It has already removed that client, so the listener
 *   only absorbs the event; the client listener below logs it.
 * - on each client, added when it connects: pg-pool takes its own listener off a client while it is checked out, so a
 *   connection that ends mid-transaction (withTenant during blob or PDF work, the backup snapshot while pg_dump runs,
 *   the migrator holding its lock) would otherwise have none. That request fails and the pool drops the client.
 * The log line names the pool, never its URL. Errors while the pool itself is ending are expected and not logged.
 */
export function createPool(connectionString: string, options: { name: string; max: number }): pg.Pool {
  const pool = new pg.Pool({ connectionString, max: options.max, application_name: options.name });
  pool.on("error", () => {
    // Logged by the client's own listener below.
  });
  pool.on("connect", (client) => {
    client.on("error", (error: Error) => {
      if (!pool.ending) console.error(`database (${options.name}): a connection ended: ${error.message}`);
    });
  });
  return pool;
}

let ownerPool: pg.Pool | null | undefined;

/**
 * The database owner's pool (DATABASE_URL), or null when DATABASE_URL is not set. It runs migrations, pg-boss, the
 * CLI (bootstrap, backups, the restore checks) and the start-up step that sets the runtime logins' passwords. Request
 * and sign-in SQL never runs on it: those log in as rooftec_web and rooftec_auth (server/db-logins.ts).
 */
export function getOwnerPool(): pg.Pool | null {
  if (ownerPool !== undefined) return ownerPool;
  const url = process.env.DATABASE_URL;
  ownerPool = url ? createPool(url, { name: "rooftec-owner", max: 5 }) : null;
  return ownerPool;
}

export interface Tenant {
  /** From the session's membership, never from the request (invariant 8). */
  companyId: string;
  userId: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

/** The key withTenant signs each tenant context with, per pool (tenant_key, migration 011). */
const tenantKeys = new WeakMap<pg.Pool, Buffer>();

/**
 * Makes withTenant sign the tenant context on `pool` with `key`, the database's tenant_key (F12 review, escape-1).
 * openRuntimePools() does this for the request pool. A pool without a key sends no tag, which the database accepts only
 * on the owner's own sessions (tests at the database layer, the CLI).
 */
export function signTenantsOn(pool: pg.Pool, key: Buffer): void {
  tenantKeys.set(pool, key);
}

/**
 * The tag migration 011's app_tenant_context() checks: HMAC-SHA-256 over "company|pid|transaction start|user", the
 * company in lowercase, the pid of the backend and the transaction's start in microseconds since 1970 as PostgreSQL
 * reports them. It is good for one transaction on one connection only.
 */
export function tenantTag(key: Buffer, tenant: Tenant, transaction: { pid: string; at: string }): string {
  return createHmac("sha256", key)
    .update(`${tenant.companyId.toLowerCase()}|${transaction.pid}|${transaction.at}|${tenant.userId}`, "utf8")
    .digest("hex");
}

const TRANSACTION_SQL = "select pg_backend_pid()::text as pid, ((extract(epoch from transaction_timestamp()) * 1000000)::bigint)::text as at";

/**
 * Runs `fn` in one transaction as the company's tenant (invariant 8).
 * - The server passes the request pool, which logs in as rooftec_web: a login that owns nothing and may only become
 *   rooftec_app, so SQL that undoes the role switch below is left with less, never more (T12 review F12). Tests may
 *   still pass the owner's pool for checks at the database layer.
 * - SET LOCAL ROLE rooftec_app: row-level security applies, as the second layer behind authorize().
 * - The tenant and actor are transaction-local settings, so a pooled connection never carries the previous request's
 *   company. On the request pool they are signed (app.tenant_tag, F12 review escape-1): SQL on the connection can
 *   overwrite a setting, but the database then refuses it, so request SQL can never act as another member or company.
 * - Audit rows written by triggers take their actor from app_user_id(), the signed user.
 */
export async function withTenant<T>(db: pg.Pool, tenant: Tenant, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  if (!isUuid(tenant.companyId)) throw new Error("withTenant needs a company id from the session's membership");
  if (!tenant.userId) throw new Error("withTenant needs the acting user's id");
  const key = tenantKeys.get(db);
  const client = await db.connect();
  try {
    await client.query("begin");
    await client.query("set local role rooftec_app");
    let tag = "";
    if (key) {
      const { rows } = await client.query<{ pid: string; at: string }>(TRANSACTION_SQL);
      tag = tenantTag(key, tenant, rows[0]!);
    }
    await client.query(
      "select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true), set_config('app.tenant_tag', $3, true)",
      [tenant.companyId, tenant.userId, tag],
    );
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
