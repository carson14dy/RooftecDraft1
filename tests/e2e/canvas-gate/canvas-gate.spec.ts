// The canvas check suite, pointed at the app (A3; plan 1.5, gate 2; plan 4.1 "Screen done": all ten canvas checks).
// Each page in PAGES is opened in the sample test build (the 28 artboards and the shell template at their app
// addresses, on the design's sample data) and checked with the ten checks of run.ts, one test per check. A3 checks
// the shell template, A4 the Dashboard in the office frame; each screen task adds its page here.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

import { gather, type Gathered, type GatePage, readWords, wordHits } from "./run";

// A3: the shell template. A4: the Dashboard inside the real office frame (app/shell/), where its shell controls are the
// frame's own; the shell template goes through the same frame since A4.
export const PAGES: GatePage[] = [
  { board: "_Shell", path: "/shell" },
  { board: "Artboard-brj7", path: "/" },
];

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

for (const gp of PAGES) {
  test.describe(`${gp.board} at ${gp.path} (${gp.view ?? "owner"})`, () => {
    // The whole crawl runs in beforeAll. At depth full it took 13.3 and 14.1 minutes on 2 cores (2026-11-28), so its cap
    // is 25 minutes, inside the visual job's 30-minute cap in ci.yml, which also covers npm ci and the builds.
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
      expect(g.pop.tested, "popups were opened, so the check looked at something").toBeGreaterThan(0);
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
