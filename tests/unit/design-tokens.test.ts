// The pinned design's tokens in the app (A2; plan 1.1, Tokens row; G18). Every colour, type, radius and spacing token
// equals DESIGN.md and the design files; the breakpoints equal the design files' own styles; the contrast pairs hold.
// The sources, read here on their own (not through the port tool, so the tool cannot vouch for itself):
//   design/canvas/v1/DESIGN.md and the 29 design files (the pin; never edited);
//   app/styles/tokens.css, tokens-added.css, shell.css, kit.css and pages/ (written by npm run port);
//   app/styles/fonts.css (the bundled typefaces) and docs/design/tokens.json (the recorded list).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { STAGE_SPRITE_DEFS, STAGE_SYMBOLS, StageSprite } from "../../app/ui/StageSprite";
import { STAGES, stageBadge, stageColor } from "../../app/ui/runtime";

const ROOT = process.cwd();
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const PIN = "design/canvas/v1";

type Role = { role: string; size: number; lineHeight: number | string; letterSpacing?: string; weight?: number; mono?: boolean; rule: string; sheet: string };
type Radius = { use: string; px: number; rule: string; sheet: string };
type Anchor = { rule: string; sheet: string; px: number | number[]; value?: string };
type Pair = { fg: string; bg: string; min: number; use: string };
interface Tokens {
  color: Record<string, string>;
  displayP3: Record<string, string>;
  type: { families: { sans: string; mono: string }; weights: { sans: number[]; mono: number[] }; roles: Role[] };
  radii: Radius[];
  spacing: { base: number; scale: number[]; gridGap: Anchor; cardPadding: Anchor; pageGutter: Anchor };
  shadow: Record<string, { value: string; rule: string }>;
  breakpoints: { designMd: number[]; styles: Record<"max-width" | "min-width", number[]> };
  contrastPairs: Pair[];
  belowThreeToOne: { fg: string; bg: string; use: string }[];
}

const tokens = JSON.parse(read("docs/design/tokens.json")) as Tokens;
const designMd = read(`${PIN}/DESIGN.md`);
const pinFiles = readdirSync(join(ROOT, PIN))
  .filter((f) => f.endsWith(".dc.html"))
  .sort();
/** The `<style>` text of a design file (its one style element, in the helmet). */
const pinStyle = (f: string) => {
  const src = read(`${PIN}/${f}`);
  const m = /<helmet>[\s\S]*?<style>([\s\S]*?)<\/style>[\s\S]*?<\/helmet>/.exec(src);
  if (!m?.[1]) throw new Error(`${f}: no <style> in its helmet`);
  return m[1];
};
const pinStyles = new Map(pinFiles.map((f) => [f, pinStyle(f)]));
const shellPin = pinStyles.get("_Shell.dc.html")!;

const sheet = (rel: string) => read(rel);
const appTokens = sheet("app/styles/tokens.css");
const appAdded = sheet("app/styles/tokens-added.css");
const appShell = sheet("app/styles/shell.css");
const appKit = sheet("app/styles/kit.css");
const pageSheets = readdirSync(join(ROOT, "app/styles/pages"))
  .filter((f) => f.endsWith(".css"))
  .map((f) => sheet(`app/styles/pages/${f}`));

const uncomment = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Custom properties declared in every `:root{}` block of a CSS text. */
function rootProps(css: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of uncomment(css).matchAll(/:root\s*\{([^{}]*)\}/g)) {
    for (const d of (b[1] ?? "").matchAll(/(--[A-Za-z0-9-]+)\s*:\s*([^;]+?)\s*(?:;|$)/g)) out.set(d[1]!.slice(2), d[2]!);
  }
  return out;
}

/** Top-level rules (outside any @-block) of a CSS text: selector -> declarations, first occurrence. */
function topRules(css: string): Map<string, string> {
  const out = new Map<string, string>();
  const s = uncomment(css);
  let depth = 0;
  let prelude = "";
  let start = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "{") {
      if (depth === 0) {
        prelude = s.slice(start, i).trim();
        start = i + 1;
      }
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        if (!prelude.startsWith("@") && !out.has(prelude)) out.set(prelude, s.slice(start, i));
        start = i + 1;
      }
    }
  }
  return out;
}

