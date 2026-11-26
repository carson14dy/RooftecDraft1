// The design's shared styles as the app's base sheets (A2; plan 1.1, the Tokens, Shell and kit styles and Stage
// badges rows). Our own code (W9): it cuts the pinned shell template's six shared style blocks into three sheets,
// text for text, reads the token tables of DESIGN.md, and picks the stage badges out of the shell's symbol block.
import { block, PortError } from "./split.mjs";

/** The shared style blocks, in the pin's order: SHELL:STYLE opens with the token block, the rest follow it. */
export const SHARED_CSS = ["SHELL:STYLE", "SHELL:KIT", "FRAME:PROJECT", "KIT:SHEETS", "KIT:PAPER", "KIT:MAP"];

/**
 * Cut the six shared style blocks of `_Shell` into the three base sheets, keeping the pin's order and bytes:
 *   tokens: SHELL:STYLE's begin marker and its first rule, the `:root` token block;
 *   shell:  the rest of SHELL:STYLE, to its end marker;
 *   kit:    SHELL:KIT, FRAME:PROJECT (its classes are `kit-` classes, and one rule overrides a SHELL:KIT rule, so
 *           it stays after SHELL:KIT), KIT:SHEETS, KIT:PAPER and KIT:MAP.
 * tokens + shell + kit is exactly the shared style text of the pin, which the caller checks.
 */
export function splitSharedStyles(shell) {
  const blocks = SHARED_CSS.map((n) => {
    const b = block(shell.css, n);
    if (!b) throw new PortError(shell.file, 0, `style block ${n} missing`);
    return b;
  });
  const whole = shell.style.slice(blocks[0].from, blocks.at(-1).to);
  for (let i = 1; i < blocks.length; i++) {
    if (shell.style.slice(blocks[i - 1].to, blocks[i].from).trim() !== "") throw new PortError(shell.file, 0, `text between ${SHARED_CSS[i - 1]} and ${SHARED_CSS[i]}`);
  }
  const style = blocks[0];
  const body = shell.style.slice(style.bodyFrom, style.bodyTo);
  const m = /^\s*:root\{[^{}]*\}/.exec(body);
  if (!m) throw new PortError(shell.file, 0, "SHELL:STYLE does not open with its :root token block");
  const cut = style.bodyFrom + m[0].length;
  const tokens = shell.style.slice(style.from, cut);
  const shellCss = shell.style.slice(cut, style.to);
  const kit = shell.style.slice(blocks[1].from, blocks.at(-1).to);
  // the joins: tokens + shell is SHELL:STYLE, and the space between SHELL:STYLE and SHELL:KIT is a line break
  const join = shell.style.slice(style.to, blocks[1].from);
  if (tokens + shellCss + join + kit !== whole) throw new PortError(shell.file, 0, "the three sheets do not add up to the shared style text");
  return { tokens, shell: shellCss + join, kit, whole };
}

/** Custom properties declared in a CSS text's `:root{...}` blocks, in order: Map(name -> value). */
export function rootTokens(css) {
  const out = new Map();
  for (const b of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/:root\s*\{([^{}]*)\}/g)) {
    for (const d of b[1].matchAll(/(--[A-Za-z0-9-]+)\s*:\s*([^;]+?)\s*(?:;|$)/g)) out.set(d[1], d[2]);
  }
  return out;
}

/**
 * The colour tokens DESIGN.md's tables list: every table row whose cells name tokens in backticks (`--x`, or
 * several joined by " / ") and give as many backticked hex colours, paired in order. Map(name -> "#RRGGBB").
 */
export function designMdTokens(md) {
  const out = new Map();
  const put = (n, h, line) => {
    if (out.has(n) && out.get(n) !== h) throw new Error(`DESIGN.md: ${n} is listed twice with two colours: ${line.slice(0, 80)}`);
    out.set(n, h);
  };
  for (const line of md.split("\n")) {
    // prose names a token and its colour side by side: "(`--alert` `#FF3B30`, text `--alert-ink` `#C81E1E`)"
    if (!/^\|/.test(line)) {
      for (const m of line.matchAll(/`(--[a-z0-9-]+)`\s*`(#[0-9A-Fa-f]{6})`/g)) put(m[1], m[2], line);
      continue;
    }
    if (/^\|\s*-/.test(line)) continue;
    const cells = line.split("|").slice(1, -1);
    const names = [];
    const hexes = [];
    for (const c of cells) {
      const n = [...c.matchAll(/`(--[a-z0-9-]+)`/g)].map((x) => x[1]);
      const h = [...c.matchAll(/`(#[0-9A-Fa-f]{6})`/g)].map((x) => x[1]);
      if (n.length && !names.length) names.push(...n);
      else if (h.length && !hexes.length) hexes.push(...h);
    }
    if (!names.length) continue;
    if (names.length !== hexes.length) throw new Error(`DESIGN.md: a token row names ${names.length} tokens and ${hexes.length} colours: ${line.slice(0, 80)}`);
    names.forEach((n, i) => put(n, hexes[i], line));
  }
  return out;
}

/**
 * Tokens DESIGN.md lists that the pinned token block does not declare. A token both declare must agree (else the
 * port stops: the pin and its own design notes disagree, which only Carson can settle). Returns [[name, value]].
 */
export function addedTokens(pinned, md, file) {
  const added = [];
  for (const [name, value] of md) {
    const have = pinned.get(name);
    if (have === undefined) added.push([name, value]);
    else if (have.toLowerCase() !== value.toLowerCase()) throw new PortError(file, 0, `${name} is ${have} in the token block and ${value} in DESIGN.md`);
  }
  return added;
}

/** The stage badge symbols: the small cut, the regular cut and the map pin (DESIGN.md, Stage palette). */
export const STAGE_SYMBOL = /^(rts|rtr|rtp)-/;

/**
 * The stage badges of SHELL:SYMBOLS as markup: the block's first sprite (`<svg>` with the squircle and sheen in its
 * `<defs>`), keeping only the `rts-`, `rtr-` and `rtp-` symbols. The design's house pictures (`hm-*`, the sample
 * jobs' houses) and the shell glyphs (`shg-*`, the second sprite) are left to the shell. Returns { markup, ids }.
 */
export function stageSymbols(shell) {
  const b = block(shell.html, "SHELL:SYMBOLS");
  if (!b) throw new PortError(shell.file, 0, "SHELL:SYMBOLS missing");
  const body = b.body;
  const open = /^\s*(<svg\b[^>]*>)\s*<defs>([\s\S]*?)<\/defs>/.exec(body);
  if (!open) throw new PortError(shell.file, 0, "SHELL:SYMBOLS does not open with <svg><defs>");
  const end = body.indexOf("</svg>", open[0].length);
  if (end < 0) throw new PortError(shell.file, 0, "SHELL:SYMBOLS: the first sprite has no end");
  const inner = body.slice(open[0].length, end);
  const symbols = [...inner.matchAll(/<symbol\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/symbol>/g)];
  // every byte of the sprite is a symbol or a line break, so nothing is dropped silently
  if (inner.replace(/<symbol\b[^>]*>[\s\S]*?<\/symbol>/g, "").trim() !== "") throw new PortError(shell.file, 0, "SHELL:SYMBOLS: markup between symbols");
  const kept = symbols.filter((s) => STAGE_SYMBOL.test(s[1]));
  const defs = open[2].trim();
  const markup = `${open[1]}\n<defs>\n${defs}\n</defs>\n${kept.map((s) => s[0]).join("\n")}\n</svg>`;
  return { markup, ids: kept.map((s) => s[1]), defs: [...defs.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]) };
}
