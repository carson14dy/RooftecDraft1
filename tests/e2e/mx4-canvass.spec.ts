import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, type Page, type PlaywrightWorkerArgs, test } from "@playwright/test";
import pg from "pg";

import { clientAddress } from "./addresses";

// MX4 (2026-11-08): canvassing in the building drawer and the Canvass tab. A door-knock outcome waits for the
// canvasser's peddler licence (W6); Do not knock is permanent (LP3). Synthetic buildings only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const TILEJSON = { tilejson: "2.2.0", tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };
const password = `E2e-${randomUUID().slice(0, 8)}-pass`;
let owner = "";
let estimator = "";
const RUN = 1 + Math.floor(Math.random() * 250);
const AT = { lat: 43.531, lng: -96.752 };
let knockHouse = "";
let signHouse = "";

test.beforeAll(async ({ request, baseURL }) => {
  owner = `mx4-owner-${Date.now()}@rooftec.test`;
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "MX4 Roofing", "--email", owner, "--name", "MX4 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const token = out.trim().split("\n").at(-1)!;
  expect((await request.post("/api/auth/reset-password", { data: { token, newPassword: password }, headers: { origin: baseURL! } })).ok()).toBe(true);
  const signIn = await request.post("/api/auth/sign-in/email", { data: { email: owner, password }, headers: { origin: baseURL!, "x-forwarded-for": clientAddress("mx4-canvass", 0) } });
  expect(signIn.ok()).toBe(true);
  estimator = `mx4-est-${Date.now()}@rooftec.test`;
  const invite = await request.post("/api/members", { data: { email: estimator, name: "MX4 Estimator", role: "estimator" }, headers: { origin: baseURL! } });
  expect(invite.status(), await invite.text()).toBe(201);
  const { setPasswordToken } = (await invite.json()) as { setPasswordToken: string };
  expect((await request.post("/api/auth/reset-password", { data: { token: setPasswordToken, newPassword: password }, headers: { origin: baseURL! } })).ok()).toBe(true);

  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const add = async (lat: number, lng: number) =>
      (
        await db.query<{ id: string }>(
          `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, location, footprint, release, seen_at)
           values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', 1500, 'Manual', st_setsrid(st_makepoint($3, $2), 4326),
                   st_multi(st_makeenvelope($3 - 0.00008, $2 - 0.00006, $3 + 0.00008, $2 + 0.00006, 4326)), 'synthetic e2e', now())
           returning id`,
          [randomUUID(), lat, lng],
        )
      ).rows[0]!.id;
    knockHouse = await add(AT.lat + (RUN % 50) * 0.0001, AT.lng);
    signHouse = await add(AT.lat + (RUN % 50) * 0.0001, AT.lng + 0.0004);
    await db.query(
      `insert into building_source (region_key, source, release, checked_at, ok, stored, refused, credit) values ('us-sd-sioux-falls', 'usa_structures', 'synthetic e2e', now(), true, 2, 0, 'Buildings: synthetic e2e credit (CC BY 4.0).')
       on conflict (region_key, source) do nothing`,
    );
  } finally {
    await db.end();
  }
});

async function onMap(
  { playwright, baseURL }: { playwright: PlaywrightWorkerArgs["playwright"]; baseURL: string | undefined },
  n: number,
  viewport: { width: number; height: number },
  who: "owner" | "estimator",
  body: (page: Page) => Promise<void>,
) {
  const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const page = await (await browser.newContext({ baseURL, viewport, extraHTTPHeaders: { "x-forwarded-for": clientAddress("mx4-canvass", n) } })).newPage();
    await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    await page.route("https://tiles.openfreemap.org/planet", (r) => r.fulfill({ json: TILEJSON }));
    await page.route("https://tiles.openfreemap.org/planet/**", (r) => r.fulfill({ status: 404, body: "" }));
    await page.route("https://tiles.openfreemap.org/natural_earth/**", (r) => r.fulfill({ status: 404, body: "" }));
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(who === "owner" ? owner : estimator);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(who === "owner" ? /:\d+\/$/ : /\/maps$/);
    await body(page);
  } finally {
    await browser.close();
  }
}

