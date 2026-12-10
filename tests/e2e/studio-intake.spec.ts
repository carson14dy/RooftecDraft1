import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Roof Layer Studio import, draft 1 (docs/briefs/studio-intake-draft1.md): the Owner previews and saves synthetic studio
// files, confirms lines one by one (a studio zero as 0), sees illustrative lines with no Confirm button and the internal
// studio estimate; the General contractor reads the list but sees no estimate and cannot import; the page does not scroll
// sideways at 1440 and 390 px. Synthetic fixtures only (fixtures/studio). Needs DATABASE_URL, like t11-measurements.spec.ts.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial" });

// Each signed-in browser gets its own client address so sign-in rate limits never couple tests (see t8-photos.spec.ts).
const client = (n: number) => ({ "x-forwarded-for": `10.92.${n}.1` });

interface Login {
  email: string;
  password: string;
}

/** Screenshots only when a folder is named (for a person checking the layout); CI writes none. */
const SHOTS = process.env.STUDIO_SCREENSHOTS_DIR;
const DETAIL = "fixtures/studio/synthetic-detail.json";
const PRESET = "fixtures/studio/synthetic-v1-preset.rooftec.json";
const PROJECT_FILE = "fixtures/studio/synthetic-v1.rooftec.json";

let baseURL = "";
let owner: Login;
let gc: Login;
let projectId = "";

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `studio-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Studio Roofing", "--email", owner.email, "--name", "Studio Owner"], {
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
      property: { addressLine: `${stamp % 10000} Studio Ave`, city: "Sioux Falls", lat: 43.5512, lng: -96.7212, locationSource: "manual_pin" },
    },
  });
  expect(created.ok()).toBe(true);
  projectId = (await created.json()).project.id;

  gc = { email: `studio-gc-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-gc` };
  const res = await ownerApi.post("/api/members", { data: { email: gc.email, name: "Studio GC", role: "general_contractor" } });
  expect(res.status()).toBe(201);
  expect((await anon.post("/api/auth/reset-password", { data: { token: (await res.json()).setPasswordToken, newPassword: gc.password } })).ok()).toBe(true);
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

const studioPath = () => `/projects/${projectId}/studio-import`;
const measurementsPath = () => `/projects/${projectId}/measurements`;

async function previewAndSave(page: Page, file: string) {
  await page.getByLabel("Studio file (.json)").setInputFiles(file);
  await expect(page.getByLabel("Or paste the file's text")).not.toHaveValue("");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByTestId("studio-preview")).toBeVisible();
  await page.getByRole("button", { name: "Save import" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Import saved" })).toBeVisible();
}

// The server stores only which kind a file is: detail.json or project.rooftec.json (never the browser's file name).
const setCard = (page: Page, fileName: string) => page.getByTestId("studio-set").filter({ hasText: fileName });

async function noSidewaysScroll(page: Page) {
  const m = await page.evaluate(() => ({ scrollWidth: document.scrollingElement!.scrollWidth, innerWidth: window.innerWidth }));
  expect(m.scrollWidth, "page scrolls sideways").toBeLessThanOrEqual(m.innerWidth + 1);
}

test("the Owner previews, saves and confirms a studio file; illustrative lines stay unconfirmable", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    // A structure and a section to confirm into (the measurements page, as in t11-measurements.spec.ts).
    await page.goto(measurementsPath());
    await page.getByLabel("Structure name").fill("House");
    await page.getByRole("button", { name: "Add structure" }).click();
    await expect(page.getByRole("heading", { name: "House", level: 2 })).toBeVisible();
    await page.getByText("+ Add a section to House").click();
    const form = page.getByRole("form", { name: "Add a section to House" });
    await form.getByLabel("Section name").fill("A · Main house");
    await form.getByLabel("Pitch, rise per 12").fill("6.00");
    await form.getByLabel("Stories").selectOption("1");
    await form.getByLabel("Layers to tear off").selectOption("1");
    await form.getByRole("button", { name: "Add section" }).click();
    await expect(page.locator('article[data-section="A · Main house"]')).toBeVisible();

    await page.goto(studioPath());
    await expect(page.getByRole("heading", { name: "Roof Layer Studio import", level: 1 })).toBeVisible();
    await expect(page.getByText("No studio files have been imported yet.")).toBeVisible();

    // 1. Preview, then save.
    await page.getByLabel("Studio file (.json)").setInputFiles(DETAIL);
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const preview = page.getByTestId("studio-preview");
    await expect(preview).toBeVisible();
    await expect(preview.getByRole("cell", { name: "Roof area", exact: true })).toBeVisible();
    await expect(preview.getByRole("cell", { name: "Eaves", exact: true })).toBeVisible();
    await expect(preview.getByRole("cell", { name: "Draft", exact: true }).first()).toBeVisible();
    await expect(preview.getByRole("row", { name: /Roof area/ })).toContainText("±");
    await page.getByRole("button", { name: "Save import" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Import saved" })).toBeVisible();
    const detail = setCard(page, "detail.json");
    await expect(detail.getByRole("heading", { level: 2 })).toHaveText(/^Roof Layer Studio v1, measured model, \S+/);
    await expect(detail.locator("tbody tr").first()).toContainText("Draft, not used for pricing until confirmed");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/studio-1440.png`, fullPage: true });

    // 2. Pick the structure; confirm one edge line, then the hip as a studio zero.
    await detail.getByLabel("Structure", { exact: true }).selectOption({ label: "House" });
    await detail.getByLabel("Section (for the roof area)").selectOption({ label: "A · Main house" });
    await detail.getByRole("button", { name: "Confirm Eaves" }).click();
    await expect(detail.locator('tr[data-kind="eave"]')).toContainText(/Confirmed by Studio Owner on \d{4}-\d{2}-\d{2}/);
    await expect(detail.locator('tr[data-kind="eave"]').getByRole("button")).toHaveCount(0);
    await detail.getByRole("button", { name: "Confirm as 0 Hips" }).click();
    await expect(detail.locator('tr[data-kind="hip"]')).toContainText(/Confirmed as 0 by Studio Owner on \d{4}-\d{2}-\d{2}/);
    await expect(detail.locator('tr[data-kind="hip"]').getByRole("button")).toHaveCount(0);
    await expect(detail.locator('tr[data-kind="eave"]')).toContainText("House:");

    // 3. The preset file: every line illustrative, none confirmable.
    await previewAndSave(page, PRESET);
    const preset = setCard(page, "project.rooftec.json").filter({ hasText: "Illustrative" });
    await expect(preset.locator("tbody tr").first()).toContainText("Illustrative");
    await expect(preset.locator("tbody button")).toHaveCount(0);
    await expect(preset.locator("tbody tr", { hasText: "Draft, not used" })).toHaveCount(0);

    // 4. The studio estimate box, for the Owner, on a file that carries estimate rows.
    await previewAndSave(page, PROJECT_FILE);
    const withEstimate = setCard(page, "project.rooftec.json").filter({ hasText: "$5,432.10" });
    await expect(withEstimate.getByTestId("studio-estimate")).toContainText("Studio estimate (internal reference only");
    await expect(withEstimate.getByTestId("studio-estimate")).toContainText("$5,432.10");
    await expect(page.locator("main")).not.toContainText("$0.00");
    await noSidewaysScroll(page);

    // 6. Narrow width.
    await page.setViewportSize({ width: 390, height: 844 });
    await noSidewaysScroll(page);
    // The lines and their Confirm buttons stay on a phone (the measurements page's phone rule hides `.table-wrap`).
    await expect(setCard(page, "detail.json").locator("table").first()).toBeVisible();
    await expect(setCard(page, "detail.json").getByTestId("studio-estimate")).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/studio-390.png`, fullPage: true });
  } finally {
    await ctx.close();
  }
});

test("the General contractor reads the list, sees no studio estimate and cannot import", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 4);
  try {
    await page.goto(studioPath());
    await expect(page.getByRole("heading", { name: "Roof Layer Studio import", level: 1 })).toBeVisible();
    await expect(page.getByTestId("studio-set")).toHaveCount(3);
    await expect(page.getByText("Studio estimate")).toHaveCount(0);

    await page.getByLabel("Studio file (.json)").setInputFiles(DETAIL);
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    await expect(page.getByRole("alert").first()).toBeVisible();
    await expect(page.getByTestId("studio-preview")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save import" })).toBeDisabled();
    await expect(page.getByRole("status").filter({ hasText: "Import saved" })).toHaveCount(0);
    await expect(page.getByText("Studio estimate")).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});
