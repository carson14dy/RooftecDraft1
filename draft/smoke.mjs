// draft:smoke (SPEC 6.5): serves .draft-dist on a private port, opens every board at 1440x900 and 390x844 and
// fails on a page error or an empty #dc-root; then clicks every clickable that is visible when the board opens (a
// button, a tab, a switch, a check box or radio, a summary, an in-page link, or any element with a click handler),
// once each, and fails on a page error. A clickable hidden by an earlier click gets Escape, then a fresh load of the
// board; a click that loads another board is followed by a fresh load of this board. The sweep's coverage (clicked
// of tagged) is printed per board and in total.
// Then the design links (tests/sample/links.mjs): two boards that share an address in the app (the Overview and the
// Lead tab) end where the design ends, and every design link visible when each board opens, followed once from a
// fresh load, ends on the board the pinned design ends on (recorded in tests/sample/design-links.json).
// With the map packs in the build (map toolbar, 2026-11-28): every page runs with outside requests blocked, and any
// outside request fails the run; the Maps board waits for its live map (html[data-rt-map]) and fails unless it is
// ready with features drawn and its credit lines shown as the licences ask (also in pin mode at both sizes, where the
// pin bar may not cover them and Full credits must stay a link); the canvas carries no landmark of its own; a lasso
// dragged closed where it began is counted; on a touch screen at 390 x 844 (MT5, the phone) the map toolbar is a Tools
// button and a tool grid inside the map box with every button at least 44 x 44, Measure area enters full screen and
// reads three tapped corners, Cancel leaves full screen again, and the credit lines stay uncovered with Full credits a
// link while the chip is open and in pin mode; turned sideways (844 x 390) the phone keeps the Tools button and its
// grid inside the box, clear of the credit lines; a second browser with WebGL off must show the pinned map failure
// panel;
// the credits page must list every credit line; and a console error from the Maps board's own logic ("[Maps] ...") or
// a visible "renderVals:" line fails the run.
// Usage: node draft/smoke.mjs [--port=5179] [--no-clicks] [--no-links] [--design=<dir>] [Board ...]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { creditsPage, DRAFT_CREDITS, FULL_CREDITS } from "../app/map/credits.ts";
import { compare, designEnds, followAll, pool, readRecord, settle } from "../tests/sample/links.mjs";
import { pageFile } from "./artifact-host.ts";
import { serve } from "./serve.mjs";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const port = Number(arg("port", "5179"));
const clicks = !process.argv.includes("--no-clicks");
const linkCheck = !process.argv.includes("--no-links");
const designDir = arg("design", "");
const dist = fileURLToPath(new URL("../.draft-dist", import.meta.url));
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
// The shell template board (_Shell) is left out; its page is Shell.dc.html (pageFile, draft/artifact-host.ts). Every
// other board's page is its own name, so the built pages give the boards, each as its page's stem: a board is opened
// at its stem + ".dc.html", the file read from the folder.
const SHELL_PAGE = pageFile("_Shell");
const pageOf = (stem) => stem + ".dc.html";
const boards = readdirSync(dist)
  .filter((f) => f.endsWith(".dc.html") && f !== SHELL_PAGE)
  .map((f) => f.slice(0, -8))
  .filter((b) => !only.length || only.includes(b))
  .sort();
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
// The map packs are a build fact: with them, the Maps board draws the live map (draft/live-maps.ts).
const PACKS = existsSync(join(dist, "map/manifest.json"));
const LIVE = "html[data-rt-map]";
const isLive = (b) => PACKS && b === "Maps";
// 2026-11-28, Carson (decision 4, "Real map, no fake customers"): no sample customer is pinned on a real house, so the
// live map area drops the five saved-property pins the pinned design shows on the Maps board at both widths.
const LIVE_MAP_DROPS = { Maps: ["Project-Lead.dc.html#job=P-1001", "Project-Lead.dc.html#job=P-1045", "Project-Lead.dc.html#job=P-1046", "Project-Lead.dc.html#job=P-1044", "Survey2-Quote.dc.html#job=P-1043"] };
// The credit lines the map may show, and the third-party names that may appear in the map box only inside them (R4).
const CREDIT_LINES = creditsPage(DRAFT_CREDITS).map((r) => r.text);
const THIRD_PARTY = ["OpenFreeMap", "OpenMapTiles", "OpenStreetMap", "USA Structures", "ORNL", "FEMA", "NOAA", "NWS", "SPC", "MRMS", "USDA", "NAIP", "MapLibre", "terra-draw", "GeoLibre"];

