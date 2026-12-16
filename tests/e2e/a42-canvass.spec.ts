import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, type APIRequestContext, type Browser, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A42b: the live /canvass page. The Owner opens it, chooses buildings by "This map view", assigns them, saves a territory, adds a peddler licence and downloads the
// company's file (which writes an audit row). Sales open a building's drawer: without a licence the door-result tiles are off and say why; with one they record
// Come back, then mark Do not knock with a reason and see it locked with that reason. The General contractor sees the drawer read-only (no tile, no note box).
// Crew are sent to the crew phone. The page holds no tel:, sms: or mailto:. A selection over 500 says that an assignment covers the first 500 only.
// Synthetic data only (invented buildings, far from every other test's). Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const TILEJSON = { tilejson: "2.2.0", tiles: ["https://tiles.openfreemap.org/planet/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14 };
const RUN = 1 + Math.floor(Math.random() * 250);
const client = clientFor("a42-canvass");
const stamp = Date.now();
const password = `E2e-${randomUUID().slice(0, 8)}-pass`;
/** The invented street: its own corner of the map, so no other test's rows reach it. */
const AT = { lng: -96.9 + (RUN % 50) / 1000, lat: 43.62 };
/** A second corner holds 501 buildings, for the cap line. */
const BIG = { lng: -96.9 + (RUN % 50) / 1000, lat: 43.66 };
const NO_CONTACT_ACTIONS = /(?:tel|sms|mailto):/i;

const members: Record<"owner" | "sales" | "gc" | "crew", string> = { owner: `a42-owner-${stamp}@rooftec.test`, sales: `a42-sales-${stamp}@rooftec.test`, gc: `a42-gc-${stamp}@rooftec.test`, crew: `a42-crew-${stamp}@rooftec.test` };
const names = { owner: "A42 Owner", sales: "A42 Sales", gc: "A42 Gc", crew: "A42 Crew" };
let db: pg.Pool;
let ownerApi: APIRequestContext;
const ids = { first: "", second: "", comeBack: "", dnk: "", read: "", big: "" };

async function building(lat: number, lng: number): Promise<string> {
  return (
    await db.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, location, footprint, release, seen_at)
       values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', 1500, 'Manual', st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.00008, $2 - 0.00006, $3 + 0.00008, $2 + 0.00006, 4326)), 'synthetic e2e', now()) returning id`,
      [randomUUID(), lat, lng],
    )
  ).rows[0]!.id;
}

test.beforeAll(async ({ baseURL }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A42 Roofing", "--email", members.owner, "--name", names.owner], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: { email: members.owner, password } })).ok()).toBe(true);
  for (const [key, role] of [["sales", "estimator"], ["gc", "general_contractor"], ["crew", "crew"]] as const) {
    const invite = await ownerApi.post("/api/members", { data: { email: members[key], name: names[key], role } });
    expect(invite.status(), await invite.text()).toBe(201);
    const { setPasswordToken } = (await invite.json()) as { setPasswordToken: string };
    expect((await anon.post("/api/auth/reset-password", { data: { token: setPasswordToken, newPassword: password } })).ok()).toBe(true);
  }
  await anon.dispose();

  ids.first = await building(AT.lat, AT.lng);
  ids.second = await building(AT.lat, AT.lng + 0.00018);
  ids.comeBack = await building(AT.lat, AT.lng + 0.0006);
  ids.dnk = await building(AT.lat, AT.lng + 0.0009);
  ids.read = await building(AT.lat, AT.lng + 0.0012);
  // 501 buildings in a 23 by 22 grid, one insert.
  await db.query(
    `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, location, footprint, release, seen_at)
     select 'us-sd-sioux-falls', 'usa_structures', gen_random_uuid()::text, 'Residential', 'Single Family Dwelling', 1500, 'Manual',
            st_setsrid(st_makepoint($2 + (g % 23) * 0.00018, $1 + (g / 23) * 0.00018), 4326),
            st_multi(st_makeenvelope($2 + (g % 23) * 0.00018 - 0.00008, $1 + (g / 23) * 0.00018 - 0.00006, $2 + (g % 23) * 0.00018 + 0.00008, $1 + (g / 23) * 0.00018 + 0.00006, 4326)), 'synthetic e2e', now()
       from generate_series(0, 500) g`,
    [BIG.lat, BIG.lng],
  );
  // The middle of the grid, so the view that centres on it holds the whole grid.
  ids.big = (await db.query<{ id: string }>(
    "select id from building_index where release = 'synthetic e2e' and abs(st_y(location::geometry) - $1) < 0.0001 and abs(st_x(location::geometry) - $2) < 0.0001 limit 1",
    [BIG.lat + 11 * 0.00018, BIG.lng + 11 * 0.00018],
  )).rows[0]!.id;
  await db.query(
    `insert into building_source (region_key, source, release, checked_at, ok, stored, refused, credit) values ('us-sd-sioux-falls', 'usa_structures', 'synthetic e2e', now(), true, 2, 0, 'Buildings: synthetic e2e credit (CC BY 4.0).')
     on conflict (region_key, source) do nothing`,
  );
});

