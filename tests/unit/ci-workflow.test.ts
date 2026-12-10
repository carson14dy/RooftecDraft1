// A1c (question 26(b), Carson 2026-11-16: "CI can skip untouched files"). Two parts:
// 1. Workflow lint of .github/workflows/ci.yml: it parses, the job graph and its needs are sound, every condition
//    reads an output the change job really sets, and only GitHub's own actions appear. ci-shard (Carson, 2026-12-10): the
//    slow suites run as matrix shards, and an aggregator job per suite keeps the old check name and proves coverage.
// 2. The change detection (scripts/ci-changes.mjs): a pull request that changes only documents takes the short path,
//    a server change runs the database job, and main runs every job.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parse } from "yaml";

// @ts-expect-error: plain JavaScript module without type declarations
import { DOCS, EVERY_JOB, GROUPS, matches, outputs, plan } from "../../scripts/ci-changes.mjs";
// @ts-expect-error: plain JavaScript module without type declarations
import { check, decide, latestPullRequestRun, mergedBy } from "../../scripts/ci-main-dedupe.mjs";
import { PINNED } from "../visual/capture";

type Job = {
  name?: string;
  needs?: string | string[];
  if?: string;
  "runs-on"?: string;
  "timeout-minutes"?: number;
  container?: { image: string; options?: string };
  outputs?: Record<string, string>;
  strategy?: { matrix?: Record<string, unknown> };
  env?: Record<string, string>;
  permissions?: Record<string, string>;
  steps: { uses?: string; run?: string; if?: string; name?: string; with?: Record<string, unknown>; env?: Record<string, string> }[];
};
type Plan = {
  checks: "full" | "docs";
  nodes: number[];
  port: boolean;
  database: boolean;
  e2e: boolean;
  visual: boolean;
  canvas: boolean;
  infra: boolean;
  stack: boolean;
  stackRunners: { runner: string; arch: string }[];
  reason: string;
};

const ROOT = process.cwd();
const RAW = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
const WF = parse(RAW) as { on: Record<string, unknown>; jobs: Record<string, Job>; concurrency: unknown };
const JOBS = WF.jobs;
/** ci-shard: each aggregator, the matrix job it waits for, its old check name and the change output it reads. */
const AGGREGATORS: Record<string, string> = { "visual-all": "visual", "canvas-all": "canvas", "integration-all": "integration" };
const OLD_NAMES: Record<string, string> = {
  "visual-all": "Pixel gate (pinned browser image)",
  "canvas-all": "Canvas checks (pinned browser image)",
  "integration-all": "Integration (PostgreSQL 18 + PostGIS)",
};
const SHARDS: Record<string, number[]> = { visual: [1, 2], canvas: [1, 2, 3, 4], integration: [1, 2, 3] };
const OUTPUT_OF: Record<string, string> = { visual: "visual", canvas: "canvas", integration: "database" };
const needsOf = (j: Job) => (j.needs === undefined ? [] : Array.isArray(j.needs) ? j.needs : [j.needs]);

