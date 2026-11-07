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

  // T12 review F12: request SQL runs on rooftec_web, which a role reset leaves no stronger than rooftec_app. No code
  // that runs against the database steps outside that: it never resets the role, switches the session's user, sets a
  // role other than rooftec_app (by SET or by set_config), or lifts forced row-level security. `set role = $1` (a
  // membership column) is legal.
  it("server/, scripts/, ops/, db/, deploy/ and infra/ never reset the role, switch the session user or lift forced RLS", () => {
    // set_config('role', …) and set_config('session_authorization', …) are the same switches as SET ROLE and SET SESSION
    // AUTHORIZATION, and a quoted role name is still a role (F12 review, tests-7).
    const escape =
      /\breset\s+role\b|\bsession\s+authorization\b|\bset\s+(?:session\s+|local\s+)?role(?!\s*=)\s+(?!rooftec_app\b)["'\w]|\bset_config\s*\(\s*'(?:role|session_authorization)'|\bno\s+force\s+row\s+level\b|\bdisable\s+row\s+level\b/i;
    const scanned = ["server", "scripts", "ops", "db", "deploy", "infra"].flatMap((d) => {
      try {
        return files(join(ROOT, d), CODE);
      } catch {
        return [];
      }
    });
    // SQL comments are dropped first: an applied migration's comment (001: "SET LOCAL ROLE inside each tenant
    // transaction") can never be edited, and it runs nothing. Code and comments everywhere else are scanned whole.
    const statements = (f: string) => {
      const src = readFileSync(f, "utf8");
      return f.endsWith(".sql") ? src.replace(/--[^\n]*/g, "") : src;
    };
    const found = scanned.filter((f) => escape.test(statements(f))).map((f) => relative(ROOT, f));
    expect(found).toEqual([]);
    // The pattern catches what it names and lets the legal forms through, so the scan is not vacuous.
    for (const bad of [
      "reset role",
      "RESET  ROLE",
      "set role rooftec",
      "set local role postgres",
      "set session role x",
      "set session authorization rooftec",
      "alter table t no force row level security",
      "alter table t disable row level security",
      // tests-7: the same switches through set_config() or a quoted name.
      "select set_config('role', 'rooftec', true)",
      "select set_config( 'ROLE' , 'none', true)",
      "select set_config('session_authorization', 'rooftec', false)",
      'set local role "rooftec"',
      "set role 'rooftec'",
    ]) {
      expect(escape.test(bad), bad).toBe(true);
    }
    for (const ok of [
      "set local role rooftec_app",
      "update membership set role = $1, readiness_grant = $2",
      "set role=$1",
      "select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)",
      "select set_config('app.tenant_tag', $1, true)",
    ]) {
      expect(escape.test(ok), ok).toBe(false);
    }
    expect(scanned.filter((f) => /set local role rooftec_app/.test(readFileSync(f, "utf8"))).length).toBeGreaterThanOrEqual(2);
  });

  it("server/ makes database pools only through createPool(), which listens for ended connections", () => {
    const made = files(join(ROOT, "server"), [".ts", ".js"]).flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/new\s+(?:pg\.)?Pool\(/g)].map(() => relative(ROOT, f)),
    );
    expect(made).toEqual([join("server", "db.ts")]);
    expect(readFileSync(join(ROOT, "server", "db.ts"), "utf8")).toMatch(/export function createPool\([\s\S]*?new pg\.Pool\(/);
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
