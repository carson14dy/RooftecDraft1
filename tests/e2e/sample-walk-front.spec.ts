import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, type BrowserContext, expect, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// Lane sample 4 (2026-12-15): the FRONT HALF of the Owner's job flow, walked start to finish on a Missoula, MT company, one screen after
// another, the way Carson works it: canvass (knock and result), the lead with its source, the property page and roof history, the
// inspection, the measurements from the sample house's Roof Layer Studio file, the quote (priced only from docs/spec/constants.md, so an
// unset line keeps the total unknown), the Owner's approval with a typed final price, acceptance, the agreement (held: the Montana rules
// are not set) and the deposit (held until an executed agreement). Each step checks its screen. Synthetic data only (invented people,
// "Sample Ct" addresses, buildings in a corner of their own); the studio file is sample 1's synthetic house. Needs DATABASE_URL.
// The running list of what the walk found is docs/tasks/sample4-walk.md.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const client = clientFor("sample-walk-front");
const RUN = Date.now();
const owner = { email: `walk-front-${RUN}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-walk` };
const STREET = `${(RUN % 9000) + 1000} Sample Ct`;
const STUDIO_FILE = "fixtures/sample-missoula/house/sample-house.rooftec.json";
// Dates are computed from today, so the walk never books a past visit or types an expired valid-until date.
const DAY = 86_400_000;
const denverDay = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
const VISIT_DAY = denverDay(new Date(Date.now() + 3 * DAY));
const VISIT_DAY_2 = denverDay(new Date(Date.now() + 4 * DAY));
const UNTIL = new Date(Date.now() + 30 * DAY);
const UNTIL_TYPED = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(UNTIL);
const UNTIL_PRINTED = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric" }).format(UNTIL);
const denverClock = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at).replace(",", "");

let db: pg.Pool;
let ownerApi: APIRequestContext;
let ctx: BrowserContext;
let page: Page;
const errors: string[] = [];
let jobId = "";
let jobNumber = "";
const doors = { a: "", b: "" };

/** A synthetic house in the Missoula region's building index, in a corner no other spec uses. */
async function building(n: number): Promise<string> {
  const lat = 46.95 + (RUN % 1000) / 1_000_000, lng = -114.2 + n * 0.0003;
  return (
    await db.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, location, footprint, release, seen_at)
       values ('us-mt-missoula', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', 1500, 'Manual', st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.00008, $2 - 0.00006, $3 + 0.00008, $2 + 0.00006, 4326)), 'synthetic e2e sample-walk-front', now()) returning id`,
      [randomUUID(), lat, lng],
    )
  ).rows[0]!.id;
}

async function api(method: "GET" | "POST", path: string, data?: unknown, expected = 201) {
  const res = await ownerApi.fetch(path, { method, data });
  const body = await res.json();
  expect(res.status(), `${method} ${path}: ${JSON.stringify(body)}`).toBe(expected);
  return body;
}

const tab = (name: string) => page.goto(`/projects/${jobId}/${name}`);
const dialog = () => page.getByRole("dialog");

