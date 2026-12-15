import { createHmac } from "node:crypto";
import { inspect } from "node:util";

import pg from "pg";
import { describe, expect, it } from "vitest";

import { createPool, linkTag, tenantTag } from "../../server/db";
import {
  AUTH_GRANTS,
  AUTH_LOGIN,
  type LoginFacts,
  loginPassword,
  loginProblems,
  loginSecretFromEnv,
  loginUrl,
  parseDatabaseUrl,
  REQUEST_LOGIN,
  scramVerifier,
  verifierMatches,
} from "../../server/db-logins";

// T12 review F12: requests and sign-in log in as rooftec_web and rooftec_auth, logins that own nothing. These are the
// pure parts: the secret, the derived passwords, the SCRAM verifier the server sends instead of a password, the
// login URLs, the start-up check's rules and the pool's error listeners. The database half is in
// tests/integration/f12-db-logins.test.ts.

// Built at runtime, so no literal here looks like a credential.
const hex = (n: number, c = "a") => c.repeat(n);
const goodSecret = hex(64, "7");

describe("loginSecretFromEnv", () => {
  const production = (over: Record<string, string | undefined>) => ({
    NODE_ENV: "production",
    DATABASE_URL: `postgres://rooftec:${hex(48, "d")}@db:5432/rooftec`,
    BETTER_AUTH_SECRET: hex(64, "b"),
    ...over,
  });

  it("in production, refuses a missing secret, naming the variable", () => {
    expect(() => loginSecretFromEnv(production({}))).toThrow(/ROOFTEC_DB_LOGIN_SECRET is missing.*openssl rand -hex 32/);
    expect(() => loginSecretFromEnv(production({ ROOFTEC_DB_LOGIN_SECRET: "" }))).toThrow(/ROOFTEC_DB_LOGIN_SECRET is missing/);
  });

  it("in production, refuses a secret under 32 characters", () => {
    expect(() => loginSecretFromEnv(production({ ROOFTEC_DB_LOGIN_SECRET: hex(31) }))).toThrow(/ROOFTEC_DB_LOGIN_SECRET is shorter than 32 characters/);
    expect(loginSecretFromEnv(production({ ROOFTEC_DB_LOGIN_SECRET: hex(32) }))).toBe(hex(32));
  });

  it("in production, refuses the database owner's password or the sign-in secret", () => {
    expect(() => loginSecretFromEnv(production({ ROOFTEC_DB_LOGIN_SECRET: hex(48, "d") }))).toThrow(/ROOFTEC_DB_LOGIN_SECRET is the same as DATABASE_URL's password/);
    // A percent-encoded owner password is compared decoded.
    const encoded = production({ DATABASE_URL: `postgres://rooftec:${hex(40, "e")}%21@db/rooftec`, ROOFTEC_DB_LOGIN_SECRET: `${hex(40, "e")}!` });
    expect(() => loginSecretFromEnv(encoded)).toThrow(/same as DATABASE_URL's password/);
    expect(() => loginSecretFromEnv(production({ ROOFTEC_DB_LOGIN_SECRET: hex(64, "b") }))).toThrow(/ROOFTEC_DB_LOGIN_SECRET is the same as BETTER_AUTH_SECRET/);
    expect(loginSecretFromEnv(production({ ROOFTEC_DB_LOGIN_SECRET: goodSecret }))).toBe(goodSecret);
  });

  it("in production, refuses a DATABASE_URL it cannot read before any database contact, without repeating it (escape-2)", () => {
    const ownerPassword = hex(40, "f");
    const env = production({ DATABASE_URL: `postgres://rooftec:${ownerPassword}@/rooftec?host=127.0.0.1`, ROOFTEC_DB_LOGIN_SECRET: goodSecret });
    let caught: unknown = null;
    try {
      loginSecretFromEnv(env);
    } catch (error) {
      caught = error;
    }
    expect(String(caught)).toMatch(/DATABASE_URL must be a postgres:\/\/ URL with a host name/);
    expect(inspect(caught, { showHidden: true })).not.toContain(ownerPassword);
  });

  it("elsewhere, makes one random secret per process and writes it back, so a reload reuses it", () => {
    const env: Record<string, string | undefined> = { NODE_ENV: "development" };
    const first = loginSecretFromEnv(env);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(env.ROOFTEC_DB_LOGIN_SECRET).toBe(first);
    expect(loginSecretFromEnv(env)).toBe(first);
    expect(loginSecretFromEnv({ NODE_ENV: "test" })).not.toBe(first);
    // A secret that is set is used as it is outside production.
    expect(loginSecretFromEnv({ ROOFTEC_DB_LOGIN_SECRET: "short" })).toBe("short");
  });
});

describe("loginPassword", () => {
  it("is 48 hex characters, the same every time, and different per login and per secret", () => {
    const web = loginPassword(goodSecret, REQUEST_LOGIN);
    expect(web).toMatch(/^[0-9a-f]{48}$/);
    expect(loginPassword(goodSecret, REQUEST_LOGIN)).toBe(web);
    expect(loginPassword(goodSecret, AUTH_LOGIN)).not.toBe(web);
    expect(loginPassword(hex(64, "8"), REQUEST_LOGIN)).not.toBe(web);
    expect(web).not.toContain(goodSecret.slice(0, 8));
  });
});

describe("scramVerifier", () => {
  it("matches the verifier PostgreSQL 16 stores for the same phrase, salt and iteration count (known answer)", () => {
    const phrase = ["rooftec", "scram", "known", "answer"].join("-");
    const salt = Buffer.from("ExtBvqKEHHoQxnE9azzo2w==", "base64");
    const fromPostgres =
      "SCRAM-SHA-256$4096:ExtBvqKEHHoQxnE9azzo2w==$FhoOD3mvMBXLNnpGy7gPpzAFu34DYYSeX+JSPLVlWDA=:2npSTxMXrTtm/skr7kO69XFioSfBWP5GPRCX9U8UfwU=";
    expect(scramVerifier(phrase, salt, 4096)).toBe(fromPostgres);
  });

  it("uses a fresh 16-byte salt and 4096 iterations by default, and never contains the password", () => {
    const pw = loginPassword(goodSecret, REQUEST_LOGIN);
    const a = scramVerifier(pw);
    const b = scramVerifier(pw);
    expect(a).toMatch(/^SCRAM-SHA-256\$4096:[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/=]{44}:[A-Za-z0-9+/=]{44}$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain(pw);
  });
});

// tests-4: a start whose password is already current changes nothing in pg_authid.
describe("verifierMatches", () => {
  it("recognizes this server's verifier for the password, and nothing else", () => {
    const pw = loginPassword(goodSecret, REQUEST_LOGIN);
    const stored = scramVerifier(pw);
    expect(verifierMatches(stored, pw)).toBe(true);
    expect(verifierMatches(stored, loginPassword(goodSecret, AUTH_LOGIN))).toBe(false);
    expect(verifierMatches(null, pw)).toBe(false);
    expect(verifierMatches("md5" + hex(32, "0"), pw)).toBe(false);
    // Another iteration count is rewritten, never computed: a login could set one large enough to stall the start.
    const salt = Buffer.alloc(16, 1);
    expect(verifierMatches(scramVerifier(pw, salt, 4097), pw)).toBe(false);
    expect(verifierMatches(scramVerifier(pw, salt, 4096).replace("$4096:", "$999999999:"), pw)).toBe(false);
  });
});

describe("loginUrl", () => {
  it("swaps only the user and password, keeping host, port, database and query", () => {
    const owner = `postgres://rooftec:${hex(24, "c")}@db.internal:6543/rooftec?sslmode=disable&application_name=x`;
    const pw = loginPassword(goodSecret, REQUEST_LOGIN);
    const url = new URL(loginUrl(owner, REQUEST_LOGIN, pw));
    expect(url.protocol).toBe("postgres:");
    expect(url.username).toBe("rooftec_web");
    expect(url.password).toBe(pw);
    expect(url.hostname).toBe("db.internal");
    expect(url.port).toBe("6543");
    expect(url.pathname).toBe("/rooftec");
    expect(url.search).toBe("?sslmode=disable&application_name=x");
    const client = new pg.Client(loginUrl(owner, AUTH_LOGIN, pw));
    expect({ user: client.user, host: client.host, port: client.port, database: client.database }).toEqual({
      user: "rooftec_auth",
      host: "db.internal",
      port: 6543,
      database: "rooftec",
    });
    expect((client as unknown as { password: string }).password).toBe(pw);
  });

  it("refuses an owner URL with no host to put a login on", () => {
    expect(() => loginUrl("postgres:///rooftec?host=/var/run/postgresql", REQUEST_LOGIN, "x")).toThrow(/host/);
  });

  // escape-2: the URL parser's own error carries the whole input (`input`), and Node prints it: the owner's password
  // reached stderr for a URL pg accepts but the URL parser does not (an empty host part, the host in the query).
  it("never repeats the owner's URL or password in its error, for URLs the URL parser rejects", () => {
    const ownerPassword = hex(40, "f");
    for (const bad of [
      `postgres://rooftec:${ownerPassword}@/rooftec?host=127.0.0.1`,
      `postgres://rooftec:${ownerPassword}@:5432/rooftec`,
      `not a url ${ownerPassword}`,
      `mysql://rooftec:${ownerPassword}@db/rooftec`,
    ]) {
      let caught: unknown = null;
      try {
        loginUrl(bad, REQUEST_LOGIN, "x");
      } catch (error) {
        caught = error;
      }
      expect(caught, bad).toBeInstanceOf(Error);
      const printed = `${inspect(caught, { depth: 5, showHidden: true })} ${(caught as Error).stack ?? ""}`;
      expect(printed).not.toContain(ownerPassword);
      expect(printed).toMatch(/DATABASE_URL must be a postgres:\/\/ URL with a host name/);
      expect(caught).not.toHaveProperty("input");
      expect((caught as Error).cause).toBeUndefined();
    }
  });
});

describe("parseDatabaseUrl", () => {
  it("returns the URL for postgres:// and postgresql:// URLs with a host, and names the variable it was given otherwise", () => {
    expect(parseDatabaseUrl("postgresql://u:p@h:1/d").hostname).toBe("h");
    expect(() => parseDatabaseUrl("postgres://u:p@/d?host=h", "TEST_DATABASE_URL")).toThrow(/^TEST_DATABASE_URL must be a postgres:\/\/ URL with a host name/);
  });
});

describe("loginProblems: the start-up check's rules", () => {
  const web: LoginFacts = {
    login: "rooftec_web",
    roles: ["rooftec_app"],
    strong: false,
    otherLogin: false,
    owns: false,
    grants: [],
    direct: ["rooftec_app:inherit=false:set=true:admin=false"],
    createPublic: false,
    createDb: false,
    canSetApp: true,
    publicRights: [],
    parameters: [],
    settings: [],
    temporary: false,
  };
  const auth: LoginFacts = { ...web, login: "rooftec_auth", roles: [], direct: [], grants: [...AUTH_GRANTS], canSetApp: false };

  it("passes the logins migration 010 makes", () => {
    expect(loginProblems(web, "requests")).toEqual([]);
    expect(loginProblems(auth, "auth")).toEqual([]);
    expect(AUTH_GRANTS).toHaveLength(29); // six tables at four rights, and five functions
    expect(AUTH_GRANTS).toContain("function auth_first_company_id(text) EXECUTE");
    expect(AUTH_GRANTS).toContain("function auth_has_ended_access(text) EXECUTE");
  });

  it.each([
    ["a missing role", { login: null }, /does not exist/],
    ["a strong role", { strong: true }, /superuser or has BYPASSRLS/],
    ["an owner", { owns: true }, /owns objects/],
    ["another login reached", { otherLogin: true }, /another login/],
    ["CREATE on public", { createPublic: true }, /schema public/],
    ["CREATE on the database", { createDb: true }, /create schemas/],
    ["a right PUBLIC holds", { publicRights: ["function f() EXECUTE"] }, /PUBLIC, which every login inherits, holds function f\(\) EXECUTE/],
    ["a parameter privilege", { parameters: ["parameter session_replication_role SET"] }, /may set server parameters: parameter session_replication_role SET/],
    ["a role setting", { settings: ["statement_timeout=1ms"] }, /has role settings: statement_timeout=1ms/],
    // F12 escape-6 (T13): a session's temporary tables are searched before public.
    ["TEMPORARY", { temporary: true }, /may create temporary tables/],
  ] as const)("both kinds refuse %s", (_name, over, message) => {
    expect(loginProblems({ ...web, ...over }, "requests").join("; ")).toMatch(message);
    expect(loginProblems({ ...auth, ...over }, "auth").join("; ")).toMatch(message);
  });

  it.each([
    ["the wrong login", { login: "rooftec" }, /logs in as rooftec, not rooftec_web/],
    ["another role reached", { roles: ["rooftec_app", "pg_read_all_data"] }, /reaches pg_read_all_data/],
    ["no rooftec_app", { roles: [] }, /does not reach rooftec_app/],
    ["an inheriting membership", { direct: ["rooftec_app:inherit=true:set=true:admin=false"] }, /membership/],
    ["an admin membership", { direct: ["rooftec_app:inherit=false:set=true:admin=true"] }, /membership/],
    ["a right of its own", { grants: ["table project SELECT"] }, /rights of its own: table project SELECT/],
    ["a column right of its own", { grants: ["column estimate_version.state UPDATE"] }, /rights of its own/],
    ["no SET on rooftec_app", { canSetApp: false }, /cannot SET ROLE rooftec_app/],
  ] as const)("the request login refuses %s", (_name, over, message) => {
    expect(loginProblems({ ...web, ...over }, "requests").join("; ")).toMatch(message);
  });

  it.each([
    ["the wrong login", { login: "rooftec_web" }, /logs in as rooftec_web, not rooftec_auth/],
    ["any role reached", { roles: ["rooftec_app"] }, /reaches rooftec_app/],
    ["any membership", { direct: ["rooftec_app:inherit=false:set=true:admin=false"] }, /membership/],
    ["an extra right", { grants: [...AUTH_GRANTS, "table project SELECT"] }, /more than sign-in needs: table project SELECT/],
    ["a missing right", { grants: AUTH_GRANTS.filter((g) => g !== "table auth_session DELETE") }, /lacks table auth_session DELETE/],
  ] as const)("the sign-in login refuses %s", (_name, over, message) => {
    expect(loginProblems({ ...auth, ...over }, "auth").join("; ")).toMatch(message);
  });

  it("reports every problem at once", () => {
    const owner = { ...web, login: "rooftec", strong: true, owns: true, roles: ["pg_read_all_data", "rooftec_app"] };
    expect(loginProblems(owner, "requests")).toHaveLength(4);
  });
});

// escape-1: withTenant signs the tenant context it sets; the database checks the tag (migration 011).
describe("tenantTag", () => {
  it("is HMAC-SHA-256 over company|pid|transaction start|user, lowercase company, as migration 011 checks it", () => {
    const key = Buffer.alloc(32, 7);
    const company = "E68AD0FD-5161-45A7-BDFC-9120DBB90680";
    const tag = tenantTag(key, { companyId: company, userId: "u1" }, { pid: "42", at: "1794000000123456" });
    expect(tag).toBe(createHmac("sha256", key).update(`${company.toLowerCase()}|42|1794000000123456|u1`, "utf8").digest("hex"));
    expect(tenantTag(key, { companyId: company, userId: "u2" }, { pid: "42", at: "1794000000123456" })).not.toBe(tag);
    expect(tenantTag(key, { companyId: company, userId: "u1" }, { pid: "43", at: "1794000000123456" })).not.toBe(tag);
    expect(tenantTag(key, { companyId: company, userId: "u1" }, { pid: "42", at: "1794000000123457" })).not.toBe(tag);
    expect(tenantTag(Buffer.alloc(32, 8), { companyId: company, userId: "u1" }, { pid: "42", at: "1794000000123456" })).not.toBe(tag);
  });
});

// T13: a link's context is signed under its own framing, which no user's tag can equal.
describe("linkTag", () => {
  it("is HMAC-SHA-256 over link/1|company|pid|transaction start|link, lowercase ids, as migration 013 checks it", () => {
    const key = Buffer.alloc(32, 7);
    const company = "E68AD0FD-5161-45A7-BDFC-9120DBB90680";
    const link = "0B1C2D3E-4F50-4612-8734-95A6B7C8D9E0";
    const at = { pid: "42", at: "1794000000123456" };
    const tag = linkTag(key, { companyId: company, linkId: link }, at);
    expect(tag).toBe(createHmac("sha256", key).update(`link/1|${company.toLowerCase()}|42|1794000000123456|${link.toLowerCase()}`, "utf8").digest("hex"));
    // Never the user tag for a user id equal to the link id.
    expect(tenantTag(key, { companyId: company, userId: link.toLowerCase() }, at)).not.toBe(tag);
    expect(tenantTag(key, { companyId: company, userId: link }, at)).not.toBe(tag);
    // Each field moves it.
    expect(linkTag(key, { companyId: "f68ad0fd-5161-45a7-bdfc-9120dbb90680", linkId: link }, at)).not.toBe(tag);
    expect(linkTag(key, { companyId: company, linkId: "1b1c2d3e-4f50-4612-8734-95a6b7c8d9e0" }, at)).not.toBe(tag);
    expect(linkTag(key, { companyId: company, linkId: link }, { pid: "43", at: at.at })).not.toBe(tag);
    expect(linkTag(key, { companyId: company, linkId: link }, { pid: "42", at: "1794000000123457" })).not.toBe(tag);
    expect(linkTag(Buffer.alloc(32, 8), { companyId: company, linkId: link }, at)).not.toBe(tag);
    expect(linkTag(key, { companyId: company.toLowerCase(), linkId: link.toLowerCase() }, at)).toBe(tag);
  });
});

describe("createPool", () => {
  it("listens for errors on the pool and on each new connection, so an ended connection never crashes the process", async () => {
    // Port 9 (discard) on loopback: nothing connects, and nothing here tries.
    const pool = createPool("postgres://nobody@127.0.0.1:9/none", { name: "rooftec-unit", max: 1 });
    expect(pool.listenerCount("error")).toBe(1);
    expect(pool.listenerCount("connect")).toBe(1);
    expect(pool.options.application_name).toBe("rooftec-unit");
    expect(pool.options.max).toBe(1);
    await pool.end();
  });
});
