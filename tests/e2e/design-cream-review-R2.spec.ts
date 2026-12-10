import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), review fixes R2 on Measurements and Pricebook: F17 the Takeoff stat cards (a length or
// "Unknown", never 0; a source chip in words), F21 the mode tiles count "entered this way", F28 the stale and unknown
// price chips use the neutral and sand pills, F6 and F1 the crumbs link only for the Owner/Admin, F30 the title row
// keeps the page's own actions, F29 the loading state is the state panel. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial" });

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.84.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const VIEWPORTS = [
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
let estimatorPlain: Login;
let estimatorUserId = "";
let ownerApi: APIRequestContext;
const projects: Record<"full" | "noValley" | "steep", string> = { full: "", noValley: "", steep: "" };

async function call(method: "GET" | "POST" | "PATCH", path: string, data?: unknown, expected?: number) {
  const res = await ownerApi.fetch(path, { method, data });
  const body = await res.json();
  if (expected) expect(res.status(), `${method} ${path}: ${JSON.stringify(body)}`).toBe(expected);
  return { status: res.status(), body };
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `r2-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E R2 Measure", "--email", owner.email, "--name", "R2 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const res = await call("POST", "/api/members", { email: `r2-est-${stamp}@rooftec.test`, name: "R2 est", role: "estimator" }, 201);
  estimatorUserId = res.body.member.user_id as string;
  estimatorPlain = { email: `r2-est-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  expect((await anon.post("/api/auth/reset-password", { data: { token: res.body.setPasswordToken, newPassword: estimatorPlain.password } })).ok()).toBe(true);
  await anon.dispose();

  let n = 0;
  const project = async (label: string) => {
    n += 1;
    const created = await call(
      "POST",
      "/api/projects",
      {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Measure",
        nextActionDue: "2026-11-20",
        property: { addressLine: `${(stamp % 1000) * 10 + n} R2 ${label} Ave`, city: "Sioux Falls", lat: 43.5 + n / 1000, lng: -96.7, locationSource: "manual_pin" },
      },
      201,
    );
    const projectId = created.body.project.id as string;
    const m = await call("GET", `/api/projects/${projectId}/measurements`, undefined, 200);
    const s = await call("POST", `/api/properties/${m.body.property.id}/structures`, { name: "House", kind: "house" }, 201);
    return { projectId, structureId: s.body.id as string };
  };
  const section = async (structureId: string, name: string, pitch: string) =>
    (await call("POST", `/api/structures/${structureId}/sections`, { name, pitch, pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" }, 201)).body.id as string;
  const measure = (projectId: string, body: Record<string, unknown>) => call("POST", `/api/projects/${projectId}/measurements`, { source: "synthetic tape", ...body }, 201);
  const edge = (p: { projectId: string; structureId: string }, kind: string, feet: string, inches?: string, method = "tape") =>
    measure(p.projectId, { kind, structureId: p.structureId, edge: { feet, ...(inches ? { inches } : {}) }, method });

  const full = await project("Full");
  projects.full = full.projectId;
  await edge(full, "eave", "100");
  await edge(full, "rake", "40", "6", "typed_report_total");
  await edge(full, "ridge", "30");
  await edge(full, "hip", "10");
  await edge(full, "valley", "20");

  const noValley = await project("NoValley");
  projects.noValley = noValley.projectId;
  await edge(noValley, "eave", "100");
  await edge(noValley, "rake", "40");
  await edge(noValley, "ridge", "30");
  await edge(noValley, "hip", "10");

  const steep = await project("Steep");
  projects.steep = steep.projectId;
  await call("POST", `/api/projects/${steep.projectId}/sold-by`, { userId: estimatorUserId }, 200); // A15: Sales read a job's measurements and quote on a job they sold
  const sa = await section(steep.structureId, "A · Main house", "6.00");
  const sb = await section(steep.structureId, "B · Front gable", "8.00");
  await measure(steep.projectId, { kind: "roof_area", sectionId: sa, value: "2500", method: "sloped_area_on_roof" });
  await measure(steep.projectId, { kind: "plan_area", sectionId: sa, value: "2236.00", method: "footprint", footprintEdge: "walls" });
  await measure(steep.projectId, { kind: "plan_area", sectionId: sb, value: "300.00", method: "footprint", footprintEdge: "drip_line" });

  // The pricebook: one line with a stale price, one with no price.
  const underlayment = await call("POST", "/api/pricebook/products", { key: randomUUID(), recipeLine: "underlayment", packageUnit: "roll", name: `Synthetic underlayment ${stamp}`, coverage: "1000", coverageSource: "synthetic test label" }, 201);
  await call("POST", `/api/pricebook/products/${underlayment.body.id}/prices`, { key: randomUUID(), price: "99.00", source: "synthetic test entry" }, 201);
  await call("POST", `/api/pricebook/products/${underlayment.body.id}/flags`, { key: randomUUID(), kind: "stale", reason: "synthetic check of the stale flag" }, 201);
  await call("POST", "/api/pricebook/products", { key: randomUUID(), recipeLine: "vents", packageUnit: "each", name: `Synthetic vent ${stamp}`, coverage: "1", coverageSource: "synthetic test label" }, 201);
});

test.afterAll(async () => ownerApi?.dispose());

async function signedIn(browser: Browser, who: Login, n: number, viewport = VIEWPORTS[0]!) {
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

const card = (page: Page, name: string) => page.getByTestId("takeoff-cards").locator(`[data-edge="${name}"]`);

test("F17: the Takeoff cards show the summed lengths with their source words", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(`/projects/${projects.full}/measurements`);
    await expect(page.getByRole("heading", { name: "Sections" })).toBeVisible();
    await expect(card(page, "eaves")).toContainText("100 ft");
    await expect(card(page, "eaves")).toContainText("Field measured");
    await expect(card(page, "rakes")).toContainText("40 ft 6 in");
    await expect(card(page, "rakes")).toContainText("Entered");
    await expect(card(page, "ridge")).toContainText("40 ft");
    await expect(card(page, "valleys")).toContainText("20 ft");
    // the cards sit above the Takeoff table
    const cards = await page.getByTestId("takeoff-cards").boundingBox();
    const table = await page.getByTestId("takeoff").boundingBox();
    expect(cards!.y).toBeLessThan(table!.y);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize(viewport);
      await page.goto(`/projects/${projects.full}/measurements`);
      await expect(card(page, "eaves")).toBeVisible();
      const m = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
      expect(m.s, `scrolls sideways at ${viewport.width}`).toBeLessThanOrEqual(m.c);
      const boxes = await Promise.all(["eaves", "rakes", "ridge", "valleys"].map((k) => card(page, k).boundingBox()));
      const rows = new Set(boxes.map((b) => Math.round(b!.y)));
      expect(rows.size, `rows of cards at ${viewport.width}`).toBe(viewport.width > 860 ? 1 : viewport.width > 340 ? 2 : 4);
      await page.locator('[data-testid="takeoff-cards"]').scrollIntoViewIfNeeded();
      await shot(page, `R2-cards-full-${viewport.width}`);
      if (SHOTS) await page.getByTestId("takeoff-cards").screenshot({ path: join(SHOTS, `R2-cards-el-${viewport.width}.png`) });
    }
  } finally {
    await ctx.close();
  }
});

test("F17: a missing valley reads Unknown and Not entered, never 0", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(`/projects/${projects.noValley}/measurements`);
    await expect(card(page, "valleys")).toContainText("Unknown");
    await expect(card(page, "valleys")).toContainText("Not entered");
    expect(await card(page, "valleys").innerText()).not.toMatch(/(^|[^0-9])0 ft/);
    await expect(card(page, "eaves")).toContainText("100 ft");
    await page.goto(`/projects/${projects.steep}/measurements`);
    for (const k of ["eaves", "rakes", "ridge", "valleys"]) {
      await expect(card(page, k)).toContainText("Unknown");
      expect(await card(page, k).innerText()).not.toMatch(/(^|[^0-9])0 ft/);
    }
    await shot(page, "R2-cards-steep-1440");
  } finally {
    await ctx.close();
  }
});