// Every outside request is refused, and any one fails the run: the draft can make no outside request.
const outside = [];
async function guard(ctx) {
  await ctx.route("**/*", (r) => {
    const u = r.request().url();
    if (/^http:\/\/127\.0\.0\.1:\d+\//.test(u) || /^(data|blob):/.test(u)) return r.continue();
    outside.push(u);
    return r.abort();
  });
}

const srv = await serve(dist, port);
const browser = await chromium.launch();
const base = `http://127.0.0.1:${port}/__draft/`;
const failures = [];
const rows = [];
let tagged = 0;
let clickedAll = 0;
let revealedAll = 0;

async function open(ctx, url, errs) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && m.text().startsWith("[Maps]")) errs.push("console: " + m.text());
  });
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.goto(url);
  await page.waitForSelector("html[data-dc-mounted] #dc-root div.sc-host", { timeout: 20000 });
  await liveReady(page, url, errs);
  await page.waitForTimeout(400); // timers the board starts on mount (loading states, focus)
  return page;
}

// The Maps board with packs: wait for the live map, and fail unless it is ready (WebGL is on in this browser).
async function liveReady(page, url, errs, want = "ready") {
  const b = /([A-Za-z0-9_-]+)\.dc\.html/.exec(url)?.[1];
  if (!isLive(b)) return;
  await page.waitForSelector(LIVE, { timeout: 20000 }).catch(() => errs.push("the live map did not start or fail within 20 s"));
  const m = await page.evaluate(() => document.documentElement.getAttribute("data-rt-map")).catch(() => null);
  if (m !== want) errs.push(`the live map is ${m}, not ${want}`);
  const red = await page.evaluate(() => /renderVals:/.test(document.querySelector("#dc-root")?.textContent ?? "")).catch(() => false);
  if (red) errs.push("a renderVals: line shows on the board");
}

const SHOWN = `(e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e);
  return r.width > 0 && r.height > 0 && c.visibility !== "hidden" && !e.disabled && !e.closest("[inert]"); }`;

// What the sweep clicks: controls, and any element React gave a click handler. Links to other boards are left to the
// design-link check below.
const CLICKABLE = `(e) => {
  if (e.matches('a[href*=".dc.html"]')) return false;
  if (e.matches('button, summary, [role=button], [role=tab], [role=switch], [role=menuitem], [role=option], [role=radio], [role=checkbox], input[type=checkbox], input[type=radio], a[href^="#"]')) return true;
  const k = Object.keys(e).find((k) => k.startsWith("__reactProps$"));
  const p = k && e[k];
  return !!(p && (p.onClick || p.onMouseDown || p.onPointerDown));
}`;

// Tags the clickables visible on a fresh load with data-smoke-i; returns how many.
async function tag(page) {
  return page.evaluate(([shown, clickable]) => {
    const vis = eval(shown);
    const can = eval(clickable);
    const list = [...document.querySelectorAll("#dc-root *")].filter((e) => can(e) && vis(e));
    list.forEach((b, i) => b.setAttribute("data-smoke-i", String(i)));
    return list.length;
  }, [SHOWN, CLICKABLE]);
}

// Clicks button i if it is on screen; tries Escape first when it is covered or gone. "gone" means a fresh load is needed.
async function clickOne(page, i) {
  return page
    .evaluate(
      async ([i, shown]) => {
        const vis = eval(shown);
        const find = () => document.querySelector(`[data-smoke-i="${i}"]`);
        let b = find();
        if (!b || !vis(b)) {
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          await new Promise((ok) => setTimeout(ok, 30));
          b = find();
        }
        if (!b || !vis(b)) return "gone";
        b.click();
        await new Promise((ok) => setTimeout(ok, 30));
        return "clicked";
      },
      [i, SHOWN],
    )
    .catch(() => "navigated");
}

async function fresh(page, url, errs) {
  // A click may have started a delayed load of another board; retry until this board is the one loaded.
  for (let t = 0; t < 4; t++) {
    try {
      await page.goto(url);
      break;
    } catch {
      await page.waitForLoadState("load").catch(() => {});
      await page.waitForTimeout(300);
    }
  }
  await page.waitForSelector("html[data-dc-mounted] #dc-root div.sc-host", { timeout: 20000 }).catch(() => errs.push("board did not reopen"));
  await liveReady(page, url, errs);
  await page.waitForTimeout(400);
  return tag(page);
}

