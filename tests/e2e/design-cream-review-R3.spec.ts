import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// Design draft 1 (Cream), review fixes R3: the front door, sign-in, the four new screens, the forms and the map's down
// panel. F1 landing by role, F13 sign-in words, F14 page h1s, F9 New lead is a section heading, F8 aria-invalid on the
// checked fields, F23 one h1 on the hub's panels, F27 tracker connectors, F26 the source-down panel.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("design-cream-review-R3");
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
    [owner, 3, "/", "Dashboard"], // A26: the Owner/Admin signs in to the Dashboard (the Pipeline stays the Project manager's and General contractor's home)
    [estimator, 4, "/maps", "Maps"],
  ] as const) {
    const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(n) });
    const page = await ctx.newPage();
    await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    try {
      await page.goto("/sign-in");
      await ready(page);
      await page.getByLabel("Email").fill(who.email);
      await page.getByLabel("Password", { exact: true }).fill(who.password);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      // A25a: the owner's / is the Dashboard; Sales (estimator) are still sent to Maps.
      await page.goto("/");
      if (who === owner) {
        await expect(page).toHaveURL(/:\d+\/$/);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
      } else {
        await expect(page).toHaveURL(new RegExp(`${path}$`));
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(h1);
      }
    } finally {
      await ctx.close();
    }
  }
});

test("F14: the Pipeline and Settings h1s follow the templates", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto("/pipeline");
    await ready(page);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Pipeline"); // A27a: the new page's h1 is the design's
    await expect(page).toHaveTitle(/^Pipeline/);
    await page.goto("/settings");
    await ready(page);
    // Settings is the live office page since A49 (tests/e2e/a49-settings.spec.ts): its h1 is the design's own.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Settings");
    await expect(page).toHaveTitle(/^Settings/);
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

// A29: the typed-pin half of F8 tested /projects/new (retired); New lead (P-15) takes an address, and its fields are covered by tests/e2e/a29-lead.spec.ts.
test("F8: the password match marks its field invalid and points at the message", async ({ browser }) => {
  const anon = await browser.newContext({ baseURL, extraHTTPHeaders: client(9) });
  const p = await anon.newPage();
  try {
    await p.goto("/set-password?token=not-a-real-token");
    await ready(p);
    await p.locator("#pg-n1").fill("longenough1");
    await p.locator("#pg-n2").fill("different22");
    await p.getByRole("button", { name: "Save", exact: true }).click();
    await expect(p.locator("#pg-err")).toHaveText("The two passwords differ. Type the same password twice.");
    const again = p.locator("#pg-n2");
    await expect(again).toHaveAttribute("aria-invalid", "true");
    await p.locator("#pg-n2").fill("longenough1");
    await expect(p.locator("#pg-n2[aria-invalid=true]")).toHaveCount(0); // typing in the named field clears the mark
    await p.getByRole("button", { name: "Save", exact: true }).click();
    await expect(p.locator("#pg-err")).toHaveText("This link is used up or expired. Ask Carson for a new invite."); // the fake token shows the old-invite view
  } finally {
    await anon.close();
  }
});

test("F23: the job page's panels carry the page's one h1 (A28: the Overview's permission panel)", async ({ browser }) => {
  const e = await signedIn(browser, estimator, 10);
  try {
    await e.page.goto(`/projects/${projectA}`);
    // A15: Sales read every open job without amounts, so the page shows (no "Permission needed" panel) with its one h1.
    await expect(e.page.getByRole("heading", { level: 1 })).toHaveCount(1);
    await expect(e.page.getByRole("heading", { name: "Permission needed" })).toHaveCount(0);
    // ... and no customer amount on it (the old hub's "no figure" line, kept for the job page).
    await expect(e.page.locator("#sv-main")).not.toContainText("$");
  } finally {
    await e.ctx.close();
  }
  const o = await signedIn(browser, owner, 11);
  try {
    await o.page.goto(`/projects/${randomUUID()}`);
    await expect(o.page.getByRole("heading", { name: "Job not found" })).toBeVisible();
    await expect(o.page.getByRole("heading", { level: 1 })).toHaveCount(1);
  } finally {
    await o.ctx.close();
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

test("an old Planned address goes to its live page, or the 404 page with a way home (2026-12-14)", async ({ browser }) => {
  // The Planned page is gone: Aerial leads to Maps; an item no table row names is the 404 page, whose link leads to the Dashboard for every role.
  for (const [who, n] of [
    [estimator, 14],
    [owner, 15],
  ] as const) {
    const { ctx, page } = await signedIn(browser, who, n);
    try {
      await page.goto("/planned/aerial");
      await expect(page).toHaveURL(/\/maps$/);
      expect((await page.goto("/planned/no-such-item"))?.status()).toBe(404);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("404 Not found");
      await expect(page.getByRole("link", { name: "Back to the Dashboard" })).toHaveAttribute("href", "/");
    } finally {
      await ctx.close();
    }
  }
});

