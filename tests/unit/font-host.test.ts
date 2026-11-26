// A2 (plan 1.1, Fonts row): the app bundles its typefaces and names no outside font host. The design files link
// IBM Plex from a font service; the port leaves that link out (port:verify-canvas, check 3b), and app/styles/fonts.css
// brings the same families and weights from the @fontsource packages. The end-to-end half, that a page's requests stay
// on the app's own origin, is tests/e2e/a2-fonts.spec.ts.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const FONT_HOST = /fonts\.googleapis\.com|fonts\.gstatic\.com|typekit\.net|fonts\.bunny\.net|fast\.fonts\.net|fontawesome\.com/i;

function files(rel: string): string[] {
  const abs = join(ROOT, rel);
  if (statSync(abs).isFile()) return [rel];
  return readdirSync(abs).flatMap((n) => files(join(rel, n)));
}

describe("no outside font host", () => {
  const scanned = ["app", "public", "server", "packages/domain/src"].flatMap(files).filter((f) => /\.(tsx?|jsx?|mjs|css|html|json|webmanifest)$/.test(f));

  it("is named anywhere in the app's sources, generated screens and styles included", () => {
    expect(scanned.length).toBeGreaterThan(150);
    expect(scanned.some((f) => f.startsWith("app/ui/generated/"))).toBe(true);
    const hits = scanned.filter((f) => FONT_HOST.test(readFileSync(join(ROOT, f), "utf8"))).map((f) => relative(ROOT, join(ROOT, f)));
    expect(hits).toEqual([]);
  });

  it("is what the design files link, which is why the app bundles the same faces", () => {
    const link = readFileSync(join(ROOT, "design/canvas/v1/_Shell.dc.html"), "utf8").match(/<link href="([^"]+)" rel="stylesheet">/)?.[1] ?? "";
    expect(link).toMatch(FONT_HOST);
    const weights = Object.fromEntries([...link.matchAll(/family=IBM\+Plex\+(Sans|Mono):wght@([0-9;]+)/g)].map((m) => [m[1]!.toLowerCase(), m[2]!.split(";").map(Number)]));
    const css = readFileSync(join(ROOT, "app/styles/fonts.css"), "utf8");
    const imports = [...css.matchAll(/@import "([^"]+)";/g)].map((m) => m[1]);
    expect(imports).toEqual([...weights.sans!.map((w) => `@fontsource/ibm-plex-sans/${w}.css`), ...weights.mono!.map((w) => `@fontsource/ibm-plex-mono/${w}.css`)]);
    // each imported sheet points only at the package's own files
    for (const i of imports) {
      const sheet = readFileSync(join(ROOT, "node_modules", i!), "utf8");
      for (const m of sheet.matchAll(/url\(([^)]+)\)/g)) expect(m[1], i).toMatch(/^\.\/files\/ibm-plex-(sans|mono)-[a-z-]+-\d00-normal\.woff2?$/);
    }
  });

  it("is reached by the root, which links the bundled faces on every page", () => {
    const root = readFileSync(join(ROOT, "app/root.tsx"), "utf8");
    expect(root).toMatch(/import fonts from "\.\/styles\/fonts\.css\?url";/);
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { dependencies: Record<string, string> };
    expect(pkg.dependencies["@fontsource/ibm-plex-sans"]).toBe("5.3.0");
    expect(pkg.dependencies["@fontsource/ibm-plex-mono"]).toBe("5.3.0");
  });
});
