import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, type Page, type PlaywrightWorkerArgs, test } from "@playwright/test";
import pg from "pg";

import { clientAddress } from "./addresses";

// T6 (§19): the correct property survives a reload; no stale cross-property data under delayed answers;
// a pin-only property saves; the geocoder down still works (FX01, B1.1, A23). Needs DATABASE_URL.
// 2026-12-14: the old Cream map (/map) was retired; these run on /maps, the New lead sheet (P-15) and the property page (/properties/:id).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const TILEJSON = { tilejson: "2.2.0", tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };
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

// `n` puts a page that has no client address yet under its own (the withWebGL pages already carry theirs).
async function signIn(page: Page, n?: number) {
  if (n !== undefined) await page.context().setExtraHTTPHeaders({ "x-forwarded-for": clientAddress("t6-property", n) });
  // The style itself is built into the app (app/map/). Its tile source's TileJSON is answered here, tiles answer 404
  // (an empty tile, no error) and sprites and fonts are not fetched, so the map starts without the network and the
  // source-down panel (shown when that TileJSON cannot be reached) stays away.
  // Playwright runs the last-registered route first, so the catch-all comes first and the specific answers after it.
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await page.route("https://tiles.openfreemap.org/planet", (r) => r.fulfill({ json: TILEJSON }));
  await page.route("https://tiles.openfreemap.org/planet/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("https://tiles.openfreemap.org/natural_earth/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  // A26: the Owner/Admin signs in to the Dashboard at /; these tests need the map.
  await expect(page).toHaveURL(/:\d+\/$/);
  await page.goto("/maps");
}

test("a pin-only lead saves with address search down, and the property survives a reload", async ({ page }) => {
  await signIn(page, 4);
  await page.route("**/api/geocode**", (r) =>
    r.fulfill({ json: { query: "x", city: { status: "unavailable", candidates: [] }, census: { status: "unavailable", match: null }, notice: "" } }),
  );
  // New lead (P-15) on /maps with a pin from the map: no address is needed.
  await page.goto("/maps?new=lead&lat=43.55123&lng=-96.70123");
  const dialog = page.getByRole("dialog", { name: "New lead" });
  await expect(dialog).toContainText("Pin set on the map");
  await dialog.locator("#kit-f-source").selectOption("referral");
  await dialog.locator("#kit-f-next").fill("Call the customer");
  await dialog.locator("#kit-f-due").fill("tomorrow");
  const save = page.waitForResponse((r) => r.url().endsWith("/api/projects") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Create lead" }).click();
  const propertyId = (await (await save).json()).project.property_id as string;
  await page.goto(`/properties/${propertyId}`);
  const heading = page.getByTestId("property-address");
  await expect(heading).toHaveText("Pin at 43.55123, -96.70123");
  await expect(page.getByText("Manual pin (entered)")).toBeVisible();
  const url = page.url();
  await page.reload();
  expect(page.url()).toBe(url);
  await expect(page.getByTestId("property-address")).toHaveText("Pin at 43.55123, -96.70123");
});

test("a late building answer never replaces the current one", async ({ page }) => {
  await signIn(page, 5);
  // /maps reads a building's drawer (GET /api/maps/buildings/:id/drawer) when a building is selected; an earlier selection's slower answer must not
  // overwrite the later one (the page's `live` guard in useMapsData, app/pages/maps/client.ts). Two synthetic buildings, each with a property of its own.
  const building = async (db: pg.Pool, lat: number) =>
    (
      await db.query<{ id: string }>(
        `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, location, footprint, release, seen_at)
         values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', 1400, 'Manual', st_setsrid(st_makepoint($3, $2), 4326),
                 st_multi(st_makeenvelope($3 - 0.00008, $2 - 0.00006, $3 + 0.00008, $2 + 0.00006, 4326)), 'synthetic e2e', now())
         returning id`,
        [randomUUID(), lat, -96.72],
      )
    ).rows[0]!.id;
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  let slowBuilding = "";
  let fastBuilding = "";
  try {
    slowBuilding = await building(db, 43.631);
    fastBuilding = await building(db, 43.632);
  } finally {
    await db.end();
  }
  const make = async (addressLine: string, buildingId: string, lat: number) => {
    const res = await page.request.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Inspect",
        nextActionDue: "2026-11-12",
        property: { addressLine, city: "Sioux Falls", buildingId, lat, lng: -96.72, locationSource: "manual_pin" },
      },
      headers: { origin: new URL(page.url()).origin },
    });
    expect(res.ok(), await res.text()).toBe(true);
  };
  await make(`100 Slow St ${Date.now()}`, slowBuilding, 43.631);
  await make(`200 Fast St ${Date.now()}`, fastBuilding, 43.632);
  await page.route(`**/api/maps/buildings/${slowBuilding}/drawer**`, async (r) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await r.continue();
  });
  const slowAnswer = page.waitForResponse((r) => r.url().includes(`/api/maps/buildings/${slowBuilding}/drawer`));
  // The slow building first, then the fast one while the slow answer is still out.
  await page.goto(`/maps#building=${slowBuilding}`);
  await page.evaluate((id) => { window.location.hash = `building=${id}`; }, fastBuilding);
  const drawer = page.locator("#pg-prop");
  await expect(drawer).toContainText("200 Fast St");
  // The slow answer arrives after the fast one is on screen, and changes nothing.
  await slowAnswer;
  await page.waitForTimeout(500);
  await expect(drawer).toContainText("200 Fast St");
  await expect(drawer).not.toContainText("100 Slow St");
  expect(page.url()).toContain(fastBuilding);
});

