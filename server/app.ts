import { createRequestHandler } from "@react-router/express";
import express from "express";

import { createApi } from "./api";
import { authOptionsFromEnv, createAuth, inviteUser } from "./auth";
import { getPool } from "./db";
import { checkHealth } from "./health";
import { migrate } from "./migrate";
import { reconcile } from "./reconcile";

export { startJobs } from "./jobs";

let api: Promise<express.Router | null> | null = null;

/**
 * The API, built once the schema exists: Better Auth checks its tables when it is created and keeps the
 * answer, so it must come after the migrations. A failed attempt is forgotten, so the next request retries.
 */
function ensureApi(): Promise<express.Router | null> {
  api ??= (async () => {
    const pool = getPool();
    if (!pool) return null;
    await migrate(pool);
    return createApi(pool, createAuth(pool, authOptionsFromEnv()));
  })().catch((error: unknown) => {
    api = null;
    throw error;
  });
  return api;
}

/** Applies pending migrations (db/migrations), then builds the API. The server runs this before it listens. */
export async function prepareDatabase(): Promise<string> {
  const pool = getPool();
  if (!pool) return "no database configured";
  const result = await migrate(pool);
  await ensureApi();
  return result.applied.length ? `applied ${result.applied.join(", ")}` : `up to date (${result.skipped.length} migrations)`;
}

/**
 * Creates the first company and its Owner/Admin (server/cli.js bootstrap). Returns a one-time
 * set-password token for the owner; there is no public sign-up (G11).
 */
export async function bootstrapOwner(input: { company: string; email: string; name: string }) {
  const pool = getPool();
  if (!pool) throw new Error("Set DATABASE_URL first.");
  await migrate(pool);
  const auth = createAuth(pool, authOptionsFromEnv());
  const invite = await inviteUser(auth, input.email, input.name);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const { rows } = await client.query<{ id: string }>("insert into company (name) values ($1) returning id", [input.company.trim()]);
    const companyId = rows[0]!.id;
    await client.query("insert into membership (company_id, user_id, role) values ($1, $2, 'owner_admin')", [companyId, invite.userId]);
    await client.query("commit");
    return { companyId, userId: invite.userId, setPasswordToken: invite.token, expiresAt: invite.expiresAt };
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Reconciles a restored database against the live one (ops/backup/restore-check.sh). `target` is a database
 * name on the same server as DATABASE_URL, or a full connection URL.
 */
export async function reconcileDatabases(target: string) {
  const source = process.env.DATABASE_URL;
  if (!source) throw new Error("Set DATABASE_URL first.");
  const url = target.includes("://") ? target : (() => { const u = new URL(source); u.pathname = `/${target}`; return u.toString(); })();
  const { default: pg } = await import("pg");
  const [a, b] = [new pg.Pool({ connectionString: source, max: 1 }), new pg.Pool({ connectionString: url, max: 1 })];
  try {
    return await reconcile(a, b);
  } finally {
    await Promise.all([a.end(), b.end()]);
  }
}

export const app = express();

// Liveness and database check. Reports the database and PostGIS state; never a secret.
app.get("/healthz", async (_req, res) => {
  const health = await checkHealth(getPool());
  res.status(200).json(health);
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

app.use(
  createRequestHandler({
    build: () => import("virtual:react-router/server-build"),
  }),
);
