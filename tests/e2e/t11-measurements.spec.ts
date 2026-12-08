import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// T11 (§10, FX05, FX06 on screen): the Owner measures sections and every unknown says why (LAB-4, PRC-3, QTY-3,
// QTY-6) with no $0.00; 25.00 sq at 6.00/12 shows $9,250.00; warnings persist across a reload with no dismiss
// control; the pricebook keeps hand-entered prices with their times, a stale flag shows its age and a re-entry
// clears it; at 390 px neither screen scrolls sideways and every control is 48 × 48 or larger; the Estimator
// measures and sees customer prices but no internal costs; Crew is sent to the crew page. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial" });

// Each signed-in browser gets its own client address, as behind the production proxy, so sign-in rate limits
// never couple these tests to each other or to other files (see t8-photos.spec.ts).
const client = (n: number) => ({ "x-forwarded-for": `10.91.${n}.1` });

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

const measurementsPath = () => `/projects/${projectId}/measurements`;

async function addSection(page: Page, structure: string, name: string, pitch: string) {
  const form = page.getByRole("form", { name: `Add a section to ${structure}` });
  if (!(await form.isVisible())) await page.getByText(`+ Add a section to ${structure}`).click();
  await form.getByLabel("Section name").fill(name);
  await form.getByLabel("Pitch, rise per 12").fill(pitch);
  await expect(form.getByLabel("How it was taken")).toHaveValue("measured");
  await form.getByLabel("Stories").selectOption("1");
  await form.getByLabel("Layers to tear off").selectOption("1");
  await expect(form.getByLabel("Roof system")).toHaveValue("asphalt_shingle");
  await form.getByRole("button", { name: "Add section" }).click();
  await expect(page.locator(`article[data-section="${name}"]`)).toBeVisible();
}

async function enterArea(page: Page, section: string, slot: "roof_area" | "plan_area", value: string, edge?: "drip_line") {
  const card = page.locator(`article[data-section="${section}"] [data-slot="${slot}"]`);
  await card.getByRole("button", { name: "Enter" }).click();
  await card.getByLabel(slot === "roof_area" ? "Roof area, sq ft" : "Footprint, sq ft").fill(value);
  if (edge) await card.getByLabel("Traced at").selectOption(edge);
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("button", { name: "Correct" })).toBeVisible();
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
    await expect(page.getByRole("heading", { name: "Sections" })).toBeVisible();
    await expect(page.getByText("No roof sections yet")).toBeVisible();

    await page.getByLabel("Structure name").fill("House");
    await page.getByRole("button", { name: "Add structure" }).click();
    await expect(page.getByRole("heading", { name: "House", level: 2 })).toBeVisible();
    await addSection(page, "House", "A · Main house", "6.00");
    await addSection(page, "House", "B · Front gable", "8.00");

    await enterArea(page, "A · Main house", "roof_area", "2500");
    await enterArea(page, "A · Main house", "plan_area", "2236.00");
    await enterArea(page, "B · Front gable", "plan_area", "300.00", "drip_line");

    const table = page.getByTestId("sections-table");
    const rowA = table.locator('tr[data-section="A · Main house"]');
    const rowB = table.locator('tr[data-section="B · Front gable"]');
    // FX05 on screen: 25.00 sq at 6.00/12 is $9,250.00 cash at PRC-1.
    await expect(rowA).toContainText("6.00/12");
    await expect(rowA).toContainText("gauge (measured)");
    await expect(rowA).toContainText("25.00");
    await expect(rowA).toContainText("$9,250.00");
    await expect(rowA).toContainText("$2,500.00");
    // 8.00/12: labor waits on LAB-4 and the customer add-on on PRC-3; both read "unknown" with the reason.
    await expect(rowB).toContainText("Footprint");
    await expect(rowB).toContainText("(drip line)");
    await expect(rowB).toContainText("unknown");
    await expect(rowB).toContainText("LAB-4");
    await expect(rowB).toContainText("PRC-3");
    await expect(table.getByRole("columnheader", { name: "Labor" })).toBeVisible();
    await expect(table.locator("tfoot")).toContainText("unknown: incomplete");
    await expect(page.getByTestId("finding")).toContainText("incomplete");
    // Two-mode: the difference shows; agreement stays unknown until QTY-6 is set.
    const twoMode = page.getByTestId("two-mode");
    await expect(twoMode).toContainText("A · Main house");
    await expect(twoMode).toContainText("2,499.92 sq ft from footprint");
    await expect(twoMode).toContainText("unknown");
    await expect(twoMode).toContainText("QTY-6");
    // Takeoff: order quantities wait on the waste factor (QTY-3).
    await expect(page.getByTestId("takeoff")).toContainText("QTY-3");
    await expect(page.getByTestId("pricing")).toContainText("Cost-derived: an alternative, never added (PRC-4)");
    await expect(page.locator("main")).not.toContainText("$0.00");

    // Warnings are recomputed on every read: they persist after a reload, and nothing dismisses them.
    await page.reload();
    const warnings = page.getByTestId("warnings");
    await expect(warnings).toContainText("Two-mode check not run");
    await expect(warnings).toContainText("Labor unknown");
    await expect(warnings).toContainText("None blocks the quote.");
    await expect(page.getByRole("button", { name: /dismiss|acknowledge/i })).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("the pricebook keeps hand-entered prices: a stale flag shows its age, a re-entry clears it", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto("/pricebook");
    const banner = page.getByTestId("store-banner");
    await expect(banner).toContainText("Menards Sioux Falls West, 3001 S Shirley Ave (MAT-3)");
    await expect(banner).toContainText("(MAT-4)");
    await expect(banner).toContainText("(MAT-6)");
    await expect(banner).toContainText("(MAT-7)");

    // A mis-mapped product fails to save, with the reason inline.
    const drip = page.locator('article[data-line="drip_edge"]');
    await drip.getByRole("button", { name: "Add product" }).click();
    const dripForm = drip.getByRole("form", { name: "Add a product to Drip edge" });
    await dripForm.getByLabel("Product name").fill("Synthetic drip edge (test)");
    await dripForm.getByLabel("Sold by the").selectOption("bundle");
    await dripForm.getByRole("button", { name: "Add product" }).click();
    await expect(dripForm.getByRole("alert")).toContainText("mis-mapped");
    await dripForm.getByRole("button", { name: "Cancel" }).click();

    const line = page.locator('article[data-line="underlayment"]');
    await line.getByRole("button", { name: "Add product" }).click();
    const form = line.getByRole("form", { name: "Add a product to Underlayment" });
    await form.getByLabel("Product name").fill("Synthetic underlayment (test)");
    await form.getByLabel(/^Coverage/).fill("1000");
    await form.getByLabel("Where the coverage comes from").fill("synthetic test label");
    await form.getByRole("button", { name: "Add product" }).click();
    await expect(line).toContainText("SKU unset · Synthetic underlayment (test)");
    await expect(line.locator('[data-state="missing"]')).toHaveText("No price: unknown");

    const reEnter = async () => {
      await line.getByRole("button", { name: "Re-enter price now" }).click();
      const priceForm = line.getByRole("form", { name: "Re-enter the Underlayment price" });
      await priceForm.getByLabel(/^Price per roll/).fill("99.00");
      await priceForm.getByLabel("Source").fill("synthetic test entry");
      await priceForm.getByRole("button", { name: "Save price" }).click();
      await expect(priceForm).toHaveCount(0);
    };
    await reEnter();
    // MAT-7 is unset, so a fresh price is never called current.
    await expect(line.locator('[data-state="freshness-unknown"]')).toHaveText("? Freshness unknown (MAT-7)");
    await expect(line).toContainText("$99.00");

    await line.getByRole("button", { name: "Mark stale" }).click();
    const flag = line.getByRole("form", { name: "Mark Underlayment stale" });
    await flag.getByLabel("Why").fill("synthetic check of the stale flag");
    await flag.getByRole("button", { name: "Mark stale" }).click();
    await expect(line.locator('[data-state="stale"]')).toHaveText(/^! Stale · \d+ h$/);

    await reEnter();
    await expect(line.locator('[data-state="freshness-unknown"]')).toBeVisible();
    await line.getByText("Price history (3)").click();
    const history = line.locator("details.history li");
    await expect(history).toHaveCount(3);
    await expect(history.nth(1)).toContainText("Marked stale: synthetic check of the stale flag");
    await expect(history.nth(2)).toContainText("$99.00 · synthetic test entry · observed");
    await expect(page.locator("main")).not.toContainText("$0.00");
  } finally {
    await ctx.close();
  }
});

