import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), stage 8: Pipeline (template 2), Settings (template 20) and New project (template 27).
// At 1440 x 900 and 390 x 844: no sideways scroll, every visible control in main 48 x 48 or more, text contrast
// (4.5:1, 3:1 for large text), a 2 px focus outline, the right sidebar item current, and a screenshot of each state
// (with DESIGN_SHOTS_DIR set). Rule checks: an unknown due date reads "unknown", each row opens its project, the
// empty company says "No projects yet", Backup and export and Crew view are for the Owner, Create waits for an
// address or pin and says why, two quick clicks make one Project, and the Estimator sees the permission panel.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.88.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const COMPANY = "E2E Cream Office";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let estimator: Login;
let emptyOwner: Login;
let projectIds: string[] = [];
let pinnedLat = 0;
let pinnedLng = 0;

function bootstrap(company: string, who: string, stamp: number) {
  const login: Login = { email: `${who}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", company, "--email", login.email, "--name", `Cream ${who}`], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  return { login, token: out.trim().split("\n").at(-1)! };
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  const a = bootstrap(COMPANY, "office-owner", stamp);
  owner = a.login;
  expect((await anon.post("/api/auth/reset-password", { data: { token: a.token, newPassword: owner.password } })).ok()).toBe(true);
  const b = bootstrap("E2E Cream Empty", "empty-owner", stamp);
  emptyOwner = b.login;
  expect((await anon.post("/api/auth/reset-password", { data: { token: b.token, newPassword: emptyOwner.password } })).ok()).toBe(true);

  const ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const base0 = 100 + (stamp % 800); // three digits: a house number must never read as a year (the "no made-up date" check)
  pinnedLat = 43.5612;
  pinnedLng = -96.7412;
  for (const [i, line] of [`${base0} Cream Ct`, `${base0 + 1} Maple Ave`].entries()) {
    const created = await ownerApi.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: i === 0 ? "referral" : "phone_call",
        nextAction: i === 0 ? "Inspect the roof" : "Call back",
        nextActionDue: i === 0 ? "2026-11-20" : "2026-11-22",
        property: { addressLine: line, city: "Sioux Falls", lat: i === 0 ? pinnedLat : 43.5712, lng: i === 0 ? pinnedLng : -96.7112, locationSource: "manual_pin" },
      },
    });
    expect(created.ok()).toBe(true);
    projectIds.push((await created.json()).project.id);
  }
  estimator = { email: `cream-est-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  const invite = await (await ownerApi.post("/api/members", { data: { email: estimator.email, name: "Cream Estimator", role: "estimator" } })).json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: invite.setPasswordToken, newPassword: estimator.password } })).ok()).toBe(true);
  await anon.dispose();
  await ownerApi.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = VIEWPORTS[0]!) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  // Address search answers from a stub, as t6-property.spec.ts does: no outside service is called.
  await page.route("**/api/geocode**", (r) =>
    r.fulfill({
      json: {
        query: "x",
        city: { status: "ok", candidates: [{ address: "123 Stub Ave", score: 98, sourceId: "stub-1", display: { lat: 43.55, lng: -96.7 } }] },
        census: { status: "no_match", match: null },
        notice: "",
      },
    }),
  );
  return { ctx, page };
}

/** Sideways scroll, and every visible control in `scope` under 48 x 48 (a radio or checkbox counts by its label). */
async function layout(page: Page, scope: string) {
  return page.evaluate((scope) => {
    const small: string[] = [];
    let controls = 0;
    for (const area of document.querySelectorAll(scope)) {
      for (const el of area.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [role=tab]")) {
        if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
        const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
        const r = target.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        controls += 1;
        if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el) => !el.closest(".table-wrap"))
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  }, scope);
}

/** Visible text nodes in main under their contrast floor: 4.5:1, or 3:1 at 24 px and up (19 px bold). */
async function contrast(page: Page) {
  return page.evaluate(() => {
    type RGBA = [number, number, number, number];
    const parse = (c: string): RGBA => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 1];
      const p = m[1]!.split(/[,\s/]+/).filter(Boolean).map(Number);
      return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
    };
    const lum = ([r, g, b]: RGBA) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const blend = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map((i) => top[i]! * top[3] + under[i]! * (1 - top[3])).concat([1]) as RGBA;
    const background = (el: Element): RGBA => {
      const layers: RGBA[] = [];
      for (let n: Element | null = el; n; n = n.parentElement) {
        const c = parse(getComputedStyle(n).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] === 1) break;
      }
      return layers.reduceRight((under, top) => blend(top, under), [255, 244, 226, 1] as RGBA);
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = node.textContent?.trim();
      const el = node.parentElement;
      if (!text || !el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      if (el.closest(".visually-hidden") || el.closest("option")) continue;
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 700;
      const floor = size >= 24 || (size >= 19 && bold) ? 3 : 4.5;
      const bg = background(el);
      const fg = blend(parse(cs.color), bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a) as [number, number];
      const ratio = (hi + 0.05) / (lo + 0.05);
      if (ratio < floor) bad.push(`"${text.slice(0, 40)}" ${ratio.toFixed(2)} < ${floor} (${cs.color} on rgb(${bg.slice(0, 3).map(Math.round)}))`);
    }
    return bad.slice(0, 8);
  });
}

