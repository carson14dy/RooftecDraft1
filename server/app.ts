import { randomBytes } from "node:crypto";
import { open, unlink } from "node:fs/promises";

import { DEV_LEGAL_SEED } from "@rooftec/domain";
import { createRequestHandler } from "@react-router/express";
import express from "express";
import type pg from "pg";
import { RouterContextProvider } from "react-router";

import { CREW_RETURN_COOKIE, crewDocumentRedirect } from "../app/lib/launch";
import { viewerSource } from "../app/lib/viewer";

import { type BundleChoice, type BundleResult, recordBundleExport, writeBundle } from "./bundle-export";
import { importBundle, type ImportDeps, type ImportSummary } from "./bundle-import";
import { authOptionsFromEnv, createAuth, INVITE_TTL_MS, inviteUser, resolveActor } from "./auth";
import { type BackupOutcome, holdSnapshot, markDurable, startBackupRun } from "./backups";
import { type BlobStore, blobStoreFromEnv } from "./blob";
import { createPool, getOwnerPool } from "./db";
import { ownerReadsAllCompanies } from "./owner-reach";
import { loginSecretFromEnv, parseDatabaseUrl } from "./db-logins";
import { frameGuard } from "./frame-guard";
import { checkHealth, type Queryable } from "./health";
import { headersOf } from "./http";
import { migrate, type MigrationResult } from "./migrate";
import { recordBackupFinish } from "./notifications";
import { type ClearedLocks, clearSignInLocks } from "./sign-in-lock";
import { compareFacts, type DatabaseFacts, reconcile } from "./reconcile";
import { resumePayments } from "./payments";
import { daysBetween, importMeshDay, importSpcDay, importSpcYear, listStormRegions, ownRegionBox, SERVICE_AREA } from "./storm/import";
import { areaFields, insertArea } from "./areas";
import { importStructures } from "./buildings/import";
import { noticeStormDay } from "./map/watched";
import { type Runtime, startRuntime } from "./runtime";
import { type AddOutcome, addSampleJob, type RemoveOutcome, removeSampleJob, signedSessionCookie, withRequester } from "./sample-job";
import { readViewer } from "./viewer";

export { frameGuard } from "./frame-guard";
export { startJobs } from "./jobs";
export { summaryLines } from "./bundle-import";

let api: Promise<express.Router | null> | null = null;
/** The request and sign-in logins' pools, Better Auth and the API (T12 review F12), once built. */
let runtime: Runtime | null = null;

/**
 * The API, built once the schema exists: Better Auth checks its tables when it is created and keeps the
 * answer, so it must come after the migrations. The owner migrates and prepares the runtime logins; requests then run
 * on rooftec_web and Better Auth on rooftec_auth, each checked before use (server/runtime.ts, server/db-logins.ts). A
 * failed attempt is forgotten, so the next request retries. It migrates again itself, so a Vite reload of this module
 * rebuilds correctly.
 */
function ensureApi(): Promise<express.Router | null> {
  api ??= (async () => {
    const owner = getOwnerPool();
    if (!owner) return null;
    const secret = loginSecretFromEnv();
    const authOptions = authOptionsFromEnv();
    await migrate(owner);
    runtime = await startRuntime(owner, process.env.DATABASE_URL!, secret, authOptions);
    // my_companies() and add_company() (migration 035) run as the owner and read across companies: say so when it cannot.
    if (!(await ownerReadsAllCompanies(owner))) {
      console.error("the owner login is neither superuser nor BYPASSRLS: the company list and add-a-company (migration 035) will not work");
    }
    return runtime.router;
  })().catch((error: unknown) => {
    api = null;
    throw error;
  });
  return api;
}

const migrationSummary = (result: MigrationResult) =>
  result.applied.length ? `applied ${result.applied.join(", ")}` : `up to date (${result.skipped.length} migrations)`;