test("a knock waits for the peddler licence; then the status, a note and the Canvass tab's list follow", async ({ playwright, baseURL }) => {
  await onMap({ playwright, baseURL }, 1, { width: 1440, height: 900 }, "owner", async (page) => {
    await page.goto(`/map?building=${knockHouse}`);
    const section = page.getByTestId("canvass-section");
    await expect(section).toContainText("Not visited");
    await expect(section.getByRole("button", { name: "Interested", exact: true })).toHaveAttribute("aria-disabled", "true");
    await expect(section).toContainText("peddler licence on file first");
    // The Owner/Admin records their own licence (W6) under Canvass.
    const me = await (await page.request.get("/api/me")).json();
    const members = (await (await page.request.get("/api/members")).json()) as Array<{ id: string; user_id: string }>;
    const mine = members.find((m) => m.user_id === me.userId)!;
    const lic = await page.request.post("/api/canvass/licences", { data: { membershipId: mine.id, licenceNumber: `PL-E2E-${RUN}`, expiresOn: null }, headers: { origin: baseURL! } });
    expect(lic.status()).toBe(201);
    await page.reload();
    await section.getByRole("button", { name: "Interested", exact: true }).click();
    await expect(section.locator(".canvass-now")).toContainText("Interested");
    await section.getByLabel("Note").fill("Side gate locked; try after five.");
    await section.getByRole("button", { name: "Save note" }).click();
    await expect(section.getByRole("list", { name: "Canvass history" })).toContainText("Side gate locked; try after five.");
    await expect(section.getByRole("list", { name: "Canvass history" })).toContainText("Interested");
    await expect(section.getByRole("link", { name: "Apple Maps" })).toHaveAttribute("href", /^https:\/\/maps\.apple\.com\/\?daddr=/);
    // The map asks for the company's statuses in view, for the dots.
    const statuses = page.waitForResponse((r) => r.url().includes("/api/canvass?west=") && r.status() === 200);
    await page.getByRole("button", { name: /Back to the list/ }).click();
    await page.getByRole("tab", { name: "Canvass" }).click();
    await page.getByRole("button", { name: "Zoom out" }).click();
    await statuses;
    const panel = page.getByTestId("canvass-panel");
    await panel.getByRole("group", { name: "Status" }).getByRole("button", { name: /^Interested/ }).click();
    const rows = panel.getByRole("list", { name: "Selected buildings" });
    await expect(rows.getByRole("button", { name: /Interested/ })).toHaveCount(1);
    await expect(panel).toContainText("never creates leads");
    // Owner/Admin tools: assign, territory, licences, export.
    await expect(panel.getByRole("link", { name: "Download the canvass CSV" })).toHaveAttribute("href", "/api/canvass/export.csv");
    await rows.getByRole("button", { name: /Interested/ }).click();
    await expect(page).toHaveURL(new RegExp(`building=${knockHouse}`));
    await expect(page.getByTestId("canvass-section")).toContainText("Interested");
  });
});

test("an Estimator records Do not knock without a licence, it stays for good, and assigning is not offered", async ({ playwright, baseURL }) => {
  await onMap({ playwright, baseURL }, 2, { width: 1440, height: 900 }, "estimator", async (page) => {
    page.on("dialog", (d) => void d.accept());
    await page.goto(`/map?building=${signHouse}`);
    const section = page.getByTestId("canvass-section");
    await expect(section).toContainText("Not visited");
    await expect(section.getByLabel("Assigned to")).toHaveCount(0);
    // Come back is offered as a result beside the others (A42a-1, W19).
    await expect(section.getByRole("button", { name: "Come back" })).toBeVisible();
    await section.getByRole("button", { name: "Do not knock" }).click();
    // Do not knock asks why first (W20): the two reasons, and nothing is recorded until one is picked.
    await expect(section.getByRole("button", { name: "Sign posted" })).toBeVisible();
    await expect(section.getByRole("button", { name: "Asked not to return" })).toBeVisible();
    await expect(section.locator(".canvass-now")).not.toContainText("Do not knock");
    await section.getByRole("button", { name: "Sign posted" }).click();
    await expect(section.locator(".canvass-now")).toContainText("Do not knock");
    await expect(section.locator(".canvass-now")).toContainText("Sign posted");
    await expect(section).toContainText("Do not knock is permanent");
    await expect(section.getByRole("group", { name: "Set the canvass status" })).toHaveCount(0);
    // Even straight through the API it stays.
    const again = await page.request.post(`/api/canvass/buildings/${signHouse}/events`, { data: { idempotencyKey: randomUUID(), kind: "status", status: "not_visited" }, headers: { origin: baseURL! } });
    expect(again.status()).toBe(409);
    expect((await again.json()).error).toBe("do_not_knock_permanent");
  });
});

test("on a phone the Canvass tab fits the screen with finger-sized tiles", async ({ playwright, baseURL }) => {
  await onMap({ playwright, baseURL }, 3, { width: 390, height: 844 }, "owner", async (page) => {
    await page.goto(`/map?tab=canvass&building=${knockHouse}`);
    await page.getByRole("button", { name: /Back to canvassing/ }).click();
    const panel = page.getByTestId("canvass-panel");
    await expect(panel).toBeVisible();
    for (const name of ["This map view", "Not visited", "Do not knock"]) {
      const box = (await panel.getByRole("button", { name: new RegExp(`^${name}`) }).first().boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(48);
    }
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(scroll).toBeLessThanOrEqual(0);
  });
});
