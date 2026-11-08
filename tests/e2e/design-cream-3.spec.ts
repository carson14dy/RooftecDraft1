import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), stage 3: the Measurements screen (template 12) and the Pricebook (template 18). At 1440 x 900
// and 390 x 844: no sideways scroll, every visible control in main 48 x 48 or larger, text contrast (4.5:1, or 3:1 for
// large text), the 2 px focus outline in --focus, and the right sidebar item current. Rule checks: a section above 7/12
// keeps labor and the pitch add-on "unknown" with LAB-4 and PRC-3 and never prints $0.00; the pricing action stays
// disabled with its reason while the draft is incomplete; an Estimator without the D8 grant sees no price in the
// pricebook; the aerial draft is a Planned tile; no "Imported report". With DESIGN_SHOTS_DIR set, each state is saved
// as a full-page screenshot. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial" });

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.83.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const ZERO_MONEY = /\$0(\.00)?(?![0-9])|(^|[^0-9.])0\.00(?![0-9])/;

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let estimatorPlain: Login;
let estimatorGranted: Login;
let ownerApi: APIRequestContext;
const projects: Record<"empty" | "measured" | "steep", string> = { empty: "", measured: "", steep: "" };

async function call(method: "GET" | "POST" | "PATCH", path: string, data?: unknown, expected?: number) {
  const res = await ownerApi.fetch(path, { method, data });
  const body = await res.json();
  if (expected) expect(res.status(), `${method} ${path}: ${JSON.stringify(body)}`).toBe(expected);
  return { status: res.status(), body };
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `cream3-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Cream Measure", "--email", owner.email, "--name", "Cream Measure Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);

  const invite = async (tag: string, grant: boolean): Promise<Login> => {
    const login = { email: `cream3-${tag}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${tag}` };
    const res = await call("POST", "/api/members", { email: login.email, name: `Cream ${tag}`, role: "estimator" }, 201);
    expect((await anon.post("/api/auth/reset-password", { data: { token: res.body.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    if (grant) await call("PATCH", `/api/members/${res.body.member.id}`, { role: "estimator", internalCostGrant: true, revision: res.body.member.revision }, 200);
    return login;
  };
  estimatorPlain = await invite("est-plain", false);
  estimatorGranted = await invite("est-grant", true);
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
        property: { addressLine: `${(stamp % 1000) * 10 + n} Cream ${label} Ave`, city: "Sioux Falls", lat: 43.5 + n / 1000, lng: -96.7, locationSource: "manual_pin" },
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

  projects.empty = (await project("Empty")).projectId;

  const measured = await project("Measured");
  projects.measured = measured.projectId;
  const a = await section(measured.structureId, "A · Main house", "6.00");
  await measure(measured.projectId, { kind: "roof_area", sectionId: a, value: "2500", method: "sloped_area_on_roof" });
  await measure(measured.projectId, { kind: "plan_area", sectionId: a, value: "2236.00", method: "footprint", footprintEdge: "walls" });

  const steep = await project("Steep");
  projects.steep = steep.projectId;
  const sa = await section(steep.structureId, "A · Main house", "6.00");
  const sb = await section(steep.structureId, "B · Front gable", "8.00");
  await measure(steep.projectId, { kind: "roof_area", sectionId: sa, value: "2500", method: "sloped_area_on_roof" });
  await measure(steep.projectId, { kind: "plan_area", sectionId: sa, value: "2236.00", method: "footprint", footprintEdge: "walls" });
  await measure(steep.projectId, { kind: "plan_area", sectionId: sb, value: "300.00", method: "footprint", footprintEdge: "drip_line" });

  // The pricebook: one line with a stale price, one with no price, the rest empty.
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

/** Sideways scroll, and every visible control in main under 48 x 48 (a radio or checkbox counts by its label). */
async function layout(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    let controls = 0;
    for (const el of document.querySelectorAll("main a[href], main button, main input:not([type=hidden]), main select, main textarea, main summary, main [role=tab]")) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      controls += 1;
      if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("body *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .filter((el) => !el.closest(".table-wrap"))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  });
}

/** Visible text nodes in main under their contrast floor: 4.5:1, or 3:1 at 24 px and up or 19 px bold and up. */
async function contrast(page: Page) {
  return page.evaluate(() => {
    const parse = (c: string): [number, number, number, number] => {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (!m) return [0, 0, 0, 1];
      const p = m[1]!.split(/[ ,/]+/).filter(Boolean).map(Number);
      return [p[0]!, p[1]!, p[2]!, p[3] ?? 1];
    };
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
    };
    const background = (el: Element): [number, number, number] => {
      const layers: [number, number, number, number][] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const bg = parse(getComputedStyle(e).backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] >= 0.99) break;
      }
      let base: [number, number, number] = [255, 255, 255];
      for (const l of layers.reverse()) base = [0, 1, 2].map((i) => l[i]! * l[3] + base[i]! * (1 - l[3])) as [number, number, number];
      return base;
    };
    const bad: string[] = [];
    const walker = document.createTreeWalker(document.querySelector("main")!, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = (n.textContent ?? "").trim();
      const el = n.parentElement;
      if (!text || !el || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const style = getComputedStyle(el);
      const fg = parse(style.color);
      const bg = background(el);
      const blended = [0, 1, 2].map((i) => fg[i]! * fg[3] + bg[i]! * (1 - fg[3]));
      const l1 = lum(blended);
      const l2 = lum(bg);
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      if (ratio < (large ? 3 : 4.5)) bad.push(`"${text.slice(0, 30)}" ${ratio.toFixed(2)}:1 ${style.color} on rgb(${bg.map(Math.round).join(",")})`);
    }
    return bad;
  });
}

/** Tab through main's controls: whichever has focus draws a solid 2 px outline in --focus (rgb 122, 79, 16). */
async function focusRings(page: Page) {
  const first = page.locator("main").locator("a[href], button, input, select, summary").filter({ visible: true }).first();
  await first.focus();
  const bad: string[] = [];
  let seen = 0;
  for (let i = 0; i < 30; i += 1) {
    await page.keyboard.press("Tab");
    const info = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || !el.closest("main")) return null;
      const s = getComputedStyle(el);
      return { tag: el.tagName, name: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 24), style: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor };
    });
    if (!info) continue;
    seen += 1;
    if (info.style !== "solid" || info.width !== "2px" || info.color !== "rgb(122, 79, 16)") bad.push(`${info.tag} "${info.name}" ${info.style} ${info.width} ${info.color}`);
  }
  return { seen, bad };
}

async function checkScreen(page: Page, path: string, nav: string, shotName: string, viewport: { width: number; height: number }, ready: string) {
  await page.setViewportSize(viewport);
  await page.goto(path);
  await expect(page.locator(".state-loading")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: ready, exact: true }).first()).toBeVisible();
  await page.waitForTimeout(200);
  const label = `${shotName} at ${viewport.width} px`;
  const m = await layout(page);
  expect(m.scrollWidth, `${label} scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
  expect(m.controls, `${label}: controls measured`).toBeGreaterThan(0);
  expect(m.small, `${label}: controls under 48 px`).toEqual([]);
  expect(await contrast(page), `${label}: text under its contrast floor`).toEqual([]);
  const rings = await focusRings(page);
  expect(rings.seen, `${label}: controls reached by Tab`).toBeGreaterThan(0);
  expect(rings.bad, `${label}: focus outline`).toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, `${shotName}-${viewport.width}`);
  if (viewport.width > 860) await expect(page.getByRole("navigation", { name: "Main" }).locator('[aria-current="page"]')).toHaveAttribute("data-nav", nav);
  else await expect(page.locator(`#sidebar [data-nav=${nav}]`)).toHaveAttribute("aria-current", "page");
}

