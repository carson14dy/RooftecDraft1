import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// T2 acceptance: the pre-commit hook blocks a planted fake key (N18-20).
const root = process.cwd();
let repo = "";

function git(...args: string[]) {
  return spawnSync("git", ["-c", "user.name=Hook Test", "-c", "user.email=hook-test@example.invalid", ...args], {
    cwd: repo,
    encoding: "utf8",
  });
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "rooftec-hook-"));
  mkdirSync(join(repo, "scripts"));
  mkdirSync(join(repo, ".githooks"));
  copyFileSync(join(root, "scripts/secret-scan.mjs"), join(repo, "scripts/secret-scan.mjs"));
  copyFileSync(join(root, ".githooks/pre-commit"), join(repo, ".githooks/pre-commit"));
  chmodSync(join(repo, ".githooks/pre-commit"), 0o755);
  git("init", "-q");
  git("config", "core.hooksPath", ".githooks");
});

afterAll(() => rmSync(repo, { recursive: true, force: true }));

describe("pre-commit secret scan (N18-20)", () => {
  it("lets a clean commit through", () => {
    writeFileSync(join(repo, "notes.txt"), "Measured pitch 7/12 on the main plane.\n");
    git("add", "notes.txt");
    expect(git("commit", "-q", "-m", "clean").status).toBe(0);
  });

  it("blocks a planted fake key and names the file", () => {
    // AWS's documented example key, assembled at runtime so this file holds no key.
    const fakeKey = ["AKIA", "IOSFODNN7", "EXAMPLE"].join("");
    writeFileSync(join(repo, "settings.txt"), `aws_access_key_id = ${fakeKey}\n`);
    git("add", "settings.txt");
    const result = git("commit", "-q", "-m", "planted key");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("settings.txt:1: AWS access key ID");
    expect(git("log", "--oneline").stdout.trim().split("\n")).toHaveLength(1);
  });
});
