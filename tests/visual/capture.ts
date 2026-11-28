// How a picture is taken, the same way for the app page and the design page (A3; plan 1.5): the same pinned browser,
// the same fonts, a frozen clock, motion off, device scale 1, at the case's viewport (1440 x 900 or 390 x 844). The
// picture is the whole page, top to bottom, not only its first screen, so everything the page draws is compared.
// The gate (gate.spec.ts) shoots the app; the re-make (remake.spec.ts, through tools/port/render-canvas.mjs) shoots
// the pinned design. Both call shoot() below, so a picture differs only when the page differs.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import type { Browser, BrowserContext, Page } from "@playwright/test";

/**
 * The pinned browser: the Playwright release in package.json and the CI image built for it, by digest. CI runs the
 * gate inside this image (.github/workflows/ci.yml, the visual job), and the reference pictures are made inside it
 * (README.md), so both sides use the same browser build, system libraries and font rasterizer.
 */
export const PINNED = {
  playwright: "1.63.0",
  image: "mcr.microsoft.com/playwright:v1.63.0-noble@sha256:eff16c30e6f3f4af0a03fa4b706120d5e9b0891c344a27d64559aff5900a4a27",
};

/** The sample clock: the same fixed instant tests/sample/links.mjs uses, so dates and times on screen never move. */
export const FIXED_TIME = new Date("2026-11-25T15:00:00-06:00");

/** Chromium flags for repeatable rasterizing (the set A2's before-and-after screenshots used). */
export const LAUNCH_ARGS = [
  "--force-color-profile=srgb",
  "--disable-partial-raster",
  "--disable-skia-runtime-opts",
  "--font-render-hinting=none",
  "--disable-lcd-text",
  "--disable-gpu",
  "--disable-threaded-animation",
  "--disable-threaded-scrolling",
  "--disable-checker-imaging",
];

export type Case = {
  /** The picture's name: tests/visual/goldens/<id>.png. */
  id: string;
  /** The pinned design file the reference picture is rendered from (design/canvas/v1/<board>.dc.html). */
  board: string;
  /** The app page the gate compares with it: a test-build-only address of the sample build (plan 1.3, Stage 1). */
  app: string;
  /** The viewport the page is laid out in. The picture is this wide and as tall as the whole page (shoot()). */
  width: number;
  height: number;
  /**
   * Browser storage set before the page's first script runs, on both sides (A4): a state the viewer chose earlier, such
   * as the collapsed sidebar (`rooftec.side`, the key the design and the office frame share).
   */
  storage?: Record<string, string>;
};

/**
 * The states the gate covers. A3: the shell template at both sizes. A4: the Dashboard artboard inside the real office
 * frame (app/shell/, drawn around every office page of the sample build), at 1440 with the sidebar open and collapsed,
 * and at 390, the phone header. The shell template's two cases go through the same frame since A4. Each later screen
 * task adds its own rows (plan 1.5: every artboard as Owner, every shell popup, the role views, the empty company, the
 * panel states, the kit).
 */
export const CASES: Case[] = [
  { id: "shell-1440x900", board: "_Shell", app: "/shell", width: 1440, height: 900 },
  { id: "shell-390x844", board: "_Shell", app: "/shell", width: 390, height: 844 },
  { id: "dashboard-1440x900", board: "Artboard-brj7", app: "/", width: 1440, height: 900 },
  { id: "dashboard-collapsed-1440x900", board: "Artboard-brj7", app: "/", width: 1440, height: 900, storage: { "rooftec.side": "closed" } },
  { id: "dashboard-390x844", board: "Artboard-brj7", app: "/", width: 390, height: 844 },
];

/** The selector that is present once a page has its board on screen. */
export const READY = {
  /** The sample build marks the mounted board on the root element (app/ui/dc.ts). */
  app: (board: string) => `html[data-dc-mounted="${board}"] div.sc-host`,
  /** The design tool's runtime puts the board in a host element. */
  design: () => "div.sc-host",
};

/** The seven faces the design's font link asks for, from the @fontsource packages the app bundles (A2). */
const FONT_SHEETS = [
  "@fontsource/ibm-plex-sans/400.css",
  "@fontsource/ibm-plex-sans/500.css",
  "@fontsource/ibm-plex-sans/600.css",
  "@fontsource/ibm-plex-sans/700.css",
  "@fontsource/ibm-plex-mono/400.css",
  "@fontsource/ibm-plex-mono/500.css",
  "@fontsource/ibm-plex-mono/600.css",
];

