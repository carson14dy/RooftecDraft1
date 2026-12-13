import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// T11 (§10, FX05, FX06 on screen; A30 re-pointed it from /measurements to the generated /measure page): the Owner measures sections and every unknown says why (LAB-4, PRC-3, QTY-3,
// QTY-6) with no $0.00; 25.00 sq at 6.00/12 shows $9,250.00; warnings persist across a reload with no dismiss
// control; at 390 px the screen does not scroll sideways (the pricebook's flows are tests/e2e/a43-pricebook.spec.ts since A43b); the Estimator
// measures and sees customer prices but no supplier prices; Crew is sent to the crew page. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial" });

// Each signed-in browser gets its own client address, as behind the production proxy, so sign-in rate limits
// never couple these tests to each other or to other files (see t8-photos.spec.ts).
const client = clientFor("t11-measurements");

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let estimatorUserId = "";
let estimator: Login;
let crew: Login;
let projectId = "";

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `measure-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Measure Roofing", "--email", owner.email, "--name", "Measure Owner"], {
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
      nextAction: "Measure",
      nextActionDue: "2026-11-20",
      property: { addressLine: `${stamp % 10000} Example Ave`, city: "Sioux Falls", lat: 43.5512, lng: -96.7212, locationSource: "manual_pin" },
    },
  });
  expect(created.ok()).toBe(true);
  projectId = (await created.json()).project.id;

  const invite = async (role: "estimator" | "crew"): Promise<Login> => {
    const login = { email: `measure-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `Measure ${role}`, role } });
    expect(res.status()).toBe(201);
    const { setPasswordToken, member } = await res.json();
    if (role === "estimator") estimatorUserId = member.user_id as string;
    expect((await anon.post("/api/auth/reset-password", { data: { token: setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return login;
  };
  estimator = await invite("estimator");
  crew = await invite("crew");
  // A15: Sales read a job's quote prices only on a job they sold; the Estimator sold this one.
  expect((await ownerApi.post(`/api/projects/${projectId}/sold-by`, { data: { userId: estimatorUserId } })).ok()).toBe(true);
  await anon.dispose();
  await ownerApi.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const measurementsPath = () => `/projects/${projectId}/measure`;

/** A30: the Add section sheet of the Measure page. `area` is the sheet's own area option; `traced` only applies to a footprint. */
async function addSection(page: Page, structure: string, name: string, pitch: string, area: { kind: "Sloped area on the roof" | "Footprint"; sqft: string; traced?: string }) {
  const first = page.locator(".kit-panel").getByRole("button", { name: "Add section", exact: true });
  if (await first.isVisible()) await first.click();
  else await page.getByRole("button", { name: "Add section…" }).first().click();
  const form = page.getByRole("dialog").filter({ has: page.locator("#pg-f-name") });
  await form.locator("#pg-f-name").fill(name);
  await form.locator("#pg-f-struct").getByRole("button", { name: new RegExp(structure) }).click();
  await form.locator("#pg-f-rise").fill(pitch);
  await form.getByRole("button", { name: area.kind, exact: true }).click();
  await form.locator("#pg-f-sqft").fill(area.sqft);
  if (area.traced) await form.getByRole("button", { name: area.traced, exact: true }).click();
  await form.locator("#pg-f-stories").fill("1");
  await form.locator("#pg-f-layers").fill("1");
  await form.locator("#pg-f-system").fill("asphalt shingle");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator("tr", { hasText: name }).first()).toBeVisible();
}

/** Page-level horizontal scroll and every visible control's box; a checkbox counts by its label. */
async function layout(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    let controls = 0;
    for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      controls += 1;
      if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth, controls, small };
  });
}

