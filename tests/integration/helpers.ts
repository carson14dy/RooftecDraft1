import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import express from "express";
import pg from "pg";

import { createApi } from "../../server/api";
import { type Auth, createAuth, inviteUser } from "../../server/auth";
import { localDiskStore } from "../../server/blob";
import { migrate } from "../../server/migrate";

/**
 * Integration tests run against a real PostgreSQL with PostGIS (CI builds ops/postgis). TEST_DATABASE_URL
 * points at a server where the user may create databases; each test file gets its own fresh database.
 */
export const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (!ADMIN_URL && process.env.CI) throw new Error("TEST_DATABASE_URL is required in CI for the integration tests.");
export const hasDatabase = Boolean(ADMIN_URL);

// Built at runtime so no literal looks like a credential.
const TEST_AUTH_SECRET = randomBytes(32).toString("hex");
const PASSWORD_PREFIX = "Rooftec-test-";

export interface Member {
  email: string;
  password: string;
  userId: string;
  membershipId: string;
  cookie: string;
}

export interface World {
  pool: pg.Pool;
  auth: Auth;
  baseURL: string;
  dbName: string;
  companyA: string;
  companyB: string;
  ownerA: Member;
  crewA: Member;
  ownerB: Member;
  /** The photo blob store's folder for this world (a fresh temporary directory). */
  blobDir: string;
  request(member: Member | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }>;
  /** Sends raw bytes (a photo chunk) with the given headers. */
  send(member: Member | null, method: string, path: string, bytes: Uint8Array, headers: Record<string, string>): Promise<{ status: number; body: any }>;
  /** Fetches raw bytes (a photo original). */
  fetchBytes(member: Member | null, path: string): Promise<{ status: number; bytes: Buffer; headers: Headers }>;
  close(): Promise<void>;
}

async function createDatabase(): Promise<{ url: string; dbName: string; drop: () => Promise<void> }> {
  const dbName = `rooftec_t_${randomBytes(6).toString("hex")}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  await admin.end();
  const url = new URL(ADMIN_URL!);
  url.pathname = `/${dbName}`;
  return {
    url: url.toString(),
    dbName,
    drop: async () => {
      const c = new pg.Client({ connectionString: ADMIN_URL });
      await c.connect();
      await c.query(`drop database if exists ${dbName} with (force)`);
      await c.end();
    },
  };
}

/** A fresh, migrated database and its pool. */
export async function freshDatabase(options: { max?: number } = {}) {
  const db = await createDatabase();
  const pool = new pg.Pool({ connectionString: db.url, max: options.max ?? 5 });
  await migrate(pool);
  return { pool, dbName: db.dbName, url: db.url, drop: async () => { await pool.end(); await db.drop(); } };
}

function cookieFrom(res: Response): string {
  const set = res.headers.getSetCookie();
  return set.map((c) => c.split(";")[0]).join("; ");
}

/** Two companies: A with an Owner/Admin and a Crew member, B with an Owner/Admin, all signed in. */
export async function createWorld(): Promise<World> {
  const db = await freshDatabase();
  const { pool } = db;
  const app = express();
  const listener = app.listen(0);
  await new Promise<void>((resolve) => listener.once("listening", () => resolve()));
  const baseURL = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
  const auth = createAuth(pool, { secret: TEST_AUTH_SECRET, baseURL });
  const blobDir = mkdtempSync(join(tmpdir(), "rooftec-blobs-"));
  app.use("/api", createApi(pool, auth, { blobs: localDiskStore(blobDir) }));

  const raw = async (method: string, path: string, body: unknown, cookie: string | null) => {
    const res = await fetch(`${baseURL}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: baseURL, ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const textBody = await res.text();
    let parsed: unknown = textBody;
    try {
      parsed = textBody ? JSON.parse(textBody) : null;
    } catch {
      /* keep text */
    }
    return { res, status: res.status, body: parsed as any };
  };

  const company = async (name: string) =>
    (await pool.query<{ id: string }>("insert into company (name) values ($1) returning id", [name])).rows[0]!.id;
  const companyA = await company("Company A Roofing");
  const companyB = await company("Company B Roofing");

  const member = async (companyId: string, role: string, email: string): Promise<Member> => {
    const invite = await inviteUser(auth, email, email.split("@")[0]!);
    const m = await pool.query<{ id: string }>(
      "insert into membership (company_id, user_id, role) values ($1, $2, $3) returning id",
      [companyId, invite.userId, role],
    );
    const password = PASSWORD_PREFIX + randomBytes(8).toString("hex");
    const reset = await raw("POST", "/api/auth/reset-password", { token: invite.token, newPassword: password }, null);
    if (reset.status !== 200) throw new Error(`reset-password failed: ${reset.status} ${JSON.stringify(reset.body)}`);
    const signIn = await raw("POST", "/api/auth/sign-in/email", { email, password }, null);
    if (signIn.status !== 200) throw new Error(`sign-in failed: ${signIn.status} ${JSON.stringify(signIn.body)}`);
    return { email, password, userId: invite.userId, membershipId: m.rows[0]!.id, cookie: cookieFrom(signIn.res) };
  };

  const ownerA = await member(companyA, "owner_admin", "owner-a@company-a.test");
  const crewA = await member(companyA, "crew", "crew-a@company-a.test");
  const ownerB = await member(companyB, "owner_admin", "owner-b@company-b.test");

  return {
    pool,
    auth,
    baseURL,
    dbName: db.dbName,
    companyA,
    companyB,
    ownerA,
    crewA,
    ownerB,
    blobDir,
    request: async (m, method, path, body) => {
      const r = await raw(method, path, body, m?.cookie ?? null);
      return { status: r.status, body: r.body };
    },
    send: async (m, method, path, bytes, headers) => {
      const res = await fetch(`${baseURL}${path}`, {
        method,
        headers: { origin: baseURL, ...(m ? { cookie: m.cookie } : {}), ...headers },
        body: new Uint8Array(bytes),
      });
      const textBody = await res.text();
      let parsed: unknown = textBody;
      try {
        parsed = textBody ? JSON.parse(textBody) : null;
      } catch {
        /* keep text */
      }
      return { status: res.status, body: parsed as any };
    },
    fetchBytes: async (m, path) => {
      const res = await fetch(`${baseURL}${path}`, { headers: { origin: baseURL, ...(m ? { cookie: m.cookie } : {}) } });
      return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()), headers: res.headers };
    },
    close: async () => {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
      await db.drop();
      rmSync(blobDir, { recursive: true, force: true });
    },
  };
}

/** Signs a member in again and returns the fresh cookie. */
export async function signIn(world: World, email: string, password: string): Promise<{ status: number; cookie: string }> {
  const res = await fetch(`${world.baseURL}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: world.baseURL },
    body: JSON.stringify({ email, password }),
  });
  return { status: res.status, cookie: cookieFrom(res) };
}