test("a City match keeps only its source id, and the Census point is stored as a draft", async ({ page }) => {
  await signIn(page, 6);
  const line =`300 City Match Ave ${Date.now()}`;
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
  await page.goto("/maps?new=lead");
  const dialog = page.getByRole("dialog", { name: "New lead" });
  await dialog.locator("#kit-f-addr").fill(line);
  // The City record's own row ("…, Sioux Falls"), not "Use “…” as typed", which is listed first while the search is still out.
  await expect(dialog).toContainText("not endorsed or certified by the Census Bureau");
  await dialog.getByRole("list", { name: "Address matches" }).getByRole("button", { name: new RegExp(`^${line}, Sioux Falls`) }).click();
  await dialog.locator("#kit-f-source").selectOption("referral");
  await dialog.locator("#kit-f-next").fill("Call the customer");
  await dialog.locator("#kit-f-due").fill("tomorrow");
  const save = page.waitForResponse((r) => r.url().endsWith("/api/projects") && r.request().method() === "POST");
  await dialog.getByRole("button", { name: "Create lead" }).click();
  const id = (await (await save).json()).project.property_id as string;
  const detail = await (await page.request.get(`/api/properties/${id}`)).json();
  expect(detail).toMatchObject({ city_source_id: "77001", location_source: "census_geocoder", location_label: "draft", lat: 43.5401, lng: -96.7401 });
});

