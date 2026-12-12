import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), stage 0: the office shell from Carson's templates 1, 20 and 26 (design-system.md section 4;
// restyle-plan.md "Playwright checks"). At 1440 x 900, 390 x 844 and 320 x 568: no sideways scroll and every visible
// shell control 48 x 48 or larger. The right sidebar item is current on every route; the six Planned items lead to
// /planned/<item>, which names its task; the collapsed rail survives a reload; the phone sheet opens and closes;
// tabbing shows the 2 px focus outline; Crew lands on /crew with no office controls. With DESIGN_SHOTS_DIR set, each
// screen is saved as a full-page screenshot. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.95.${n}.${RUN}` });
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
let propertyId = "";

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
  propertyId = body.project.property_id ?? body.property?.id;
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

// The sidebar is in the page (on a phone it waits, hidden, as the sheet)
const ready = async (page: Page) => {
  await expect(page.locator("#sidebar [data-nav=pipeline]")).toBeAttached();
  // and the session check has answered: the loading panel is gone
  await expect(page.locator(".state-loading")).toHaveCount(0);
};

test("the shell holds at 1440, 390 and 320 px: no sideways scroll, every control 48 px or more", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    for (const [name, path, scope] of [
      ["map", "/map", "#sidebar, #topbar, .app-head"],
      ["planned-aerial", "/planned/aerial", "#sidebar, #topbar, .app-head, main"],
    ] as const) {
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await ready(page);
        await expect(page.locator(".app-head .company, .topbar .company-name").filter({ visible: true })).toHaveText(COMPANY);
        await page.waitForTimeout(150);
        const m = await layout(page, scope);
        expect(m.scrollWidth, `${name} at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
        expect(m.controls, `${name} at ${viewport.width}: controls measured`).toBeGreaterThan(0);
        expect(m.small, `${name} at ${viewport.width} px: controls under 48 px`).toEqual([]);
        await shot(page, `shell-${name}-${viewport.width}`);
      }
    }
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
    // The open phone sheet and the collapsed rail measure the same way.
    await page.setViewportSize(VIEWPORTS[1]!);
    await page.goto("/map");
    await ready(page);
    await page.getByRole("button", { name: "Open menu" }).click();
    await expect(page.locator("#sidebar")).toBeVisible();
    const sheet = await layout(page, "#sidebar");
    expect(sheet.small, "phone sheet: controls under 48 px").toEqual([]);
    await shot(page, "shell-sheet-390");
  } finally {
    await ctx.close();
  }
});

test("the right sidebar item is current on every route; Pricebook sits under Settings and the crew page is not an office item", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    const nav = page.getByRole("navigation", { name: "Main" });
    for (const [path, item] of [
      ["/map", "maps"],
      [`/properties/${propertyId}`, "maps"],
      // A28: /projects/:id is the Overview in the new office shell (tests/e2e/a28-project.spec.ts), not the old shell this test reads; the same holds for the Measure tab (A30, tests/e2e/a30-measure.spec.ts).
      [`/projects/${projectId}/quote`, "pipeline"],
      [`/projects/${projectId}/agreement`, "pipeline"],
      [`/projects/${projectId}/payments`, "pipeline"],
      // The Dashboard and Productivity are live pages now: their Planned pages redirect (debug-nav-guard), so the still-planned items carry this check.
      ["/planned/aerial", "aerial"],
      ["/planned/documents", "documents"],
    ] as const) {
      await page.goto(path);
      const current = nav.locator('[aria-current="page"]');
      if (path.endsWith("/quote") || path.endsWith("/payments")) {
        // A31a: the Quote page is in the new office shell. Old: `#sidebar [data-nav=pipeline]` attached and `data-nav` on the current item; new: the "Main" nav's Pipeline link is the one current item.
        await expect(nav.getByRole("link", { name: "Pipeline" })).toBeAttached();
        await expect(current, `${path}: one current item`).toHaveCount(1);
        await expect(current, `${path}: current item`).toHaveText("Pipeline");
        continue;
      }
      await ready(page);
      await expect(current, `${path}: one current item`).toHaveCount(1);
      await expect(current, `${path}: current item`).toHaveAttribute("data-nav", item);
    }
    // A27a: the Pipeline is in the office shell, whose nav is the design's: its Pipeline link is the one current item.
    await page.goto("/pipeline");
    await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Pipeline");
    // A23: /tools is an office page too (its nav has no data-nav): its Tools link is the one current item.
    await page.goto("/tools");
    await expect(nav.locator('[aria-current="page"]')).toHaveText("Tools");
    await page.goto("/map");
    await ready(page);
    // Eight items in Carson's order; no Pricebook or Crew view among them.
    await expect(nav.locator(".nav-items .nav-item .nav-label")).toHaveText(["Dashboard", "Pipeline", "Maps", "Tools", "Aerial Imagery", "Documents", "Productivity", "Settings"]);
    await expect(nav.getByRole("link", { name: /Pricebook|Crew view/ })).toHaveCount(0);
    // "+ Project" opens the New lead sheet through /pipeline?new=lead (A29); the pricebook drops it (template 18).
    await page.goto("/map");
    await ready(page);
    await expect(page.getByRole("link", { name: "+ Project" }).filter({ visible: true })).toHaveAttribute("href", "/pipeline?new=lead");
    // While the session is checked, the page says it is loading (the server renders the panel before any request).
    const html = await (await page.request.get("/map")).text();
    expect(html).toContain("Loading your records...");
  } finally {
    await ctx.close();
  }
});

