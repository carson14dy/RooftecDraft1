// The canvas check suite's own Playwright configuration (A3; plan 1.5, gate 2): `npm run canvas-gate`. It serves the
// sample test build (.sample-build/, npm run sample:build) through the app's own server with no database. The main
// end-to-end configuration (playwright.config.ts) leaves this folder out. CI runs it in the canvas job, in the pinned
// browser image.
import { defineConfig } from "@playwright/test";

import { parseShard, runsPopupSuite } from "./shard";

const PORT = 3201;

export default defineConfig({
  testDir: ".",
  // The canvas checks, and the popup behaviour of the office frame (A5). The popup suite runs once: unsharded, or in the
  // last shard (CANVAS_GATE_SHARD=k/N, shard.ts); the spec itself crawls only its shard's pages.
  testMatch: runsPopupSuite(parseShard(process.env.CANVAS_GATE_SHARD)) ? /(canvas-gate|a5-popups)\.spec\.ts$/ : /canvas-gate\.spec\.ts$/,
  outputDir: "../../../test-results/canvas-gate",
  forbidOnly: !!process.env.CI,
  reporter: "list",
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${PORT}`, browserName: "chromium" },
  webServer: {
    command: `node scripts/sample.mjs start --port=${PORT}`,
    cwd: "../../..",
    url: `http://127.0.0.1:${PORT}/test`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