/** The jobs of ci.yml that run for a plan, by their job-level `if`, which may only read the change job's outputs. */
function jobsThatRun(p: Plan): string[] {
  const out = Object.fromEntries(outputs(p).map((l: string) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  return Object.entries(JOBS)
    .filter(([, j]) => {
      if (j.if === undefined) return true;
      // A matrix job reads the output bare; an aggregator wraps it so it runs after a failed shard too.
      const bare = j.if.trim().replace(/^\$\{\{\s*!cancelled\(\) && (.*?)\s*\}\}$/, "$1");
      const m = /^needs\.changes\.outputs\.([a-z0-9_]+) == 'true'$/.exec(bare);
      if (!m) throw new Error(`job condition not of the checked form: ${j.if}`);
      return out[m[1]!] === "true";
    })
    .map(([id]) => id)
    .sort();
}

describe("ci.yml: workflow lint", () => {
  it("parses, and runs on pull requests and on pushes to main only", () => {
    expect(Object.keys(WF.on).sort()).toEqual(["pull_request", "push"]);
    expect(WF.on.push).toEqual({ branches: ["main"] });
    expect(WF.concurrency).toEqual({ group: "ci-${{ github.event.pull_request.number || github.ref }}", "cancel-in-progress": true });
  });

  it("has the change job first and every other job needs it; the graph has no unknown job and no cycle", () => {
    expect(Object.keys(JOBS)).toEqual(["changes", "checks", "e2e", "sample", "visual", "visual-all", "canvas", "canvas-all", "integration", "integration-all", "infra", "stack"]);
    expect(needsOf(JOBS.changes!)).toEqual([]);
    for (const [id, j] of Object.entries(JOBS)) {
      if (id !== "changes") expect(needsOf(j), id).toEqual(AGGREGATORS[id] ? ["changes", AGGREGATORS[id]] : ["changes"]);
      for (const n of needsOf(j)) expect(Object.keys(JOBS)).toContain(n);
    }
    const seen = new Set<string>();
    const visit = (id: string, path: string[]) => {
      expect(path, `cycle at ${id}`).not.toContain(id);
      if (seen.has(id)) return;
      seen.add(id);
      for (const n of needsOf(JOBS[id]!)) visit(n, [...path, id]);
    };
    for (const id of Object.keys(JOBS)) visit(id, []);
  });

  it("every job has a runner and a time cap", () => {
    for (const [id, j] of Object.entries(JOBS)) {
      expect(j["runs-on"], id).toBeTruthy();
      expect(j["timeout-minutes"], id).toBeGreaterThan(0);
    }
  });

  it("the end-to-end job keeps 15 minutes for its 4; the sample build and smoke are their own job on the same trigger (ci-shard)", () => {
    expect(JOBS.e2e!["timeout-minutes"]).toBe(15);
    expect(JOBS.sample!["timeout-minutes"]).toBe(25);
    expect(JOBS.sample!.name).toBe("End-to-end: sample build smoke");
    expect(JOBS.sample!.if).toBe(JOBS.e2e!.if);
    const runs = (id: string) => JOBS[id]!.steps.map((s) => s.run).filter(Boolean);
    expect(runs("e2e")).not.toContain("npm run sample:build");
    expect(runs("e2e")).not.toContain("npm run sample:smoke");
    expect(runs("sample")).toEqual(expect.arrayContaining(["npm run sample:build", "npm run sample:smoke"]));
    // The smoke sees the environment the end-to-end job gives it: both secrets, generated into GITHUB_ENV.
    const make = JOBS.sample!.steps.map((s) => s.run ?? "").join("\n");
    expect(make).toContain('echo "BETTER_AUTH_SECRET=$(openssl rand -hex 32)" >> "$GITHUB_ENV"');
    expect(make).toContain('echo "ROOFTEC_DB_LOGIN_SECRET=$(openssl rand -hex 32)" >> "$GITHUB_ENV"');
    expect(JOBS.sample!.steps.find((s) => s.run === "npx playwright install chromium")).toMatchObject({ "timeout-minutes": 5 });
    expect(JOBS.sample!.steps.find((s) => s.uses === "actions/setup-node@v5")!.with).toEqual({ "node-version": 26, cache: "npm" });
  });

  it("every needs.<job>.outputs.<name> it reads is a declared output of a job it needs, set by the script", () => {
    const written = outputs(plan({ event: "push", files: null })).map((l: string) => l.slice(0, l.indexOf("=")));
    const declared = JOBS.changes!.outputs!;
    expect(Object.keys(declared).sort()).toEqual([...written].sort());
    for (const [k, v] of Object.entries(declared)) expect(v).toBe(`\${{ steps.plan.outputs.${k} }}`);
    for (const [id, j] of Object.entries(JOBS)) {
      const text = JSON.stringify(j);
      for (const m of text.matchAll(/needs\.([a-z0-9_]+)\.outputs\.([a-z0-9_]+)/g)) {
        expect(needsOf(j), `${id} reads ${m[0]}`).toContain(m[1]);
        expect(Object.keys(JOBS[m[1]!]!.outputs ?? {}), `${id} reads ${m[0]}`).toContain(m[2]);
      }
    }
  });

  it("the job conditions are the ones of question 26(b)", () => {
    expect(JOBS.changes!.if).toBeUndefined();
    expect(JOBS.checks!.if).toBeUndefined();
    expect(JOBS.e2e!.if).toBe("needs.changes.outputs.e2e == 'true'");
    expect(JOBS.sample!.if).toBe("needs.changes.outputs.e2e == 'true'");
    expect(JOBS.integration!.if).toBe("needs.changes.outputs.database == 'true'");
    expect(JOBS.visual!.if).toBe("needs.changes.outputs.visual == 'true'");
    expect(JOBS.canvas!.if).toBe("needs.changes.outputs.canvas == 'true'");
    // The aggregators carry the old check names and the same trigger as their matrix job, and run after a failed shard too.
    for (const [id, matrixJob] of Object.entries(AGGREGATORS)) {
      expect(JOBS[id]!.name, id).toBe(OLD_NAMES[id]);
      expect(JOBS[id]!.if, id).toBe(`\${{ !cancelled() && needs.changes.outputs.${OUTPUT_OF[matrixJob]!} == 'true' }}`);
      expect(JOBS[id]!["runs-on"], id).toBe("ubuntu-latest");
      expect(JOBS[id]!["timeout-minutes"], id).toBe(10);
    }
    expect(JOBS.infra!.if).toBe("needs.changes.outputs.infra == 'true'");
    expect(JOBS.stack!.if).toBe("needs.changes.outputs.stack == 'true'");
    expect(JOBS.checks!.strategy!.matrix!.node).toBe("${{ fromJSON(needs.changes.outputs.nodes) }}");
    expect(JOBS.stack!.strategy!.matrix!.include).toBe("${{ fromJSON(needs.changes.outputs.stack_runners) }}");
    expect(JOBS.stack!["runs-on"]).toBe("${{ matrix.runner }}");
  });

  it("the Node check skips only code-only steps in the documents path, and the port steps follow the port group", () => {
    const steps = JOBS.checks!.steps;
    const gate = (cmd: string) => steps.find((s) => s.run === cmd)?.if;
    for (const cmd of ["npm ci --no-audit --no-fund", "npm run constants:check", "npm test", "npm run secrets:check", "npm run licenses:check"]) {
      expect(steps.some((s) => s.run === cmd), cmd).toBe(true);
      expect(gate(cmd), cmd).toBeUndefined();
    }
    for (const cmd of ["npm run typecheck", "npm run build", "npm run draft:check:prod"]) expect(gate(cmd), cmd).toBe("env.FULL == 'true'");
    for (const cmd of ["npm run port:verify-canvas", "npm run port:check"]) expect(gate(cmd), cmd).toBe("needs.changes.outputs.port == 'true'");
    expect(JOBS.checks!.env!.FULL).toBe("${{ needs.changes.outputs.checks == 'full' }}");
  });

  it("uses only GitHub's own checkout, setup-node, upload-artifact and download-artifact, and the change step runs the script", () => {
    const uses = Object.values(JOBS).flatMap((j) => j.steps.map((s) => s.uses).filter(Boolean));
    expect([...new Set(uses)].sort()).toEqual(["actions/checkout@v5", "actions/download-artifact@v4", "actions/setup-node@v5", "actions/upload-artifact@v4"]);
    // A3, ci-shard: each shard uploads its report whether it passed or failed, and its failure pictures on a failure only,
    // under a name of its own (matrix.shard) so two shards never write the same artifact.
    for (const [id, j] of Object.entries(JOBS)) {
      const ups = j.steps.filter((x) => x.uses === "actions/upload-artifact@v4");
      if (ups.length) expect(Object.keys(SHARDS), id).toContain(id);
      for (const s of ups) {
        expect(String(s.with!.name), id).toMatch(/-\$\{\{ matrix\.shard \}\}$/);
        expect(s.with, id).toMatchObject({ "retention-days": 7 });
        if (s.if === "failure()") {
          expect(["visual", "canvas"], id).toContain(id);
          expect(s.with, id).toMatchObject({ name: `${id === "visual" ? "visual-differences" : "canvas-results"}-\${{ matrix.shard }}`, path: id === "visual" ? "test-results/visual/" : "test-results/" });
        } else {
          expect(s.if, id).toBe("${{ !cancelled() }}");
          expect(s.with, id).toMatchObject({ name: `${id}-report-\${{ matrix.shard }}`, path: "shard-reports/" });
        }
      }
    }
    // Only an aggregator downloads, and it takes every shard's report into one folder.
    for (const [id, j] of Object.entries(JOBS)) {
      for (const s of j.steps.filter((x) => x.uses === "actions/download-artifact@v4")) {
        expect(Object.keys(AGGREGATORS), id).toContain(id);
        expect(s.with, id).toEqual({ pattern: `${AGGREGATORS[id]}-report-*`, path: "shard-reports", "merge-multiple": true });
      }
    }
    const step = JOBS.changes!.steps.find((s) => s.name === "Which jobs this run needs")!;
    // core.quotePath=false: a non-ASCII path is printed as it is, not C-quoted, so it matches its group.
    expect(step.run).toContain("git -c core.quotePath=false diff --no-renames --name-only");
    expect(step.run).not.toMatch(/(^|[^-]\s)git diff/m);
    expect(step.run).toContain("node scripts/ci-changes.mjs --event");
    expect(step.run).toContain("--all");
    expect(JOBS.changes!.steps[0]).toEqual({ uses: "actions/checkout@v5", with: { "fetch-depth": 2 } });
  });

  it("the visual and canvas jobs run the pixel gate and the canvas checks in shards, both in the pinned browser image (A3, ci-shard)", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies["@playwright/test"]).toBe(PINNED.playwright);
    for (const id of ["visual", "canvas"]) {
      const v = JOBS[id]!;
      expect(v.container!.image, id).toBe(PINNED.image);
      expect(v.container!.image, id).toMatch(/^mcr\.microsoft\.com\/playwright:v[\d.]+-noble@sha256:[0-9a-f]{64}$/);
      // The image's Playwright release is the one package.json pins, so the browser build is the same everywhere.
      expect(v.container!.image, id).toContain(`:v${PINNED.playwright}-`);
      // Each pixel shard keeps main's 30 minutes. Each canvas shard keeps the 60 of A7b: the install and sample build come on
      // top of its crawl (the shell template at full alone took 7.4 minutes on PR 95; 13.3 to 17.3 in the 2026-11-29 measurements).
      expect(v["timeout-minutes"], id).toBe(id === "canvas" ? 60 : 30);
    }
    const stepsOf = (id: string) => JOBS[id]!.steps.map((s) => s.uses ?? s.run?.replace(/^PLAYWRIGHT_JSON_OUTPUT_NAME="[^"]*" /, ""));
    expect(stepsOf("visual")).toEqual([
      "actions/checkout@v5",
      "npm ci --no-audit --no-fund",
      "npm run sample:build",
      "npm run visual -- --fully-parallel --workers=1 --shard=${{ matrix.shard }}/${{ strategy.job-total }} --reporter=list,json",
      "actions/upload-artifact@v4",
      "actions/upload-artifact@v4",
    ]);
    expect(stepsOf("canvas")).toEqual([
      "actions/checkout@v5",
      "npm ci --no-audit --no-fund",
      "npm run sample:build",
      "npm run canvas-gate -- --reporter=list,json",
      "actions/upload-artifact@v4",
      "actions/upload-artifact@v4",
    ]);
    // Each page's crawl is capped at 25 minutes (tests/visual/README.md holds the measurements).
    const spec = readFileSync(join(ROOT, "tests/e2e/canvas-gate/canvas-gate.spec.ts"), "utf8");
    expect(spec).toContain("export const CRAWL_TIMEOUT_MS = 1_500_000;");
    expect(spec.match(/CRAWL_TIMEOUT_MS\b/g)).toHaveLength(3);
  });

  it("the matrix jobs: shards are 1..N, the count is the matrix length, names say the shard, and nothing stops the others on a failure", () => {
    for (const [id, shards] of Object.entries(SHARDS)) {
      const j = JOBS[id]!;
      expect(j.strategy, id).toEqual({ "fail-fast": false, matrix: { shard: shards } });
      expect(shards, id).toEqual(Array.from({ length: shards.length }, (_, i) => i + 1));
      // "Canvas checks 2 of 4 (pinned browser image)": the old name with the shard put in before the parenthesis.
      expect(j.name, id).toBe(OLD_NAMES[`${id}-all`]!.replace(" (", " ${{ matrix.shard }} of " + shards.length + " ("));
    }
    // The shard count the process sees is GitHub's own job-total, so the matrix and the split cannot drift apart.
    const canvas = JOBS.canvas!.steps.find((s) => s.run?.includes("npm run canvas-gate"))!;
    expect(canvas.env).toEqual({ CANVAS_GATE_DEPTH: "full", CANVAS_GATE_SHARD: "${{ matrix.shard }}/${{ strategy.job-total }}" });
    expect(canvas.run).toContain('PLAYWRIGHT_JSON_OUTPUT_NAME="$PWD/shard-reports/canvas-${{ matrix.shard }}.json"');
    expect(JOBS.visual!.steps.find((s) => s.run?.includes("npm run visual"))!.run).toContain("--shard=${{ matrix.shard }}/${{ strategy.job-total }}");
    const integ = JOBS.integration!.steps.find((s) => s.run?.includes("npm run test:integration"))!;
    expect(integ.run).toBe("npm run test:integration -- --shard=${{ matrix.shard }}/${{ strategy.job-total }} --reporter=default --reporter=json --outputFile.json=shard-reports/integration-${{ matrix.shard }}.json");
    // Every shard builds its own PostGIS container and installs the backup tools, as the one job did.
    const names = JOBS.integration!.steps.map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(["Backup tools for the T9 backup tests (age, rclone)", "Start PostgreSQL with PostGIS from ops/postgis"]));
  });

  it("each aggregator fails unless its shards passed, then checks the union of their reports (ci-shard)", () => {
    for (const [id, matrixJob] of Object.entries(AGGREGATORS)) {
      const j = JOBS[id]!;
      const first = j.steps[0] as unknown as { env: Record<string, string>; run: string };
      expect(first.env, id).toEqual({ RESULT: `\${{ needs.${matrixJob}.result }}` });
      expect(first.run, id).toContain('test "$RESULT" = success');
      expect(j.steps.slice(1, 5).map((s) => s.uses ?? s.run), id).toEqual(["actions/checkout@v5", "actions/setup-node@v5", "npm ci --no-audit --no-fund --ignore-scripts", "actions/download-artifact@v4"]);
      expect(j.steps.find((s) => s.uses === "actions/setup-node@v5")!.with, id).toEqual({ "node-version": 26, cache: "npm" });
      expect(j.container, id).toBeUndefined();
    }
    const visual = JOBS["visual-all"]!.steps.at(-1)!.run!;
    expect(visual).toContain("npx playwright test -c tests/visual/playwright.config.ts --project=gate --fully-parallel --list --reporter=json");
    expect(visual).toContain("node scripts/ci-shards.mjs playwright");
    const canvas = JOBS["canvas-all"]!.steps.at(-1)!;
    expect(canvas.env).toEqual({ CANVAS_GATE_DEPTH: "full" });
    expect(canvas.run).toContain("npx playwright test -c tests/e2e/canvas-gate/playwright.config.ts --list --reporter=json");
    expect(canvas.run).not.toContain("CANVAS_GATE_SHARD");
    expect(canvas.run).toContain("node scripts/ci-shards.mjs playwright");
    const integ = JOBS["integration-all"]!.steps.at(-1)!.run!;
    expect(integ).toBe('node scripts/ci-shards.mjs vitest "tests/integration/**/*.test.ts" shard-reports/integration-*.json');
    // The glob the aggregator checks against is what the Vitest config includes.
    expect(readFileSync(join(ROOT, "vitest.integration.config.ts"), "utf8")).toContain('include: ["tests/integration/**/*.test.ts"]');
  });

  it("the canvas crawl runs at the same depth on a pull request and on main, for the visual group (ci-main-dedupe)", () => {
    const gate = JOBS.canvas!.steps.find((s) => s.run?.includes("npm run canvas-gate")) as { env?: Record<string, string> };
    // No event in the depth: a pull request that changed the visual group crawls at full, so main can skip it.
    expect(gate.env!.CANVAS_GATE_DEPTH).toBe("full");
    expect(JSON.stringify(JOBS.visual)).not.toContain("canvas-gate");
    for (const f of ["design/canvas/v1/_Shell.dc.html", "app/shell/Frame.tsx", "server/app.ts", "tests/e2e/canvas-gate/pages.ts"]) {
      expect(plan({ event: "pull_request", files: [f] }), f).toMatchObject({ visual: true, canvas: true });
      expect(jobsThatRun(plan({ event: "pull_request", files: [f] })), f).toEqual(expect.arrayContaining(["canvas", "canvas-all", "visual", "visual-all"]));
    }
    for (const f of ["app/routes/home.tsx", "docs/x.md", "db/migrations/030_x.sql"]) {
      expect(plan({ event: "pull_request", files: [f] }), f).toMatchObject({ visual: false, canvas: false });
    }
  });

  it("permissions: the workflow default is contents read; only the change job adds the two reads the dedupe step needs", () => {
    expect((WF as unknown as { permissions: unknown }).permissions).toEqual({ contents: "read" });
    expect(JOBS.changes!.permissions).toEqual({ actions: "read", "pull-requests": "read", contents: "read" });
    for (const [id, j] of Object.entries(JOBS)) if (id !== "changes") expect(j.permissions, id).toBeUndefined();
  });

  it("the dedupe step runs on a push only, with the job's own token, and its output reaches the plan step", () => {
    const steps = JOBS.changes!.steps;
    const dedupe = steps.find((s) => s.name === "Did the merged pull request already pass this exact code")! as unknown as { id: string; if: string; env: Record<string, string>; run: string };
    expect(dedupe.id).toBe("dedupe");
    expect(dedupe.if).toBe("github.event_name == 'push'");
    expect(dedupe.env).toEqual({ GH_TOKEN: "${{ github.token }}", BEFORE: "${{ github.event.before }}" });
    // A crash of the script is not a skip: the fallback writes deduped=false.
    expect(dedupe.run).toBe('node scripts/ci-main-dedupe.mjs || echo "deduped=false" >> "$GITHUB_OUTPUT"');
    expect(steps.indexOf(steps.find((s) => s === (dedupe as unknown))!)).toBeLessThan(steps.findIndex((s) => s.name === "Which jobs this run needs"));
    const plan1 = steps.find((s) => s.name === "Which jobs this run needs")! as unknown as { env: Record<string, string>; run: string };
    expect(plan1.env.DEDUPED).toBe("${{ steps.dedupe.outputs.deduped || 'false' }}");
    expect(plan1.run.match(/--deduped "\$DEDUPED"/g)).toHaveLength(2);
    for (const [id, j] of Object.entries(JOBS)) {
      if (id !== "changes") expect(JSON.stringify(j), id).not.toContain("dedupe");
    }
    // Only the runner's Node and gh: no package, no extra action.
    const src = readFileSync(join(ROOT, "scripts/ci-main-dedupe.mjs"), "utf8");
    expect([...src.matchAll(/^import .* from "([^"]+)"/gm)].map((m) => m[1]).sort()).toEqual(["node:child_process", "node:fs", "node:url"]);
  });

  it("Node 24 and the stack stay on main only; a pull request has neither, and a deduped main keeps both", () => {
    expect(JOBS.checks!.strategy!.matrix!.node).toBe("${{ fromJSON(needs.changes.outputs.nodes) }}");
    expect(JOBS.stack!.if).toBe("needs.changes.outputs.stack == 'true'");
    const p = plan({ event: "push", files: ["server/app.ts"], deduped: true }) as Plan;
    expect(p.nodes).toEqual([24]);
    expect(p).toMatchObject({ stack: true, port: true, checks: "full" });
    expect(p.stackRunners).toEqual([{ runner: "ubuntu-latest", arch: "x64" }]);
    expect(jobsThatRun(p)).toEqual(["changes", "checks", "stack"]);
    const prp = plan({ event: "pull_request", files: ["server/app.ts"], deduped: true }) as Plan;
    expect(prp.nodes).toEqual([26]);
    expect(prp.stack).toBe(false);
  });

  it("every expression is closed", () => {
    expect(RAW.split("${{").length).toBe(RAW.split("}}").length);
  });
});

describe("scripts/ci-changes.mjs: which jobs a run needs", () => {
  const pr = (...files: string[]) => plan({ event: "pull_request", files }) as Plan;
  const main = (...files: string[]) => plan({ event: "push", files }) as Plan;

  it("matches folders, root files and files directly in a folder", () => {
    expect(matches("server/app.ts", ["server/"])).toBe(true);
    expect(matches("CHANGELOG.md", ["*.md"])).toBe(true);
    expect(matches("docs/x.md", ["*.md"])).toBe(false);
    expect(matches("tests/pdf-text.ts", ["tests/*.ts"])).toBe(true);
    expect(matches("tests/unit/a.test.ts", ["tests/*.ts"])).toBe(false);
    expect(matches("Dockerfile", ["Dockerfile"])).toBe(true);
    expect(matches("ops/Dockerfile", ["Dockerfile"])).toBe(false);
  });

  it("a pull request that changes only documents takes the short path", () => {
    const p = pr("docs/plan/rooftec-app-plan.md", "CHANGELOG.md", "CURRENT_STATE.md", "docs/tasks/A1c.md");
    expect(p).toMatchObject({ checks: "docs", nodes: [26], port: false, database: false, e2e: false, visual: false, stack: false });
    expect(jobsThatRun(p)).toEqual(["changes", "checks"]);
  });

  it("the port report is a document that the port check reads, so it runs the port steps on the short path", () => {
    expect(pr("docs/tasks/A1b-port-report.md")).toMatchObject({ checks: "docs", port: true, database: false, e2e: false });
  });

  it("a server change runs the database job, the end-to-end job and (A4: it serves the sample build) the visual job, not the Node 24 check or the stack", () => {
    const p = pr("server/app.ts");
    expect(p).toMatchObject({ checks: "full", nodes: [26], port: false, database: true, e2e: true, visual: true, stack: false });
    expect(jobsThatRun(p)).toEqual(["canvas", "canvas-all", "changes", "checks", "e2e", "integration", "integration-all", "sample", "visual", "visual-all"]);
  });

  it("database, migration, rule, backup and fixture changes run the database job", () => {
    for (const f of ["db/migrations/030_x.sql", "packages/domain/src/money.ts", "ops/backup/backup.sh", "fixtures/golden/fx03.json", "ops/postgis/Dockerfile", "tests/integration/x.test.ts"]) {
      expect(pr(f).database, f).toBe(true);
    }
    expect(pr("ops/backup/backup.sh").e2e).toBe(false);
  });

  it("a draft change runs the end-to-end job, where the sample build that imports draft/ and its smoke run", () => {
    for (const f of ["draft/boards.ts", "draft/overrides.ts", "draft/index.css", "draft/fonts.css"]) {
      expect(pr(f), f).toMatchObject({ checks: "full", e2e: true });
    }
  });

  it("a change to the logo whose hash port:verify-canvas checks runs the port steps", () => {
    expect(pr("public/brand/rooftec-logo.png")).toMatchObject({ checks: "full", port: true, e2e: true });
    expect(pr("public/brand/favicon-32.png").port).toBe(false);
  });

  it("a path that git printed in quoted form is not trusted: every pull request job runs", () => {
    expect(pr('"design/canvas/v1/caf\\303\\251.html"')).toMatchObject({ checks: "full", port: true, database: true, e2e: true, stack: false });
    expect(pr("design/canvas/v1/café.html")).toMatchObject({ port: true, database: false, e2e: false });
  });

  it("a screen change runs the end-to-end job and the Node check, not the database job", () => {
    expect(pr("app/routes/home.tsx")).toMatchObject({ checks: "full", e2e: true, database: false, port: false });
    expect(pr("tests/e2e/smoke.spec.ts")).toMatchObject({ e2e: true, database: false });
  });

  it("design, port-tool and generated screen changes run the port steps", () => {
    for (const f of ["design/canvas/v1/Maps.dc.html", "tools/port/port.mjs", "app/ui/generated/Maps.tsx", "app/styles/pages/Maps.css", "fixtures/canvas/registry.ts"]) {
      expect(pr(f).port, f).toBe(true);
    }
    expect(pr("design/canvas/v1/Maps.dc.html")).toMatchObject({ database: false, e2e: false, checks: "full" });
  });

  it("screen, design, port-tool, style, office-frame and server changes run the visual job; other changes do not (A3, A4)", () => {
    for (const f of [
      "design/canvas/v1/_Shell.dc.html",
      "tools/port/render-canvas.mjs",
      "app/ui/generated/_Shell.tsx",
      "app/ui/dc.ts",
      "app/styles/tokens.css",
      "app/sample/screen.tsx",
      "fixtures/canvas/registry.ts",
      "draft/boards.ts",
      "public/brand/rooftec-logo.png",
      "tests/visual/goldens/shell-1440x900.png",
      "tests/visual/allowed-differences.md",
      "tests/e2e/canvas-gate/words.txt",
      // A4: the office frame, the office layout, the viewer it reads, and the server that serves the sample build.
      "app/shell/bag.ts",
      "app/shell/Frame.tsx",
      "app/routes/_office.tsx",
      "app/lib/viewer.ts",
      "server/app.ts",
      "server/viewer.ts",
      // A5: the frame's popups, the kit's menus, sheets and toast, and the springs.
      "app/shell/popups/manager.ts",
      "app/kit/Toast.tsx",
      "app/motion/bounce.ts",
    ]) {
      expect(pr(f).visual, f).toBe(true);
    }
    for (const f of ["app/routes/home.tsx", "app/routes/crew.tsx", "app/lib/api.ts", "tests/e2e/smoke.spec.ts", "tests/unit/storm.test.ts", "db/migrations/030_x.sql", "docs/tasks/A3.md", "CHANGELOG.md"]) {
      expect(pr(f).visual, f).toBe(false);
    }
    expect(jobsThatRun(pr("app/styles/tokens.css"))).toEqual(["canvas", "canvas-all", "changes", "checks", "e2e", "sample", "visual", "visual-all"]);
  });

  it("the setup-file job (A52) runs on a pull request only when infra/, its check or a base-image file changed, and always on main", () => {
    for (const f of ["infra/aws/compute.tf", "infra/aws/cloud-init.yaml", "infra/aws/.terraform.lock.hcl", "scripts/infra-check.mjs", "tests/unit/infra-check.test.ts", "Dockerfile", "ops/postgis/Dockerfile", "deploy/docker-compose.yml"]) {
      expect(pr(f).infra, f).toBe(true);
    }
    for (const f of ["docs/plan/rooftec-app-plan.md", "server/app.ts", "app/routes/home.tsx", "scripts/licenses.mjs", "tests/unit/storm.test.ts", "deploy/Caddyfile"]) {
      expect(pr(f).infra, f).toBe(false);
    }
    expect(jobsThatRun(pr("infra/aws/storage.tf"))).toEqual(["changes", "checks", "infra"]);
    for (const f of [".github/workflows/ci.yml", "scripts/ci-changes.mjs", "scripts/ci-main-dedupe.mjs"]) expect(pr(f).infra, f).toBe(true);
    expect((plan({ event: "push", files: ["docs/x.md"] }) as Plan).infra).toBe(true);
  });

  it("the setup-file job installs OpenTofu from a pinned release, checks its SHA-256, and runs fmt, init, validate and the check, with no AWS credentials", () => {
    const j = JOBS.infra!;
    expect(j["timeout-minutes"]).toBeLessThanOrEqual(10);
    const install = j.steps.find((s) => s.name === "Install OpenTofu") as unknown as { env: Record<string, string>; run: string };
    expect(install.env.PIN_TOFU).toMatch(/^1\.\d+\.\d+$/);
    expect(install.env.PIN_TOFU_SHA256).toMatch(/^[0-9a-f]{64}$/);
    expect(install.run).toContain("https://github.com/opentofu/opentofu/releases/download/v${PIN_TOFU}/tofu_${PIN_TOFU}_linux_amd64.zip");
    expect(install.run).toContain("sha256sum --check --strict");
    expect(install.run.indexOf("sha256sum")).toBeLessThan(install.run.indexOf("unzip"));
    // The pinned version is the one the files were checked with.
    expect(readFileSync(join(ROOT, "infra/aws/versions.tf"), "utf8")).toContain(`Checked with OpenTofu ${install.env.PIN_TOFU} `);
    const runs = j.steps.map((s) => s.run).filter(Boolean);
    expect(runs).toEqual(expect.arrayContaining(["tofu fmt -check -recursive infra/aws", "tofu -chdir=infra/aws init -backend=false -lockfile=readonly", "tofu -chdir=infra/aws validate", "node scripts/infra-check.mjs"]));
    for (const s of j.steps) expect(JSON.stringify(s)).not.toMatch(/AWS_|aws-actions|secrets\./);
    expect(j.steps.some((s) => /tofu (plan|apply|destroy|import)/.test(s.run ?? ""))).toBe(false);
  });

  it("a unit-test-only or tooling change runs the Node check only", () => {
    const p = pr("tests/unit/storm.test.ts", "scripts/licenses.mjs", "scripts/gen-constants.mjs");
    expect(p).toMatchObject({ checks: "full", port: false, database: false, e2e: false, stack: false });
    expect(jobsThatRun(p)).toEqual(["changes", "checks"]);
  });

  it("a change to the workflow, the script or the packages runs every pull request job", () => {
    expect(EVERY_JOB).toContain("scripts/ci-main-dedupe.mjs");
    expect(EVERY_JOB).toContain("scripts/ci-shards.mjs");
    for (const f of EVERY_JOB) {
      expect(pr("docs/x.md", f), f).toMatchObject({ checks: "full", nodes: [26], port: true, database: true, e2e: true, visual: true, stack: false });
    }
  });

  it("an unknown or empty list of changed files runs every pull request job", () => {
    for (const files of [null, []]) {
      const p = plan({ event: "pull_request", files }) as Plan;
      expect(p).toMatchObject({ checks: "full", port: true, database: true, e2e: true, visual: true, stack: false });
    }
  });

  it("main runs every job, with Node 26 and 24, whatever changed", () => {
    for (const files of [["docs/x.md"], ["server/app.ts"], null]) {
      const p = plan({ event: "push", files }) as Plan;
      expect(p).toMatchObject({ checks: "full", nodes: [26, 24], port: true, database: true, e2e: true, visual: true, stack: true });
      expect(jobsThatRun(p)).toEqual(Object.keys(JOBS).sort());
    }
  });

  it("main runs the arm64 stack only when a database image or app image file changed", () => {
    const x64 = [{ runner: "ubuntu-latest", arch: "x64" }];
    expect(main("server/app.ts").stackRunners).toEqual(x64);
    // The every-job files that define no image run the stack on x64 only.
    for (const f of [".github/workflows/ci.yml", "scripts/ci-changes.mjs", ".nvmrc", "tsconfig.json"]) {
      expect(main(f).stackRunners, f).toEqual(x64);
      expect(main(f), f).toMatchObject({ stack: true, port: true, database: true, e2e: true });
    }
    for (const f of ["Dockerfile", ".dockerignore", "ops/compose.yaml", "ops/postgis/Dockerfile", "packages/domain/package.json", "package.json", "package-lock.json"]) {
      expect(main(f).stackRunners, f).toEqual([
        { runner: "ubuntu-latest", arch: "x64" },
        { runner: "ubuntu-24.04-arm", arch: "arm64" },
      ]);
    }
    expect((plan({ event: "push", files: null }) as Plan).stackRunners).toHaveLength(2);
  });

  it("a pull request never runs the Node 24 check or the stack", () => {
    for (const f of [...Object.values(GROUPS).flat(), ...EVERY_JOB, ...DOCS].map((p) => String(p).replace("*", "x"))) {
      const p = pr(f);
      expect(p.nodes, f).toEqual([26]);
      expect(p.stack, f).toBe(false);
      expect(p.stackRunners, f).toEqual([]);
    }
  });

  it("the command line reads the list from stdin and writes the outputs for GitHub", () => {
    const dir = mkdtempSync(join(tmpdir(), "ci-changes-"));
    try {
      const out = join(dir, "out.txt");
      const env = { ...process.env, GITHUB_OUTPUT: out };
      execFileSync(process.execPath, ["scripts/ci-changes.mjs", "--event", "pull_request"], { input: "docs/a.md\nREADME.md\n", env });
      expect(readFileSync(out, "utf8")).toBe(
        "checks=docs\nnodes=[26]\nport=false\ndatabase=false\ne2e=false\nvisual=false\ncanvas=false\ninfra=false\nstack=false\nstack_runners=[]\n",
      );
      execFileSync(process.execPath, ["scripts/ci-changes.mjs", "--event", "push", "--all"], { env: { ...env, GITHUB_OUTPUT: join(dir, "push.txt") } });
      expect(readFileSync(join(dir, "push.txt"), "utf8")).toContain(
        'nodes=[26,24]\nport=true\ndatabase=true\ne2e=true\nvisual=true\ncanvas=true\ninfra=true\nstack=true\nstack_runners=[{"runner":"ubuntu-latest","arch":"x64"},{"runner":"ubuntu-24.04-arm","arch":"arm64"}]\n',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("scripts/ci-main-dedupe.mjs: does main skip what its pull request already passed", () => {
  const SHA = "a".repeat(40);
  const HEAD = "b".repeat(40);
  const TREE = "c".repeat(40);
  const REPO = "o/r";
  const pulls = [{ number: 7, merged_at: "2026-11-29T10:00:00Z", merge_commit_sha: SHA, base: { ref: "main" }, head: { sha: HEAD, ref: "feature", repo: { full_name: REPO } } }];
  const BEFORE = "1".repeat(40);
  const run = (over: Record<string, unknown> = {}) => ({
    id: 1,
    event: "pull_request",
    head_sha: HEAD,
    head_branch: "feature",
    head_repository: { full_name: REPO },
    pull_requests: [{ number: 7, base: { ref: "main" } }],
    status: "completed",
    conclusion: "success",
    created_at: "2026-11-29T09:00:00Z",
    run_attempt: 1,
    ...over,
  });
  const runs = (...r: unknown[]) => ({ workflow_runs: r });
  const prev = (over: Record<string, unknown> = {}) => runs(run({ id: 50, event: "push", head_sha: BEFORE, head_branch: "main", pull_requests: [], ...over }));
  const cmp = { behind_by: 0, ahead_by: 2 };
  // Everything a yes needs; a test overrides one field.
  const ok = (over: Record<string, unknown> = {}) => ({ repo: REPO, sha: SHA, before: BEFORE, beforeRuns: prev(), pulls, runs: runs(run()), compare: cmp, headTree: TREE, mainTree: TREE, ...over });

  it("the tree matches and the run succeeded: main skips", () => {
    const d = decide(ok());
    expect(d.deduped).toBe(true);
    expect(d.reason).toContain("pull request 7");
  });

  it("no pull request, or one that is not this push's merge, runs everything", () => {
    for (const p of [[], null, [{ ...pulls[0], merged_at: null }], [{ ...pulls[0], merge_commit_sha: "d".repeat(40) }], [{ ...pulls[0], base: { ref: "other" } }], [...pulls, { ...pulls[0], number: 8 }]]) {
      expect(decide(ok({ pulls: p })).deduped).toBe(false);
    }
  });

  it("a run that is missing, not a pull request run, for another commit, another workflow or not a success runs everything", () => {
    for (const r of [
      runs(),
      null,
      runs(run({ conclusion: "failure" })),
      runs(run({ conclusion: "cancelled" })),
      runs(run({ conclusion: null, status: "in_progress" })),
      runs(run({ event: "push" })),
      runs(run({ head_sha: "e".repeat(40) })),
      // not tied to this pull request: a fork's run (empty list, head repository elsewhere), another branch, another number, another base
      runs(run({ pull_requests: [], head_repository: { full_name: "fork/app" } })),
      runs(run({ pull_requests: undefined, head_repository: undefined })),
      runs(run({ pull_requests: [], head_branch: "other" })),
      runs(run({ pull_requests: [{ number: 8, base: { ref: "main" } }], head_branch: "other" })),
      runs(run({ pull_requests: [{ number: 7, base: { ref: "other" } }], head_repository: { full_name: "fork/app" } })),
    ]) {
      expect(decide(ok({ runs: r })).deduped, JSON.stringify(r)).toBe(false);
    }
  });

  it("after the merge GitHub lists no pull request on the run: a run from the pull request's own branch in this repository still counts", () => {
    // The real shape main's push sees (PR 50, run 46312368493): pull_requests is [] once the pull request merged.
    expect(decide(ok({ runs: runs(run({ pull_requests: [] })) })).deduped).toBe(true);
    expect(decide(ok({ runs: runs(run({ pull_requests: undefined })) })).deduped).toBe(true);
    // ...but only when the pull request's head is in this repository, the names match, and the repository is known
    const forkPr = [{ ...pulls[0], head: { sha: HEAD, ref: "feature", repo: { full_name: "fork/app" } } }];
    const noRef = [{ ...pulls[0], head: { sha: HEAD, repo: { full_name: REPO } } }];
    for (const over of [{ pulls: forkPr }, { pulls: noRef }, { repo: undefined }, { repo: "" }]) {
      expect(decide(ok({ ...over, runs: runs(run({ pull_requests: [] })) })).deduped, JSON.stringify(over)).toBe(false);
    }
  });

  it("only the newest run of the head commit counts: a later failure beats an earlier success", () => {
    const later = runs(run({ id: 1 }), run({ id: 2, created_at: "2026-11-29T09:30:00Z", conclusion: "failure" }));
    expect(latestPullRequestRun(later, HEAD, 7).id).toBe(2);
    expect(decide(ok({ runs: later })).deduped).toBe(false);
    const rerun = runs(run({ id: 1, conclusion: "failure" }), run({ id: 2, created_at: "2026-11-29T09:30:00Z" }));
    expect(decide(ok({ runs: rerun })).deduped).toBe(true);
  });

  it("main's previous commit must have a green push run on main: failed, cancelled, missing, unfinished or newest-failed all run everything", () => {
    expect(decide(ok()).deduped).toBe(true);
    for (const beforeRuns of [
      prev({ conclusion: "failure" }),
      prev({ conclusion: "cancelled" }),
      prev({ conclusion: null, status: "in_progress" }),
      runs(),
      null,
      prev({ event: "pull_request" }),
      prev({ head_branch: "other" }),
      runs(run({ id: 50, event: "push", head_sha: "9".repeat(40), head_branch: "main" })),
      runs(run({ id: 50, event: "push", head_sha: BEFORE, head_branch: "main" }), run({ id: 51, event: "push", head_sha: BEFORE, head_branch: "main", created_at: "2026-11-29T09:30:00Z", conclusion: "failure" })),
    ]) {
      expect(decide(ok({ beforeRuns })).deduped, JSON.stringify(beforeRuns)).toBe(false);
    }
    // a failed run that was re-run and turned green counts
    const rerun = runs(run({ id: 50, event: "push", head_sha: BEFORE, head_branch: "main", conclusion: "failure" }), run({ id: 51, event: "push", head_sha: BEFORE, head_branch: "main", created_at: "2026-11-29T09:30:00Z" }));
    expect(decide(ok({ beforeRuns: rerun })).deduped).toBe(true);
  });

  it("an unknown, all-zero or malformed previous commit, push commit or head commit runs everything", () => {
    for (const before of [undefined, "", "0".repeat(40), "abc", "G".repeat(40), `${BEFORE}/../x`]) {
      expect(decide(ok({ before })).deduped, String(before)).toBe(false);
    }
    expect(decide(ok({ sha: "nope" })).deduped).toBe(false);
    for (const head of ["x", `${HEAD}&x=1`, "0".repeat(40)]) {
      expect(decide(ok({ pulls: [{ ...pulls[0], head: { sha: head } }] })).deduped, head).toBe(false);
    }
  });

  it("a head that is behind main's previous commit, or a missing compare, runs everything", () => {
    for (const compare of [{ behind_by: 1 }, { behind_by: 3, ahead_by: 1 }, {}, null, { behind_by: "0" }]) {
      const d = decide(ok({ compare }));
      expect(d.deduped, JSON.stringify(compare)).toBe(false);
      expect(d.reason).toContain("not up to date");
    }
  });

  it("trees that differ (another lane merged in between) or cannot be read run everything", () => {
    const d = decide(ok({ mainTree: "f".repeat(40) }));
    expect(d.deduped).toBe(false);
    expect(d.reason).toContain("differs");
    for (const [headTree, mainTree] of [[undefined, TREE], [TREE, undefined], ["", ""]]) {
      expect(decide(ok({ headTree, mainTree })).deduped).toBe(false);
    }
  });

  it("mergedBy keeps only merged pull requests into main whose merge commit is this push", () => {
    expect(mergedBy(pulls, SHA)).toHaveLength(1);
    expect(mergedBy(pulls, "0".repeat(40))).toHaveLength(0);
    expect(mergedBy("nope", SHA)).toEqual([]);
  });

  describe("check(): the API calls are stubbed", () => {
    const stub = (over: { pulls?: unknown; runs?: unknown; beforeRuns?: unknown; compare?: unknown; commit?: unknown; fail?: string; mainTree?: string | (() => string); before?: string } = {}) => {
      const seen: string[] = [];
      const api = (path: string) => {
        seen.push(path);
        if (over.fail && path.includes(over.fail)) throw new Error("HTTP 403: rate limited");
        if (path.includes("/pulls")) return over.pulls ?? pulls;
        if (path.includes("/compare/")) return over.compare ?? cmp;
        if (path.includes("event=push")) return over.beforeRuns ?? prev();
        if (path.includes("event=pull_request")) return over.runs ?? runs(run());
        if (path.includes("/git/commits/")) return over.commit ?? { tree: { sha: TREE } };
        throw new Error(`unexpected ${path}`);
      };
      const treeOfHead = typeof over.mainTree === "function" ? over.mainTree : () => over.mainTree ?? TREE;
      return { seen, result: check({ repo: "o/r", sha: SHA, before: over.before ?? BEFORE, api, treeOfHead }) };
    };

    it("match: skip, and the calls name the repository, the workflow, main's previous commit and the head commit", () => {
      const { result, seen } = stub();
      expect(result.deduped).toBe(true);
      expect(seen).toEqual([
        `repos/o/r/commits/${SHA}/pulls?per_page=100`,
        `repos/o/r/actions/workflows/ci.yml/runs?head_sha=${BEFORE}&event=push&branch=main&per_page=100`,
        `repos/o/r/actions/workflows/ci.yml/runs?head_sha=${HEAD}&event=pull_request&per_page=100`,
        `repos/o/r/compare/${BEFORE}...${HEAD}`,
        `repos/o/r/git/commits/${HEAD}`,
      ]);
    });

    it("the post-merge run lists no pull request (as GitHub returns it): still a skip, through check()", () => {
      expect(stub({ runs: runs(run({ pull_requests: [] })) }).result.deduped).toBe(true);
    });

    it("an all-zero or invalid before makes no call at all", () => {
      for (const before of ["0".repeat(40), "", "zz"]) {
        const { result, seen } = stub({ before });
        expect(result.deduped, before).toBe(false);
        expect(seen, before).toEqual([]);
      }
    });

    it("no pull request: run all, and stop after the first call", () => {
      const { result, seen } = stub({ pulls: [] });
      expect(result.deduped).toBe(false);
      expect(seen).toHaveLength(1);
    });

    it("main's previous commit failed, was cancelled or has no run: run all", () => {
      for (const beforeRuns of [prev({ conclusion: "failure" }), prev({ conclusion: "cancelled" }), runs()]) {
        expect(stub({ beforeRuns }).result.deduped).toBe(false);
      }
    });

    it("behind_by above 0: run all", () => {
      expect(stub({ compare: { behind_by: 2 } }).result.deduped).toBe(false);
    });

    it("the pull request's run is not a success: run all", () => {
      expect(stub({ runs: runs(run({ conclusion: "failure" })) }).result.deduped).toBe(false);
    });

    it("the trees differ: run all", () => {
      expect(stub({ mainTree: "9".repeat(40) }).result.deduped).toBe(false);
    });

    it("an API error on any call, a malformed answer or a git failure: run all, never a throw", () => {
      for (const fail of ["/pulls", "event=push", "event=pull_request", "/compare/", "/git/commits/"]) {
        const { result } = stub({ fail });
        expect(result.deduped, fail).toBe(false);
        expect(result.reason, fail).toContain("API or git error");
      }
      expect(stub({ commit: {} }).result.deduped).toBe(false);
      expect(stub({ mainTree: () => { throw new Error("not a git repository"); } }).result.deduped).toBe(false);
    });
  });

  it("the command line without a token or a commit prints not deduped and writes deduped=false", () => {
    const dir = mkdtempSync(join(tmpdir(), "ci-dedupe-"));
    try {
      const out = join(dir, "out.txt");
      execFileSync(process.execPath, ["scripts/ci-main-dedupe.mjs"], { env: { PATH: process.env.PATH, GITHUB_OUTPUT: out } });
      expect(readFileSync(out, "utf8")).toBe("deduped=false\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("plan(): deduped applies to a push only and never skips the jobs a pull request never runs", () => {
    const skipped = plan({ event: "push", files: ["docs/x.md"], deduped: true }) as Plan;
    expect(skipped).toMatchObject({ checks: "full", nodes: [24], port: true, database: false, e2e: false, visual: false, canvas: false, infra: false, stack: true });
    for (const files of [null, ["server/app.ts"], ["package.json"]]) {
      const p = plan({ event: "push", files, deduped: true }) as Plan;
      expect(p.stack, String(files)).toBe(true);
      expect(p.nodes, String(files)).toEqual([24]);
    }
    expect((plan({ event: "push", files: ["package.json"], deduped: true }) as Plan).stackRunners).toHaveLength(2);
    // Not deduped (or not a push): as before.
    expect(plan({ event: "push", files: ["docs/x.md"], deduped: false })).toMatchObject({ nodes: [26, 24], database: true, e2e: true, visual: true, canvas: true, infra: true });
    expect(plan({ event: "pull_request", files: ["docs/x.md"], deduped: true })).toMatchObject({ nodes: [26], stack: false });
  });

  it("the command line passes --deduped true through to the outputs", () => {
    const dir = mkdtempSync(join(tmpdir(), "ci-changes-"));
    try {
      const out = join(dir, "out.txt");
      execFileSync(process.execPath, ["scripts/ci-changes.mjs", "--event", "push", "--deduped", "true", "--all"], { env: { ...process.env, GITHUB_OUTPUT: out } });
      expect(readFileSync(out, "utf8")).toBe(
        'checks=full\nnodes=[24]\nport=true\ndatabase=false\ne2e=false\nvisual=false\ncanvas=false\ninfra=false\nstack=true\nstack_runners=[{"runner":"ubuntu-latest","arch":"x64"},{"runner":"ubuntu-24.04-arm","arch":"arm64"}]\n',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
