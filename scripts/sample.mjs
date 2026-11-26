// The sample test build (plan 1.3, Stage 1): the real app's server and router serving the 28 design screens at the
// plan 1.2 addresses on the design's sample data. Never the production build: it builds into .sample-build/ (git- and
// docker-ignored) from app/sample/, and the production build (build/, app/) never imports any of it.
//
//   node scripts/sample.mjs build            react-router build with ROOFTEC_TEST_BUILD=sample, into .sample-build/
//   node scripts/sample.mjs start [--port=n] serve .sample-build/ with server/index.js (Express, as npm start does)
//   node scripts/sample.mjs dev [--port=n]   the development server on app/sample, with hot reload
//
// The sample screens run on the design's sample data and need no database: start and dev never load .env, and the
// child process gets no database address or database login secret (as tests/sample/smoke.mjs does), so a .env on
// this machine can never point the sample build at a real database.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("..", import.meta.url));
const bin = fileURLToPath(new URL("../node_modules/@react-router/dev/bin.cjs", import.meta.url));

/** Variables the sample child never receives: the database address and the database login secret. */
export const DROPPED = ["DATABASE_URL", "ROOFTEC_DB_LOGIN_SECRET"];

/** The child's environment: this process's, with the sample switch on and the database variables removed. */
export function childEnv(base = process.env) {
  const env = { ...base, ROOFTEC_TEST_BUILD: "sample" };
  for (const k of DROPPED) delete env[k];
  return env;
}

/** The node arguments for one command, or null for an unknown one. No command names an env file. */
export function nodeArgs(cmd, rest = []) {
  switch (cmd) {
    case "build":
      return [bin, "build"];
    case "start":
      return ["server/index.js", "--build-dir=.sample-build", ...rest];
    case "dev":
      return ["server/index.js", "--dev", ...rest];
    default:
      return null;
  }
}

function main(argv) {
  const [cmd, ...rest] = argv;
  const args = nodeArgs(cmd, rest);
  if (!args) {
    console.error("Usage: node scripts/sample.mjs build | start [--port=n] | dev [--port=n]");
    return 2;
  }
  if (cmd === "start" && !existsSync(new URL("../.sample-build/server/index.js", import.meta.url))) {
    console.error("No sample build: run npm run sample:build first.");
    return 1;
  }
  return spawnSync(process.execPath, args, { cwd: repo, env: childEnv(), stdio: "inherit" }).status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