test("Measurements: empty, measured and steep projects hold at 1440 and 390 px, and carry the rules", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    for (const viewport of VIEWPORTS) {
      await checkScreen(page, `/projects/${projects.empty}/measurements`, "pipeline", "3-measurements-empty", viewport, "Sections");
      await checkScreen(page, `/projects/${projects.measured}/measurements`, "pipeline", "3-measurements-measured", viewport, "Sections");
      await checkScreen(page, `/projects/${projects.steep}/measurements`, "pipeline", "3-measurements-steep", viewport, "Sections");
    }
    await page.setViewportSize(VIEWPORTS[0]!);
    await page.goto(`/projects/${projects.steep}/measurements`);
    await expect(page.getByRole("heading", { name: "Sections" })).toBeVisible();
    const main = page.locator("main");
    // the page head: crumbs, the address as the title, the Pricebook link and "Measure"
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Pipeline" })).toHaveAttribute("href", "/pipeline");
    await expect(main.getByRole("link", { name: "Pricebook" })).toBeVisible();
    await expect(main.getByRole("link", { name: "Measure", exact: true })).toBeVisible();
    // section above 7/12: labor and the pitch add-on stay unknown and name their constants
    const table = page.getByTestId("sections-table");
    const headers = await table.locator("thead th").allTextContents();
    const col = (name: string) => headers.findIndex((h) => h.trim() === name);
    expect(col("Labor")).toBeGreaterThan(-1);
    const rowB = table.locator('tr[data-section="B · Front gable"]');
    const labor = (await rowB.locator("td").nth(col("Labor")).innerText()).toLowerCase();
    expect(labor).toContain("unknown");
    expect(labor).toContain("lab-4");
    const price = (await rowB.locator("td").nth(col("Customer price")).innerText()).toLowerCase();
    expect(price).toContain("unknown");
    expect(price).toContain("prc-3");
    // no cell of the sections, takeoff or pricing tables reads $0 or 0.00
    for (const sel of ['[data-testid="sections-table"] td, [data-testid="sections-table"] th', '[data-testid="takeoff"] td', '[data-testid="pricing"] dd']) {
      for (const text of await main.locator(sel).allInnerTexts()) expect(text, `a cell reads zero money: ${text}`).not.toMatch(ZERO_MONEY);
    }
    // the pricing action is disabled with a visible reason beside it
    const action = page.getByTestId("readiness").getByRole("button", { name: "Use in quote" });
    await expect(action).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("readiness-state")).toContainText("Not ready:");
    await expect(page.getByTestId("readiness-state")).toBeVisible();
    await expect(page.getByTestId("finding")).toContainText("incomplete");
    // the aerial draft is a Planned tile that leads to its page; nothing imported
    const aerial = page.getByTestId("mode-tiles").getByRole("link", { name: /Aerial draft/ });
    await expect(aerial).toHaveAttribute("href", "/planned/aerial");
    await expect(aerial).toContainText("Planned");
    await expect(main).not.toContainText("Imported report");
    await expect(main).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("Pricebook: the Owner, an Estimator without the grant and an Estimator with it hold at 1440 and 390 px", async ({ browser }) => {
  for (const [who, tag, n] of [
    [owner, "owner", 4],
    [estimatorPlain, "estimator-no-grant", 5],
    [estimatorGranted, "estimator-grant", 6],
  ] as const) {
    const { ctx, page } = await signedIn(browser, who, n);
    try {
      for (const viewport of VIEWPORTS) await checkScreen(page, "/pricebook", "settings", `3-pricebook-${tag}`, viewport, "Pricebook");
      await page.setViewportSize(VIEWPORTS[0]!);
      await page.goto("/pricebook");
      await expect(page.getByRole("heading", { name: "Pricebook", exact: true })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
      await expect(page.getByRole("link", { name: "+ Project" }).filter({ visible: true })).toHaveCount(0);
      const lines = page.locator(".pb-lines");
      const text = await lines.innerText();
      if (tag === "estimator-no-grant") {
        expect(text, "no price for an Estimator without the grant").not.toContain("$");
        await expect(page.getByText("you see each product's state here, not its price")).toBeVisible();
        await expect(page.getByRole("button", { name: /Add product/ })).toHaveCount(0);
      } else {
        expect(text, `${tag} sees prices`).toContain("$99.00");
      }
      if (tag === "owner") {
        // "Add product" opens the add form of the first line with no product
        await page.getByRole("button", { name: "Add product" }).first().click();
        await expect(page.getByRole("form", { name: /^Add a product to / })).toBeVisible();
        await expect(page.getByRole("form", { name: /^Add a product to / }).getByLabel("Product name")).toBeFocused();
        await shot(page, "3-pricebook-owner-add-1440");
      }
    } finally {
      await ctx.close();
    }
  }
});
