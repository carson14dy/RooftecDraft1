// Design-link checks shared by sample:smoke (tests/sample/smoke.mjs) and draft:smoke (draft/smoke.mjs).
//
// For each board: every design link (`<File>.dc.html…`) visible when the board opens is followed once, from a fresh
// load of the board, and the board that is loaded once the page settles (after any redirect the design logic makes)
// is compared with the board the pinned design itself ends on. The design's ends are recorded in
// tests/sample/design-links.json; `--design=<dir>` re-reads them live from a render of the pinned design (a scratch
// copy outside the repo with its runtime), and `--record` writes the file from that render.
import { readFileSync, writeFileSync } from "node:fs";
import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const RECORD = fileURLToPath(new URL("./design-links.json", import.meta.url));
/** The sample clock: every side runs at the same fixed time, so the links a board shows do not move with the day. */
export const FIXED_TIME = new Date("2026-11-25T15:00:00-06:00");

/** The board file a page shows: the sample build and the draft mark the mounted board; the design is its file name. */
export const END = `() => {
  const m = document.documentElement.getAttribute("data-dc-mounted");
  if (m && m !== "1") return m;
  const f = /([A-Za-z0-9_-]+)\\.dc\\.html$/.exec(location.pathname);
  return f ? f[1] : null;
}`;

/** Tags the first visible design link for each distinct href in the board with data-link-i; returns the hrefs. */
const TAG_LINKS = `() => {
  const host = document.querySelector("div.sc-host");
  if (!host) return [];
  const vis = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && c.visibility !== "hidden" && !e.closest("[inert]"); };
  const seen = new Map();
  for (const a of host.querySelectorAll('a[href*=".dc.html"]')) {
    const href = a.getAttribute("href");
    if (!href || seen.has(href) || !vis(a)) continue;
    const t = a.getAttribute("target");
    if ((t && t !== "_self") || a.hasAttribute("download")) continue;
    a.setAttribute("data-link-i", String(seen.size));
    seen.set(href, seen.size);
  }
  return [...seen.keys()];
}`;

/** Waits until the page holds one board and has not moved for `quiet` ms; returns that board and the address. */
export async function settle(page, ready, quiet = 900, max = 12000) {
  const t0 = Date.now();
  let last = null;
  let since = Date.now();
  while (Date.now() - t0 < max) {
    const now = await page
      .evaluate(
        ([end, ready]) => (document.querySelector(ready) ? { board: eval(end)(), url: location.pathname + location.search + location.hash } : null),
        [END, ready],
      )
      .catch(() => null);
    const key = now ? now.board + " " + now.url : null;
    if (key !== (last && last.board + " " + last.url)) {
      last = now;
      since = Date.now();
    } else if (now && Date.now() - since >= quiet) return now;
    await page.waitForTimeout(150);
  }
  return last ?? { board: null, url: page.url() };
}

/**
 * Follows every visible design link of one board. `open(page)` loads the board fresh; `ready` is the selector of a
 * mounted board. Returns [{ href, end, url }] in the order the links appear.
 */
export async function followAll(ctx, open, ready) {
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.clock.setFixedTime(FIXED_TIME);
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  await open(page);
  await settle(page, ready, 500);
  const hrefs = await page.evaluate((f) => eval(f)(), TAG_LINKS);
  const out = [];
  for (let i = 0; i < hrefs.length; i++) {
    if (i > 0) {
      await page.evaluate(() => {
        try {
          sessionStorage.clear();
        } catch {
          // storage blocked
        }
      });
      await open(page);
      await settle(page, ready, 500);
      await page.evaluate((f) => eval(f)(), TAG_LINKS);
    }
    const clicked = await page
      .evaluate((i) => {
        const a = document.querySelector(`[data-link-i="${i}"]`);
        if (!a) return false;
        a.click();
        return true;
      }, i)
      .catch(() => true);
    const s = clicked ? await settle(page, ready) : { board: null, url: "" };
    out.push({ href: hrefs[i], end: clicked ? s.board : "(link gone)", url: s.url });
  }
  await page.close();
  return { links: out, errs };
}

