// Which CI jobs a run needs (A1c; Carson's yes of 2026-11-16 to question 26(b): "CI can skip untouched files").
//
// A pull request skips a job when none of that job's files changed. The Node 24 check and the stack check run on
// main only. The visual job runs on a pull request only when a screen, design, port-tool, style, office-frame or
// server file changed (A3, A4). The setup-file job (A52) runs on a pull request only when infra/, the setup-file check,
// its test, or one of the three files that pin the base images (Dockerfile, ops/postgis/Dockerfile,
// deploy/docker-compose.yml) changed.
// A push to main runs every job; the arm64 stack run on main runs only when a file that defines the
// database image or the app image changes. When the list of changed files cannot be worked out, every job runs.
// ci-main-dedupe: when the pull request merged by a push to main passed CI on exactly the code main now holds
// (scripts/ci-main-dedupe.mjs decides, and says why the chain stays sound), main skips the jobs a pull request runs
// (Node 26 checks, end-to-end, database, visual, canvas, setup files) and keeps the ones a pull request never runs
// (Node 24 checks with its port steps, the stack, the arm64 stack when an image file changed). Any doubt: every job.
//
//   git -c core.quotePath=false diff --no-renames --name-only <base> HEAD | node scripts/ci-changes.mjs --event pull_request
//   node scripts/ci-changes.mjs --event push --all       (the list of changed files is unknown)
//   node scripts/ci-changes.mjs --event push --deduped true   (main's pull request already passed this exact code)
//
// It prints what runs and why, and writes the outputs to $GITHUB_OUTPUT when that is set. Plain Node, no packages:
// the CI job runs it on the runner's own Node, before any install.
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** A change to one of these can change every job, so every group counts as changed. */
export const EVERY_JOB = [
  ".github/workflows/ci.yml",
  "scripts/ci-changes.mjs",
  "scripts/ci-main-dedupe.mjs",
  "scripts/ci-shards.mjs",
  "package.json",
  "package-lock.json",
  ".nvmrc",
  "tsconfig.json",
];

/** The files each job reads. An entry ending in "/" is a folder; "tests/*.ts" is a file directly in tests/. */
export const GROUPS = {
  // The database tests: server, database, migration, rule, backup and fixture files, and the database image.
  database: [
    "server/",
    "db/",
    "packages/",
    "fixtures/",
    "ops/backup/",
    "ops/postgis/",
    "tests/integration/",
    "tests/*.ts",
    "vitest.integration.config.ts",
  ],
  // The end-to-end job: the app, the server it runs, the database it starts, and the sample build and its smoke.
  // The sample build (app/sample/) imports the design boards, overrides and style sheets from draft/.
  e2e: [
    "app/",
    "draft/",
    "server/",
    "packages/",
    "db/",
    "fixtures/",
    "ops/postgis/",
    "public/",
    "tests/e2e/",
    "tests/sample/",
    "tests/*.ts",
    "scripts/sample.mjs",
    "playwright.config.ts",
    "react-router.config.ts",
    "vite.config.ts",
  ],
  // The port checks (port:verify-canvas, port:check): the pinned design, the port tool and everything it writes,
  // and the logo file whose hash port:verify-canvas checks.
  port: [
    "design/",
    "tools/port/",
    "app/ui/",
    "app/styles/",
    "fixtures/canvas/",
    "docs/tasks/A1b-port-report.md",
    "public/brand/rooftec-logo.png",
  ],
  // The visual job (A3; plan 1.5): the pixel gate and the canvas check suite on the sample test build. Screen, design,
  // port-tool and style files: the pinned design and the port tool, the generated screens, the bridge and the styles,
  // the sample registry, the sample build that serves them (it imports the boards and overrides from draft/), the
  // logo, and the gates themselves with their reference pictures. A4: the office frame drawn around every office
  // page (app/shell/, the office layout and the viewer it reads) and the server that serves the sample build. A5: the
  // kit's menus, sheets and toast and the springs the frame's popups use (app/kit/, app/motion/).
  visual: [
    "design/",
    "tools/port/",
    "app/ui/",
    "app/styles/",
    "app/sample/",
    "app/shell/",
    "app/kit/",
    "app/motion/",
    "app/routes/_office.tsx",
    "app/lib/viewer.ts",
    "server/",
    "fixtures/canvas/",
    "draft/",
    "public/brand/rooftec-logo.png",
    "scripts/sample.mjs",
    "react-router.config.ts",
    "vite.config.ts",
    "tests/visual/",
    "tests/e2e/canvas-gate/",
  ],
  // The setup-file job (A52): OpenTofu format, validate and the approved-setup check on infra/aws/, with no AWS
  // credentials. Its folder, the check and the check's own test. The check also reads the three files that pin the
  // base images (Dockerfile, ops/postgis/Dockerfile, deploy/docker-compose.yml), so a change to one of them runs it too.
  infra: [
    "infra/",
    "scripts/infra-check.mjs",
    "tests/unit/infra-check.test.ts",
    "Dockerfile",
    "ops/postgis/Dockerfile",
    "deploy/docker-compose.yml",
  ],
  // The arm64 stack run: the files that define the database image and the app image, including the package files
  // the app image installs from. Only these: a change to ci.yml, the change script, .nvmrc or tsconfig.json alone
  // runs the stack on x64 only.
  image: [
    "Dockerfile",
    ".dockerignore",
    "ops/compose.yaml",
    "ops/postgis/",
    "package.json",
    "package-lock.json",
    "packages/domain/package.json",
  ],
};

