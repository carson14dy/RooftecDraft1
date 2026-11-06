import { createRequestHandler } from "@react-router/express";
import express from "express";
import pg from "pg";
import { PgBoss } from "pg-boss";
// server/db.ts
var pool;
/** The shared connection pool, or null when DATABASE_URL is not set. */
function getPool() {
	if (pool !== void 0) return pool;
	const url = process.env.DATABASE_URL;
	pool = url ? new pg.Pool({
		connectionString: url,
		max: 5
	}) : null;
	return pool;
}
// server/health.ts
/**
* Reports whether the database answers and PostGIS is installed. The server is
* up whenever this runs, so `status` is always "ok"; `db` carries the database state.
*/
async function checkHealth(db) {
	if (!db) return {
		status: "ok",
		db: "not configured",
		postgis: null
	};
	try {
		const { rows } = await db.query("select postgis_lib_version() as postgis");
		const version = rows[0]?.postgis;
		return {
			status: "ok",
			db: "ok",
			postgis: typeof version === "string" ? version : null
		};
	} catch {
		return {
			status: "ok",
			db: "unavailable",
			postgis: null
		};
	}
}
// server/jobs.ts
/**
* Starts the pg-boss workers in this process (G1). No queues are registered yet;
* later tasks add them. Without DATABASE_URL the job runner stays off.
*/
async function startJobs() {
	const url = process.env.DATABASE_URL;
	if (!url) return {
		status: "off",
		stop: async () => {}
	};
	const boss = new PgBoss(url);
	boss.on("error", (error) => console.error("pg-boss error", error));
	await boss.start();
	return {
		status: "started",
		stop: () => boss.stop()
	};
}
// server/app.ts
var app = express();
app.get("/healthz", async (_req, res) => {
	const health = await checkHealth(getPool());
	res.status(200).json(health);
});
app.use(createRequestHandler({ build: () => import("./assets/server-build-Bg1ZNWpm.js") }));
export { app, startJobs };