test.afterAll(async () => {
  await ownerApi?.dispose();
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

/** The membership id of the one member holding this role in the company (each role here has one). */
const memberId = async (api: APIRequestContext, role: string): Promise<string> => {
  const list = (await (await api.get("/api/members")).json()) as Array<{ id: string; role: string }>;
  return list.find((x) => x.role === role)!.id;
};
const launch = (playwright: { chromium: { launch(o: object): Promise<Browser> } }) => playwright.chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });

test("the Owner: chooses the map view, assigns, saves a territory, adds a licence and downloads the file", async ({ playwright, baseURL }) => {
  const browser = await launch(playwright);
  const { ctx, page, errors } = await open(browser, baseURL, "owner", 3);
  try {
    const selection = page.waitForResponse((r) => r.url().includes("/api/canvass/selection") && r.status() === 200);
    await page.goto(`/canvass#building=${ids.first}`);
    await expect(page.getByRole("heading", { name: "Canvass", level: 1 })).toBeVisible();
    // The drawer opens on the building with the owner's own licence missing, and the map centres on it.
    const drawer = page.locator("#kit-p101");
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("A door result needs your peddler license on file.");
    await drawer.getByRole("button", { name: "Close the building" }).click();
    await expect(drawer).toHaveCount(0);
    await selection;
    const line = page.locator(".pg-line");
    await expect(line).toContainText(/\d+ residential buildings/);
    await expect(page.getByTestId("maphost")).toBeVisible();
    // No link leads back to the old map tab: it never renamed or reassigned a territory either (A42 follow-up, 2026-12-13).
    await expect(page.getByRole("link", { name: "Rename or reassign a territory" })).toHaveCount(0);
    await expect(page.locator('a[href*="tab=canvass"]')).toHaveCount(0);

    // Assign what is in view to the Owner.
    await page.locator("#pg-asg").selectOption({ label: names.owner });
    await page.getByRole("button", { name: "Assign", exact: true }).click();
    const assign = page.locator('[data-sh-pop="PG-ASSIGN"]');
    await expect(assign).toContainText(/Assign \d+ buildings? to A42 Owner\?/);
    await assign.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(page.locator(".sh-toasts")).toContainText(/buildings? assigned to A42 Owner\./);
    const mine = await (await ownerApi.get(`/api/canvass/buildings/${ids.first}`)).json();
    expect(mine.assignedTo).toBeTruthy();

    // Save the view as a territory: a name is needed, and one active territory has one name.
    const territory = `A42 East ${RUN}`;
    await page.getByRole("button", { name: "Save this view as a territory" }).click();
    const terr = page.locator('[data-sh-pop="PG-TERR"]');
    await terr.getByRole("button", { name: "Save territory" }).click();
    await expect(terr).toContainText("Enter a name for the territory.");
    await terr.getByLabel("Name").fill(territory);
    await terr.getByRole("button", { name: "Save territory" }).click();
    await expect(page.locator(".sh-toasts")).toContainText("Territory saved.");
    await expect(terr).toHaveCount(0);
    await page.getByRole("button", { name: "Save this view as a territory" }).click();
    await terr.getByLabel("Name").fill(territory);
    await terr.getByRole("button", { name: "Save territory" }).click();
    await expect(terr).toContainText("A territory with that name already exists.");
    await terr.getByRole("button", { name: "Cancel" }).click();
    // In "A territory" mode the save button is not drawn (the server stores a box, so only the map view can be saved).
    await page.getByRole("button", { name: "A territory", exact: true }).click();
    await expect(page.getByRole("button", { name: "Save this view as a territory" })).toBeHidden();
    await page.getByRole("button", { name: "This map view", exact: true }).click();
    await expect(page.getByRole("button", { name: "Save this view as a territory" })).toBeVisible();

    // A peddler licence for the Owner: the form says what is missing, then it is saved and read back.
    const mineId = await memberId(ownerApi, "owner_admin");
    await page.getByRole("button", { name: /Peddler licenses/ }).click();
    const number = page.locator(`[id="pg-lic-${mineId}-n"]`);
    await page.locator(`[id="pg-lic-${mineId}-d"]`).fill("Dec 31, 2099");
    await number.locator("xpath=ancestor::div[contains(@class,'pg-licr')]").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".pg-licr").filter({ hasText: names.owner })).toContainText("Enter the license number.");
    await number.fill(`PL-A42-${RUN}`);
    await number.locator("xpath=ancestor::div[contains(@class,'pg-licr')]").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".sh-toasts")).toContainText("License saved.");
    await expect(page.locator(".pg-licr").filter({ hasText: names.owner })).toContainText("on file through Dec 31, 2099");

    // The company's whole file downloads, and the download is recorded.
    const before = (await db.query<{ n: number }>("select count(*)::int as n from audit_event where action = 'export' and after->>'kind' = 'canvass'")).rows[0]!.n;
    await page.getByRole("button", { name: "Download the canvass CSV" }).click();
    const download = page.waitForEvent("download");
    await page.locator('[data-sh-pop="PG-CSV"]').getByRole("button", { name: "Download", exact: true }).click();
    const file = await download;
    expect(file.suggestedFilename()).toBe("rooftec-canvass.csv");
    await expect.poll(async () => (await db.query<{ n: number }>("select count(*)::int as n from audit_event where action = 'export' and after->>'kind' = 'canvass'")).rows[0]!.n).toBe(before + 1);

    expect(await page.content()).not.toMatch(NO_CONTACT_ACTIONS);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
    await browser.close();
  }
});

