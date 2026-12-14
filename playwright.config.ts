import { randomBytes } from "node:crypto";

import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

// The webServer runs in production mode, which needs ROOFTEC_DB_LOGIN_SECRET whenever DATABASE_URL is set (T12 review
// F12). Unless one is set, a random one is made for this run, before the webServer starts (it and the workers inherit
// it). The logins are cluster-wide: a server on the same PostgreSQL with another secret loses its new connections.
process.env.ROOFTEC_DB_LOGIN_SECRET ??= randomBytes(32).toString("hex");
// The screen tests sign in as every role, so the owner-only mode (server/auth.ts) is off for them; the server defaults to on.
process.env.ROOFTEC_OWNER_ONLY ??= "off";

export default defineConfig({
  testDir: "tests/e2e",
  // The canvas check suite has its own configuration and server (tests/e2e/canvas-gate/playwright.config.ts; A3).
  testIgnore: ["canvas-gate/**"],
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${PORT}` },
  webServer: {
    command: `npm run build && node server/index.js --port=${PORT}`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
