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
// button and a tool grid inside the map box with every button in the map's layer at least 44 x 44, Measure area
// enters full screen and reads three tapped corners, Cancel leaves full screen again, a one-finger drag with the lasso
// pans and draws nothing while tapped corners count, a tapped building opens its card, Filters stands over a tool's
// chip, the aerial caption stays in the box with a chip and clear of the pin bar, and no part of the map's layer, no
// pin bar and no caption meets the credit lines (rectangles) with Full credits a link, in each of those states, on the
// storm day's taller credit lines, at 360 x 780 and turned sideways (844 x 390); a second browser with WebGL off must
// show the pinned map failure panel;
// the job pins (Carson, 2026-11-29, decision register part G) at 1440 x 900 and on a touch screen at 390 x 844: one
// pin per packed job, each with its step's pinned badge (rts-<step>, present in the page) and its P-number digits, an
// approximate one named so, none shown under the cluster, the rail or the credit lines, each at least 44 x 44 on the
// touch screen, and a press opening the job's card with "Open the job"; with the default storm day on, the map draws its
// storm opportunity leads and the Storms tab lists them with the reason and "Show on the map", which opens the
// building's card naming the opportunity, with the caution;
// the credits page must list every credit line; and a console error from the Maps board's own logic ("[Maps] ...") or
// a visible "renderVals:" line fails the run.
// Usage: node draft/smoke.mjs [--port=5179] [--no-clicks] [--no-links] [--design=<dir>] [Board ...]
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { creditsPage, DRAFT_CREDITS, FULL_CREDITS } from "../app/map/credits.ts";
import { KEY_MIN_W, LAYOUT_KEY } from "../app/map/fill-layout.ts";
import { JOBS as SAMPLE_JOBS, PEOPLE as SAMPLE_PEOPLE } from "../fixtures/canvas/registry.ts";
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
  // A fresh load is the board as it opens: the Maps page's remembered layout (the list folded, the key card open, which
  // the sweep's clicks on the handle and Map key keep in this browser) is forgotten first.
  await page.evaluate((k) => {
    try {
      localStorage.removeItem(k);
    } catch {
      // no storage
    }
  }, LAYOUT_KEY).catch(() => {});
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

// The credit lines on the live map (R4, §8.1): each line inside the map box; no visible part of the map's own layer
// (every .rt-ui child: the Tools button, the grid, the chip and panels, the card and notes, the aerial caption), no pin
// bar and no caption meeting the credits control at all (rectangles, not sample points); and Full credits the element
// at its own centre.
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
  let outside = 0;
  for (const q of rows.values()) if (q.l < box.left - 0.5 || q.r > box.right + 0.5 || q.t < box.top - 0.5 || q.b > box.bottom + 0.5) outside++;
  const shows = (e) => {
    for (let x = e; x && x.nodeType === 1; x = x.parentElement) {
      const c = getComputedStyle(x);
      if (c.display === "none" || c.visibility === "hidden") return false;
    }
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const cr = at.getBoundingClientRect();
  const meets = (r) => Math.min(r.right, cr.right) - Math.max(r.left, cr.left) > 0.5 && Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top) > 0.5;
  const over = [...document.querySelectorAll(".rt-ui > *, .pg-pinbar, #kit-map .kit-mcap")]
    .filter((e) => shows(e) && meets(e.getBoundingClientRect()))
    .map((e) => String(e.className).split(" ").find((c) => c.startsWith("rt-") || c.startsWith("pg-") || c.startsWith("kit-")) || e.tagName);
  const link = at.querySelector("a"), lr = link?.getBoundingClientRect();
  const hit = lr ? document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2) : null;
  return { lines: rows.size, covered: over.length, over: [...new Set(over)], outside, full: !!hit && (hit === link || link.contains(hit)) };
}

// Every button in the map's layer (MT5, P3), in the page: a button whose innermost clipping ancestor scrolls (the
// Filters or Heatmap sheet, the card, a chip's body) and has scrolled it partly out of view is not measured; a button
// cut by any other ancestor (the chip squeezed, the stack running past the box) is a problem, and so is an open tool
// grid that scrolls, since it always shows whole. Every other button shown is measured: inside the map box and at
// least 44 x 44. Returns the measured buttons and the problems.
function toolbarButtons() {
  const box = document.querySelector("#kit-map").getBoundingClientRect();
  const problems = [];
  const shows = (e) => {
    for (let x = e; x && x.nodeType === 1; x = x.parentElement) {
      const c = getComputedStyle(x);
      if (c.display === "none" || c.visibility === "hidden") return false;
    }
    return e.getClientRects().length > 0;
  };
  const nameOf = (e) => (e.getAttribute("aria-label") || e.textContent).trim();
  const tag = (e) => String(e.className).split(" ").find((c) => c.startsWith("rt-") || c.startsWith("kit-") || c.startsWith("sh-")) || e.tagName;
  // The innermost ancestor that clips the button, and whether it scrolls.
  const clipOf = (e, r) => {
    for (let x = e.parentElement; x && x !== document.documentElement; x = x.parentElement) {
      const c = getComputedStyle(x);
      if (c.overflowX === "visible" && c.overflowY === "visible") continue;
      const q = x.getBoundingClientRect();
      const outY = r.top < q.top - 0.5 || r.bottom > q.bottom + 0.5, outX = r.left < q.left - 0.5 || r.right > q.right + 0.5;
      if (!outX && !outY) continue;
      const scrolls = (outY && /auto|scroll/.test(c.overflowY) && x.scrollHeight > x.clientHeight + 1) || (outX && /auto|scroll/.test(c.overflowX) && x.scrollWidth > x.clientWidth + 1);
      return { x, scrolls };
    }
    return null;
  };
  const buttons = [];
  for (const e of document.querySelectorAll(".rt-ui button")) {
    if (!shows(e)) continue;
    const r = e.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) continue;
    const clip = clipOf(e, r);
    if (clip && clip.scrolls) continue;
    if (clip) {
      problems.push(`the button ${nameOf(e)} is cut by ${tag(clip.x)}`);
      continue;
    }
    buttons.push({ name: nameOf(e), w: r.width, h: r.height, inside: r.left >= box.left - 0.5 && r.right <= box.right + 0.5 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5 });
  }
  const grid = document.querySelector(".rt-ui > .rt-rail.rt-open");
  if (grid && shows(grid)) for (const g of [grid, ...grid.querySelectorAll(".rt-tools")]) if (g.scrollHeight > g.clientHeight + 1) problems.push(`the tool grid scrolls (${g.scrollHeight} px in ${g.clientHeight})`);
  for (const b of buttons) {
    if (!b.inside) problems.push(`the button ${b.name} leaves the map box`);
    if (b.w < 44 || b.h < 44) problems.push(`the button ${b.name} is ${Math.round(b.w)} x ${Math.round(b.h)}, under 44 x 44`);
  }
  return { buttons, problems };
}

// The report marks on the phone (MT5's checks, K11, P3): a mark that shows is whole, at least 44 x 44, and meets no
// part of the map's layer, the band or the credit lines, with the mark itself at its middle and 6 px in from each side;
// a mark that does not show is out of the tab order and hidden from screen readers. Report `id`, if given, must show,
// at most a mark's width from its point (MARK_MOVE_RADII). In the page; the reports come from the pack's storms.json.
async function marksWhole(id) {
  const s = await (await fetch("./map/storms.json")).json();
  const host = document.querySelector(".rt-map"), m = host.rtEngine.map(), h = host.getBoundingClientRect();
  const parts = [...document.querySelectorAll(".rt-ui > *, .pg-pinbar, #kit-map .kit-mcap, #kit-map .kit-mtools, .rt-map .maplibregl-ctrl-attrib")].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && getComputedStyle(e).display !== "none");
  const problems = [];
  let shown = 0, hidden = 0;
  for (const b of host.querySelectorAll("button.pg-rep")) {
    const rep = s.reports.items.find((x) => x.id === b.dataset.report);
    const r = b.getBoundingClientRect(), p = m.project([rep.lon, rep.lat]);
    const px = h.left + p.x, py = h.top + p.y, cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    // A mark whose point is outside the map element is the element's to clip (the engine's "off-box").
    if (!(px >= h.left && px <= h.right && py >= h.top && py <= h.bottom)) continue;
    const name = `${rep.kind} ${rep.lat},${rep.lon} at (${Math.round(cx)}, ${Math.round(cy)})`;
    if (getComputedStyle(b).visibility === "hidden") {
      hidden++;
      if (b.getAttribute("tabindex") !== "-1" || b.getAttribute("aria-hidden") !== "true") problems.push(`the hidden mark ${name} is still a Tab stop or read out`);
      if (rep.id === id) problems.push(`the mark ${name} beside the chip is hidden`);
      continue;
    }
    shown++;
    // A spread mark sits round its group's middle, so only the lone mark put beside the chip is held to the cap.
    const moved = Math.hypot(cx - px, cy - py);
    if (rep.id === id && moved > 44.5) problems.push(`the mark ${name} shows ${Math.round(moved)} px from its point`);
    const over = parts.filter((e) => {
      const q = e.getBoundingClientRect();
      return Math.min(q.right, r.right) - Math.max(q.left, r.left) > 0.5 && Math.min(q.bottom, r.bottom) - Math.max(q.top, r.top) > 0.5;
    });
    if (over.length) problems.push(`the mark ${name} is part under ${over.map((e) => String(e.className).split(" ")[0]).join(", ")}`);
    const off = [[0, 0], [0, -(r.height / 2 - 6)], [0, r.height / 2 - 6], [-(r.width / 2 - 6), 0], [r.width / 2 - 6, 0]];
    const missed = off.filter(([dx, dy]) => {
      const e = document.elementFromPoint(cx + dx, cy + dy);
      return !(e && (e === b || b.contains(e)));
    }).length;
    if (missed) problems.push(`the mark ${name} is covered at ${missed} of 5 points`);
    if (r.width < 44 || r.height < 44) problems.push(`the mark ${name} is ${Math.round(r.width)} x ${Math.round(r.height)}, under 44 x 44`);
  }
  return { shown, hidden, problems };
}

// The job pins and the storm opportunity leads (part G, 2026-11-29), at 1440 x 900 and on a touch screen at 390 x 844.
// Returns a summary for the log; problems go into errs.
/** The controls laid over the map that no mark may sit under (K11): the same list the phone check reads. */
// On the filled page (part G, 2026-11-29; html.pg-fill, above the phone layout) the cluster's groups float on their own
// (its .kit-mtools takes no box), and the bars and panels laid over the map count too: the header's bars, the app rail,
// the title band, the list, the key card and the Layers menu.
const CONTROLS = [
  "#kit-map .kit-mtools", "#kit-map .kit-mtools > .kit-mseg", ".rt-toolsbtn", ".rt-ui > .rt-side", ".rt-ui > .rt-rail", ".rt-ui > .rt-right", ".rt-ui > .rt-cap", ".rt-map .maplibregl-ctrl-attrib",
  "html.pg-fill .sv-hd .sv-search", "html.pg-fill .sv-hd .sv-hdr-r", "html.pg-fill .sv-rail .sv-rbox", "html.pg-fill .sv-main > .pg-head", "html.pg-fill .pg-maps > .pg-left",
  "html.pg-fill .rt-keyb", "html.pg-fill .kit-mapk > .kit-mstat", "html.pg-fill .kit-mapk > .kit-mleg", "html.pg-fill .pg-mapcol > .pg-sday", "html.pg-fill .pg-mapcol > .pg-foot", "html.pg-fill #pg-layers", "html.pg-fill .sh-vab",
];

/**
 * K11 for the storm opportunity leads, which the map draws in GL (code review 3, 15): every rendered bubble, ring dot
 * and badge, at its drawn size, against every control laid over the map. Returns the problems.
 */
