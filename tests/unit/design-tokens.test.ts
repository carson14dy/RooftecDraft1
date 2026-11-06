import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Design draft #1 (b1-slice.md, Design): text contrast 4.5:1 and controls 3:1, and the CSS tokens
// must match tokens.json, the one source the contrast pairs are checked against.

type Pair = { fg: string; bg: string; min: number; use: string };
type Tokens = { color: Record<string, string>; contrastPairs: Pair[]; touch: { minTarget: number } };

const dir = join(process.cwd(), "docs", "design");
const tokens = JSON.parse(readFileSync(join(dir, "tokens.json"), "utf8")) as Tokens;
const css = readFileSync(join(dir, "tokens.css"), "utf8");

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

describe("design tokens", () => {
  it.each(tokens.contrastPairs)("$fg on $bg reaches $min:1 ($use)", ({ fg, bg, min }) => {
    const f = tokens.color[fg];
    const b = tokens.color[bg];
    expect(f, `colour ${fg} is defined`).toBeDefined();
    expect(b, `colour ${bg} is defined`).toBeDefined();
    expect(contrast(f as string, b as string)).toBeGreaterThanOrEqual(min);
  });

  it("checks every text role against 4.5:1 and every control role against 3:1", () => {
    const floors = new Map(tokens.contrastPairs.map((p) => [`${p.fg}/${p.bg}`, p.min]));
    for (const role of ["text", "muted", "accent", "positive", "negative", "warning"]) {
      expect(floors.get(`${role}/surface`), `${role} on surface is listed`).toBe(4.5);
    }
    expect(floors.get("control/surface")).toBe(3);
    expect(floors.get("control/ground")).toBe(3);
  });

  it("keeps tokens.css in step with tokens.json", () => {
    const props = rootProperties(css);
    // The dark logo colours live only in tokens.json and the logo files.
    const jsonOnly = new Set(["logo-dark-ground", "logo-accent-on-dark"]);
    for (const [name, value] of Object.entries(tokens.color)) {
      if (jsonOnly.has(name)) continue;
      expect(props.get(name)?.toLowerCase(), `--${name} in tokens.css`).toBe(value.toLowerCase());
    }
  });

  it("sets touch targets at 48 px", () => {
    expect(tokens.touch.minTarget).toBe(48);
    expect(rootProperties(css).get("touch")).toBe("48px");
  });
});