/**
 * Applies pending migrations (db/migrations), then builds the API on the runtime logins. The server runs this before
 * it listens. In production, a missing or unsafe ROOFTEC_DB_LOGIN_SECRET stops it before any database contact, and
 * a runtime login that holds more than it should stops it after the check (T12 review F12).
 */
export async function prepareDatabase(): Promise<string> {
  const owner = getOwnerPool();
  if (!owner) return "no database configured";
  loginSecretFromEnv();
  const result = await migrate(owner);
  await ensureApi();
  return `${migrationSummary(result)}; requests as rooftec_web, sign-in as rooftec_auth`;
}

/**
 * The start-up resume (T14, plan section 7): every inbound payment row that was received but not applied (a stop, a
 * crash or a killed backend between the two transactions) is applied now, through the signed request role as its
 * recorder. The server runs this after it listens, so a resume that waits on a lock never stops it serving. No queue
 * and no new login: the owner pool only finds the rows.
 */
export async function resumePaymentsAtStart(): Promise<string> {
  const owner = getOwnerPool();
  if (!owner) return "no database configured";
  await ensureApi();
  if (!runtime) return "not ready";
  if (!(await ownerReadsAllCompanies(owner))) {
    const message =
      "payments resume skipped: the owner login is neither superuser nor BYPASSRLS, so it cannot list waiting payments across companies; open each Payments page and press Resume";
    console.error(message);
    return message;
  }
  const r = await resumePayments(owner, runtime.requests);
  return `applied ${r.applied}, waiting ${r.waiting}`;
}

/** Applies pending migrations as the owner, and nothing else: `node server/cli.js migrate`. */
export async function migrateDatabase(): Promise<string> {
  const owner = getOwnerPool();
  if (!owner) return "no database configured";
  return migrationSummary(await migrate(owner));
}

/**
 * Creates the first company and its Owner/Admin (server/cli.js bootstrap). Returns a one-time
 * set-password token for a new owner; an email that already has an account gets none (existingAccount) and signs in
 * with its own password. There is no public sign-up (G11).
 */
export async function bootstrapOwner(input: { company: string; email: string; name: string; devSeed?: boolean; area?: Record<string, unknown> }) {
  const pool = getOwnerPool();
  if (!pool) throw new Error("Set DATABASE_URL first.");
  // A60a: the optional first area, checked before anything is made. Without one the company has none.
  const area = input.area ? areaFields(input.area) : null;
  await migrate(pool);
  if (area && !(await pool.query("select 1 from pg_timezone_names where name = $1", [area.timeZone])).rows[0]) throw new Error(`area time zone: ${area.timeZone} is not an IANA time zone name.`);
  const auth = createAuth(pool, authOptionsFromEnv());
  const invite = await inviteUser(auth, input.email, input.name);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ id: string }>("insert into company (name) values ($1) returning id", [input.company.trim()]);
    const companyId = rows[0]!.id;
    await client.query("insert into membership (company_id, user_id, role) values ($1, $2, 'owner_admin')", [companyId, invite.userId]);
    if (area) await insertArea(client, companyId, area, true);
    // The development seed (A18b, 1.4j): test data. The legal name is generated, not a fact. No licence number.
    if (input.devSeed) {
      const s = DEV_LEGAL_SEED;
      const rows: [string, string | null, boolean][] = [["business_form", s.businessForm, false], ["legal_name", s.legalName, true], ["signer_name", s.signerName, false], ["signer_title", s.signerTitle, false]];
      for (const [field, value, generated] of rows) {
        await client.query("insert into company_legal_value (company_id, field, value, generated, created_by) values ($1, $2, $3, $4, $5)", [companyId, field, value, generated, invite.userId]);
      }
      await client.query("update company set legal_name = $2 where id = $1", [companyId, s.legalName]);
    }
    await client.query("commit");
    return { companyId, userId: invite.userId, setPasswordToken: invite.token, expiresAt: invite.expiresAt, existingAccount: invite.existingAccount };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * The Owner's password recovery (server/cli.js reset-password): a fresh one-time set-password token for an account that exists. The
 * user's earlier outstanding reset tokens are deleted first, so only the newest works. Using it sets the password and ends that
 * user's sessions (revokeSessionsOnPasswordReset). It runs on the owner pool, like bootstrapOwner, and sends no email.
 */