async function oppMarksClear(page, w) {
  return page.evaluate(
    ({ CONTROLS, w }) => {
      const host = document.querySelector(".rt-map"), m = host?.rtEngine?.map();
      if (!m) return [`opportunities ${w}: no engine to read`];
      const h = host.getBoundingClientRect(), coarse = matchMedia("(pointer: coarse)").matches;
      const controls = CONTROLS.flatMap((s) => [...document.querySelectorAll(s)]).filter((e) => e.getClientRects().length && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden").map((e) => e.getBoundingClientRect());
      const layers = ["rt-opp-bubbles", "rt-opp-dots", "rt-opp-badges", "rt-opp-sel"].filter((id) => m.getLayer(id) && m.getLayoutProperty(id, "visibility") !== "none");
      const out = [];
      for (const f of layers.length ? m.queryRenderedFeatures(undefined, { layers }) : []) {
        const p = m.project(f.geometry.coordinates), n = f.properties?.point_count;
        // The ring (rt-opp-sel) at its drawn size: its radius at this zoom (9 px at z14 to 17 px at z16) and half its stroke.
        const z = m.getZoom();
        const r = f.layer.id === "rt-opp-bubbles" ? Math.max(coarse ? 22 : 0, Math.round(18 + 3 * Math.log10(Math.max(1, n || 1))) / 2) + 1.5 : f.layer.id === "rt-opp-badges" ? 13 : f.layer.id === "rt-opp-sel" ? 9 + 8 * Math.min(1, Math.max(0, (z - 14) / 2)) + 1.25 : 7;
        const x = h.left + p.x, y = h.top + p.y;
        for (const c of controls) {
          const dx = Math.max(c.left - x, 0, x - c.right), dy = Math.max(c.top - y, 0, y - c.bottom);
          if (Math.hypot(dx, dy) < r - 0.5) {
            out.push(`opportunities ${w}: a ${f.layer.id} mark at ${Math.round(x)},${Math.round(y)} (r ${r}) reaches under a control (K11)`);
            break;
          }
        }
      }
      return out.slice(0, 5);
    },
    { CONTROLS, w },
  );
}

/**
 * The job pins and the storm opportunity leads (Carson, 2026-11-29, part G), at 1440 with a mouse and at 390 on a touch
 * screen, as the Owner; then as Sales (Gabe) and as the General contractor at 1440 (code review 16). Returns a summary.
 */
async function pinsCheck(errs) {
  // A pack that lists jobs.json must have it in the build (code review 14): no file is a failure, not "no pins".
  const listed = (() => {
    try {
      return (JSON.parse(readFileSync(join(dist, "map/manifest.json"), "utf8")).files ?? []).some((f) => f?.name === "jobs.json");
    } catch {
      return false;
    }
  })();
  if (!existsSync(join(dist, "map/jobs.json"))) {
    if (listed) errs.push("pins: the manifest lists jobs.json, but the build has no map/jobs.json");
    return "no jobs.json in the build: no pins";
  }
  const jobs = JSON.parse(readFileSync(join(dist, "map/jobs.json"), "utf8")).jobs ?? [];
  const day = JSON.parse(readFileSync(join(dist, "map/manifest.json"), "utf8")).stormDay;
  const out = [];
  const readPins = (page) =>
    page.evaluate((CONTROLS) => {
      const controls = CONTROLS.flatMap((s) => [...document.querySelectorAll(s)]).filter((e) => e.getClientRects().length && getComputedStyle(e).display !== "none").map((e) => e.getBoundingClientRect());
      const box = document.querySelector(".rt-map").getBoundingClientRect();
      return [...document.querySelectorAll(".rt-map button.rt-jpin")].map((b) => {
        const q = b.getBoundingClientRect(), use = b.querySelector("svg use")?.getAttribute("href") ?? "";
        // A pin whose middle is outside the map element is the element's to clip (as the report marks: "off-box").
        const cx = (q.left + q.right) / 2, cy = (q.top + q.bottom) / 2;
        const shown = cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom && getComputedStyle(b).visibility !== "hidden";
        const whole = q.left >= box.left && q.right <= box.right && q.top >= box.top && q.bottom <= box.bottom;
        return {
          id: b.dataset.pin, step: b.dataset.step, use, symbol: !!document.getElementById(use.slice(1)), digits: b.querySelector("i")?.textContent ?? "", label: b.getAttribute("aria-label") ?? "",
          title: b.getAttribute("title") ?? "", approx: b.classList.contains("is-approx"), tag: b.querySelector("b")?.textContent ?? "", shown, whole, w: q.width, h: q.height,
          under: shown && controls.some((c) => Math.min(c.right, q.right) - Math.max(c.left, q.left) > 0.5 && Math.min(c.bottom, q.bottom) - Math.max(c.top, q.top) > 0.5),
        };
      });
    }, CONTROLS);
  const cardOf = (page) =>
    page.evaluate(() => {
      const card = document.querySelector(".rt-jcard");
      return card ? { title: card.querySelector(".kit-h3")?.textContent ?? "", open: card.querySelector("a.kit-act")?.getAttribute("href") ?? "", amount: /\$\s?\d/.test(card.textContent ?? ""), focusIn: card.contains(document.activeElement) } : null;
    });
  // The step the board holds (adversarial check L2, M1): one job's step is moved in the stored walk (P-23 writes
  // story step.<job>, which the board reads back as kitStepOf), so its pin must show the moved step; every other pin
  // shows its job's step. Checked against the board's own step, not against the pin's own data-step.
  const movedJob = jobs.find((j) => j.step !== "install");
  const moved = movedJob ? { [movedJob.id]: "install" } : {};
  const boardStep = (id) => moved[id] ?? SAMPLE_JOBS[id]?.step ?? jobs.find((j) => j.id === id)?.step;
  for (const [vp, touch] of [[VIEWPORTS[0], false], [VIEWPORTS[1], true]]) {
    const w = vp.width;
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
    await guard(ctx);
    await ctx.addInitScript((m) => {
      try {
        localStorage.setItem("rooftec.story.v1", JSON.stringify(Object.entries(m).map(([id, step]) => ({ k: "step." + id, v: step, at: "today" }))));
      } catch {
        // no storage
      }
    }, moved);
    try {
      const page = await open(ctx, base + "Maps.dc.html", errs);
      await page.waitForTimeout(1200);
      const r = await readPins(page);
      if (r.length !== jobs.length) errs.push(`pins ${w}: ${r.length} pins for ${jobs.length} packed jobs`);
      for (const p of r) {
        const j = jobs.find((x) => x.id === p.id);
        if (!j) errs.push(`pins ${w}: a pin ${p.id} with no packed job`);
        if (p.step !== boardStep(p.id)) errs.push(`pins ${w}: ${p.id}'s pin shows ${p.step}, but the board holds ${boardStep(p.id)}${moved[p.id] ? " (a stored move)" : ""}`);
        if (p.use !== `#rts-${boardStep(p.id)}` || !p.symbol) errs.push(`pins ${w}: ${p.id}'s badge ${p.use} is not its board step's pinned symbol, in the page`);
        if (p.digits !== String(p.id).slice(2)) errs.push(`pins ${w}: ${p.id} shows the digits "${p.digits}"`);
        if (j && j.approximate !== p.approx) errs.push(`pins ${w}: ${p.id}'s approximate ring does not match the pack`);
        if (p.approx && !p.label.includes("Approximate place: address not found on the map")) errs.push(`pins ${w}: the approximate pin ${p.id} is not named so`);
        if (p.approx && p.tag !== "≈") errs.push(`pins ${w}: the approximate pin ${p.id} has no ≈ tag`);
        if (!p.title.startsWith(p.id + " · ")) errs.push(`pins ${w}: ${p.id} has no tooltip naming its step`);
        if (p.under) errs.push(`pins ${w}: ${p.id} shows under a control (K11)`);
        if (touch && p.shown && (p.w < 44 || p.h < 44)) errs.push(`pins ${w}: ${p.id} is ${Math.round(p.w)} x ${Math.round(p.h)}, under 44 x 44`);
      }
      // A press on a pin in view opens the job's card, with the way to the job.
      const first = r.find((p) => p.shown && p.whole && !p.under);
      if (!first) errs.push(`pins ${w}: no pin in view to press`);
      else {
        const b = page.locator(`.rt-map button.rt-jpin[data-pin="${first.id}"]`);
        if (touch) await b.tap();
        else await b.click();
        await page.waitForTimeout(700);
        const c = await cardOf(page);
        // K11 with the card open (adversarial check L2, L3): no other pin shows under the card or another control.
        for (const q of await readPins(page)) if (q.under && q.id !== first.id) errs.push(`pins ${w}: with ${first.id}'s card open, ${q.id} shows under a control (K11)`);
        if (!c) errs.push(`pins ${w}: pressing ${first.id} opened no card`);
        else {
          if (!c.title.includes(first.id)) errs.push(`pins ${w}: ${first.id}'s card is titled "${c.title}"`);
          if (!/\.dc\.html/.test(c.open)) errs.push(`pins ${w}: ${first.id}'s card has no way to the job`);
          if (c.amount) errs.push(`pins ${w}: ${first.id}'s card shows an amount`);
          if (!c.focusIn) errs.push(`pins ${w}: pressing ${first.id} left the focus outside its card`);
        }
        // The keyboard (code review 8, UX review 4): close the card, focus a pin, press Enter: its card opens.
        if (!touch) {
          await page.locator(".rt-jcard .sh-x").click().catch(() => {});
          await page.waitForTimeout(300);
          const back = await page.evaluate((id) => document.activeElement?.dataset?.pin === id, first.id);
          if (!back) errs.push(`pins ${w}: closing ${first.id}'s card did not bring the focus back to its pin`);
          const other = r.find((p) => p.shown && p.whole && !p.under && p.id !== first.id) ?? first;
          await page.locator(`.rt-map button.rt-jpin[data-pin="${other.id}"]`).focus();
          const z0 = await page.evaluate(() => document.querySelector(".rt-map")?.rtEngine?.zoom?.());
          await page.keyboard.press("Enter");
          await page.waitForTimeout(700);
          const k = await cardOf(page), z1 = await page.evaluate(() => document.querySelector(".rt-map")?.rtEngine?.zoom?.());
          if (!k || !k.title.includes(other.id)) errs.push(`pins ${w}: Enter on the focused pin ${other.id} opened no card`);
          else if (!k.focusIn) errs.push(`pins ${w}: Enter on ${other.id} left the focus outside its card`);
          if (z0 !== undefined && z1 !== undefined && Math.abs(z1 - z0) > 0.01) errs.push(`pins ${w}: Enter on a pin zoomed the map (${z0} to ${z1})`);
        }
      }
      // The default storm day: its opportunity leads drawn and listed, on a fresh load (the card's full screen on the
      // phone would otherwise stay over the list, as a hash change alone keeps the page).
      await page.goto("about:blank");
      await page.goto(base + "Maps.dc.html#storms=" + day);
      await page.waitForSelector(LIVE, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const o = await page.evaluate(async () => {
        const m = document.querySelector(".rt-map")?.rtEngine?.map(), src = m?.getSource("rt-opp");
        const data = src ? ((await src.getData?.().catch(() => null)) ?? src._data ?? null) : null;
        const list = document.querySelector(".rt-opps");
        return { feats: Array.isArray(data?.features) ? data.features.length : -1, groups: list ? list.querySelectorAll(".rt-oppgroup").length : -1, text: list?.textContent ?? "", gray: m?.getLayoutProperty("rt-index-bubbles", "visibility") };
      });
      if (!(o.feats > 0)) errs.push(`opportunities ${w}: none drawn for ${day} (${o.feats})`);
      if (!(o.groups > 0)) errs.push(`opportunities ${w}: none listed for ${day}`);
      if (o.gray !== "none") errs.push(`opportunities ${w}: the gray building bubbles still show beside the blue ones (UX review 6)`);
      if (!/A reason to look, not proof that any roof was damaged\./.test(o.text)) errs.push(`opportunities ${w}: the list does not carry the caution`);
      if (!/opportunity leads? among the residential buildings/.test(o.text)) errs.push(`opportunities ${w}: the list names no count`);
      errs.push(...(await oppMarksClear(page, w)));
      // A group opens (its buildings, nearest first), and a building's "Show on the map" opens its card.
      const open1 = page.locator(".rt-oppgroup .kit-act", { hasText: "Show its buildings" }).first();
      if (await open1.count()) {
        if (touch) await open1.tap();
        else await open1.click();
        await page.waitForTimeout(400);
      }
      const rows = await page.locator(".rt-opprow").count();
      if (!(rows > 0)) errs.push(`opportunities ${w}: an opened group lists no building`);
      const show = page.locator(".rt-opprow .kit-act", { hasText: "Show on the map" }).first();
      if (await show.count()) {
        if (touch) await show.tap();
        else await show.click();
        await page.waitForTimeout(1500);
        const card = await page.evaluate(() => ({ text: document.querySelector(".rt-card")?.textContent ?? "", title: document.querySelector(".rt-card .kit-h3")?.textContent ?? "" }));
        if (!/^Storm opportunity lead · /.test(card.title)) errs.push(`opportunities ${w}: Show on the map opened a card titled "${card.title}"`);
        if (!/Not a lead yet, and not a damage report\./.test(card.text)) errs.push(`opportunities ${w}: the opportunity's card does not say it is not a lead yet`);
        // K11 at the building's zoom (adversarial check L2, L4): its badges and the open building's ring, with the card
        // open, then with the map panned so the ring passes under the controls.
        const ring = await page.evaluate(() => {
          const m = document.querySelector(".rt-map")?.rtEngine?.map();
          return m ? { z: m.getZoom(), shown: m.getLayer("rt-opp-sel") ? m.getLayoutProperty("rt-opp-sel", "visibility") !== "none" : false } : null;
        });
        if (!ring || !(ring.z >= 14)) errs.push(`opportunities ${w}: Show on the map left the map at zoom ${ring?.z}`);
        else if (!ring.shown) errs.push(`opportunities ${w}: the open building's ring is not drawn`);
        errs.push(...(await oppMarksClear(page, w + " z" + Math.round(ring?.z ?? 0) + " card open")));
        for (const [dx, dy] of [[-w / 3, 0], [0, -200], [w / 3, 120]]) {
          await page.evaluate(([x, y]) => document.querySelector(".rt-map")?.rtEngine?.map()?.panBy([x, y], { duration: 0 }), [dx, dy]);
          await page.waitForTimeout(500);
          errs.push(...(await oppMarksClear(page, `${w} panned ${Math.round(dx)},${Math.round(dy)}`)));
        }
      }
      out.push(`${w}: ${r.length} pins (${r.filter((p) => p.approx).length} approximate; ${movedJob ? movedJob.id + " moved to install, its pin recoloured" : "no move"}), ${o.feats} opportunity leads drawn in ${o.groups} groups, ${rows} rows in the first`);
    } catch (e) {
      errs.push(`pins ${w}: ${String(e.message).split("\n")[0]}`);
    } finally {
      await ctx.close();
    }
  }
  // Code review 16: the roles. Sales (Gabe) sees every pin with no amount on another rep's job card and may file;
  // the General contractor sees his own jobs' pins only, and no storm opportunity lead at all (UX review 15).
  for (const who of ["sales-gabe", "gc"]) {
    const ctx = await browser.newContext({ viewport: VIEWPORTS[0], deviceScaleFactor: 1 });
    await guard(ctx);
    await ctx.addInitScript((v) => {
      try {
        localStorage.setItem("rooftec.viewAs", v);
      } catch {
        // no storage
      }
    }, who);
    try {
      const page = await open(ctx, base + "Maps.dc.html#storms=" + day, errs);
      await page.waitForTimeout(1500);
      const r = await readPins(page);
      const o = await page.evaluate(() => ({ list: !!document.querySelector(".rt-opps"), drawn: ["rt-opp-bubbles", "rt-opp-dots", "rt-opp-badges"].some((id) => { const m = document.querySelector(".rt-map")?.rtEngine?.map(); return m?.getLayer(id) && m.getLayoutProperty(id, "visibility") !== "none"; }) }));
      if (who === "gc") {
        if (o.list || o.drawn) errs.push(`roles gc: the General contractor sees storm opportunity leads (list ${o.list}, drawn ${o.drawn})`);
        // The exact set (adversarial check L2): the packed jobs he is crew or accountable on, from the sample registry.
        const gc = Object.values(SAMPLE_PEOPLE).find((p) => p.role === "gc")?.id;
        const want = jobs.filter((j) => gc && (SAMPLE_JOBS[j.id]?.crew === gc || SAMPLE_JOBS[j.id]?.accountable === gc)).map((j) => j.id).sort();
        const got = r.map((p) => p.id).sort();
        if (!want.length) errs.push("roles gc: no packed job of the General contractor's to check his pins with");
        if (JSON.stringify(got) !== JSON.stringify(want)) errs.push(`roles gc: the General contractor sees the pins ${got.join(", ") || "none"}, not his jobs' ${want.join(", ")}`);
      } else {
        if (!o.list || !o.drawn) errs.push(`roles ${who}: no storm opportunity leads (list ${o.list}, drawn ${o.drawn})`);
        if (r.length !== jobs.length) errs.push(`roles ${who}: ${r.length} pins for ${jobs.length} jobs`);
        const g = page.locator(".rt-oppgroup .kit-act", { hasText: "Show its buildings" }).first();
        if (await g.count()) await g.click();
        await page.waitForTimeout(300);
        if (!(await page.locator(".rt-opprow .kit-act", { hasText: "File as a lead" }).count())) errs.push(`roles ${who}: no File as a lead`);
      }
      // Every pin's card, for this viewer: never an amount.
      for (const p of r.filter((x) => x.shown && x.whole && !x.under).slice(0, 6)) {
        // An open card is cover (adversarial check L3): a pin under it is hidden, so the card is closed first.
        if (await page.locator(".rt-jcard .sh-x").count()) {
          await page.locator(".rt-jcard .sh-x").click();
          await page.waitForTimeout(300);
        }
        await page.locator(`.rt-map button.rt-jpin[data-pin="${p.id}"]`).click();
        await page.waitForTimeout(400);
        const c = await cardOf(page);
        if (c && c.amount) errs.push(`roles ${who}: ${p.id}'s card shows an amount`);
      }
      out.push(`${who}: ${r.length} pins, opportunity list ${o.list ? "shown" : "none"}`);
    } catch (e) {
      errs.push(`roles ${who}: ${String(e.message).split("\n")[0]}`);
    } finally {
      await ctx.close();
    }
  }
  return out.join("; ");
}

// The filled page (part G, 2026-11-29; code review 3 of 2026-11-30: no step checked that the page is filled). At
// 1440 x 900: html.pg-fill, the map from the navigation column's right edge + 6 to the window's right and foot, no page
// scroll, Layers top right, Locate me over zoom bottom right, the picture tile bottom left, Full screen hidden; the
// handle folds the list (out of the tab order) and opens it; Map key opens the key card and Esc folds it with the focus
// back on Map key; a fixed place stays on screen across 1440 -> 800 -> 1440 and 1440 -> 1100 -> 1440 (code review 2);
// in Spanish every group is still placed (code review 1). At 1024 x 768 touch: 44 px chips, handle and Map key, and
// the folded rail under the pill (code review 5). Viewing as the General contractor: the view-as bar whole, Back to
// Carson reachable, the band under it (UX review 2). A storm day at 1280 x 720: the status counts no hail report that
// is hidden under the list or the header (UX review 1). Returns a summary for the log; problems go into errs.
/**
 * In the page: the filled page's floating parts, any two that overlap (the band over its list and the Layers menu
 * under its chip are one each), the key card's whole box, whether Map key takes a click at its centre, the property
 * drawer, and the credit lines' 15 hit points (R4).
 */
const FILL_AUDIT = () => {
  const shown = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).display !== "none" && getComputedStyle(e).visibility !== "hidden";
  const R = (e) => {
    const b = e.getBoundingClientRect();
    return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
  };
  const one = (q) => {
    const e = document.querySelector(q);
    return shown(e) && e.getBoundingClientRect().width > 0 ? R(e) : null;
  };
  const seg = (k) => one(`#kit-map > .kit-mtools > .kit-mseg[data-rt="${k}"]`);
  const parts = {
    search: one(".sv-hd .sv-search"), hdr: one(".sv-hd .sv-hdr-r"), apprail: one(".sv-rail .sv-rbox"), band: one(".sv-main > .pg-head"), list: one(".pg-maps > .pg-left"),
    rail: one(".rt-ui > .rt-rail .rt-tools"), card: one(".rt-ui > .rt-right"), cap: one(".rt-ui > .rt-cap"), layers: seg("layers"), pic: seg("pic"), locate: seg("locate"), zoom: seg("zoom"),
    credits: one(".rt-map .maplibregl-ctrl-attrib"), drawer: one(".kit-drawer"),
  };
  const kp = [...document.querySelectorAll(".pg-maps .rt-keyb, .pg-maps .kit-mapk > .kit-mstat, .pg-maps .kit-mapk > .kit-mleg, .pg-maps .pg-mapcol > p:not(.sv-vh), .pg-maps .pg-mapcol > .pg-sday, .pg-maps .pg-mapcol > .pg-foot")].filter(shown).map(R).filter((r) => r.h > 0);
  const key = kp.length ? { l: Math.min(...kp.map((r) => r.l)), t: Math.min(...kp.map((r) => r.t)), r: Math.max(...kp.map((r) => r.r)), b: Math.max(...kp.map((r) => r.b)) } : null;
  if (key) key.w = key.r - key.l;
  const all = { ...parts, key };
  const ov = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
  const ks = Object.keys(all).filter((k) => all[k]);
  const overlaps = [];
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
    const a = ks[i], b = ks[j];
    if ((a === "band" && b === "list") || (a === "list" && b === "band")) continue;
    const o = ov(all[a], all[b]);
    if (o > 1) overlaps.push(`${a} overlaps ${b} (${Math.round(o)} px²)`);
  }
  for (const k of ks) {
    const r = all[k];
    if (r.l < -1 || r.t < -1 || r.r > innerWidth + 1 || r.b > innerHeight + 1) overlaps.push(`${k} runs off the window`);
  }
  const kb = document.querySelector("#rt-keyb");
  let keybHit = false;
  if (shown(kb)) {
    const q = kb.getBoundingClientRect(), e = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    keybHit = !!e && (e === kb || kb.contains(e));
  }
  const ce = document.querySelector(".rt-map .maplibregl-ctrl-attrib");
  const creditsBlocked = [];
  let creditsIn = false;
  if (ce) {
    const r = R(ce);
    creditsIn = r.l >= 0 && r.t >= 0 && r.r <= innerWidth + 0.5 && r.b <= innerHeight + 0.5;
    for (const fx of [0.02, 0.25, 0.5, 0.75, 0.98]) for (const fy of [0.1, 0.5, 0.9]) {
      const x = r.l + r.w * fx, y = r.t + r.h * fy, e = document.elementFromPoint(x, y);
      if (!e || !ce.contains(e)) creditsBlocked.push(`${Math.round(x)},${Math.round(y)}`);
    }
  }
  return { ...all, side: one(".sv-sidecol"), overlaps, keybHit, creditsBlocked, creditsIn, listShown: !!parts.list, bandShown: !!parts.band };
};

