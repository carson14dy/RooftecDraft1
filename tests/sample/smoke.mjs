// sample:smoke: the sample test build (scripts/sample.mjs) served by the app's own server (server/index.js on
// .sample-build), checked in a headless browser:
//   1. every plan 1.2 address shows its design screen at 1440x900 and 390x844, with no page error, one page sheet
//      and none of the production app's own sheets;
//   2. design links: a click on a link to another design file loads that file's app address; a design file name
//      that reaches the server (as the design logic's location.href does) ends at the app address, hash kept;
//   3. the address and the hash agree: a job, pane, tool or document in the path reaches the screen, and a hash
//      link inside a screen updates the path;
//   4. two boards that share one address (the Overview and the Lead tab at /projects/:job): Payments "Change on the
//      Lead tab" on P-1032 ends on the Overview (the design's redirect), the Overview's tab=lead link on P-1039 ends on
//      the Lead tab;
//   5. every design link visible when each board opens, at 1440 and 390, followed once from a fresh load, ends on
//      the board the pinned design ends on (tests/sample/links.mjs; the design's ends are in design-links.json).
// Usage: npm run sample:build, then node tests/sample/smoke.mjs [--port=3459] [--no-links]
//        [--design=<dir> [--record]]: read the design's ends live from a render of the pinned design in <dir> (a
//        scratch copy outside the repo), and with --record write them to tests/sample/design-links.json.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright-core";

import { addressFor, ROUTES } from "../../app/sample/addresses.ts";
import { compare, designEnds, followAll, pool, readRecord, settle, writeRecord } from "./links.mjs";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const port = Number(process.argv.find((a) => a.startsWith("--port="))?.slice(7) ?? "3459");
const base = `http://127.0.0.1:${port}`;
const designDir = process.argv.find((a) => a.startsWith("--design="))?.slice(9);
const record = process.argv.includes("--record");
const linkCheck = !process.argv.includes("--no-links");
if (record && !designDir) {
  console.error("sample:smoke: --record needs --design=<dir>");
  process.exit(2);
}
if (!existsSync(new URL("../../.sample-build/server/index.js", import.meta.url))) {
  console.error("sample:smoke: no sample build; run npm run sample:build first");
  process.exit(1);
}

const env = { ...process.env, PORT: String(port) };
// The screens run on the design's sample data; the smoke needs no database and gets no database login secret.
delete env.DATABASE_URL;
delete env.ROOFTEC_DB_LOGIN_SECRET;
const server = spawn(process.execPath, ["server/index.js", "--build-dir=.sample-build", `--port=${port}`], { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"] });
let out = "";
server.stdout.on("data", (d) => (out += d));
server.stderr.on("data", (d) => (out += d));
await new Promise((ok, fail) => {
  const t = setTimeout(() => fail(new Error("server did not start:\n" + out)), 20000);
  const poll = setInterval(() => {
    if (/listening on/.test(out)) {
      clearTimeout(t);
      clearInterval(poll);
      ok();
    }
  }, 100);
  server.on("exit", (c) => fail(new Error(`server exited ${c}:\n${out}`)));
});

const browser = await chromium.launch();
const failures = [];
const fail = (s) => failures.push(s);

/** Example addresses for the parameterised routes. */
const EXAMPLE = {
  "settings/:pane?": "/settings",
  "projects/:job": "/projects/P-1039",
  "documents/:doc": "/documents/contract-1039",
  "tools/:tool?": "/tools",
};
const pathFor = (p) => EXAMPLE[p] ?? (p === "/" ? "/" : "/" + p.replace(/\/:[a-z]+/g, "/P-1039"));

async function open(ctx, url) {
  const errs = [];
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.goto(base + url);
  await page.waitForSelector("html[data-dc-mounted] #dc-root div.sc-host", { timeout: 20000 });
  await page.waitForTimeout(300);
  return { page, errs };
}

async function facts(page) {
  return page.evaluate(() => ({
    mounted: document.documentElement.getAttribute("data-dc-mounted"),
    host: document.querySelector("#dc-root > div.sc-host")?.getAttribute("data-sc-name") ?? null,
    sheets: document.querySelectorAll("link[data-dc-page]").length,
    appSheet: [...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => /\/app-[^/]*\.css$/.test(l.getAttribute("href") ?? "")),
    path: location.pathname + location.search,
    hash: location.hash,
    text: (document.querySelector("#dc-root")?.textContent ?? "").length,
  }));
}

// 1. Every address, both sizes.
const rows = [...ROUTES.map(([p, f]) => [pathFor(p), f]), ["/projects/P-1045", "Project-Lead"], ["/team/customers?customer=", "CustomerDrawer"], ["/pipeline?customer=", "CustomerDrawer"]];
for (const vp of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  const ctx = await browser.newContext({ viewport: vp });
  for (const [url, file] of rows) {
    try {
      const { page, errs } = await open(ctx, url);
      const f = await facts(page);
      if (f.mounted !== file || f.host !== file) fail(`${vp.width} ${url}: shows ${f.mounted}/${f.host}, expected ${file}`);
      if (f.sheets !== 1) fail(`${vp.width} ${url}: ${f.sheets} page sheets`);
      if (f.appSheet) fail(`${vp.width} ${url}: the production app's sheet is on the page`);
      if (f.text < 20) fail(`${vp.width} ${url}: screen is empty`);
      if (errs.length) fail(`${vp.width} ${url}: page errors: ${errs.slice(0, 3).join(" | ")}`);
      await page.close();
    } catch (e) {
      fail(`${vp.width} ${url}: ${e.message.split("\n")[0]}`);
    }
  }
  await ctx.close();
}
console.log(`sample:smoke: ${rows.length} addresses x 2 sizes opened`);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });

// 2a. Design file names that reach the server end at the app address, hash kept.
const SERVER = [
  ["/team/Pipeline.dc.html", "/pipeline", "", "Pipeline"],
  ["/x/Survey2-Quote.dc.html#job=P-1036", "/projects/P-1036/quote", "#job=P-1036", "Survey2-Quote"],
  ["/x/Project-Lead.dc.html#job=P-1044", "/projects/P-1044", "#job=P-1044", "Project-Lead"],
  ["/x/Survey2-Project.dc.html#job=P-1036&tab=photos", "/projects/P-1036", "#job=P-1036&tab=photos", "Survey2-Project"],
  ["/x/Settings.dc.html#roles", "/settings/roles", "#roles", "Settings"],
  ["/x/Tools.dc.html#tool-notes", "/tools/notes", "#tool-notes", "Tools"],
  ["/x/SignIn.dc.html#state=invite", "/set-password", "#state=invite", "SignIn"],
  ["/x/CustomerDrawer.dc.html", "/team/customers?customer=", "", "CustomerDrawer"],
  ["/x/Document.dc.html", "/documents/contract-1039", "", "Document"],
];
for (const [from, path, hash, file] of SERVER) {
  try {
    const { page, errs } = await open(ctx, from);
    const f = await facts(page);
    if (f.path !== path || f.mounted !== file) fail(`${from}: ended at ${f.path} showing ${f.mounted}, expected ${path} showing ${file}`);
    if (hash && !f.hash.startsWith(hash)) fail(`${from}: hash ${f.hash}, expected ${hash}`);
    if (errs.length) fail(`${from}: page errors: ${errs.slice(0, 3).join(" | ")}`);
    await page.close();
  } catch (e) {
    fail(`${from}: ${e.message.split("\n")[0]}`);
  }
}
const missing = await (await fetch(base + "/no-such-page")).status;
if (missing !== 404) fail(`/no-such-page answered ${missing}, expected 404`);

