import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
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

const forbidden: [string, RegExp][] = [
  ["the template footer: Design template", /design template/i],
  ["the template footer: Example data", /example data/i],
  ["the template footer: Proposed layout", /proposed layout/i],
  ["the template badge: Illustrative example", /illustrative example/i],
  ["the template badges: Example only / Example property", /example (only|property)\b/i],
  ["the template company name", /deyoung contracting/i],
  ["the Satellite layer (no licensed source)", /satellite/i],
  ["bell markup (no notification feature)", /\bbell\b|🔔|notifications?["'`]/i],
  ["the superseded quartzite accent", /#983e55/i],
  ["the Blue variant's accent", /#064cff/i],
  ["typed company name other than Rooftec (F33: the manifest and the rest of public/)", /deyoung/i],
];

// The screens generated from the pinned design (A1b, `npm run port`) are left out: they are the pinned design's own
// words, checked against the pin by port:verify-canvas and port:check, and the task that wires each screen into a
// route answers for its words (the sample-name sentinel, plan 1.3). The old screens are still scanned.
const generated = /^(app\/ui\/generated\/|app\/ui\/legacy\/|app\/styles\/pages\/|app\/styles\/canvas-shared\.css$)/;

const sources = roots
  .flatMap(files)
  .map((path) => ({ path: relative(process.cwd(), path).split("\\").join("/"), text: readFileSync(path, "utf8") }))
  .filter((s) => !generated.test(s.path));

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

  it("would catch a leftover (the patterns are live)", () => {
    for (const sample of ["Design template · Example data · Proposed layout", "DeYoung Contracting", "DeYoung Roofing's job files", "Satellite", '<svg className="bell">', "color: #983E55", "#064CFF"]) {
      expect(forbidden.some(([, p]) => p.test(sample)), sample).toBe(true);
    }
  });
});