test("each Planned item leads to /planned/<item>, which names its task and shows no mock data", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    const nav = page.getByRole("navigation", { name: "Main" });
    // Dashboard and Productivity are live pages (debug-nav-guard): only the two items not built stay Planned.
    const expected: Record<string, [string, string]> = {
      aerial: ["Aerial Imagery", "Backed by T16"],
      documents: ["Documents", "Not in the plan: Carson decides"],
    };
    await page.goto("/map");
    await ready(page);
    for (const [key, [label, task]] of Object.entries(expected)) {
      const link = nav.locator(`[data-nav=${key}]`);
      await expect(link).toHaveAttribute("href", `/planned/${key}`);
      await expect(link).toHaveClass(/planned/);
      await expect(link.locator(".planned-chip")).toHaveText("Planned");
      await link.click();
      await expect(page).toHaveURL(new RegExp(`/planned/${key}$`));
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(label);
      await expect(page.getByTestId("planned-task")).toHaveText(task);
      // An honest page: no table, no form control, no figure.
      await expect(page.locator("main table, main input, main select, main textarea")).toHaveCount(0);
      await expect(page.locator("main")).not.toContainText("$");
    }
    // The live items are not marked Planned.
    for (const key of ["dashboard", "pipeline", "maps", "tools", "productivity", "settings"]) await expect(nav.locator(`[data-nav=${key}] .planned-chip`)).toHaveCount(0);
    // The Dashboard and Productivity entries lead to the live pages, "/" and "/reports", and are not Planned links.
    for (const [key, to] of [["dashboard", "/"], ["productivity", "/reports"]] as const) {
      const live = nav.locator(`[data-nav=${key}]`);
      await expect(live).toHaveAttribute("href", to);
      await expect(live).not.toHaveClass(/planned/);
    }
    // Their old Planned addresses redirect to the live pages.
    await page.goto("/planned/dashboard");
    await expect(page).toHaveURL(/:\d+\/$/);
    await page.goto("/planned/productivity");
    await expect(page).toHaveURL(/\/reports$/);
    await page.goto("/planned/nothing-here");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Not found");
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
      await page.goto("/planned/aerial");
      await ready(page);
      await shot(page, `planned-aerial-${width}`);
    }
  } finally {
    await ctx.close();
  }
});