async function fillCheck(errs) {
  const fe = [], done = [];
  // A fixed place near the middle of the opening view: the company's own building (MAP-1), read from the packed jobs.
  const TOWN = JSON.parse(readFileSync(join(dist, "map/jobs.json"), "utf8")).jobs.find((j) => j.id === "P-1001")?.at;
  const page = async (viewport, hash = "", { touch = false, who = "" } = {}) => {
    const c = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: touch });
    await guard(c);
    await c.addInitScript(
      ([k, v]) => {
        try {
          localStorage.removeItem(k);
          if (v) localStorage.setItem("rooftec.viewAs", v);
        } catch {
          // no storage
        }
      },
      [LAYOUT_KEY, who],
    );
    const pg = await open(c, base + "Maps.dc.html" + hash, fe);
    await pg.waitForTimeout(800);
    return { c, pg };
  };
  const layout = (pg) =>
    pg.evaluate(() => {
      const r = (q) => {
        const e = document.querySelector(q);
        if (!e || !e.getClientRects().length || getComputedStyle(e).display === "none") return null;
        const b = e.getBoundingClientRect();
        return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
      };
      const seg = (k) => r(`#kit-map > .kit-mtools > .kit-mseg[data-rt="${k}"]`);
      return {
        fill: document.documentElement.classList.contains("pg-fill"), vw: innerWidth, vh: innerHeight, scroll: document.scrollingElement.scrollHeight > innerHeight + 1,
        side: r(".sv-sidecol"), map: r(".rt-map"), layers: seg("layers"), pic: seg("pic"), zoom: seg("zoom"), locate: seg("locate"), full: seg("full"), rail: r(".rt-ui > .rt-rail .rt-tools"), head: r(".sv-main > .pg-head"),
        list: (() => { const e = document.querySelector(".pg-maps > .pg-left"); return e ? getComputedStyle(e).visibility : null; })(),
        handle: document.querySelector("#rt-lhandle-b")?.getAttribute("aria-expanded") ?? null, keyb: r("#rt-keyb"), keyx: document.querySelector("#rt-keyb")?.getAttribute("aria-expanded") ?? null,
        vab: r(".sh-vab"), back: (() => { const b = document.querySelector("#sh-back-b"); if (!b) return null; const q = b.getBoundingClientRect(); const e = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); return !!e && (e === b || b.contains(e)); })(),
      };
    });
  const town = (pg) => pg.evaluate((at) => { const h = document.querySelector(".rt-map"), q = h.rtEngine.map().project(at), b = h.getBoundingClientRect(); return { x: b.left + q.x, y: b.top + q.y }; }, TOWN);
  const placed = (L, tag) => {
    const near = (a, b) => Math.abs(a - b) <= 2;
    if (!L.fill) return fe.push(`${tag}: html.pg-fill is not set`);
    if (L.scroll) fe.push(`${tag}: the page scrolls`);
    if (!L.map || !L.side || !near(L.map.l, L.side.r + 6) || !near(L.map.t, 0) || !near(L.map.r, L.vw) || !near(L.map.b, L.vh)) fe.push(`${tag}: the map does not run from the navigation column to the window's right and foot (${JSON.stringify(L.map)})`);
    // Exact places (adversarial A4: the thresholds were loose): Layers 73 px from the right at the floating top, Locate
    // me and zoom 17 px from it, zoom's foot level with the picture tile's, the picture tile under the rail's left edge.
    const top = L.head ? L.head.t : 72;
    if (!L.layers || !near(L.layers.r, L.vw - 73) || !near(L.layers.t, top)) fe.push(`${tag}: Layers is not top right (${JSON.stringify(L.layers)})`);
    if (!L.zoom || !L.locate || !near(L.zoom.r, L.vw - 17) || !near(L.locate.r, L.vw - 17) || L.locate.b > L.zoom.t || L.zoom.b < L.vh - 140) fe.push(`${tag}: Locate me over zoom is not bottom right`);
    if (!L.pic || !L.rail || !L.zoom || !near(L.pic.l, L.rail.l) || !near(L.pic.b, L.zoom.b)) fe.push(`${tag}: the picture tile is not bottom left`);
    if (L.full) fe.push(`${tag}: Full screen shows on the filled page`);
  };
  const close = [];
  try {
    // 1440 x 900, mouse.
    const { c, pg } = await page({ width: 1440, height: 900 });
    close.push(c);
    let L = await layout(pg);
    placed(L, "1440");
    await pg.click("#rt-lhandle-b");
    await pg.waitForTimeout(500);
    L = await layout(pg);
    if (L.handle !== "false" || L.list !== "hidden") fe.push(`1440: the handle does not fold the list (${L.handle}, ${L.list})`);
    await pg.click("#rt-lhandle-b");
    await pg.waitForTimeout(500);
    L = await layout(pg);
    if (L.handle !== "true" || L.list !== "visible") fe.push("1440: the handle does not open the list again");
    await pg.click("#rt-keyb");
    await pg.waitForTimeout(400);
    if ((await layout(pg)).keyx !== "true") fe.push("1440: Map key does not open the key card");
    await pg.focus(".pg-mapcol > .pg-foot a, .pg-mapcol > .pg-foot button").catch(() => fe.push("1440: nothing to focus in the open key card"));
    await pg.keyboard.press("Escape");
    await pg.waitForTimeout(400);
    const esc = await pg.evaluate(() => [document.querySelector("#rt-keyb")?.getAttribute("aria-expanded"), document.activeElement?.id]);
    if (esc[0] !== "false" || esc[1] !== "rt-keyb") fe.push(`1440: Esc in the key card does not fold it onto Map key (${esc})`);
    done.push("1440 placed, handle, key card, Esc");
    // A fixed place stays on screen as the window crosses 900 and 1200 px.
    for (const w of [800, 1100]) {
      const s0 = await town(pg);
      await pg.setViewportSize({ width: w, height: 900 });
      await pg.waitForTimeout(900);
      const a = await town(pg);
      await pg.setViewportSize({ width: 1440, height: 900 });
      await pg.waitForTimeout(900);
      const b = await town(pg);
      if (!(a.x >= 0 && a.x <= w)) fe.push(`resize 1440 -> ${w}: the town leaves the screen (${Math.round(a.x)})`);
      // Back at 1440 the town is where it was (adversarial A4: a jump that stayed on screen passed).
      if (Math.hypot(b.x - s0.x, b.y - s0.y) > 3) fe.push(`resize 1440 -> ${w} -> 1440: the town moves ${Math.round(s0.x)},${Math.round(s0.y)} -> ${Math.round(b.x)},${Math.round(b.y)}`);
    }
    done.push("resize keeps the town in place");
    // The list folding itself as the window narrows, with the focus in its search field: the focus goes to the handle
    // (adversarial A3: it went to nowhere, and typed keys were lost). A fresh page: no choice of the viewer's, so the
    // list follows the window.
    const fr = await page({ width: 1440, height: 900 });
    close.push(fr.c);
    await fr.pg.focus("#pg-q");
    await fr.pg.setViewportSize({ width: 1100, height: 900 });
    await fr.pg.waitForTimeout(900);
    const fo = await fr.pg.evaluate(() => [document.activeElement?.id ?? "", document.querySelector("#rt-lhandle-b")?.getAttribute("aria-expanded")]);
    if (fo[1] !== "false") fe.push(`resize 1440 -> 1100 with no choice made: the list does not fold (${fo[1]})`);
    else if (fo[0] !== "rt-lhandle-b") fe.push(`resize 1440 -> 1100 with the focus in the list: the focus goes to "${fo[0] || "nothing"}", not the handle`);
    await fr.c.close();
    done.push("focus kept as the list folds itself");
    // Spanish (the avatar's menu, then Español): every group still placed.
    await pg.locator('.sv-hd button[aria-label*="profile"]').first().click();
    await pg.waitForTimeout(300);
    await pg.locator('text="Español"').first().click();
    await pg.waitForTimeout(1200);
    const lang = await pg.evaluate(() => document.documentElement.lang);
    if (lang !== "es") fe.push(`Spanish: the page did not switch (${lang})`);
    placed(await layout(pg), "Spanish 1440");
    done.push("Spanish placed");
    // 1024 x 768 touch: 44 px targets, the folded rail under the pill.
    const t = await page({ width: 1024, height: 768 }, "", { touch: true });
    close.push(t.c);
    L = await layout(t.pg);
    placed(L, "1024 touch");
    const small = await t.pg.evaluate(() => [...document.querySelectorAll("#kit-map > .kit-mtools .kit-mbtn, #rt-lhandle-b, #rt-keyb, .rt-lsw, #pg-newlead, .rt-ui > .rt-rail .rt-tools button, .rt-map .maplibregl-ctrl-attrib a, .rt-map button.rt-jpin")].filter((b) => b.getClientRects().length && getComputedStyle(b).display !== "none").filter((b) => { const q = b.getBoundingClientRect(); return q.width < 43.5 || q.height < 43.5; }).map((b) => b.textContent || b.id));
    if (small.length) fe.push("1024 touch: under 44 px: " + small.join(", "));
    // A gap of at least 4 px between the pill's foot and the rail (code review 5: they touched at 132).
    if (!L.head || !L.rail || L.rail.t < L.head.b + 4) fe.push(`1024 touch: the rail does not start under the pill's foot (${L.rail?.t} < ${L.head?.b} + 4)`);
    done.push("1024 touch 44 px");
    // Viewing as the General contractor: the view-as bar floats whole, Back to Carson reachable, the band under it.
    const g = await page({ width: 1440, height: 900 }, "", { who: "gc" });
    close.push(g.c);
    L = await layout(g.pg);
    if (!L.vab || !L.back) fe.push("viewing as: the view-as bar or Back to Carson is hidden under the map");
    else if (!L.head || L.head.t < L.vab.b || !L.layers || L.layers.t < L.vab.b) fe.push("viewing as: the band or Layers starts above the view-as bar's foot");
    done.push("view-as bar");
    // A storm day at 1280 x 720: no hail report counted that is hidden or under the list.
    const day = JSON.parse(readFileSync(join(dist, "map/manifest.json"), "utf8")).stormDay;
    const sd = await page({ width: 1280, height: 720 }, "#storms=" + day);
    close.push(sd.c);
    // The map opens at the company now (MAP-1), a few blocks wide; the city view is where the day's reports are counted.
    await sd.pg.evaluate(() => document.querySelector(".rt-map").rtEngine.map().jumpTo({ center: [-96.73, 43.545], zoom: 11.4 }));
    await sd.pg.waitForTimeout(800);
    const cnt = await sd.pg.evaluate(() => {
      const said = /(\d+) hail reports? shown as points/.exec(document.querySelector(".pg-sday")?.textContent ?? "");
      const map = document.querySelector(".rt-map").getBoundingClientRect();
      const panels = [".pg-maps > .pg-left", ".sv-main > .pg-head", ".rt-ui > .rt-rail", ".sv-hd .sv-search", ".sv-hd .sv-hdr-r"].map((q) => document.querySelector(q)).filter((e) => e && e.getClientRects().length).map((e) => e.getBoundingClientRect());
      const seen = [...document.querySelectorAll(".rt-map button.pg-rep")].filter((b) => /^Hail report/.test(b.getAttribute("aria-label") ?? "") && getComputedStyle(b).visibility !== "hidden").filter((b) => {
        const q = b.getBoundingClientRect(), x = (q.left + q.right) / 2, y = (q.top + q.bottom) / 2;
        return x >= map.left && x <= map.right && y >= map.top && y <= map.bottom && !panels.some((p) => x >= p.left && x <= p.right && y >= p.top && y <= p.bottom);
      }).length;
      return { said: said ? Number(said[1]) : null, seen };
    });
    // The sentence must be there (adversarial A4: a wording change passed vacuously).
    if (cnt.said === null) fe.push("storm day 1280: no \"hail reports shown as points\" sentence to check");
    else if (cnt.said > cnt.seen) fe.push(`storm day 1280: the status counts ${cnt.said} hail reports, ${cnt.seen} show in the open map`);
    done.push(`storm day counted ${cnt.said ?? "none"} of ${cnt.seen} seen`);
    // Viewing as Sales (Gabe) at 1280: every group placed, the view-as bar whole.
    const gb = await page({ width: 1280, height: 720 }, "", { who: "sales-gabe" });
    close.push(gb.c);
    L = await layout(gb.pg);
    placed(L, "Sales 1280");
    if (!L.vab || !L.back) fe.push("Sales 1280: the view-as bar or Back to Carson is hidden");
    done.push("Sales placed");
    // The list opened in a narrow window, with the key card open (adversarial A1: the key card climbed above the
    // window, under the header and Layers, and the mouse could not fold it).
    for (const [w, h, hash] of [[900, 600, ""], [900, 600, "#storms=" + day], [960, 600, "#storms=" + day], [900, 560, "#storms=" + day]]) {
      const n = await page({ width: w, height: h }, hash);
      close.push(n.c);
      const tag = `${w}x${h}${hash ? " storm day" : ""} list open`;
      await n.pg.click("#rt-lhandle-b");
      await n.pg.waitForTimeout(500);
      await n.pg.click("#rt-keyb");
      await n.pg.waitForTimeout(600);
      const a = await n.pg.evaluate(FILL_AUDIT);
      for (const o of a.overlaps) fe.push(`${tag}: ${o}`);
      if (!a.key || a.key.w < KEY_MIN_W) fe.push(`${tag}: the key card is ${a.key ? Math.round(a.key.w) : "not"} px wide`);
      if (!a.key || !a.layers || a.key.t < a.layers.b) fe.push(`${tag}: the open key card rises above Layers' foot (${a.key?.t} < ${a.layers?.b})`);
      if (!a.keybHit) fe.push(`${tag}: Map key is covered`);
      await n.pg.click("#rt-keyb", { timeout: 3000 }).catch(() => fe.push(`${tag}: the mouse cannot fold the key card`));
      await n.pg.waitForTimeout(400);
      if ((await layout(n.pg)).keyx !== "false") fe.push(`${tag}: Map key does not fold the key card`);
      await n.c.close();
    }
    done.push("narrow list open: key card whole and folds");
    // A property drawer (adversarial A2: at the right it piled the right-hand controls up and put the credit lines
    // under the list): it stands in the list's place, nothing overlaps, the credit lines are whole, and "Back to the
    // list" brings the list back.
    for (const [w, h, openIt] of [[1024, 768, true], [1200, 800, false]]) {
      const d = await page({ width: w, height: h });
      close.push(d.c);
      const tag = `${w}x${h} drawer`;
      if (openIt) {
        await d.pg.click("#rt-lhandle-b");
        await d.pg.waitForTimeout(500);
      }
      await d.pg.locator(".pg-left button", { hasText: "P-1032" }).first().click();
      await d.pg.waitForTimeout(1200);
      const a = await d.pg.evaluate(FILL_AUDIT);
      if (!a.drawer) fe.push(`${tag}: no property drawer`);
      else if (!a.side || Math.abs(a.drawer.l - (a.side.r + 18)) > 2) fe.push(`${tag}: the drawer is not in the list's place (${Math.round(a.drawer.l)})`);
      if (a.listShown || a.bandShown) fe.push(`${tag}: the list or the band shows beside the drawer`);
      for (const o of a.overlaps) fe.push(`${tag}: ${o}`);
      if (!a.key || a.key.w < KEY_MIN_W) fe.push(`${tag}: the key card is ${a.key ? Math.round(a.key.w) : "not"} px wide`);
      if (a.creditsBlocked.length || !a.creditsIn) fe.push(`${tag}: the credit lines are not whole (${a.creditsBlocked.join(" ")})`);
      await d.pg.locator(".kit-drawer button", { hasText: "Back to the list" }).first().click();
      await d.pg.waitForTimeout(700);
      const b = await d.pg.evaluate(FILL_AUDIT);
      if (b.drawer || !b.listShown) fe.push(`${tag}: Back to the list does not bring the list back`);
      await d.c.close();
    }
    done.push("drawer in the list's place");
  } catch (e) {
    fe.push("the filled-page check threw: " + String(e?.message ?? e).split("\n")[0]);
  } finally {
    for (const c of close) await c.close().catch(() => {});
  }
  for (const e of fe) errs.push("filled page: " + e);
  return done.join(", ");
}

