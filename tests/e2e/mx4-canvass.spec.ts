import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, type Page, type PlaywrightWorkerArgs, test } from "@playwright/test";
import pg from "pg";

import { clientAddress } from "./addresses";

// MX4 (2026-11-08), re-pointed to /canvass on 2026-12-14 when the old Cream map (/map) was retired: a door-knock outcome waits for the
// canvasser's peddler licence (W6); Do not knock is permanent (LP3). Synthetic buildings only. Needs DATABASE_URL.
// The old Canvass tab's status filter, selection list and assign, territory, licence and CSV tools are a42-canvass.spec.ts's (A42b). The drawer's
// note box ("Note", "Save note", P-101) and its Directions button are on /canvass too, and are checked below.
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

async function onCanvass(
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

test("a door result with no peddler licence warns and goes ahead on Acknowledge; then the status, a note and Directions follow in the drawer", async ({ playwright, baseURL }) => {
  await onCanvass({ playwright, baseURL }, 1, { width: 1440, height: 900 }, "owner", async (page) => {
    await page.goto(`/canvass#building=${knockHouse}`);
    const drawer = page.locator("#kit-p101");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("group", { name: "Door result" })).toBeVisible();
    await expect(drawer).toContainText("A door result needs your peddler license on file.");
    // Legal 1 part 3: the tile is on; the press shows the warning with Acknowledge, and Acknowledge records the result.
    await expect(drawer.getByRole("button", { name: "Interested", exact: true })).toBeEnabled();
    await drawer.getByRole("button", { name: "Interested", exact: true }).click();
    const ask = page.locator("[data-canvass-acknowledge]");
    await expect(ask).toContainText("peddler license on file first");
    await ask.getByRole("button", { name: "Acknowledge", exact: true }).click();
    await expect(ask).toHaveCount(0);
    await page.reload();
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("list").last()).toContainText("Interested");
    // The Owner/Admin records their own licence (W6) under Canvass.
    const me = await (await page.request.get("/api/me")).json();
    const members = (await (await page.request.get("/api/members")).json()) as Array<{ id: string; user_id: string }>;
    const mine = members.find((m) => m.user_id === me.userId)!;
    const lic = await page.request.post("/api/canvass/licences", { data: { membershipId: mine.id, licenceNumber: `PL-E2E-${RUN}`, expiresOn: null }, headers: { origin: baseURL! } });
    expect(lic.status()).toBe(201);
    await page.reload();
    await expect(drawer.getByRole("button", { name: "Interested", exact: true })).toBeEnabled();
    await drawer.getByRole("button", { name: "Interested", exact: true }).click();
    await expect(drawer.getByRole("list").last()).toContainText("Interested");
    // A note: saved through the drawer's own box and read back in its history list.
    await drawer.getByLabel("Note", { exact: true }).fill("Side gate locked; try after five.");
    await drawer.getByRole("button", { name: "Save note" }).click();
    await expect(drawer.getByRole("list").last()).toContainText("Side gate locked; try after five.");
    await expect(drawer.getByRole("list").last()).toContainText("Interested");
    // Directions opens the maps app in a new tab (window.open), never a call or text; the page's window.open is stood in for to read where it points.
    await page.evaluate(() => {
      (window as unknown as { __opened: string[] }).__opened = [];
      window.open = (url) => { (window as unknown as { __opened: string[] }).__opened.push(String(url)); return null; };
    });
    await drawer.getByRole("button", { name: "Directions", exact: true }).click();
    const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^https:\/\/(www\.google\.com\/maps\/dir\/\?api=1&destination=43\.\d{6},-96\.752000|maps\.apple\.com\/\?daddr=43\.\d{6},-96\.752000)$/);
    expect((await (await page.request.get(`/api/canvass/buildings/${knockHouse}`)).json()).status).toBe("interested");
  });
});

test("an Estimator records Do not knock without a licence, it stays for good, and assigning is not offered", async ({ playwright, baseURL }) => {
  await onCanvass({ playwright, baseURL }, 2, { width: 1440, height: 900 }, "estimator", async (page) => {
    await page.goto(`/canvass#building=${signHouse}`);
    const drawer = page.locator("#kit-p101");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByLabel("Assigned to")).toHaveCount(0);
    // Come back is offered as a result beside the others (A42a-1, W19).
    await expect(drawer.getByRole("button", { name: "Come back", exact: true })).toBeVisible();
    await drawer.getByRole("button", { name: "Do not knock", exact: true }).click();
    // Do not knock asks why first (W20): the two reasons, and nothing is recorded until one is picked.
    const sheet = page.locator('[data-sh-pop="P-100"]');
    await expect(sheet).toContainText("Do not knock is permanent for this building.");
    await expect(sheet.getByRole("button", { name: "Sign posted", exact: true })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Asked not to return", exact: true })).toBeVisible();
    await sheet.getByRole("button", { name: "Mark do not knock", exact: true }).click();
    // Gates 3: with no reason the server answers with a warning (nothing written); the sheet shows it and a reason can still be picked.
    await expect(sheet).toContainText("Do not knock is recorded with a reason (Sign posted or Asked not to return) and none was given. The reason will show as not recorded. Press Mark do not knock again to Acknowledge.");
    await sheet.getByRole("button", { name: "Sign posted", exact: true }).click();
    await sheet.getByRole("button", { name: "Mark do not knock", exact: true }).click();
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("Do not knock is permanent.");
    await expect(drawer).toContainText("Reason: Sign posted.");
    await expect(drawer.getByRole("group", { name: "Door result" })).toHaveCount(0);
    // Even straight through the API it stays.
    const again = await page.request.post(`/api/canvass/buildings/${signHouse}/events`, { data: { idempotencyKey: randomUUID(), kind: "status", status: "not_visited" }, headers: { origin: baseURL! } });
    expect(again.status()).toBe(409);
    expect((await again.json()).error).toBe("do_not_knock_permanent");
  });
});

test("on a phone the Canvass page and its drawer fit the screen", async ({ playwright, baseURL }) => {
  await onCanvass({ playwright, baseURL }, 3, { width: 390, height: 844 }, "owner", async (page) => {
    await page.goto(`/canvass#building=${knockHouse}`);
    await expect(page.getByRole("heading", { name: "Canvass", level: 1 })).toBeVisible();
    await expect(page.locator("#kit-p101")).toBeVisible();
    const scroll = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(scroll).toBeLessThanOrEqual(0);
  });
});
