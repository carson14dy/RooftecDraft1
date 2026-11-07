import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

// T12 (plan section 12): the immutability guard is a trigger, and the owner role could switch triggers off. No
// code that runs against the database does that, and only the domain may brand a CustomerDocument: everything
// else gets one from customerDocument() or the strict decoder (invariant 3).

const ROOT = process.cwd();
const SKIP = new Set(["node_modules", "build", ".react-router", ".git", "test-results", "playwright-report"]);

function files(dir: string, exts: readonly string[]): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...files(path, exts));
    else if (exts.some((e) => name.endsWith(e))) out.push(path);
  }
  return out;
}

const CODE = [".ts", ".tsx", ".js", ".mjs", ".cjs", ".sql", ".sh", ".yml", ".yaml"];

describe("no trigger bypass and no hand-made customer document", () => {
  it("server/, scripts/, ops/, db/, deploy/ and infra/ never disable a trigger or replication-role it away", () => {
    const bypass = /disable\s+trigger|session_replication_role/i;
    const found = ["server", "scripts", "ops", "db", "deploy", "infra"]
      .flatMap((d) => {
        try {
          return files(join(ROOT, d), CODE);
        } catch {
          return [];
        }
      })
      .filter((f) => bypass.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f));
    expect(found).toEqual([]);
  });

  it("casts to CustomerDocument only inside packages/domain/src", () => {
    const cast = new RegExp(["as", "CustomerDocument\\b"].join("\\s+"));
    const found = files(ROOT, [".ts", ".tsx"])
      .filter((f) => !relative(ROOT, f).startsWith(join("packages", "domain", "src")))
      .filter((f) => cast.test(readFileSync(f, "utf8")))
      .map((f) => relative(ROOT, f));
    expect(found).toEqual([]);
    // The check itself finds the domain's two brands, so it is not vacuous.
    const domain = files(join(ROOT, "packages", "domain", "src"), [".ts"]).filter((f) => cast.test(readFileSync(f, "utf8")));
    expect(domain.length).toBe(2);
  });
});