/**
 * Documents. A pull request that changes only these takes the short path: the Node 26 check runs only its steps
 * that read documents (constants, secret scan, licence list, unit tests), and every other job is skipped.
 */
export const DOCS = ["docs/", "*.md"];

/** True when `file` (a repository path) matches one pattern of the list. */
export function matches(file, patterns) {
  return patterns.some((p) => {
    if (p.endsWith("/")) return file.startsWith(p);
    if (p.startsWith("*")) return !file.includes("/") && file.endsWith(p.slice(1));
    const star = p.indexOf("/*");
    if (star !== -1) {
      const dir = p.slice(0, star + 1);
      return file.startsWith(dir) && !file.slice(dir.length).includes("/") && file.endsWith(p.slice(star + 2));
    }
    return file === p;
  });
}

const X64 = { runner: "ubuntu-latest", arch: "x64" };
const ARM64 = { runner: "ubuntu-24.04-arm", arch: "arm64" };

/**
 * What a run needs. `event` is the GitHub event name; `files` is the list of changed paths, or null when it is
 * not known; `deduped` is true only on a push to main whose pull request passed this exact code. Pure: no I/O.
 */
export function plan({ event, files, deduped = false }) {
  const list = Array.isArray(files) ? files.map((f) => f.trim()).filter(Boolean) : [];
  // A path git printed in quoted form ("design/caf\303\251.html", core.quotePath) matches no group: the list is
  // then not trusted, and every job runs.
  const known = list.length > 0 && !list.some((f) => f.startsWith('"'));
  const every = !known || list.some((f) => EVERY_JOB.includes(f));
  const touched = (name) => every || list.some((f) => matches(f, GROUPS[name]));
  const docsOnly = !every && list.every((f) => matches(f, DOCS));

  if (event === "pull_request") {
    return {
      checks: docsOnly ? "docs" : "full",
      nodes: [26],
      port: touched("port"),
      database: touched("database"),
      e2e: touched("e2e"),
      visual: touched("visual"),
      canvas: touched("visual"),
      infra: touched("infra"),
      stack: false,
      stackRunners: [],
      reason: !known ? "changed files unknown: every pull request job runs" : docsOnly ? "documents only: the short path" : "pull request: jobs whose files changed",
    };
  }
  // A push to main, or any other event: every job. The arm64 stack run only when an image file changed, or when the
  // list of changed files is not known.
  const image = !known || list.some((f) => matches(f, GROUPS.image));
  // Deduped (push to main only): the pull request's jobs are skipped; Node 24, the stack and the arm64 stack stay.
  const skip = event === "push" && deduped === true;
  return {
    checks: "full",
    nodes: skip ? [24] : [26, 24],
    port: true,
    database: !skip,
    e2e: !skip,
    visual: !skip,
    canvas: !skip,
    infra: !skip,
    stack: true,
    stackRunners: image ? [X64, ARM64] : [X64],
    reason: skip
      ? "main: its pull request already passed this exact code; only the jobs a pull request never runs"
      : event === "push"
        ? "main: every job"
        : `event ${event || "unknown"}: every job`,
  };
}

/** The `key=value` lines for $GITHUB_OUTPUT. */
export function outputs(p) {
  return [
    `checks=${p.checks}`,
    `nodes=${JSON.stringify(p.nodes)}`,
    `port=${p.port}`,
    `database=${p.database}`,
    `e2e=${p.e2e}`,
    `visual=${p.visual}`,
    `canvas=${p.canvas}`,
    `infra=${p.infra}`,
    `stack=${p.stack}`,
    `stack_runners=${JSON.stringify(p.stackRunners)}`,
  ];
}

function main(argv) {
  const at = argv.indexOf("--event");
  const event = at === -1 ? "" : argv[at + 1];
  let files = null;
  if (!argv.includes("--all")) {
    try {
      files = readFileSync(0, "utf8").split("\n").filter((l) => l.trim());
    } catch {
      files = null;
    }
  }
  const dd = argv.indexOf("--deduped");
  const p = plan({ event, files, deduped: dd !== -1 && argv[dd + 1] === "true" });
  const lines = outputs(p);
  console.log(`${p.reason} (${files ? files.length : "unknown number of"} changed files)`);
  for (const l of lines) console.log(`  ${l}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2));
