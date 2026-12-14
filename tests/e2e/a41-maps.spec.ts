import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, type APIRequestContext, type Browser, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A41b: the live /maps page. The Owner opens it, sees the board and the map area with the credit lines word for word, opens a building's drawer and sees
// the owner, mailing address and permit contractor; Sales see the owner line only; the General contractor sees none of the three and no write control; Crew
// are sent to the crew phone; /maps/credits lists the lines; the rendered page holds no tel:, sms: or mailto:; #storms=<day> opens that storm day.
// Synthetic data only (an invented building, parcel, permit and storm reports, far from every other test's). Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const TILEJSON = { tilejson: "2.2.0", tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };
const RUN = 1 + Math.floor(Math.random() * 250);
const client = clientFor("a41-maps");
const stamp = Date.now();
const password = `E2e-${randomUUID().slice(0, 8)}-pass`;
/** The invented house: its own corner of the map, so no other test's rows reach it. */
const AT = { lng: -96.8 + (RUN % 50) / 1000, lat: 43.58 };
const ADDRESS = `4${RUN} Maps Test Ave`;
const OWNER_LINE = "Owner on record: Invented Owner";
const OCCUPIED_LINE = "Owner occupied";
const MAILING_LINE = "Mailing address: 77 Invented Rd, Elsewhere, SD 57000";
const CONTRACTOR = "Contractor on the permit: Invented Roofing Co";

const members: Record<"owner" | "sales" | "gc" | "crew", string> = { owner: `a41-owner-${stamp}@rooftec.test`, sales: `a41-sales-${stamp}@rooftec.test`, gc: `a41-gc-${stamp}@rooftec.test`, crew: `a41-crew-${stamp}@rooftec.test` };
let db: pg.Pool;
let buildingId = "";
let stormDay = "";

test.beforeAll(async ({ baseURL }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A41 Roofing", "--email", members.owner, "--name", "A41 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: password } })).ok()).toBe(true);
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: { email: members.owner, password } })).ok()).toBe(true);
  for (const [key, role] of [["sales", "estimator"], ["gc", "general_contractor"], ["crew", "crew"]] as const) {
    const invite = await api.post("/api/members", { data: { email: members[key], name: `A41 ${key}`, role } });
    expect(invite.status(), await invite.text()).toBe(201);
    const { setPasswordToken } = (await invite.json()) as { setPasswordToken: string };
    expect((await anon.post("/api/auth/reset-password", { data: { token: setPasswordToken, newPassword: password } })).ok()).toBe(true);
  }
  await anon.dispose();

  buildingId = (
    await db.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, location, footprint, release, seen_at)
       values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', 1500, st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.00008, $2 - 0.00006, $3 + 0.00008, $2 + 0.00006, 4326)), 'synthetic e2e', now()) returning id`,
      [randomUUID(), AT.lat, AT.lng],
    )
  ).rows[0]!.id;
  // The City's parcel and permit rows, invented: the store is filled by hand here because a refresh reaches the City's own service.
  await db.query(
    `insert into city_parcel (region_key, object_id, parcel_id, address, owner_name1, own_address, own_city, own_state, own_zip, owner_occ_status, outline, raw, data_as_of, source_line)
     values ('us-sd-sioux-falls', $1, $2, $3, 'Invented Owner', '77 Invented Rd', 'Elsewhere', 'SD', '57000', 'Owner', st_multi(st_makeenvelope($5 - 0.0003, $4 - 0.0003, $5 + 0.0003, $4 + 0.0003, 4326)), '{}', current_date, 'Invented parcel row for a test')`,
    [9_000_000 + stamp % 1_000_000, `E2E-${stamp}`, ADDRESS, AT.lat, AT.lng],
  );
  await db.query(
    `insert into city_permit (region_key, object_id, permit_number, permit_type, work_class, status, address, contractor_name, issued_ms, finalized_ms, point, raw, data_as_of, source_line)
     values ('us-sd-sioux-falls', $1, $2, 'Residential', 'Reshingle', 'Finaled', $3, 'Invented Roofing Co', $6, $6, st_setsrid(st_makepoint($5 + 0.00002, $4 + 0.00002), 4326)::geography, '{}', current_date, 'Invented permit row for a test')`,
    [8_000_000 + stamp % 1_000_000, `E2E-P-${stamp}`, ADDRESS, AT.lat, AT.lng, Date.UTC(2016, 5, 1, 18)],
  );
  const own = await api.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Inspect", nextActionDue: "2026-12-20", contact: { name: "Invented Customer" },
      property: { addressLine: ADDRESS, city: "Sioux Falls", state: "SD", buildingId, lat: AT.lat, lng: AT.lng, locationSource: "manual_pin" },
    },
  });
  expect(own.ok(), `project ${own.status()}`).toBe(true);
  await api.dispose();
  // A storm day inside the default twelve months (its reports are near the house).
  const day = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
  stormDay = day;
  await db.query(
    `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
     values ('us-sd-sioux-falls', 'spc_daily', $1, 'hail', $2, 1.25, 'in', st_setsrid(st_makepoint($4, $3), 4326)::geography, true)`,
    [`e2e-a41-${stamp}-hail`, `${day}T20:00:00Z`, AT.lat, AT.lng + 0.01],
  );
});