/** Tab through main's controls: each focused one shows a solid 2 px outline in --focus (rgb(122, 79, 16)). */
async function focusRings(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const first = page.locator("main").locator("a[href], button, input, select, textarea").filter({ visible: true }).first();
  await first.focus();
  // a script's focus after a click is not "focus-visible"; a key press makes the next focus a keyboard one
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  const seen: string[] = [];
  const bad: string[] = [];
  for (let i = 0; i < 40; i++) {
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || !el.closest("main")) return null;
      const cs = getComputedStyle(el);
      const label = el.closest("label");
      const ls = label ? getComputedStyle(label) : null;
      const ok = (s: CSSStyleDeclaration) => s.outlineStyle === "solid" && s.outlineWidth === "2px" && s.outlineColor === "rgb(122, 79, 16)";
      return { name: `${el.tagName} ${(el.getAttribute("aria-label") ?? el.textContent ?? el.id).trim().slice(0, 24)}`, ok: ok(cs) || (!!ls && ok(ls)) };
    });
    if (!info) break;
    if (seen.includes(info.name)) break;
    seen.push(info.name);
    if (!info.ok) bad.push(info.name);
    await page.keyboard.press("Tab");
  }
  return { seen: seen.length, bad };
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

const ready = async (page: Page) => {
  await expect(page.locator("#sidebar [data-nav=pipeline]")).toBeAttached();
  await expect(page.locator(".state-loading")).toHaveCount(0);
};

