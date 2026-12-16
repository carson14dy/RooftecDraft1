import { randomBytes } from "node:crypto";
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { EngineSettings, PaymentSettings, RulesPack } from "@rooftec/domain";
import express from "express";
import pg from "pg";

import type { ApiOptions } from "../../server/api";
import type { RequestPool } from "../../server/db-logins";
import type { PaymentSeams } from "../../server/payment-inbound";
import { type Auth, inviteUser } from "../../server/auth";
import { type BlobStore, localDiskStore } from "../../server/blob";
import { DEFAULT_MIGRATIONS_DIR, migrate } from "../../server/migrate";
import { type Runtime, startRuntime } from "../../server/runtime";

/**
 * Integration tests run against a real PostgreSQL with PostGIS (CI builds ops/postgis). TEST_DATABASE_URL
 * points at a server where the user is a superuser (migration 010 creates cluster-wide roles, and the tests set the
 * runtime logins' passwords); each test file gets its own fresh database.
 */
export const ADMIN_URL = process.env.TEST_DATABASE_URL;
if (!ADMIN_URL && process.env.CI) throw new Error("TEST_DATABASE_URL is required in CI for the integration tests.");
export const hasDatabase = Boolean(ADMIN_URL);

// Built at runtime so no literal looks like a credential.
export const TEST_AUTH_SECRET = randomBytes(32).toString("hex");
// The runtime logins' secret (T12 review F12). The logins are cluster-wide and every world resets their passwords, so a
// server sharing this cluster keeps working only when both use the same value: set ROOFTEC_DB_LOGIN_SECRET for both.
export const TEST_LOGIN_SECRET = process.env.ROOFTEC_DB_LOGIN_SECRET ?? randomBytes(32).toString("hex");
const PASSWORD_PREFIX = "Rooftec-test-";

export interface Member {
  email: string;
  password: string;
  userId: string;
  membershipId: string;
  cookie: string;
}

export interface World {
  /** The database owner's pool, for seeding and cross-company reads: never what the API uses. */
  pool: pg.Pool;
  /** The API's request pool (rooftec_web, T12 review F12). */
  requests: RequestPool;
  /** Better Auth's pool (rooftec_auth). */
  authPool: pg.Pool;
  /** This world's database URL, as the owner. */
  dbUrl: string;
  /** What the server builds on the logins (server/runtime.ts): the same wiring, so the tests check it. */
  runtime: Runtime;
  auth: Auth;
  baseURL: string;
  dbName: string;
  companyA: string;
  companyB: string;
  ownerA: Member;
  crewA: Member;
  /** An Estimator in company A only (T11), with no grants. */
  estimatorA: Member;
  ownerB: Member;
  /** The photo blob store's folder for this world (a fresh temporary directory). */
  blobDir: string;
  /** Another signed-in member of a company (A14: the General contractor, Sales and the Project manager seats), inserted as the owner's pool does. */
  addMember(companyId: string, role: string, email: string): Promise<Member>;
  request(member: Member | null, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<{ status: number; body: any }>;
  /** Sends raw bytes (a photo chunk) with the given headers. */
  send(member: Member | null, method: string, path: string, bytes: Uint8Array, headers: Record<string, string>): Promise<{ status: number; body: any }>;
  /** Fetches raw bytes (a photo original). */
  fetchBytes(member: Member | null, path: string): Promise<{ status: number; bytes: Buffer; headers: Headers }>;
  close(): Promise<void>;
}

export async function createDatabase(): Promise<{ url: string; dbName: string; drop: () => Promise<void> }> {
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

/**
 * Ends a pool whose database is about to be dropped WITH (FORCE). Ending a pool resolves before every backend has exited,
 * and the FORCE drop terminates the rest (57P01); an idle client reports that as an 'error' on the pool, expected
 * here, never an uncaught exception (T12 review F13). Every test that drops a database ends its pools through this.
 */
export async function endPool(pool: pg.Pool): Promise<void> {
  pool.on("error", () => {});
  await pool.end();
}

/** The migrations up to and including a version, copied to a folder (the upgrade-path tests: a database as an older build left it). */
export function migrationsUpTo(upTo: number): { dir: string; remove: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "rooftec-mig-upto-"));
  for (const f of readdirSync(DEFAULT_MIGRATIONS_DIR)) if (/^\d{3}_[a-z0-9_]+\.sql$/.test(f) && Number(f.slice(0, 3)) <= upTo) copyFileSync(join(DEFAULT_MIGRATIONS_DIR, f), join(dir, f));
  return { dir, remove: () => rmSync(dir, { recursive: true, force: true }) };
}

