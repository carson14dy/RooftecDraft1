import type { Config } from "@react-router/dev/config";

// Server rendering through the one Express process (G1). The full route list ships with each page, so a page
// opened offline (the crew page, T8) never asks the server which routes exist.
//
// ROOFTEC_TEST_BUILD=sample builds the sample test build instead (plan 1.3, Stage 1; scripts/sample.mjs): the same
// server and router, with the app directory app/sample (the 28 design screens at the plan 1.2 addresses on the
// design's sample data) and its own output folder, so it can never be mistaken for, or overwrite, the production
// build in build/.
const sample = process.env.ROOFTEC_TEST_BUILD === "sample";

export default {
  ssr: true,
  routeDiscovery: { mode: "initial" },
  ...(sample ? { appDirectory: "app/sample", buildDirectory: ".sample-build" } : {}),
} satisfies Config;
