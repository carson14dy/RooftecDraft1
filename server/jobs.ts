import { PgBoss } from "pg-boss";

export interface Jobs {
  status: "started" | "off";
  stop(): Promise<void>;
}

/**
 * Starts the pg-boss workers in this process (G1). No queues are registered yet;
 * later tasks add them. Without DATABASE_URL the job runner stays off.
 */
export async function startJobs(): Promise<Jobs> {
  const url = process.env.DATABASE_URL;
  if (!url) return { status: "off", stop: async () => {} };
  const boss = new PgBoss(url);
  boss.on("error", (error: unknown) => console.error("pg-boss error", error));
  await boss.start();
  return { status: "started", stop: () => boss.stop() };
}
