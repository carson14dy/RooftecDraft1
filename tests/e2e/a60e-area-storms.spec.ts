import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A60e: Settings, Areas. An area whose region has no public-data source says so ("No data sources yet for this area"), an area with no region at
// all says that too, and every area with a data region has its "Import storms" button; all of it in Español when the person's language is Español.
// No press reaches a real service: the storm-import GET is answered by this spec and no POST is made. Synthetic data only. Needs DATABASE_URL.
const client = clientFor("a60e-area-storms");
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.setTimeout(120_000);

test("Areas show the no-source and no-region lines and Import storms, in English and in Español", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const company = `E2E A60e Office ${Date.now()}`;
  const login = { email: `a60e-owner-${Date.now()}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", company, "--email", login.email, "--name", "A60e Owner",
    "--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const token = out.trim().split("\n").at(-1)!;
  const anon = await apiRequest.newContext({ baseURL: base, extraHTTPHeaders: { origin: base, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: base, ...client(1) } })).ok()).toBe(true);
  const page = await context.newPage();

  // Three areas: Missoula (a region with a source), Helena (a region of its own, no source) and Bozeman (no region at all). The region of an area is
  // read-only through the API, so this spec sets it as the database owner does, for its own company only.
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const setRegion = (area: string, region: string | null) =>
    db.query("update area set data_region_key = $1 where name = $2 and company_id = (select id from company where name = $3)", [region, area, company]);
  const newArea = async (name: string, centre: { lon: number; lat: number }, bbox: number[]) => {
    const r = await context.request.post("/api/areas", { data: { name, state: "MT", timeZone: "America/Denver", centre, zoom: 11, bbox } });
    expect(r.status(), await r.text()).toBe(201);
  };
  await setRegion("Missoula, MT", "us-mt-missoula");
  await newArea("Helena, MT", { lon: -112.0391, lat: 46.5927 }, [-112.2, 46.5, -111.9, 46.7]);
  await newArea("Bozeman, MT", { lon: -111.0429, lat: 45.6770 }, [-111.2, 45.6, -110.9, 45.8]);
  const region = await db.query("select data_region_key from area where name = 'Helena, MT' and company_id = (select id from company where name = $1)", [company]);
  expect(region.rows[0].data_region_key, "a new area takes a region (migration 254)").toBeTruthy();
  expect(region.rows[0].data_region_key).not.toBe("us-mt-missoula");
  await setRegion("Bozeman, MT", null);

  let posts = 0;
  await page.route("**/api/areas/*/storm-import", async (route) => {
    if (route.request().method() !== "GET") {
      posts += 1;
      return route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
    }
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ run: { id: "stub", state: "done", from: "2026-11-15", to: "2026-12-14", reportsStored: 4, meshDays: 2, sourceDaysUnavailable: 3, failure: null } }) });
  });

  await page.goto("/settings/areas");
  const block = page.getByTestId("settings-area-sources");
  await expect(block.getByRole("heading", { name: "Area data sources" })).toBeVisible();
  const helena = block.locator('[data-testid="area-sources-none"][data-area="Helena, MT"]');
  const bozeman = block.locator('[data-testid="area-sources-none"][data-area="Bozeman, MT"]');
  await expect(helena).toHaveText("Helena, MT: No data sources yet for this area");
  await expect(bozeman).toHaveText("Bozeman, MT: This area has no data region yet. No data sources yet for this area");
  await expect(block.locator('[data-testid="area-sources-none"][data-area="Missoula, MT"]')).toHaveCount(0);

  // Import storms: one for each area with a data region (Missoula and Helena), none for the area without one; its words are the run's.
  const storms = page.getByTestId("storm-import");
  await expect(storms).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Import storms for Missoula, MT" })).toHaveText("Import storms");
  await expect(page.getByRole("button", { name: "Import storms for Helena, MT" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Import storms for Bozeman/ })).toHaveCount(0);
  await expect(storms.first().getByTestId("storm-import-state")).toHaveText("Last storm import: 2026-11-15 to 2026-12-14. 4 reports and 2 radar days stored. 3 source days unavailable.");

  // Español: the same screen reads Spanish, the aria-label too; names and dates stay as they are.
  expect((await context.request.put("/api/me/language", { data: { language: "es" }, headers: { origin: base } })).ok()).toBe(true);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(helena).toHaveText("Helena, MT: Aún no hay fuentes de datos para esta área");
  await expect(bozeman).toHaveText("Bozeman, MT: Esta área aún no tiene una región de datos. Aún no hay fuentes de datos para esta área");
  await expect(page.getByRole("button", { name: "Importar tormentas de Missoula, MT" })).toHaveText("Importar tormentas");
  await expect(storms.first().getByTestId("storm-import-state")).toHaveText("Última importación de tormentas: del 2026-11-15 al 2026-12-14. 4 informes y 2 días de radar guardados. 3 días de fuente no disponibles.");
  expect(posts, "nothing pressed Import storms").toBe(0);

  expect((await context.request.put("/api/me/language", { data: { language: "en" }, headers: { origin: base } })).ok()).toBe(true);
  await db.end();
  await context.close();
});
