// The ported design stays out of production code (A1b; SPEC 6.4, lock 1). Nothing in the app's routes, root,
// server or packages imports the design logic, the sample registry, the bridge, the draft host or the sample test build
// (app/sample, which only ROOFTEC_TEST_BUILD=sample builds). The generated
// screens are also kept out for now: some still hold sample text in their markup (port report), so a screen is
// let in by the task that wires it, once its markup is free of sample names.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(__dirname, "../..");
const SCAN = ["app/routes", "app/root.tsx", "app/routes.ts", "app/components", "app/lib", "app/map", "server", "packages"];
const FORBIDDEN = [/app\/ui\/legacy\b/, /(^|\/)legacy\/[^"']*\.logic/, /fixtures\/canvas\b/, /(^|\/)ui\/dc(\.ts)?$/, /^draft(\/|$)/, /ui\/generated\b/, /^app\/sample(\/|$)/];

function files(rel: string): string[] {
  const abs = path.join(ROOT, rel);
  let st;
  try {
    st = statSync(abs);
  } catch {
    return [];
  }
  if (st.isFile()) return /\.(m?[jt]sx?)$/.test(rel) ? [rel] : [];
  return readdirSync(abs)
    .filter((n) => n !== "node_modules")
    .flatMap((n) => files(path.join(rel, n)));
}

function specifiers(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b(?:import|export)\s[^;]*?from\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)|\brequire\(\s*["']([^"']+)["']\s*\)|\bimport\s*["']([^"']+)["']/g))
    out.push(m[1] ?? m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

describe("production code does not import the ported design", () => {
  const list = SCAN.flatMap(files);
  it("scans the production folders", () => {
    expect(list.length).toBeGreaterThan(20);
  });
  it("finds no import of the legacy logic, the registry, the bridge, the draft, the sample build or the generated screens", () => {
    const hits: string[] = [];
    for (const f of list) {
      const resolved = (s: string) => (s.startsWith(".") ? path.relative(ROOT, path.resolve(ROOT, path.dirname(f), s)).split(path.sep).join("/") : s);
      for (const s of specifiers(readFileSync(path.join(ROOT, f), "utf8"))) {
        const r = resolved(s);
        if (FORBIDDEN.some((re) => re.test(r))) hits.push(`${f}: ${s}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("the sample test build stays a test build", () => {
  it("is chosen only by ROOFTEC_TEST_BUILD=sample, into its own folder", () => {
    const config = readFileSync(path.join(ROOT, "react-router.config.ts"), "utf8");
    expect(config).toMatch(/process\.env\.ROOFTEC_TEST_BUILD === "sample"/);
    expect(config).toMatch(/appDirectory: "app\/sample", buildDirectory: "\.sample-build"/);
    expect(readFileSync(path.join(ROOT, "app/routes.ts"), "utf8")).not.toMatch(/sample|\.dc\.html/);
    for (const f of [".gitignore", ".dockerignore"]) expect(readFileSync(path.join(ROOT, f), "utf8"), f).toMatch(/^\/?\.sample-build\/?$/m);
    expect(readFileSync(path.join(ROOT, "Dockerfile"), "utf8")).not.toMatch(/sample/i);
  });
});