/** One declaration of a declaration block. */
const decl = (body: string, prop: string) => new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(body)?.[1]?.trim();

/** The widths in a stylesheet's media queries, by kind. */
function mediaWidths(css: string): Record<"max-width" | "min-width", number[]> {
  const out = { "max-width": new Set<number>(), "min-width": new Set<number>() };
  for (const m of uncomment(css).matchAll(/@media[^{]*/g)) {
    for (const w of m[0].matchAll(/\((max-width|min-width)\s*:\s*(\d+)px\)/g)) out[w[1] as "max-width" | "min-width"].add(Number(w[2]));
  }
  return { "max-width": [...out["max-width"]].sort((a, b) => a - b), "min-width": [...out["min-width"]].sort((a, b) => a - b) };
}

/** DESIGN.md's colour tokens: table rows (`--a` / `--b` | `#x` / `#y`) and prose pairs (`--a` `#x`). */
function designMdColours(md: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of md.split("\n")) {
    if (line.startsWith("|")) {
      const cells = line.split("|").slice(1, -1);
      const nameCell = cells.find((c) => /`--[a-z0-9-]+`/.test(c));
      const hexCell = cells.find((c) => /`#[0-9A-Fa-f]{6}`/.test(c));
      if (!nameCell || !hexCell) continue;
      const names = [...nameCell.matchAll(/`--([a-z0-9-]+)`/g)].map((m) => m[1]!);
      const hexes = [...hexCell.matchAll(/`(#[0-9A-Fa-f]{6})`/g)].map((m) => m[1]!);
      expect(hexes.length, line).toBe(names.length);
      names.forEach((n, i) => out.set(n, hexes[i]!));
    } else {
      for (const m of line.matchAll(/`--([a-z0-9-]+)`\s*`(#[0-9A-Fa-f]{6})`/g)) out.set(m[1]!, m[2]!);
    }
  }
  return out;
}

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

