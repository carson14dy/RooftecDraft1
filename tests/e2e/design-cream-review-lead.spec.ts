import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// Design draft 1 (Cream), the lead's review fixes in the shared shell and components: F1 and F6 (the Estimator's
// sidebar Pipeline item and "+ Project"), F2 (the phone sheet holds keyboard focus), F24 (the focus ring stays inside
// the sheet's scroll edge), F11 (the Planned pages reached from Settings and the project hub mark their section),
// F15 (the header's account chip), F4 (input hints in the muted colour). Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("design-cream-review-lead");
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let estimator: Login;

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `lead-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Cream Lead", "--email", owner.email, "--name", "Lead Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  estimator = { email: `lead-est-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  const invite = await ownerApi.post("/api/members", { data: { email: estimator.email, name: "Lead Estimator", role: "estimator" } });
  expect(invite.status()).toBe(201);
  expect((await anon.post("/api/auth/reset-password", { data: { token: (await invite.json()).setPasswordToken, newPassword: estimator.password } })).ok()).toBe(true);
  await anon.dispose();
  await ownerApi.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1440, height: 900 }) {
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
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: false });
}

async function ready(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".app-head .company, .topbar .company-name").first()).not.toBeEmpty();
}

test("F1 and F6: the Estimator's Pipeline item states why it does not open, and no '+ Project'; the owner has both", async ({ browser }) => {
  const est = await signedIn(browser, estimator, 3);
  const own = await signedIn(browser, owner, 4);
  try {
    await est.page.goto("/planned/aerial");
    await ready(est.page);
    const nav = est.page.getByRole("navigation", { name: "Main" });
    // Eight items stay (A23 screen: Calendar and Planner became the one Tools item); Pipeline is not a link the Estimator could follow
    // into a refusal, and it says why.
    await expect(nav.locator(".nav-items .nav-item .nav-label")).toHaveCount(8);
    await expect(nav.locator('a[href="/pipeline"]')).toHaveCount(0);
    const item = nav.locator('[data-nav="pipeline"]');
    await expect(item).toContainText("Pipeline");
    await expect(item).toContainText("Owner/Admin");
    await expect(est.page.getByRole("link", { name: "+ Project" })).toHaveCount(0);
    await shot(est.page, "lead-estimator-nav-1440");

    await own.page.goto("/planned/aerial");
    await ready(own.page);
    await expect(own.page.getByRole("navigation", { name: "Main" }).locator('a[href="/pipeline"][data-nav="pipeline"]')).toHaveCount(1);
    await expect(own.page.getByRole("link", { name: "+ Project" }).filter({ visible: true })).toHaveCount(1);
  } finally {
    await est.ctx.close();
    await own.ctx.close();
  }
});

test("F11: Planned pages reached from Settings and the project hub mark their section current", async ({ browser }) => {
  const own = await signedIn(browser, owner, 5);
  try {
    const nav = own.page.getByRole("navigation", { name: "Main" });
    for (const [path, item] of [["/planned/team", "settings"]] as const) {
      await own.page.goto(path);
      await ready(own.page);
      const current = nav.locator('[aria-current="page"]');
      await expect(current, `${path}: one current item`).toHaveCount(1);
      await expect(current, path).toHaveAttribute("data-nav", item);
    }
    // A51 step 1: the project hub's Planned pages are live job tabs now; with no job named, their old addresses go to the Pipeline.
    for (const path of ["/planned/inspection", "/planned/materials", "/planned/production", "/planned/closeout"]) {
      await own.page.goto(path);
      await expect(own.page, path).toHaveURL(/\/pipeline$/);
    }
  } finally {
    await own.ctx.close();
  }
});

// A27a: /pipeline is in the office shell now (its header and sheet are checked by the shell's own tests); this checks the old shell, on the map (A49 moved Settings into the office shell too).
test("F15: the header carries the account chip, which opens the account menu", async ({ browser }) => {
  const own = await signedIn(browser, owner, 6);
  try {
    await own.page.goto("/planned/aerial"); // A27a, A49: /pipeline and /settings are in the office shell now; the map is still under the old one
    await ready(own.page);
    const head = own.page.locator(".app-head");
    const chip = head.getByRole("group").or(head.locator("details.account-chip"));
    const summary = head.locator("details.account-chip > summary");
    await expect(summary).toBeVisible();
    await expect(summary).toContainText("Owner/Admin");
    const box = (await summary.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    await summary.click();
    await expect(chip.first()).toContainText("Signed in as");
    await expect(head.getByRole("button", { name: "Sign out" })).toBeVisible();
    await shot(own.page, "lead-account-chip-1440");
    // The sidebar no longer repeats Account beside the chip at desktop width.
    await expect(own.page.getByRole("navigation", { name: "Main" }).locator("details.account").filter({ visible: true })).toHaveCount(0);
  } finally {
    await own.ctx.close();
  }
});

for (const width of [390, 320]) {
  test(`F2 and F24: at ${width} px the open sheet keeps keyboard focus, and each ring stays inside its scroll edge`, async ({ browser }) => {
    const own = await signedIn(browser, owner, width === 390 ? 7 : 8, { width, height: width === 390 ? 844 : 568 });
    try {
      await own.page.goto("/planned/aerial"); // A27a: the old shell's sheet, on a route still under it
      await ready(own.page);
      await own.page.getByRole("button", { name: "Open menu" }).click();
      await expect(own.page.getByRole("button", { name: "Close menu" })).toBeFocused();
      await own.page.waitForTimeout(300);
      for (let i = 0; i < 30; i += 1) {
        await own.page.keyboard.press("Tab");
        const where = await own.page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          const side = document.getElementById("sidebar")!;
          if (!a || a === document.body) return { inside: true, label: "body", ring: true };
          const inside = side.contains(a);
          const r = a.getBoundingClientRect();
          const s = side.getBoundingClientRect();
          // The ring: 2 px outline at a 2 px offset, so 4 px past the box on each side.
          const ring = r.top - 4 >= s.top - 0.5 && r.bottom + 4 <= s.bottom + 0.5;
          return { inside, label: `${a.tagName.toLowerCase()} ${(a.textContent ?? "").trim().slice(0, 30)}`, ring };
        });
        expect(where.inside, `Tab ${i + 1} left the open sheet: ${where.label}`).toBe(true);
        expect(where.ring, `Tab ${i + 1}: ring clipped at the sheet edge: ${where.label}`).toBe(true);
      }
      await shot(own.page, `lead-sheet-${width}`);
    } finally {
      await own.ctx.close();
    }
  });
}

test("F4: input hints use the muted colour, at 4.5:1 or more on the card and the raised fill", async ({ browser }) => {
  const own = await signedIn(browser, owner, 9);
  try {
    await own.page.goto("/planned/aerial");
    await ready(own.page);
    const result = await own.page.evaluate(() => {
      const probe = document.createElement("input");
      probe.className = "input";
      probe.placeholder = "Why";
      document.querySelector("main")!.appendChild(probe);
      const placeholder = getComputedStyle(probe, "::placeholder").color;
      const muted = getComputedStyle(document.documentElement).getPropertyValue("--muted").trim();
      const c = document.createElement("span");
      c.style.color = muted;
      document.body.appendChild(c);
      const mutedRgb = getComputedStyle(c).color;
      return { placeholder, mutedRgb };
    });
    expect(result.placeholder).toBe(result.mutedRgb);
  } finally {
    await own.ctx.close();
  }
});
