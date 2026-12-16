import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A36a-2: the permit card, PG-77 (record permit), PG-CA (check all open permits) and the site card with its review sheet on /projects/:id/production. As the Owner the page records a permit
// as Completed with a finaled day, records "No permit needed" with a reason, looks the permit up through the stored City copy (the server has no City layer address in this run, so no City
// call is made) and uses the result, checks all open permits and uses a change, and records a site review (a 409 for a cancelled install entry shows the server's sentence). As the General
// contractor of a one-GC company he records a permit on his job; with two General contractors the one not assigned gets no control. The Project manager and Sales read: no fee, no permit
// control. Synthetic data only. Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a36a-2-permit-site");
const stamp = Date.now();

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let gc: Login;
let sales: Login;
let pm: Login;
let ownerApi: APIRequestContext;
let anon: APIRequestContext;
let db: pg.Pool;
let projectId = "";
let jobNumber = "";
let permitNumber = "";
let gcMembershipId = "";
const n = (stamp % 900) + 100;
const address = `${n} Lookup Ave`;

async function call(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}
async function ok(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}
const day = (days = 0): string => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(Date.now() + days * 86_400_000)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const shown = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

async function signedIn(browser: Browser, who: Login, k: number) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: client(k), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const invite = async (role: "general_contractor" | "estimator" | "project_manager", tag: string = role): Promise<{ login: Login; membershipId: string }> => {
  const login = { email: `a36a2-${tag}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
  const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A36a2 ${tag}`, role } });
  expect(res.status()).toBe(201);
  const invited = await res.json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
  return { login, membershipId: invited.member.id as string };
};

const permitRead = async () => (await call("GET", `/api/projects/${projectId}/permit`)).body;
const readinessOf = async () => (await call("GET", `/api/projects/${projectId}/readiness`)).body;
const card = (page: import("@playwright/test").Page) => page.locator('[data-s="permit"]');
const siteCard = (page: import("@playwright/test").Page) => page.locator('[data-s="site"]');
const sheetOf = (page: import("@playwright/test").Page, title: string) => page.getByRole("dialog").filter({ hasText: title });

/** A synthetic permit in the stored City copy (test database only), the way the refresh would have left it. */
async function storedPermit(status: "Issued" | "Finaled") {
  const c = await db.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query(
      `insert into city_permit (region_key, object_id, permit_number, permit_type, work_class, status, address, applied_ms, issued_ms, finalized_ms, raw, data_as_of, source_line)
       values ('us-sd-sioux-falls', $1, $2, 'Building', 'Reshingle', $3, $4, $5, $6, $7, '{}', current_date, 'Synthetic City permit layer for the end-to-end test')
       on conflict (region_key, object_id) do update set status = excluded.status, finalized_ms = excluded.finalized_ms`,
      [900_000_000 + (stamp % 1_000_000), permitNumber, status, address.toUpperCase().replace(" AVE", " AVENUE"), Date.UTC(2026, 11, 1, 18), Date.UTC(2026, 11, 5, 18), status === "Finaled" ? Date.UTC(2026, 11, 9, 18) : null],
    );
    await c.query("commit");
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a36a2-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A36a2 Roofing", "--email", owner.email, "--name", "A36a2 Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const g = await invite("general_contractor", "gc");
  gc = g.login;
  gcMembershipId = g.membershipId;
  sales = (await invite("estimator")).login;
  pm = (await invite("project_manager")).login;
  permitNumber = `SYN-E2E-${stamp % 100000}`;

  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: "2026-12-20",
    contact: { name: "Permit Example", phone: "605-555-0373", consentText: true, email: `permit.${n}@example.test`, consentEmail: true },
    property: { addressLine: address, city: "Sioux Falls", state: "SD", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
  });
  projectId = created.project.id as string;
  jobNumber = (await ok("GET", `/api/projects/${projectId}`, undefined, 200)).jobNumber as string;
  await ok("POST", `/api/projects/${projectId}/gc-assignment`, { membershipId: gcMembershipId }, 201);
  await ok("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: randomUUID(), kind: "install", expectedHeadEntryId: null, startsOn: day(14), endsOn: day(15), status: "tentative" });
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await anon?.dispose();
  await db?.end();
});

