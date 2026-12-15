import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, type Page, type PlaywrightWorkerArgs, test } from "@playwright/test";
import pg from "pg";

import { clientAddress } from "./addresses";

// MX2 (2026-11-08), re-pointed to /maps on 2026-12-14 when the old Cream map (/map) was retired: the shared building index as
// dots, the building drawer, create-or-open from a building without a duplicate, a storm day over MX3's data, and Full screen
// and back. Synthetic buildings and storms only, seeded at the map's opening centre (−96.73, 43.545). Needs DATABASE_URL.
// The drawer's owner, mailing and contractor lines, the New lead sheet from a building and the storm-day link are in a41-maps.spec.ts.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const TILEJSON = { tilejson: "2.2.0", tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };
const password = `E2e-${randomUUID().slice(0, 8)}-pass`;
let owner = "";
let estimator = "";
const CENTRE = { lat: 43.545, lng: -96.73 };
let houseId = "";
/** A second house with no property, for the Estimator (the first gains the Owner's property in its own test). */
let quietHouseId = "";

async function bootstrap(request: import("@playwright/test").APIRequestContext, baseURL: string, email: string, role?: "estimator") {
  if (!role) {
    const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "MX2 Roofing", "--email", email, "--name", "MX2 Owner"], {
      env: { ...process.env, NODE_ENV: "production" },
      encoding: "utf8",
    });
    const token = out.trim().split("\n").at(-1)!;
    const res = await request.post("/api/auth/reset-password", { data: { token, newPassword: password }, headers: { origin: baseURL } });
    expect(res.ok()).toBe(true);
  }
}