describe("colour tokens", () => {
  const pinned = rootProps(appTokens);
  const added = rootProps(appAdded);
  const md = designMdColours(designMd);

  it("tokens.css is the pinned token block, text for text, and every design file carries the same block", () => {
    const block = /:root\{[^{}]*\}/.exec(appTokens)?.[0];
    expect(block).toBeDefined();
    expect(pinned.size).toBe(41);
    for (const [f, css] of pinStyles) {
      expect(css.includes(block!), `${f} holds the token block`).toBe(true);
      expect([...rootProps(css)], f).toEqual([...pinned]);
    }
  });

  it("every token DESIGN.md lists has the same colour in the app, and every pinned token is in DESIGN.md", () => {
    expect(md.size).toBe(42);
    for (const [name, hex] of md) {
      const app = pinned.get(name) ?? added.get(name);
      expect(app?.toLowerCase(), `--${name}`).toBe(hex.toLowerCase());
    }
    for (const name of pinned.keys()) expect(md.has(name), `--${name} is listed in DESIGN.md`).toBe(true);
  });

  it("declares --warn from DESIGN.md, the one token no pinned block declares, which Index and Settings use", () => {
    expect([...added]).toEqual([["warn", "#B45309"]]);
    expect(md.get("warn")).toBe("#B45309");
    for (const [f, css] of pinStyles) expect(rootProps(css).has("warn"), `${f} declares no --warn`).toBe(false);
    for (const f of ["Index.css", "Settings.css"]) expect(sheet(`app/styles/pages/${f}`)).toMatch(/var\(--warn\)/);
  });

  it("docs/design/tokens.json lists exactly the app's colours", () => {
    expect(Object.entries(tokens.color)).toEqual([...pinned, ...added]);
  });

  it("gives each stage its DESIGN.md colour, Display P3 value and two badge cuts in the sprite", () => {
    const sprite = renderToStaticMarkup(createElement(StageSprite));
    expect(STAGES.length).toBe(12);
    for (const s of STAGES) {
      const hex = tokens.color[`st-${s}`];
      expect(hex, s).toBe(md.get(`st-${s}`));
      expect(stageColor(s)).toBe(`var(--st-${s})`);
      for (const cut of ["small", "regular"] as const) {
        const id = stageBadge(s, cut).slice(1);
        expect(STAGE_SYMBOLS, id).toContain(id);
        const symbol = new RegExp(`<symbol id="${id}"[^>]*><use href="#rt-sq" fill="${hex}"( style="fill:color\\(display-p3 ([0-9. ]+)\\)")?`).exec(sprite);
        expect(symbol, `${id} is filled ${hex}`).not.toBeNull();
        const p3 = tokens.displayP3[`st-${s}`];
        // Lost & Dead is sRGB only (DESIGN.md)
        expect(symbol?.[2], `${id} Display P3`).toBe(p3);
        if (p3) expect(designMd).toContain(`| \`--st-${s}\` |`);
      }
    }
    // both cuts of the twelve stages, the empty badge and the map pin
    expect([...STAGE_SYMBOLS].sort()).toEqual([...STAGES.flatMap((s) => [`rts-${s}`, `rtr-${s}`]), "rts-none", "rtp-leads"].sort());
    expect([...STAGE_SPRITE_DEFS]).toEqual(["rt-sq", "rt-sheen"]);
  });

  it("draws the sprite from the shell's symbol block, symbol for symbol", () => {
    const html = read(`${PIN}/_Shell.dc.html`);
    const block = html.slice(html.indexOf("<!-- SHELL:SYMBOLS begin -->"), html.indexOf("<!-- SHELL:SYMBOLS end -->"));
    for (const id of STAGE_SYMBOLS) {
      const src = new RegExp(`<symbol id="${id}"[\\s\\S]*?</symbol>`).exec(block)?.[0];
      expect(src, id).toBeDefined();
      // the same number of drawn elements in the pin and in the sprite
      const out = new RegExp(`<symbol id="${id}"[\\s\\S]*?</symbol>`).exec(renderToStaticMarkup(createElement(StageSprite)))?.[0] ?? "";
      const count = (t: string) => (t.match(/<(path|circle|rect|use|g|line|polyline|polygon|ellipse)\b/g) ?? []).length;
      expect(count(out), id).toBe(count(src!));
    }
    // the sample houses and the shell glyphs stay with the shell (A4)
    expect(STAGE_SYMBOLS.some((id) => /^(hm|shg)-/.test(id))).toBe(false);
  });
});