test("a selection over 500 says an assignment covers the first 500 only", async ({ playwright, baseURL }) => {
  const browser = await launch(playwright);
  const { ctx, page, errors } = await open(browser, baseURL, "owner", 4);
  try {
    await page.goto(`/canvass#building=${ids.big}`);
    // The drawer's own read says where the building is; the map centres there, and then the drawer is closed.
    await expect(page.locator("#kit-p101")).toContainText(/near 43\.66\d, -96\.\d+/);
    await page.locator("#kit-p101").getByRole("button", { name: "Close the building" }).click();
    await expect(page.locator(".pg-line")).toContainText(/501 residential buildings/);
    await page.locator("#pg-asg").selectOption({ label: names.owner });
    await page.getByRole("button", { name: "Assign", exact: true }).click();
    const assign = page.locator('[data-sh-pop="PG-ASSIGN"]');
    await expect(assign).toContainText("Assign 500 buildings to A42 Owner?");
    await expect(assign).toContainText("Assigning covers the first 500 of 501. A request takes 500 at most: the 501st building and later are left as they are.");
    await assign.getByRole("button", { name: "Assign", exact: true }).click();
    await expect(page.locator(".sh-toasts")).toContainText("500 buildings assigned to A42 Owner.");
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
    await browser.close();
  }
});