// The opening view (Carson, 2026-11-30; constants.md MAP-1): the map opens around the device's location, else the
// company's own building, at zoom 15, and never waits on the browser. Every context is guarded (no outside request).
// A: a desktop with a location. B: a phone (touch, MT5) with one, whose credits and tools are checked. C: location
// refused. D: a location far outside the stored area. E: a link to a pin. F: the artifact's iframe, which bars it.
async function openViewCheck(errs) {
  const oe = [], ctxs = [], done = [];
  const jobs = JSON.parse(readFileSync(join(dist, "map/jobs.json"), "utf8")).jobs;
  const co = jobs.find((j) => j.id === "P-1001")?.at;
  const other = jobs.find((j) => j.id !== "P-1001")?.at;
  if (!co || !other) {
    errs.push("open view: the packed jobs do not hold P-1001 and a second job");
    return "no jobs";
  }
  const device = [co[0] + 0.02, co[1] + 0.01]; // about 2 km from the company, inside the stored area
  const minneapolis = [-93.265, 44.978];
  const metres = (a, b) => Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * 111320;
  const shots = arg("shots", "");
  const read = (page) =>
    page.evaluate(() => {
      const m = document.querySelector(".rt-map").rtEngine.map(), c = m.getCenter(), me = document.querySelector(".pg-me"), r = me?.getBoundingClientRect();
      return { at: [c.lng, c.lat], zoom: m.getZoom(), dot: !!r && r.width > 0 && r.height > 0, off: document.querySelectorAll(".pg-meoff").length };
    });
  // Polls until the view is at `want` (within 30 m, zoom 15 +-0.05); the move to a device is a 300 ms ease.
  const arrive = async (page, want, tag, dot) => {
    let v = null;
    for (let i = 0; i < 40; i++) {
      v = await read(page);
      if (metres(v.at, want) <= 30 && Math.abs(v.zoom - 15) <= 0.05 && v.dot === dot) break;
      await page.waitForTimeout(150);
    }
    if (metres(v.at, want) > 30 || Math.abs(v.zoom - 15) > 0.05) oe.push(`${tag}: the map is ${Math.round(metres(v.at, want))} m from where it should open, at zoom ${v.zoom.toFixed(2)}`);
    if (v.dot !== dot) oe.push(`${tag}: the position mark is ${v.dot ? "shown" : "not shown"}`);
    if (v.off) oe.push(`${tag}: the "Location is off" line shows`);
    return v;
  };
  const start = async (tag, viewport, touch, ctxOpts, hash = "") => {
    const c = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch, ...ctxOpts });
    ctxs.push(c);
    await guard(c);
    if (ctxOpts.permissions === undefined) await c.clearPermissions();
    const t = Date.now();
    const page = await open(c, base + "Maps.dc.html" + hash, oe);
    if (Date.now() - t > 15000) oe.push(`${tag}: the map took ${Date.now() - t} ms to open`);
    return { c, page };
  };
  try {
    const grant = (at) => ({ geolocation: { longitude: at[0], latitude: at[1] }, permissions: ["geolocation"] });
    // A: desktop, location allowed.
    const a = await start("A desktop with a location", VIEWPORTS[0], false, grant(device));
    await arrive(a.page, device, "A desktop with a location", true);
    if (shots) await a.page.screenshot({ path: join(shots, "open-allowed-1440.png") });
    done.push("A");
    // B: phone, location allowed; credits and tools still whole.
    const b = await start("B phone with a location", { width: 390, height: 844 }, true, grant(device));
    await arrive(b.page, device, "B phone with a location", true);
    await b.page.evaluate(() => document.querySelector(".pg-mapwrap").scrollIntoView({ block: "center" }));
    await b.page.waitForTimeout(300);
    const cr = await b.page.evaluate(creditsClear);
    if (!cr.lines || cr.covered || cr.outside || !cr.full) oe.push(`B phone with a location: the credit lines or Full credits are covered (${JSON.stringify(cr)})`);
    for (const e of (await b.page.evaluate(toolbarButtons)).problems) oe.push(`B phone with a location: ${e}`);
    if (shots) await b.page.screenshot({ path: join(shots, "open-allowed-390.png") });
    done.push("B");
    // C: location refused: the company, no message, Locate me still asks first and then says it is off.
    const c = await start("C location refused", { width: 1440, height: 900 }, false, {});
    await arrive(c.page, co, "C location refused", false);
    if (shots) await c.page.screenshot({ path: join(shots, "open-denied-1440.png") });
    const loc = c.page.locator('#kit-map .kit-mseg[data-rt="locate"]');
    await loc.click();
    await c.page.waitForSelector("#pg-locate", { timeout: 5000 }).catch(() => oe.push("C location refused: Locate me did not open its dialog"));
    await c.page.click('#pg-locate button:has-text("Continue")').catch(() => oe.push("C location refused: no Continue in the Locate me dialog"));
    await c.page.waitForSelector(".pg-meoff", { timeout: 5000 }).catch(() => oe.push("C location refused: Locate me did not say location is off after Continue"));
    done.push("C");
    // C2: the phone with location refused.
    const c2 = await start("C2 phone, location refused", { width: 390, height: 844 }, true, {});
    await arrive(c2.page, co, "C2 phone, location refused", false);
    if (shots) await c2.page.screenshot({ path: join(shots, "open-denied-390.png") });
    // D: a position far outside the stored area counts as unavailable.
    const d = await start("D location far away", VIEWPORTS[0], false, grant(minneapolis));
    await d.page.waitForTimeout(1200);
    await arrive(d.page, co, "D location far away", false);
    done.push("D");
    // E: a link to a pin keeps its pin, location or not.
    const hash = "#property=" + jobs.find((j) => j.at === other).id;
    const e = await start("E link to a pin", { width: 1440, height: 900 }, false, grant(device), hash);
    await e.page.waitForTimeout(1200);
    await arrive(e.page, other, "E link to a pin", false);
    done.push("E");
    // F: the artifact's iframe (no allow="geolocation"), from another origin, with a location granted to the browser.
    const f = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...grant(device) });
    ctxs.push(f);
    await f.route("**/*", (r) => {
      const u = r.request().url();
      if (/^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(u) || /^(data|blob):/.test(u)) return r.continue();
      outside.push(u);
      return r.abort();
    });
    const fp = await f.newPage();
    fp.on("pageerror", (x) => oe.push("F iframe: " + x.message));
    fp.on("console", (m) => {
      if (m.type() === "error") oe.push("F iframe: console error: " + m.text().slice(0, 160));
    });
    await fp.goto(base + "map-credits.html");
    await fp.evaluate((src) => {
      const i = document.createElement("iframe");
      i.src = src;
      i.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0";
      document.body.appendChild(i);
    }, base.replace("127.0.0.1", "localhost") + "Maps.dc.html");
    const t0 = Date.now();
    const fr = await (async () => {
      for (let i = 0; i < 80; i++) {
        const x = fp.frames().find((q) => /localhost/.test(q.url()));
        if (x) return x;
        await fp.waitForTimeout(100);
      }
      return null;
    })();
    if (!fr) oe.push("F iframe: the frame did not load");
    else {
      await fr.waitForSelector(LIVE, { timeout: 20000 }).catch(() => oe.push("F iframe: the live map did not start within 20 s"));
      const st = await fr.evaluate(() => document.documentElement.getAttribute("data-rt-map")).catch(() => null);
      if (st !== "ready") oe.push(`F iframe: the live map is ${st}, not ready`);
      if (Date.now() - t0 > 15000) oe.push(`F iframe: the map took ${Date.now() - t0} ms to open`);
      await fp.waitForTimeout(1200);
      const v = await fr.evaluate(() => {
        const m = document.querySelector(".rt-map").rtEngine.map(), c = m.getCenter();
        return { at: [c.lng, c.lat], zoom: m.getZoom(), off: document.querySelectorAll(".pg-meoff").length, dot: !!document.querySelector(".pg-me") };
      });
      if (metres(v.at, co) > 30 || Math.abs(v.zoom - 15) > 0.05 || v.off || v.dot) oe.push(`F iframe: not at the company at zoom 15 with no dot and no off line (${JSON.stringify(v)})`);
    }
    done.push("F");
  } catch (x) {
    oe.push("open view check failed: " + String((x && x.message) || x).split("\n")[0]);
  } finally {
    for (const c of ctxs) await c.close().catch(() => {});
  }
  for (const e of oe) errs.push("open view: " + e);
  return done.join("") || "none";
}

