import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), stage 7: the Project overview hub (template 10) and the project tab bar (templates 17, 24).
// At 1440 x 900 and 390 x 844: no sideways scroll, every control 48 x 48 or larger, text contrast, the 2 px focus
// outline. Rule checks: each stage shows its own stored state; an unknown due date reads "unknown"; the hub carries no
// figure; the Planned tiles lead to /planned/<item>; Payments shows for the Owner/Admin only; the trio reads "Not
// recorded" with T15; one aria-current link on every project route; the Estimator sees the permission panel.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.87.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const COMPANY = "E2E Cream Hub";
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
let projectA = "";
let projectB = "";

// The server requires a due date on every open Project (next_action_due is not null), so a hub with no due date cannot
// be seeded. B's response is rewritten in the browser to carry none: the hub must read "unknown", never invent a date.
async function withoutDueDate(page: Page, id: string) {
  await page.route(new RegExp(`/api/projects/${id}$`), async (route) => {
    const res = await route.fetch();
    await route.fulfill({ response: res, json: { ...(await res.json()), next_action_due: null } });
  });
}

const projectBody = (stamp: number, label: string, due: string) => ({
  idempotencyKey: randomUUID(),
  workType: "replacement",
  leadSource: "referral",
  nextAction: "Inspect",
  nextActionDue: due,
  property: { addressLine: `${stamp % 10000} Hub ${label} Ct`, city: "Sioux Falls", lat: 43.5512, lng: -96.7312, locationSource: "manual_pin" },
});

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `hub-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "Hub Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);

  const a = await ownerApi.post("/api/projects", { data: projectBody(stamp, "A", "2026-11-20") });
  expect(a.ok()).toBe(true);
  projectA = (await a.json()).project.id;
  const b = await ownerApi.post("/api/projects", { data: projectBody(stamp + 1, "B", "2026-11-21") });
  expect(b.ok()).toBe(true);
  projectB = (await b.json()).project.id;
  // A: the fifth stage by position is done, the fourth is not (each status is its own, invariant 10); the third is in progress.
  const read = await (await ownerApi.get(`/api/projects/${projectA}`)).json();
  const stages = [...read.stages].sort((x: any, y: any) => x.position - y.position);
  for (const [i, state] of [[2, "in_progress"], [4, "done"]] as const) {
    const res = await ownerApi.post(`/api/projects/${projectA}/stages/${stages[i].key}`, { data: { state, revision: stages[i].revision } });
    expect(res.ok(), `stage ${stages[i].key}: ${res.status()}`).toBe(true);
  }

  estimator = { email: `hub-est-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  const invite = await ownerApi.post("/api/members", { data: { email: estimator.email, name: "Hub Estimator", role: "estimator" } });
  expect(invite.status()).toBe(201);
  const invited = await invite.json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: estimator.password } })).ok()).toBe(true);
  // A15: Sales read a job's measurements and quote only on a job they sold; the Estimator of this file sold project A (the Owner entered it).
  expect((await ownerApi.post(`/api/projects/${projectA}/sold-by`, { data: { userId: invited.member.user_id } })).ok()).toBe(true);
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

/** Sideways scroll, and every visible control in `scope` under 48 x 48. */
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
      .filter((el) => !el.closest(".project-tabs"))
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  }, scope);
}

