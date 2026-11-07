import { PgBoss } from "pg-boss";

export interface Jobs {
  status: "started" | "off";
  stop(): Promise<void>;
}

/**
 * Starts the pg-boss workers in this process (G1). No queues are registered yet;
 * later tasks add them. Without DATABASE_URL the job runner stays off.
 *
 * pg-boss stays on the database owner (DATABASE_URL) for now (T12 review F12): it takes no request input, and a
 * restore with pg_restore --no-owner would hand its schema back to the owner anyway. The first task that adds a queue
 * gives it a login of its own. Job handlers do tenant work only through withTenant on the request pool.
 */
export async function startJobs(): Promise<Jobs> {
  const url = process.env.DATABASE_URL;
  if (!url) return { status: "off", stop: async () => {} };
  const boss = new PgBoss(url);
  boss.on("error", (error: unknown) => console.error("pg-boss error", error));
  await boss.start();
  return { status: "started", stop: () => boss.stop() };
}