test("at 390 px neither screen scrolls sideways, and every control is 48 × 48 or larger", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5, { width: 390, height: 844 });
  try {
    for (const [path, heading] of [
      [measurementsPath(), "Sections"],
      ["/pricebook", "Recipe lines"],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading })).toBeVisible();
      if (path === "/pricebook") await page.locator("details").evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)));
      const m = await layout(page);
      expect(m.scrollWidth, `${path} scrolls sideways`).toBeLessThanOrEqual(m.clientWidth);
      expect(m.controls).toBeGreaterThan(5);
      expect(m.small, `${path} controls under 48 px`).toEqual([]);
    }
    // Below 640 px the phone list replaces the sections table.
    await page.goto(measurementsPath());
    await expect(page.getByTestId("sections-phone")).toBeVisible();
    await expect(page.getByTestId("sections-table")).toBeHidden();
    await expect(page.getByTestId("sections-phone")).toContainText("$9,250.00");
  } finally {
    await ctx.close();
  }
});

test("the Estimator measures and sees customer prices, but no labor column and no supplier prices", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, estimator, 6);
  try {
    await page.goto(measurementsPath());
    const table = page.getByTestId("sections-table");
    await expect(table.locator('tr[data-section="A · Main house"]')).toContainText("$9,250.00");
    await expect(table.getByRole("columnheader", { name: "Customer price" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: "Labor" })).toHaveCount(0);
    await expect(page.getByTestId("pricing")).not.toContainText("D, direct cost");
    await expect(page.getByTestId("takeoff")).not.toContainText("$99.00");
    await expect(page.getByTestId("takeoff").getByRole("columnheader", { name: "Unit price" })).toHaveCount(0);

    // Measuring is the Estimator's work (Dec. 10): an eave typed in feet saves as feet and inches.
    const house = page.locator('section[data-structure="House"]');
    await house.getByLabel("Eave, feet").fill("40");
    await house.getByRole("button", { name: "Save edges and counts" }).click();
    await expect(house.locator('[data-slot="eave"]')).toContainText("40 ft 0 in");

    await page.goto("/pricebook");
    const line = page.locator('article[data-line="underlayment"]');
    await expect(line.locator('[data-state="freshness-unknown"]')).toBeVisible();
    await expect(page.locator("main")).not.toContainText("$99.00");
    await expect(page.getByRole("button", { name: "Re-enter price now" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add product" })).toHaveCount(0);
    await expect(page.getByText("you see each product's state here, not its price")).toBeVisible();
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
