import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";

// A25a re-pin rule: a text hole replaces a WHOLE text node, all the text between two element boundaries, never part of one.
// A hole next to literal text in the same run renders as several text nodes, and Chromium shapes the glyphs across them differently: the
// first re-pin moved 43 pixels in the clocks banner ("SD {{sd}} · FTC {{ftc}}") on every Dashboard case of the pixel gate.
// Two guards: (1) the generated source, where every hole is alone between two tags, so the JSX has the one child the design's text had;
// (2) the sample board rendered by the design's own logic, where each text hole is a lone span.sc-interp between two tags, holding the old run.
const HOLES = [
  "pgDateLine", "pgProdPeriod", "pgBoardHead", "pgNowLabel", "pgNowTime", "pgRevHead", "pgMatchWhat", "pgMatchBooking",
  "pgClockBanner?.job", "pgClockBanner?.sdText", "pgClockBanner?.ftcText",
];

describe("every text hole in the Dashboard board is one whole text node (A25a re-pin rule)", () => {
  it("the generated source puts each text hole alone between two tags", () => {
    const lines = readFileSync("app/ui/generated/_pages/Artboard-brj7.tsx", "utf8").split("\n");
    for (const hole of HOLES) {
      const at = lines.flatMap((l, i) => (l.includes(`v.${hole}`) ? [i] : []));
      expect(at.length, `${hole} is in the page`).toBeGreaterThan(0);
      for (const i of at) {
        expect(lines[i], `${hole}: the whole line is the one expression`).toBe(`{I(v.${hole})}`);
        expect(lines[i - 1], `${hole}: an element boundary before`).toMatch(/^<[^!]/);
        expect(lines[i + 1], `${hole}: an element boundary after`).toMatch(/^<[^!]/);
      }
    }
  });

  it("the sample board renders the design's runs as lone text nodes between tags", async () => {
    const screens = import.meta.glob<{ default: Screen; meta: BoardMeta }>("../../app/ui/generated/Artboard-brj7.tsx");
    const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/Artboard-brj7.logic.ts");
    const s = await screens["../../app/ui/generated/Artboard-brj7.tsx"]!();
    const l = await logics["../../app/ui/legacy/Artboard-brj7.logic.ts"]!();
    const html = renderToString(createElement(DcHost, { file: "Artboard-brj7", Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs: "owner" }) }));
    const lone = (run: string) => `><span class="sc-interp">${run}</span><`;
    for (const run of [
      " Mon 2:10 pm · ", " Tue 11:59 pm", "P-1039", "Saturday, November 14 · 10:12 am Central", "Nov 1–14 vs all of October",
      "Leaderboard, November", "Now 10:12", "10:12",
    ]) expect(html, run).toContain(lone(run));
    // The old banner run, whole: nothing else in the sentence is split off its neighbours.
    const sd = '<span class="sc-interp"> Mon 2:10 pm · </span>', ftc = '<span class="sc-interp"> Tue 11:59 pm</span>';
    expect(html).toContain(`SD</abbr>${sd}<abbr title="FTC cooling-off, the federal window">FTC</abbr>${ftc}</span>`);
    // No hole's text sits beside a React text-node separator.
    for (const m of html.match(/[^<>]{0,40}<!-- -->[^<>]{0,40}/g) ?? []) expect(m).not.toMatch(/Mon 2:10|Tue 11:59|10:12|November|Nov 1/);
  });
});
