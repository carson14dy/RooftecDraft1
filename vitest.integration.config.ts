import { defineConfig } from "vitest/config";

// Database tests (T4, T5): need TEST_DATABASE_URL, a PostgreSQL server with PostGIS where the user is a superuser:
// migration 010 creates cluster-wide roles (rooftec_web, rooftec_auth) and each test world sets their passwords. Each
// file makes and drops its own database. `npm run test:integration`.
// Do not share the cluster with a running server whose ROOFTEC_DB_LOGIN_SECRET differs: the tests reset the logins'
// passwords, and that server's new connections would fail. Set the same ROOFTEC_DB_LOGIN_SECRET for both instead.
export default defineConfig({
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