export async function resetPassword(input: { email: string }) {
  const pool = getOwnerPool();
  if (!pool) throw new Error("Set DATABASE_URL first.");
  await migrate(pool);
  const auth = createAuth(pool, authOptionsFromEnv());
  const ctx = await auth.$context;
  const found = await ctx.internalAdapter.findUserByEmail(input.email.trim().toLowerCase());
  if (!found?.user) throw new Error(`No account has the email ${input.email.trim()}.`);
  const userId = found.user.id;
  await pool.query("delete from auth_verification where identifier like 'reset-password:%' and value = $1", [userId]);
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  await ctx.internalAdapter.createVerificationValue({ identifier: `reset-password:${token}`, value: userId, expiresAt });
  return { userId, setPasswordToken: token, expiresAt };
}

/**
 * The Owner's recovery from a lost phone (cli two-factor-off): deletes the account's two-factor rows and turns "twoFactorEnabled" off, so
 * the next sign-in is email and password only. An unknown email is refused. It runs on the owner pool, like resetPassword, sends no email,
 * and does not touch the person's sessions or password.
 */
export async function twoFactorOff(input: { email: string }) {
  const pool = getOwnerPool();
  if (!pool) throw new Error("Set DATABASE_URL first.");
  await migrate(pool);
  const auth = createAuth(pool, authOptionsFromEnv());
  const ctx = await auth.$context;
  const found = await ctx.internalAdapter.findUserByEmail(input.email.trim().toLowerCase());
  if (!found?.user) throw new Error(`No account has the email ${input.email.trim()}.`);
  const userId = found.user.id;
  const client = await pool.connect();
  try {
    await client.query("begin");
    const removed = await client.query('delete from auth_two_factor where "userId" = $1', [userId]);
    await client.query('update auth_user set "twoFactorEnabled" = false where "id" = $1', [userId]);
    // A lost phone: no device trusted earlier may skip the code once it is turned on again, and every signed-in device signs in again.
    await client.query("delete from auth_verification where identifier like 'trust-device-%' and value = $1", [userId]);
    const ended = await client.query('delete from auth_session where "userId" = $1', [userId]);
    await client.query("commit");
    return { userId, removed: removed.rowCount ?? 0, sessionsEnded: ended.rowCount ?? 0 };
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/**
 * The Owner's recovery from a sign-in lock (cli clear-sign-in-locks): with an email, that email's lock and every address lock; without one,
 * every lock. Runs on the owner pool, like twoFactorOff, so it works when the Owner is the one locked out. No account is needed: the lock
 * is on the typed email, real or not.
 */
export async function clearSignInLocksNow(input: { email?: string }): Promise<ClearedLocks> {
  const pool = getOwnerPool();
  if (!pool) throw new Error("Set DATABASE_URL first.");
  await migrate(pool);
  return clearSignInLocks(pool, input.email);
}

/**
 * Add or remove the sample Missoula job as an Owner/Admin (cli sample-add, sample-remove; docs/briefs/sample2-missoula-job.md). The person is found by
 * email and must be an Owner/Admin; a short-lived Better Auth session is made for them, the same add or remove the Settings button runs goes through the API
 * with that session's signed cookie, and the session is deleted afterwards (even on a failure). `deps` is for tests: their runtime and owner pool.
 */
export async function sampleJobCommand(
  input: { action: "add" | "remove"; email: string; sourceDir?: string },
  deps: { owner?: pg.Pool; runtime?: Runtime } = {},
): Promise<AddOutcome | RemoveOutcome> {
  const owner = deps.owner ?? livePool();
  let rt = deps.runtime ?? null;
  if (!rt) {
    await migrate(owner);
    await ensureApi();
    rt = runtime;
  }
  if (!rt) throw new Error("The server's runtime is not ready.");
  const ctx = await rt.auth.$context;
  const found = await ctx.internalAdapter.findUserByEmail(input.email.trim().toLowerCase());
  if (!found?.user) throw new Error(`No account has the email ${input.email.trim()}.`);
  const member = await owner.query<{ role: string }>("select role from membership where user_id = $1 and revoked_at is null order by created_at limit 1", [found.user.id]);
  if (member.rows[0]?.role !== "owner_admin") throw new Error(`${input.email.trim()} is not an Owner or Admin, so the sample job is not ${input.action === "add" ? "added" : "removed"}.`);
  const session = await ctx.internalAdapter.createSession(found.user.id);
  try {
    const cookie = signedSessionCookie(ctx.authCookies.sessionToken.name, session.token, ctx.secret);
    return await withRequester(rt.router, cookie, (request): Promise<AddOutcome | RemoveOutcome> => (input.action === "add" ? addSampleJob(request, { ...(input.sourceDir ? { sourceDir: input.sourceDir } : {}), ownerPool: owner }) : removeSampleJob(request)));
  } finally {
    await ctx.internalAdapter.deleteSession(session.token).catch(() => undefined);
  }
}

/**
 * The project bundle as a file (cli export-bundle, docs/briefs/sample7-export-bundle.md). Like sampleJobCommand: the person is found by email and must be
 * an Owner/Admin, a short-lived session is made for them, the real Actor comes from that session's signed cookie, and the session is deleted afterwards
 * (even on a failure). The bundle is the same one the route streams, written to `out`. `deps` is for tests: their runtime and blob store.
 */
export async function exportBundleCommand(
  input: { email: string; out: string; sampleOnly?: boolean; projects?: string[] },
  deps: { owner?: pg.Pool; runtime?: Runtime; blobs?: BlobStore } = {},
): Promise<BundleResult & { path: string }> {
  const owner = deps.owner ?? livePool();
  let rt = deps.runtime ?? null;
  if (!rt) {
    await migrate(owner);
    await ensureApi();
    rt = runtime;
  }
  if (!rt) throw new Error("The server's runtime is not ready.");
  const ctx = await rt.auth.$context;
  const found = await ctx.internalAdapter.findUserByEmail(input.email.trim().toLowerCase());
  if (!found?.user) throw new Error(`No account has the email ${input.email.trim()}.`);
  const member = await owner.query<{ role: string }>("select role from membership where user_id = $1 and revoked_at is null order by created_at limit 1", [found.user.id]);
  if (member.rows[0]?.role !== "owner_admin") throw new Error(`${input.email.trim()} is not an Owner or Admin, so no bundle is exported.`);
  const choice: BundleChoice = input.projects?.length ? { scope: "projects", projectIds: input.projects } : { scope: input.sampleOnly ? "sample" : "all" };
  const session = await ctx.internalAdapter.createSession(found.user.id);
  try {
    const cookie = signedSessionCookie(ctx.authCookies.sessionToken.name, session.token, ctx.secret);
    const actor = await resolveActor(rt.auth, rt.requests, new Headers({ cookie }));
    if (!actor || actor.role !== "owner_admin") throw new Error("The session did not resolve to an Owner or Admin.");
    const cannotWrite = (e: unknown): Error => {
      const code = (e as NodeJS.ErrnoException | null)?.code;
      const why = code === "ENOENT" ? "the folder does not exist" : code === "EACCES" || code === "EPERM" ? "it is not allowed to write there" : code === "EISDIR" ? "that is a folder, not a file" : code === "ENOSPC" ? "the disk is full" : e instanceof Error ? e.message : String(e);
      return new Error(`Cannot write the bundle to ${input.out}: ${why}.`);
    };
    // Opened here, and its errors listened for: a bad path or a full disk is a plain message, not an uncaught crash.
    const handle = await open(input.out, "w").catch((e: unknown) => {
      throw cannotWrite(e);
    });
    let fileError: unknown = null;
    const file = handle.createWriteStream();
    file.on("error", (e) => {
      fileError = e;
    });
    let result: BundleResult;
    try {
      result = await writeBundle({ db: rt.requests, blobs: deps.blobs ?? blobStoreFromEnv() }, actor, choice, file);
    } catch (error) {
      file.destroy();
      await unlink(input.out).catch(() => undefined);
      throw fileError ? cannotWrite(fileError) : error;
    }
    try {
      await recordBundleExport(rt.requests, actor, choice, result);
    } catch (error) {
      console.error("bundle export audit failed", error);
      throw new Error(`The bundle was written to ${input.out}, but its audit row could not be saved (${error instanceof Error ? error.message : String(error)}). Treat the export as not recorded.`);
    }
    return { ...result, path: input.out };
  } finally {
    await ctx.internalAdapter.deleteSession(session.token).catch(() => undefined);
  }
}

/**
 * Loads a project bundle into the company of an Owner/Admin (cli import-bundle, docs/briefs/sample7-export-bundle.md part 2). The person is found by
 * email and must be an Owner or Admin with a live membership; the load runs as the database owner (server/bundle-import.ts) and needs no session.
 * `deps` is for tests: their owner pool and blob store, and the load's test seams.
 */
export async function importBundleCommand(
  input: { email: string; file: string },
  deps: { owner?: pg.Pool; blobs?: BlobStore; seams?: Pick<ImportDeps, "beforeCommit" | "afterUnpack" | "now"> } = {},
): Promise<ImportSummary> {
  const owner = deps.owner ?? livePool();
  if (!deps.owner) await migrate(owner);
  const email = input.email.trim().toLowerCase();
  const found = await owner.query<{ user_id: string; name: string; membership_id: string; company_id: string; role: string }>(
    `select u.id as user_id, u.name, m.id::text as membership_id, m.company_id::text as company_id, m.role::text as role
       from auth_user u join membership m on m.user_id = u.id where lower(u.email) = $1 and m.revoked_at is null order by (m.role = 'owner_admin') desc, m.created_at, m.id limit 1`,
    [email],
  );
  const who = found.rows[0];
  if (!who) throw new Error(`No account has the email ${input.email.trim()}.`);
  if (who.role !== "owner_admin") throw new Error(`${input.email.trim()} is not an Owner or Admin, so no bundle is loaded.`);
  return importBundle(owner, input.file, { companyId: who.company_id, userId: who.user_id, membershipId: who.membership_id, name: who.name, email }, { blobs: deps.blobs ?? blobStoreFromEnv(), ...deps.seams });
}

/** A database name on the same server as DATABASE_URL, or a full connection URL, as a URL. */
function databaseUrl(target: string): string {
  const source = process.env.DATABASE_URL;
  if (!source) throw new Error("Set DATABASE_URL first.");
  if (target.includes("://")) return target;
  const u = parseDatabaseUrl(source);
  u.pathname = `/${target}`;
  return u.toString();
}

/** Runs `fn` with a one-connection pool on another database (a restored copy). */
async function withDatabase<T>(target: string, fn: (pool: pg.Pool) => Promise<T>): Promise<T> {
  const pool = createPool(databaseUrl(target), { name: "rooftec-restore-check", max: 1 });
  try {
    return await fn(pool);
  } finally {
    await pool.end();
  }
}

/**
 * Reconciles a restored database against the live one (the P01 check). `target` is a database name on the
 * same server as DATABASE_URL, or a full connection URL.
 */
export async function reconcileDatabases(target: string) {
  const source = getOwnerPool();
  if (!source) throw new Error("Set DATABASE_URL first.");
  return withDatabase(target, (restored) => reconcile(source, restored));
}

/** Reconciles a restored database against the facts saved with its backup (ops/backup/restore-check.sh). */
export async function reconcileWithFacts(facts: DatabaseFacts, target: string) {
  if (facts?.format !== "rooftec-database-facts/1") throw new Error("That is not a Rooftec facts file.");
  return withDatabase(target, (restored) => compareFacts(facts, restored));
}

// ---------- the nightly backup's steps (ops/backup/backup.sh, through server/cli.js) ----------
function livePool() {
  const pool = getOwnerPool();
  if (!pool) throw new Error("Set DATABASE_URL first.");
  return pool;
}

export async function backupStart(): Promise<string> {
  await migrate(livePool());
  return startBackupRun(livePool());
}

export async function backupSnapshot(emit: (line: string) => void, released: Promise<void>): Promise<void> {
  await holdSnapshot(livePool(), emit, released);
}

export async function backupFinish(id: string, outcome: BackupOutcome): Promise<void> {
  await recordBackupFinish(livePool(), id, outcome);
}

export async function markPhotosDurable(ids: string[]): Promise<number> {
  return markDurable(livePool(), ids);
}

/**
 * The shared building index (MX1; server/cli.js buildings-import): every USA Structures building in the service area,
 * named fields only, page by page. `release` names the source's data date, shown with the dots.
 */
export async function importBuildings(release: string, emit: (line: string) => void) {
  const pool = livePool();
  await migrate(pool);
  return importStructures(pool, SERVICE_AREA, release, fetch, emit);
}

/** What importStorms reaches out to; tests pass their own (the importers hit the network, the pool is the live owner pool). */
export interface StormImportDeps {
  pool?: pg.Pool;
  importSpcDay?: typeof importSpcDay;
  importMeshDay?: typeof importMeshDay;
  importSpcYear?: typeof importSpcYear;
}

/**
 * Storm imports (MX3; server/cli.js storms-import): NOAA SPC daily reports and MRMS MESH daily maxima for each day
 * from `from` to `to`, and SPC database years, into the shared storm tables. One line per source and day.
 * A41: after a daily-source day is stored, each company with a watched address near a hail report that day gets one
 * notice (server/map/watched.ts noticeStormDay), unless `notify` is false (--no-notify). SPC database years are
 * back-fills and never notify. A person starts this; no timer or queue entry does.
 */
export interface StormImportSummary {
  /** Reports the SPC sources stored (years and days). */
  reports: number;
  /** MESH days stored. */
  meshDays: number;
  /** Source-days that answered "unavailable": shown as such, never as "no storms". */
  unavailable: number;
}

export async function importStorms(
  // `region` (A60e, the Settings button): fetch only that data region; no key = every region some area names, as the command does.
  input: { from?: string; to?: string; years?: number[]; sources: string[]; notify?: boolean; region?: string },
  emit: (line: string) => void,
  deps: StormImportDeps = {},
): Promise<StormImportSummary> {
  const summary: StormImportSummary = { reports: 0, meshDays: 0, unavailable: 0 };
  const pool = deps.pool ?? livePool();
  await migrate(pool);
  const year = deps.importSpcYear ?? importSpcYear;
  const spcDay = deps.importSpcDay ?? importSpcDay;
  const meshDay = deps.importMeshDay ?? importMeshDay;
  const all = await listStormRegions(pool);
  // A button press fetches the region's own box (data_region.bbox), not the union with every area's box that the command uses.
  const own = input.region === undefined ? null : await ownRegionBox(pool, input.region);
  const regions = input.region === undefined ? all : all.filter((r) => r.key === input.region).map((r) => own ?? r);
  if (input.region !== undefined && regions.length === 0) throw new Error(`no area names the data region ${input.region}`);
  for (const y of input.years ?? []) {
    const r = await year(pool, y, fetch, regions);
    if (r.ok) summary.reports += r.stored;
    else summary.unavailable++;
    emit(`${r.source} ${r.day}: ${r.ok ? `${r.stored} reports in the service area` : `unavailable (${r.reason})`}`);
  }
  if (!input.from || !input.to) return summary;
  for (const day of daysBetween(input.from, input.to)) {
    let stored = false;
    if (input.sources.includes("spc_daily")) {
      const r = await spcDay(pool, day, fetch, regions);
      stored ||= r.ok;
      if (r.ok) summary.reports += r.stored;
      else summary.unavailable++;
      emit(`${r.source} ${r.day}: ${r.ok ? `${r.stored} reports in the service area` : `unavailable (${r.reason})`}`);
    }
    if (input.sources.includes("mesh")) {
      const r = await meshDay(pool, day, fetch, regions);
      stored ||= r.ok;
      if (r.ok) summary.meshDays++;
      else summary.unavailable++;
      emit(`${r.source} ${r.day}: ${r.ok ? "stored" : `unavailable (${r.reason})`}`);
    }
    if (stored && input.notify !== false) {
      const n = await noticeStormDay(pool, day);
      if (n > 0) emit(`storm day ${day}: ${n} ${n === 1 ? "company" : "companies"} told`);
    }
  }
  return summary;
}


export const app = express();

// No answer of this app is ever framed by another page (T13 anti-framing): first, before every route below.
app.use(frameGuard);

/** Stands in for the request pool before the API is built: reported as "unavailable". */
const notReady: Queryable = { query: () => Promise.reject(new Error("the request login is not ready")) };

// Liveness and database check. Reports the database and PostGIS state; never a secret. The query runs on the request
// login (rooftec_web, Runtime.health), so "db":"ok" also proves that login connects with its derived password;
// tests/e2e/f12-wiring.spec.ts checks which login ran it.
app.get("/healthz", async (_req, res) => {
  if (!getOwnerPool()) {
    res.status(200).json(await checkHealth(null));
    return;
  }
  await ensureApi().catch(() => undefined);
  res.status(200).json(runtime ? await runtime.health() : await checkHealth(notReady));
});

app.use("/api", async (req, res, next) => {
  try {
    const router = await ensureApi();
    if (!router) {
      res.status(503).json({ error: "no_database", message: "The database is not configured." });
      return;
    }
    router(req, res, next);
  } catch (error) {
    next(error);
  }
});

// Owner 7 (Carson, 2026-12-15: no cream screen on the Owner's launch): the Owner's document request for /crew is a 302 to
// the office before any HTML, unless the phone says photos are waiting (cookie). Anything else, or any error, falls
// through to the crew page, which keeps its own client check.
app.get("/crew", async (req, res, next) => {
  try {
    if (!getOwnerPool()) return next();
    await ensureApi();
    if (!runtime) return next();
    const viewer = await readViewer(runtime.auth, runtime.requests, headersOf(req));
    const q = req.originalUrl.indexOf("?");
    const search = q < 0 ? "" : req.originalUrl.slice(q);
    const target = crewDocumentRedirect(viewer?.role, search, req.headers.cookie);
    if (!target) return next();
    res.set("cache-control", "no-store");
    // The way back if the office finds photos waiting that the cookie did not show (app/lib/launch.ts, takeCrewReturn).
    res.cookie(CREW_RETURN_COOKIE, `/crew${search}`, { path: "/", maxAge: 60_000, sameSite: "lax" });
    res.redirect(302, target);
  } catch {
    next();
  }
});

// The pages' router context (A4): the office layout's loader reads the signed-in person through it, once per page
// load (app/routes/_office.tsx). Read only when asked, so a page outside the office reads nothing; without a database
// (the sample test build) nobody is signed in.
app.use(
  createRequestHandler({
    build: () => import("virtual:react-router/server-build"),
    getLoadContext: (req) =>
      new RouterContextProvider(
        new Map([
          [
            viewerSource,
            async () => {
              if (!(await ensureApi().catch(() => null)) || !runtime) return null;
              return readViewer(runtime.auth, runtime.requests, headersOf(req));
            },
          ],
        ]),
      ),
  }),
);