describe("type, radius, spacing and shadow tokens", () => {
  const rules = {
    "app/styles/shell.css": topRules(appShell),
    "app/styles/kit.css": topRules(appKit),
    "app/styles/pages/Pipeline.css": topRules(sheet("app/styles/pages/Pipeline.css")),
    "app/styles/pages/Artboard-brj7.css": topRules(sheet("app/styles/pages/Artboard-brj7.css")),
  } as Record<string, Map<string, string>>;
  const pinOf: Record<string, string> = {
    "app/styles/shell.css": shellPin,
    "app/styles/kit.css": shellPin,
    "app/styles/pages/Pipeline.css": pinStyles.get("Pipeline.dc.html")!,
    "app/styles/pages/Artboard-brj7.css": pinStyles.get("Artboard-brj7.dc.html")!,
  };
  /** A rule's declarations in the app sheet, after checking the same rule is in the design file's own styles. */
  const rule = (sheetPath: string, selector: string) => {
    const body = rules[sheetPath]?.get(selector);
    expect(body, `${selector} in ${sheetPath}`).toBeDefined();
    expect(pinOf[sheetPath]!.includes(`${selector}{${body}}`), `${selector} is the design file's own rule`).toBe(true);
    return body!;
  };

  it("lists IBM Plex Sans 400-700 and IBM Plex Mono 400-600, as DESIGN.md and the design files' font link do", () => {
    expect(designMd).toContain("IBM Plex Sans 400/500/600/700; IBM Plex Mono 400/500/600");
    expect(tokens.type.weights).toEqual({ sans: [400, 500, 600, 700], mono: [400, 500, 600] });
    for (const f of pinFiles) {
      const link = /<link href="https:\/\/fonts\.googleapis\.com\/css2\?([^"]+)"/.exec(read(`${PIN}/${f}`))?.[1];
      expect(link, f).toBe("family=IBM+Plex+Mono:wght@400;500;600&amp;family=IBM+Plex+Sans:wght@400;500;600;700&amp;display=swap");
    }
    expect(decl(rule("app/styles/shell.css", ".sv-app"), "font-family")).toBe("'IBM Plex Sans',system-ui,sans-serif");
    expect(decl(rule("app/styles/shell.css", ".sv-num"), "font-family")).toBe("'IBM Plex Mono',monospace");
  });

  it.each(tokens.type.roles)("type: $role is $size px in $rule, as DESIGN.md's table says", (r) => {
    const row = designMd.split("\n").find((l) => l.startsWith(`| ${r.role} |`));
    expect(row, r.role).toBeDefined();
    const [, , size, weight] = row!.split("|").map((c) => c.trim());
    // DESIGN.md gives one size or a range ("15–18 mono"), a line or a range, and a weight or a range
    const nums = (t: string) => (t.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    const [s0, s1 = s0] = nums(size!.split("/")[0]!);
    expect(r.size).toBeGreaterThanOrEqual(s0!);
    expect(r.size).toBeLessThanOrEqual(s1!);
    if (r.weight) {
      const [w0, w1 = w0] = nums(weight!);
      expect(r.weight).toBeGreaterThanOrEqual(w0!);
      expect(r.weight).toBeLessThanOrEqual(w1!);
    }
    const lines = nums((size!.split("/")[1] ?? "").split(",")[0]!);
    if (typeof r.lineHeight === "number" && lines.length) {
      const [l0, l1 = l0] = lines;
      expect(r.lineHeight).toBeGreaterThanOrEqual(l0!);
      expect(r.lineHeight).toBeLessThanOrEqual(l1!);
    }
    if (r.letterSpacing) expect(size).toContain(r.letterSpacing.replace(/^-\./, "−0."));
    if (r.mono) expect(size).toMatch(/mono/);
    const body = rule(r.sheet, r.rule);
    expect(decl(body, "font-size"), r.rule).toBe(`${r.size}px`);
    expect(decl(body, "line-height"), r.rule).toBe(typeof r.lineHeight === "number" ? `${r.lineHeight}px` : r.lineHeight);
    if (r.weight) expect(decl(body, "font-weight"), r.rule).toBe(String(r.weight));
    if (r.letterSpacing) expect(decl(body, "letter-spacing"), r.rule).toBe(r.letterSpacing);
    if (r.mono) expect(decl(body, "font-family"), r.rule).toBe("'IBM Plex Mono',monospace");
  });

  it.each(tokens.radii)("radius: $use is $px px in $rule, as DESIGN.md's radii line says", (r) => {
    const line = designMd.split("\n").find((l) => l.startsWith("- Radii:"))!;
    const item = line.split(/,\s*/).find((part) => part.trimStart().startsWith(r.use));
    // the menu and the sheet have their own lines ("Menu: radius 12", "Sheet (dialog): radius 16")
    if (r.use === "sheet (dialog)") expect(designMd).toMatch(new RegExp(`Sheet \\(dialog\\): radius ${r.px},`));
    else if (r.use === "menu") expect(designMd).toMatch(new RegExp(`Menu: radius ${r.px},`));
    else {
      expect(item, r.use).toBeDefined();
      const ns = (item!.match(/\d+/g) ?? []).map(Number);
      expect(r.px).toBeGreaterThanOrEqual(ns[0]!);
      expect(r.px).toBeLessThanOrEqual(ns.at(-1)!);
    }
    expect(decl(rule(r.sheet, r.rule), "border-radius")).toBe(`${r.px}px`);
  });

  it("spacing: the 4 px base, its steps, the grid gap, card padding and page gutter match DESIGN.md and the styles", () => {
    expect(designMd).toContain(
      `${tokens.spacing.base} px base: ${tokens.spacing.scale.join(", ")}. Grid gap ${tokens.spacing.gridGap.px}; card padding ${(tokens.spacing.cardPadding.px as number[]).join("–")}; page gutter ${(tokens.spacing.pageGutter.px as number[]).join("–")}.`,
    );
    for (const n of tokens.spacing.scale) expect(n % 2).toBe(0);
    expect(decl(rule(tokens.spacing.gridGap.sheet, tokens.spacing.gridGap.rule), "gap")).toBe(`${tokens.spacing.gridGap.px}px`);
    expect(decl(rule(tokens.spacing.cardPadding.sheet, tokens.spacing.cardPadding.rule), "padding")).toBe(tokens.spacing.cardPadding.value);
    expect(decl(rule(tokens.spacing.pageGutter.sheet, tokens.spacing.pageGutter.rule), "padding")).toBe(tokens.spacing.pageGutter.value);
  });

  it("shadows and the scrim match DESIGN.md and the styles", () => {
    const flat = (s: string) => s.replace(/,\s+/g, ",");
    const md = flat(designMd);
    for (const [name, s] of Object.entries(tokens.shadow)) {
      expect(md, name).toContain(s.value);
      const body = rule("app/styles/shell.css", s.rule);
      expect(decl(body, name === "scrim" ? "background" : "box-shadow"), name).toBe(s.value);
    }
  });
});