/** All of the rule-free checks (a) to (e) for the screen that is showing, then a screenshot. */
async function checkScreen(page: Page, label: string, nav: string, viewport: { width: number }) {
  await page.waitForTimeout(150);
  const m = await layout(page, "main");
  expect(m.scrollWidth, `${label} scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.controls, `${label}: controls measured`).toBeGreaterThan(0);
  expect(m.small, `${label}: controls under 48 px`).toEqual([]);
  expect(await contrast(page), `${label}: text under its contrast floor`).toEqual([]);
  const rings = await focusRings(page);
  expect(rings.seen, `${label}: tabbed through controls`).toBeGreaterThan(0);
  expect(rings.bad, `${label}: focus outline is not a solid 2 px rgb(122, 79, 16)`).toEqual([]);
  // (a phone keeps the sidebar hidden as a sheet, so the role query would skip it: ask the DOM)
  await expect(page.locator('nav#sidebar [aria-current="page"]')).toHaveAttribute("data-nav", nav);
  await shot(page, `8-${label}-${viewport.width}`);
}

// A27a: the Pipeline is the new page in the office layout (app/pages/pipeline), drawn from GET /api/pipeline; the old table and its cream-draft
// layout checks (48 px controls, contrast, focus rings, which the new page's pixel gate and canvas checks cover) are retired with it.
const pipelineReady = async (page: Page) => {
  await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
  await expect(page.getByText("Loading the jobs…")).toHaveCount(0);
};

test("Pipeline: the list, an unknown due date, and the empty company", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await signedIn(browser, owner, 3, viewport);
    try {
      // The database cannot hold an open project with no due date (the column is NOT NULL); the unknown path is
      // exercised by answering the list with one due date removed.
      await page.route("**/api/pipeline**", async (route) => {
        const res = await route.fetch();
        const body = (await res.json()) as { rows: Array<Record<string, any>> };
        const odd = body.rows.find((r) => r.id === projectIds[1]);
        if (odd) {
          odd.nextActionDue = null;
          odd.flags.overdue = false;
        }
        await route.fulfill({ response: res, json: body });
      });
      await page.goto("/pipeline");
      await pipelineReady(page);
      const rows = page.locator("ul.pg-rows > li");
      await expect(rows).toHaveCount(2);
      // Rule checks: unknown stays unknown, no made-up date, each row opens its project.
      const odd = rows.filter({ has: page.locator(`a[href="/projects/${projectIds[1]}"]`) });
      await expect(odd).toContainText("unknown");
      await expect(odd).not.toContainText(/\b(19|20)\d\d\b/);
      await expect(rows.filter({ has: page.locator(`a[href="/projects/${projectIds[0]}"]`) })).toContainText("Nov 20");
      for (const id of projectIds) await expect(rows.locator(`a.pg-ra[href="/projects/${id}"]`)).toHaveCount(1);
      // The chips count what the server counts, and a press changes the rows.
      await expect(page.getByRole("button", { name: "All open, 2 jobs" })).toBeVisible();
      await page.getByRole("button", { name: /^Mine, / }).click();
      await expect(page.getByRole("button", { name: /^Mine, / })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("button", { name: "Held, 0 jobs" })).toBeVisible();
      await page.getByRole("button", { name: "Held, 0 jobs" }).click();
      await expect(page.getByText("No job is held.")).toBeVisible();
      await page.getByRole("button", { name: "Show all open jobs" }).click();
      await expect(rows).toHaveCount(2);
      const body = await page.locator("main").innerText();
      expect(body).not.toMatch(/NaN|undefined|Needs attention|Save draft|\$0/);
      await rows.locator(`a.pg-ra[href="/projects/${projectIds[0]}"]`).click();
      await expect(page).toHaveURL(new RegExp(`/projects/${projectIds[0]}$`));
    } finally {
      await ctx.close();
    }
  }
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await signedIn(browser, emptyOwner, 4, viewport);
    try {
      await page.goto("/pipeline");
      await pipelineReady(page);
      await expect(page.getByText("No jobs yet. A lead is the start of every job.")).toBeVisible();
    } finally {
      await ctx.close();
    }
  }
});

test("Pipeline answers the Estimator (Sales) with their own jobs first and no amount; New project answers them with the permission panel", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await signedIn(browser, estimator, 5, viewport);
    try {
      await page.goto("/pipeline");
      await pipelineReady(page);
      await expect(page.getByRole("button", { name: /^Mine, / })).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("None of the open jobs are yours.")).toBeVisible();
      await page.getByRole("button", { name: /^All open, / }).click();
      await expect(page.locator("ul.pg-rows > li")).toHaveCount(2);
      expect(await page.locator("ul.pg-rows").innerText()).not.toMatch(/\$|contract/);
      await page.goto("/projects/new");
      await ready(page);
      await expect(page.locator('main [data-state="permission"]')).toBeVisible();
      await expect(page.locator("main").getByRole("link", { name: "Back to Maps" })).toHaveAttribute("href", "/map");
      await checkScreen(page, "new-estimator", "pipeline", viewport);
    } finally {
      await ctx.close();
    }
  }
});

test("Settings: the hub for the Owner and for the Estimator", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const o = await signedIn(browser, owner, 6, viewport);
    try {
      await o.page.goto("/settings");
      await ready(o.page);
      const main = o.page.locator("main");
      await expect(main.getByRole("heading", { level: 1, name: "Company & workspace" })).toBeVisible(); // h1 follows Carson's template (review F14)
      await expect(main.getByRole("heading", { name: "Company", exact: true })).toBeVisible(); // the h1 now also contains "Company" (review F14)
      await expect(main.getByText(COMPANY, { exact: true })).toBeVisible();
      // read-only: no input, an unset legal field says "Not completed"
      await expect(main.locator("input, textarea, select")).toHaveCount(0);
      await expect(main.getByText("Not completed").first()).toBeVisible();
      await expect(main.getByRole("link", { name: /Pricebook/ })).toHaveAttribute("href", "/pricebook");
      await expect(main.getByRole("link", { name: /Crew view/ })).toHaveAttribute("href", "/crew");
      await expect(main.getByRole("link", { name: /Team and permissions/ })).toHaveAttribute("href", "/planned/team");
      await expect(main.getByRole("heading", { name: "Backup and export" })).toBeVisible();
      await expect(main.getByTestId("settings-backup-note")).toBeVisible();
      await checkScreen(o.page, "settings-owner", "settings", viewport);
    } finally {
      await o.ctx.close();
    }
    const e = await signedIn(browser, estimator, 7, viewport);
    try {
      await e.page.goto("/settings");
      await ready(e.page);
      const main = e.page.locator("main");
      await expect(main.getByRole("heading", { name: "Company", exact: true })).toBeVisible(); // the h1 now also contains "Company" (review F14)
      await expect(main.getByRole("heading", { name: "Backup and export" })).toHaveCount(0);
      await expect(main.getByRole("link", { name: /Crew view/ })).toHaveCount(0);
      await expect(main.getByRole("link", { name: /Pricebook/ })).toHaveCount(1);
      await checkScreen(e.page, "settings-estimator", "settings", viewport);
    } finally {
      await e.ctx.close();
    }
  }
});

test("New project: each source, Create waits and says why, a duplicate warning, one Project from two clicks", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await signedIn(browser, owner, 8, viewport);
    try {
      await page.goto("/projects/new");
      await ready(page);
      const main = page.locator("main");
      await expect(main.getByRole("heading", { level: 1, name: "Create a project" })).toBeVisible(); // h1 follows Carson's template (review F14)
      await expect(main.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Pipeline" })).toHaveAttribute("href", "/pipeline");
      expect(await main.innerText()).not.toMatch(/Save draft|Board|Needs attention/);
      const create = main.getByRole("button", { name: "Create project" });
      await expect(create).toHaveAttribute("aria-disabled", "true");
      await expect(main.locator("#np-reason")).toContainText("Choose an address or a pin first");
      await expect(main.getByText("Project owner")).toBeVisible();
      await checkScreen(page, "new-search-empty", "pipeline", viewport);

      // Search address
      await main.getByLabel("Address", { exact: true }).fill("123 Stub");
      await main.getByRole("button", { name: "Search" }).click();
      await main.getByRole("button", { name: /123 Stub Ave/ }).click();
      await expect(create).not.toHaveAttribute("aria-disabled", "true");
      await expect(main.locator("#np-reason")).toContainText("Ready to create");
      await checkScreen(page, "new-search-chosen", "pipeline", viewport);

      // Existing property
      await main.getByRole("radio", { name: /Existing property/ }).check();
      await expect(create).toHaveAttribute("aria-disabled", "true");
      await expect(main.locator("#np-reason")).toContainText("Choose a saved property first");
      await expect(main.getByRole("radio", { name: /Cream Ct/ })).toBeVisible();
      await checkScreen(page, "new-existing-empty", "pipeline", viewport);
      await main.getByRole("radio", { name: /Cream Ct/ }).check();
      await expect(create).not.toHaveAttribute("aria-disabled", "true");
      await expect(main.getByText(/already has an open project/)).toBeVisible();
      await checkScreen(page, "new-existing-chosen", "pipeline", viewport);

      // Add manually
      await main.getByRole("radio", { name: /Add manually/ }).check();
      await expect(create).toHaveAttribute("aria-disabled", "true");
      await expect(main.locator("#np-reason")).toContainText("Enter a latitude and longitude first");
      await checkScreen(page, "new-manual-empty", "pipeline", viewport);
      // a pin a few metres from a saved property: the response carries a duplicate warning
      await main.getByLabel("Latitude", { exact: true }).fill(String(pinnedLat + 0.00004));
      await main.getByLabel("Longitude", { exact: true }).fill(String(pinnedLng));
      await expect(create).not.toHaveAttribute("aria-disabled", "true");
      await checkScreen(page, "new-manual-chosen", "pipeline", viewport);
      await create.click();
      const warning = main.getByTestId("duplicate-warning");
      await expect(warning).toBeVisible();
      await expect(warning).toContainText("m away");
      await expect(warning.getByRole("link", { name: "Open project" })).toHaveAttribute("href", /\/projects\/[0-9a-f-]{36}$/);
      await expect(create).toHaveAttribute("aria-disabled", "true");
      await checkScreen(page, "new-duplicate-warning", "pipeline", viewport);

      // Two quick clicks on Create make one Project and land on it
      const count = async () => ((await (await page.request.get("/api/projects")).json()) as unknown[]).length;
      await page.goto("/projects/new");
      await ready(page);
      await main.getByRole("radio", { name: /Add manually/ }).check();
      const before = await count();
      await main.getByLabel("Latitude", { exact: true }).fill(String(43.4 + Math.random() * 0.05));
      await main.getByLabel("Longitude", { exact: true }).fill(String(-96.9 + Math.random() * 0.05));
      await main.getByRole("button", { name: "Create project" }).dblclick();
      await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
      expect(await count()).toBe(before + 1);
      // the same form submitted twice, in one tick, also makes one
      await page.goto("/projects/new");
      await ready(page);
      await main.getByRole("radio", { name: /Add manually/ }).check();
      const before2 = await count();
      await main.getByLabel("Latitude", { exact: true }).fill(String(43.3 + Math.random() * 0.05));
      await main.getByLabel("Longitude", { exact: true }).fill(String(-96.8 + Math.random() * 0.05));
      await page.locator("form[aria-label='New project']").evaluate((f: HTMLFormElement) => {
        f.requestSubmit();
        f.requestSubmit();
      });
      await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
      expect(await count()).toBe(before2 + 1);
      await shot(page, `8-new-after-create-${viewport.width}`);
    } finally {
      await ctx.close();
    }
  }
});
