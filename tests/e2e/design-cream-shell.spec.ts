import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// Design draft 1 (Cream), stage 0, as far as it still has pages (the old Cream office shell, its sidebar, top bar and sheet, was retired
// 2026-12-14: no route draws it, and its own look and links went with it). What stays: the Pipeline holds at 1440, 390 and 320 px with no
// sideways scroll; the office nav marks Pipeline current on a job's pages; every old Planned address goes to a live page or answers 404;
// Crew lands on /crew from an office address with no office controls. With DESIGN_SHOTS_DIR set, the crew screens are saved as
// full-page screenshots. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("design-cream-shell");
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const COMPANY = "E2E Cream Roofing";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 568 },
];

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let crew: Login;
let projectId = "";

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `cream-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "Cream Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const created = await ownerApi.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Inspect",
      nextActionDue: "2026-11-20",
      property: { addressLine: `${stamp % 10000} Cream Ct`, city: "Sioux Falls", lat: 43.5512, lng: -96.7312, locationSource: "manual_pin" },
    },
  });
  expect(created.ok()).toBe(true);
  const body = await created.json();
  projectId = body.project.id;
  crew = { email: `cream-crew-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-crew` };
  const invite = await (await ownerApi.post("/api/members", { data: { email: crew.email, name: "Cream Crew", role: "crew" } })).json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: invite.setPasswordToken, newPassword: crew.password } })).ok()).toBe(true);
  await anon.dispose();
  await ownerApi.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = VIEWPORTS[0]!) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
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
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  }, scope);
}

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
}

test("the Pipeline holds at 1440, 390 and 320 px: no sideways scroll", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    // A27a: the Pipeline is the office shell's page: no sideways scroll at any of the three widths (its 48 px controls are the pixel gate's).
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto("/pipeline");
      await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
      await expect(page.getByText("Loading the jobs…")).toHaveCount(0);
      await page.waitForTimeout(150);
      const m = await layout(page, "main");
      expect(m.scrollWidth, `pipeline at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    }
  } finally {
    await ctx.close();
  }
});

test("the office nav marks the right item current on the job's pages, the Pipeline and Tools", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    const nav = page.getByRole("navigation", { name: "Main" });
    // A28: /projects/:id is the Overview in the new office shell (tests/e2e/a28-project.spec.ts); the same holds for the Measure tab (A30, tests/e2e/a30-measure.spec.ts).
    for (const path of [`/projects/${projectId}/quote`, `/projects/${projectId}/agreement`, `/projects/${projectId}/payments`]) {
      await page.goto(path);
      // A31a: the Quote page is in the new office shell: the "Main" nav's Pipeline link is the one current item (A33d2: the Agreement page too).
      await expect(nav.getByRole("link", { name: "Pipeline" })).toBeAttached();
      const current = nav.locator('[aria-current="page"]');
      await expect(current, `${path}: one current item`).toHaveCount(1);
      await expect(current, `${path}: current item`).toHaveText("Pipeline");
    }
    // A27a: the Pipeline is in the office shell, whose nav is the design's: its Pipeline link is the one current item.
    await page.goto("/pipeline");
    await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Pipeline");
    // A23: /tools is an office page too: its Tools link is the one current item.
    await page.goto("/tools");
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Tools");
  } finally {
    await ctx.close();
  }
});

test("every old Planned address goes to a live page or answers 404", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    // 2026-12-14 (Carson): no parked or "planned" pages for the Owner. Aerial leads to Maps, where the aerial photo is shown.
    await page.goto("/planned/aerial");
    await expect(page).toHaveURL(/\/maps$/);
    // A51 step 1: Documents is the live Index's Documents tab (A47), and its old Planned address goes there too.
    await page.goto("/planned/documents");
    await expect(page).toHaveURL(/\/index#tab=documents$/);
    await page.goto("/planned/team");
    await expect(page).toHaveURL(/\/team(\/customers)?$/);
    // An item no table row names is the 404 page on the new base styles, with a way home.
    expect((await page.goto("/planned/nothing-here"))?.status()).toBe(404);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("404 Not found");
    await expect(page.getByRole("link", { name: "Back to the Dashboard" })).toHaveAttribute("href", "/");
  } finally {
    await ctx.close();
  }
});

test("Crew on an office address (/pipeline) lands on /crew, with no + Project, Pipeline or Settings, and no sideways scroll at 390 or 320 px", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, crew, 9);
  try {
    await page.goto("/pipeline");
    await expect(page).toHaveURL(/\/crew$/);
    await expect(page.locator(".crew-app")).toBeVisible();
    await expect(page.getByRole("link", { name: "+ Project" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Pipeline" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    for (const viewport of VIEWPORTS.slice(1)) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(150);
      const m = await layout(page, ".crew-bar");
      expect(m.scrollWidth, `crew at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
      await shot(page, `crew-${viewport.width}`);
    }
  } finally {
    await ctx.close();
  }
});