/** WCAG contrast of every visible text node in main: 4.5, or 3.0 for text of 24 px or more (19 px bold). */
async function contrast(page: Page) {
  return page.evaluate(() => {
    const lum = (c: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(c[0]!) + 0.7152 * f(c[1]!) + 0.0722 * f(c[2]!);
    };
    const parse = (s: string) => (s.match(/[\d.]+/g) ?? []).map(Number);
    const bgOf = (el: Element | null) => {
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c.length >= 3 && (c[3] ?? 1) > 0) return c;
      }
      return [255, 255, 255];
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const el = n.parentElement;
      if (!text || !el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const s = getComputedStyle(el);
      const fg = parse(s.color);
      const bg = bgOf(el);
      const a = fg[3] ?? 1;
      const mix = [0, 1, 2].map((i) => fg[i]! * a + bg[i]! * (1 - a));
      const [l1, l2] = [lum(mix), lum(bg)];
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(s.fontSize);
      const large = size >= 24 || (size >= 19 && Number(s.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) bad.push(`"${text.slice(0, 30)}" ${ratio.toFixed(2)}:1 at ${size}px`);
    }
    return bad;
  });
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

test("the hub and the tab bar hold at 1440 and 390 px: layout, contrast, focus outline, current nav item", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await withoutDueDate(page, projectB);
    for (const [name, path] of [
      ["hub-a", `/projects/${projectA}`],
      ["hub-b", `/projects/${projectB}`],
      ["measurements", `/projects/${projectA}/measurements`],
      ["quote", `/projects/${projectA}/quote`],
      ["agreement", `/projects/${projectA}/agreement`],
    ] as const) {
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize(viewport);
        await page.goto(path);
        await ready(page);
        await expect(page.getByRole("navigation", { name: "Project sections" })).toBeVisible();
        await page.waitForTimeout(200);
        const scope = name.startsWith("hub") ? "main" : ".project-tabs";
        const m = await layout(page, scope);
        expect(m.scrollWidth, `${name} at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
        expect(m.controls, `${name} at ${viewport.width}: controls measured`).toBeGreaterThan(0);
        expect(m.small, `${name} at ${viewport.width} px: controls under 48 px`).toEqual([]);
        if (name.startsWith("hub")) expect(await contrast(page), `${name} at ${viewport.width} px: text under the contrast floor`).toEqual([]);
        await expect(page.locator('#sidebar [aria-current="page"]')).toHaveAttribute("data-nav", "pipeline");
        // Exactly one current tab.
        await expect(page.getByRole("navigation", { name: "Project sections" }).locator('[aria-current="page"]')).toHaveCount(1);
        await shot(page, `7-${name}-ready-${viewport.width}`);
      }
    }
    // Tabbing through main: every control shows the 2 px --focus outline.
    await page.setViewportSize(VIEWPORTS[0]!);
    await page.goto(`/projects/${projectA}`);
    await ready(page);
    await page.locator("body").focus();
    let seen = 0;
    for (let i = 0; i < 40 && seen < 12; i++) {
      await page.keyboard.press("Tab");
      const f = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body || !el.closest("main")) return null;
        const s = getComputedStyle(el);
        return { name: (el.textContent ?? "").trim().slice(0, 30), style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor };
      });
      if (!f) continue;
      seen += 1;
      expect(f.style, `${f.name}: outline style`).toBe("solid");
      expect(f.width, `${f.name}: outline width`).toBe("2px");
      expect(f.color, `${f.name}: outline colour`).toBe("rgb(122, 79, 16)");
    }
    expect(seen, "controls reached in main").toBeGreaterThanOrEqual(10);
  } finally {
    await ctx.close();
  }
});

test("each stage shows its own stored state; unknown stays unknown; no figure; trio and Planned tiles", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(`/projects/${projectA}`);
    await ready(page);
    const steps = page.locator('[data-testid="stage-tracker"] > li');
    await expect(steps).toHaveCount(8);
    // The fifth by position is done and the fourth is not: each from its own state, by its accessible text.
    await expect(steps.nth(4)).toContainText(/: done/);
    await expect(steps.nth(3)).toContainText(/: not started/);
    await expect(steps.nth(3)).not.toContainText(/: done/);
    await expect(steps.nth(2)).toContainText(/current/);
    await expect(page.getByTestId("stat-stage")).toContainText("Quote");
    // The hub formats the stored date as the Pipeline list does (lead review).
    await expect(page.getByTestId("stat-next")).toContainText("Due Nov 20, 2026");
    await expect(page.getByTestId("stat-person")).toContainText("You");
    await expect(page.getByText("stage names proposed")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hub A Ct");
    await expect(page.getByRole("link", { name: "Pipeline", exact: true }).first()).toHaveAttribute("href", "/pipeline");
    // No figure of any kind.
    await expect(page.locator("main")).not.toContainText("$");
    // The trio.
    const trio = page.locator(".hub-trio .hub-stat");
    await expect(trio).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      await expect(trio.nth(i)).toContainText("Not recorded");
      await expect(trio.nth(i)).toContainText("T15");
    }
    await expect(trio.nth(2)).toContainText("Balance");
    // The Planned tiles lead to /planned/<key>.
    for (const key of ["inspection", "materials", "production", "closeout"]) {
      const tile = page.locator(`.nav-tile[data-tile=${key}]`);
      await expect(tile).toHaveAttribute("href", `/planned/${key}`);
      await expect(tile.locator(".planned-chip")).toHaveText("Planned");
    }
    // The live tiles, and Payments for the Owner/Admin.
    for (const key of ["measurements", "quote", "agreement", "payments"]) await expect(page.locator(`.nav-tile[data-tile=${key}]`)).toHaveAttribute("href", `/projects/${projectA}/${key}`);
    await expect(page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Payments" })).toBeVisible();

    // B has no due date: unknown, never a made-up one.
    await withoutDueDate(page, projectB);
    await page.goto(`/projects/${projectB}`);
    await ready(page);
    await expect(page.getByTestId("stat-next")).toContainText("unknown");
    await expect(page.locator("main")).not.toContainText("$");
    await expect(page.locator('[data-testid="stage-tracker"] > li').filter({ hasText: ": done" })).toHaveCount(0);
    await expect(page.getByTestId("stat-stage")).toContainText("Lead"); // a new Project starts with Lead in progress

    // A project that is not there is a plain not-found panel.
    await page.goto(`/projects/${randomUUID()}`);
    await expect(page.getByRole("heading", { name: "Project not found" })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("the loading state holds the request, then the hub appears", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    let release: () => void = () => {};
    const held = new Promise<void>((r) => (release = r));
    await page.route(new RegExp(`/api/projects/${projectA}$`), async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/projects/${projectA}`);
    await expect(page.getByText("Loading the project...")).toBeVisible();
    await shot(page, "7-hub-loading-1440");
    await page.setViewportSize(VIEWPORTS[1]!);
    await shot(page, "7-hub-loading-390");
    release();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Hub A Ct");
  } finally {
    await ctx.close();
  }
});

