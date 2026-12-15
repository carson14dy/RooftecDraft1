import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A60b part 1: the map's area switcher keeps the viewer's choice in this browser (localStorage rooftec.area), and a lead made from the New lead
// sheet carries the chosen area. The company has Missoula (default) and Sioux Falls. The address is typed (no network geocoding; tiles blocked).
// Synthetic data only. Needs DATABASE_URL. The sign-in carries this spec's own client address (tests/e2e/addresses.ts).
const client = clientFor("a60b-area");
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.setTimeout(120_000);

// The switcher is drawn only once the map is ready (style loaded), so the tile host is answered as in mx2-map.spec.ts: the style's TileJSON, no tiles.
const TILEJSON = { tilejson: "2.2.0", tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };

const SIOUX_FALLS = { name: "Sioux Falls, SD", state: "SD", timeZone: "America/Chicago", centre: { lon: -96.73, lat: 43.545 }, zoom: 11, bbox: [-97.0, 43.3, -96.4, 43.8] };

test("the Owner picks Sioux Falls on the map, the choice is stored, and a new lead carries that area", async ({ playwright, baseURL }) => {
  const base = baseURL!;
  const login = { email: `a60b-owner-${Date.now()}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A60b Office", "--email", login.email, "--name", "A60b Owner",
    "--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL: base, extraHTTPHeaders: { origin: base, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  // A browser with software WebGL (as on a phone), as mx2-map.spec.ts launches it.
  const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  try {
    expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: base, ...client(1) } })).ok()).toBe(true);
    const sf = await context.request.post("/api/areas", { data: SIOUX_FALLS });
    expect(sf.status(), await sf.text()).toBe(201);
    const areas = (await (await context.request.get("/api/areas")).json()).areas as { id: string; name: string; isDefault: boolean }[];
    const missoulaId = areas.find((a) => a.name === "Missoula, MT")!.id;
    const siouxId = areas.find((a) => a.name === "Sioux Falls, SD")!.id;
    expect(areas.find((a) => a.isDefault)!.id).toBe(missoulaId);

    const page = await context.newPage();
    await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    await page.route("https://tiles.openfreemap.org/planet", (r) => r.fulfill({ json: TILEJSON }));
    await page.route("https://tiles.openfreemap.org/planet/**", (r) => r.fulfill({ status: 404, body: "" }));
    await page.route("https://tiles.openfreemap.org/natural_earth/**", (r) => r.fulfill({ status: 404, body: "" }));
    // No network geocoding: the sheet's address search is answered with no match, so the typed address is the one result.
    await page.route("**/api/geocode**", (r) =>
      r.fulfill({ json: { query: "", city: { status: "unavailable", candidates: [] }, census: { status: "no_match", match: null }, notice: "" } }),
    );

    await page.goto("/maps");
    const picker = page.getByTestId("map-area");
    await expect(picker).toBeVisible();
    await expect(picker).toHaveValue(missoulaId);
    await expect(picker.locator("option:checked")).toHaveText("Missoula, MT");

    await picker.selectOption({ label: "Sioux Falls, SD" });
    await expect(picker).toHaveValue(siouxId);
    expect(await page.evaluate(() => window.localStorage.getItem("rooftec.area"))).toBe(siouxId);

    // A reload keeps the choice, and New lead opens on the map page.
    await page.goto("/maps?new=lead");
    await expect(page.getByTestId("map-area")).toHaveValue(siouxId);
    const dialog = page.getByRole("dialog", { name: "New lead" });
    await expect(dialog).toBeVisible();
    const address = `${700 + (Date.now() % 90)} Area Test Ave`;
    await dialog.locator("#kit-f-addr").fill(address);
    await dialog.getByRole("list", { name: "Address matches" }).getByRole("button").last().click();
    await dialog.locator("#kit-f-source").selectOption("referral");
    await dialog.locator("#kit-f-next").fill("Call the customer");
    await dialog.locator("#kit-f-due").fill("tomorrow");
    await dialog.getByRole("button", { name: "Create lead" }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}\/lead$/);
    const projectId = page.url().match(/projects\/([0-9a-f-]{36})/)![1]!;

    const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await db.connect();
    try {
      const { rows } = await db.query<{ area_id: string | null }>("select area_id from project where id = $1", [projectId]);
      expect(rows[0]?.area_id).toBe(siouxId);
    } finally {
      await db.end();
    }
  } finally {
    await browser.close();
  }
});