// The property page on the new frame (owner-map part 1, 2026-12-14): /properties/:id opens in the office frame, and the Owner can read it and do
// everything the old page let him do: add an entry, add another source, select a source (with a reason), add a structure and add a section.
test.describe("the property page", () => {
  const makeProperty = async (page: Page, addressLine: string) => {
    const res = await page.request.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Inspect",
        nextActionDue: "2026-11-12",
        property: { addressLine, city: "Sioux Falls", lat: 43.541, lng: -96.731, locationSource: "manual_pin" },
      },
      headers: { origin: new URL(page.url()).origin },
    });
    expect(res.ok()).toBe(true);
    return (await res.json()).project.property_id as string;
  };

  test("reads inside the office frame: roof age stays unknown, the way back is Maps, and a missing property says so", async ({ page }) => {
    await signIn(page, 7);
    const line = `400 Frame St ${Date.now()}`;
    const id = await makeProperty(page, line);
    await page.goto(`/properties/${id}`);
    await expect(page.getByTestId("property-address")).toHaveText(line);
    await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Maps" })).toHaveAttribute("href", `/maps#property=${id}`);
    await expect(page.getByText("Manual pin (entered)")).toBeVisible();
    // The office frame is around it, not the old Cream screen.
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(page.locator(".canvas.property-page")).toHaveCount(0);
    const age = page.getByLabel("Roof age and evidence");
    await expect(age).toContainText("Unknown");
    await expect(age).toContainText("No roof evidence on file");
    expect(await age.innerText()).not.toMatch(/\b(19|20)\d{2}\b|\byears?\b/i);
    await expect(page.getByText("No entries yet.")).toBeVisible();
    await expect(page.getByText("A missing permit never means no work.").first()).toBeVisible();

    await page.goto(`/properties/${randomUUID()}`);
    await expect(page.getByRole("heading", { name: "Property unavailable" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Back to Maps" })).toHaveAttribute("href", "/maps");
  });

  test("the Owner adds an entry, adds another source, selects one with a reason, adds a structure and a section", async ({ page }) => {
    await signIn(page, 8);
    const id = await makeProperty(page, `500 Write Ave ${Date.now()}`);
    await page.goto(`/properties/${id}`);

    await page.getByText("+ Add an entry").click();
    await page.getByLabel("Year", { exact: true }).fill("2009");
    await page.getByLabel("Work", { exact: true }).fill("Reroof");
    await page.getByLabel("Source", { exact: true }).fill("Homeowner statement");
    await page.getByLabel("Source given by", { exact: true }).fill("Owner");
    await page.getByLabel("Source says", { exact: true }).fill("2008");
    await page.getByRole("button", { name: "Add entry" }).click();
    const entry = page.getByTestId("history-entry");
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText("Reroof");
    await expect(entry).toContainText("Homeowner statement");
    // Roof age stays unknown, and says the entry is not confirmed.
    await expect(page.getByLabel("Roof age and evidence")).toContainText("Entries are contractor-entered and not confirmed");

    await entry.getByText("+ Add another source").click();
    await entry.getByLabel("Another source: kind").fill("Rooftec inspection");
    await entry.getByLabel("Given by", { exact: true }).fill("Crew lead");
    await entry.getByLabel("What it says").fill("2009");
    await entry.getByRole("button", { name: "Add source" }).click();
    await expect(entry.getByText("Sources disagree")).toBeVisible();

    // Selecting a source asks why, in a field on the page; nothing is sent without a reason.
    await entry.getByText("Select this source").first().click();
    // Each unselected source has its own closed form; only the one just opened is in play.
    const picked = entry.locator("details[open]").filter({ has: page.getByRole("button", { name: "Select source" }) });
    await picked.getByLabel("Why this source? Both stay on file.").fill("Receipt on file");
    await picked.getByRole("button", { name: "Select source" }).click();
    await expect(entry.getByText("Receipt on file")).toBeVisible();
    await expect(entry.getByText("Selected", { exact: true })).toBeVisible();

    await page.getByLabel("New structure").fill("Detached garage");
    await page.getByLabel("Kind", { exact: true }).selectOption("detached_garage");
    await page.getByRole("button", { name: "Add structure" }).click();
    const garage = page.locator('[data-testid="structure"][data-structure="Detached garage"]');
    await expect(garage).toBeVisible();
    await expect(garage.getByText("No sections yet.")).toBeVisible();

    await garage.getByText("+ Add a section").click();
    await garage.getByLabel("Section name").fill("A · Garage");
    await garage.getByLabel("Pitch, rise per 12").fill("6.00");
    await garage.getByLabel("Stories").selectOption("2");
    await garage.getByRole("button", { name: "Add section" }).click();
    const line = garage.getByTestId("section-line");
    await expect(line).toHaveCount(1);
    await expect(line).toContainText("6.00/12");
    await expect(line).toContainText("2 stories");
    await expect(line).toContainText("layers not recorded");

    await page.reload();
    await expect(page.getByTestId("history-entry")).toHaveCount(1);
    await expect(page.getByTestId("section-line")).toHaveCount(1);
  });
});

// Software WebGL, so MapLibre starts here as it does on a phone: when WebGL is missing, MapLibre takes its class back
// off and draws nothing. Each of these tests opens a browser of its own (launch options in test.use would force a new
// worker), with its own client address, as behind the production proxy, so the sign-in rate limit never couples these
// sign-ins to the ones above.
async function withWebGL(
  { playwright, baseURL }: { playwright: PlaywrightWorkerArgs["playwright"]; baseURL: string | undefined },
  n: number,
  viewport: { width: number; height: number },
  body: (page: Page) => Promise<void>,
) {
  const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const context = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: { "x-forwarded-for": clientAddress("t6-property", n) } });
    await body(await context.newPage());
  } finally {
    await browser.close();
  }
}

// The map fills its panel (fixed 2026-11-08). MapLibre's stylesheet loads after app.css, and its
// `.maplibregl-map { position: relative }` undid `.map { position: absolute; inset: 0 }`, so the map was 0 px tall
// on every screen while every other test passed.
test.describe("the map fills its panel", () => {
  const screens = [
    { name: "a desktop", viewport: { width: 1280, height: 800 }, minPanel: 418 },
    { name: "a phone", viewport: { width: 390, height: 844 }, minPanel: 318 },
  ];
  for (const [n, screen] of screens.entries()) {
    test(`on ${screen.name} screen`, async ({ playwright, baseURL }) => {
      await withWebGL({ playwright, baseURL }, n, screen.viewport, async (page) => {
        await signIn(page);
        const map = page.getByTestId("map");
        // MapLibre has started: its class stays on only when it could draw.
        await expect(map).toHaveClass(/maplibregl-map/);
        await expect(page.getByText("The map could not start")).toHaveCount(0);
        const panel = (await page.getByTestId("maphost").locator(".map-wrap").boundingBox())!;
        // The host fills the board's map box (#kit-map, .kit-mbox): 320 px high on a phone (kit.css:281, Maps.css:59) and max(420px, 100vh - 260px) from
        // 601 px wide (Maps.css:50), less its 1 px border if the box is border-box (kit.css:240). The old map's own panel was 320.
        expect(panel.height).toBeGreaterThanOrEqual(screen.minPanel);
        // The map, and the canvas MapLibre draws on, take the whole panel.
        await expect.poll(async () => (await map.boundingBox())?.height ?? 0).toBeCloseTo(panel.height, 0);
        expect((await map.boundingBox())!.width).toBeCloseTo(panel.width, 0);
        await expect.poll(async () => (await page.locator(".maplibregl-canvas").boundingBox())?.height ?? 0).toBeCloseTo(panel.height, 0);
      });
    });
  }
});

