// A1c (question 26(b), Carson 2026-11-16: "CI can skip untouched files"). Two parts:
// 1. Workflow lint of .github/workflows/ci.yml: it parses, the job graph and its needs are sound, every condition reads
//    an output the change job really sets, and only the two actions already in use appear.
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
  steps: { uses?: string; run?: string; if?: string; name?: string; with?: Record<string, unknown> }[];
};
type Plan = {
  checks: "full" | "docs";
  nodes: number[];
  port: boolean;
  database: boolean;
  e2e: boolean;
  visual: boolean;
  infra: boolean;
  stack: boolean;
  stackRunners: { runner: string; arch: string }[];
  reason: string;
};

const ROOT = process.cwd();
const RAW = readFileSync(join(ROOT, ".github/workflows/ci.yml"), "utf8");
const WF = parse(RAW) as { on: Record<string, unknown>; jobs: Record<string, Job>; concurrency: unknown };
const JOBS = WF.jobs;
const needsOf = (j: Job) => (j.needs === undefined ? [] : Array.isArray(j.needs) ? j.needs : [j.needs]);

/** The jobs of ci.yml that run for a plan, by their job-level `if`, which may only read the change job's outputs. */
function jobsThatRun(p: Plan): string[] {
  const out = Object.fromEntries(outputs(p).map((l: string) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
  return Object.entries(JOBS)
    .filter(([, j]) => {
      if (j.if === undefined) return true;
      const m = /^needs\.changes\.outputs\.([a-z0-9_]+) == 'true'$/.exec(j.if.trim());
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
    expect(Object.keys(JOBS)).toEqual(["changes", "checks", "e2e", "visual", "integration", "infra", "stack"]);
    expect(needsOf(JOBS.changes!)).toEqual([]);
    for (const [id, j] of Object.entries(JOBS)) {
      if (id !== "changes") expect(needsOf(j), id).toEqual(["changes"]);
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

  it("the end-to-end job's cap leaves room above its measured 14 to 15 minutes", () => {
    expect(JOBS.e2e!["timeout-minutes"]).toBe(25);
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
    expect(JOBS.integration!.if).toBe("needs.changes.outputs.database == 'true'");
    expect(JOBS.visual!.if).toBe("needs.changes.outputs.visual == 'true'");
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

  it("uses only GitHub's own checkout, setup-node and (on a visual failure only) upload-artifact, and the change step runs the script", () => {
    const uses = Object.values(JOBS).flatMap((j) => j.steps.map((s) => s.uses).filter(Boolean));
    expect([...new Set(uses)].sort()).toEqual(["actions/checkout@v5", "actions/setup-node@v5", "actions/upload-artifact@v4"]);
    // A3: the difference pictures of a failed pixel gate, uploaded only when the visual job fails.
    for (const [id, j] of Object.entries(JOBS)) {
      for (const s of j.steps.filter((x) => x.uses === "actions/upload-artifact@v4")) {
        expect(id).toBe("visual");
        expect(s.if).toBe("failure()");
        expect(s.with).toMatchObject({ path: "test-results/visual/", "retention-days": 7 });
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

  it("the visual job runs the pixel gate and the canvas checks in the pinned browser image (A3)", () => {
    const v = JOBS.visual!;
    expect(v.container!.image).toBe(PINNED.image);
    expect(v.container!.image).toMatch(/^mcr\.microsoft\.com\/playwright:v[\d.]+-noble@sha256:[0-9a-f]{64}$/);
    // The image's Playwright release is the one package.json pins, so the browser build is the same everywhere.
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies["@playwright/test"]).toBe(PINNED.playwright);
    expect(v.container!.image).toContain(`:v${PINNED.playwright}-`);
    expect(v.steps.map((s) => s.uses ?? s.run)).toEqual(["actions/checkout@v5", "npm ci --no-audit --no-fund", "npm run sample:build", "npm run visual", "npm run canvas-gate", "actions/upload-artifact@v4"]);
    // Main crawls one page at depth full (the shell template, 13.3 and 14.1 minutes on 2 cores, 2026-11-28) and the
    // Dashboard at depth top (tests/e2e/canvas-gate/pages.ts; tests/unit/visual-gate.test.ts holds the count); each
    // page's crawl is capped at 25 minutes.
    expect(v["timeout-minutes"]).toBe(30);
    const spec = readFileSync(join(ROOT, "tests/e2e/canvas-gate/canvas-gate.spec.ts"), "utf8");
    expect(spec).toContain("export const CRAWL_TIMEOUT_MS = 1_500_000;");
    expect(spec.match(/CRAWL_TIMEOUT_MS\b/g)).toHaveLength(3);
    // Full depth on main, the page's own controls and popups on a pull request (A3, the CI minutes).
    const gate = v.steps.find((s) => s.run === "npm run canvas-gate") as { env?: Record<string, string> };
    expect(gate.env).toEqual({ CANVAS_GATE_DEPTH: "${{ github.event_name == 'push' && 'full' || 'top' }}" });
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
    expect(jobsThatRun(p)).toEqual(["changes", "checks", "e2e", "integration", "visual"]);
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
    expect(jobsThatRun(pr("app/styles/tokens.css"))).toEqual(["changes", "checks", "e2e", "visual"]);
  });

  it("the setup-file job (A52) runs on a pull request only when infra/, its check or a base-image file changed, and always on main", () => {
    for (const f of ["infra/aws/compute.tf", "infra/aws/cloud-init.yaml", "infra/aws/.terraform.lock.hcl", "scripts/infra-check.mjs", "tests/unit/infra-check.test.ts", "Dockerfile", "ops/postgis/Dockerfile", "deploy/docker-compose.yml"]) {
      expect(pr(f).infra, f).toBe(true);
    }
    for (const f of ["docs/plan/rooftec-app-plan.md", "server/app.ts", "app/routes/home.tsx", "scripts/licenses.mjs", "tests/unit/storm.test.ts", "deploy/Caddyfile"]) {
      expect(pr(f).infra, f).toBe(false);
    }
    expect(jobsThatRun(pr("infra/aws/storage.tf"))).toEqual(["changes", "checks", "infra"]);
    for (const f of [".github/workflows/ci.yml", "scripts/ci-changes.mjs"]) expect(pr(f).infra, f).toBe(true);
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
        "checks=docs\nnodes=[26]\nport=false\ndatabase=false\ne2e=false\nvisual=false\ninfra=false\nstack=false\nstack_runners=[]\n",
      );
      execFileSync(process.execPath, ["scripts/ci-changes.mjs", "--event", "push", "--all"], { env: { ...env, GITHUB_OUTPUT: join(dir, "push.txt") } });
      expect(readFileSync(join(dir, "push.txt"), "utf8")).toContain(
        'nodes=[26,24]\nport=true\ndatabase=true\ne2e=true\nvisual=true\ninfra=true\nstack=true\nstack_runners=[{"runner":"ubuntu-latest","arch":"x64"},{"runner":"ubuntu-24.04-arm","arch":"arm64"}]\n',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
