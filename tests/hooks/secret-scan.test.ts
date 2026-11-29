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

  it("blocks an AWS secret access key in each common spelling, and lets a name with no value through (A52)", () => {
    // AWS's documented example secret, assembled at runtime so this file holds no key.
    git("reset", "-q"); // the blocked commit above left its file staged
    const fakeSecret = ["wJalrXUtnFEMI", "/K7MDENG/", "bPxRfiCYEXAMPLEKEY"].join("");
    const spellings = [
      `aws_secret_access_key = ${fakeSecret}`,
      `AWS_SECRET_ACCESS_KEY=${fakeSecret}`,
      `export AWS_SECRET_ACCESS_KEY="${fakeSecret}"`,
      `"SecretAccessKey": "${fakeSecret}"`,
      `secret_access_key: ${fakeSecret}`,
    ];
    spellings.forEach((line, i) => {
      const file = `aws-${i}.txt`;
      writeFileSync(join(repo, file), `${line}\n`);
      git("add", file);
      const result = git("commit", "-q", "-m", `secret ${i}`);
      expect(result.status, line.replace(fakeSecret, "<value>")).not.toBe(0);
      expect(result.stderr).toContain(`${file}:1: AWS secret access key`);
      git("reset", "-q", "--", file);
      rmSync(join(repo, file));
    });
    writeFileSync(join(repo, "clean-aws.txt"), "AWS_SECRET_ACCESS_KEY is never set here; the server uses its role.\nexport AWS_SECRET_ACCESS_KEY=\n");
    git("add", "clean-aws.txt");
    expect(git("commit", "-q", "-m", "names only").status).toBe(0);
  });
});