test("F21: no mode tile says priced this way", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    await page.goto(`/projects/${projects.steep}/measurements`);
    await expect(page.getByTestId("mode-tiles")).toBeVisible();
    expect(await page.getByTestId("mode-tiles").innerText()).not.toContain("priced this way");
    await expect(page.getByTestId("mode-tiles")).toContainText("entered this way");
  } finally {
    await ctx.close();
  }
});

test("F28: stale is the neutral pill and unknown price states are the sand pill", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto("/pricebook");
    await expect(page.locator('[data-state="stale"]').first()).toBeVisible();
    await expect(page.locator('[data-state="no-product"], [data-state="missing"]').first()).toBeVisible();
    const colors = await page.evaluate(() => {
      const probe = (cls: string) => {
        const el = document.createElement("span");
        el.className = cls;
        document.body.append(el);
        const c = getComputedStyle(el).backgroundColor;
        el.remove();
        return c;
      };
      const bg = (sel: string) => getComputedStyle(document.querySelector(sel)!).backgroundColor;
      return {
        neutral: probe("pill"),
        sand: probe("pill accent"),
        warning: probe("pill warn"),
        stale: bg('[data-state="stale"]'),
        unknown: bg('[data-state="no-product"], [data-state="missing"]'),
      };
    });
    expect(colors.stale).toBe(colors.neutral);
    expect(colors.unknown).toBe(colors.sand);
    expect(colors.stale).not.toBe(colors.warning);
  } finally {
    await ctx.close();
  }
});

