// The canvas check suite, pointed at the app (A3; plan 1.5, gate 2; plan 4.1 "Screen done": all ten canvas checks).
// Each page in PAGES (pages.ts) is opened in the sample test build (the 28 artboards and the shell template at their app
// addresses, on the design's sample data) and checked with the ten checks of run.ts, one test per check. A3 checks
// the shell template, A4 the Dashboard in the office frame; each screen task adds its page to pages.ts.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { PAGES } from "./pages";
import { gather, type Gathered, popupCountFault, readWords, wordHits } from "./run";
import { pageTitle, parseShard, shardPages } from "./shard";

const WORDS = readWords(readFileSync(new URL("./words.txt", import.meta.url), "utf8"));

/**
 * Checks 1 and 2 run the canvas build's design detector, an outside tool that is not in the repository or in CI. It
 * runs only where CANVAS_DETECTOR names its command (`<command> detect --json --viewport <w>x<h> <url>`), and is
 * reported as not run otherwise.
 */
function detect(viewport: string, url: string): { n: number; list: unknown[] } {
  const r = spawnSync(process.env.CANVAS_DETECTOR!, ["detect", "--json", "--viewport", viewport, url], { encoding: "utf8", timeout: 240_000, env: { ...process.env, DO_NOT_TRACK: "1" } });
  try {
    const j = JSON.parse(r.stdout) as unknown;
    const list = Array.isArray(j) ? j : ((j as { findings?: unknown[]; issues?: unknown[] }).findings ?? (j as { issues?: unknown[] }).issues ?? []);
    return { n: list.length, list };
  } catch {
    return { n: -1, list: [String(r.stdout || r.stderr || r.error).slice(0, 300)] };
  }
}

export const CRAWL_TIMEOUT_MS = 1_500_000;

// CANVAS_GATE_SHARD=k/N (the canvas job of ci.yml): this process crawls its share of the pages (shard.ts); unset: all.
for (const gp of shardPages(PAGES, parseShard(process.env.CANVAS_GATE_SHARD))) {
  test.describe(pageTitle(gp), () => {
    // The whole crawl of one page runs in its beforeAll, capped at 25 minutes. The pages of a shard run one after the other
    // inside the canvas shard's cap in ci.yml (60 minutes), which also covers npm ci and the build, so a pull request and
    // main crawl one page at depth full (the shell template: 13.3 and 14.1 minutes on 2 cores, 2026-11-28) and the rest at
    // depth top (the Dashboard: about 3 minutes); pages.ts holds the budget and tests/visual/README.md the measurements.
    test.describe.configure({ mode: "serial", timeout: CRAWL_TIMEOUT_MS });
    let g: Gathered;

    test.beforeAll(async ({ browser, baseURL }) => {
      test.setTimeout(CRAWL_TIMEOUT_MS);
      g = await gather(browser, baseURL!, gp);
      console.log(`canvas gate ${gp.board} (depth ${g.depth}): ${g.crawl.counted} presses, ${g.pop.tested} popups, ${g.texts.length} strings read`);
      for (const ph of g.phases) console.log(`  ${ph.name}: ${ph.seconds} s, ${ph.loads} page loads`);
    });

    for (const [n, vp] of [
      [1, "1440x900"],
      [2, "390x844"],
    ] as const) {
      test(`${n}. design detector at ${vp}`, ({ baseURL }) => {
        test.skip(!process.env.CANVAS_DETECTOR, "not run: the design detector is an outside tool; set CANVAS_DETECTOR to its command to run it");
        const d = detect(vp, baseURL + gp.path);
        expect(d.n, JSON.stringify(d.list).slice(0, 2000)).toBe(0);
      });
    }

    const sizes = () => Object.keys(g.meas);
    test("3. touch targets: 24 px with a mouse, 44 px with touch, popups included", () => {
      const small = sizes().flatMap((s) => g.meas[s]!.small.map((x) => `${s}: ${x}`));
      expect(small).toEqual([]);
    });
    test("4. contrast: 4.5 to 1, or 3 to 1 for large text", () => {
      expect([...new Set(sizes().flatMap((s) => g.meas[s]!.lowContrast))]).toEqual([]);
    });
    test("5. every control has a name", () => {
      expect([...new Set(sizes().flatMap((s) => g.meas[s]!.unnamed))]).toEqual([]);
    });
    test("6. no sideways scroll", () => {
      expect(sizes().filter((s) => g.meas[s]!.overflow).map((s) => `${s} ${g.meas[s]!.overflow}`)).toEqual([]);
    });
    test("7. no page error through load, click-through and popups", () => {
      expect([...new Set(g.errors)]).toEqual([]);
    });
    test("8. every popup closes on Esc, Close and an outside click, and gives focus back", () => {
      expect(popupCountFault(gp, g.pop.tested)).toBeNull();
      expect(g.pop.faults).toEqual([]);
    });
    test("9. every control does something; no href=\"#\"", () => {
      expect(g.crawl.counted).toBeGreaterThan(0);
      expect({ dead: g.crawl.dead, notClickable: g.crawl.errors, hashLinks: g.hashLinks }).toEqual({ dead: [], notClickable: [], hashLinks: [] });
    });
    test("10. the word list: no third-party name, no unfinished wording", () => {
      const { hits } = wordHits(WORDS, g.texts);
      expect(g.texts.length).toBeGreaterThan(0);
      expect(hits).toEqual([]);
    });
  });
}