// The phone (MT5): opens the Maps board on a touch screen at 390 x 844 and checks the map toolbar, a measured area, a
// lasso (a one-finger drag pans and draws nothing; tapped corners count), a building's card, the Filters sheet over a
// tool's chip, the aerial photo with a chip and in pin mode, the storm day's taller credit lines and its report marks
// beside the chip (marksWhole), the grid at 360 x 780 and turned sideways at 844 x 390; every button in the map's layer
// whole, at least 44 x 44 and inside the box (toolbarButtons), and the credit lines uncovered with Full credits a link
// in each state. Returns a summary for the log. Problems go into errs; a step
// that throws is recorded as one, and every context is closed.
async function phoneCheck(errs) {
  const pe = [], ctxs = [], done = [];
  const phonePage = async (viewport, hash = "") => {
    const tc = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    ctxs.push(tc);
    await guard(tc);
    const page = await open(tc, base + "Maps.dc.html" + hash, pe);
    await page.evaluate(() => document.querySelector(".pg-mapwrap").scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    return { tc, page };
  };
  const credits = async (page, when) => {
    const c = await page.evaluate(creditsClear);
    if (!c.lines || c.covered || c.outside) pe.push(`${when}: the credit lines are covered or outside the map box (${JSON.stringify(c)})`);
    if (!c.full) pe.push(`${when}: Full credits is covered`);
    return c;
  };
  // Every button in the map's layer (toolbarButtons): none cut, the open grid whole, and each one measured inside the
  // map box and at least 44 x 44 (P3). Returns the measured buttons.
  const toolbar = async (page, when) => {
    const t = await page.evaluate(toolbarButtons);
    for (const e of t.problems) pe.push(`${when}: ${e}`);
    return t.buttons;
  };
  const both = async (page, when) => {
    await credits(page, when);
    await toolbar(page, when);
    done.push(when);
  };
  const full = (page) => page.evaluate(() => !!document.querySelector(".pg-maps.is-full"));
  const jump = (page, center, zoom) => page.evaluate(([c, z]) => document.querySelector(".rt-map").rtEngine.map().jumpTo({ center: c, zoom: z }), [center, zoom]);
  // The map left free between the band and the stack, right of the Tools button.
  const free = (page) =>
    page.evaluate(() => {
      const R = (s) => {
        const e = document.querySelector(s);
        if (!e || getComputedStyle(e).display === "none") return null;
        const q = e.getBoundingClientRect();
        return q.width && q.height ? q : null;
      };
      const m = R(".rt-map"), t = R(".rt-toolsbtn");
      const tops = [".rt-toolsbtn", ".rt-ui > .rt-side", ".rt-ui > .rt-rail", ".rt-ui > .rt-right", ".rt-ui > .rt-cap", ".rt-map .maplibregl-ctrl-attrib"].map(R).filter(Boolean).map((q) => q.top);
      return { l: (t ? t.right : m.left) + 10, r: m.right - 10, t: m.top + 8, b: Math.min(...tops) - 8 };
    });
  const tapAt = async (page, f, fx, fy) => {
    await page.touchscreen.tap(f.l + (f.r - f.l) * fx, f.t + (f.b - f.t) * fy);
    await page.waitForTimeout(450);
  };
  const tools = async (page, label) => {
    if ((await page.locator(".rt-toolsbtn").getAttribute("aria-expanded")) !== "true") {
      await page.locator(".rt-toolsbtn").tap();
      await page.waitForTimeout(400);
    }
    await page.locator(`.rt-tools button[aria-label="${label}"]`).tap();
    await page.waitForTimeout(700);
  };
  const chipBtn = (page, text) => page.locator(`.rt-side .rt-panel:not([id]) .kit-row button:has-text("${text}")`).first();
  const centre = (page) => page.evaluate(() => document.querySelector(".rt-map").rtEngine.map().getCenter().toArray());
  let reading = "", lasso = "", stormDay = "", marks = "";
  try {
    stormDay = JSON.parse(readFileSync(join(dist, "map/manifest.json"), "utf8")).stormDay;
    const { page } = await phonePage(VIEWPORTS[1]);
    const shown = await toolbar(page, "idle");
    if (shown.length !== 1 || shown[0].name !== "Map tools") pe.push(`idle: the map toolbar shows ${JSON.stringify(shown.map((b) => b.name))}, not the Tools button`);
    await credits(page, "idle");
    await page.locator(".rt-toolsbtn").tap();
    await page.waitForTimeout(400);
    const grid = await toolbar(page, "the tool grid");
    if (grid.length < 9) pe.push(`the tool grid shows ${grid.length - 1} buttons`);
    await credits(page, "the tool grid open");
    await page.locator('.rt-tools button[aria-label="Measure area"]').tap();
    await page.waitForTimeout(500);
    if ((await page.locator(".rt-toolsbtn").getAttribute("aria-expanded")) !== "false") pe.push("choosing Measure area did not close the tool grid");
    // The 320 px box has no room to draw beside the chip: choosing a tool enters the pinned full screen.
    if (!(await full(page))) pe.push("choosing Measure area did not enter full screen");
    await jump(page, [-96.735, 43.535], 15.5);
    await page.waitForTimeout(800);
    // Three corners in the map left free between the band and the stack, right of the Tools button.
    let f = await free(page);
    for (const [fx, fy] of [[0.15, 0.15], [0.85, 0.25], [0.55, 0.9]]) await tapAt(page, f, fx, fy);
    reading = await page.evaluate(() => [...(document.querySelector(".rt-side .rt-read")?.querySelectorAll("dt, dd") ?? [])].map((e) => e.textContent).join(" "));
    if (!/^Area [\d,.]+ (sq ft|acres?)$/.test(reading)) pe.push(`three tapped corners show no area reading ("${reading}")`);
    await both(page, "the chip open");
    // Cancel drops the shape, then the tool, and full screen is left with it.
    await chipBtn(page, "Cancel").tap();
    await page.waitForTimeout(300);
    await chipBtn(page, "Cancel").tap();
    await page.waitForTimeout(600);
    if (await full(page)) pe.push("Cancel back to Select did not leave the full screen the tool entered");

    // The lasso on a finger (P10): a one-finger drag pans the map and draws nothing; tapped corners and Finish count.
    await tools(page, "Lasso select");
    await jump(page, [-96.735, 43.535], 15);
    await page.waitForTimeout(800);
    f = await free(page);
    const c0 = await centre(page);
    const cdp = await page.context().newCDPSession(page);
    const x0 = f.l + (f.r - f.l) * 0.7, y0 = f.t + (f.b - f.t) * 0.5;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] });
    for (let i = 1; i <= 16; i++) {
      const a = (i / 16) * 2 * Math.PI;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 - 60 + 60 * Math.cos(a), y: y0 + 60 * Math.sin(a) }] });
      await page.waitForTimeout(16);
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(700);
    const c1 = await centre(page);
    const drawn = await page.evaluate(() => {
      const m = document.querySelector(".rt-map").rtEngine.map();
      const undo = [...document.querySelectorAll(".rt-side .rt-panel:not([id]) .kit-row button")].find((b) => b.textContent === "Undo corner");
      return { count: !!document.querySelector(".rt-panel .rt-count"), corners: undo ? !undo.disabled : null, features: m.queryRenderedFeatures().filter((q) => /^td-|^rt-lasso/.test(q.layer.id)).length };
    });
    if (Math.hypot(c1[0] - c0[0], c1[1] - c0[1]) < 1e-5) pe.push("a one-finger drag with the lasso did not pan the map");
    if (drawn.count || drawn.corners !== false || drawn.features) pe.push(`a one-finger drag with the lasso drew something (${JSON.stringify(drawn)})`);
    f = await free(page);
    for (const [fx, fy] of [[0.1, 0.1], [0.9, 0.1], [0.85, 0.9], [0.15, 0.9]]) await tapAt(page, f, fx, fy);
    await chipBtn(page, "Finish").tap();
    await page.waitForTimeout(600);
    lasso = await page.evaluate(() => document.querySelector(".rt-panel .rt-count")?.textContent ?? "");
    if (!/^[\d,]+ residential buildings? selected$/.test(lasso)) pe.push(`four tapped lasso corners show no count ("${lasso}")`);
    await both(page, "the lasso's count");
    await chipBtn(page, "Cancel").tap();
    await page.waitForTimeout(300);
    await chipBtn(page, "Cancel").tap();
    await page.waitForTimeout(600);

    // A Select tap on a building opens its card (in full screen), clear of the credit lines.
    await jump(page, [-96.7868, 43.5404], 16.5);
    await page.waitForTimeout(900);
    f = await free(page);
    const b = await page.evaluate((f) => {
      const host = document.querySelector(".rt-map"), m = host.rtEngine.map(), r = host.getBoundingClientRect(), mid = { x: (f.l + f.r) / 2, y: (f.t + f.b) / 2 };
      let best = null;
      for (const q of m.queryRenderedFeatures({ layers: ["rt-index-dots"] })) {
        const p = m.project(q.geometry.coordinates), x = r.left + p.x, y = r.top + p.y;
        if (x < f.l || x > f.r || y < f.t || y > f.b) continue;
        const d = Math.hypot(x - mid.x, y - mid.y);
        if (!best || d < best.d) best = { d, x, y };
      }
      return best;
    }, f);
    if (!b) pe.push("no building dot in the free map to tap");
    else {
      await page.touchscreen.tap(b.x, b.y);
      await page.waitForTimeout(1300);
      if (!(await page.evaluate(() => !!document.querySelector(".rt-ui .rt-card")))) pe.push("a tap on a building did not open its card");
      await both(page, "a building's card");
      await page.locator(".rt-card .sh-x").tap();
      await page.waitForTimeout(600);
      if (await full(page)) pe.push("closing the card did not leave the full screen it entered");
    }

    // The Filters sheet over a tool's chip: one sheet, the chip hidden under it.
    await tools(page, "Measure distance");
    await tools(page, "Filters");
    const sheet = await page.evaluate(() => ({ filters: !!document.querySelector("#rt-panel-filters")?.getClientRects().length, chip: !!document.querySelector(".rt-side > .rt-panel:not([id])")?.getClientRects().length }));
    if (!sheet.filters || sheet.chip) pe.push(`the Filters sheet over a tool's chip shows ${JSON.stringify(sheet)}`);
    await both(page, "the Filters sheet over a chip");
    await tools(page, "Filters");
    await chipBtn(page, "Cancel").tap();
    await page.waitForTimeout(600);

    // The aerial photo with a tool's chip: its caption inside the box, clear of the Tools button and the credit lines.
    await page.locator('.kit-mtools button:has-text("Aerial photo")').tap();
    await page.waitForTimeout(400);
    await jump(page, [-96.79, 43.54], 16);
    await page.waitForTimeout(900);
    await tools(page, "Measure distance");
    const cap = await page.evaluate(() => {
      const c = document.querySelector("#kit-map .kit-mcap"), k = document.querySelector("#kit-map").getBoundingClientRect(), t = document.querySelector(".rt-toolsbtn").getBoundingClientRect();
      const r = c && c.getClientRects().length ? c.getBoundingClientRect() : null;
      return r ? { inside: r.left >= k.left - 0.5 && r.right <= k.right + 0.5 && r.top >= k.top - 0.5 && r.bottom <= k.bottom + 0.5, tools: Math.min(r.right, t.right) - Math.max(r.left, t.left) > 0.5 && Math.min(r.bottom, t.bottom) - Math.max(r.top, t.top) > 0.5 } : null;
    });
    if (!cap || !cap.inside || cap.tools) pe.push(`the aerial caption with a chip: ${JSON.stringify(cap)}`);
    await both(page, "aerial photo with a chip");
    await chipBtn(page, "Cancel").tap();
    await page.waitForTimeout(600);

    // Pin mode (with the aerial photo on): no tool control under the pin overlay; the pin bar and the caption clear of
    // the credit lines (creditsClear) and of each other.
    await page.evaluate(() => document.querySelector(".pg-mapwrap").scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    await page.locator("#pg-newlead").tap();
    await page.waitForTimeout(800);
    await page.evaluate(() => document.querySelector(".pg-mapwrap").scrollIntoView({ block: "center" }));
    await page.waitForTimeout(300);
    const pin = await page.evaluate(() => {
      const bar = document.querySelector(".pg-pinbar")?.getBoundingClientRect(), c = document.querySelector("#kit-map .kit-mcap");
      const cr = c && c.getClientRects().length ? c.getBoundingClientRect() : null;
      return {
        tools: [...document.querySelectorAll(".rt-ui .rt-toolsbtn, .rt-ui .rt-side")].some((e) => e.getBoundingClientRect().height > 0),
        capBar: !!bar && !!cr && Math.min(bar.right, cr.right) - Math.max(bar.left, cr.left) > 0.5 && Math.min(bar.bottom, cr.bottom) - Math.max(bar.top, cr.top) > 0.5,
      };
    });
    if (pin.tools) pe.push("pin mode: a tool control still shows under the pin overlay");
    if (pin.capBar) pe.push("pin mode: the aerial caption meets the pin bar");
    await credits(page, "pin mode");
    done.push("pin mode");

    // The storm day: its taller credit lines with the grid open, and with a chip.
    const { page: sp } = await phonePage(VIEWPORTS[1], "#storms=" + stormDay);
    await sp.locator(".rt-toolsbtn").tap();
    await sp.waitForTimeout(400);
    if ((await toolbar(sp, "the storm day's grid")).length < 9) pe.push("the storm day's tool grid does not show whole");
    await credits(sp, "the storm day's grid");
    await sp.locator('.rt-tools button[aria-label="Measure area"]').tap();
    await sp.waitForTimeout(700);
    await both(sp, "the storm day's chip");
    // Its report marks with the chip open (MT5's checks): the report with the most room round it, zoomed so no other
    // mark is near, put 8 px above the chip; it shows whole, out from under the chip's edge, and so does every mark
    // that shows, while every other is out of the tab order.
    const near = await sp.evaluate(async () => {
      const s = await (await fetch("./map/storms.json")).json(), items = s.reports.items;
      const m = document.querySelector(".rt-map").rtEngine.map(), k = Math.PI / 180;
      const metres = (a, b) => Math.hypot((a.lon - b.lon) * Math.cos(a.lat * k), a.lat - b.lat) * 111320;
      let best = null;
      for (const a of items) {
        const d = Math.min(...items.filter((b) => b !== a).map((b) => metres(a, b)), 5000);
        if (!best || d > best.d) best = { a, d };
      }
      const z = Math.min(m.getMaxZoom(), Math.log2((156543.03 * Math.cos(best.a.lat * k) * 120) / best.d));
      m.jumpTo({ center: [best.a.lon, best.a.lat], zoom: Math.max(m.getZoom(), z) });
      return best.a.id;
    });
    await sp.waitForTimeout(700);
    await sp.evaluate(async (id) => {
      const s = await (await fetch("./map/storms.json")).json(), r = s.reports.items.find((x) => x.id === id);
      const host = document.querySelector(".rt-map"), m = host.rtEngine.map(), h = host.getBoundingClientRect(), c = document.querySelector(".rt-ui > .rt-side").getBoundingClientRect();
      const q = m.project([r.lon, r.lat]);
      m.panBy([q.x - ((c.left + c.right) / 2 - h.left), q.y - (c.top - 8 - h.top)], { duration: 0 });
    }, near);
    await sp.waitForTimeout(700);
    const mk = await sp.evaluate(marksWhole, near);
    for (const e of mk.problems) pe.push(`the storm day's report marks: ${e}`);
    if (!mk.shown) pe.push("the storm day's report marks: none shows in the box");
    marks = `${mk.shown} report marks whole, ${mk.hidden} hidden`;
    await both(sp, "the storm day's marks beside the chip");

    // 360 x 780: the narrowest grid cells.
    const { page: np } = await phonePage({ width: 360, height: 780 });
    await np.locator(".rt-toolsbtn").tap();
    await np.waitForTimeout(400);
    const g360 = await toolbar(np, "360 x 780, the tool grid");
    if (g360.length < 9) pe.push(`360 x 780: the tool grid shows ${g360.length - 1} buttons`);
    await credits(np, "360 x 780, the tool grid");
    done.push("360 px grid");

    // Turned sideways: a touch screen 390 px tall keeps the phone's layout (PHONE in draft/live-maps.ts), so the rail
    // never runs past the box over the credit lines.
    const lc = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
    ctxs.push(lc);
    await guard(lc);
    const side = await open(lc, base + "Maps.dc.html", pe);
    await side.evaluate(() => document.querySelector("#kit-map").scrollIntoView({ block: "end" }));
    await side.waitForTimeout(300);
    if (!(await side.evaluate(() => getComputedStyle(document.querySelector(".rt-toolsbtn")).display !== "none"))) pe.push("844 x 390: no Tools button (the rail shows)");
    await both(side, "844 x 390, idle");
    await side.locator(".rt-toolsbtn").tap();
    await side.waitForTimeout(400);
    await both(side, "844 x 390, the tool grid open");
  } catch (e) {
    pe.push(`the phone check stopped: ${String(e && e.message).split("\n")[0]}`);
  } finally {
    for (const c of ctxs) await c.close().catch(() => {});
  }
  for (const e of pe) errs.push(`phone: ${e}`);
  return pe.length
    ? `${pe.length} problems`
    : `toolbar inside the box at 44 px and up, none cut, full screen for a tool, ${reading}, a finger's lasso drag pans and draws nothing, tapped lasso "${lasso}", the storm day's chip with ${marks}, credits clear in ${done.length} states (${done.join("; ")})`;
}

