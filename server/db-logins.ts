import { createHash, createHmac, hkdfSync, pbkdf2Sync, randomBytes } from "node:crypto";

import pg from "pg";

import { createPool, signTenantsOn, withSignedLink, withTenant } from "./db";

/**
 * The runtime logins (T12 review F12). The database owner (DATABASE_URL) is a superuser that owns every table, so SQL
 * on its connection could undo withTenant's role switch and then pass row-level security, switch the immutability
 * triggers off or rewrite an accepted quote. Request and sign-in SQL therefore log in as roles that own nothing:
 * - rooftec_web, for every withTenant transaction (all /api routes) and /healthz: a member of rooftec_app only, with
 *   INHERIT FALSE and SET TRUE, and no rights of its own. A role reset on its connection leaves PUBLIC's rights;
 *   SET LOCAL ROLE rooftec_app is the most it can become.
 * - rooftec_auth, for Better Auth: read and write on the five auth_* tables and EXECUTE on auth_first_company_id(), auth_has_ended_access(), auth_owner_company_id() and auth_owns_company(),
 *   nothing else. It cannot reach a company table.
 * Migration 010 creates both roles without LOGIN. At every server start the owner gives them LOGIN and a password
 * derived from ROOFTEC_DB_LOGIN_SECRET, sent as a SCRAM verifier so the plaintext never reaches PostgreSQL or its
 * logs, and undoes what a login can do to itself (its role settings, its large objects); then each login's own
 * connection is checked, and the server refuses to start if either holds more.
 */

export const REQUEST_LOGIN = "rooftec_web";
export const AUTH_LOGIN = "rooftec_auth";

declare const requestLogin: unique symbol;
/** A pool that logs in as rooftec_web and passed the start-up check. Only openRuntimePools() makes one. */
export type RequestPool = pg.Pool & { readonly [requestLogin]: true };

const SECRET_HELP =
  "Set ROOFTEC_DB_LOGIN_SECRET (openssl rand -hex 32, in deploy/.env) before starting in production: requests and sign-in log in as rooftec_web and rooftec_auth, never as the database owner.";

/**
 * A database URL as a URL, or an error that never repeats it: it holds the owner's password. The URL parser's own
 * error carries the whole input (F12 review, escape-2), so it is dropped, not rethrown or attached as a cause. pg
 * accepts more forms than this (an empty host part with the host in the query, a Unix socket); the runtime logins need
 * a host name to log in to, so those are refused here, before any database contact in production.
 */
export function parseDatabaseUrl(value: string, name = "DATABASE_URL"): URL {
  let url: URL | null = null;
  try {
    url = new URL(value);
  } catch {
    // Dropped on purpose: its `input` is the whole URL.
  }
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname) {
    throw new Error(
      `${name} must be a postgres:// URL with a host name (postgres://user:password@host:port/database); the runtime logins log in to that host. The value is not repeated here: it holds a password.`,
    );
  }
  return url;
}

function urlPassword(url: string | undefined): string | null {
  if (!url) return null;
  const raw = parseDatabaseUrl(url).password;
  try {
    return decodeURIComponent(raw) || null;
  } catch {
    return raw || null;
  }
}

/**
 * The secret both login passwords come from. In production it must be set, at least 32 characters, and different from
 * the owner's password and BETTER_AUTH_SECRET, and DATABASE_URL must be a URL with a host name; this runs before any
 * database contact, so a bad value stops the start with nothing changed. Elsewhere a missing secret becomes one random
 * value, written back to `env` so a reload in the same process (Vite) reuses it.
 */