test.beforeAll(async ({ baseURL, browser }: { baseURL: string | undefined; browser: Browser }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  const out = execFileSync("node", [
    "server/cli.js", "bootstrap", "--company", "E2E Walk Front Roofing", "--email", owner.email, "--name", "Walk Owner",
    "--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45",
  ], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);

  // Canvass: the Owner's own peddler licence and two doors assigned to him.
  const me = (await db.query<{ id: string }>("select m.id from membership m join auth_user u on u.id = m.user_id where u.email = $1", [owner.email])).rows[0]!.id;
  await api("POST", "/api/canvass/licences", { membershipId: me, licenceNumber: `PL-WALK-${RUN}`, expiresOn: null });
  doors.a = await building(0);
  doors.b = await building(1);
  for (const b of [doors.a, doors.b]) await api("POST", `/api/canvass/buildings/${b}/events`, { idempotencyKey: randomUUID(), kind: "assign", assignedTo: me });

  ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: client(3) });
  expect((await ctx.request.post("/api/auth/sign-in/email", { data: owner, headers: { origin: baseURL! } })).ok()).toBe(true);
  page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("response", (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.request().method()} ${r.url()}`); });
});

test.afterAll(async () => {
  await ctx?.close();
  await ownerApi?.dispose();
  await db?.end();
});

test.afterEach(() => {
  // No step may crash the page or answer 500.
  expect(errors, errors.join("\n")).toEqual([]);
});

test("1. canvass: the Owner knocks two doors on the canvass phone and records each result", async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/canvass/phone");
  const row = (id: string) => page.locator(".pg-row").filter({ hasText: id.slice(0, 8) });
  await expect(row(doors.a)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("body")).not.toContainText("No peddler license on file");
  const tile = (name: string) => page.getByRole("group", { name: "Door result" }).getByRole("button", { name, exact: true });
  await tile("No answer").click();
  await expect(row(doors.a)).toContainText("No answer");
  await row(doors.b).click();
  await tile("Interested").click();
  await expect(row(doors.b)).toContainText("Interested");
  await expect.poll(async () => (await db.query("select status from canvass_event where building_id = any($1) and kind = 'status' order by seq", [[doors.a, doors.b]])).rows.map((r) => r.status)).toEqual(["no_answer", "interested"]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/canvass");
  await expect(page.locator("h1, h2").filter({ hasText: "Canvass" }).first()).toBeVisible();
});

test("2. lead: New lead with its source, then the Lead page (source, crumb, consent, a logged call)", async () => {
  await page.goto("/maps");
  await page.getByRole("button", { name: "New lead" }).first().click();
  const d = dialog();
  await d.getByLabel("Address").fill(STREET);
  await d.getByText("as typed").click();
  await d.getByRole("textbox", { name: "Name" }).fill("Pat Walker");
  await d.getByRole("textbox", { name: "Phone" }).fill("406-555-0142");
  await d.getByLabel("May call").check();
  await d.getByLabel("May text").check();
  await expect(d).toContainText("Lead from: company lead, in Missoula, MT.");
  await d.locator("#kit-f-source").selectOption({ label: "Neighbor of a Rooftec job" });
  await d.getByRole("textbox", { name: "Next action" }).fill("Inspect the roof");
  await d.getByRole("textbox", { name: "Due" }).fill("today");
  await d.getByRole("button", { name: "Create lead" }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]+\/lead$/);
  jobId = /\/projects\/([0-9a-f-]+)\/lead/.exec(page.url())![1]!;
  jobNumber = ((await api("GET", `/api/projects/${jobId}`, undefined, 200)) as { jobNumber: string }).jobNumber;

  await expect(page.locator(".kit-fr-hd")).toContainText(STREET);
  await expect(page.locator("body")).toContainText("Source: Neighbor of a Rooftec job");
  // The crumb keeps the space between the job number and the address (sample 5, PR 280).
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText(`${jobNumber} ${STREET}`);
  await expect(page.locator("body")).toContainText("May call: yes");
  await expect(page.locator("body")).toContainText("May text: yes");

  await page.getByRole("button", { name: "Log call" }).first().click();
  await dialog().getByText("Answered").click();
  await page.locator("#kit-f-note").fill("Asked about hail on the north slope");
  await dialog().getByRole("button", { name: "Save" }).click();
  await expect(dialog()).toHaveCount(0);
  await page.reload();
  await expect(page.locator("body")).toContainText("Asked about hail on the north slope");

  // The inspection visit, booked in the job's zone (Mountain for Missoula; sample 4, PR 291).
  await page.getByRole("button", { name: "Book visit" }).first().click();
  await expect(dialog()).toContainText("Day and time, Mountain");
  await page.locator("#pg-visit-when").fill(`${VISIT_DAY}T10:00`);
  await page.locator("#pg-visit-go").click();
  await expect(dialog()).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("No visit booked.");
  const visits = async () => (await db.query<{ state: string; starts_at: Date }>("select state, starts_at from appointment where project_id = $1 order by created_at", [jobId])).rows;
  await expect.poll(async () => (await visits()).map((v) => denverClock(v.starts_at))).toEqual([`${VISIT_DAY} 10:00`]);
  // Moved a day later, then cancelled with a reason (sample 4, PR 291).
  await page.getByRole("button", { name: "Reschedule" }).first().click();
  await page.locator("#pg-visit-when").fill(`${VISIT_DAY_2}T09:30`);
  await page.locator("#pg-visit-go").click();
  await expect(dialog()).toHaveCount(0);
  await expect.poll(async () => (await visits()).map((v) => `${v.state} ${denverClock(v.starts_at)}`)).toEqual([`cancelled ${VISIT_DAY} 10:00`, `proposed ${VISIT_DAY_2} 09:30`]);
  await page.getByRole("button", { name: "Cancel visit" }).first().click();
  await page.locator("#pg-visit-reason").fill("The customer is away that week");
  await page.locator("#pg-visit-go").click();
  await expect(dialog()).toHaveCount(0);
  await expect.poll(async () => (await visits()).map((v) => v.state)).toEqual(["cancelled", "cancelled"]);
  await expect(page.locator("body")).toContainText("No visit booked.");
  // Speed to lead names the job's zone (sample 4, PR 293), and the roof history card says there is none yet (PR 288).
  await expect(page.locator("body")).toContainText("Times are Mountain.");
  await expect(page.locator("body")).not.toContainText("Times are Central.");
  await expect(page.locator("body")).toContainText("No roof history entered. A missing permit never means no work.");
  await expect(page.locator("body")).not.toContainText("This sheet is not built yet");
});

test("3. property page and roof history: roof age stays unknown with no evidence, and the job is listed", async () => {
  const head = (await api("GET", `/api/projects/${jobId}`, undefined, 200)) as { property_id?: string; propertyId?: string };
  const propertyId = head.property_id ?? head.propertyId;
  expect(propertyId).toBeTruthy();
  await page.goto(`/properties/${propertyId}`);
  await expect(page.locator("body")).toContainText(STREET);
  await expect(page.locator("body")).toContainText("Roof age");
  await expect(page.locator("body")).toContainText("Unknown");
  await expect(page.locator("body")).toContainText("A missing permit never means no work.");
  await expect(page.getByRole("link", { name: "Open project" }).first()).toBeVisible();
});

test("4. inspection: a structure and a section, the checklist and a finding on the Measure tab", async () => {
  await tab("measure");
  await page.getByRole("button", { name: "Add structure…" }).click();
  await dialog().getByLabel("Name").fill("House");
  await dialog().getByText("House", { exact: true }).click();
  await dialog().getByRole("button", { name: "Save" }).click();
  await expect(dialog()).toHaveCount(0);
  await page.getByRole("button", { name: "Add section" }).first().click();
  await dialog().getByLabel("Name").fill("Main roof");
  await dialog().getByLabel("Rise, inches per 12").fill("7");
  await dialog().getByText("Typed from a report").click();
  await dialog().getByLabel("Stories").fill("1");
  await dialog().getByLabel("Layers").fill("1");
  await dialog().getByLabel("Roof system").fill("Asphalt shingle");
  await dialog().getByRole("button", { name: "Save" }).click();
  await expect(dialog()).toHaveCount(0);
  await expect(page.locator("body")).toContainText("Main roof");

  await expect(page.locator("body")).toContainText("Inspection checklist");
  await page.getByRole("button", { name: "Add a finding…" }).click();
  await dialog().getByText("Pre-existing damage").click();
  await dialog().locator("#pg-f-note").fill("Hail bruising on the north slope, synthetic walk note");
  await dialog().getByRole("button", { name: "Save" }).click();
  await expect(dialog()).toHaveCount(0);
  await expect(page.locator("body")).toContainText("Hail bruising on the north slope");
  // Photos: a job in Leads opens the Lead page in place of the Overview, so the Overview's photo upload (sample 5, PR 289) is not reached
  // from the inspection; the picker still says "Photos are taken in the phone view" (docs/tasks/sample4-walk.md, issue 10).
  await page.getByRole("button", { name: "Add photo" }).first().click();
  await expect(dialog()).toContainText("Photos are taken in the phone view.");
  await dialog().getByRole("button", { name: "Cancel" }).click();
});

test("5. measurements: the sample house's Roof Layer Studio file, previewed, saved and confirmed into the section", async () => {
  await tab("studio-import");
  await page.locator("input[type=file]").setInputFiles(STUDIO_FILE);
  await page.getByRole("button", { name: /Preview/ }).first().click();
  await expect(page.locator("body")).toContainText("Synthetic sample house (Missoula ranch), not a real property");
  await page.getByRole("button", { name: /Save import/ }).first().click();
  await expect(page.locator("body")).toContainText("Import saved. Its lines are draft until confirmed.");
  const set = page.getByTestId("studio-set").first();
  await set.locator("select").nth(0).selectOption({ label: "House" });
  await set.locator("select").nth(1).selectOption({ label: "Main roof" });
  await set.getByRole("button", { name: "Confirm all" }).click();
  await expect(set).toContainText("6 lines confirmed.");
  await expect(set).toContainText("Main roof: 2704 sq ft");
  await tab("measure");
  await expect(page.locator("body")).toContainText("27.04");
  await expect(page.locator("body")).toContainText("Source: Neighbor of a Rooftec job");
});

test("6. quote: version 1 is priced from the constants only, and an unset line keeps the total unknown", async () => {
  await tab("quote");
  await page.getByRole("button", { name: /Prepare version 1/ }).click();
  await dialog().getByText("Direct rate, cash").click();
  await dialog().getByRole("button", { name: "Prepare version 1" }).click();
  await expect(dialog()).toHaveCount(0);
  await expect(page.locator("body")).toContainText("Quote, version 1");
  // PRC-3 (the pitch add-on) is unset in constants.md: the total stays unknown, never $0, and the customer copy prints "not set".
  await expect(page.locator("body")).toContainText("Blocks: customer pitch add-on amount unset (PRC-3)");
  await expect(page.locator("body")).toContainText("Total: not set");
  await expect(page.locator("body")).not.toContainText("Total: $0");
  await expect(page.locator("body")).toContainText("Property: " + STREET + ", Missoula, MT");
});

test("7. approval: the Owner approves a typed final price, then records the customer's acceptance", async () => {
  await tab("quote");
  await page.getByRole("button", { name: /Or set a final price yourself/ }).click();
  await page.locator("#pg-f-price").fill("12500");
  await page.locator("#pg-f-until").fill(UNTIL_TYPED);
  await page.getByRole("button", { name: "Approve with this price…" }).click();
  await expect(dialog()).toContainText("$12,500");
  await dialog().getByRole("button", { name: "Approve", exact: true }).click();
  await expect(dialog()).toHaveCount(0);
  await expect(page.locator("body")).toContainText("Approved by Walk Owner");
  await expect(page.locator("body")).toContainText("Total: $12,500.00");
  await expect(page.locator("body")).toContainText(`Price valid until: ${UNTIL_PRINTED}`);

  await page.getByRole("button", { name: /Record acceptance/ }).click();
  await dialog().getByText("In person").click();
  await dialog().getByRole("button", { name: "Record acceptance", exact: true }).click();
  await expect(dialog()).toHaveCount(0);
  await tab("measure");
  await expect(page.locator("body")).toContainText("Measurements are frozen in accepted Quote v2.");
  // The locked table says how the area was measured: the Roof Layer Studio total, not "on the roof" (sample 4, PR 294).
  await expect(page.locator("body")).toContainText("Studio model total");
  await expect(page.locator("body")).not.toContainText("on the roof");
});

test("8. agreement: warned, because the Montana rules are not set; the tab names the job's own zone", async () => {
  await tab("agreement");
  await expect(page.locator("body")).toContainText("Montana rules not set: cancellation dates aren't tracked for this job.");
  await expect(page.locator("body")).toContainText("Quote version 2, state accepted");
  await expect(page.locator("body")).toContainText("Times are local time (America/Denver)");
  await expect(page.locator("body")).not.toContainText("America/Chicago");
  await expect(page.getByRole("button", { name: /^Prepare/ }).first()).toBeVisible();
  // The rule set no longer stops a Montana preview (legal 1): an empty body is refused as a body (signers are missing), not as an unknown rule set.
  const accepted = (await db.query<{ id: string }>("select id from estimate_version where project_id = $1 and state = 'accepted'", [jobId])).rows[0]!.id;
  const res = await ownerApi.post(`/api/quote-versions/${accepted}/agreements/preview`, { data: {} });
  expect(res.status()).toBe(400);
  expect(await res.text()).not.toContain("rule_set_unknown");
});

test("9. deposit: nothing can be recorded until the agreement is executed", async () => {
  await tab("payments");
  await expect(page.locator("body")).toContainText("Payments are recorded once the agreement is executed.");
  await expect(page.locator("body")).toContainText(`Nothing is owed and nothing can be recorded on ${jobNumber} until then.`);
});

test("10. sample job: the Owner adds sample 2's Missoula job, walks it from the lead to the held deposit, and removes it", async () => {
  // Sample 2's job (409 Woodford St, P-90001, fictional people) arrives with its lead, inspection finding, studio measurements, photos and
  // quote version 1, approved with a known total from SAMPLE prices (sample 2c). The fresh lead above covers the steps that create; here the Owner
  // takes the sample from acceptance to the held deposit.
  await page.goto("/account/practice-job");
  await page.getByRole("button", { name: "Add sample job" }).click();
  await expect(page.locator("body")).toContainText("The sample job is in your account", { timeout: 60_000 });
  const sample = (await (await ownerApi.get("/api/sample-job")).json()) as { present: boolean; projectId: string };
  expect(sample.present).toBe(true);
  jobId = sample.projectId;

  await tab("lead");
  await expect(page.locator("body")).toContainText("409 Woodford St");
  await expect(page.locator("body")).toContainText("Times are Mountain.");
  await expect(page.locator("body")).toContainText("No roof history entered. A missing permit never means no work.");
  await expect(page.locator("body")).toContainText("May text: unknown");

  await tab("measure");
  await expect(page.locator("body")).toContainText("Sample: hail damage on the south slope shingles");
  await expect(page.locator("body")).toContainText("27.04");

  await tab("quote");
  // Sample 2c: the sample job is priced from SAMPLE prices (made up, not Carson's rates), so version 1 is already approved with a known total,
  // and every place the price shows says SAMPLE, the customer copy included.
  await expect(page.locator("body")).toContainText("Approved by Walk Owner");
  await expect(page.locator("body")).toContainText("Total $11,492.00 (SAMPLE prices)");
  await expect(page.locator("body")).toContainText("Roof replacement quote (SAMPLE prices: not a real quote)");
  await expect(page.locator("body")).not.toContainText("Blocks: customer pitch add-on amount unset (PRC-3)");
  await expect(page.locator("body")).not.toContainText("Total: not set");
  await page.getByRole("button", { name: /Record acceptance/ }).click();
  await dialog().getByText("In person").click();
  await dialog().getByRole("button", { name: "Record acceptance", exact: true }).click();
  await expect(dialog()).toHaveCount(0);

  await tab("agreement");
  await expect(page.locator("body")).toContainText("Montana rules not set: cancellation dates aren't tracked for this job.");
  await expect(page.locator("body")).toContainText("Times are local time (America/Denver)");
  await expect(page.getByRole("button", { name: /^Prepare/ }).first()).toBeVisible();
  await tab("payments");
  await expect(page.locator("body")).toContainText("Payments are recorded once the agreement is executed.");

  await page.goto("/account/practice-job");
  await page.getByRole("button", { name: "Remove sample job" }).click();
  await expect(page.locator("body")).toContainText("Remove the sample job and everything under it? This cannot be undone.");
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await expect.poll(async () => ((await (await ownerApi.get("/api/sample-job")).json()) as { present: boolean }).present, { timeout: 60_000 }).toBe(false);
});