// 2b. A click on a design link loads the other file's address.
for (const [url, prefer] of [
  ["/", ""],
  ["/pipeline", "(Survey2-Project|Project-Lead|Survey2-Quote)\\.dc\\.html#job="],
  ["/projects/P-1039", "(Survey2-Quote|Project-[A-Za-z]+)\\.dc\\.html"],
  ["/team", ""],
]) {
  try {
    const { page } = await open(ctx, url);
    const before = await facts(page);
    const href = await page.evaluate((prefer) => {
      const vis = (e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden" && !e.closest("[inert]");
      };
      const here = document.documentElement.getAttribute("data-dc-mounted") + ".dc.html";
      const all = [...document.querySelectorAll('#dc-root a[href*=".dc.html"]')].filter((x) => vis(x) && !x.getAttribute("href").startsWith(here));
      // A link inside the page rather than the shell's Dashboard link, where the page has one.
      const want = prefer ? all.filter((x) => new RegExp("^" + prefer).test(x.getAttribute("href"))) : all;
      const a = want.find((x) => !x.getAttribute("href").startsWith("Artboard-brj7.dc.html")) ?? want[0];
      if (!a) return null;
      a.setAttribute("data-smoke-go", "");
      return a.getAttribute("href");
    }, prefer);
    if (!href) {
      fail(`${url}: no visible link to another design file`);
      continue;
    }
    await Promise.all([page.waitForURL((u) => u.pathname + u.search !== before.path, { timeout: 15000 }), page.click("[data-smoke-go]")]);
    await page.waitForSelector("html[data-dc-mounted] #dc-root div.sc-host", { timeout: 20000 });
    const after = await facts(page);
    const want = href.split(/[.#]/)[0];
    if (after.mounted !== want) fail(`${url}: link ${href} showed ${after.mounted}`);
    if (/\.dc\.html/.test(after.path)) fail(`${url}: link ${href} left the address at ${after.path}`);
    if (prefer && !/^\/projects\/P-\d{4}/.test(after.path)) fail(`${url}: link ${href} reached ${after.path}, expected a /projects/<job> address`);
    console.log(`  ${url}: ${href} -> ${after.path}${after.hash} (${after.mounted})`);
    await page.close();
  } catch (e) {
    fail(`${url} link: ${e.message.split("\n")[0]}`);
  }
}

// 3. Path and hash agree.
try {
  const { page } = await open(ctx, "/projects/P-1036/quote");
  const f = await facts(page);
  if (!f.hash.startsWith("#job=P-1036")) fail(`/projects/P-1036/quote: hash ${f.hash}, expected #job=P-1036`);
  const shows = await page.evaluate(() => (document.querySelector("#dc-root")?.textContent ?? "").includes("P-1036"));
  if (!shows) fail("/projects/P-1036/quote: the screen does not show P-1036");
  await page.evaluate(() => (location.hash = "job=P-1039"));
  await page.waitForFunction(() => location.pathname === "/projects/P-1039/quote", null, { timeout: 5000 });
  await page.close();
} catch (e) {
  fail(`path and hash: ${e.message.split("\n")[0]}`);
}
for (const [url, hash] of [
  ["/settings/roles", "#roles"],
  ["/tools/notes", "#tool-notes"],
  ["/set-password", "#state=invite"],
]) {
  try {
    const { page } = await open(ctx, url);
    const f = await facts(page);
    if (!f.hash.startsWith(hash)) fail(`${url}: hash ${f.hash}, expected ${hash}`);
    await page.close();
  } catch (e) {
    fail(`${url}: ${e.message.split("\n")[0]}`);
  }
}

// 4. Two boards at one address: the link names the board, and the board the design ends on is the one that loads.
const READY = "html[data-dc-mounted] #dc-root div.sc-host";
for (const [url, pick, wantBoard, wantPath, wantHash] of [
  ["/projects/P-1032/payments", { text: "Change on the Lead tab" }, "Survey2-Project", "/projects/P-1032", "#job=P-1032"],
  ["/projects/P-1039", { href: "Project-Lead.dc.html#job=P-1039&tab=lead" }, "Project-Lead", "/projects/P-1039", "#job=P-1039&tab=lead"],
]) {
  try {
    const { page, errs } = await open(ctx, url);
    const found = await page.evaluate((pick) => {
      const a = [...document.querySelectorAll("#dc-root a[href]")].find(
        (x) => x.getBoundingClientRect().width > 0 && (pick.text ? x.textContent.trim() === pick.text : x.getAttribute("href") === pick.href),
      );
      if (!a) return false;
      a.click();
      return true;
    }, pick);
    if (!found) {
      fail(`${url}: no visible link ${pick.text ?? pick.href}`);
      continue;
    }
    const s = await settle(page, READY);
    const f = await facts(page);
    if (s.board !== wantBoard || f.path !== wantPath || !f.hash.startsWith(wantHash))
      fail(`${url}: ${pick.text ?? pick.href} ended on ${s.board} at ${f.path}${f.hash}, expected ${wantBoard} at ${wantPath}${wantHash}`);
    if (errs.length) fail(`${url}: page errors: ${errs.slice(0, 3).join(" | ")}`);
    console.log(`  ${url}: ${pick.text ?? pick.href} -> ${f.path}${f.hash} (${s.board})`);
    await page.close();
  } catch (e) {
    fail(`${url} shared address: ${e.message.split("\n")[0]}`);
  }
}
// 4b. Back after an in-page link on Settings: the two entries get their own paths (/settings/ready, then
// /settings/rates#set-NOTICE), so Back fires popstate and no hashchange; the pane the address names is the one shown.
try {
  const { page, errs } = await open(ctx, "/settings/ready");
  const pane = () => page.evaluate(() => document.querySelector('.pg-nav [aria-current="page"]')?.textContent?.trim() ?? "");
  const before = await pane();
  const clicked = await page.evaluate(() => {
    const a = [...document.querySelectorAll('#dc-root a[href="#set-NOTICE"]')].find((x) => x.getBoundingClientRect().width > 0);
    if (!a) return false;
    a.click();
    return true;
  });
  if (!clicked) fail("/settings/ready: no visible link #set-NOTICE");
  else {
    await page.waitForFunction(() => location.pathname === "/settings/rates", null, { timeout: 5000 });
    await page.goBack();
    await page.waitForFunction(() => location.pathname === "/settings/ready", null, { timeout: 5000 });
    await page.waitForFunction((want) => (document.querySelector('.pg-nav [aria-current="page"]')?.textContent ?? "").trim() === want, before, { timeout: 5000 }).catch(() => {});
    const after = await pane();
    if (!before || after !== before) fail(`/settings/ready: Back after #set-NOTICE shows the "${after}" pane at ${new URL(page.url()).pathname}, expected "${before}"`);
    console.log(`  /settings/ready: #set-NOTICE, then Back -> ${new URL(page.url()).pathname} shows "${after}"`);
    if (errs.length) fail(`/settings/ready Back: page errors: ${errs.slice(0, 3).join(" | ")}`);
  }
  await page.close();
} catch (e) {
  fail(`settings Back: ${e.message.split("\n")[0]}`);
}
// 4c. A Settings address that names another pane than its hash opens is tidied on load, as after an in-page link.
try {
  const { page } = await open(ctx, "/settings#set-LAB-4");
  await page.waitForFunction(() => location.pathname === "/settings/rates", null, { timeout: 5000 });
  await page.close();
} catch (e) {
  fail(`/settings#set-LAB-4 address: ${e.message.split("\n")[0]}`);
}
await ctx.close();

// 5. Every visible design link on every board ends where the pinned design ends.
if (linkCheck) {
  const BOARDS = [...new Set(ROUTES.map(([, f]) => f)), "Project-Lead", "CustomerDrawer"].filter((b) => b !== "_Shell").sort();
  const VPS = [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ];
  let ends = readRecord();
  if (designDir) {
    ends = await designEnds(browser, designDir, port + 1, BOARDS, VPS);
    if (record) {
      writeRecord(ends);
      console.log(`sample:smoke: design ends recorded in tests/sample/design-links.json`);
    }
  }
  let same = 0;
  let total = 0;
  for (const vp of VPS) {
    const w = String(vp.width);
    const res = await pool(BOARDS, 4, async (b) => {
      const c = await browser.newContext({ viewport: vp });
      try {
        const start = addressFor(b, "") ?? "/";
        const r = await followAll(c, (page) => page.goto(base + start), READY);
        return { b, ...r };
      } finally {
        await c.close();
      }
    });
    for (const { b, links, errs } of res) {
      const r = compare(`links ${w} ${b}`, links, ends[w]?.[b]);
      for (const x of r.fails) fail(x);
      for (const e of errs) fail(`links ${w} ${b}: page error ${e.split("\n")[0].slice(0, 160)}`);
      same += r.same;
      total += r.total;
    }
  }
  console.log(`sample:smoke: ${same}/${total} visible design links end on the board the design ends on (28 boards x 2 sizes)`);
}

await browser.close();
server.kill();
if (failures.length) {
  console.error(`sample:smoke FAILED (${failures.length})`);
  for (const f of failures) console.error("  " + f);
  process.exit(1);
}
console.log("sample:smoke passed");
process.exit(0);
