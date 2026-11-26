// The sample test build (plan 1.3, Stage 1): the real app's server and router serving the 28 design screens at the
// plan 1.2 addresses on the design's sample data. Never the production build: it builds into .sample-build/ (git- and
// docker-ignored) from app/sample/, and the production build (build/, app/) never imports any of it.
//
//   node scripts/sample.mjs build            react-router build with ROOFTEC_TEST_BUILD=sample, into .sample-build/
//   node scripts/sample.mjs start [--port=n] serve .sample-build/ with server/index.js (Express, as npm start does)
//   node scripts/sample.mjs dev [--port=n]   the development server on app/sample, with hot reload
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const [cmd, ...rest] = process.argv.slice(2);
const env = { ...process.env, ROOFTEC_TEST_BUILD: "sample" };
const node = (args) => spawnSync(process.execPath, args, { cwd: repo, env, stdio: "inherit" }).status ?? 1;
const bin = fileURLToPath(new URL("../node_modules/@react-router/dev/bin.cjs", import.meta.url));

let status;
switch (cmd) {
  case "build":
    status = node([bin, "build"]);
    break;
  case "start":
    if (!existsSync(new URL("../.sample-build/server/index.js", import.meta.url))) {
      console.error("No sample build: run npm run sample:build first.");
      status = 1;
      break;
    }
    status = node(["--env-file-if-exists=.env", "server/index.js", "--build-dir=.sample-build", ...rest]);
    break;
  case "dev":
    status = node(["--env-file-if-exists=.env", "server/index.js", "--dev", ...rest]);
    break;
  default:
    console.error("Usage: node scripts/sample.mjs build | start [--port=n] | dev [--port=n]");
    status = 2;
}
process.exit(status);
