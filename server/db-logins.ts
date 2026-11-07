import { createHash, createHmac, hkdfSync, pbkdf2Sync, randomBytes } from "node:crypto";

import pg from "pg";

import { createPool } from "./db";

/**
 * The runtime logins (T12 review F12). The database owner (DATABASE_URL) is a superuser that owns every table, so SQL
 * on its connection could undo withTenant's role switch and then pass row-level security, switch the immutability
 * triggers off or rewrite an accepted quote. Request and sign-in SQL therefore log in as roles that own nothing:
 * - rooftec_web, for every withTenant transaction (all /api routes) and /healthz: a member of rooftec_app only, with
 *   INHERIT FALSE and SET TRUE, and no rights of its own. A role reset on its connection leaves PUBLIC's rights;
 *   SET LOCAL ROLE rooftec_app is the most it can become.
 * - rooftec_auth, for Better Auth: read and write on the four auth_* tables and EXECUTE on auth_first_company_id(),
 *   nothing else. It cannot reach a company table.
 * Migration 010 creates both roles without LOGIN. At every server start the owner gives them LOGIN and a password
 * derived from ROOFTEC_DB_LOGIN_SECRET, sent as a SCRAM verifier so the plaintext never reaches PostgreSQL or its
 * logs; then each login's own connection is checked, and the server refuses to start if either holds more.
 */

export const REQUEST_LOGIN = "rooftec_web";
export const AUTH_LOGIN = "rooftec_auth";

declare const requestLogin: unique symbol;
/** A pool that logs in as rooftec_web and passed the start-up check. Only openRuntimePools() makes one. */
export type RequestPool = pg.Pool & { readonly [requestLogin]: true };

const SECRET_HELP =
  "Set ROOFTEC_DB_LOGIN_SECRET (openssl rand -hex 32, in deploy/.env) before starting in production: requests and sign-in log in as rooftec_web and rooftec_auth, never as the database owner.";

function urlPassword(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return decodeURIComponent(new URL(url).password) || null;
  } catch {
    return null;
  }
}

/**
 * The secret both login passwords come from. In production it must be set, at least 32 characters, and different from
 * the owner's password and BETTER_AUTH_SECRET; this runs before any database contact, so a bad value stops the start
 * with nothing changed. Elsewhere a missing secret becomes one random value, written back to `env` so a reload in the
 * same process (Vite) reuses it.
 */
export function loginSecretFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.ROOFTEC_DB_LOGIN_SECRET;
  if (env.NODE_ENV === "production") {
    const problem = !secret
      ? "missing"
      : secret.length < 32
        ? "shorter than 32 characters"
        : secret === urlPassword(env.DATABASE_URL)
          ? "the same as DATABASE_URL's password"
          : secret === env.BETTER_AUTH_SECRET
            ? "the same as BETTER_AUTH_SECRET"
            : null;
    if (problem) throw new Error(`ROOFTEC_DB_LOGIN_SECRET is ${problem}. ${SECRET_HELP}`);
    return secret!;
  }
  if (secret) return secret;
  const made = randomBytes(32).toString("hex"); // development and tests only: one per process
  env.ROOFTEC_DB_LOGIN_SECRET = made;
  return made;
}

/** A login's password: 48 hex characters from the secret (HKDF-SHA-256). No URL encoding needed; SASLprep keeps it. */
export function loginPassword(secret: string, login: string): string {
  return Buffer.from(hkdfSync("sha256", secret, "rooftec-db-login/1", login, 24)).toString("hex");
}

