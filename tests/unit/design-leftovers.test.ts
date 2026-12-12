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
  ["bell markup (outside the files that wire the pinned shell)", /\bbell\b|🔔|notifications?["'`]/i, "bell"],
  ["the superseded quartzite accent", /#983e55/i, "#983e55"],
  ["the Blue variant's accent", /#064cff/i, "#064cff"],
  ["typed company name other than Rooftec (F33: the manifest and the rest of public/)", /deyoung/i, "DeYoung"],
];

// The screens generated from the pinned design (A1b, `npm run port`) are left out of the plain scan: they are the
// pinned design's own words, checked against the pin by port:verify-canvas and port:check, and they ship only in
// test builds. They are not left out silently: their hits are listed by file in docs/tasks/A1b-port-report.md
// (checked below), and a generated file that any scanned app file imports is scanned like the rest, so a screen
// cannot be wired into the app while it still holds one of these words. The old screens are always scanned.
const generated = /^(app\/ui\/generated\/|app\/ui\/legacy\/|app\/styles\/pages\/)/;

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

/**
 * Words the pinned design itself draws in a part the app now wires, by file (A4, 2026-11-28). The bell rule above
 * kept the Cream templates' bell out while the app had no notifications. The pinned design (design/canvas/v1, "Pin
 * now, build app", Carson, 2026-11-25) draws the notifications button in the shell's header (S7, P-06), and the plan
 * adds notifications (plan section 0, "Added"); the office frame (app/shell/) wires that header as drawn, and its count
 * is the unread notices (A20a). Only these files may hold the word, and only that word; every other rule applies to them.
 */
const PINNED_SHELL_WORDS: Record<string, string[]> = {
  "app/ui/generated/_shell/Header.tsx": ["bell"],
  "app/ui/generated/_shell/Symbols.tsx": ["bell"],
  "app/shell/bag.ts": ["bell"],
  // The notices (A20a): the list's address (/api/notifications) and the sample build's id for the header's notifications button.
  "app/shell/notices.ts": ["bell"],
  "app/sample/office.tsx": ["bell"],
  // The word files hold the pinned design's own rows for those words (A39a); every other rule still scans them (F33).
  "public/words/en.json": ["bell"],
  "public/words/es.json": ["bell"],
  // A24 (2026-12-09): the Sign in page is the first production page drawn from a generated board. The pinned design writes
  // the company and Carson on it (the subtitle, the Owner's name and number for an old invite or ended access), and its
  // shared Kit and Sheets blocks hold a sample conflict line. OPEN for Carson: whether the subtitle reads the company's
  // name from the server (F33) instead of the pinned text.
  "app/ui/generated/SignIn.tsx": ["DeYoung Contracting", "DeYoung"],
  "app/ui/generated/_shell/Kit.tsx": ["DeYoung"],
  "app/ui/generated/_shell/Sheets.tsx": ["DeYoung"],
  // A49: the Settings page parts (_pages/Settings.tsx) are drawn live. The exact lines pinned below never reach the DOM on any pane
  // (tests/e2e/a49-settings.spec.ts proves it).
  "app/ui/generated/_pages/Settings.tsx": ["bell", "DeYoung"],
  "app/pages/settings/values.ts": ["bell"],
  // A48b: the Reports page parts (_pages/Reports.tsx) hold the sample conflict line three times, in the fix, baseline and review sheets. The page
  // gives those sheets no flag and never sets kitStale, so the line never reaches the DOM (tests/unit/reports-values.test.ts renders every state with all sheets open).
  "app/ui/generated/_pages/Reports.tsx": ["DeYoung"],
};
/**
 * For a file listed here the word is allowed only on a line that holds one of these exact texts (A24 review), so a new
 * occurrence elsewhere in the same file still fails. A file not listed has its words allowed on every line.
 */
const PINNED_SHELL_TEXTS: Record<string, string[]> = {
  // The live Settings page's pane list (A50a): the Notifications pane, whose kinds are server/notifications.ts's registry.
  "app/pages/settings/values.ts": ['["notices", "Notifications"]'],
  "app/ui/generated/SignIn.tsx": ['{"DeYoung Contracting · Sioux Falls"}', '{"Carson DeYoung · Owner · "}'],
  "app/ui/generated/_shell/Kit.tsx": ['{"This changed since you opened it. Carson DeYoung edited it at 10:09 am."}'],
  "app/ui/generated/_shell/Sheets.tsx": ['{"This changed since you opened it. Carson DeYoung edited it at 10:09 am."}'],
  "app/ui/generated/_pages/Reports.tsx": ['{"This changed since you opened it. Carson DeYoung edited it at 10:09 am."}'],
  // The Settings lines the live page never draws (A49): the row warning (gated on a licence row that has a warning; none is built), the
  // popup's licence line, the conflict banner (drawn only on a conflict, which the page does not raise) and the A50 panes' lines.
  // A line now drawn live says "drawn live; true: <the source>"; a line the port gate wraps (tools/port/port.mjs GATED_PARTS) says it is gated;
  // the Data block's line is never drawn (pgIs.data is false live). tests/e2e/a49-settings.spec.ts and a50-settings.spec.ts prove each absence.
  "app/ui/generated/_pages/Settings.tsx": [
    '{"Expires within 30 days. A bell item is raised."}', // the Company pane's licence row warning: no licence row is built
    '{"A license that expires within 30 days raises a bell item."}', // the licence popup's line: A50's, never opened
    '{"This changed since you opened it. Carson DeYoung edited it at 10:09 am."}', // the sample conflict banner: never raised
    '{"A backup runs every night. If none finishes within 26 hours you are told here and in the bell."}', // A50 pane, never drawn on the live page (A49)
    '{"A license that is not entered never reads as valid. One that expires within 30 days raises a bell item."}', // gated by hasLicenceExpiry (port GATED_PARTS), off live: no notice kind raises a licence bell item
    '{"Notices arrive in the bell. Which notices each role gets:"}', // drawn live (A50a); true: notice kinds in server/notifications.ts's registry
    '{"Which notices each role gets in the bell"}', // drawn live (A50a); true: notice kinds in server/notifications.ts's registry
    '{"The alert goes to the bell of the Owner and an Admin, and of the Project manager while he holds Maps. No homeowner is messaged."}', // gated by hasAlertSettings (port GATED_PARTS), off live: no storm alert is kept
    '{"Notices you get in the bell"}', // drawn live on Your profile (A50a); true: the viewer's own choices from notification_choice, every kind in server/notifications.ts's registry
  ],
};
const allowedHere = (path: string, short: string, line: string) =>
  (PINNED_SHELL_WORDS[path] ?? []).includes(short) && (PINNED_SHELL_TEXTS[path] ?? [line]).some((t) => line.includes(t));

describe("no template leftovers in app/", () => {
  it("finds the app's source files", () => {
    expect(sources.length).toBeGreaterThan(20);
    expect(sources.some((s) => s.path.endsWith("Shell.tsx"))).toBe(true);
    expect(sources.some((s) => s.path.endsWith(".css"))).toBe(true);
  });

  it.each(forbidden)("has no %s", (_what, pattern, short) => {
    const hits = sources.flatMap((s) =>
      s.text
        .split("\n")
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => pattern.test(line) && !allowedHere(s.path, short, line))
        .map(({ line, i }) => `${s.path}:${i + 1}: ${line.trim().slice(0, 120)}`),
    );
    expect(hits).toEqual([]);
  });

  it("lets the pinned shell's word in only in the files that wire it (A4)", () => {
    for (const p of Object.keys(PINNED_SHELL_WORDS)) expect(sources.some((s) => s.path === p), `${p} is scanned`).toBe(true);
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
    // The walk is live: a route that imports a screen (or a page's styles) brings that file into the scan.
    const fake = { path: "app/routes/x.tsx", text: 'import S from "../ui/generated/SignIn";\nimport "../styles/pages/SignIn.css";' };
    expect(imports(fake)).toEqual(["app/ui/generated/SignIn.tsx", "app/styles/pages/SignIn.css"]);
    for (const p of reached) expect(sources.some((s) => s.path === p), p).toBe(true);
  });

  it("allows the pinned sign-in words only on their exact lines", () => {
    expect(allowedHere("app/ui/generated/SignIn.tsx", "DeYoung", '{"Carson DeYoung · Owner · "}')).toBe(true);
    expect(allowedHere("app/ui/generated/SignIn.tsx", "DeYoung", '{"Welcome to DeYoung"}')).toBe(false);
    expect(allowedHere("app/ui/generated/_shell/Kit.tsx", "DeYoung", "const x = 'DeYoung';")).toBe(false);
    expect(allowedHere("app/ui/generated/_shell/Header.tsx", "bell", "anything")).toBe(true);
  });

  it("would catch a leftover (the patterns are live)", () => {
    for (const sample of ["Design template · Example data · Proposed layout", "DeYoung Contracting", "DeYoung Roofing's job files", "Satellite", '<svg className="bell">', "color: #983E55", "#064CFF"]) {
      expect(forbidden.some(([, p]) => p.test(sample)), sample).toBe(true);
    }
  });
});
