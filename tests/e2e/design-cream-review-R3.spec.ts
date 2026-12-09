import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), review fixes R3: the front door, sign-in, the four new screens, the forms and the map's down
// panel. F1 landing by role, F13 sign-in words, F14 page h1s, F9 New lead is a section heading, F8 aria-invalid on the
// checked fields, F23 one h1 on the hub's panels, F27 tracker connectors, F26 the source-down panel.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.93.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const WIDTHS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 700 },
];

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let estimator: Login;
let projectA = "";

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `r3-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Cream R3", "--email", owner.email, "--name", "R3 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const a = await ownerApi.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Inspect",
      nextActionDue: "2026-11-20",
      property: { addressLine: `${stamp % 10000} R3 Ct`, city: "Sioux Falls", lat: 43.5512, lng: -96.7312, locationSource: "manual_pin" },
    },
  });
  expect(a.ok()).toBe(true);
  projectA = (await a.json()).project.id;
  const read = await (await ownerApi.get(`/api/projects/${projectA}`)).json();
  const stages = [...read.stages].sort((x: any, y: any) => x.position - y.position);
  for (const [i, state] of [[2, "in_progress"], [4, "done"]] as const) {
    const res = await ownerApi.post(`/api/projects/${projectA}/stages/${stages[i].key}`, { data: { state, revision: stages[i].revision } });
    expect(res.ok(), `stage ${stages[i].key}: ${res.status()}`).toBe(true);
  }
  estimator = { email: `r3-est-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  const invite = await ownerApi.post("/api/members", { data: { email: estimator.email, name: "R3 Estimator", role: "estimator" } });
  expect(invite.status()).toBe(201);
  expect((await anon.post("/api/auth/reset-password", { data: { token: (await invite.json()).setPasswordToken, newPassword: estimator.password } })).ok()).toBe(true);
  await anon.dispose();
  await ownerApi.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = WIDTHS[0]!) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

async function ready(page: Page) {
  await page.waitForLoadState("networkidle");
}

async function noSideways(page: Page, label: string) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, `${label}: sideways scroll`).toBeLessThanOrEqual(0);
}

test("F1: each role lands on its own home from sign-in and from /", async ({ browser }) => {
  for (const [who, n, path, h1] of [
    [owner, 3, "/pipeline", "Projects at a glance"],
    [estimator, 4, "/map", "Map and properties"],
  ] as const) {
    const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(n) });
    const page = await ctx.newPage();
    await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    try {
      await page.goto("/sign-in");
      await ready(page);
      await page.getByLabel("Email").fill(who.email);
      await page.getByLabel("Password").fill(who.password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      await page.goto("/");
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
    } finally {
      await ctx.close();
    }
  }
});

test("F13: the sign-in display line and lede are the template's", async ({ browser }) => {
  for (const viewport of WIDTHS) {
    const ctx = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: client(5) });
    const page = await ctx.newPage();
    try {
      await page.goto("/sign-in");
      await ready(page);
      await expect(page.locator(".auth-head .display")).toHaveText("Your workday, organized.");
      await expect(page.locator(".auth-head .lede")).toHaveText("Projects, plans and paperwork in one place.");
      await noSideways(page, `sign-in ${viewport.width}`);
      await shot(page, `R3-signin-${viewport.width}`);
    } finally {
      await ctx.close();
    }
  }
});

test("F14: the Pipeline, Settings and New project h1s follow the templates", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto("/pipeline");
    await ready(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projects at a glance");
    await expect(page).toHaveTitle(/^Pipeline/);
    await page.goto("/settings");
    await ready(page);
    // Settings is the live office page since A49 (tests/e2e/a49-settings.spec.ts): its h1 is the design's own.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
    await expect(page).toHaveTitle(/^Settings/);
    await page.goto("/projects/new");
    await ready(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Create a project");
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link", { name: "Pipeline" })).toHaveAttribute("href", "/pipeline");
    await expect(crumbs).toContainText("Create project");
    await expect(page).toHaveTitle(/^New project/);
  } finally {
    await ctx.close();
  }
});

test("F9: the map's New lead form heading is a section heading", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 7);
  try {
    await page.goto("/map");
    await ready(page);
    await page.getByRole("button", { name: "New lead" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "New lead" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Map and properties");
  } finally {
    await ctx.close();
  }
});