test.afterAll(async () => {
  await db?.end();
});

/** A signed-in page on the given member, with software WebGL and the map's style answered by the test (no outside request). */
async function open(browser: Browser, baseURL: string | undefined, who: keyof typeof members, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: client(n) });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await page.route("https://tiles.openfreemap.org/planet", (r) => r.fulfill({ json: TILEJSON }));
  await page.route("https://tiles.openfreemap.org/planet/**", (r) => r.fulfill({ status: 404, body: "" }));
  await page.route("https://tiles.openfreemap.org/natural_earth/**", (r) => r.fulfill({ status: 404, body: "" }));
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(members[who]);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  return { ctx, page, errors };
}

async function creditLines(api: APIRequestContext): Promise<string[]> {
  const body = (await (await api.get("/api/maps/credits")).json()) as { credits: Array<{ credit: string }> };
  return body.credits.map((c) => c.credit);
}

const NO_CONTACT_ACTIONS = /(?:tel|sms|mailto):/i;

test("the Owner: the board, the map area with the credit lines word for word, and the drawer's owner, mailing and contractor lines", async ({ playwright, baseURL }, testInfo) => {
  const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const { ctx, page, errors } = await open(browser, baseURL, "owner", 3);
  try {
    await page.goto("/maps");
    await expect(page.getByRole("heading", { name: "Maps", level: 1 })).toBeVisible();
    // New lead shows for the Owner; no pin control is drawn (properties exist).
    await expect(page.getByRole("button", { name: "New lead", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Place a pin/ })).toHaveCount(0);
    // The board's map box holds the production map (not the design's sample art), with the credit lines inside it.
    const host = page.getByTestId("maphost");
    await expect(host).toBeVisible();
    await expect(page.getByTestId("map")).toHaveClass(/maplibregl-map/);
    const lines = await creditLines(ctx.request);
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) await expect(page.locator(".pg-mapcredits")).toContainText(line);
    // The design's own Street/Aerial and zoom buttons under the host are out of sight and focus; the map's own buttons are the ones that show, once.
    await expect(page.locator("#kit-map .kit-mtools")).toBeHidden();
    await expect(page.getByRole("button", { name: "Street" })).toHaveCount(1);
    await expect(host.getByRole("button", { name: "Aerial photo" })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("maps-1440.png") });

    // The building's drawer: a tap on the building's dot, or its address in the page (a link the drawer also uses).
    await page.goto(`/maps#building=${buildingId}`);
    const drawer = page.locator("aside").filter({ hasText: ADDRESS });
    await expect(drawer).toContainText(OWNER_LINE);
    await expect(drawer).toContainText(OCCUPIED_LINE);
    await expect(drawer).toContainText(MAILING_LINE);
    await expect(drawer).toContainText(CONTRACTOR);
    // The Owner's own actions on a permit.
    await expect(drawer.getByRole("button", { name: "Change tag" })).toBeVisible();
    // The drawer carries no City link, so the board's "Open on the City's site" is hidden, not a dead button.
    await expect(drawer.getByRole("button", { name: "Open on the City’s site" })).toBeHidden();
    expect(await page.content()).not.toMatch(NO_CONTACT_ACTIONS);
    // With the building's drawer open, New lead opens the New lead sheet (P-15) on /maps itself, with this building's point placed, and the page keeps its hash.
    // (The open drawer covers the header button on screen, so this press is by keyboard: focus and Enter.)
    const newLead = page.getByRole("button", { name: "New lead", exact: true });
    await newLead.focus();
    await newLead.press("Enter");
    const sheet = page.getByRole("dialog", { name: "New lead" });
    await expect(sheet).toBeVisible();
    await expect(sheet).not.toContainText("Choose an address or a pin first"); // the building's point is placed
    // The sheet drops its own question; the person stays on /maps with the page's hash.
    await page.waitForURL((u) => u.pathname === "/maps" && !u.searchParams.has("new") && !u.searchParams.has("building"));
    expect(new URL(page.url()).hash).toContain(buildingId);
    // With no drawer open, New lead opens the same sheet with no point placed.
    await page.goto("/maps");
    await page.getByRole("button", { name: "New lead", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "New lead" })).toBeVisible();
    await expect(page.getByRole("dialog", { name: "New lead" })).toContainText("Choose an address or a pin first"); // no point placed
    expect(new URL(page.url()).pathname).toBe("/maps");
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
    await browser.close();
  }
});

