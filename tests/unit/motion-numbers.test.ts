// A5 (plan 1.1, "Motion"): the office frame's motion numbers are the pinned design's own. The spring lift and squish
// on the toolbar items and the data-bounce cards, the hover delay, the rail mini popup's opening and closing, and the
// toast's two durations are read here from the shell template itself (design/canvas/v1/_Shell.dc.html: its shBounce,
// shClose, shUpdate and shToast) and compared with the values app/motion/bounce.ts and app/kit/Toast.tsx move with.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { TOAST_MS } from "../../app/kit/Toast";
import { CARDS, HOVER_DELAY_MS, POP_CLOSE, POP_OPEN, TOOLS, type BounceKind, type Spring } from "../../app/motion/bounce";

const SHELL = readFileSync(new URL("../../design/canvas/v1/_Shell.dc.html", import.meta.url), "utf8");

/** The one match of `re` in the shell template (it must be there exactly once). */
function only(re: RegExp): RegExpMatchArray {
  const all = [...SHELL.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))];
  expect(all, String(re)).toHaveLength(1);
  return all[0]!;
}

const NUM = "(-?\\d+(?:\\.\\d+)?)";
const SPRING = `\\{ type: 'spring', visualDuration: ${NUM}, bounce: ${NUM} \\}`;
const spring = (d: string, b: string): Spring => ({ type: "spring", visualDuration: Number(d), bounce: Number(b) });

/** A bind(el, upMax, upPx, dnMax, dnPx, lift, down, back…) call of the design's shBounce, for `what` (tools or cards). */
function bindCall(what: "tools" | "cards"): BounceKind {
  const m = only(new RegExp(`${what}\\.forEach\\(\\(el\\) => bind\\(el, ${NUM}, ${NUM}, ${NUM}, ${NUM}, ${SPRING}, ${SPRING}, ${SPRING}`));
  const n = m.slice(1).map(String);
  return {
    upMax: Number(n[0]),
    upPx: Number(n[1]),
    dnMax: Number(n[2]),
    dnPx: Number(n[3]),
    lift: spring(n[4]!, n[5]!),
    down: spring(n[6]!, n[7]!),
    back: spring(n[8]!, n[9]!),
  };
}

describe("the motion numbers equal the pinned shell template's (A5)", () => {
  it("the toolbar items' lift, squish and springs", () => {
    expect(TOOLS).toEqual(bindCall("tools"));
  });

  it("the data-bounce cards' lift, squish and springs", () => {
    expect(CARDS).toEqual(bindCall("cards"));
  });

  it("the hover delay before an element lifts", () => {
    const m = only(/el\.setAttribute\('data-lift', ''\); go\(1 \+ Math\.min\(upMax, upPx \/ dim\(\)\), lift\); \}, (\d+)\);/);
    expect(HOVER_DELAY_MS).toBe(Number(m[1]));
  });

  it("the rail mini popup's opening: the scale it grows from, its spring, and the reduced-motion fade", () => {
    const m = only(
      new RegExp(`M\\.animate\\(pop, reduce \\? \\{ opacity: \\[0, 1\\] \\} : \\{ opacity: \\[0, 1\\], scale: \\[${NUM}, 1\\] \\}, reduce \\? \\{ duration: ${NUM} \\} : ${SPRING}\\)`),
    );
    expect(POP_OPEN).toEqual({ from: Number(m[1]), reducedDuration: Number(m[2]), spring: spring(m[3]!, m[4]!) });
  });

  it("the rail mini popup's closing: the scale it shrinks to, its duration and easing", () => {
    const m = only(new RegExp(`M\\.animate\\(pop, \\{ opacity: 0, scale: ${NUM} \\}, \\{ duration: ${NUM}, ease: \\[${NUM}, ${NUM}, ${NUM}, ${NUM}\\] \\}\\)`));
    expect(POP_CLOSE).toEqual({ to: Number(m[1]), duration: Number(m[2]), ease: [m[3], m[4], m[5], m[6]].map(Number) });
  });

  it("the springs are off under reduced motion, and the close is not animated then (the design's own tests)", () => {
    only(/const reduce = mq\('\(prefers-reduced-motion: reduce\)'\), fine = mq\('\(hover: hover\) and \(pointer: fine\)'\);\nif \(reduce\) return;/);
    only(/if \(pop && M && M\.animate && !reduce && !outside\) \{/);
    const src = readFileSync(new URL("../../app/motion/bounce.ts", import.meta.url), "utf8");
    expect(src).toContain("if (stopped || reducedMotion()) return;");
    expect(src).toMatch(/export function popClose[^]*?if \(reducedMotion\(\)\) return null;/);
  });

  it("the toast's durations: with Undo and without", () => {
    const m = only(/ms: Number\(ms\) > 0 \? Number\(ms\) : this\._shUndo \? (\d+) : (\d+)/);
    expect(TOAST_MS).toEqual({ undo: Number(m[1]), plain: Number(m[2]) });
  });

  it("the elements that bounce are the design's", () => {
    const m = only(/tools = Array\.prototype\.slice\.call\(document\.querySelectorAll\('([^']+)'\)\)/);
    const src = readFileSync(new URL("../../app/motion/bounce.ts", import.meta.url), "utf8");
    expect(src).toContain(`'${m[1]}'`);
    const inner = only(/const INNER = '([^']+)';/);
    expect(src).toContain(`const INNER = '${inner[1]}';`);
  });
});