test("F8: the typed pin and the password match mark their fields invalid and point at the message", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 8);
  try {
    await page.goto("/projects/new");
    await ready(page);
    const main = page.locator("main");
    await main.getByRole("radio", { name: /Add manually/ }).check();
    const lat = main.locator("#np-lat");
    const lng = main.locator("#np-lng");
    await lat.fill("200");
    await lng.fill("300");
    const line = main.locator(".field-error-line");
    await expect(line).toBeVisible();
    for (const f of [lat, lng]) {
      await expect(f).toHaveAttribute("aria-invalid", "true");
      const id = await f.getAttribute("aria-describedby");
      expect(id, "describedby").toBeTruthy();
      expect(id!.split(" ")).toContain((await line.getAttribute("id")) ?? "none");
    }
    await shot(page, "R3-newproject-pin-invalid");
    await lat.fill("43.55");
    await lng.fill("-96.7");
    await expect(line).toHaveCount(0);
    for (const f of [lat, lng]) {
      await expect(f).not.toHaveAttribute("aria-invalid", "true");
      await expect(f).not.toHaveAttribute("aria-describedby", /./);
    }
  } finally {
    await ctx.close();
  }

  const anon = await browser.newContext({ baseURL, extraHTTPHeaders: client(9) });
  const p = await anon.newPage();
  try {
    await p.goto("/set-password?token=not-a-real-token");
    await ready(p);
    await p.locator("#password").fill("longenough1");
    await p.locator("#again").fill("different22");
    await p.getByRole("button", { name: "Save password" }).click();
    const err = p.locator("form .error");
    await expect(err).toHaveText("The two passwords differ.");
    const again = p.locator("#again");
    await expect(again).toHaveAttribute("aria-invalid", "true");
    expect((await again.getAttribute("aria-describedby"))!.split(" ")).toContain((await err.getAttribute("id")) ?? "none");
    await shot(p, "R3-setpassword-mismatch");
    await p.locator("#again").fill("longenough1");
    await p.getByRole("button", { name: "Save password" }).click();
    await expect(p.locator("#again[aria-invalid=true]")).toHaveCount(0); // a matching retry clears it (the fake token then shows the expired panel)
  } finally {
    await anon.close();
  }
});

test("F23: the hub's panels carry the page's one h1", async ({ browser }) => {
  const e = await signedIn(browser, estimator, 10);
  try {
    await e.page.goto(`/projects/${projectA}`);
    // A15: Sales read every open job without amounts, so the hub shows (no "Permission needed" panel) with its one h1.
    await expect(e.page.getByRole("heading", { name: "Permission needed" })).toHaveCount(0);
    await expect(e.page.getByRole("heading", { level: 1 })).toHaveCount(1);
  } finally {
    await e.ctx.close();
  }
  const o = await signedIn(browser, owner, 11);
  try {
    await o.page.goto(`/projects/${randomUUID()}`);
    await expect(o.page.getByRole("heading", { name: "Project not found" })).toBeVisible();
    await expect(o.page.getByRole("heading", { level: 1 })).toHaveCount(1);
  } finally {
    await o.ctx.close();
  }
});

test("F27: a tracker connector is lit into a step that is done or in progress", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 12);
  try {
    await page.goto(`/projects/${projectA}`);
    await ready(page);
    const steps = page.locator('[data-testid="stage-tracker"] > li');
    await expect(steps).toHaveCount(8);
    const colours = await steps.evaluateAll((els) => els.map((el) => ({ state: el.getAttribute("data-state"), bg: getComputedStyle(el, "::before").backgroundColor })));
    const ACCENT = "rgb(195, 138, 41)";
    for (const [i, s] of colours.entries()) {
      if (i === 0) continue;
      const lit = s.state === "done" || s.state === "in_progress";
      if (lit) expect(s.bg, `step ${i} (${s.state}) connector`).toBe(ACCENT);
      else expect(s.bg, `step ${i} (${s.state}) connector`).not.toBe(ACCENT);
    }
    expect(colours.map((c) => c.state)).toContain("done");
    await shot(page, "R3-hub-1440");
  } finally {
    await ctx.close();
  }
});

test("F26: the source-down panel names the source and says what failed in its message", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 13);
  try {
    await page.route("https://tiles.openfreemap.org/planet", (r) => r.abort()); // the built-in style's tile source (its TileJSON) cannot be reached
    await page.goto("/map");
    const down = page.locator(".map-down");
    await expect(down.getByRole("heading", { name: "Source unavailable" })).toBeVisible({ timeout: 20000 });
    await expect(down.locator(".state-message")).toHaveText("Map preview unavailable");
    const detail = down.locator(".map-down-detail");
    await expect(detail).toContainText("The property list still works");
    expect(await detail.evaluate((el) => getComputedStyle(el).fontWeight)).toBe("400");
    await shot(page, "R3-map-down-1440");
  } finally {
    await ctx.close();
  }
});

test("the Planned page's back link leads to the role's home (final check, 2026-11-08)", async ({ browser }) => {
  // An Estimator is refused on /pipeline, so "Back to Pipeline" would send them to a locked panel.
  for (const [who, n, href, name] of [
    [estimator, 14, "/map", "Back to Maps"],
    [owner, 15, "/pipeline", "Back to Pipeline"],
  ] as const) {
    const { ctx, page } = await signedIn(browser, who, n);
    try {
      await page.goto("/planned/dashboard");
      await expect(page.getByRole("heading", { level: 1, name: "Dashboard" })).toBeVisible();
      const back = page.getByTestId("planned-back");
      await expect(back).toHaveAttribute("href", href);
      await expect(back).toHaveText(name);
      await page.goto("/planned/no-such-item");
      await expect(page.getByTestId("planned-back")).toHaveAttribute("href", href);
    } finally {
      await ctx.close();
    }
  }
});