test("the collapsed rail is remembered across a reload and every item keeps its name", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto("/map");
    await ready(page);
    await page.getByRole("button", { name: "Hide navigation" }).click();
    await expect(page.locator(".app")).toHaveClass(/collapsed/);
    await page.reload();
    await ready(page);
    const show = page.getByRole("button", { name: "Show navigation" });
    await expect(show).toBeVisible();
    await expect(show).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator(".app")).toHaveClass(/collapsed/);
    const nav = page.getByRole("navigation", { name: "Main" });
    for (const name of ["Pipeline", "Maps", "Settings"]) await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Aerial Imagery Planned" })).toBeVisible();
    await expect(nav.getByRole("button", { name: "Export records and photos" })).toBeVisible();
    const m = await layout(page, "#sidebar, .app-head");
    expect(m.small, "collapsed rail: controls under 48 px").toEqual([]);
    expect((await page.locator("#sidebar").boundingBox())!.width).toBeLessThanOrEqual(73);
    await shot(page, "shell-collapsed-1440");
    // The tooltip names the button on focus.
    await show.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    expect(await show.evaluate((el) => getComputedStyle(el, "::after").content)).toBe('"Show navigation"');
    await show.click();
    await expect(page.getByRole("button", { name: "Hide navigation" })).toBeVisible();
    await page.reload();
    await ready(page);
    await expect(page.locator(".app")).not.toHaveClass(/collapsed/);
  } finally {
    await ctx.close();
  }
});

test("on a phone the menu opens the sheet; Escape and a link close it", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 7, VIEWPORTS[1]);
  try {
    await page.goto("/map"); // A27a, A49: /pipeline and /settings are in the office shell now
    await ready(page);
    const sidebar = page.locator("#sidebar");
    const menu = page.getByRole("button", { name: "Open menu" });
    await expect(sidebar).toBeHidden();
    await expect(page.locator(".topbar .company-name")).toHaveText(COMPANY);
    await menu.click();
    await expect(sidebar).toBeVisible();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
    await expect(sidebar.getByRole("link", { name: "+ Project" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sidebar).toBeHidden();
    await expect(menu).toBeFocused();
    await menu.click();
    await page.getByRole("button", { name: "Close menu" }).click();
    await expect(sidebar).toBeHidden();
    // A link closes the sheet. The Maps entry now leaves the old shell (maps-retire step 1), so the link under test is the
    // Aerial Imagery entry on its own planned page: the same old-shell page and the same path, so only the link's click can close the sheet.
    await page.goto("/planned/aerial");
    await ready(page);
    await expect(sidebar).toBeHidden();
    await menu.click();
    await expect(sidebar).toBeVisible();
    await sidebar.locator('[data-nav="aerial"]').click();
    await expect(page).toHaveURL(/\/planned\/aerial$/);
    await expect(sidebar).toBeHidden();
    // And the Maps entry goes to the new Maps page.
    await menu.click();
    await expect(sidebar).toBeVisible();
    await sidebar.getByRole("link", { name: "Maps", exact: true }).click();
    await expect(page).toHaveURL(/\/maps$/);
  } finally {
    await ctx.close();
  }
});

test("tabbing through the shell shows a 2 px focus outline on every control", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 8);
  try {
    await page.goto("/map"); // A27a, A49: /pipeline and /settings are in the office shell now
    await ready(page);
    await page.locator("body").focus();
    const seen: string[] = [];
    for (let i = 0; i < 18; i++) {
      await page.keyboard.press("Tab");
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const s = getComputedStyle(el);
        return { name: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30), inShell: !!el.closest("#sidebar, .app-head"), style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor };
      });
      if (!f || !f.inShell) continue;
      seen.push(f.name);
      expect(f.style, `${f.name}: outline style`).toBe("solid");
      expect(f.width, `${f.name}: outline width`).toBe("2px");
      expect(f.color, `${f.name}: outline colour is --focus`).toBe("rgb(122, 79, 16)");
    }
    expect(seen.length).toBeGreaterThanOrEqual(10);
  } finally {
    await ctx.close();
  }
});

test("Crew on /map lands on /crew, with no + Project, Pipeline or Settings, and no sideways scroll at 390 or 320 px", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, crew, 9);
  try {
    await page.goto("/map");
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