describe("breakpoints", () => {
  it("are exactly the widths the design files' own styles use, in the app's sheets and in tokens.json", () => {
    const pin = mediaWidths([...pinStyles.values()].join("\n"));
    const app = mediaWidths([appTokens, appShell, appKit, ...pageSheets].join("\n"));
    expect(app).toEqual(pin);
    expect(tokens.breakpoints.styles).toEqual(pin);
    // the shell itself: 840 (sidebar column), 601 and 600 (phone header and toolbar strip), 480 (small phone)
    expect(mediaWidths(shellPin)).toEqual({ "max-width": [480, 600], "min-width": [601, 840] });
  });

  it("record DESIGN.md's three, which the styles use too: the styles are the source, DESIGN.md's list is incomplete", () => {
    expect(designMd).toContain("Breakpoints: 1180 (two columns), 820 (one column), 600 (phone header and toolbar strip).");
    expect(tokens.breakpoints.designMd).toEqual([1180, 820, 600]);
    for (const w of tokens.breakpoints.designMd) expect(tokens.breakpoints.styles["max-width"]).toContain(w);
  });
});

describe("contrast pairs", () => {
  it("matches the WCAG reference values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
  });

  it.each(tokens.contrastPairs)("--$fg on --$bg reaches $min:1 ($use)", ({ fg, bg, min }) => {
    const f = tokens.color[fg];
    const b = tokens.color[bg];
    expect(f, fg).toBeDefined();
    expect(b, bg).toBeDefined();
    expect(contrast(f!, b!)).toBeGreaterThanOrEqual(min);
  });

  it("lists every word colour on white, the page and the page bottom at 4.5:1", () => {
    const listed = new Set(tokens.contrastPairs.filter((p) => p.min >= 4.5).map((p) => `${p.fg}/${p.bg}`));
    for (const fg of ["ink", "ink-2", "muted", "muted-2", "alert-ink", "good", "warn"])
      for (const bg of ["white", "page", "page-bottom"]) expect(listed.has(`${fg}/${bg}`), `${fg}/${bg}`).toBe(true);
  });

  it("records the pairs the design draws under 3:1, each as a mark beside words, never as words", () => {
    for (const p of tokens.belowThreeToOne) {
      expect(contrast(tokens.color[p.fg]!, tokens.color[p.bg]!), `${p.fg} on ${p.bg}`).toBeLessThan(3.05);
      expect(tokens.contrastPairs.some((q) => q.fg === p.fg && q.bg === p.bg), `${p.fg}/${p.bg} is not also listed as passing`).toBe(false);
    }
    // every stage badge is either a passing mark or a recorded exception
    for (const s of STAGES) {
      const pair = (q: { fg: string; bg: string }) => q.fg === "white" && q.bg === `st-${s}`;
      expect(tokens.contrastPairs.some(pair) || tokens.belowThreeToOne.some(pair), s).toBe(true);
    }
  });
});