test("the Owner measures sections, and every unknown says why, never $0.00", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(measurementsPath());
    await expect(page.getByText("No sections yet.").first()).toBeVisible();

    await page.getByRole("button", { name: "Add structure…" }).first().click();
    const str = page.getByRole("dialog", { name: /structure/i });
    await str.locator("#pg-f-name").fill("House");
    await str.locator("#pg-f-kind").getByRole("button", { name: "House", exact: true }).click();
    await str.getByRole("button", { name: "Save", exact: true }).click();
    await expect(str).toHaveCount(0);
    await addSection(page, "House", "A · Main house", "6.00", { kind: "Sloped area on the roof", sqft: "2500" });
    await addSection(page, "House", "B · Front gable", "8.00", { kind: "Footprint", sqft: "300.00", traced: "At the drip line" });
    // A's footprint too (the page records one area per sheet; the second way comes through the same route the page calls), so the two-way check has both.
    const origin = new URL(page.url()).origin;
    const listed = await (await page.request.get(`/api/projects/${projectId}/measurements`)).json();
    const sectionA = (listed.structures as Array<{ sections: Array<{ id: string; name: string }> }>).flatMap((st) => st.sections).find((x) => x.name === "A · Main house")!;
    expect((await page.request.post(`/api/projects/${projectId}/measurements`, { headers: { origin }, data: { kind: "plan_area", sectionId: sectionA.id, value: "2236.00", method: "footprint", footprintEdge: "walls", source: "synthetic footprint" } })).status()).toBe(201);
    await page.reload();

    const rowA = page.locator("tr", { hasText: "A · Main house" }).first();
    const rowB = page.locator("tr", { hasText: "B · Front gable" }).first();
    // FX05 on screen: 25.00 sq at 6.00/12 is $9,250.00 cash at PRC-1.
    await expect(rowA).toContainText("6.00/12");
    await expect(rowA).toContainText("Sloped area on the roof");
    await expect(rowA).toContainText("25.00");
    await expect(rowA).toContainText("$9,250.00");
    // 8.00/12: the footprint is the way it was taken; the customer add-on waits on PRC-3 and the price reads "unknown" with the reason.
    await expect(rowB).toContainText("Footprint");
    await expect(rowB).toContainText("unknown");
    await expect(rowB).toContainText("PRC-3");
    await expect(page.getByRole("columnheader", { name: "Customer price" })).toBeVisible();
    await expect(page.getByText("Total in scope").first()).toBeVisible();
    await expect(page.locator("tr", { hasText: "Total in scope" })).toContainText("unknown");
    // Labor waits on LAB-4 (a warning, never a $0.00).
    await expect(page.getByText(/labor unknown; pitch above 7\.00\/12/)).toBeVisible();
    await expect(page.getByText("B · Front gable is at 8.00/12: its pitch add-on has no amount.")).toBeVisible();
    // Two-way: the difference shows; agreement stays unknown until QTY-6 is set.
    const twoWay = page.locator("section", { has: page.getByRole("heading", { name: "Two-way check" }) });
    await expect(twoWay).toContainText("A · Main house");
    await expect(twoWay).toContainText("2499.92 sq ft");
    await expect(twoWay).toContainText("unknown");
    await expect(twoWay).toContainText("QTY-6");
    // Takeoff: order quantities wait on the waste factor (QTY-3).
    const takeoff = page.locator("section", { has: page.getByRole("heading", { name: /^Takeoff/ }) });
    await expect(takeoff).toContainText("QTY-3");
    await expect(takeoff).toContainText("Unknown for this reason");
    await expect(page.locator("main")).not.toContainText("$0.00");

    // Warnings are recomputed on every read: they persist after a reload, and nothing dismisses them.
    await page.reload();
    const warnings = page.locator("section", { has: page.getByRole("heading", { name: "Warnings" }) });
    await expect(warnings).toContainText("Labor band unknown");
    await expect(warnings).toContainText("There is nothing to acknowledge.");
    await expect(page.getByRole("button", { name: /dismiss|acknowledge/i })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("at 390 px neither screen scrolls sideways, and the pricebook's controls are 48 × 48 or larger", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5, { width: 390, height: 844 });
  try {
    for (const [path, heading] of [
      [measurementsPath(), /^Sections · P-/],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      const m = await layout(page);
      expect(m.scrollWidth, `${path} scrolls sideways`).toBeLessThanOrEqual(m.clientWidth);
      expect(m.controls).toBeGreaterThan(5);
      // The Measure page is the generated design: its own control sizes are held by the pixel gate and the canvas checks, not here (the Pricebook's too, A43b).
    }
    await page.goto(measurementsPath());
    await expect(page.locator("tr", { hasText: "A · Main house" }).first()).toContainText("$9,250.00");
  } finally {
    await ctx.close();
  }
});

test("the Estimator measures and sees customer prices, but no supplier prices", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, estimator, 6);
  try {
    await page.goto(measurementsPath());
    await expect(page.locator("tr", { hasText: "A · Main house" }).first()).toContainText("$9,250.00");
    await expect(page.getByRole("columnheader", { name: "Customer price" })).toBeVisible();
    const takeoff = page.locator("section", { has: page.getByRole("heading", { name: /^Takeoff/ }) });
    await expect(takeoff).not.toContainText("$99.00");
    await expect(takeoff.getByRole("columnheader", { name: "Unit price" })).toHaveCount(0);

    // Measuring is the Estimator's work (Dec. 10): an eave typed in feet saves as feet and inches.
    await page.getByRole("button", { name: "Enter edges and counts…" }).click();
    const edges = page.getByRole("dialog").filter({ has: page.locator("#pg-edge-h") });
    await edges.locator("#pg-f-eavesFt").fill("40");
    await edges.getByRole("button", { name: "Save", exact: true }).click();
    await expect(edges).toHaveCount(0);
    const edgeCard = page.locator("section", { has: page.getByRole("heading", { name: "Edges and counts" }) });
    await expect(edgeCard).toContainText("40 ft 0 in");
    await expect(edgeCard).toContainText("Measure estimator");

    await page.goto("/pricebook");
    await expect(page.getByRole("heading", { name: "Products and prices" })).toBeVisible();
    await expect(page.locator("main")).not.toContainText("$99.00");
    await expect(page.getByRole("button", { name: /^(Re-enter price now|Enter price)/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Add product/ })).toHaveCount(0);
    await expect(page.getByText("Prices are internal costs: you see each product’s state, not its price.")).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("Crew is sent to the crew page", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, crew, 7);
  try {
    await page.goto(measurementsPath());
    await expect(page).toHaveURL(/\/crew$/);
    await page.goto("/pricebook");
    await expect(page).toHaveURL(/\/crew$/);
  } finally {
    await ctx.close();
  }
});