// The Storms tab's storm tools (spec §5.4 S1, S2, S4; 2026-11-29), with more than one packed day: every packed day
// has its row; "Pick a date…" opens a modal calendar that takes the focus, marks only the stored days as buttons, closes
// on Esc with the focus back, and puts a second day on the map in place of the first; "Storm days on the map (pick
// several)" puts both on, every report mark is labelled with its storm day, the radar labels each band with its day of
// origin, and the address names both and opens both again; a day with no stored radar grid (its file refused in this
// check) reads "no radar estimate stored" in its row and "No radar estimate for {day}." in the box, the Storm key and a
// building's card; "Only near the chosen storm days" lowers the dots counted in view, and its count follows the
// distance; on a desktop window (1440 x 900 and 1280 x 640) the tallest stored month with a message line shows whole;
// turned sideways the calendar is a sheet over a dimmed page; on a touch screen at 390 x 844 and 360 x 780 it is a
// bottom sheet inside the window with 44 px days and close, a tap puts a day on, and the credit lines stay clear. A pack
// that cannot exercise these steps (fewer than two usable days, no third day for the no-grid check) fails the run.
// Returns a summary for the log.
async function stormToolsCheck(errs) {
  const man = JSON.parse(readFileSync(join(dist, "map/manifest.json"), "utf8"));
  const list = Array.isArray(man.stormDays) ? man.stormDays : [];
  const se = [], ctxs = [], seen = [];
  const def = man.stormDay;
  const reported = (d) => d.counts && d.counts.hail + d.counts.wind + d.counts.tornado > 0;
  const second = (list.find((d) => !d.default && reported(d) && d.radar) || {}).date;
  // S1, S2 and S4 are on the page whenever the map packs are: a pack that cannot exercise them fails, never passes
  // unchecked (a draft:pack whose other days all failed lists them with no files).
  const stop = (why) => {
    errs.push(`storm tools: ${why}; S1, S2 and S4 were not checked`);
    return "1 problem";
  };
  if (list.length < 2) return stop(`the pack lists ${list.length} storm day${list.length === 1 ? "" : "s"} (run npm run draft:pack)`);
  const noFile = list.filter((d) => !d.storms).map((d) => d.date);
  if (!second) return stop(`no packed day besides ${def} holds storm reports and a radar grid (${noFile.length ? `${noFile.join(", ")} ${noFile.length === 1 ? "has" : "have"} no storms file` : "every storms file was written"})`);
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const shortDay = (d) => `${MON[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8))}`;
  const ctxFor = async (viewport, touch = false) => {
    const c = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
    ctxs.push(c);
    await guard(c);
    return c;
  };
  const facts = (page) =>
    page.evaluate(() => ({
      hash: location.hash,
      on: [...document.querySelectorAll("#pg-storms .pg-day[aria-pressed=true]")].map((b) => b.id.replace(/^pg-day-/, "")),
      rows: [...document.querySelectorAll("#pg-storms .pg-day")].map((b) => b.id.replace(/^pg-day-/, "")),
      multi: document.querySelector("#rt-multi")?.getAttribute("aria-checked") ?? null,
      box: document.querySelector(".pg-dayon")?.innerText ?? "",
      stat: document.querySelector(".pg-sday")?.innerText ?? "",
      marks: [...document.querySelectorAll(".rt-map button.pg-rep")].map((b) => ({ day: b.dataset.day ?? "", label: b.getAttribute("aria-label") })),
      near: document.querySelector(".rt-s4 .rt-nearl")?.innerText ?? "",
      status: document.querySelector("#kit-map-st")?.textContent ?? "",
    }));
  const settle = async (page, ms = 600) => {
    await page.waitForTimeout(ms);
    await page.evaluate(() => new Promise((ok) => {
      const m = document.querySelector(".rt-map")?.rtEngine?.map();
      if (!m || (m.loaded() && m.areTilesLoaded())) return setTimeout(ok, 50);
      m.once("idle", () => ok());
      setTimeout(ok, 6000);
    }));
  };
  // The calendar's month shown, stepped with its arrows until it shows `month` (YYYY-MM).
  const toMonth = async (page, month, tap = false) => {
    const title = (m) => ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][Number(m.slice(5, 7)) - 1] + " " + m.slice(0, 4);
    for (let i = 0; i < 30; i++) {
      const now = await page.evaluate(() => document.querySelector("#rt-calm")?.textContent ?? "");
      if (now === title(month)) return true;
      const later = now && new Date(now + " 1") < new Date(title(month) + " 1");
      const btn = page.locator(`#rt-cal .rt-calnav > button:${later ? "last-child" : "first-child"}`);
      if (!(await btn.count())) return false;
      if (tap) await btn.tap();
      else await btn.click();
      await page.waitForTimeout(150);
    }
    return false;
  };
  try {
    // ---- 1440 x 900 ----
    const ctx = await ctxFor(VIEWPORTS[0]);
    const page = await open(ctx, base + "Maps.dc.html#storms=" + def, se);
    await settle(page);
    let f = await facts(page);
    const missingRows = list.map((d) => d.date).filter((d) => !f.rows.includes(d));
    if (missingRows.length) se.push(`no row for the packed days ${missingRows.join(", ")}`);
    if (JSON.stringify(f.on) !== JSON.stringify([def])) se.push(`#storms=${def} put ${JSON.stringify(f.on)} on the map`);
    // The picker sits right after the tiles, at the top of the list, in view as the tab opens; the Period note under
    // the Period tiles.
    const placed = await page.evaluate(() => {
      const b = document.querySelector("#rt-cal-b"), tab = document.querySelector("#pg-storms");
      const sets = tab ? [...tab.querySelectorAll(":scope > .pg-tset")] : [];
      const pick = document.querySelector(".rt-s1"), per = document.querySelector(".rt-s1p");
      const sc = b && b.closest(".pg-left");
      const r = b ? b.getBoundingClientRect() : null, v = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      return {
        afterTiles: !!pick && pick.previousElementSibling === sets[sets.length - 1],
        perAfterPeriod: !per || !per.textContent || per.previousElementSibling === tab.querySelector(':scope > .pg-tset[aria-labelledby="pg-per-h"]'),
        inView: !!r && r.top >= Math.max(0, v.top) && r.bottom <= Math.min(innerHeight, v.bottom),
      };
    });
    if (!placed.afterTiles || !placed.perAfterPeriod || !placed.inView) se.push(`the picker's place: ${JSON.stringify(placed)}`);
    // S1: the calendar.
    await page.click("#rt-cal-b");
    await page.waitForTimeout(300);
    const cal = await page.evaluate(() => {
      const d = document.querySelector("#rt-cal");
      return d ? { modal: d.getAttribute("role") === "dialog" && d.getAttribute("aria-modal") === "true", focus: d.contains(document.activeElement), title: document.querySelector("#rt-calm")?.textContent, days: [...d.querySelectorAll("td button.rt-cald")].map((b) => b.getAttribute("aria-label")), cells: d.querySelectorAll("td").length } : null;
    });
    if (!cal) se.push("Pick a date… opened no calendar");
    else {
      const month = def.slice(0, 7), want = list.filter((d) => d.date.startsWith(month)).length;
      if (!cal.modal || !cal.focus) se.push("the calendar is not a modal dialog holding the focus");
      if (cal.days.length !== want) se.push(`the calendar's ${cal.title} offers ${cal.days.length} days, ${want} are stored`);
      await page.keyboard.press("Escape");
      await page.waitForTimeout(250);
      const back = await page.evaluate(() => ({ open: !!document.querySelector("#rt-cal"), at: document.activeElement?.id }));
      if (back.open || back.at !== "rt-cal-b") se.push(`Esc left the calendar ${back.open ? "open" : "closed"} with the focus on ${back.at}`);
      // Enter on the day the calendar focuses (the day on the map) keeps it there and closes the calendar.
      await page.click("#rt-cal-b");
      await page.waitForTimeout(250);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(300);
      const kept = await facts(page);
      if (JSON.stringify(kept.on) !== JSON.stringify([def]) || (await page.evaluate(() => !!document.querySelector("#rt-cal")))) se.push(`Enter in the calendar left ${JSON.stringify(kept.on)} on the map`);
      // One day by default: a second day picked in the calendar takes the first one's place.
      await page.click("#rt-cal-b");
      await page.waitForTimeout(250);
      if (!(await toMonth(page, second.slice(0, 7)))) se.push(`the calendar's arrows did not reach ${second.slice(0, 7)}`);
      await page.click(`#rt-cal td button.rt-cald:text-is("${Number(second.slice(8))}")`);
      await settle(page);
      f = await facts(page);
      if (JSON.stringify(f.on) !== JSON.stringify([second]) || f.hash !== "#storms=" + second) se.push(`a pick in the calendar left ${JSON.stringify(f.on)} on the map, address ${f.hash}`);
      seen.push("calendar");
    }
    // S2: several days, by opt-in.
    await page.click("#rt-multi");
    await page.click("#pg-day-" + def);
    await settle(page, 900);
    f = await facts(page);
    if (JSON.stringify([...f.on].sort()) !== JSON.stringify([def, second].sort())) se.push(`several days: ${JSON.stringify(f.on)} on the map`);
    if (f.hash !== `#storms=${second},${def}`) se.push(`several days: the address reads ${f.hash}`);
    const tags = new Set([def, second].map((d) => shortDay(d) + (def.slice(0, 4) !== second.slice(0, 4) ? ", " + d.slice(0, 4) : "")));
    const unlabelled = f.marks.filter((m) => !m.day || !/storm day /.test(m.label));
    if (!f.marks.length || unlabelled.length) se.push(`several days: ${unlabelled.length} of ${f.marks.length} report marks carry no storm day`);
    const markDays = [...new Set(f.marks.map((m) => m.day))];
    if (markDays.some((t) => ![...tags].some((x) => t.startsWith(x)))) se.push(`several days: marks labelled ${markDays.join(", ")}`);
    // The merged radar: each band drawn carries the day (or days) its value came from.
    await page.evaluate(() => document.querySelector(".rt-map").rtEngine.map().jumpTo({ center: [-96.75, 43.55], zoom: 12.6 }));
    await settle(page, 800);
    const radar = await page.evaluate(() => {
      const m = document.querySelector(".rt-map").rtEngine.map();
      const bands = m.queryRenderedFeatures({ layers: ["rt-radar-0", "rt-radar-1", "rt-radar-2"] });
      const labels = m.queryRenderedFeatures({ layers: ["rt-radar-days"] });
      return { bands: bands.length, untagged: bands.filter((b) => !b.properties.dayTag).length, labels: [...new Set(labels.map((l) => l.properties.dayTag))] };
    });
    if (!radar.bands || radar.untagged) se.push(`several days: ${radar.untagged} of ${radar.bands} radar bands carry no day of origin`);
    if (!radar.labels.length || radar.labels.some((t) => !t.split(" and ").every((x) => [...tags].includes(x)))) se.push(`several days: radar day labels ${JSON.stringify(radar.labels)}`);
    f = await facts(page);
    if (!f.box.includes("On the map: ") || !/ and /.test(f.box.split("\n")[0])) se.push(`several days: the box heading reads "${f.box.split("\n")[0]}"`);
    // The address opens both days again, in a new document (a goto to the same address with another fragment would only
    // follow the fragment, so the page goes away first; the marker proves it did).
    await page.evaluate(() => (window.__rtSame = true));
    await page.goto("about:blank");
    await page.goto(base + "Maps.dc.html" + f.hash);
    await page.waitForSelector(LIVE, { timeout: 20000 }).catch(() => {});
    await settle(page);
    const again = await facts(page);
    if (await page.evaluate(() => window.__rtSame === true)) se.push("the address check did not load the page again");
    if (JSON.stringify([...again.on].sort()) !== JSON.stringify([def, second].sort()) || again.multi !== "true") se.push(`the address ${f.hash} opened ${JSON.stringify(again.on)}, several days ${again.multi}`);
    // A link followed while the page is open (the bell, Settings, a lead's "Show this storm day"): its days replace the
    // set, and a day the draft does not hold opens the default day with its line.
    const follow = async (hash) => {
      await page.evaluate((h) => (location.hash = h), hash);
      await settle(page, 700);
      return { ...(await facts(page)), msg: await page.evaluate(() => document.querySelector("#pg-storms > p[role=status]")?.textContent ?? "") };
    };
    let fl = await follow("#storms=" + second);
    if (JSON.stringify(fl.on) !== JSON.stringify([second]) || fl.hash !== "#storms=" + second) se.push(`a link to one day with several on left ${JSON.stringify(fl.on)} on the map, address ${fl.hash}`);
    fl = await follow("#storms=2026-11-13");
    if (JSON.stringify(fl.on) !== JSON.stringify([def]) || fl.hash !== "#storms=" + def || !/^Fri Nov 13, 2026 is not packed in this draft, so the sample day /.test(fl.msg)) se.push(`the drawn Nov 13 link followed in the page: ${JSON.stringify(fl.on)} on the map, address ${fl.hash}, line "${fl.msg}"`);
    fl = await follow(`#storms=${second},${def}`);
    if (JSON.stringify([...fl.on].sort()) !== JSON.stringify([def, second].sort()) || fl.multi !== "true") se.push(`a two-day link followed in the page opened ${JSON.stringify(fl.on)}, several days ${fl.multi}`);
    seen.push("links followed in the page");
    seen.push(`several days (${f.marks.length} marks labelled, ${radar.labels.length} radar day labels)`);
    // S4: the dots near the reports.
    const firstReport = await page.evaluate(async (d) => (await (await fetch("./map/storms.json")).json()).reports.items.find((r) => r.kind === "hail") ?? null, def);
    if (!firstReport) se.push(`the filter by storm: the default day ${def} holds no hail report to check it near`);
    else {
      // District view, where the status line counts the dots in view.
      await page.evaluate(([lon, lat]) => document.querySelector(".rt-map").rtEngine.map().jumpTo({ center: [lon, lat], zoom: 14.4 }), [firstReport.lon, firstReport.lat]);
      await settle(page, 900);
      const count = async () => Number(((await facts(page)).status.match(/([\d,]+) buildings? drawn/) || [0, "-1"])[1].replace(/,/g, ""));
      const all = await count();
      await page.click("#rt-near-sw");
      await settle(page, 900);
      const near1 = await count(), line1 = (await facts(page)).near;
      await page.click('.rt-s4 .pg-tile:text-is("0.5 km")');
      await settle(page, 900);
      const near05 = await count(), line05 = (await facts(page)).near;
      await page.click('.rt-s4 .pg-tile:text-is("3 km")');
      await settle(page, 900);
      const near3 = await count();
      if (!(all > 0) || !(near1 < all) || !(near05 <= near1) || !(near3 >= near1)) se.push(`the filter by storm: dots in view ${all}, then ${near05} / ${near1} / ${near3} at 0.5 / 1 / 3 km`);
      if (!/^Near the .+ reports, 1 km: [\d,]+ residential buildings?\./.test(line1) || line05 === line1) se.push(`the filter by storm's count line: "${line1}", then "${line05}"`);
      await page.click("#rt-near-sw");
      await settle(page, 900);
      if ((await count()) !== all) se.push("the filter by storm off: the dots did not all come back");
      seen.push(`filter by storm (${all} dots in view, ${near05} / ${near1} / ${near3})`);
    }

    // ---- A day with no stored radar grid: its file refused in this context ----
    const gone = list.find((d) => !d.default && d.date !== second && reported(d) && d.radar);
    if (!gone) se.push("a day with no radar grid: no third packed day with reports and a radar grid to refuse the grid of");
    else {
      const uc = await ctxFor(VIEWPORTS[0]);
      await uc.route("**/map/" + gone.radar, (r) => r.fulfill({ status: 404, body: "" }));
      const up = await open(uc, base + `Maps.dc.html#storms=${gone.date},${def}`, se);
      await settle(up);
      const label = await up.evaluate((d) => document.querySelector("#pg-day-" + d + " b")?.textContent?.replace(/^Storm day | \(sample day\)$/g, "") ?? "", gone.date);
      const u = await up.evaluate((d) => ({ row: document.querySelector("#pg-day-" + d)?.innerText ?? "", key: [...document.querySelectorAll(".pg-sleg li")].map((l) => l.innerText.trim()) }), gone.date);
      const uf = await facts(up);
      const line = `No radar estimate for ${label}.`;
      if (!/no radar estimate stored/.test(u.row)) se.push(`a day with no radar grid: its row reads "${u.row.replace(/\n/g, " | ")}"`);
      if (!uf.box.includes(line) || !uf.stat.includes(line)) se.push(`a day with no radar grid: the box or the status line does not say "${line}"`);
      if (!u.key.includes(line.slice(0, -1))) se.push(`a day with no radar grid: the Storm key does not name it (${JSON.stringify(u.key)})`);
      // A building's card names each chosen day's band at its spot, or that day's own line.
      await up.evaluate(() => document.querySelector(".rt-map").rtEngine.map().jumpTo({ center: [-96.73, 43.545], zoom: 15.2 }));
      await settle(up, 900);
      const dot = await up.evaluate(() => {
        const m = document.querySelector(".rt-map").rtEngine.map(), h = document.querySelector(".rt-map").getBoundingClientRect();
        // A dot in the open map: on the filled page (part G) the list, the rail and the key card float over the map's
        // edges, so the dot must be the map itself at its point.
        const open = (p) => document.elementFromPoint(h.left + p.x, h.top + p.y)?.classList?.contains("maplibregl-canvas");
        const d = m.queryRenderedFeatures({ layers: ["rt-index-dots"] }).map((x) => m.project(x.geometry.coordinates)).find((p) => p.x > 360 && p.x < h.width - 340 && p.y > 140 && p.y < h.height - 80 && open(p));
        return d ? { x: h.left + d.x, y: h.top + d.y } : null;
      });
      if (!dot) se.push("a day with no radar grid: no building dot to open");
      else {
        await up.mouse.click(dot.x, dot.y);
        await up.waitForTimeout(600);
        const card = await up.evaluate(() => [...document.querySelectorAll(".rt-card p")].map((p) => p.textContent));
        if (!card.includes(line)) se.push(`a day with no radar grid: the building card does not say "${line}" (${JSON.stringify(card)})`);
        if (!card.some((t) => /^(Radar hail estimate at this spot on |No radar hail estimate at this spot on |No radar estimate for )/.test(t) && !t.includes(label))) se.push("a day with no radar grid: the card names no other day's radar");
      }
      seen.push(`a day with no radar grid (${label})`);
    }

    // ---- A desktop window: the tallest stored month, with a message line, shows whole (a laptop's 1280 x 640 too) ----
    {
      const weeks = (m) => {
        const [y, mo] = m.split("-").map(Number);
        return Math.ceil((new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + new Date(Date.UTC(y, mo, 0)).getUTCDate()) / 7);
      };
      const held = list.filter((d) => d.storms && (reported(d) || d.radar)).map((d) => d.date);
      const tall = held.reduce((a, d) => (weeks(d.slice(0, 7)) > weeks(a.slice(0, 7)) ? d : a), held[0]);
      for (const vp of [VIEWPORTS[0], { width: 1280, height: 640 }]) {
        const dc = await ctxFor(vp);
        const dp = await open(dc, base + "Maps.dc.html#storms=" + tall, se);
        await settle(dp);
        await dp.click("#rt-cal-b");
        await dp.waitForTimeout(300);
        // Several days, then a press on the day on the map: it comes off, and the calendar's own line says so.
        await dp.click("#rt-cal-multi");
        await dp.waitForTimeout(200);
        await dp.click('#rt-cal td button.rt-cald[aria-pressed="true"]');
        await dp.waitForTimeout(300);
        const g = await dp.evaluate(() => {
          const d = document.querySelector("#rt-cal");
          if (!d) return null;
          const r = d.getBoundingClientRect(), m = d.querySelector(".rt-calmsg").getBoundingClientRect();
          return { title: document.querySelector("#rt-calm")?.textContent, top: Math.round(r.top), bottom: Math.round(r.bottom), msg: d.querySelector(".rt-calmsg").textContent, msgBottom: Math.round(m.bottom), H: innerHeight };
        });
        if (!g || !g.msg || g.top < 0 || g.bottom > g.H || g.msgBottom > g.H) se.push(`${vp.width} x ${vp.height}: the calendar with its message runs out of the window (${JSON.stringify(g)})`);
      }
      seen.push(`desktop calendar whole (${tall.slice(0, 7)}, ${weeks(tall.slice(0, 7))} weeks, with a message)`);
    }

    // ---- A phone turned sideways: the calendar is the sheet, whole in the window ----
    {
      const sc = await ctxFor({ width: 844, height: 390 }, true);
      const sp = await open(sc, base + "Maps.dc.html#storms=" + def, se);
      await settle(sp);
      await sp.evaluate(() => document.querySelector("#rt-cal-b").scrollIntoView({ block: "center" }));
      await sp.locator("#rt-cal-b").tap();
      await sp.waitForTimeout(400);
      const side = await sp.evaluate(() => {
        const d = document.querySelector("#rt-cal");
        if (!d) return null;
        const r = d.getBoundingClientRect(), k = d.querySelector(".rt-calkey").getBoundingClientRect();
        // The page behind the sheet is dimmed, as the pinned bottom sheet's is (an alpha above 0).
        const bg = getComputedStyle(document.querySelector(".rt-calbg")).backgroundColor, a = /rgba\([^)]*,\s*([\d.]+)\)$/.exec(bg);
        return { inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, keyShown: k.bottom <= r.bottom + 0.5, scrolls: d.scrollHeight > d.clientHeight + 1, dim: bg, dimmed: /^rgb\(/.test(bg) || (!!a && Number(a[1]) > 0) };
      });
      if (!side || !side.inside || !side.keyShown || side.scrolls || !side.dimmed) se.push(`844 x 390: the calendar sheet ${JSON.stringify(side)}`);
      seen.push("844 px calendar");
    }

    // ---- The phone: 390 x 844 and 360 x 780, touch ----
    for (const vp of [VIEWPORTS[1], { width: 360, height: 780 }]) {
      const pc = await ctxFor(vp, true);
      const pp = await open(pc, base + "Maps.dc.html#storms=" + def, se);
      await settle(pp);
      await pp.evaluate(() => document.querySelector("#rt-cal-b").scrollIntoView({ block: "center" }));
      await pp.waitForTimeout(200);
      const sizes = await pp.evaluate(() => [...document.querySelectorAll("#rt-cal-b, #rt-multi")].map((b) => [b.id, Math.round(b.getBoundingClientRect().height)]));
      for (const [id, hgt] of sizes) if (hgt < 44) se.push(`${vp.width}: #${id} is ${hgt} px tall`);
      await pp.locator("#rt-cal-b").tap();
      await pp.waitForTimeout(400);
      const sheet = await pp.evaluate(() => {
        const d = document.querySelector("#rt-cal");
        if (!d) return null;
        const r = d.getBoundingClientRect(), W = innerWidth, H = innerHeight;
        const small = [...d.querySelectorAll("button")].filter((b) => b.getClientRects().length).map((b) => [b.getAttribute("aria-label") || b.textContent, b.getBoundingClientRect()]).filter(([, q]) => q.width < 44 || q.height < 44).map(([n, q]) => `${n} ${Math.round(q.width)}x${Math.round(q.height)}`);
        return { inside: r.left >= 0 && r.right <= W && r.top >= 0 && r.bottom <= H, small };
      });
      if (!sheet) se.push(`${vp.width}: Pick a date… opened no calendar`);
      else {
        if (!sheet.inside) se.push(`${vp.width}: the calendar sheet runs out of the window`);
        if (sheet.small.length) se.push(`${vp.width}: calendar buttons under 44 px: ${sheet.small.join("; ")}`);
        if (!(await toMonth(pp, second.slice(0, 7), true))) se.push(`${vp.width}: the calendar's arrows did not reach ${second.slice(0, 7)}`);
        await pp.locator(`#rt-cal td button.rt-cald:text-is("${Number(second.slice(8))}")`).tap();
        await settle(pp);
        const pf = await facts(pp);
        if (JSON.stringify(pf.on) !== JSON.stringify([second]) || (await pp.evaluate(() => !!document.querySelector("#rt-cal")))) se.push(`${vp.width}: a tap in the calendar left ${JSON.stringify(pf.on)} on the map`);
      }
      await pp.evaluate(() => document.querySelector(".pg-mapwrap").scrollIntoView({ block: "center" }));
      await pp.waitForTimeout(400);
      const c = await pp.evaluate(creditsClear);
      if (!c.lines || c.covered || c.outside || !c.full) se.push(`${vp.width}: with the picked day on, the credit lines are covered or outside the box (${JSON.stringify(c)})`);
      seen.push(`${vp.width} px calendar`);
    }
  } catch (e) {
    se.push(`the storm tools check stopped: ${String(e && e.message).split("\n")[0]}`);
  } finally {
    for (const c of ctxs) await c.close().catch(() => {});
  }
  for (const e of se) errs.push(`storm tools: ${e}`);
  return se.length ? `${se.length} problems` : seen.join(", ");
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
  const t0 = Date.now();
  const phone = await phoneCheck(errs);
  const phoneS = Math.round((Date.now() - t0) / 1000);
  // The Storms tab's storm tools (S1, S2, S4), with more than one packed day.
  const t1 = Date.now();
  const tools = await stormToolsCheck(errs);
  const toolsS = Math.round((Date.now() - t1) / 1000);
  // The opening view (MAP-1, 2026-11-30).
  const t4 = Date.now();
  const opened = await openViewCheck(errs);
  const openS = Math.round((Date.now() - t4) / 1000);
  // The job pins and the storm opportunity leads (part G).
  const t2 = Date.now();
  const pinsDone = await pinsCheck(errs);
  const pinsS = Math.round((Date.now() - t2) / 1000);
  // The filled page (part G, 2026-11-29).
  const t3 = Date.now();
  const filled = await fillCheck(errs);
  const fillS = Math.round((Date.now() - t3) / 1000);
  for (const e of errs) failures.push(`live map: ${e.split("\n")[0].slice(0, 200)}`);
  console.log(`live map: ${r.features} features drawn, credits "${r.attrib}"${mark ? ", a report mark opens only its popover" : ""}, closed lasso drag "${lasso}", pin mode credits ${pinned.join(", ")}, phone ${phone} (${phoneS} s), open view ${opened} (${openS} s), storm tools ${tools} (${toolsS} s), pins ${pinsDone} (${pinsS} s), filled page ${filled} (${fillS} s)`);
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