// The aerial view (2026-11-08, Dec. 3): USDA NAIP 2023 for viewing only. No photo is fetched until Aerial photo is
// picked; then the flight date for the place in view shows with a reminder to check the building, and USDA is credited.
// The photo service is answered here, never reached.
test.describe("the aerial photo view", () => {
  const NAIP = "https://imagery.geoplatform.gov/iipp/rest/services/NAIP/NAIP2023_CONUS/ImageServer";

  test("shows the photo only when picked, with its flight date, the building check and the USDA credit", async ({ playwright, baseURL }) => {
    await withWebGL({ playwright, baseURL }, 2, { width: 1280, height: 800 }, async (page) => {
      const images: string[] = [];
      const queries: URL[] = [];
      await page.route(`${NAIP}/exportImage**`, (r) => {
        images.push(r.request().url());
        return r.abort();
      });
      await page.route(`${NAIP}/query**`, (r) => {
        queries.push(new URL(r.request().url()));
        return r.fulfill({ json: { features: [{ attributes: { name: "CRF_SD_2023", resolution: 9.6 } }, { attributes: { name: "m_4309627_sw_14_060_20230919_20231127", resolution: 0.6 } }] } });
      });
      await signIn(page);
      await expect(page.getByTestId("map")).toHaveClass(/maplibregl-map/);
      const host = page.getByTestId("maphost");
      const street = host.getByRole("button", { name: "Street" });
      const aerial = host.getByRole("button", { name: "Aerial photo" });
      await expect(street).toHaveAttribute("aria-pressed", "true");
      for (const button of [street, aerial]) {
        const box = (await button.boundingBox())!;
        // /maps draws these two buttons at the map host's own size: `.pg-maphost .map-mode button{min-width:32px;min-height:32px}` (app/pages/maps/MapHost.tsx:103).
        // The old map's 48 px touch target is not drawn on this page.
        expect(box.height).toBeGreaterThanOrEqual(32);
        expect(box.width).toBeGreaterThanOrEqual(32);
      }
      await page.waitForTimeout(1500);
      expect(images).toEqual([]);
      expect(queries).toEqual([]);

      await aerial.click();
      await expect(aerial).toHaveAttribute("aria-pressed", "true");
      const caption = page.getByTestId("aerial-caption");
      await expect(caption).toContainText("Aerial photo flown September 19, 2023");
      await expect(caption).toContainText("about 2 ft per pixel");
      await expect(caption).toContainText("Check the pin is on the right building");
      await expect.poll(() => images.length).toBeGreaterThan(0);
      await expect(page.locator(".maplibregl-ctrl-attrib")).toContainText("Aerial photo: USDA NAIP 2023");
      // Named fields only (plan §5): each photo's name and resolution, nothing else.
      expect(queries.length).toBeGreaterThan(0);
      for (const q of queries) {
        expect(q.searchParams.get("outFields")).toBe("name,resolution");
        expect(q.toString()).not.toContain("*");
      }

      await street.click();
      await expect(street).toHaveAttribute("aria-pressed", "true");
      await expect(caption).toHaveCount(0);
      await expect(page.locator(".maplibregl-ctrl-attrib")).not.toContainText("USDA NAIP");
    });
  });

  test("says the flight date is unknown when the photo service does not answer, and never guesses one", async ({ playwright, baseURL }) => {
    await withWebGL({ playwright, baseURL }, 3, { width: 390, height: 844 }, async (page) => {
      await page.route(`${NAIP}/**`, (r) => r.abort());
      await signIn(page);
      await expect(page.getByTestId("map")).toHaveClass(/maplibregl-map/);
      await page.getByTestId("maphost").getByRole("button", { name: "Aerial photo" }).click();
      const caption = page.getByTestId("aerial-caption");
      await expect(caption).toContainText("When it was flown here is unknown");
      await expect(caption).toContainText("Check the pin is on the right building");
      await expect(caption).not.toContainText("2023-");
      await expect(caption).not.toContainText("flown September");
    });
  });
});