test("Sales: no licence means no tile; with one, Come back is recorded and Do not knock needs a reason and then stays", async ({ playwright, baseURL }) => {
  const browser = await launch(playwright);
  const { ctx, page, errors } = await open(browser, baseURL, "sales", 5);
  try {
    await page.goto(`/canvass#building=${ids.comeBack}`);
    const drawer = page.locator("#kit-p101");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("group", { name: "Door result" })).toBeVisible();
    // The way into the canvass phone (A42c follow-up): a link in the Door results header for every role that records.
    await expect(page.getByRole("link", { name: "Open the canvass phone" })).toHaveAttribute("href", "/canvass/phone");
    // The licence refusal is shown: the tiles are off and the drawer says why.
    await expect(drawer).toContainText("A door result needs your peddler license on file.");
    await expect(drawer.getByRole("button", { name: "Come back", exact: true })).toBeEnabled(); // a warning, not a wall (legal 1 part 3)
    const refused = await page.request.post(`/api/canvass/buildings/${ids.comeBack}/events`, { data: { idempotencyKey: randomUUID(), kind: "status", status: "come_back" }, headers: { origin: baseURL!, ...client(5) } });
    expect(refused.status()).toBe(409);
    expect((await refused.json()).error).toBe("acknowledge_required");
    // The owner records the licence (W6); the page reads it again.
    const salesId = await memberId(ownerApi, "estimator");
    const lic = await ownerApi.post("/api/canvass/licences", { data: { membershipId: salesId, licenceNumber: `PL-A42S-${RUN}`, expiresOn: null } });
    expect(lic.status()).toBe(201);
    await page.goto(`/canvass#building=${ids.comeBack}`);
    await page.reload();
    await expect(drawer.getByRole("button", { name: "Come back", exact: true })).toBeEnabled();
    await drawer.getByRole("button", { name: "Come back", exact: true }).click();
    await expect(drawer.locator(".kit-chip, .kit-row").filter({ hasText: "Come back" }).first()).toBeVisible();
    await expect(drawer.getByRole("list").last()).toContainText("Come back");
    expect((await (await ownerApi.get(`/api/canvass/buildings/${ids.comeBack}`)).json()).status).toBe("come_back");
    // Sales cannot assign: the drawer says who the building is assigned to and no select is drawn.
    await expect(drawer.getByLabel("Assigned to")).toHaveCount(0);

    // Do not knock asks why first; nothing is recorded until a reason is picked and saved.
    await page.goto(`/canvass#building=${ids.dnk}`);
    await page.reload();
    await expect(drawer).toBeVisible();
    await drawer.getByRole("button", { name: "Do not knock", exact: true }).click();
    const sheet = page.locator('[data-sh-pop="P-100"]');
    await expect(sheet).toContainText("Do not knock is permanent for this building.");
    await sheet.getByRole("button", { name: "Mark do not knock", exact: true }).click();
    // Gates 3: with no reason the server answers with a warning (nothing written); the sheet shows it and a reason can still be picked.
    await expect(sheet).toContainText("Do not knock is recorded with a reason (Sign posted or Asked not to return) and none was given. The reason will show as not recorded. Press Mark do not knock again to Acknowledge.");
    await sheet.getByRole("button", { name: "Sign posted", exact: true }).click();
    await sheet.getByRole("button", { name: "Mark do not knock", exact: true }).click();
    // The drawer comes back, locked, with its reason; no tile is left.
    await expect(drawer).toBeVisible();
    await expect(drawer).toContainText("Do not knock is permanent.");
    await expect(drawer).toContainText("Reason: Sign posted.");
    await expect(drawer.getByRole("group", { name: "Door result" })).toHaveCount(0);
    const again = await page.request.post(`/api/canvass/buildings/${ids.dnk}/events`, { data: { idempotencyKey: randomUUID(), kind: "status", status: "interested" }, headers: { origin: baseURL!, ...client(5) } });
    expect(again.status()).toBe(409);
    expect((await again.json()).error).toBe("do_not_knock_permanent");
    // Start a lead opens New lead (P-15) on /canvass itself, with this building's point placed and the page's #building hash kept.
    // Directions opens the maps app (a link, never a call or a text).
    await drawer.getByRole("button", { name: "Start a lead here" }).click();
    const leadSheet = page.getByRole("dialog", { name: "New lead" });
    await expect(leadSheet).toBeVisible();
    await expect(leadSheet).not.toContainText("Choose an address or a pin first"); // the building's point is placed
    await page.waitForURL((u) => u.pathname === "/canvass" && !u.searchParams.has("new") && !u.searchParams.has("building"));
    expect(new URL(page.url()).hash).toContain(ids.dnk);
    expect(await page.content()).not.toMatch(NO_CONTACT_ACTIONS);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
    await browser.close();
  }
});

test("the General contractor reads the drawer: no tile, no note box, no assign, and nothing about Do not knock", async ({ playwright, baseURL }) => {
  const browser = await launch(playwright);
  const { ctx, page, errors } = await open(browser, baseURL, "gc", 6);
  try {
    await page.goto(`/canvass#building=${ids.dnk}`);
    const drawer = page.locator("#kit-p101");
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("group", { name: "Door result" })).toHaveCount(0);
    await expect(drawer.getByRole("button", { name: "Come back", exact: true })).toHaveCount(0);
    await expect(drawer.getByLabel("Note")).toHaveCount(0);
    await expect(drawer.getByLabel("Assigned to")).toHaveCount(0);
    await expect(drawer.getByRole("button", { name: "Start a lead here" })).toHaveCount(0);
    await expect(drawer).not.toContainText("Do not knock");
    await expect(page.locator("#pg-own-h")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Download the canvass CSV" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Open the canvass phone" })).toHaveCount(0); // the phone is not offered to him
    const html = await page.content();
    expect(html).not.toMatch(NO_CONTACT_ACTIONS);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
    await browser.close();
  }
});

test("Crew cannot open /canvass: the office sends them to the crew phone", async ({ playwright, baseURL }) => {
  const browser = await launch(playwright);
  const { ctx, page } = await open(browser, baseURL, "crew", 7, { width: 390, height: 800 });
  try {
    await page.goto("/canvass");
    await expect(page).toHaveURL(/\/crew$/);
  } finally {
    await ctx.close();
    await browser.close();
  }
});