/** The SCRAM-SHA-256 verifier PostgreSQL stores for a password (RFC 5802, RFC 7677), so ALTER ROLE never carries it. */
export function scramVerifier(password: string, salt: Buffer = randomBytes(16), iterations = 4096): string {
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const storedKey = createHash("sha256").update(createHmac("sha256", salted).update("Client Key").digest()).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

/** The owner's URL with another user and password; host, port, database and options stay. */
export function loginUrl(ownerUrl: string, login: string, password: string): string {
  const url = new URL(ownerUrl);
  url.username = login;
  url.password = password;
  if (!url.hostname || url.username !== login) {
    throw new Error("DATABASE_URL needs a host name (postgres://user:password@host:port/database) to log in as the runtime logins.");
  }
  return url.toString();
}

const VERIFIER = /^SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/;

/** As the owner: gives both logins LOGIN and their current password, as SCRAM verifiers. */
export async function setLoginPasswords(owner: pg.Pool, secret: string): Promise<void> {
  const client = await owner.connect();
  try {
    for (const login of [REQUEST_LOGIN, AUTH_LOGIN]) {
      const verifier = scramVerifier(loginPassword(secret, login));
      if (!VERIFIER.test(verifier)) throw new Error("internal: malformed SCRAM verifier");
      // ALTER ROLE takes no bind parameters; the role name is a constant and the verifier is base64 and checked above.
      await client.query(`alter role ${login} with login password ${pg.escapeLiteral(verifier)}`);
    }
  } finally {
    client.release();
  }
}

/** What a role can reach and do in this database, as loginFacts() reads it. */
export interface LoginFacts {
  /** The role checked, or null when it does not exist. */
  login: string | null;
  /** Every other role it is a member of, directly or not, whatever the inherit and set options. */
  roles: readonly string[];
  /** It, or a role it reaches, is a superuser or has BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION. */
  strong: boolean;
  /** It reaches another role that can log in. */
  otherLogin: boolean;
  /** It, or a role it reaches, owns a relation, function, schema or type here, or owns this database. */
  owns: boolean;
  /** Rights granted to it by name: "table auth_user SELECT", "column t.c UPDATE", "function f(text) EXECUTE", … */
  grants: readonly string[];
  /** Its direct memberships: "rooftec_app:inherit=false:set=true:admin=false". */
  direct: readonly string[];
  createPublic: boolean;
  createDb: boolean;
  canSetApp: boolean;
}

/** One query, run on the login's own connection (session_user), or for a named role in tests. */
export const FACTS_SQL = `
with me as (select * from pg_roles where rolname = coalesce($1::name, session_user)),
reach as (select r.* from pg_roles r, me where pg_has_role(me.oid, r.oid, 'MEMBER')),
grants as (
  select 'table '||c.oid::regclass||' '||a.privilege_type g from pg_class c, aclexplode(c.relacl) a, me where a.grantee = me.oid
  union all select 'column '||c.oid::regclass||'.'||t.attname||' '||a.privilege_type from pg_attribute t join pg_class c on c.oid = t.attrelid, aclexplode(t.attacl) a, me where a.grantee = me.oid
  union all select 'function '||p.oid::regprocedure||' '||a.privilege_type from pg_proc p, aclexplode(p.proacl) a, me where a.grantee = me.oid
  union all select 'schema '||n.nspname||' '||a.privilege_type from pg_namespace n, aclexplode(n.nspacl) a, me where a.grantee = me.oid
  union all select 'database '||d.datname||' '||a.privilege_type from pg_database d, aclexplode(d.datacl) a, me where d.datname = current_database() and a.grantee = me.oid
  union all select 'type '||t.oid::regtype||' '||a.privilege_type from pg_type t, aclexplode(t.typacl) a, me where a.grantee = me.oid)
select (select rolname::text from me) as login,
  coalesce((select array_agg(rolname::text order by rolname) from reach where rolname <> (select rolname from me)), '{}') as roles,
  exists(select from reach where rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication) as strong,
  exists(select from reach where rolcanlogin and rolname <> (select rolname from me)) as "otherLogin",
  (exists(select from pg_class where relowner in (select oid from reach)) or exists(select from pg_proc where proowner in (select oid from reach))
   or exists(select from pg_namespace where nspowner in (select oid from reach)) or exists(select from pg_type where typowner in (select oid from reach))
   or exists(select from pg_database where datname = current_database() and datdba in (select oid from reach))) as owns,
  coalesce((select array_agg(g order by g) from grants), '{}') as grants,
  coalesce((select array_agg(r.rolname||':inherit='||m.inherit_option||':set='||m.set_option||':admin='||m.admin_option order by r.rolname)
            from pg_auth_members m join pg_roles r on r.oid = m.roleid, me where m.member = me.oid), '{}') as direct,
  coalesce(has_schema_privilege((select oid from me), 'public', 'CREATE'), false) as "createPublic",
  coalesce(has_database_privilege((select oid from me), current_database(), 'CREATE'), false) as "createDb",
  coalesce(pg_has_role((select oid from me), 'rooftec_app', 'SET'), false) as "canSetApp"`;

/** The facts for the connection's own login (session_user), or for `role` (tests, inside a rolled-back transaction). */
export async function loginFacts(db: pg.Pool | pg.PoolClient, role: string | null = null): Promise<LoginFacts> {
  const { rows } = await db.query<LoginFacts>(FACTS_SQL, [role]);
  return rows[0]!;
}

/** The sign-in login's rights, exactly: the four Better Auth tables and the one function sign-in calls. */
export const AUTH_GRANTS: readonly string[] = [
  ...["auth_account", "auth_session", "auth_user", "auth_verification"].flatMap((t) =>
    ["DELETE", "INSERT", "SELECT", "UPDATE"].map((p) => `table ${t} ${p}`),
  ),
  "function auth_first_company_id(text) EXECUTE",
].sort();

const REQUEST_MEMBERSHIP = "rooftec_app:inherit=false:set=true:admin=false";

const sorted = (xs: readonly string[]) => [...xs].sort();
const same = (a: readonly string[], b: readonly string[]) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const list = (xs: readonly string[]) => (xs.length ? xs.join(", ") : "none");

/** Every reason this login may not carry request ('requests') or sign-in ('auth') traffic; empty when it may. */
export function loginProblems(facts: LoginFacts, kind: "requests" | "auth"): string[] {
  if (facts.login === null) return ["the role does not exist"];
  const problems: string[] = [];
  if (facts.strong) problems.push("is a superuser or has BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION, or reaches a role that does");
  if (facts.owns) problems.push("owns objects, or reaches a role that does, or owns the database");
  if (facts.otherLogin) problems.push("reaches another login role");
  if (facts.createPublic) problems.push("may create objects in schema public");
  if (facts.createDb) problems.push("may create schemas in this database");
  if (kind === "requests") {
    if (facts.login !== REQUEST_LOGIN) problems.push(`logs in as ${facts.login}, not ${REQUEST_LOGIN}`);
    const others = facts.roles.filter((r) => r !== "rooftec_app");
    if (others.length) problems.push(`reaches ${list(others)}; only rooftec_app is allowed`);
    if (!facts.roles.includes("rooftec_app")) problems.push("does not reach rooftec_app");
    if (!same(facts.direct, [REQUEST_MEMBERSHIP])) problems.push(`has membership ${list(facts.direct)}; only ${REQUEST_MEMBERSHIP} is allowed`);
    if (facts.grants.length) problems.push(`holds rights of its own: ${list(facts.grants)}`);
    if (!facts.canSetApp) problems.push("cannot SET ROLE rooftec_app");
  } else {
    if (facts.login !== AUTH_LOGIN) problems.push(`logs in as ${facts.login}, not ${AUTH_LOGIN}`);
    if (facts.roles.length) problems.push(`reaches ${list(facts.roles)}; none is allowed`);
    if (facts.direct.length) problems.push(`has membership ${list(facts.direct)}; none is allowed`);
    const extra = facts.grants.filter((g) => !AUTH_GRANTS.includes(g));
    const missing = AUTH_GRANTS.filter((g) => !facts.grants.includes(g));
    if (extra.length) problems.push(`holds more than sign-in needs: ${list(extra)}`);
    if (missing.length) problems.push(`lacks ${list(missing)}`);
  }
  return problems;
}

/**
 * The server's two runtime pools, after the owner sets their passwords and each login's own connection passes
 * loginProblems(). Any problem, or a login that cannot connect, ends both pools and stops the start, in every mode.
 */
export async function openRuntimePools(owner: pg.Pool, ownerUrl: string, secret: string): Promise<{ requests: RequestPool; auth: pg.Pool }> {
  await setLoginPasswords(owner, secret);
  const requests = createPool(loginUrl(ownerUrl, REQUEST_LOGIN, loginPassword(secret, REQUEST_LOGIN)), { name: "rooftec-web", max: 5 });
  const auth = createPool(loginUrl(ownerUrl, AUTH_LOGIN, loginPassword(secret, AUTH_LOGIN)), { name: "rooftec-auth", max: 5 });
  const check = async (pool: pg.Pool, kind: "requests" | "auth") => {
    try {
      return loginProblems(await loginFacts(pool), kind);
    } catch (error) {
      return [`could not connect or read its rights: ${(error as Error).message}`];
    }
  };
  const found = [
    ["requests (rooftec_web)", await check(requests, "requests")],
    ["sign-in (rooftec_auth)", await check(auth, "auth")],
  ] as const;
  const problems = found.filter(([, p]) => p.length).map(([who, p]) => `${who} ${p.join(", ")}`);
  if (problems.length) {
    await Promise.allSettled([requests.end(), auth.end()]);
    throw new Error(`Refusing to start: ${problems.join("; ")} (T12 review F12).`);
  }
  return { requests: requests as RequestPool, auth };
}