async function clickAll(page, url, errs) {
  const total = await tag(page);
  let clicked = 0;
  let loads = 0;
  for (let i = 0; i < total; i++) {
    let r = await clickOne(page, i);
    if (r === "gone") {
      loads++;
      await fresh(page, url, errs);
      r = await clickOne(page, i);
    }
    if (r === "clicked" || r === "navigated") clicked++;
    if (r === "navigated" || page.url().split("#")[0] !== url) {
      loads++;
      await page.waitForLoadState("load").catch(() => {});
      await fresh(page, url, errs);
    }
  }
  // Then buttons the clicks revealed (a second round on the state the first round left, no reloads).
  let more = 0;
  for (let round = 0; round < 2; round++) {
    const ids = await page
      .evaluate(([shown, clickable]) => {
        const vis = eval(shown);
        const can = eval(clickable);
        let n = Number(document.documentElement.getAttribute("data-smoke-n") || 100000);
        const ids = [];
        for (const b of document.querySelectorAll("#dc-root *:not([data-smoke-i])")) {
          if (!can(b) || !vis(b)) continue;
          b.setAttribute("data-smoke-i", String(n));
          ids.push(n++);
        }
        document.documentElement.setAttribute("data-smoke-n", String(n));
        return ids;
      }, [SHOWN, CLICKABLE])
      .catch(() => []);
    if (!ids.length) break;
    for (const i of ids) {
      const r = await clickOne(page, i);
      if (r === "clicked" || r === "navigated") more++;
      if (r === "navigated" || page.url().split("#")[0] !== url) {
        loads++;
        await page.waitForLoadState("load").catch(() => {});
        await fresh(page, url, errs);
        break;
      }
    }
  }
  return { clicked, total, loads, more };
}

// The credit lines on the live map: each line inside the map box and on top at three points along it, and Full credits
// the element at its own centre (R4, §8.1).
function creditsClear() {
  const box = document.querySelector("#kit-map").getBoundingClientRect();
  const at = document.querySelector(".rt-map .maplibregl-ctrl-attrib");
  const inner = at.querySelector(".maplibregl-ctrl-attrib-inner") || at;
  const rg = document.createRange();
  rg.selectNodeContents(inner);
  const rows = new Map();
  for (const q of rg.getClientRects()) {
    if (q.width <= 1 || q.height <= 1) continue;
    const k = Math.round(q.top), o = rows.get(k);
    if (!o) rows.set(k, { l: q.left, r: q.right, t: q.top, b: q.bottom });
    else Object.assign(o, { l: Math.min(o.l, q.left), r: Math.max(o.r, q.right), b: Math.max(o.b, q.bottom) });
  }
  let covered = 0, outside = 0;
  for (const q of rows.values()) {
    if (q.l < box.left - 0.5 || q.r > box.right + 0.5 || q.t < box.top - 0.5 || q.b > box.bottom + 0.5) outside++;
    for (const f of [0.05, 0.5, 0.95]) {
      const el = document.elementFromPoint(q.l + (q.r - q.l) * f, (q.t + q.b) / 2);
      if (!el || !at.contains(el)) covered++;
    }
  }
  const link = at.querySelector("a"), lr = link?.getBoundingClientRect();
  const hit = lr ? document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2) : null;
  return { lines: rows.size, covered, outside, full: !!hit && (hit === link || link.contains(hit)) };
}