/** Runs `fn` over `items` with `n` at a time. */
export async function pool(items, n, fn) {
  let next = 0;
  const res = new Array(items.length);
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        res[i] = await fn(items[i], i);
      }
    }),
  );
  return res;
}

/** The recorded design ends: { [width]: { [board]: { [href]: endBoard } } }. */
export function readRecord() {
  try {
    return JSON.parse(readFileSync(RECORD, "utf8")).ends ?? {};
  } catch {
    return {};
  }
}

export function writeRecord(ends) {
  const body = {
    about:
      "The board the pinned design (design/canvas/v1) ends on for every design link visible when each board opens, at the sample clock, read from a render of the pinned design. Written by node tests/sample/smoke.mjs --design=<dir> --record. Board and file names only.",
    ends,
  };
  writeFileSync(RECORD, JSON.stringify(body, null, 1) + "\n");
}

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json" };

/**
 * Serves a render of the pinned design (a scratch copy of design/canvas/v1 with the design runtime beside it, outside
 * the repo) on 127.0.0.1. The design's inline blobs are served by their kind.
 */
export function serveDesign(dir, port) {
  const root = resolve(dir);
  const fontCss = existsSync(join(root, "fonts/fonts.css")) ? readFileSync(join(root, "fonts/fonts.css"), "utf8").replace(/url\(\/fonts\//g, `url(http://127.0.0.1:${port}/fonts/`) : null;
  const srv = createServer((q, r) => {
    const u = decodeURIComponent((q.url ?? "/").split("?")[0].split("#")[0]);
    const f = normalize(join(root, u));
    if (!f.startsWith(root) || !existsSync(f) || !statSync(f).isFile()) {
      r.writeHead(404);
      return r.end();
    }
    const blob = u.startsWith("/_blob/");
    const head = blob ? readFileSync(f).subarray(0, 4) : null;
    const t = blob ? (head && head[0] === 0x89 && head[1] === 0x50 ? "image/png" : "text/javascript") : (TYPES[extname(f)] ?? "application/octet-stream");
    r.writeHead(200, { "content-type": t });
    createReadStream(f).pipe(r);
  });
  return new Promise((ok) => srv.listen(port, "127.0.0.1", () => ok({ srv, fontCss })));
}

/** A browser context for the design render: the design's web fonts are answered from the scratch copy. */
export async function designContext(browser, viewport, fontCss) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  if (fontCss) await ctx.route(/fonts\.googleapis\.com/, (r) => r.fulfill({ status: 200, contentType: "text/css", body: fontCss }));
  await ctx.route(/fonts\.gstatic\.com/, (r) => r.abort());
  return ctx;
}

/** Reads the design's ends live for the given boards and widths. */
export async function designEnds(browser, dir, port, boards, viewports, n = 4) {
  const { srv, fontCss } = await serveDesign(dir, port);
  const ends = {};
  for (const vp of viewports) {
    const w = String(vp.width);
    ends[w] = {};
    await pool(boards, n, async (b) => {
      const ctx = await designContext(browser, vp, fontCss);
      try {
        const { links } = await followAll(ctx, (page) => page.goto(`http://127.0.0.1:${port}/${b}.dc.html`), "div.sc-host");
        ends[w][b] = Object.fromEntries(links.map((l) => [l.href, l.end]));
      } finally {
        await ctx.close();
      }
    });
  }
  srv.close();
  return ends;
}

/**
 * Compares one side's followed links with the design's ends. Returns failures and counts; a link the design render
 * does not show is a failure too (the boards are meant to show the same links).
 */
export function compare(label, links, want) {
  const fails = [];
  let same = 0;
  for (const l of links) {
    if (!want || !(l.href in want)) {
      fails.push(`${label}: link ${l.href} is not among the design's links for this board`);
      continue;
    }
    if (l.end === want[l.href]) same++;
    else fails.push(`${label}: link ${l.href} ended on ${l.end} (${l.url}), the design ends on ${want[l.href]}`);
  }
  const have = new Set(links.map((l) => l.href));
  for (const h of Object.keys(want ?? {})) if (!have.has(h)) fails.push(`${label}: design link ${h} is not visible here`);
  return { fails, same, total: links.length };
}