/**
 * The answer to the design's Google Fonts link: the app's own bundled faces (app/styles/fonts.css imports the same
 * seven sheets), each font file pointed at `base` + its path under node_modules. So both sides draw with the same
 * font files, and no request leaves the machine.
 */
export function designFontCss(base: string): { css: string; files: Map<string, string> } {
  const require = createRequire(import.meta.url);
  const files = new Map<string, string>();
  const css = FONT_SHEETS.map((sheet) => {
    const path = require.resolve(sheet);
    const pkg = sheet.split("/").slice(0, 2).join("/");
    return readFileSync(path, "utf8").replace(/url\(\.\/files\/([^)]+)\)/g, (_m, name: string) => {
      const served = `/_fonts/${pkg}/files/${name}`;
      files.set(served, join(dirname(path), "files", name));
      return `url(${base}${served})`;
    });
  }).join("\n");
  return { css, files };
}

/**
 * A fresh context for one case: the case's viewport at device scale 1, light colours, reduced motion, US English,
 * Central time, no service worker. Only 127.0.0.1 is reachable; on the design side the Google Fonts sheet is answered
 * with `fontCss` (designFontCss), and every other outside request is refused.
 */
export async function newCaseContext(browser: Browser, c: Case, fontCss?: string): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    viewport: { width: c.width, height: c.height },
    deviceScaleFactor: 1,
    colorScheme: "light",
    reducedMotion: "reduce",
    forcedColors: "none",
    locale: "en-US",
    timezoneId: "America/Chicago",
    serviceWorkers: "block",
  });
  if (c.storage) {
    const entries = Object.entries(c.storage);
    await ctx.addInitScript((pairs: [string, string][]) => {
      for (const [k, v] of pairs) window.localStorage.setItem(k, v);
    }, entries);
  }
  await ctx.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => {
      const u = new URL(route.request().url());
      if (fontCss && u.hostname === "fonts.googleapis.com") return route.fulfill({ status: 200, contentType: "text/css", body: fontCss });
      return route.abort();
    },
  );
  return ctx;
}

/** Waits until the page is still: fonts loaded, no DOM change for `quiet` ms, then two frames. */
async function still(page: Page, quiet = 600, max = 15_000): Promise<void> {
  await page.evaluate(
    ([quiet, max]) =>
      new Promise<void>((done) => {
        const t0 = performance.now();
        let last = performance.now();
        const mo = new MutationObserver(() => (last = performance.now()));
        mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        const tick = () => {
          const now = performance.now();
          if (now - last >= quiet || now - t0 >= max) {
            mo.disconnect();
            requestAnimationFrame(() => requestAnimationFrame(() => done()));
          } else setTimeout(tick, 50);
        };
        void document.fonts.ready.then(tick);
      }),
    [quiet, max] as const,
  );
}

/**
 * Opens `url` in a fresh page of `ctx` at the frozen clock, waits for `ready` and for the page to be still, and takes
 * the full-page picture (the whole scrolling page, laid out at the case's viewport) with animations stopped and the
 * caret hidden. Page errors are collected into `errors`.
 * `tweak` runs on the still page just before the picture (the gate's self-test changes one colour there).
 */
export async function shoot(ctx: BrowserContext, url: string, ready: string, opts: { errors?: string[]; tweak?: (page: Page) => Promise<void> } = {}): Promise<Buffer> {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => opts.errors?.push(e.message));
  page.on("dialog", (d) => void d.dismiss().catch(() => {}));
  try {
    await page.clock.setFixedTime(FIXED_TIME);
    await page.goto(url, { waitUntil: "load" });
    await page.waitForSelector(ready, { state: "attached", timeout: 30_000 });
    await still(page);
    // Every face the page asked for has loaded (a face still loading would draw the fallback font).
    await page.waitForFunction(() => [...document.fonts].every((f) => f.status !== "loading"), null, { timeout: 15_000 });
    await still(page, 300);
    if (opts.tweak) {
      await opts.tweak(page);
      await still(page, 300);
    }
    return await page.screenshot({ fullPage: true, animations: "disabled", caret: "hide", scale: "css", type: "png" });
  } finally {
    await page.close();
  }
}

/** The repository's goldens folder. */
export const GOLDENS = new URL("./goldens/", import.meta.url);