test("Sales see the owner line only; the General contractor sees none of the three and no write control", async ({ browser, baseURL }) => {
  const sales = await open(browser, baseURL, "sales", 4);
  try {
    await sales.page.goto(`/maps#building=${buildingId}`);
    const drawer = sales.page.locator("aside").filter({ hasText: ADDRESS });
    await expect(drawer).toContainText(OWNER_LINE);
    await expect(drawer).not.toContainText("Mailing address");
    await expect(drawer).not.toContainText("Contractor on the permit");
    await expect(drawer.getByRole("button", { name: "Change tag" })).toHaveCount(0);
    await expect(sales.page.getByRole("button", { name: "New lead", exact: true })).toBeVisible();
    expect(await sales.page.content()).not.toMatch(NO_CONTACT_ACTIONS);
  } finally {
    await sales.ctx.close();
  }
  const gc = await open(browser, baseURL, "gc", 5);
  try {
    await gc.page.goto(`/maps#building=${buildingId}`);
    await expect(gc.page.getByRole("heading", { name: "Maps", level: 1 })).toBeVisible();
    await expect(gc.page.locator("aside").filter({ hasText: "Single Family Dwelling" }).or(gc.page.locator("aside").filter({ hasText: ADDRESS })).first()).toBeVisible();
    const html = await gc.page.content();
    for (const line of [OWNER_LINE, OCCUPIED_LINE, MAILING_LINE, CONTRACTOR, "Owner on record", "Mailing address", "Contractor on the permit"]) expect(html, line).not.toContain(line);
    await expect(gc.page.getByRole("button", { name: "New lead", exact: true })).toHaveCount(0);
    await expect(gc.page.getByRole("button", { name: /Place a pin/ })).toHaveCount(0);
    await expect(gc.page.getByRole("button", { name: /Stop watching/ })).toHaveCount(0);
    await expect(gc.page.getByRole("button", { name: "Change tag" })).toHaveCount(0);
    expect(html).not.toMatch(NO_CONTACT_ACTIONS);
  } finally {
    await gc.ctx.close();
  }
});

