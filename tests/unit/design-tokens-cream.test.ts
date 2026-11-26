import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Design draft 1, Cream (docs/design/design-system.md section 1; b1-slice.md, Design): text contrast 4.5:1 (3:1 for
// large text), controls and the focus ring 3:1. The CSS tokens (docs/design/cream/tokens.css and the old screens' copy
// in app/styles/old/tokens.css) must match docs/design/cream/tokens.json, the one source the contrast pairs are checked
// against. Every text-on-background pair the design system names is listed there, so a colour change that fails one
// fails here. Since A2 the Cream tokens dress only the old screens (the old-screens layout); this test stays until the
// last old screen is replaced. The pinned design's tokens are checked by design-tokens.test.ts.

type Pair = { fg: string; bg: string; min: number; large?: boolean; use: string };
type Tokens = {
  color: Record<string, string>;
  contrastPairs: Pair[];
  notTextPairs: { fg: string; bg: string; why: string }[];
  touch: { minTarget: number };
  layout: { sidebar: number };
};

const dir = join(process.cwd(), "docs", "design", "cream");
const tokens = JSON.parse(readFileSync(join(dir, "tokens.json"), "utf8")) as Tokens;
const css = readFileSync(join(dir, "tokens.css"), "utf8");
const appCss = readFileSync(join(process.cwd(), "app", "styles", "old", "tokens.css"), "utf8");

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) throw new Error(`not a six-digit hex colour: ${hex}`);
  const n = parseInt(m[1], 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** The custom properties declared in the first :root block of tokens.css (the base theme). */
function rootProperties(source: string): Map<string, string> {
  const block = /:root\s*\{([\s\S]*?)\n\}/.exec(source)?.[1] ?? "";
  const props = new Map<string, string>();
  for (const m of block.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    if (m[1] && m[2]) props.set(m[1], m[2].trim());
  }
  return props;
}

describe("contrast math", () => {
  it("matches the WCAG reference values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#ffffff")).toBeCloseTo(1, 5);
    expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });
});

describe("design tokens (Cream, the old screens)", () => {
  it.each(tokens.contrastPairs)("$fg on $bg reaches $min:1 ($use)", ({ fg, bg, min }) => {
    const f = tokens.color[fg];
    const b = tokens.color[bg];
    expect(f, `colour ${fg} is defined`).toBeDefined();
    expect(b, `colour ${bg} is defined`).toBeDefined();
    expect(contrast(f as string, b as string)).toBeGreaterThanOrEqual(min);
  });

  it("holds text pairs to 4.5:1, and only large text, controls and marks to 3:1", () => {
    const marks = new Set(["control", "focus", "pill-warning-border", "logo-accent-on-dark"]);
    for (const p of tokens.contrastPairs) {
      if (marks.has(p.fg)) expect(p.min, `${p.fg} on ${p.bg}`).toBeGreaterThanOrEqual(3);
      else expect(p.min, `${p.fg} on ${p.bg}${p.large ? " (large)" : ""}`).toBe(p.large ? 3 : 4.5);
    }
  });

  it("lists every text-on-background pair design-system.md section 1 names", () => {
    const text = new Set(tokens.contrastPairs.filter((p) => p.min === 4.5).map((p) => `${p.fg}/${p.bg}`));
    const named = [
      ...["ground", "surface", "accent-soft", "raised"].map((bg) => `text/${bg}`),
      ...["ground", "surface", "accent-soft"].map((bg) => `muted/${bg}`),
      ...["ground", "surface", "accent-soft"].map((bg) => `accent-ink/${bg}`),
      "on-accent/accent",
      ...["positive", "negative", "warning", "neutral"].map((k) => `pill-${k}-ink/pill-${k}-bg`),
      "negative/pill-negative-bg",
      "disabled-ink/disabled-bg",
      // every text role on cards
      ...["text", "muted", "accent-ink", "positive", "negative", "warning"].map((fg) => `${fg}/surface`),
    ];
    for (const pair of named) expect(text.has(pair), `${pair} is listed at 4.5:1`).toBe(true);
    const marks = new Set(tokens.contrastPairs.filter((p) => p.min === 3 && !p.large).map((p) => `${p.fg}/${p.bg}`));
    for (const pair of ["control/ground", "control/surface", "focus/ground"]) expect(marks.has(pair), `${pair} is listed at 3:1`).toBe(true);
  });

  it("never lists the ochre fill as text on a light ground: it fails, which is why accent-ink exists", () => {
    for (const p of tokens.contrastPairs) expect(p.fg, `${p.fg} on ${p.bg}`).not.toBe("accent");
    for (const p of tokens.notTextPairs) {
      expect(contrast(tokens.color[p.fg] as string, tokens.color[p.bg] as string), `${p.fg} on ${p.bg}`).toBeLessThan(4.5);
    }
    expect(tokens.color.accent?.toLowerCase()).toBe("#c38a29");
    expect(tokens.color["accent-ink"]?.toLowerCase()).toBe("#7a4f10");
  });

  it.each([
    ["docs/design/cream/tokens.css", css],
    ["app/styles/old/tokens.css", appCss],
  ])("keeps %s in step with tokens.json", (_name, source) => {
    const props = rootProperties(source);
    // The dark logo colours live only in tokens.json and the logo files.
    const jsonOnly = new Set(["logo-dark-ground", "logo-accent-on-dark"]);
    for (const [name, value] of Object.entries(tokens.color)) {
      if (jsonOnly.has(name)) continue;
      expect(props.get(name)?.toLowerCase(), `--${name}`).toBe(value.toLowerCase());
    }
  });

  it("keeps the app's token block identical to the design copy", () => {
    expect([...rootProperties(appCss)]).toEqual([...rootProperties(css)]);
  });

  it("sets touch targets at 48 px and the sidebar at 256 px", () => {
    expect(tokens.touch.minTarget).toBe(48);
    expect(rootProperties(css).get("touch")).toBe("48px");
    expect(rootProperties(css).get("sidebar-width")).toBe(`${tokens.layout.sidebar}px`);
  });
});
