import pg from "pg";
import { describe, expect, it } from "vitest";

import { createPool } from "../../server/db";
import {
  AUTH_GRANTS,
  AUTH_LOGIN,
  type LoginFacts,
  loginPassword,
  loginProblems,
  loginSecretFromEnv,
  loginUrl,
  REQUEST_LOGIN,
  scramVerifier,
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
  };
  const auth: LoginFacts = { ...web, login: "rooftec_auth", roles: [], direct: [], grants: [...AUTH_GRANTS], canSetApp: false };

  it("passes the logins migration 010 makes", () => {
    expect(loginProblems(web, "requests")).toEqual([]);
    expect(loginProblems(auth, "auth")).toEqual([]);
    expect(AUTH_GRANTS).toHaveLength(17);
    expect(AUTH_GRANTS).toContain("function auth_first_company_id(text) EXECUTE");
  });

  it.each([
    ["a missing role", { login: null }, /does not exist/],
    ["a strong role", { strong: true }, /superuser or has BYPASSRLS/],
    ["an owner", { owns: true }, /owns objects/],
    ["another login reached", { otherLogin: true }, /another login/],
    ["CREATE on public", { createPublic: true }, /schema public/],
    ["CREATE on the database", { createDb: true }, /create schemas/],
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
