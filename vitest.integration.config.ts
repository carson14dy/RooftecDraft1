import { defineConfig } from "vitest/config";

// Database tests (T4, T5): need TEST_DATABASE_URL, a PostgreSQL server with PostGIS where the user may
// create databases. Each file makes and drops its own database. `npm run test:integration`.
export default defineConfig({
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
