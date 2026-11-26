// scripts/sample.mjs: the sample build's start and dev never load .env and never hand the child a database address
// or the database login secret, whatever this process holds. The sample screens run on the design's sample data.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// @ts-expect-error: plain JavaScript module without type declarations
import { childEnv, DROPPED, nodeArgs } from "../../scripts/sample.mjs";

const ROOT = path.resolve(__dirname, "../..");
const SOURCE = readFileSync(path.join(ROOT, "scripts/sample.mjs"), "utf8");

describe("sample build environment (scripts/sample.mjs)", () => {
  it("drops the database address and the database login secret from the child", () => {
    expect(DROPPED).toEqual(["DATABASE_URL", "ROOFTEC_DB_LOGIN_SECRET"]);
    const env = childEnv({ PATH: "/usr/bin", DATABASE_URL: "postgres://example.invalid/db", ROOFTEC_DB_LOGIN_SECRET: "x".repeat(64), PORT: "4000" });
    expect(env).toEqual({ PATH: "/usr/bin", PORT: "4000", ROOFTEC_TEST_BUILD: "sample" });
  });

  it("never passes .env to node, for any command", () => {
    for (const cmd of ["build", "start", "dev"]) {
      const args: string[] = nodeArgs(cmd, ["--port=4000"]);
      expect(args, cmd).not.toBeNull();
      expect(args.some((a) => /env-file|\.env/.test(a)), cmd).toBe(false);
    }
    expect(nodeArgs("other")).toBeNull();
  });

  it("has no --env-file, dotenv or loadEnv anywhere in the script", () => {
    expect(SOURCE).not.toMatch(/--env-file|dotenv|loadEnv|process\.loadEnvFile/);
  });

  it("the package scripts run it without loading .env", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> };
    for (const k of ["sample:build", "sample:start", "sample:dev", "sample:smoke"]) {
      expect(pkg.scripts[k], k).toBeDefined();
      expect(pkg.scripts[k], k).not.toMatch(/env-file|\.env/);
    }
  });
});
