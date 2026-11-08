import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, type Page, test } from "@playwright/test";

// T6 (§19): the correct property survives a reload; no stale cross-property data under delayed answers;
// a pin-only property saves; the geocoder down still works (FX01, B1.1, A23). Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const BLANK_STYLE = { version: 8, sources: {}, layers: [{ id: "ground", type: "background", paint: { "background-color": "#eef0f2" } }] };
let email = "";
const password = `E2e-${randomUUID().slice(0, 8)}-pass`;

test.beforeAll(async ({ request, baseURL }) => {
  email = `owner-${Date.now()}@rooftec.test`;
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Roofing", "--email", email, "--name", "E2E Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const token = out.trim().split("\n").at(-1)!;
  const res = await request.post("/api/auth/reset-password", { data: { token, newPassword: password }, headers: { origin: baseURL! } });
  expect(res.ok()).toBe(true);
});

async function signIn(page: Page) {
  // Map tiles are not fetched in tests: a blank style keeps the map working without the network.
  await page.route("https://tiles.openfreemap.org/styles/**", (r) => r.fulfill({ json: BLANK_STYLE }));
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // Changed in design draft 1: sign-in now lands on /pipeline (approved decision 6); these tests need the map.
  await expect(page).toHaveURL(/\/pipeline/);
  await page.goto("/map");
}

test("a pin-only lead saves with address search down, and the property survives a reload", async ({ page }) => {
  await signIn(page);
  await page.route("**/api/geocode**", (r) =>
    r.fulfill({ json: { query: "x", city: { status: "unavailable", candidates: [] }, census: { status: "unavailable", match: null }, notice: "" } }),
  );
  await page.getByRole("button", { name: "New lead" }).click();
  await page.getByLabel("Address").fill("Somewhere on the edge of town");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("Address search is unavailable right now")).toBeVisible();
  await page.getByLabel("Address").fill("");
  await page.getByRole("button", { name: /Place a pin/ }).click();
  await page.getByLabel("Latitude").fill("43.55123");
  await page.getByLabel("Longitude").fill("-96.70123");
  await page.getByRole("button", { name: "Save lead" }).click();
  await expect(page).toHaveURL(/property=/);
  const heading = page.getByTestId("property-address");
  await expect(heading).toHaveText("Pin at 43.55123, -96.70123");
  await expect(page.getByText("Manual pin (entered)")).toBeVisible();
  const url = page.url();
  await page.reload();
  expect(page.url()).toBe(url);
  await expect(page.getByTestId("property-address")).toHaveText("Pin at 43.55123, -96.70123");
});

test("a late answer for the previous property never replaces the current one", async ({ page }) => {
  await signIn(page);
  const make = async (addressLine: string, lat: number) => {
    const res = await page.request.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Inspect",
        nextActionDue: "2026-11-12",
        property: { addressLine, city: "Sioux Falls", lat, lng: -96.72, locationSource: "manual_pin" },
      },
      headers: { origin: new URL(page.url()).origin },
    });
    expect(res.ok()).toBe(true);
    return (await res.json()).project.property_id as string;
  };
  const slow = await make(`100 Slow St ${Date.now()}`, 43.531);
  const fast = await make(`200 Fast St ${Date.now()}`, 43.532);
  await page.route(`**/api/properties/${slow}`, async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await r.continue();
  });
  await page.goto("/map");
  // the list; each property also has a map marker with the same name
  const list = page.getByRole("navigation", { name: "Property list" });
  await list.getByRole("button", { name: /^100 Slow St/ }).click();
  await list.getByRole("button", { name: /^200 Fast St/ }).click();
  await expect(page.getByTestId("property-address")).toHaveText(/^200 Fast St/);
  await page.waitForTimeout(2000);
  await expect(page.getByTestId("property-address")).toHaveText(/^200 Fast St/);
  expect(page.url()).toContain(fast);
});

test("a City match keeps only its source id, and the Census point is stored as a draft", async ({ page }) => {
  await signIn(page);
  const line = `300 City Match Ave ${Date.now()}`;
  await page.route("**/api/geocode**", (r) =>
    r.fulfill({
      json: {
        query: line,
        city: { status: "ok", candidates: [{ address: line, score: 100, type: "PointAddress", sourceId: "77001", display: { lat: 43.6, lng: -96.6 } }] },
        census: { status: "ok", match: { address: `${line}, SIOUX FALLS, SD, 57105`, point: { lat: 43.5401, lng: -96.7401 }, sourceId: "tiger:1:R" } },
        notice: "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.",
      },
    }),
  );
  await page.getByRole("button", { name: "New lead" }).click();
  await page.getByLabel("Address").fill(line);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("not endorsed or certified by the Census Bureau")).toBeVisible();
  await page.getByRole("button", { name: new RegExp(line) }).click();
  await page.getByRole("button", { name: "Save lead" }).click();
  await expect(page.getByText("Census point (draft)")).toBeVisible();
  const id = new URL(page.url()).searchParams.get("property")!;
  const detail = await (await page.request.get(`/api/properties/${id}`)).json();
  expect(detail).toMatchObject({ city_source_id: "77001", location_source: "census_geocoder", location_label: "draft", lat: 43.5401, lng: -96.7401 });
});