test("F6 and F1: the Estimator's crumbs on Measurements are plain text", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, estimatorPlain, 7);
  try {
    await page.goto(`/projects/${projects.steep}/measurements`);
    await expect(page.getByRole("heading", { name: "Sections" })).toBeVisible();
    const crumbs = page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs).toContainText("Pipeline");
    await expect(crumbs.getByRole("link")).toHaveCount(0);
  } finally {
    await ctx.close();
  }
  const o = await signedIn(browser, owner, 8);
  try {
    await o.page.goto(`/projects/${projects.steep}/measurements`);
    const crumbs = o.page.getByRole("navigation", { name: "Breadcrumb" });
    await expect(crumbs.getByRole("link", { name: "Pipeline" })).toHaveAttribute("href", "/pipeline");
    await expect(crumbs.getByRole("link")).toHaveCount(2);
  } finally {
    await o.ctx.close();
  }
});

test("F30: the title row keeps only the page's own actions", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    await page.goto(`/projects/${projects.steep}/measurements`);
    await expect(page.getByRole("heading", { name: "Sections" })).toBeVisible();
    const actions = page.locator(".page-title .actions");
    await expect(actions.getByRole("link", { name: "Measure", exact: true })).toBeVisible();
    await expect(actions.getByRole("link", { name: "Pricebook" })).toBeVisible();
    await expect(actions.getByRole("link", { name: /Payments/ })).toHaveCount(0);
    await expect(actions.getByTestId("payments-link")).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("F29: the loading state is the state panel on Measurements and the Pricebook", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 10);
  try {
    for (const [path, api, words] of [
      [`/projects/${projects.steep}/measurements`, "**/api/projects/*/measurements", "Loading the measurements"],
      ["/pricebook", "**/api/pricebook", "Loading the pricebook"],
    ] as const) {
      await page.route(api, async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
      await page.goto(path);
      const panel = page.locator(".state-loading");
      await expect(panel).toBeVisible();
      await expect(panel).toContainText(words);
      await expect(page.locator("p.loading")).toHaveCount(0);
      await page.unroute(api);
    }
  } finally {
    await ctx.close();
  }
});

test("A15: an Estimator on a job another rep sold opens Measurements, Quote and Agreement: no crash, no dollar figure, no console error", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, estimatorPlain, 9);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    // A refused request logs one resource line; the server answers these routes 200, so any error line is a crash.
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  try {
    const job = projects.full; // entered by the Owner, not sold by this Estimator
    await page.goto(`/projects/${job}/measurements`);
    await expect(page.getByRole("heading", { name: "Sections" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("$");
    // A31a: the Quote page answers an Estimator on another rep's job with its own "on another person's job" panel (old: the "Permission needed" state panel,
    // which the Agreement page still shows). The assertion's intent is unchanged: a refusal heading and no dollar figure.
    const refusals = { quote: "This quote is on another person’s job", agreement: "Permission needed" };
    for (const [tab, heading] of Object.entries(refusals)) {
      await page.goto(`/projects/${job}/${tab}`);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      await expect(page.locator("main")).not.toContainText("$");
    }
    expect(problems).toEqual([]);
  } finally {
    await ctx.close();
  }
});
