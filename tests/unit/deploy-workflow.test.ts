// A53: the deploy workflow (.github/workflows/deploy.yml) and the script it sends to the server (deploy/remote-deploy.sh).
// Lint: the file parses, its only trigger is "Run workflow", the first step refuses any branch but main, it asks for no
// long-lived secret and no key, it names the four settings, and only this workflow may ask for a sign-in token.
// Behaviour: the one command the workflow builds is rendered and run against stand-ins for `aws`, so no AWS is touched;
// the server script runs against a stand-in for `docker`, so its state file, tags and rollback are checked.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = process.cwd();
const RAW = readFileSync(join(ROOT, ".github/workflows/deploy.yml"), "utf8");
type Step = { name?: string; id?: string; uses?: string; if?: string; run?: string; env?: Record<string, string>; with?: Record<string, string> };
type Job = { permissions?: Record<string, string>; environment?: unknown; env?: Record<string, string>; steps: Step[]; "timeout-minutes"?: number };
// The file without its comment lines: the comments say what is not there.
const CODE = RAW.split("\n").filter((l) => !l.trim().startsWith("#")).join("\n");
const WF = parse(RAW) as { name: string; on: Record<string, unknown>; permissions?: Record<string, string>; jobs: Record<string, Job> };
const JOB = WF.jobs.deploy!;
const SETTINGS = ["AWS_ROLE_ARN", "AWS_REGION", "EC2_INSTANCE_ID", "DEPLOY_BUCKET"];
const tmp = mkdtempSync(join(tmpdir(), "rooftec-deploy-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("deploy.yml: workflow lint", () => {
  it("is named Deploy to AWS and its only trigger is the Run workflow button, with a deploy or previous-image choice", () => {
    expect(WF.name).toBe("Deploy to AWS");
    expect(Object.keys(WF.on)).toEqual(["workflow_dispatch"]);
    const input = (WF.on.workflow_dispatch as { inputs: Record<string, { type: string; options: string[]; default: string }> }).inputs.action!;
    expect(input.type).toBe("choice");
    expect(input.options).toEqual(["deploy", "previous image"]);
    expect(input.default).toBe("deploy");
    expect(Object.keys(WF.jobs)).toEqual(["deploy"]);
  });

  it("refuses any ref but refs/heads/main in its very first step", () => {
    const first = JOB.steps[0]!;
    expect(first.if).toBeUndefined();
    expect(first.run).toContain('"$GITHUB_REF" != "refs/heads/main"');
    expect(first.run).toContain("exit 1");
  });

  it("asks for the sign-in token at job level only, and has no environment key (it would change the token's subject)", () => {
    expect(JOB.permissions).toEqual({ "id-token": "write", contents: "read", actions: "read" });
    expect(WF.permissions).toBeUndefined();
    expect(JOB.environment).toBeUndefined();
    expect(CODE).not.toMatch(/^\s*environment:/m);
  });

  it("reads the four settings as variables (not secrets) and names each", () => {
    for (const name of SETTINGS) expect(JOB.env![name], name).toBe(`\${{ vars.${name} }}`);
    const check = JOB.steps.find((s) => s.id === "check")!;
    for (const name of SETTINGS) expect(check.run, name).toContain(name);
    expect(check.run).toContain("ready=false");
    expect(check.run).toContain("ready=true");
  });

  it("asks for no long-lived secret, no key, no SSH and no old host secret", () => {
    expect(CODE).not.toMatch(/\bsecrets\./);
    expect(CODE).not.toMatch(/\bssh\b|ssh-keyscan|rsync|PRIVATE_KEY|KNOWN_HOSTS|AWS_ACCESS_KEY|AWS_SECRET/i);
    expect(CODE).not.toContain(["ORA", "CLE_"].join(""));
  });

  it("does nothing but the guard and the check while a setting is unset: every other step waits on the check's output", () => {
    const rest = JOB.steps.slice(2);
    expect(rest.length).toBeGreaterThan(0);
    for (const s of rest) expect(s.if, s.name ?? s.uses).toContain("steps.check.outputs.ready == 'true'");
  });

  it("refuses unless ci.yml's run for this commit on main concluded success", () => {
    const step = JOB.steps.find((x) => x.name === "Refuse unless CI passed on this commit")!;
    expect(step.run).toContain("actions/workflows/ci.yml/runs?head_sha=$GITHUB_SHA&branch=main");
    expect(step.run).toContain('!= "success"');
    expect(step.if).toContain("inputs.action == 'deploy'");
    // Run with a stand-in gh: success passes; failure, no run, and a run of another commit refuse.
    const out = (conclusion: string) => {
      const dir = mkdtempSync(join(tmp, "ci-"));
      const bin = join(dir, "bin");
      mkdirSync(bin);
      // The stand-in applies the step's own jq filter to a canned answer, so the filter is what is tested.
      writeFileSync(join(bin, "gh"), `#!/bin/sh\nfor a in "$@"; do last="$a"; prev2="$prev"; prev="$a"; done\nprintf '%s' '${conclusion}' | jq -r "$last"\n`);
      chmodSync(join(bin, "gh"), 0o755);
      writeFileSync(join(dir, "s.sh"), step.run!);
      return spawnSync("bash", [join(dir, "s.sh")], { encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, GITHUB_SHA: "abc123", GITHUB_REPOSITORY: "o/r" } }).status;
    };
    const run = (sha: string, c: string, at = "2026-11-29T10:00:00Z", status = "completed") => ({ head_sha: sha, status, conclusion: c, created_at: at });
    // The query has no status=completed filter (GitHub's filter dropped a completed run on 2026-12-10); the jq filter checks status.
    expect(step.run).not.toContain("status=completed");
    // A run still in progress is not a result: the latest completed run decides.
    expect(out(JSON.stringify({ workflow_runs: [run("abc123", "success", "2026-11-29T09:00:00Z"), run("abc123", null as unknown as string, "2026-11-29T10:00:00Z", "in_progress")] }))).toBe(0);
    expect(out(JSON.stringify({ workflow_runs: [run("abc123", null as unknown as string, "2026-11-29T10:00:00Z", "in_progress")] }))).toBe(1);
    expect(out(JSON.stringify({ workflow_runs: [run("abc123", "success")] }))).toBe(0);
    expect(out(JSON.stringify({ workflow_runs: [run("abc123", "failure")] }))).toBe(1);
    expect(out(JSON.stringify({ workflow_runs: [] }))).toBe(1);
    expect(out(JSON.stringify({ workflow_runs: [run("other", "success")] }))).toBe(1);
    // The latest run decides: a rerun that passed after a failure counts; a later failure does not.
    expect(out(JSON.stringify({ workflow_runs: [run("abc123", "failure", "2026-11-29T09:00:00Z"), run("abc123", "success", "2026-11-29T10:00:00Z")] }))).toBe(0);
    expect(out(JSON.stringify({ workflow_runs: [run("abc123", "success", "2026-11-29T09:00:00Z"), run("abc123", "failure", "2026-11-29T10:00:00Z")] }))).toBe(1);
  });

  it("checks the shape of each of the four settings before use", () => {
    const step = JOB.steps.find((x) => x.name === "Check the four settings' shapes")!;
    const good = { AWS_ROLE_ARN: "arn:aws:iam::123456789012:role/app-deploy", AWS_REGION: "us-east-2", EC2_INSTANCE_ID: "i-0abc123def4567890", DEPLOY_BUCKET: "app-deploy-123456789012" };
    const status = (over: Record<string, string>) => {
      const dir = mkdtempSync(join(tmp, "shape-"));
      writeFileSync(join(dir, "s.sh"), step.run!);
      return spawnSync("bash", [join(dir, "s.sh")], { encoding: "utf8", env: { PATH: process.env.PATH, ...good, ...over } }).status;
    };
    expect(status({})).toBe(0);
    for (const [k, v] of [["AWS_ROLE_ARN", "arn:aws:iam::123:role/x"], ["AWS_ROLE_ARN", "x; rm -rf /"], ["AWS_REGION", "US-EAST-2"], ["AWS_REGION", "us-east-2; id"], ["EC2_INSTANCE_ID", "i-xyz"], ["EC2_INSTANCE_ID", "i-0abc123def4567890 i-1"], ["DEPLOY_BUCKET", "Bucket_Name"], ["DEPLOY_BUCKET", "ab"]] as const) {
      expect(status({ [k]: v }), `${k}=${v}`).toBe(1);
    }
  });

  it("signs in with the pinned action, the role and the region", () => {
    const signIn = JOB.steps.find((s) => s.uses?.startsWith("aws-actions/configure-aws-credentials@"))!;
    expect(signIn.uses).toMatch(/@[0-9a-f]{40}$/);
    expect(signIn.with!["role-to-assume"]).toBe("${{ env.AWS_ROLE_ARN }}");
    expect(signIn.with!["aws-region"]).toBe("${{ env.AWS_REGION }}");
    // Every action is pinned to a full commit SHA, with its tag in a comment (ci.yml may keep tags).
    for (const s of JOB.steps) if (s.uses) expect(s.uses, s.uses).toMatch(/^(actions\/checkout|aws-actions\/configure-aws-credentials)@[0-9a-f]{40}$/);
    expect(RAW).toMatch(/actions\/checkout@[0-9a-f]{40} # v\d+\.\d+\.\d+/);
    expect(RAW).toMatch(/configure-aws-credentials@[0-9a-f]{40} # v\d+\.\d+\.\d+/);
    const checkout = JOB.steps.find((x) => x.uses?.startsWith("actions/checkout@"))!;
    expect(checkout.with).toEqual({ "persist-credentials": false });
  });

  it("puts the package at one fixed key and sends only the document the deploy role may use", () => {
    expect(RAW).toContain("--key deploy/package.tar.gz");
    expect(RAW).toContain("--document-name AWS-RunShellScript");
    expect(RAW).toContain("git archive");
    expect(RAW).toContain("sha256sum");
    expect(RAW).toContain("deploy/remote-deploy.sh");
  });

  it("is the only workflow that asks for id-token: write (ci.yml must not)", () => {
    const dir = join(ROOT, ".github/workflows");
    for (const f of readdirSync(dir)) {
      const text = readFileSync(join(dir, f), "utf8");
      if (f === "deploy.yml") expect(text).toMatch(/id-token:\s*write/);
      else expect(text, f).not.toMatch(/id-token/);
    }
  });

  it("the one command to the server: fetch with the server's role, check the SHA-256, unpack, then hand over to the package's script", () => {
    const run = JOB.steps.find((s) => s.name?.startsWith("Send the server"))!.run!;
    const { calls, parameters } = renderCommand(run, "deploy");
    const text = parameters.commands.join("\n");
    expect(text).toContain("rclone copyto ':s3,provider=AWS,env_auth=true,region=us-east-2,no_check_bucket=true:rooftec-deploy-111/deploy/package.tar.gz'");
    expect(text).toContain(`echo "${"ab".repeat(32)}  $tmp/package.tar.gz" | sha256sum -c -`);
    expect(text).toContain('sh "$tmp/src/deploy/remote-deploy.sh" deploy "0123456789abcdef0123456789abcdef01234567" "$tmp/src"');
    expect(parameters.executionTimeout).toEqual(["1800"]);
    expect(calls[0]).toMatch(/^ssm send-command --instance-ids i-0abc --document-name AWS-RunShellScript /);
    // The rendered script is valid shell.
    expect(spawnSync("sh", ["-n"], { input: text }).status).toBe(0);
  });

  it("previous image sends one short command that needs no package", () => {
    const run = JOB.steps.find((s) => s.name?.startsWith("Send the server"))!.run!;
    const { parameters } = renderCommand(run, "previous image");
    expect(parameters.commands).toEqual(["sh /opt/siouxfallsapp/deploy/remote-deploy.sh previous"]);
  });

  it("fails the job when the command on the server fails, and prints its output either way", () => {
    const run = JOB.steps.find((s) => s.name?.startsWith("Send the server"))!.run!;
    const ok = renderCommand(run, "deploy", "Success");
    expect(ok.status).toBe(0);
    expect(ok.out).toContain("server said hello");
    const bad = renderCommand(run, "deploy", "Failed");
    expect(bad.status).toBe(1);
    expect(bad.out).toContain("server said hello");
    expect(bad.out).toContain("ended as Failed");
  });
});

/** Runs the workflow's send step with a stand-in `aws`, and no sleeping. */
function renderCommand(run: string, action: string, finalStatus = "Success") {
  const dir = mkdtempSync(join(tmp, "cmd-"));
  const bin = join(dir, "bin");
  mkdirSync(bin);
  const stub = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  stub("sleep", "exit 0");
  stub(
    "aws",
    `echo "$*" >> "${dir}/calls"
case "$*" in
  "ssm send-command"*) echo cmd-1 ;;
  *"--query Status"*) echo ${finalStatus} ;;
  *StandardOutputContent*) echo "server said hello" ;;
  *StandardErrorContent*) echo "" ;;
esac`,
  );
  const script = join(dir, "step.sh");
  writeFileSync(script, run);
  const r = spawnSync("bash", [script], {
    encoding: "utf8",
    env: {
      PATH: `${bin}:${process.env.PATH}`,
      RUNNER_TEMP: dir,
      ACTION: action,
      AWS_REGION: "us-east-2",
      EC2_INSTANCE_ID: "i-0abc",
      DEPLOY_BUCKET: "rooftec-deploy-111",
      PACKAGE_SHA: "ab".repeat(32),
      GITHUB_SHA: "0123456789abcdef0123456789abcdef01234567",
    },
  });
  const calls = existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8").split("\n").filter(Boolean) : [];
  const parameters = JSON.parse(readFileSync(join(dir, "parameters.json"), "utf8")) as { commands: string[]; executionTimeout: string[] };
  return { status: r.status, out: `${r.stdout}${r.stderr}`, calls, parameters };
}

// Each case runs the real script several times in child processes (spawnSync); on a busy runner that passes 5 s,
// the default test timeout, without anything being wrong. These cases get 30 s (CI run 46310108097 hit 5,482 ms).
describe("deploy/remote-deploy.sh: the server's side", { timeout: 30_000 }, () => {
  const script = join(ROOT, "deploy/remote-deploy.sh");
  const uid = String(process.getuid?.() ?? 1000);
  const gid = String(process.getgid?.() ?? 1000);

  /** A server in a folder: an installed app with its secret file, a stand-in `docker`, and a state file. */
  function server() {
    const dir = mkdtempSync(join(tmp, "srv-"));
    const app = join(dir, "opt");
    mkdirSync(join(app, "deploy"), { recursive: true });
    writeFileSync(join(app, "deploy/.env"), "POSTGRES_PASSWORD=keep-me\n");
    writeFileSync(join(app, "deploy/old-file"), "from the previous release\n");
    const images = join(dir, "images");
    writeFileSync(images, "");
    const log = join(dir, "docker.log");
    writeFileSync(
      join(dir, "docker"),
      `#!/bin/sh
echo "$ROOFTEC_IMAGE_TAG: $*" >> "${log}"
case "$1 $2" in
  "compose build") if [ -f "${dir}/fail-build" ]; then exit 1; fi; for r in rooftec-app rooftec-db; do echo "$r:$ROOFTEC_IMAGE_TAG" >> "${images}"; done ;;
  "compose up") if [ -f "${dir}/fail-up" ]; then exit 1; fi ;;
  "compose exec") if [ -f "${dir}/fail-smoke" ]; then echo '{"db":"down"}'; exit 1; fi; echo '{"ok":true,"db":"ok"}' ;;
  "image inspect") grep -qx "$3" "${images}"; exit $? ;;
  "image ls") grep "^$5:" "${images}" | cut -d: -f2 ;;
  "image rm") grep -vx "$3" "${images}" > "${images}.new" || true; mv "${images}.new" "${images}" ;;
esac
exit 0
`,
    );
    chmodSync(join(dir, "docker"), 0o755);
    return { dir, app, images, log, state: join(dir, "data/deploy-state") };
  }
  const pkg = (dir: string, name: string) => {
    const p = join(dir, name);
    mkdirSync(join(p, "deploy"), { recursive: true });
    mkdirSync(join(p, "ops/backup"), { recursive: true });
    writeFileSync(join(p, "deploy/docker-compose.yml"), `# ${name}\n`);
    writeFileSync(join(p, "ops/backup/rooftec-backup.service"), "");
    writeFileSync(join(p, "ops/backup/rooftec-backup.timer"), "");
    return p;
  };
  const run = (s: ReturnType<typeof server>, args: string[]) =>
    spawnSync("sh", [script, ...args], {
      encoding: "utf8",
      env: {
        ...process.env,
        APP_DIR: s.app,
        DATA_DIR: join(s.dir, "data"),
        STATE_FILE: s.state,
        DOCKER: join(s.dir, "docker"),
        OWNER: `${uid}:${gid}`,
        DATA_UID: uid,
        DATA_GID: gid,
        SYSTEMD: "0",
        SMOKE_RETRIES: "2",
        SMOKE_WAIT: "0",
        PATH: `${s.dir}:${process.env.PATH}`,
      },
    });
  const state = (s: ReturnType<typeof server>) => readFileSync(s.state, "utf8");
  const tags = (s: ReturnType<typeof server>) => [...new Set(readFileSync(s.images, "utf8").split("\n").filter((l) => l.startsWith("rooftec-app:")).map((l) => l.split(":")[1]))].sort();

  it("lints as shell", () => {
    expect(spawnSync("sh", ["-n", script]).status).toBe(0);
  });

  it("unpacks the package, keeps deploy/.env, makes the folders, tags the images with the commit and records it as good", () => {
    const s = server();
    const r = run(s, ["deploy", "aaa1111", pkg(s.dir, "pkg1")]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(readFileSync(join(s.app, "deploy/.env"), "utf8")).toBe("POSTGRES_PASSWORD=keep-me\n");
    expect(readFileSync(join(s.app, "deploy/docker-compose.yml"), "utf8")).toBe("# pkg1\n");
    expect(existsSync(join(s.app, "deploy/old-file"))).toBe(false);
    for (const d of ["photos", "backups"]) expect(existsSync(join(s.dir, "data", d))).toBe(true);
    expect(readFileSync(s.log, "utf8")).toContain("aaa1111: compose build");
    expect(readFileSync(s.log, "utf8")).toContain("aaa1111: compose up -d --no-build --remove-orphans --wait");
    expect(existsSync(join(s.dir, "data/releases/aaa1111/deploy/docker-compose.yml"))).toBe(true);
    expect(existsSync(join(s.dir, "data/releases/aaa1111/deploy/.env"))).toBe(false);
    expect(state(s)).toBe("current=aaa1111\ngood=aaa1111\nprevious=\n");
    expect(r.stdout).toContain('"db":"ok"');
    expect(tags(s)).toEqual(["aaa1111"]);
  });

  it("keeps the previous good image on the next deploy, and removes older ones", () => {
    const s = server();
    for (const c of ["aaa1111", "bbb2222", "ccc3333"]) expect(run(s, ["deploy", c, pkg(s.dir, `pkg-${c}`)]).status).toBe(0);
    expect(state(s)).toBe("current=ccc3333\ngood=ccc3333\nprevious=bbb2222\n");
    expect(tags(s)).toEqual(["bbb2222", "ccc3333"]);
  });

  it("stops without touching anything when the secret file is missing, or the tag is not a commit", () => {
    const s = server();
    rmSync(join(s.app, "deploy/.env"));
    const r = run(s, ["deploy", "aaa1111", pkg(s.dir, "pkg1")]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/deploy\/\.env is missing/);
    expect(readFileSync(join(s.app, "deploy/old-file"), "utf8")).toContain("previous release");
    const s2 = server();
    expect(run(s2, ["deploy", "a;rm -rf /", pkg(s2.dir, "p")]).status).toBe(1);
    expect(run(s2, ["nonsense"]).status).toBe(2);
  });

  it("fails the deploy when the smoke test fails, and the last good image stays on record", () => {
    const s = server();
    expect(run(s, ["deploy", "aaa1111", pkg(s.dir, "pkg1")]).status).toBe(0);
    writeFileSync(join(s.dir, "fail-smoke"), "");
    const r = run(s, ["deploy", "bbb2222", pkg(s.dir, "pkg2")]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/smoke test failed/);
    expect(state(s)).toBe("current=bbb2222\ngood=aaa1111\nprevious=\n");
    expect(tags(s)).toEqual(["aaa1111", "bbb2222"]);
  });

  it("previous image: after a failed smoke test it restarts the last good one, with no build", () => {
    const s = server();
    run(s, ["deploy", "aaa1111", pkg(s.dir, "pkg1")]);
    writeFileSync(join(s.dir, "fail-smoke"), "");
    run(s, ["deploy", "bbb2222", pkg(s.dir, "pkg2")]);
    rmSync(join(s.dir, "fail-smoke"));
    const r = run(s, ["previous"]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(readFileSync(s.log, "utf8")).toContain("aaa1111: compose up -d --no-build --remove-orphans --wait");
    // The failed release is not kept as "previous".
    expect(state(s)).toBe("current=aaa1111\ngood=aaa1111\nprevious=\n");
    expect(readdirSync(join(s.dir, "data/releases"))).toEqual(["aaa1111"]);
    // It ran the old release's own saved compose files, and its secret copy is gone.
    expect(existsSync(join(s.dir, "data/releases/aaa1111/deploy/.env"))).toBe(false);
  });

  it("previous image: three presses after t0 ok, t1 ok, t2 fails its smoke test", () => {
    const s = server();
    run(s, ["deploy", "t0", pkg(s.dir, "p0")]);
    run(s, ["deploy", "t1", pkg(s.dir, "p1")]);
    writeFileSync(join(s.dir, "fail-smoke"), "");
    expect(run(s, ["deploy", "t2", pkg(s.dir, "p2")]).status).toBe(1);
    rmSync(join(s.dir, "fail-smoke"));
    expect(state(s)).toBe("current=t2\ngood=t1\nprevious=t0\n");
    expect(run(s, ["previous"]).status).toBe(0);
    expect(state(s)).toBe("current=t1\ngood=t1\nprevious=t0\n");
    expect(run(s, ["previous"]).status).toBe(0);
    expect(state(s)).toBe("current=t0\ngood=t0\nprevious=t1\n");
    expect(run(s, ["previous"]).status).toBe(0);
    expect(state(s)).toBe("current=t1\ngood=t1\nprevious=t0\n");
    expect(readdirSync(join(s.dir, "data/releases")).sort()).toEqual(["t0", "t1"]);
  });

  it("previous image: when its own smoke test fails, the attempt is on record and the next press goes to the good release", () => {
    const s = server();
    run(s, ["deploy", "t0", pkg(s.dir, "p0")]);
    run(s, ["deploy", "t1", pkg(s.dir, "p1")]);
    writeFileSync(join(s.dir, "fail-smoke"), "");
    expect(run(s, ["previous"]).status).toBe(1);
    expect(state(s)).toBe("current=t0\ngood=t1\nprevious=t0\n");
    rmSync(join(s.dir, "fail-smoke"));
    expect(run(s, ["previous"]).status).toBe(0);
    expect(state(s)).toBe("current=t1\ngood=t1\nprevious=t0\n");
  });

  it("a build or start that fails prints the previous-image hint and leaves the last good image on record", () => {
    const s = server();
    run(s, ["deploy", "t0", pkg(s.dir, "p0")]);
    writeFileSync(join(s.dir, "fail-build"), "");
    let r = run(s, ["deploy", "t1", pkg(s.dir, "p1")]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/previous image/);
    rmSync(join(s.dir, "fail-build"));
    writeFileSync(join(s.dir, "fail-up"), "");
    r = run(s, ["deploy", "t2", pkg(s.dir, "p2")]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/previous image/);
    expect(state(s)).toContain("good=t0");
    // Old and failed images are pruned to current, good and previous.
    expect(tags(s)).toEqual(["t0", "t2"]);
  });

  it("previous image: after a good release it goes back one release, and a second press returns", () => {
    const s = server();
    run(s, ["deploy", "aaa1111", pkg(s.dir, "pkg1")]);
    run(s, ["deploy", "bbb2222", pkg(s.dir, "pkg2")]);
    expect(run(s, ["previous"]).status).toBe(0);
    expect(state(s)).toBe("current=aaa1111\ngood=aaa1111\nprevious=bbb2222\n");
    expect(run(s, ["previous"]).status).toBe(0);
    expect(state(s)).toBe("current=bbb2222\ngood=bbb2222\nprevious=aaa1111\n");
  });

  it("previous image: says so plainly when there is nothing earlier, and when the image is gone", () => {
    const s = server();
    run(s, ["deploy", "aaa1111", pkg(s.dir, "pkg1")]);
    const none = run(s, ["previous"]);
    expect(none.status).toBe(1);
    expect(none.stderr).toMatch(/no earlier image/);
    run(s, ["deploy", "bbb2222", pkg(s.dir, "pkg2")]);
    writeFileSync(s.images, "");
    expect(run(s, ["previous"]).stderr).toMatch(/is no longer on this server/);
  });

  it("the compose file tags both built images with ROOFTEC_IMAGE_TAG", () => {
    const compose = readFileSync(join(ROOT, "deploy/docker-compose.yml"), "utf8");
    expect(compose).toContain("image: rooftec-app:${ROOFTEC_IMAGE_TAG:-local}");
    expect(compose).toContain("image: rooftec-db:${ROOFTEC_IMAGE_TAG:-local}");
  });
});
