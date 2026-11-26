// draft:smoke (SPEC 6.5): serves .draft-dist on a private port, opens every board at 1440x900 and 390x844 and
// fails on a page error or an empty #dc-root; then clicks every clickable that is visible when the board opens (a
// button, a tab, a switch, a check box or radio, a summary, an in-page link, or any element with a click handler),
// once each, and fails on a page error. A clickable hidden by an earlier click gets Escape, then a fresh load of the
// board; a click that loads another board is followed by a fresh load of this board. The sweep's coverage (clicked
// of tagged) is printed per board and in total.
// Then the design links (tests/sample/links.mjs): two boards that share an address in the app (the Overview and the
// Lead tab) end where the design ends, and every design link visible when each board opens, followed once from a
// fresh load, ends on the board the pinned design ends on (recorded in tests/sample/design-links.json).
// Usage: node draft/smoke.mjs [--port=5179] [--no-clicks] [--no-links] [--design=<dir>] [Board ...]
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { compare, designEnds, followAll, pool, readRecord, settle } from "../tests/sample/links.mjs";
import { serve } from "./serve.mjs";

const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const port = Number(arg("port", "5179"));
const clicks = !process.argv.includes("--no-clicks");
const linkCheck = !process.argv.includes("--no-links");
const designDir = arg("design", "");
const dist = fileURLToPath(new URL("../.draft-dist", import.meta.url));
const only = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const boards = readdirSync(dist)
  .filter((f) => f.endsWith(".dc.html") && f !== "_Shell.dc.html")
  .map((f) => f.slice(0, -8))
  .filter((b) => !only.length || only.includes(b))
  .sort();
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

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
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.goto(url);
  await page.waitForSelector("html[data-dc-mounted] #dc-root div.sc-host", { timeout: 20000 });
  await page.waitForTimeout(400); // timers the board starts on mount (loading states, focus)
  return page;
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

for (const b of boards) {
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => {
      window.print = () => {};
    });
    await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: `http://127.0.0.1:${port}` });
    const errs = [];
    const url = base + b + ".dc.html";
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

// Two boards that share an address in the app, and every visible design link, against the design's ends.
const READY = "html[data-dc-mounted] #dc-root div.sc-host";
if (linkCheck) {
  const ctx = await browser.newContext({ viewport: VIEWPORTS[0] });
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
  const list = boards.filter((b) => b !== "_Shell");
  const ends = designDir ? await designEnds(browser, designDir, port + 1, list, VIEWPORTS) : readRecord();
  let same = 0;
  let total = 0;
  for (const vp of VIEWPORTS) {
    const w = String(vp.width);
    const res = await pool(list, 4, async (b) => {
      const c = await browser.newContext({ viewport: vp });
      try {
        return { b, ...(await followAll(c, (page) => page.goto(base + b + ".dc.html"), READY)) };
      } finally {
        await c.close();
      }
    });
    for (const { b, links, errs } of res) {
      const r = compare(`links ${w} ${b}`, links, ends[w]?.[b]);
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
if (process.env.SMOKE_JSON) (await import("node:fs")).writeFileSync(process.env.SMOKE_JSON, JSON.stringify(rows, null, 1));
if (failures.length) {
  console.error(`draft:smoke FAILED (${failures.length})`);
  for (const f of failures.slice(0, 80)) console.error("  " + f);
  process.exit(1);
}
console.log(`draft:smoke passed: ${boards.length} boards x ${VIEWPORTS.length} sizes, 0 page errors`);