test("the Estimator sees the hub with no amount, no Overview or Payments tab, and no permission panel (Sales read every open job)", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, estimator, 6);
  try {
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto(`/projects/${projectA}`);
      await ready(page);
      // A15: Sales read every open job without amounts, so the hub shows; the permission panel is for a role that cannot open the job at all.
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Hub A Ct");
      await expect(page.locator('[data-state="permission"]')).toHaveCount(0);
      const sections = page.getByRole("navigation", { name: "Project sections" });
      await expect(sections.getByRole("link", { name: "Quote" })).toBeVisible();
      await expect(sections.getByRole("link", { name: "Payments" })).toHaveCount(0);
      await expect(sections.getByRole("link", { name: "Overview" })).toHaveCount(0);
      await expect(page.locator("main")).not.toContainText("$");
      await expect(page.locator("main [role=alert]")).toHaveCount(0);
      await shot(page, `7-hub-estimator-${viewport.width}`);
    }
    await page.setViewportSize(VIEWPORTS[0]!);
    await page.goto(`/projects/${projectA}/measurements`);
    await ready(page);
    const tabs = page.getByRole("navigation", { name: "Project sections" });
    await expect(tabs.getByRole("link", { name: "Quote" })).toBeVisible();
    await expect(tabs.getByRole("link", { name: "Payments" })).toHaveCount(0);
    await expect(tabs.locator('[aria-current="page"]')).toHaveText("Measurements");
  } finally {
    await ctx.close();
  }
});
