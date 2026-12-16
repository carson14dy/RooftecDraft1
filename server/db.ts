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

/** A signed link's context (T13): the company and the link, never a user. */
export interface LinkTenant {
  companyId: string;
  linkId: string;
}

/**
 * The tag migration 013's app_request_context() checks for a link: HMAC-SHA-256 over "link/1|company|pid|transaction
 * start|link", both ids in lowercase. No user tag can equal it: a user message starts with the company's hex digits,
 * never with "link/1|". Good for one transaction on one connection only, like tenantTag().
 */
export function linkTag(key: Buffer, link: LinkTenant, transaction: { pid: string; at: string }): string {
  return createHmac("sha256", key)
    .update(`link/1|${link.companyId.toLowerCase()}|${transaction.pid}|${transaction.at}|${link.linkId.toLowerCase()}`, "utf8")
    .digest("hex");
}

/**
 * Hands a request connection back clean (F12 escape-6, open item 5): DISCARD ALL drops anything one request's SQL could
 * leave on it (session settings, a session-level role or search path, temporary objects, cursors), so the next request,
 * whatever its company, starts from nothing. A connection that cannot be reset is destroyed instead of reused.
 */
async function releaseClean(client: pg.PoolClient): Promise<void> {
  try {
    await client.query("discard all");
    client.release();
  } catch (error) {
    client.release(error instanceof Error ? error : true);
  }
}

/** BEGIN with an explicit isolation and mode, so a lingering session default never changes the transaction. */
const BEGIN = {
  readWrite: "begin isolation level read committed read write",
  readOnly: "begin isolation level read committed read only",
  /** One consistent view of the data for a long read (the project bundle export): every query sees the database as of its first. */
  snapshot: "begin isolation level repeatable read read only",
} as const;

/**
 * Runs `fn` in one transaction as the company's tenant (invariant 8).
 * - The server passes the request pool, which logs in as rooftec_web: a login that owns nothing and may only become
 *   rooftec_app, so SQL that undoes the role switch below is left with less, never more (T12 review F12). Tests may
 *   still pass the owner's pool for checks at the database layer.
 * - SET LOCAL ROLE rooftec_app: row-level security applies, as the second layer behind authorize().
 * - The tenant and actor are transaction-local settings, so a pooled connection never carries the previous request's
 *   company. On the request pool they are signed (app.tenant_tag, F12 review escape-1): SQL on the connection can
 *   overwrite a setting, but the database then refuses it, so request SQL can never act as another member or company.
 *   app.link_id is cleared: a user's context names no link (T13).
 * - Audit rows written by triggers take their actor from app_user_id(), the signed user.
 * - READ COMMITTED READ WRITE is stated, and the connection is reset before it goes back to the pool (releaseClean).
 *   `options.snapshot` asks for REPEATABLE READ READ ONLY instead: a consistent view for a long read that writes nothing.
 */
export async function withTenant<T>(db: pg.Pool, tenant: Tenant, fn: (client: pg.PoolClient) => Promise<T>, options?: { snapshot?: boolean }): Promise<T> {
  if (!isUuid(tenant.companyId)) throw new Error("withTenant needs a company id from the session's membership");
  if (!tenant.userId) throw new Error("withTenant needs the acting user's id");
  const key = tenantKeys.get(db);
  const client = await db.connect();
  try {
    await client.query(options?.snapshot ? BEGIN.snapshot : BEGIN.readWrite);
    await client.query("set local role rooftec_app");
    let tag = "";
    if (key) {
      const { rows } = await client.query<{ pid: string; at: string }>(TRANSACTION_SQL);
      tag = tenantTag(key, tenant, rows[0]!);
    }
    await client.query(
      "select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true), set_config('app.link_id', '', true), set_config('app.tenant_tag', $3, true)",
      [tenant.companyId, tenant.userId, tag],
    );
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await releaseClean(client);
  }
}

/** Sets a link's signed context on a connection already in a transaction as rooftec_app. */
async function signLink(db: pg.Pool, client: pg.PoolClient, link: LinkTenant): Promise<void> {
  const key = tenantKeys.get(db);
  let tag = "";
  if (key) {
    const { rows } = await client.query<{ pid: string; at: string }>(TRANSACTION_SQL);
    tag = linkTag(key, link, rows[0]!);
  }
  await client.query(
    "select set_config('app.company_id', $1, true), set_config('app.user_id', '', true), set_config('app.link_id', $2, true), set_config('app.tenant_tag', $3, true)",
    [link.companyId, link.linkId, tag],
  );
}

/**
 * Runs `fn` in one transaction in a signed link context (T13): the company and the link, signed with the same key as
 * withTenant, and no user. The customer's public routes reach it through withLinkTenant(); the start-up check calls it
 * directly with a synthetic link to prove the link framing round-trips.
 */
export async function withSignedLink<T>(db: pg.Pool, link: LinkTenant, fn: (client: pg.PoolClient) => Promise<T>, options: { readOnly?: boolean } = {}): Promise<T> {
  if (!isUuid(link.companyId) || !isUuid(link.linkId)) throw new Error("withSignedLink needs a company id and a link id");
  const client = await db.connect();
  try {
    await client.query(options.readOnly ? BEGIN.readOnly : BEGIN.readWrite);
    await client.query("set local role rooftec_app");
    await signLink(db, client, link);
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await releaseClean(client);
  }
}

export type LinkOutcome<T> = { status: "unknown" } | { status: "expired" } | { status: "revoked" } | { status: "live"; value: T; link: LinkTenant };

const TOKEN_SHA256 = /^[0-9a-f]{64}$/;

/**
 * Resolves a customer link's token hash and, only for a live link, runs `fn` in that link's signed context, in the same
 * transaction. resolve_signed_link() names the company, the link and its state, nothing more; an unknown, expired or
 * revoked link never gets a context, so nothing of the company is readable through it. The role switch comes first:
 * rooftec_web itself may run nothing.
 */
export async function withLinkTenant<T>(
  db: pg.Pool,
  tokenSha256: string,
  options: { readOnly: boolean },
  fn: (client: pg.PoolClient, link: LinkTenant) => Promise<T>,
): Promise<LinkOutcome<T>> {
  if (!TOKEN_SHA256.test(tokenSha256)) return { status: "unknown" };
  const client = await db.connect();
  let open = false;
  try {
    await client.query(options.readOnly ? BEGIN.readOnly : BEGIN.readWrite);
    open = true;
    await client.query("set local role rooftec_app");
    const { rows } = await client.query<{ company_id: string; link_id: string; link_state: "live" | "expired" | "revoked" }>(
      "select company_id::text, link_id::text, link_state from resolve_signed_link($1)",
      [tokenSha256],
    );
    const found = rows[0];
    if (!found || found.link_state !== "live") {
      await client.query("rollback");
      open = false;
      return !found ? { status: "unknown" } : found.link_state === "revoked" ? { status: "revoked" } : { status: "expired" };
    }
    const link = { companyId: found.company_id, linkId: found.link_id };
    await signLink(db, client, link);
    const value = await fn(client, link);
    await client.query("commit");
    open = false;
    return { status: "live", value, link };
  } catch (error) {
    if (open) await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await releaseClean(client);
  }
}