test("the Owner's page draws the permit card without a record, and records the permit as Completed with a finaled day and a fee", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/production`);
    await expect(card(page)).toContainText("No permit record on this job yet.");
    await expect(card(page)).toContainText("By the address, a permit is required: Yes. Nothing is recorded yet.");
    await expect(card(page)).not.toContainText("Permit required: unknown");
    await expect(siteCard(page)).toContainText("No review on this install date.");
    await page.getByRole("button", { name: "Record permit…" }).click();
    const sheet = sheetOf(page, "Record permit");
    await expect(sheet).toContainText(jobNumber);
    // The sheet opens on the address's default: required Yes, drafted, the City's authority.
    await expect(sheet.locator("#pg-f-authority")).toHaveValue("City of Sioux Falls");
    await sheet.getByRole("button", { name: "Completed" }).click();
    await sheet.locator("#pg-f-number").fill("SYN-TYPED-1");
    await sheet.locator("#pg-f-applied").fill(day(-20));
    await sheet.locator("#pg-f-issued").fill(day(-15));
    await sheet.locator("#pg-f-finaled").fill("not a day");
    await sheet.locator("#pg-f-fee").fill("125.00");
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    await expect(sheet).toContainText("Enter the day, like Thu Nov 19.");
    expect((await permitRead()).permit).toBeNull();
    await sheet.locator("#pg-f-finaled").fill(day(-1));
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Permit record added: required Yes.", { exact: true })).toBeVisible();
    const read = await permitRead();
    expect(read.permit).toMatchObject({ permitRequired: "yes", status: "completed", permitNumber: "SYN-TYPED-1", finaledOn: day(-1), feeCents: "12500" });
    await expect(card(page)).toContainText("Current · Permit required: Yes · Completed");
    await expect(card(page)).toContainText(`Permit finaled on ${shown(day(-1))}`);
    await expect(card(page)).toContainText("Permit fee: $125.00 · Card service fee: not entered");
    await expect(card(page)).toContainText("Permit number: SYN-TYPED-1");
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner records 'No permit needed' with a reason; without one the page warns and saves nothing until Acknowledge", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(`/projects/${projectId}/production`);
    await page.getByRole("button", { name: "Record permit…" }).click();
    const sheet = sheetOf(page, "Record permit");
    await sheet.getByRole("button", { name: "No", exact: true }).click();
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    // Gates 3: no reason is the server's warning with an Acknowledge, not the sheet's refusal; nothing is saved until it is acknowledged.
    await expect(page.getByText('"No permit needed" is kept with a reason, and none is given.')).toBeVisible();
    await expect(page.getByRole("button", { name: "Acknowledge", exact: true })).toBeVisible();
    expect((await permitRead()).permit.permitRequired).toBe("yes");
    await sheet.locator("#pg-f-reason").fill("Synthetic: repair only, no tear-off");
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Recorded: no permit needed.", { exact: true })).toBeVisible();
    expect((await permitRead()).permit).toMatchObject({ permitRequired: "no", noPermitReason: "Synthetic: repair only, no tear-off" });
    await expect(card(page)).toContainText("Current · Permit required: No");
    await expect(card(page)).toContainText("Reason for no permit: Synthetic: repair only, no tear-off");
    await expect(card(page)).not.toContainText("Permit fee:");
  } finally {
    await ctx.close();
  }
});

test("the Owner looks the permit up through the stored City copy and uses the result; the check lists a change and uses it", async ({ browser }) => {
  await storedPermit("Issued");
  const { ctx, page } = await signedIn(browser, owner, 5);
  const requests: string[] = [];
  page.on("request", (r) => {
    if (/siouxfalls\.gov|arcgis/i.test(r.url())) requests.push(r.url());
  });
  try {
    await page.goto(`/projects/${projectId}/production`);
    await page.getByRole("button", { name: "Record permit…" }).click();
    const sheet = sheetOf(page, "Record permit");
    // Opening the sheet looks nothing up: the lookup is a person's press.
    await expect(sheet.getByText("Nothing is saved from the City without “Use these”.")).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Use these" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Yes", exact: true }).click();
    await sheet.locator("#pg-f-number").fill(permitNumber);
    await sheet.getByRole("button", { name: "Look up at the City" }).click();
    const found = sheet.locator(".pg-lookr");
    await expect(found).toContainText(permitNumber);
    await expect(found).toContainText("Issued");
    await expect(found).toContainText("From the stored City data");
    expect((await permitRead()).permit.permitRequired).toBe("no");
    await found.getByRole("button", { name: "Use these" }).click();
    await expect(page.getByText("Saved from the City.", { exact: true })).toBeVisible();
    const read = (await permitRead()).permit;
    expect(read).toMatchObject({ permitRequired: "yes", status: "pulled", permitNumber });
    expect(Object.keys(read.sources).sort()).toEqual(["appliedOn", "issuedOn", "permitNumber", "status"]);
    await expect(card(page)).toContainText("Current · Permit required: Yes · Pulled");
    await expect(card(page)).toContainText("confirmed by A36a2 Owner");

    // The City finalizes the permit in the stored copy; the check lists the change for this job and uses it.
    await storedPermit("Finaled");
    await page.getByRole("button", { name: "Check all open permits…" }).click();
    const check = sheetOf(page, "Check all open permits");
    const mine = check.locator("li").filter({ hasText: `${jobNumber} · No. ${permitNumber}` });
    await expect(mine).toContainText("Status: Pulled → Completed");
    await expect(mine).toContainText("Finaled on: not entered →");
    expect((await permitRead()).permit.status).toBe("pulled");
    await mine.getByRole("button", { name: "Use these" }).click();
    await expect(page.getByText("Permit saved from the City.", { exact: true })).toBeVisible();
    await expect(mine).toContainText("Saved from the City.");
    expect((await permitRead()).permit).toMatchObject({ status: "completed", permitNumber });
    expect(requests).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner records a site review; an install entry that moved under the sheet gets the server's sentence and a new read", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto(`/projects/${projectId}/production`);
    await siteCard(page).getByRole("button", { name: "Record site review…" }).click();
    const sheet = sheetOf(page, "Site review");
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    await expect(sheet).toContainText("Say what is not OK in the safety note.");
    await sheet.getByLabel("Weather OK").check();
    await sheet.locator("#kit-f-safety").fill("Power line over the drive");
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    await expect(sheet).toContainText("Type your name.");
    await sheet.locator("#kit-f-sign").fill("A36a2 Owner");
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Site review recorded.", { exact: true })).toBeVisible();
    const reviews = (await readinessOf()).siteReviews as Array<{ weatherOk: boolean; siteOk: boolean; safetyNote: string }>;
    expect(reviews).toHaveLength(1);
    expect(reviews[0]).toMatchObject({ weatherOk: true, siteOk: false, safetyNote: "Power line over the drive" });
    await expect(siteCard(page)).toContainText("Weather OK · site not OK · Power line over the drive");
    await expect(siteCard(page)).toContainText("Reviewed by A36a2 Owner");

    // The install entry is cancelled (a new head) while the sheet is open: the server answers 409 and the page shows its sentence and reads again; the cancelled entry keeps its review control (a review on it warns).
    await siteCard(page).getByRole("button", { name: "Record site review…" }).click();
    const again = sheetOf(page, "Site review");
    await again.getByLabel("Weather OK").check();
    await again.getByLabel("Site OK: dumpster spot, power, access").check();
    await again.locator("#kit-f-sign").fill("A36a2 Owner");
    const entry = (await readinessOf()).schedule.install as { id: string; startsOn: string; endsOn: string };
    const cancelled = await ok("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: randomUUID(), kind: "install", expectedHeadEntryId: entry.id, startsOn: entry.startsOn, endsOn: entry.endsOn, status: "cancelled", rescheduleReason: "weather" });
    await again.getByRole("button", { name: "Record", exact: true }).click();
    await expect(again).toContainText("A site review is of the current install entry, and the schedule has moved; reload and try again.");
    expect(((await readinessOf()).siteReviews as unknown[]).length).toBe(1);
    await again.getByRole("button", { name: "Cancel" }).click();
    // Gates 3: a cancelled install entry no longer hides the control; recording on it is the server's warning (site_review.cancelled_entry).
    await expect(siteCard(page).getByRole("button", { name: "Record site review…" })).toHaveCount(1);
    // The install is scheduled again (the same dates, with a reason) so the next tests have an entry to review.
    await ok("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: randomUUID(), kind: "install", expectedHeadEntryId: cancelled.entry.id, startsOn: entry.startsOn, endsOn: entry.endsOn, status: "tentative", rescheduleReason: "customer" });
  } finally {
    await ctx.close();
  }
});

test("the General contractor (one in the company) records a permit on his job, with the fee field; the sheet offers him no 'No permit needed'", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 7);
  try {
    await page.goto(`/projects/${projectId}/production`);
    await expect(card(page)).toContainText("Permit number: " + permitNumber);
    await page.getByRole("button", { name: "Record permit…" }).click();
    const sheet = sheetOf(page, "Record permit");
    await expect(sheet.getByRole("button", { name: "No", exact: true })).toHaveCount(0);
    await expect(sheet).toContainText("Only the Owner or an Admin records No, with a reason.");
    await expect(sheet.locator("#pg-f-fee")).toBeVisible();
    await sheet.locator("#pg-f-fee").fill("99.00");
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Permit record added: required Yes.", { exact: true })).toBeVisible();
    expect((await permitRead()).permit).toMatchObject({ permitRequired: "yes", status: "completed", permitNumber, feeCents: "9900" });
    await expect(card(page)).toContainText("Permit fee: $99.00");
    // The server refuses the owner's word, and "No permit needed" from him.
    const no = await ctx.request.post(`/api/projects/${projectId}/permits`, { data: { idempotencyKey: randomUUID(), expectedCurrentPermitId: (await permitRead()).permit.id, permitRequired: "no", noPermitReason: "x" }, headers: { origin: baseURL } });
    expect(no.status()).toBe(403);
  } finally {
    await ctx.close();
  }
});

test("with two General contractors the one not assigned to the job reads the permit and has no permit or site control", async ({ browser }) => {
  const g2 = await invite("general_contractor", "gc2");
  const { ctx, page } = await signedIn(browser, g2.login, 8);
  try {
    await page.goto(`/projects/${projectId}/production`);
    await expect(card(page)).toContainText("Permit number: " + permitNumber);
    await expect(card(page)).toContainText("You read it.");
    for (const name of ["Record permit…", "Check all open permits…"]) await expect(page.getByRole("button", { name }), name).toHaveCount(0);
    await expect(siteCard(page).getByRole("button", { name: "Record site review…" })).toHaveCount(0);
    const res = await ctx.request.post(`/api/projects/${projectId}/permits`, { data: { idempotencyKey: randomUUID(), expectedCurrentPermitId: (await permitRead()).permit.id, permitRequired: "unknown" }, headers: { origin: baseURL } });
    expect(res.status()).toBe(403);
  } finally {
    await ctx.close();
  }
});

for (const [who, k] of [["Project manager", 9], ["Sales", 10]] as const) {
  test(`the ${who} reads the permit and the site review: no fee, no permit control`, async ({ browser }) => {
    const { ctx, page } = await signedIn(browser, who === "Sales" ? sales : pm, k);
    try {
      await page.goto(`/projects/${projectId}/production`);
      await expect(card(page)).toContainText("Permit number: " + permitNumber);
      await expect(card(page)).toContainText("You read it.");
      await expect(card(page)).not.toContainText("Permit fee");
      await expect(card(page)).not.toContainText("$");
      for (const name of ["Record permit…", "Check all open permits…"]) await expect(page.getByRole("button", { name }), name).toHaveCount(0);
      if (who === "Project manager") {
        await expect(siteCard(page).getByRole("button", { name: "Record site review…" })).toBeVisible();
      } else {
        await expect(siteCard(page).getByRole("button", { name: "Record site review…" })).toHaveCount(0);
        await expect(siteCard(page)).toContainText("Not read for your role: the site review.");
      }
      // The server refuses the writes the page does not offer.
      const res = await ctx.request.post(`/api/projects/${projectId}/permits`, { data: { idempotencyKey: randomUUID(), expectedCurrentPermitId: (await permitRead()).permit.id, permitRequired: "unknown" }, headers: { origin: baseURL } });
      expect(res.status()).toBe(403);
      const lookup = await ctx.request.post(`/api/projects/${projectId}/permit-lookup`, { data: { storedOnly: true }, headers: { origin: baseURL } });
      expect(lookup.status()).toBe(403);
    } finally {
      await ctx.close();
    }
  });
}