test.beforeAll(async ({ request, baseURL }) => {
  owner = `mx2-owner-${Date.now()}@rooftec.test`;
  await bootstrap(request, baseURL!, owner);
  // An Estimator in the same company, invited by the Owner/Admin.
  const signIn = await request.post("/api/auth/sign-in/email", { data: { email: owner, password }, headers: { origin: baseURL!, "x-forwarded-for": clientAddress("mx2-map", 0) } });
  expect(signIn.ok()).toBe(true);
  estimator = `mx2-est-${Date.now()}@rooftec.test`;
  const invite = await request.post("/api/members", { data: { email: estimator, name: "MX2 Estimator", role: "estimator" }, headers: { origin: baseURL! } });
  expect(invite.status(), await invite.text()).toBe(201);
  const { setPasswordToken } = (await invite.json()) as { setPasswordToken: string };
  expect((await request.post("/api/auth/reset-password", { data: { token: setPasswordToken, newPassword: password }, headers: { origin: baseURL! } })).ok()).toBe(true);

  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const house = await db.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, image_date, location, footprint, release, seen_at)
       values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', 1450, 'Manual', '2025-05-03', st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.00008, $2 - 0.00006, $3 + 0.00008, $2 + 0.00006, 4326)), 'synthetic e2e', now())
       returning id`,
      [randomUUID(), CENTRE.lat, CENTRE.lng],
    );
    houseId = house.rows[0]!.id;
    quietHouseId = (
      await db.query<{ id: string }>(
        `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, location, footprint, release, seen_at)
         values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', 1300, 'Manual', st_setsrid(st_makepoint($3, $2), 4326),
                 st_multi(st_makeenvelope($3 - 0.00008, $2 - 0.00006, $3 + 0.00008, $2 + 0.00006, 4326)), 'synthetic e2e', now())
         returning id`,
        [randomUUID(), CENTRE.lat - 0.003, CENTRE.lng + 0.003],
      )
    ).rows[0]!.id;
    // Neighbours a block away, so the opening view shows a cluster.
    for (let i = 1; i <= 12; i++) {
      await db.query(
        `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, release, seen_at)
         values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326), 'synthetic e2e', now())`,
        [randomUUID(), CENTRE.lat + 0.0015 * (i % 4), CENTRE.lng + 0.0015 * Math.floor(i / 4)],
      );
    }
    await db.query(
      `insert into building_source (region_key, source, release, checked_at, ok, stored, refused, credit) values ('us-sd-sioux-falls', 'usa_structures', 'synthetic e2e', now(), true, 13, 0, 'Buildings: synthetic e2e credit (CC BY 4.0).')
       on conflict (region_key, source) do nothing`,
    );
    // One storm day: a hail report near the house at 06:00 UTC, and the radar grid ending 12:00 UTC that morning, with
    // an estimate over it. Both fall on the storm day that started the day before (12:00 to 12:00 UTC).
    await db.query(
      `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, place, office, preliminary)
       values ('us-sd-sioux-falls', 'spc_daily', $1, 'hail', date_trunc('day', now() - interval '2 days') + interval '6 hours', 1.25, 'in', st_setsrid(st_makepoint($3, $2), 4326)::geography, '2 W Sample Town', 'FSD', true)
       on conflict do nothing`,
      [`spc_daily:e2e:${randomUUID()}`, CENTRE.lat + 0.004, CENTRE.lng - 0.004],
    );
    await db.query(
      `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
       values ('us-sd-sioux-falls', 'mrms_mesh_max_1440', date_trunc('day', now() - interval '2 days') + interval '12 hours', 'CONUS/MESH_Max_1440min_00.50/e2e/synthetic.grib2.gz', $1, $2, 3, 3, 0.01, 0.01,
               '{30, 30, 0, 30, 30, -1, 0, -3, 0}', 30)
       on conflict (region_key, source, valid_at) do nothing`,
      [CENTRE.lat + 0.01, CENTRE.lng - 0.01],
    );
    await db.query(`insert into storm_source_check (region_key, source, checked_at, ok) values ('us-sd-sioux-falls', 'spc_daily', now(), true) on conflict (region_key, source) do nothing`);
  } finally {
    await db.end();
  }
});

/** A browser with software WebGL (as on a phone), its own client address, signed in and on /maps. */
async function onMap(
  { playwright, baseURL }: { playwright: PlaywrightWorkerArgs["playwright"]; baseURL: string | undefined },
  n: number,
  viewport: { width: number; height: number },
  who: "owner" | "estimator",
  body: (page: Page) => Promise<void>,
) {
  const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    const page = await (await browser.newContext({ baseURL, viewport, extraHTTPHeaders: { "x-forwarded-for": clientAddress("mx2-map", n) } })).newPage();
    await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    await page.route("https://tiles.openfreemap.org/planet", (r) => r.fulfill({ json: TILEJSON }));
    await page.route("https://tiles.openfreemap.org/planet/**", (r) => r.fulfill({ status: 404, body: "" }));
    await page.route("https://tiles.openfreemap.org/natural_earth/**", (r) => r.fulfill({ status: 404, body: "" }));
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(who === "owner" ? owner : estimator);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(who === "owner" ? /:\d+\/$/ : /\/maps$/);
    await page.goto("/maps");
    await expect(page.getByTestId("map")).toHaveClass(/maplibregl-map/);
    await body(page);
  } finally {
    await browser.close();
  }
}

/** Zooms the map in with its own button until building dots show (zoom 14 from the opening 11.5). */
async function zoomToDots(page: Page) {
  const tiles = page.waitForResponse((r) => /\/api\/buildings\/tiles\/1[45]\//.test(r.url()) && r.status() === 200);
  for (let i = 0; i < 4; i++) {
    await page.getByTestId("maphost").getByRole("button", { name: "Zoom in" }).click();
    await page.waitForTimeout(350);
  }
  await tiles;
  await page.waitForTimeout(800);
}

/** Taps the middle of the map, where the seeded house sits. */
async function tapCentre(page: Page) {
  const box = (await page.getByTestId("map").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** The storm day the seeded report and radar grid fall on: 06:00 UTC two days ago, a day that started 12:00 UTC the day before. */
function seededStormDay(): string {
  const t = new Date();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - 2, 6) - 12 * 3_600_000).toISOString().slice(0, 10);
}

test.describe("building dots (MX2)", () => {
  test("the map asks the app for building tiles, and a tap on a dot opens the building's drawer", async ({ playwright, baseURL }) => {
    await onMap({ playwright, baseURL }, 1, { width: 1440, height: 900 }, "owner", async (page) => {
      await zoomToDots(page);
      await tapCentre(page);
      // The drawer opens beside the map (a41-maps.spec.ts holds its owner, mailing and contractor lines). /maps' drawer (#pg-prop) never prints the
      // source's class ("Single Family Dwelling"); for a building the company has no property at it prints "Address unknown" and the jobs line.
      const drawer = page.locator("#pg-prop");
      await expect(drawer).toBeVisible();
      await expect(drawer.getByRole("heading", { name: "Saved property" })).toBeVisible();
      await expect(drawer).toContainText("Address unknown");
      await expect(drawer.getByRole("list").first()).toContainText("No open job");
      await expect(drawer).not.toContainText("hail likely");
      await expect(drawer).not.toContainText("roof was hit");
      // The page's foot names the building index's release, read from the same drawer answer (the seed's release).
      await expect(page.getByText("The building index: release synthetic e2e.")).toBeVisible();
    });
  });

  test("a lead started from a building is saved once: a second try through the API opens the same property", async ({ playwright, baseURL }) => {
    // The New lead sheet opening from a building's drawer with the building's point placed is a41-maps.spec.ts's; this is the create-or-open rule under it.
    await onMap({ playwright, baseURL }, 2, { width: 1440, height: 900 }, "owner", async (page) => {
      const lead = () =>
        page.request.post("/api/projects", {
          headers: { origin: baseURL! },
          data: {
            idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Knock and ask about an inspection", nextActionDue: "2026-12-01",
            property: { buildingId: houseId, lat: CENTRE.lat, lng: CENTRE.lng, locationSource: "manual_pin" },
          },
        });
      const created = await (await lead()).json();
      expect(created.created).toBe(true);
      // The same building again: no second property, the open project comes back.
      const body = await (await lead()).json();
      expect(body).toMatchObject({ created: false, reason: "open_project_exists" });
      expect(body.project.property_id).toBe(created.project.property_id);
      // The building's link now opens its drawer on /maps.
      await page.goto(`/maps#building=${houseId}`);
      const drawer = page.locator("#pg-prop");
      await expect(drawer).toBeVisible();
      // The Owner's property now stands at the building: its job is listed and the drawer opens it.
      await expect(drawer.getByRole("link", { name: "Open job" })).toBeVisible();
      await expect(drawer).not.toContainText("No open job");
    });
  });

  test("Sales open a building link: the drawer comes to the building, and Sales may start a lead from it (lead.create)", async ({ playwright, baseURL }) => {
    await onMap({ playwright, baseURL }, 3, { width: 1440, height: 900 }, "estimator", async (page) => {
      await page.goto(`/maps#building=${quietHouseId}`);
      const drawer = page.locator("#pg-prop");
      await expect(drawer).toBeVisible();
      await expect(drawer).toContainText("Address unknown");
      await expect(page.getByRole("button", { name: "New lead", exact: true })).toBeVisible();
    });
  });
});