export function loginSecretFromEnv(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.ROOFTEC_DB_LOGIN_SECRET;
  if (env.NODE_ENV === "production") {
    const ownerPassword = urlPassword(env.DATABASE_URL); // refuses a DATABASE_URL it cannot read, without repeating it
    const problem = !secret
      ? "missing"
      : secret.length < 32
        ? "shorter than 32 characters"
        : secret === ownerPassword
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
  const url = parseDatabaseUrl(ownerUrl);
  url.username = login;
  url.password = password;
  if (url.username !== login || url.password !== password) throw new Error(`internal: could not put ${login} on DATABASE_URL`);
  return url.toString();
}

const VERIFIER = /^SCRAM-SHA-256\$\d+:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/;

const STORED = /^SCRAM-SHA-256\$(\d+):([A-Za-z0-9+/=]+)\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/;

/**
 * Whether `stored` (pg_authid.rolpassword) is the kind of SCRAM verifier this server writes (4096 iterations) for
 * `password`. Any other iteration count reads as different and is rewritten: a login may set its own verifier, and a
 * huge count would otherwise stall the start in PBKDF2.
 */
export function verifierMatches(stored: string | null, password: string): boolean {
  const m = stored ? STORED.exec(stored) : null;
  if (!m || m[1] !== "4096") return false;
  return scramVerifier(password, Buffer.from(m[2]!, "base64"), 4096) === stored;
}

/**
 * As the owner, in one transaction: gives both logins LOGIN and their current password (as a SCRAM verifier), and
 * undoes what a login can do to itself, each undoing returned as a note to log:
 * - role settings (ALTER ROLE … SET, in any database): any role may set its own, so request SQL that resets the role could
 *   leave one that outlives a restart, such as a 1 ms statement_timeout (F12 review, escape-4);
 * - its password: restored to the derived one whenever it differs;
 * - large objects it created: any role may create them, outside row-level security; the owner takes them over and keeps
 *   them for a look (escape-5), and rooftec_app's too, which a request session (a customer link's included) creates
 *   after SET LOCAL ROLE (T13 review F20).
 * It also takes TEMPORARY on this database back from PUBLIC (F12 escape-6, T13): migration 013 revokes it, but database
 * rights are per database and a restore without --create gets PostgreSQL's default back.
 * pg_authid is cluster-wide, so its lock serializes every start's role changes across all databases: two starts at once
 * no longer fail with "tuple concurrently updated" (tests-4). A start whose passwords are already current changes
 * nothing in pg_authid.
 */
export async function prepareLogins(owner: pg.Pool, secret: string): Promise<string[]> {
  const notes: string[] = [];
  const client = await owner.connect();
  try {
    await client.query("begin");
    await client.query("lock table pg_catalog.pg_authid in share row exclusive mode");
    for (const login of [REQUEST_LOGIN, AUTH_LOGIN]) {
      const password = loginPassword(secret, login);
      const { rows } = await client.query<{ canlogin: boolean; stored: string | null }>(
        "select rolcanlogin as canlogin, rolpassword as stored from pg_authid where rolname = $1",
        [login],
      );
      if (!rows[0]) throw new Error(`the role ${login} does not exist; migration 010 makes it`);
      if (!rows[0].canlogin || !verifierMatches(rows[0].stored, password)) {
        const verifier = scramVerifier(password);
        if (!VERIFIER.test(verifier)) throw new Error("internal: malformed SCRAM verifier");
        // ALTER ROLE takes no bind parameters; the role name is a constant and the verifier is base64 and checked above.
        await client.query(`alter role ${login} with login password ${pg.escapeLiteral(verifier)}`);
      }
      const { rows: settings } = await client.query<{ global: boolean; datname: string | null; config: string[] }>(
        `select s.setdatabase = 0 as global, d.datname, s.setconfig as config
           from pg_db_role_setting s left join pg_database d on d.oid = s.setdatabase
          where s.setrole = (select oid from pg_roles where rolname = $1) order by d.datname nulls first`,
        [login],
      );
      for (const set of settings) {
        if (!set.global && !set.datname) continue;
        await client.query(set.global ? `alter role ${login} reset all` : `alter role ${login} in database ${pg.escapeIdentifier(set.datname!)} reset all`);
        notes.push(`cleared role settings on ${login}: ${set.config.join(", ")}${set.global ? "" : ` (in database ${set.datname})`}`);
      }
    }
    // Large objects any role may create, outside row-level security: each login's own, and rooftec_app's, which every
    // request session (a customer link's included) becomes, so another company's request SQL could read them (T13
    // review F20).
    for (const role of [REQUEST_LOGIN, AUTH_LOGIN, "rooftec_app"]) {
      const { rows: objects } = await client.query<{ oid: string }>(
        "select oid::text from pg_largeobject_metadata where lomowner = (select oid from pg_roles where rolname = $1) order by oid",
        [role],
      );
      for (const { oid } of objects) {
        if (!/^\d+$/.test(oid)) throw new Error("internal: malformed large object id");
        await client.query(`alter large object ${oid} owner to current_user`);
        notes.push(`took ownership of large object ${oid} from ${role}`);
      }
    }
    const { rows: temp } = await client.query<{ temporary: boolean; db: string }>(
      "select has_database_privilege('public', current_database(), 'TEMPORARY') as temporary, current_database()::text as db",
    );
    if (temp[0]?.temporary) {
      await client.query("do $$ begin execute format('revoke temporary on database %I from public', current_database()); end $$");
      notes.push(`revoked TEMPORARY on database ${temp[0].db} from PUBLIC`);
    }
    await client.query("commit");
  } catch (error) {
    await client.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
  return notes;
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
  /**
   * Rights PUBLIC holds, which every login inherits, beyond PostgreSQL's harmless defaults (F12 review, escape-3): any
   * table, column or large-object right (PostGIS's own SELECT on its reference tables apart), EXECUTE on a SECURITY
   * DEFINER function (a new function's default), CREATE on a schema, a database right other than CONNECT and TEMPORARY
   * (TEMPORARY is its own fact, below).
   */
  publicRights: readonly string[];
  /** Server-parameter privileges (GRANT SET or ALTER SYSTEM ON PARAMETER) to it, a role it reaches, or PUBLIC (escape-5). */
  parameters: readonly string[];
  /** Its role settings (ALTER ROLE … SET), in any database (escape-4). */
  settings: readonly string[];
  /**
   * It, a role it reaches, or PUBLIC may create temporary tables in this database (F12 escape-6, T13): a session's
   * temporary schema is searched before public, so its tables could stand in for the ones the guards read. Reported
   * here once, not under publicRights.
   */
  temporary: boolean;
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
  union all select 'type '||t.oid::regtype||' '||a.privilege_type from pg_type t, aclexplode(t.typacl) a, me where a.grantee = me.oid
  union all select 'large object '||l.oid||' '||a.privilege_type from pg_largeobject_metadata l, aclexplode(l.lomacl) a, me where a.grantee = me.oid),
public_rights as (
  select 'table '||c.oid::regclass||' '||a.privilege_type g
    from pg_class c join pg_namespace n on n.oid = c.relnamespace, aclexplode(c.relacl) a
   where a.grantee = 0 and n.nspname not in ('pg_catalog', 'information_schema')
     and not (a.privilege_type = 'SELECT' and exists (select from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype = 'e'))
  union all select 'column '||c.oid::regclass||'.'||t.attname||' '||a.privilege_type
    from pg_attribute t join pg_class c on c.oid = t.attrelid join pg_namespace n on n.oid = c.relnamespace, aclexplode(t.attacl) a
   where a.grantee = 0 and n.nspname not in ('pg_catalog', 'information_schema')
  union all select 'function '||p.oid::regprocedure||' '||a.privilege_type
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.prosecdef and a.grantee = 0
  union all select 'schema '||n.nspname||' '||a.privilege_type from pg_namespace n, aclexplode(n.nspacl) a where a.grantee = 0 and a.privilege_type <> 'USAGE'
  union all select 'database '||d.datname||' '||a.privilege_type from pg_database d, aclexplode(coalesce(d.datacl, acldefault('d', d.datdba))) a
   where d.datname = current_database() and a.grantee = 0 and a.privilege_type not in ('CONNECT', 'TEMPORARY')
  union all select 'large object '||l.oid||' '||a.privilege_type from pg_largeobject_metadata l, aclexplode(l.lomacl) a where a.grantee = 0),
parameters as (
  select 'parameter '||p.parname||' '||a.privilege_type
         ||case when a.grantee = me.oid then '' when a.grantee = 0 then ' (PUBLIC)' else ' ('||pg_get_userbyid(a.grantee)||')' end g
    from pg_parameter_acl p, aclexplode(p.paracl) a, me where a.grantee = 0 or a.grantee in (select oid from reach)),
settings as (
  select c||case when s.setdatabase = 0 then '' else ' (in database '||coalesce(d.datname, s.setdatabase::text)||')' end g
    from pg_db_role_setting s left join pg_database d on d.oid = s.setdatabase, unnest(s.setconfig) c, me where s.setrole = me.oid)
select (select rolname::text from me) as login,
  coalesce((select array_agg(rolname::text order by rolname) from reach where rolname <> (select rolname from me)), '{}') as roles,
  exists(select from reach where rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication) as strong,
  exists(select from reach where rolcanlogin and rolname <> (select rolname from me)) as "otherLogin",
  (exists(select from pg_class where relowner in (select oid from reach)) or exists(select from pg_proc where proowner in (select oid from reach))
   or exists(select from pg_namespace where nspowner in (select oid from reach)) or exists(select from pg_type where typowner in (select oid from reach))
   or exists(select from pg_largeobject_metadata where lomowner in (select oid from reach))
   or exists(select from pg_database where datname = current_database() and datdba in (select oid from reach))) as owns,
  coalesce((select array_agg(g order by g) from grants), '{}') as grants,
  coalesce((select array_agg(r.rolname||':inherit='||m.inherit_option||':set='||m.set_option||':admin='||m.admin_option order by r.rolname)
            from pg_auth_members m join pg_roles r on r.oid = m.roleid, me where m.member = me.oid), '{}') as direct,
  coalesce(has_schema_privilege((select oid from me), 'public', 'CREATE'), false) as "createPublic",
  coalesce(has_database_privilege((select oid from me), current_database(), 'CREATE'), false) as "createDb",
  coalesce(pg_has_role((select oid from me), 'rooftec_app', 'SET'), false) as "canSetApp",
  coalesce((select array_agg(g order by g) from public_rights), '{}') as "publicRights",
  coalesce((select array_agg(g order by g) from parameters), '{}') as parameters,
  coalesce((select array_agg(g order by g) from settings), '{}') as settings,
  exists(select from reach where has_database_privilege(reach.oid, current_database(), 'TEMPORARY')) as temporary`;

/** The facts for the connection's own login (session_user), or for `role` (tests, inside a rolled-back transaction). */
export async function loginFacts(db: pg.Pool | pg.PoolClient, role: string | null = null): Promise<LoginFacts> {
  const { rows } = await db.query<LoginFacts>(FACTS_SQL, [role]);
  return rows[0]!;
}

/** The sign-in login's rights, exactly: the Better Auth tables, the sign-in lock table and the functions sign-in calls. */
export const AUTH_GRANTS: readonly string[] = [
  ...["auth_account", "auth_session", "auth_sign_in_lock", "auth_two_factor", "auth_user", "auth_verification"].flatMap((t) =>
    ["DELETE", "INSERT", "SELECT", "UPDATE"].map((p) => `table ${t} ${p}`),
  ),
  "function auth_first_company_id(text) EXECUTE",
  "function auth_has_ended_access(text) EXECUTE",
  "function auth_owner_company_id(text) EXECUTE",
  "function auth_owns_company(text,uuid) EXECUTE",
  "function auth_sign_in_lock_audit(text,text,timestamp with time zone,integer) EXECUTE",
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
  if (facts.publicRights.length) problems.push(`PUBLIC, which every login inherits, holds ${list(facts.publicRights)}`);
  if (facts.parameters.length) problems.push(`may set server parameters: ${list(facts.parameters)}`);
  if (facts.settings.length) problems.push(`has role settings: ${list(facts.settings)}`);
  if (facts.temporary) problems.push("may create temporary tables in this database (PUBLIC or a role it reaches holds TEMPORARY)");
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
 * The server's two runtime pools, after the owner prepares the logins (prepareLogins: passwords, and what a login did to
 * itself, each undoing logged) and each login's own connection passes loginProblems(). The request pool signs every
 * tenant context with the database's tenant_key (migration 011), and a signed context must round-trip through the
 * database before the start goes on: a user's (011) and a link's (013), so a framing drift between the server and the
 * database stops the start. Any problem, or a login that cannot connect, ends both pools and stops the start,
 * in every mode.
 */
export async function openRuntimePools(owner: pg.Pool, ownerUrl: string, secret: string): Promise<{ requests: RequestPool; auth: pg.Pool }> {
  const requestsUrl = loginUrl(ownerUrl, REQUEST_LOGIN, loginPassword(secret, REQUEST_LOGIN));
  const authUrl = loginUrl(ownerUrl, AUTH_LOGIN, loginPassword(secret, AUTH_LOGIN));
  for (const note of await prepareLogins(owner, secret)) console.warn(`database: ${note} (F12 review)`);
  const key = (await owner.query<{ key: Buffer }>("select key from tenant_key")).rows[0]?.key;
  if (!key) throw new Error("Refusing to start: the database has no tenant_key; migration 011 makes it (F12 review).");
  const requests = createPool(requestsUrl, { name: "rooftec-web", max: 5 });
  const auth = createPool(authUrl, { name: "rooftec-auth", max: 5 });
  signTenantsOn(requests, key);
  const check = async (pool: pg.Pool, kind: "requests" | "auth") => {
    try {
      const problems = loginProblems(await loginFacts(pool), kind);
      if (kind === "requests" && !problems.length) {
        // A signed context, made here, read back through the database's own check.
        const probe = { companyId: "00000000-0000-4000-8000-000000000000", userId: "start-up-check" };
        const seen = await withTenant(pool, probe, async (c) => (await c.query<{ c: string; u: string }>("select app_company_id()::text as c, app_user_id() as u")).rows[0]);
        if (seen?.c !== probe.companyId || seen?.u !== probe.userId) problems.push("its signed tenant context does not read back");
        // A link context, with a synthetic link: the verifier checks the signature, not the link's row.
        const link = { companyId: probe.companyId, linkId: "00000000-0000-4000-8000-00000000000f" };
        const back = await withSignedLink(
          pool,
          link,
          async (c) => (await c.query<{ c: string; l: string; u: boolean }>("select app_company_id()::text as c, app_link_id()::text as l, app_user_id() is null as u")).rows[0],
          { readOnly: true },
        );
        if (back?.c !== link.companyId || back?.l !== link.linkId || back?.u !== true) problems.push("its signed link context does not read back");
      }
      return problems;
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
