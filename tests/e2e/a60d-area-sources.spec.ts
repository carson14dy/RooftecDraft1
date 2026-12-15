import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A60d T3: Settings, Areas, "Area data sources" (the Owner's block). The pane shows Missoula's two layers with their buttons and the Sioux Falls
// line. No press reaches a real service: the refresh POST is answered by this spec. Synthetic data only. Needs DATABASE_URL.
const client = clientFor("a60d-area-sources");
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.setTimeout(120_000);

test("the Owner sees Area data sources with Missoula's layers and the Sioux Falls line", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const company = `E2E A60d Office ${Date.now()}`;
  const login = { email: `a60d-owner-${Date.now()}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", company, "--email", login.email, "--name", "A60d Owner",
    "--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const token = out.trim().split("\n").at(-1)!;
  const anon = await apiRequest.newContext({ baseURL: base, extraHTTPHeaders: { origin: base, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: base, ...client(1) } })).ok()).toBe(true);
  const page = await context.newPage();
  // The data region of an area is read-only through the API (migration 180 sets it for the two backfilled companies), so this spec sets it
  // as the database owner does, for its own company only.
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const setRegion = (area: string, region: string) =>
    db.query("update area set data_region_key = $1 where name = $2 and company_id = (select id from company where name = $3)", [region, area, company]);
  await setRegion("Missoula, MT", "us-mt-missoula");

  let posted: unknown = null;
  await page.route("**/api/city/refresh", async (route) => {
    posted = route.request().postDataJSON();
    await route.fulfill({ status: 202, contentType: "application/json", body: JSON.stringify({ run: { id: "stub", state: "done" } }) });
  });

  await page.goto("/settings/areas");
  const block = page.getByTestId("settings-area-sources");
  await expect(block.getByRole("heading", { name: "Area data sources" })).toBeVisible();
  // Missoula's area carries its data region (us-mt-missoula); a layer never read shows the words, never a zero.
  const parcels = block.locator('li[data-layer="parcels"]');
  const permits = block.locator('li[data-layer="permits"]');
  await expect(parcels).toContainText("Parcels");
  await expect(permits).toContainText("Roofing permits");
  await expect(parcels).toContainText("Not read yet");
  await expect(block).toContainText("Montana State Library, Department of Revenue");
  await expect(block).toContainText("Owner names on record are shown to the Owner, an Admin, the Project manager and Sales. No phone number or email address is taken.");
  await expect(block).toContainText("Mailing: off for Montana rows until Carson and counsel answer (Montana law, MCA 2-6-1017).");

  // Nothing ran on a timer; a press goes to the stub with the layer and the region.
  expect(posted).toBeNull();
  await parcels.getByRole("button", { name: /^Refresh Parcels/ }).click();
  await expect.poll(() => posted).toEqual({ layer: "parcels", region: "us-mt-missoula" });

  // The Sioux Falls area shows its one line and no controls of its own.
  const sf = await context.request.post("/api/areas", { data: { name: "Sioux Falls, SD", state: "SD", timeZone: "America/Chicago", centre: { lon: -96.7311, lat: 43.5446 }, zoom: 11, bbox: [-97.0, 43.3, -96.4, 43.8] } });
  expect(sf.status(), await sf.text()).toBe(201);
  await setRegion("Sioux Falls, SD", "us-sd-sioux-falls");
  await page.reload();
  const line = page.getByTestId("area-sources-sioux-falls");
  await expect(line).toHaveText("Sioux Falls City data refreshes from Data sources.");
  await expect(page.getByTestId("settings-area-sources").getByRole("button", { name: /Refresh/ })).toHaveCount(2);
  await expect(page.getByTestId("settings-area-sources").getByRole("button", { name: /Sioux Falls/ })).toHaveCount(0);
  await db.end();
  await context.close();
});