// The phone (MT5): opens the Maps board on a touch screen at 390 x 844 and checks the map toolbar, a measured area and
// the credit lines; returns a summary for the log. Problems go into errs.
async function phoneCheck(errs) {
  const tc = await browser.newContext({ viewport: VIEWPORTS[1], deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await guard(tc);
  const pe = [];
  const page = await open(tc, base + "Maps.dc.html", pe);
  await page.evaluate(() => document.querySelector(".pg-mapwrap").scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  const credits = async (when) => {
    const c = await page.evaluate(creditsClear);
    if (!c.lines || c.covered || c.outside) pe.push(`${when}: the credit lines are covered or outside the map box (${JSON.stringify(c)})`);
    if (!c.full) pe.push(`${when}: Full credits is covered`);
    return c;
  };
  // Every toolbar button shown inside the map box, at least 44 x 44.
  const toolbar = async (when) => {
    const t = await page.evaluate(() => {
      const box = document.querySelector("#kit-map").getBoundingClientRect();
      return [...document.querySelectorAll(".rt-ui .rt-toolsbtn, .rt-ui .rt-tools button")]
        .map((e) => ({ e, r: e.getBoundingClientRect() }))
        .filter(({ e, r }) => r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden")
        .map(({ e, r }) => ({ name: e.getAttribute("aria-label") || e.textContent, w: r.width, h: r.height, inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5 }));
    });
    for (const b of t) {
      if (!b.inside) pe.push(`${when}: the toolbar button ${b.name} leaves the map box`);
      if (b.w < 44 || b.h < 44) pe.push(`${when}: the toolbar button ${b.name} is ${Math.round(b.w)} x ${Math.round(b.h)}, under 44 x 44`);
    }
    return t;
  };
  const shown = await toolbar("idle");
  if (shown.length !== 1 || shown[0].name !== "Tools") pe.push(`idle: the map toolbar shows ${JSON.stringify(shown.map((b) => b.name))}, not the Tools button`);
  await credits("idle");
  await page.locator(".rt-toolsbtn").tap();
  await page.waitForTimeout(400);
  const grid = await toolbar("the tool grid");
  if (grid.length < 9) pe.push(`the tool grid shows ${grid.length - 1} buttons`);
  await credits("the tool grid open");
  await page.locator('.rt-tools button[aria-label="Measure area"]').tap();
  await page.waitForTimeout(500);
  if ((await page.locator(".rt-toolsbtn").getAttribute("aria-expanded")) !== "false") pe.push("choosing Measure area did not close the tool grid");
  // The 320 px box has no room to draw beside the chip: choosing a tool enters the pinned full screen.
  const full = () => page.evaluate(() => !!document.querySelector(".pg-maps.is-full"));
  if (!(await full())) pe.push("choosing Measure area did not enter full screen");
  await page.evaluate(() => document.querySelector(".rt-map").rtEngine.map().jumpTo({ center: [-96.735, 43.535], zoom: 15.5 }));
  await page.waitForTimeout(800);
  // Three corners in the map left free between the band and the stack, right of the Tools button.
  const free = await page.evaluate(() => {
    const R = (s) => {
      const e = document.querySelector(s);
      if (!e || getComputedStyle(e).display === "none") return null;
      const q = e.getBoundingClientRect();
      return q.width && q.height ? q : null;
    };
    const m = R(".rt-map"), t = R(".rt-toolsbtn");
    const tops = [".rt-toolsbtn", ".rt-ui > .rt-side", ".rt-ui > .rt-rail", ".rt-map .maplibregl-ctrl-attrib"].map(R).filter(Boolean).map((q) => q.top);
    return { l: (t ? t.right : m.left) + 10, r: m.right - 10, t: m.top + 8, b: Math.min(...tops) - 8 };
  });
  for (const [fx, fy] of [[0.15, 0.15], [0.85, 0.25], [0.55, 0.9]]) {
    await page.touchscreen.tap(free.l + (free.r - free.l) * fx, free.t + (free.b - free.t) * fy);
    await page.waitForTimeout(450);
  }
  const reading = await page.evaluate(() => [...(document.querySelector(".rt-side .rt-read")?.querySelectorAll("dt, dd") ?? [])].map((e) => e.textContent).join(" "));
  if (!/^Area [\d,.]+ (sq ft|acres?)$/.test(reading)) pe.push(`three tapped corners show no area reading ("${reading}")`);
  await credits("the chip open");
  await toolbar("the chip open");
  // Cancel drops the shape, then the tool, and full screen is left with it.
  const cancel = page.locator('.rt-side .rt-panel button:has-text("Cancel")');
  await cancel.tap();
  await page.waitForTimeout(300);
  await cancel.tap();
  await page.waitForTimeout(600);
  if (await full()) pe.push("Cancel back to Select did not leave the full screen the tool entered");
  await page.evaluate(() => document.querySelector(".pg-mapwrap").scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  await page.locator("#pg-newlead").tap();
  await page.waitForTimeout(800);
  await page.evaluate(() => document.querySelector(".pg-mapwrap").scrollIntoView({ block: "center" }));
  await page.waitForTimeout(300);
  const pinTools = await page.evaluate(() => [...document.querySelectorAll(".rt-ui .rt-toolsbtn, .rt-ui .rt-side")].some((e) => e.getBoundingClientRect().height > 0));
  if (pinTools) pe.push("pin mode: a tool control still shows under the pin overlay");
  await credits("pin mode");
  await tc.close();
  // Turned sideways: a touch screen 390 px tall keeps the phone's layout (PHONE in draft/live-maps.ts), so the rail
  // never runs past the box over the credit lines.
  const lc = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  await guard(lc);
  const side = await open(lc, base + "Maps.dc.html", pe);
  await side.evaluate(() => document.querySelector("#kit-map").scrollIntoView({ block: "end" }));
  await side.waitForTimeout(300);
  const sideways = async (when) => {
    const c = await side.evaluate(creditsClear);
    if (!c.lines || c.covered || c.outside) pe.push(`844 x 390, ${when}: the credit lines are covered or outside the map box (${JSON.stringify(c)})`);
    const bad = await side.evaluate(() => {
      const box = document.querySelector("#kit-map").getBoundingClientRect();
      return [...document.querySelectorAll(".rt-ui .rt-toolsbtn, .rt-ui .rt-tools button")]
        .map((e) => ({ name: e.getAttribute("aria-label") || e.textContent, r: e.getBoundingClientRect() }))
        .filter(({ r }) => r.width > 0 && r.height > 0)
        .filter(({ r }) => r.width < 44 || r.height < 44 || r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5)
        .map(({ name }) => name);
    });
    if (bad.length) pe.push(`844 x 390, ${when}: ${bad.join(", ")} under 44 x 44 or outside the map box`);
  };
  if (!(await side.evaluate(() => getComputedStyle(document.querySelector(".rt-toolsbtn")).display !== "none"))) pe.push("844 x 390: no Tools button (the rail shows)");
  await sideways("idle");
  await side.locator(".rt-toolsbtn").tap();
  await side.waitForTimeout(400);
  await sideways("the tool grid open");
  await lc.close();
  for (const e of pe) errs.push(`phone: ${e}`);
  return pe.length ? `${pe.length} problems` : `toolbar inside the box at 44 px and up, full screen for a tool, ${reading}, credits clear with the chip open, in pin mode and turned sideways`;
}

for (const b of boards) {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    await guard(ctx);
    await ctx.addInitScript(() => {
      window.print = () => {};
    });
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://127.0.0.1:${port}` });
    const errs = [];
    const url = base + pageOf(b);
    let page;
    try {
      page = await open(ctx, url, errs);
    } catch (e) {
      failures.push(`${b} ${vp.width}: did not mount (${String(e.message).split("\n")[0]})`);
      await ctx.close();
      continue;
    }
    const empty = await page.evaluate(() => !document.querySelector("#dc-root .sc-host")?.textContent?.trim());
    if (empty) failures.push(`${b} ${vp.width}: empty #dc-root`);
    const openErrs = errs.length;
    let c = { clicked: 0, total: 0, loads: 0, more: 0 };
    if (clicks) c = await clickAll(page, url, errs);
    rows.push({ board: b, viewport: `${vp.width}x${vp.height}`, openErrors: openErrs, tagged: c.total, clicked: c.clicked, revealedClicked: c.more, reloads: c.loads, clickErrors: errs.length - openErrs });
    tagged += c.total;
    clickedAll += c.clicked;
    revealedAll += c.more;
    for (const e of errs) failures.push(`${b} ${vp.width}: ${e.split("\n")[0].slice(0, 200)}`);
    console.log(`${b} ${vp.width}x${vp.height}: open errors ${openErrs}${clicks ? `, clickables ${c.total}, clicked ${c.clicked}, then ${c.more} revealed, board reloads ${c.loads}, click errors ${errs.length - openErrs}` : ""}`);
    await ctx.close();
  }
}

if (clicks) console.log(`draft:smoke click sweep: ${clickedAll} of ${tagged} tagged clickables clicked (${tagged ? ((100 * clickedAll) / tagged).toFixed(1) : "0"}%), then ${revealedAll} revealed ones`);

// The live map (map toolbar): drawn, credited as each licence asks, and failing to the pinned panel without WebGL.
if (PACKS && boards.includes("Maps")) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[0], deviceScaleFactor: 1 });
  await guard(ctx);
  const errs = [];
  const page = await open(ctx, base + "Maps.dc.html", errs);
  await page.waitForTimeout(1500);
  const r = await page.evaluate(([names]) => {
    const host = document.querySelector(".rt-map"), box = document.querySelector("#kit-map"), canvas = host?.querySelector("canvas");
    const attrib = box?.querySelector(".maplibregl-ctrl-attrib");
    const ar = attrib?.getBoundingClientRect();
    const full = [...(attrib?.querySelectorAll("a") ?? [])];
    let outsideText = "";
    if (box) {
      const c = box.cloneNode(true);
      c.querySelectorAll(".maplibregl-ctrl-attrib").forEach((e) => e.remove());
      outsideText = c.textContent ?? "";
    }
    return {
      features: typeof host?.rtFeatures === "function" ? host.rtFeatures() : -1,
      canvas: canvas ? canvas.getBoundingClientRect().height : 0,
      attrib: attrib ? attrib.textContent : null,
      attribShown: !!ar && ar.width > 0 && ar.height > 0,
      links: full.map((a) => [a.textContent, a.getAttribute("href")]),
      maplibreLink: !!box?.querySelector('a[href*="maplibre"]'),
      compact: !!box?.querySelector(".maplibregl-compact"),
      named: names.filter((n) => outsideText.includes(n)),
      // MapLibre's own "Map" region on the canvas would repeat the map box's label (K8) as a second landmark.
      canvasNamed: !!canvas && (canvas.hasAttribute("role") || canvas.hasAttribute("aria-label")),
    };
  }, [THIRD_PARTY]);
  if (!(r.features > 0)) errs.push(`no feature drawn on the live map (${r.features})`);
  if (!(r.canvas > 0)) errs.push("the map canvas has no height");
  if (!r.attribShown) errs.push("the credit lines are not shown");
  if (r.maplibreLink || r.compact) errs.push("the map credits hold a MapLibre link or are compact");
  if (JSON.stringify(r.links) !== JSON.stringify([[FULL_CREDITS, "./map-credits.html"]])) errs.push("the credits hold links other than Full credits: " + JSON.stringify(r.links));
  for (const part of String(r.attrib ?? "").split(" | ")) if (part !== FULL_CREDITS && !CREDIT_LINES.includes(part)) errs.push(`the map credits show a line that is not a credit line: "${part}"`);
  if (r.named.length) errs.push("third-party names in the map box outside the credit lines: " + r.named.join(", "));
  if (r.canvasNamed) errs.push("the map canvas carries a role or a name of its own (the map box is the one landmark)");
  // A lasso dragged round and closed where it began is kept and counted (MapLibre's click on the release is the drag's).
  await page.evaluate(() => document.querySelector(".rt-map").rtEngine.map().jumpTo({ center: [-96.79, 43.54], zoom: 15 }));
  await page.waitForTimeout(800);
  await page.click('.rt-tools button[aria-label="Lasso select"]');
  await page.waitForTimeout(500);
  const hc = await page.evaluate(() => {
    const q = document.querySelector(".rt-map").getBoundingClientRect();
    return { x: q.left + q.width * 0.62, y: q.top + q.height * 0.5 };
  });
  await page.mouse.move(hc.x + 110, hc.y);
  await page.mouse.down();
  for (let i = 1; i <= 36; i++) await page.mouse.move(hc.x + 110 * Math.cos((i * Math.PI) / 18), hc.y + 110 * Math.sin((i * Math.PI) / 18), { steps: 2 });
  await page.mouse.move(hc.x + 111, hc.y);
  await page.mouse.up();
  await page.waitForTimeout(700);
  const lasso = await page.evaluate(() => document.querySelector(".rt-panel .rt-count")?.textContent ?? "");
  if (!/^[\d,]+ residential buildings? selected$/.test(lasso)) errs.push(`a lasso dragged closed where it began shows no count ("${lasso}")`);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // A report mark press opens the report popover only: it is not also a tap on the map (no zoom, no card, no message).
  const stormDay = JSON.parse(readFileSync(join(dist, "map/manifest.json"), "utf8")).stormDay;
  await page.goto(base + "Maps.dc.html#storms=" + stormDay);
  await page.waitForSelector(LIVE, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(800);
  const mark = await page.evaluate(() => {
    const host = document.querySelector(".rt-map"), e = host?.rtEngine, btn = host?.querySelector("button.pg-rep");
    if (!e || !btn) return null;
    e.map().jumpTo({ center: e.map().getCenter(), zoom: 12 });
    return { id: btn.dataset.report };
  });
  if (!mark) errs.push("no report mark on the map with the packed day on it");
  else {
    // Centre the map on the mark (its screen place, read back to a position), so it is pressed inside the map box.
    await page.evaluate((id) => {
      const host = document.querySelector(".rt-map"), e = host.rtEngine, h = host.getBoundingClientRect();
      const q = host.querySelector(`button.pg-rep[data-report="${id}"]`).getBoundingClientRect();
      const ll = e.unproject({ x: q.left + q.width / 2 - h.left, y: q.top + q.height / 2 - h.top });
      if (ll) e.map().jumpTo({ center: ll, zoom: 12 });
    }, mark.id);
    await page.waitForTimeout(600);
    const before = await page.evaluate(() => [document.querySelector(".rt-map").rtEngine.zoom(), document.querySelector("#kit-map-st")?.textContent]);
    const at = await page.evaluate((id) => {
      const q = document.querySelector(`button.pg-rep[data-report="${id}"]`).getBoundingClientRect();
      return { x: q.left + q.width / 2, y: q.top + q.height / 2 };
    }, mark.id);
    await page.mouse.click(at.x, at.y);
    await page.waitForTimeout(700);
    const after = await page.evaluate(() => ({ pop: !!document.querySelector("#pg-report"), card: !!document.querySelector(".rt-card"), zoom: document.querySelector(".rt-map").rtEngine.zoom(), st: document.querySelector("#kit-map-st")?.textContent }));
    if (!after.pop) errs.push("a report mark press did not open the report popover");
    if (after.card || Math.abs(after.zoom - before[0]) > 0.01 || after.st !== before[1]) errs.push("a report mark press also acted as a map tap");
  }
  // Pin mode (New lead) at both sizes: the pin bar never covers the credit lines, and Full credits stays a link (R4).
  const pinned = [];
  for (const vp of VIEWPORTS) {
    const pc = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    await guard(pc);
    const pp = await open(pc, base + "Maps.dc.html", errs);
    await pp.click("#pg-newlead");
    await pp.waitForTimeout(700);
    const pr = await pp.evaluate(() => {
      const bar = document.querySelector(".pg-pinbar")?.getBoundingClientRect(), at = document.querySelector(".rt-map .maplibregl-ctrl-attrib")?.getBoundingClientRect();
      const link = document.querySelector(".rt-map .maplibregl-ctrl-attrib a");
      const lr = link?.getBoundingClientRect();
      const hit = lr ? document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2) : null;
      const meet = !!bar && !!at && bar.left < at.right && bar.right > at.left && bar.top < at.bottom && bar.bottom > at.top;
      return { bar: !!bar, meet, link: !!hit && !!link && (hit === link || link.contains(hit)) };
    });
    if (!pr.bar) errs.push(`pin mode ${vp.width}: no pin bar`);
    if (pr.meet) errs.push(`pin mode ${vp.width}: the pin bar covers the credit lines`);
    if (!pr.link) errs.push(`pin mode ${vp.width}: Full credits is covered`);
    pinned.push(`${vp.width} ${pr.meet || !pr.link ? "covered" : "clear"}`);
    await pc.close();
  }
  // The phone (MT5, 2026-11-29; P10 Proposed): a touch screen at 390 x 844.
  const phone = await phoneCheck(errs);
  for (const e of errs) failures.push(`live map: ${e.split("\n")[0].slice(0, 200)}`);
  console.log(`live map: ${r.features} features drawn, credits "${r.attrib}"${mark ? ", a report mark opens only its popover" : ""}, closed lasso drag "${lasso}", pin mode credits ${pinned.join(", ")}, phone ${phone}`);
  await ctx.close();

  // The credits page the map's Full credits link opens.
  const c2 = await browser.newContext({ viewport: VIEWPORTS[0] });
  await guard(c2);
  const ce = [];
  const cp = await c2.newPage();
  cp.on("pageerror", (e) => ce.push(e.message));
  await cp.goto(base + "map-credits.html");
  await cp.waitForSelector("html[data-credits]", { timeout: 10000 }).catch(() => ce.push("the credits page did not finish"));
  const items = await cp.evaluate(() => [...document.querySelectorAll("#rt-credits li")].map((li) => li.textContent));
  for (const line of CREDIT_LINES) if (!items.includes(line)) ce.push(`does not list "${line}"`);
  if (!(await cp.$('a[href="./Maps.dc.html"]'))) ce.push("no link back to the Maps screen");
  for (const e of ce) failures.push(`map-credits.html: ${e.slice(0, 200)}`);
  console.log(`map-credits.html: ${items.length} credit lines, ${ce.length} problems`);
  await c2.close();

  // WebGL off: the pinned failure panel (T13), with no page error, also after Retry.
  const nogl = await chromium.launch({ args: ["--disable-webgl", "--disable-webgl2"] });
  const c3 = await nogl.newContext({ viewport: VIEWPORTS[0], deviceScaleFactor: 1 });
  await guard(c3);
  const ne = [];
  const np = await c3.newPage();
  np.on("pageerror", (e) => ne.push(e.message));
  np.on("console", (m) => {
    if (m.type() === "error" && m.text().startsWith("[Maps]")) ne.push("console: " + m.text());
  });
  await np.goto(base + "Maps.dc.html");
  await np.waitForSelector("html[data-dc-mounted] #dc-root div.sc-host", { timeout: 20000 });
  await liveReady(np, base + "Maps.dc.html", ne, "failed");
  const panel = async () =>
    np.evaluate(() => {
      const f = document.querySelector(".pg-mapfail");
      const r = f?.getBoundingClientRect();
      return { shown: !!r && r.width > 0 && r.height > 0, text: f?.textContent ?? "", map: !!document.querySelector("#kit-map") };
    });
  let pf = await panel();
  if (!pf.shown || !/The map could not start on this device\./.test(pf.text) || !/Retry/.test(pf.text) || !/Use the property list/.test(pf.text) || pf.map) ne.push("the pinned map failure panel is not shown in place of the map");
  await np.click('.pg-mapfail button:has-text("Retry")');
  await np.waitForTimeout(1500);
  pf = await panel();
  if (!pf.shown) ne.push("the failure panel is gone after Retry with WebGL still off");
  for (const e of ne) failures.push(`WebGL off: ${e.split("\n")[0].slice(0, 200)}`);
  console.log(`WebGL off: ${pf.shown ? "the pinned failure panel shows" : "no failure panel"}, ${ne.length} problems`);
  await nogl.close();
}

// Two boards that share an address in the app, and every visible design link, against the design's ends.
const READY = "html[data-dc-mounted] #dc-root div.sc-host";
if (linkCheck) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[0] });
  await guard(ctx);
  for (const [from, pick, want] of [
    ["Project-Payments.dc.html#job=P-1032", { text: "Change on the Lead tab" }, "Survey2-Project"],
    ["Survey2-Project.dc.html", { href: "Project-Lead.dc.html#job=P-1039&tab=lead" }, "Project-Lead"],
  ]) {
    const errs = [];
    try {
      const page = await open(ctx, base + from, errs);
      const found = await page.evaluate((pick) => {
        const a = [...document.querySelectorAll("#dc-root a[href]")].find(
          (x) => x.getBoundingClientRect().width > 0 && (pick.text ? x.textContent.trim() === pick.text : x.getAttribute("href") === pick.href),
        );
        if (!a) return false;
        a.click();
        return true;
      }, pick);
      if (!found) failures.push(`${from}: no visible link ${pick.text ?? pick.href}`);
      else {
        const s = await settle(page, READY);
        if (s.board !== want) failures.push(`${from}: ${pick.text ?? pick.href} ended on ${s.board} (${s.url}), expected ${want}`);
        console.log(`  ${from}: ${pick.text ?? pick.href} -> ${s.url} (${s.board})`);
      }
      for (const e of errs) failures.push(`${from}: ${e.split("\n")[0].slice(0, 200)}`);
      await page.close();
    } catch (e) {
      failures.push(`${from}: ${String(e.message).split("\n")[0]}`);
    }
  }
  await ctx.close();
  // `boards` already leaves out the shell template page.
  const list = boards;
  const ends = designDir ? await designEnds(browser, designDir, port + 1, list, VIEWPORTS) : readRecord();
  let same = 0;
  let total = 0;
  for (const vp of VIEWPORTS) {
    const w = String(vp.width);
    const res = await pool(list, 4, async (b) => {
      const c = await browser.newContext({ viewport: vp });
      await guard(c);
      try {
        // The Maps board with packs opens once its live map is ready, so the links are read from the live board.
        const go = async (page) => {
          await page.goto(base + pageOf(b));
          if (isLive(b)) await page.waitForSelector(LIVE, { timeout: 20000 }).catch(() => {});
        };
        return { b, ...(await followAll(c, go, READY)) };
      } finally {
        await c.close();
      }
    });
    for (const { b, links, errs } of res) {
      let want = ends[w]?.[b];
      if (isLive(b) && want) want = Object.fromEntries(Object.entries(want).filter(([h]) => !(LIVE_MAP_DROPS[b] ?? []).includes(h)));
      const r = compare(`links ${w} ${b}`, links, want);
      failures.push(...r.fails);
      for (const e of errs) failures.push(`links ${w} ${b}: page error ${e.split("\n")[0].slice(0, 160)}`);
      same += r.same;
      total += r.total;
    }
  }
  console.log(`draft:smoke: ${same}/${total} visible design links end on the board the design ends on (${list.length} boards x ${VIEWPORTS.length} sizes)`);
}

await browser.close();
srv.close();
if (outside.length) failures.push(`${outside.length} outside requests were made and refused, first ${[...new Set(outside)].slice(0, 3).join(", ")}`);
console.log(`draft:smoke: ${outside.length} outside requests`);
if (process.env.SMOKE_JSON) (await import("node:fs")).writeFileSync(process.env.SMOKE_JSON, JSON.stringify(rows, null, 1));
if (failures.length) {
  console.error(`draft:smoke FAILED (${failures.length})`);
  for (const f of failures.slice(0, 80)) console.error("  " + f);
  process.exit(1);
}
console.log(`draft:smoke passed: ${boards.length} boards x ${VIEWPORTS.length} sizes, 0 page errors`);