test.describe("storms and full screen (MX2)", () => {
  test("a storm day shows on the map, with its report and radar estimate kept apart", async ({ playwright, baseURL }) => {
    await onMap({ playwright, baseURL }, 4, { width: 1440, height: 900 }, "owner", async (page) => {
      const day = seededStormDay();
      await page.goto(`/maps#storms=${day}`);
      await expect(page.getByRole("tab", { name: /Storms/ })).toHaveAttribute("aria-selected", "true");
      const row = page.locator(`[id="pg-day-${day}"]`);
      await expect(row).toHaveAttribute("aria-pressed", "true");
      await expect(row).toContainText("On the map");
      // Each worker start seeds one report, so the count is not pinned; the largest reported size is. The radar estimate is labelled, not a report.
      await expect(row).toContainText("largest 1.25 in reported");
      await expect(row).toContainText("radar estimate stored");
      await expect(page.getByText("Outside radar coverage: no estimate, not “no hail”").first()).toBeVisible();
    });
  });

  test("on a phone, Full screen fills the screen and the same button, or Esc, returns", async ({ playwright, baseURL }) => {
    await onMap({ playwright, baseURL }, 5, { width: 390, height: 844 }, "owner", async (page) => {
      const host = page.getByTestId("maphost");
      await host.getByRole("button", { name: "Full screen" }).click();
      const exit = host.getByRole("button", { name: "Exit full screen" });
      await expect(exit).toHaveAttribute("aria-pressed", "true");
      await expect(host.locator(".map-wrap")).toHaveClass(/is-full/);
      await expect.poll(async () => (await host.locator(".map-wrap").boundingBox())?.height ?? 0).toBeGreaterThan(800);
      await exit.click();
      await expect(host.getByRole("button", { name: "Full screen" })).toHaveAttribute("aria-pressed", "false");
      await expect.poll(async () => (await host.locator(".map-wrap").boundingBox())?.height ?? 9999).toBeLessThan(800);
      // Esc leaves too.
      await host.getByRole("button", { name: "Full screen" }).click();
      await expect(host.getByRole("button", { name: "Exit full screen" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(host.getByRole("button", { name: "Full screen" })).toBeVisible();
    });
  });
});
