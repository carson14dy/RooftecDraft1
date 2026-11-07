import { spawnSync } from "node:child_process";

import { expect, test } from "@playwright/test";

// T12 review F12: in production the server refuses to start without a usable ROOFTEC_DB_LOGIN_SECRET, and it refuses
// before any database contact. DATABASE_URL points at a closed port (9, on loopback), so a server that tried the
// database first would fail differently. Needs no database; build/ comes from the webServer step.

function startProduction(secret: string | null) {
  const env: NodeJS.ProcessEnv = { ...process.env, NODE_ENV: "production", DATABASE_URL: "postgres://rooftec@127.0.0.1:9/none" };
  // Removed, never set to undefined: a child's environment would carry the string "undefined".
  delete env.ROOFTEC_DB_LOGIN_SECRET;
  if (secret !== null) env.ROOFTEC_DB_LOGIN_SECRET = secret;
  return spawnSync("node", ["server/index.js", "--port=3199"], { env, timeout: 30_000, encoding: "utf8" });
}

test("refuses to start in production without ROOFTEC_DB_LOGIN_SECRET, before touching the database", () => {
  const run = startProduction(null);
  expect(run.status, "it exited on its own, not at the timeout").not.toBeNull();
  expect(run.status).not.toBe(0);
  expect(run.stderr).toContain("ROOFTEC_DB_LOGIN_SECRET is missing");
  expect(run.stderr).toContain("openssl rand -hex 32");
  expect(run.stderr).not.toMatch(/ECONNREFUSED/);
  expect(run.stdout).not.toContain("listening");
});

test("refuses a ROOFTEC_DB_LOGIN_SECRET shorter than 32 characters", () => {
  const run = startProduction("0123456789");
  expect(run.status).not.toBeNull();
  expect(run.status).not.toBe(0);
  expect(run.stderr).toContain("ROOFTEC_DB_LOGIN_SECRET is shorter than 32 characters");
  expect(run.stderr).not.toMatch(/ECONNREFUSED/);
});
