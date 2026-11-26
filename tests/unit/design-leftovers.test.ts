import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Design draft 1, Cream (restyle-plan.md "Tests that pin the rules", rule 5; approved-restyle-plan.md additions):
// Carson's templates are mockups made from example data. Their footer words, example badges, the template company
// name, the bell, the "Satellite" layer and the two accents that are not the app's (the old quartzite #983e55 and the
// Blue variant #064cff) must never reach the app. This greps every source file under app/.

// The roots: the app's source, and public/ (the manifest and the service worker carry words too). Text files only.
const roots = [join(process.cwd(), "app"), join(process.cwd(), "public")];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(tsx?|css|html|json|svg|webmanifest|js)$/.test(name) ? [path] : [];
  });
}

// [what the test reports, the pattern, the short name the port report lists the generated files' hits under]
const forbidden: [string, RegExp, string][] = [
  ["the template footer: Design template", /design template/i, "Design template"],
  ["the template footer: Example data", /example data/i, "Example data"],
  ["the template footer: Proposed layout", /proposed layout/i, "Proposed layout"],
  ["the template badge: Illustrative example", /illustrative example/i, "Illustrative example"],
  ["the template badges: Example only / Example property", /example (only|property)\b/i, "Example only/property"],
  ["the template company name", /deyoung contracting/i, "DeYoung Contracting"],
  ["the Satellite layer (no licensed source)", /satellite/i, "Satellite"],
  ["bell markup (no notification feature)", /\bbell\b|🔔|notifications?["'`]/i, "bell"],
  ["the superseded quartzite accent", /#983e55/i, "#983e55"],
  ["the Blue variant's accent", /#064cff/i, "#064cff"],
  ["typed company name other than Rooftec (F33: the manifest and the rest of public/)", /deyoung/i, "DeYoung"],
];

// The screens generated from the pinned design (A1b, `npm run port`) are left out of the plain scan: they are the
// pinned design's own words, checked against the pin by port:verify-canvas and port:check, and they ship only in
// test builds. They are not left out silently: their hits are listed by file in docs/tasks/A1b-port-report.md
// (checked below), and a generated file that any scanned app file imports is scanned like the rest, so a screen
// cannot be wired into the app while it still holds one of these words. The old screens are always scanned.
const generated = /^(app\/ui\/generated\/|app\/ui\/legacy\/|app\/styles\/pages\/|app\/styles\/canvas-shared\.css$)/;

const all = roots
  .flatMap(files)
  .map((path) => ({ path: relative(process.cwd(), path).split("\\").join("/"), text: readFileSync(path, "utf8") }));
const byPath = new Map(all.map((s) => [s.path, s]));
const skipped = all.filter((s) => generated.test(s.path));

/** Relative imports of a source file (ES imports, dynamic imports, CSS @import), resolved to app/ paths. */
function imports(s: { path: string; text: string }): string[] {
  const specs = [...s.text.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']|@import\s+(?:url\()?["']([^"']+)["']/g)]
    .map((m) => m[1] ?? m[2] ?? m[3] ?? "")
    .filter((x) => x.startsWith("."));
  const out: string[] = [];
  for (const spec of specs) {
    const base = relative(process.cwd(), resolve(dirname(s.path), spec.replace(/\?.*$/, ""))).split("\\").join("/");
    const hit = ["", ".ts", ".tsx", ".js", "/index.ts", "/index.tsx"].map((x) => base + x).find((p) => byPath.has(p));
    if (hit) out.push(hit);
  }
  return out;
}

// Every generated file reachable from a scanned app file is scanned too.
const reached = new Set<string>();
{
  const queue = all.filter((s) => !generated.test(s.path)).map((s) => s.path);
  const seen = new Set(queue);
  while (queue.length) {
    for (const p of imports(byPath.get(queue.shift()!)!)) {
      if (seen.has(p)) continue;
      seen.add(p);
      queue.push(p);
      if (generated.test(p)) reached.add(p);
    }
  }
}

const sources = all.filter((s) => !generated.test(s.path) || reached.has(s.path));

describe("no template leftovers in app/", () => {
  it("finds the app's source files", () => {
    expect(sources.length).toBeGreaterThan(20);
    expect(sources.some((s) => s.path.endsWith("Shell.tsx"))).toBe(true);
    expect(sources.some((s) => s.path.endsWith(".css"))).toBe(true);
  });

  it.each(forbidden)("has no %s", (_what, pattern) => {
    const hits = sources.flatMap((s) =>
      s.text
        .split("\n")
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => pattern.test(line))
        .map(({ line, i }) => `${s.path}:${i + 1}: ${line.trim().slice(0, 120)}`),
    );
    expect(hits).toEqual([]);
  });

  it("lists the generated files' hits in the port report, file by file", () => {
    const report = readFileSync(join(process.cwd(), "docs/tasks/A1b-port-report.md"), "utf8");
    const at = report.indexOf("## Template words in the generated files");
    expect(at).toBeGreaterThan(0);
    const section = report.slice(at).split(/\n## /)[0]!;
    const listed = section.split("\n").filter((l) => l.startsWith("- `"));
    const expected = skipped
      .map((s) => {
        const lines = s.text.split("\n");
        const hits = forbidden.map(([, re, short]) => [short, lines.filter((l) => re.test(l)).length] as const).filter(([, n]) => n > 0);
        return hits.length ? `- \`${s.path}\`: ${hits.map(([w, n]) => `${w} ${n}`).join("; ")}` : null;
      })
      .filter((l): l is string => l !== null)
      .sort();
    expect(skipped.length).toBeGreaterThan(70);
    expect(listed).toEqual(expected);
  });

  it("scans a generated file once an app file imports it", () => {
    // The walk is live: a route that imports a screen (or the canvas styles) brings that file into the scan.
    const fake = { path: "app/routes/x.tsx", text: 'import S from "../ui/generated/SignIn";\nimport "../styles/canvas-shared.css";' };
    expect(imports(fake)).toEqual(["app/ui/generated/SignIn.tsx", "app/styles/canvas-shared.css"]);
    for (const p of reached) expect(sources.some((s) => s.path === p), p).toBe(true);
  });

  it("would catch a leftover (the patterns are live)", () => {
    for (const sample of ["Design template · Example data · Proposed layout", "DeYoung Contracting", "DeYoung Roofing's job files", "Satellite", '<svg className="bell">', "color: #983E55", "#064CFF"]) {
      expect(forbidden.some(([, p]) => p.test(sample)), sample).toBe(true);
    }
  });
});