/** A fresh, migrated database and its pool. `upTo` migrates only the files up to that version (the rest is the caller's to apply). */
export async function freshDatabase(options: { max?: number; upTo?: number } = {}) {
  const db = await createDatabase();
  const pool = new pg.Pool({ connectionString: db.url, max: options.max ?? 5 });
  if (options.upTo === undefined) await migrate(pool);
  else {
    const old = migrationsUpTo(options.upTo);
    try {
      await migrate(pool, old.dir);
    } finally {
      old.remove();
    }
  }
  const drop = async () => {
    await endPool(pool);
    await db.drop();
  };
  return { pool, dbName: db.dbName, url: db.url, drop };
}

function cookieFrom(res: Response): string {
  const set = res.headers.getSetCookie();
  return set.map((c) => c.split(";")[0]).join("; ");
}

/**
 * Two companies: A with an Owner/Admin, a Crew member and an Estimator, B with an Owner/Admin, all signed in.
 * engineSettings is the test seam for synthetic settings (T11, D9); rulesPack, for a synthetic rules pack (T13);
 * paymentSettings and paymentSeams, for synthetic payment settings and the payment test seams (T14).
 */
export async function createWorld(options: { upgrade?: { upTo: number; seed: (world: World) => Promise<void> }; blobs?: BlobStore; engineSettings?: EngineSettings; rulesPack?: RulesPack; paymentSettings?: PaymentSettings; paymentSeams?: PaymentSeams; city?: ApiOptions["city"] } = {}): Promise<World> {
  const db = await freshDatabase(options.upgrade ? { upTo: options.upgrade.upTo } : {});
  const { pool } = db;
  const app = express();
  const listener = app.listen(0);
  await new Promise<void>((resolve) => listener.once("listening", () => resolve()));
  const baseURL = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
  // As the server wires it (T12 review F12, server/runtime.ts): the API on rooftec_web, Better Auth on rooftec_auth,
  // both checked first.
  const blobDir = mkdtempSync(join(tmpdir(), "rooftec-blobs-"));
  const runtime = await startRuntime(pool, db.url, TEST_LOGIN_SECRET, { secret: TEST_AUTH_SECRET, baseURL }, {
    blobs: options.blobs ?? localDiskStore(blobDir),
    ...(options.engineSettings ? { engineSettings: options.engineSettings } : {}),
    ...(options.rulesPack ? { rulesPack: options.rulesPack } : {}),
    ...(options.paymentSettings ? { paymentSettings: options.paymentSettings } : {}),
    ...(options.paymentSeams ? { paymentSeams: options.paymentSeams } : {}),
    ...(options.city ? { city: options.city } : {}),
  });
  const { auth } = runtime;
  app.use("/api", runtime.router);

  const raw = async (method: string, path: string, body: unknown, cookie: string | null, extra: Record<string, string> = {}) => {
    const res = await fetch(`${baseURL}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: baseURL, ...(cookie ? { cookie } : {}), ...extra },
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
  const estimatorA = await member(companyA, "estimator", "estimator-a@company-a.test");
  const ownerB = await member(companyB, "owner_admin", "owner-b@company-b.test");

  const world: World = {
    pool,
    requests: runtime.requests,
    authPool: runtime.authPool,
    dbUrl: db.url,
    runtime,
    auth,
    baseURL,
    dbName: db.dbName,
    companyA,
    companyB,
    ownerA,
    crewA,
    estimatorA,
    ownerB,
    blobDir,
    addMember: (companyId, role, email) => member(companyId, role, email),
    request: async (m, method, path, body, headers) => {
      const r = await raw(method, path, body, m?.cookie ?? null, headers);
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
      await endPool(runtime.requests);
      await endPool(runtime.authPool);
      await db.drop();
      rmSync(blobDir, { recursive: true, force: true });
    },
  };
  // An upgrade-path world: the database was migrated only up to a version; the caller makes what that build would have left, then the rest is applied.
  if (options.upgrade) {
    await options.upgrade.seed(world);
    await migrate(pool);
  }
  return world;
}

/**
 * A second runtime on the same database (a restart, or a different seam set): its own listener on port 0, API pools and
 * Better Auth. request() signs the member in on that runtime once and sends its own origin. close() ends its listener and pools.
 */
export async function runtimeOn(w: World, apiOptions: ApiOptions = {}, authExtra: { ownerOnly?: boolean } = {}) {
  const app = express();
  const listener = app.listen(0);
  await new Promise<void>((resolve) => listener.once("listening", () => resolve()));
  const baseURL = `http://127.0.0.1:${(listener.address() as AddressInfo).port}`;
  const runtime = await startRuntime(w.pool, w.dbUrl, TEST_LOGIN_SECRET, { secret: TEST_AUTH_SECRET, baseURL, ...authExtra }, { blobs: localDiskStore(w.blobDir), ...apiOptions });
  app.use("/api", runtime.router);
  const cookies = new Map<string, string>();
  const cookieOf = async (m: Member): Promise<string> => {
    const cached = cookies.get(m.email);
    if (cached) return cached;
    const res = await fetch(`${baseURL}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseURL },
      body: JSON.stringify({ email: m.email, password: m.password }),
    });
    if (res.status !== 200) throw new Error(`sign-in on the second runtime failed: ${res.status}`);
    const cookie = cookieFrom(res);
    cookies.set(m.email, cookie);
    return cookie;
  };
  return {
    baseURL,
    runtime,
    /** The member's signed-in cookie on this runtime (for a test that calls a service with its own requester). */
    cookieFor: cookieOf,
    async request(m: Member | null, method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
      const cookie = m ? await cookieOf(m) : null;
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
      return { status: res.status, body: parsed as any };
    },
    async close(): Promise<void> {
      await new Promise<void>((resolve) => listener.close(() => resolve()));
      await endPool(runtime.requests);
      await endPool(runtime.authPool);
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

/** A new Project (and Property) for company A or B, made by its Owner/Admin. */
export async function newProject(world: World, owner: Member, addressLine: string, where: { state?: string; lat?: number; lng?: number } = {}, headers: Record<string, string> = {}): Promise<{ projectId: string; propertyId: string }> {
  const r = await world.request(owner, "POST", "/api/projects", {
    idempotencyKey: `project-${randomBytes(8).toString("hex")}`,
    workType: "replacement",
    leadSource: "phone_call",
    nextAction: "Measure the roof",
    nextActionDue: "2026-11-12",
    // A60a: a property with no point and no state has no area (unknown); a test that needs one says where the property is.
    property: { addressLine, city: "Sioux Falls", ...where },
  }, headers);
  if (r.status !== 201) throw new Error(`project: ${r.status} ${JSON.stringify(r.body)}`);
  // A15: the world's Sales member sold the jobs these helpers build, so his quote and agreement reads open (own job); tests of the scope name other sellers.
  if (owner === world.ownerA) await world.pool.query("update project set sold_by = $2 where id = $1", [r.body.project.id, world.estimatorA.userId]);
  return { projectId: r.body.project.id, propertyId: r.body.project.property_id };
}

/** A synthetic roof as the T11 fixtures describe it: areas in sq ft, edges in inches, pitch in rise per 12. */
export interface RoofSpec {
  structures: Array<{ id: string; name: string; kind: string; edges?: Partial<Record<string, string>>; counts?: Partial<Record<string, string>> }>;
  sections: Array<{
    id: string;
    structureId: string;
    name: string;
    system: string | null;
    stories: number | null;
    layers: number | null;
    pitch: string | { low: string; high: string; highInclusive: boolean } | null;
    roofSqFt?: string;
    roofLabel?: "measured" | "entered";
    roofIncludesWaste?: boolean;
    plan?: { sqFt: string; edge?: string };
    excluded?: string;
  }>;
}

export interface BuiltRoof {
  projectId: string;
  propertyId: string;
  structures: Record<string, string>;
  sections: Record<string, string>;
}

/**
 * Builds a roof through the API: a Project by company A's owner, then structures, sections, exclusions, areas,
 * edges and counts by `measurer` (an Owner/Admin or an Estimator). Fails loudly on any refused step.
 */
export async function buildRoof(world: World, measurer: Member, addressLine: string, spec: RoofSpec, owner: Member = world.ownerA, headers: Record<string, string> = {}): Promise<BuiltRoof> {
  const { projectId, propertyId } = await newProject(world, owner, addressLine, {}, headers);
  // A15: a Sales person who measures a job is its seller, so the quote routes open its amounts to him (own job).
  await world.pool.query(
    "update project set sold_by = $2 where id = $1 and exists (select 1 from membership m where m.user_id = $2 and m.company_id = project.company_id and m.role = 'estimator')",
    [projectId, measurer.userId],
  );
  const ok = async (method: string, path: string, body: unknown, expected = 201) => {
    const r = await world.request(measurer, method, path, body);
    if (r.status !== expected) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(r.body)}`);
    return r.body;
  };
  const structures: Record<string, string> = {};
  const sections: Record<string, string> = {};
  for (const st of spec.structures) structures[st.id] = (await ok("POST", `/api/properties/${propertyId}/structures`, { name: st.name, kind: st.kind })).id;
  for (const s of spec.sections) {
    const pitch =
      s.pitch === null
        ? {}
        : typeof s.pitch === "string"
          ? { pitch: s.pitch, pitchLabel: "measured", pitchSource: "synthetic pitch gauge" }
          : { pitchLow: s.pitch.low, pitchHigh: s.pitch.high, pitchHighInclusive: s.pitch.highInclusive, pitchLabel: "measured", pitchSource: "synthetic pitch gauge" };
    const made = await ok("POST", `/api/structures/${structures[s.structureId]}/sections`, {
      name: s.name,
      ...pitch,
      stories: s.stories,
      layers: s.layers,
      system: s.system,
    });
    sections[s.id] = made.id;
    if (s.excluded) await ok("PATCH", `/api/sections/${made.id}`, { excluded: true, exclusionReason: s.excluded, revision: made.revision }, 200);
    if (s.roofSqFt !== undefined) {
      await ok("POST", `/api/projects/${projectId}/measurements`, {
        sectionId: made.id,
        kind: "roof_area",
        value: s.roofSqFt,
        method: s.roofLabel === "entered" ? "typed_report_total" : "sloped_area_on_roof",
        source: s.roofLabel === "entered" ? "synthetic report total" : "synthetic tape on the roof",
        ...(s.roofIncludesWaste ? { includesWaste: true } : {}),
      });
    }
    if (s.plan !== undefined) {
      await ok("POST", `/api/projects/${projectId}/measurements`, {
        sectionId: made.id,
        kind: "plan_area",
        value: s.plan.sqFt,
        method: "footprint",
        footprintEdge: s.plan.edge ?? "walls",
        source: "synthetic footprint",
      });
    }
  }
  for (const st of spec.structures) {
    for (const [kind, inches] of Object.entries(st.edges ?? {})) {
      const n = BigInt(inches!);
      await ok("POST", `/api/projects/${projectId}/measurements`, {
        structureId: structures[st.id],
        kind,
        edge: { feet: (n / 12n).toString(), inches: (n % 12n).toString() },
        method: "tape",
        source: "synthetic tape",
      });
    }
    for (const [kind, count] of Object.entries(st.counts ?? {})) {
      await ok("POST", `/api/projects/${projectId}/measurements`, { structureId: structures[st.id], kind, count, method: "count", source: "synthetic count" });
    }
  }
  return { projectId, propertyId, structures, sections };
}

/**
 * A response body as JSON text with every UUID replaced by "<id>", for the checks that match a number or a word against
 * the whole body ("no price reaches Crew"). Ids are random hex and can spell a decimal number: on 2026-11-07 a section
 * id beginning 412405e2 matched /1240/ in the crew job view test, with nothing wrong in the code. Only ids are taken
 * out, so every name, label and number in the body is still checked.
 */
export function jsonWithoutIds(body: unknown): string {
  // Random-looking values that are not prices are taken out: ids, ISO timestamps (seconds and milliseconds such as "43.105Z" spell 43.10)
  // and epoch-millisecond strings of ten digits or more. A price or a number of cents is far shorter and stays checked.
  return JSON.stringify(body)
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g, "<time>")
    .replace(/"\d{10,}"/g, '"<ms>"');
}

/** Every key anywhere in a JSON value. */
export function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      keysOf(v, out);
    }
  }
  return out;
}