test("Crew cannot open /maps: the office sends them to the crew phone", async ({ browser, baseURL }) => {
  const crew = await open(browser, baseURL, "crew", 6, { width: 390, height: 800 });
  try {
    await crew.page.goto("/maps");
    await expect(crew.page).toHaveURL(/\/crew$/);
    await crew.page.goto("/maps/credits");
    await expect(crew.page).toHaveURL(/\/crew$/);
  } finally {
    await crew.ctx.close();
  }
});

test("/maps/credits lists every credit line, word for word, and a link to the document of sources", async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, "owner", 7);
  try {
    await page.goto("/maps/credits");
    await expect(page.getByRole("heading", { name: "Map credits", level: 1 })).toBeVisible();
    const lines = await creditLines(ctx.request);
    const items = page.getByTestId("credit-lines").getByRole("listitem");
    await expect(items).toHaveCount(lines.length);
    for (const [i, line] of lines.entries()) await expect(items.nth(i)).toHaveText(line);
    await expect(page.getByRole("link", { name: "Every source and its licence line" })).toHaveAttribute("href", /map-sources\.md$/);
    expect(await page.content()).not.toMatch(NO_CONTACT_ACTIONS);
  } finally {
    await ctx.close();
  }
});

test("a storm-day link opens that day: #storms=<day> puts it on the Storms tab and on the map", async ({ browser, baseURL }) => {
  const { ctx, page } = await open(browser, baseURL, "owner", 8);
  try {
    await page.goto(`/maps#storms=${stormDay}`);
    await expect(page.getByRole("tab", { name: /Storms/ })).toHaveAttribute("aria-selected", "true");
    const row = page.locator(`[id="pg-day-${stormDay}"]`);
    await expect(row).toHaveAttribute("aria-pressed", "true");
    await expect(row).toContainText("On the map");
    // The nav's Maps link leads here.
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Maps", exact: true })).toHaveAttribute("href", "/maps");
  } finally {
    await ctx.close();
  }
});

test("the map source down: the board says so, the property list stays, and Retry brings the map back", async ({ playwright, baseURL }) => {
  // The map's TileJSON cannot be reached, as the deleted /map tests did (design-cream-review-R3 F26, design-cream-2). MapView draws its own `.map-down`
  // panel ("Source unavailable"); the host reports it and the page replaces it with the board's own panel (.pg-mapfail, app/pages/maps/MapHost.tsx:56).
  const browser = await playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const { ctx, page } = await open(browser, baseURL, "owner", 9);
  try {
    await page.route("https://tiles.openfreemap.org/planet", (r) => r.abort()); // the last route registered answers first
    await page.goto("/maps");
    const down = page.locator(".pg-mapfail");
    await expect(down).toBeVisible({ timeout: 20000 });
    await expect(down.getByText("The map could not start on this device.")).toBeVisible();
    await expect(down.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.getByTestId("maphost")).toHaveCount(0);
    await expect(page.getByText("The building index is not loaded. Properties and pins still work.")).toBeVisible();
    // The list still works while the map is down.
    await page.getByRole("tab", { name: /Storms/ }).click();
    await expect(page.getByRole("tab", { name: /Storms/ })).toHaveAttribute("aria-selected", "true");
    await down.getByRole("button", { name: "Use the property list" }).click();
    await expect(page.getByRole("tab", { name: /Properties/ })).toHaveAttribute("aria-selected", "true");
    // The source answers again; Retry starts the map.
    await page.route("https://tiles.openfreemap.org/planet", (r) => r.fulfill({ json: TILEJSON }));
    await down.getByRole("button", { name: "Retry" }).click();
    await expect(down).toHaveCount(0);
    await expect(page.getByTestId("map")).toHaveClass(/maplibregl-map/, { timeout: 20000 });
  } finally {
    await ctx.close();
    await browser.close();
  }
});
