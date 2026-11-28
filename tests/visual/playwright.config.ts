// The pixel gate's own Playwright configuration (A3; plan 1.5). Two projects:
//   gate    npm run visual: the app page against the committed reference pictures (CI runs it in the pinned image)
//   remake  npm run visual:remake, through tools/port/render-canvas.mjs only: renders the pinned design with the
//           design tool's runtime from design-ref/ and writes the reference pictures; it refuses to run otherwise.
// Both serve the sample test build (.sample-build/, npm run sample:build) through the app's own server with no
// database, as npm run sample:start does. The build is a production build of the test build (plan 1.5: the gate runs
// against a production build, so a build step that alters a style is caught).
import { defineConfig } from "@playwright/test";

import { LAUNCH_ARGS } from "./capture";

const PORT = 3200;

export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results/visual",
  forbidOnly: !!process.env.CI,
  reporter: "list",
  workers: 2,
  timeout: 120_000,
  use: { baseURL: `http://127.0.0.1:${PORT}`, browserName: "chromium", launchOptions: { args: LAUNCH_ARGS } },
  webServer: {
    // scripts/sample.mjs gives the server no database address or login secret, and refuses without a sample build.
    command: `node scripts/sample.mjs start --port=${PORT}`,
    cwd: "../..",
    url: `http://127.0.0.1:${PORT}/test`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: "gate", testMatch: /gate\.spec\.ts$/ },
    { name: "remake", testMatch: /remake\.spec\.ts$/ },
  ],
});
