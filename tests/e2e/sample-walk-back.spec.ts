import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

import { type APIRequestContext, type Browser, type Page, type Response, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// Sample 5: the back half of the Owner's job flow, walked in order on the screens, for a full tear-off and re-roof that is signed with its deposit paid.
// Track A walks every back-half step on a job under the recorded rules (a company with no area): materials, permit, schedule and crew day, production with
// photos and a decking change order, final inspection, closeout, payments and balance, warranty and certificate, the review request (drafted, never sent) and
// the job's history. Track B is sample 2's Missoula sample job (107 Sample Ct, P-90001 and on): Montana's rules (MTR-1 to MTR-5) are unset, so its agreement cannot be made and every back-half tab says why
// it is held, in Mountain time, with no South Dakota rule. Only the front half up to the paid deposit is seeded through the API (sample 4 walks it).
// Synthetic data only. Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS). Record: docs/tasks/sample5-walk.md.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 300_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("sample-walk-back");
const stamp = Date.now();

interface Login {
  email: string;
  password: string;
}
interface Company {
  owner: Login;
  api: APIRequestContext;
  userId: string;
}
let baseURL = "";
let db: pg.Pool;
let a: Company; // recorded rules (no area)
let m: Company; // Missoula, MT
let jobA = "";
let jobM = "";
let jobNoM = "";

const dayIn = (zone: string, days = 0): string => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(Date.now() + days * 86_400_000)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
const centralDay = (days = 0) => dayIn("America/Chicago", days);

async function call(c: Company, method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await c.api.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}
async function ok(c: Company, method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(c, method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

/** In the test database only: the triggers set aside for one transaction, as tests/integration does. */
async function inTestDb(sql: string, params: unknown[] = []) {
  const c = await db.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query(sql, params);
    await c.query("commit");
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
}

/** A company and its Owner, signed in through the API. */
async function company(tag: string, n: number, area: string[], legal: { address: string; phone: string }): Promise<Company> {
  const owner = { email: `walk5-${tag}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", `Walk5 ${tag} Roofing`, "--email", owner.email, "--name", `Walk5 ${tag} Owner`, ...area], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(n) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(n + 1) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const c: Company = { owner, api, userId: "" };
  c.userId = (await ok(c, "GET", "/api/me", undefined, 200)).userId as string;
  const co = await ok(c, "GET", "/api/company", undefined, 200);
  await ok(c, "PATCH", "/api/company", { name: co.name, revision: co.revision, legalName: "Synthetic Roofing LLC", legalAddress: legal.address }, 200);
  await ok(c, "PUT", "/api/company/legal", { companyPhone: legal.phone, companyEmail: "office@example.test" }, 201);
  return c;
}

/** A full tear-off and re-roof: one synthetic owner contact, a measured roof, an approved typed price. */
async function approvedJob(c: Company, where: { street: string; city: string; lat: number; lng: number; phone: string }) {
  const n = (stamp % 1000) * 10 + 500;
  const created = await ok(c, "POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: centralDay(5),
    contact: { name: "Walk Example", phone: where.phone, consentText: true, email: `walk5.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} ${where.street}`, city: where.city, lat: where.lat, lng: where.lng, locationSource: "manual_pin" },
  });
  const id = created.project.id as string;
  const meas = await ok(c, "GET", `/api/projects/${id}/measurements`, undefined, 200);
  const house = (await ok(c, "POST", `/api/properties/${meas.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sec = (await ok(c, "POST", `/api/structures/${house}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  await ok(c, "POST", `/api/projects/${id}/measurements`, { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" });
  const v = (await ok(c, "POST", `/api/projects/${id}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "12400.00" } })).version as { id: string };
  const d = await ok(c, "GET", `/api/quote-versions/${v.id}`, undefined, 200);
  await ok(c, "POST", `/api/quote-versions/${v.id}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
  return id;
}

/** The front half to its end (sample 4 walks it on the screens): an executed agreement, both windows put in the past in the test database, the hold released
 * by the Owner, and the deposit paid. */
async function signedWithDeposit(c: Company, id: string): Promise<string> {
  const page0 = await ok(c, "GET", `/api/projects/${id}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string; contactId: string; points: { id: string; kind: string }[] };
  const versionId = page0.eligibleVersions[0].id as string;
  const prepared = await ok(c, "POST", `/api/quote-versions/${versionId}/agreements`, { idempotencyKey: randomUUID(), signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf", ownerCheck: { source: "county_record", on: centralDay(-3) } });
  const agreement = prepared.agreement as { id: string; versionId: string; hashes: { contract: string; notice: string } };
  await ok(c, "POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: id, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
  const phone = contact.points.find((p) => p.kind === "phone")!;
  const queued = await ok(c, "POST", "/api/deliveries", { idempotencyKey: randomUUID(), mode: "manual", purpose: "agreement", versionId, agreementId: agreement.id, recipients: [{ projectContactId: contact.projectContactId, channel: "sms_carson_phone", contactPointId: phone.id }], linkExpiresOn: centralDay(7) });
  const dl = queued.deliveries[0] as { id: string };
  const handed = await ok(c, "POST", `/api/deliveries/${dl.id}/handoff`, {}, 200);
  await ok(c, "POST", `/api/deliveries/${dl.id}/outcome`, { outcome: "sent", sentAt: new Date().toISOString(), revision: handed.delivery.revision }, 200);
  const bytes = Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
  const up = await c.api.fetch(`/api/agreements/${agreement.id}/returns?purpose=signature`, { method: "POST", data: bytes, headers: { "content-type": "application/pdf", "x-rooftec-sha256": createHash("sha256").update(bytes).digest("hex") } });
  expect([200, 201], `upload ${up.status()}`).toContain(up.status());
  const now = new Date().toISOString();
  const sig = await ok(c, "POST", `/api/agreements/${agreement.id}/signatures`, { idempotencyKey: randomUUID(), projectContactId: contact.projectContactId, method: "pdf_returned", returnedFileId: (await up.json()).file.id, signedAtStated: now, noticeAcknowledgedAt: now, contractSha256: agreement.hashes.contract, noticeSha256: agreement.hashes.notice });
  const noticed = await ok(c, "POST", `/api/agreements/${agreement.id}/oral-notice`, { givenAt: new Date(Date.now() - 1000).toISOString(), givenBy: c.userId, revision: sig.agreement.revision }, 200);
  await inTestDb("update estimate_version set hold_days = 30, valid_until = (now() at time zone 'America/Chicago')::date + 30 where id = $1", [agreement.versionId]);
  await ok(c, "POST", `/api/agreements/${agreement.id}/execute`, { idempotencyKey: randomUUID(), revision: noticed.agreement.revision, executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }] }, 200);
  const shift = "make_interval(days => 30)";
  await inTestDb(`update agreement set approved_at = approved_at - ${shift}, executed_at = executed_at - ${shift}, oral_notice_at = oral_notice_at - ${shift}, oral_notice_recorded_at = oral_notice_recorded_at - ${shift} where id = $1`, [agreement.id]);
  await inTestDb(`update agreement_signature set signed_at_stated = signed_at_stated - ${shift}, notice_acknowledged_at = notice_acknowledged_at - ${shift}, recorded_at = recorded_at - ${shift} where agreement_id = $1`, [agreement.id]);
  await inTestDb("update deadline_clock set starts_at = starts_at - make_interval(days => 30), due_at = due_at - make_interval(days => 30), start_local_day = start_local_day - 30, due_local_day = due_local_day - 30 where agreement_id = $1", [agreement.id]);
  const page = await ok(c, "GET", `/api/projects/${id}/agreement`, undefined, 200);
  await ok(c, "POST", `/api/agreements/${agreement.id}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } }, 200);
  await ok(c, "POST", `/api/agreements/${agreement.id}/payment-schedules`, { idempotencyKey: randomUUID(), deposit: "4000.00", progress: "4000.00", final: "4400.00", dueUpon: { deposit: "At signing", progress: "At material delivery", final: "At completion" } });
  await ok(c, "POST", `/api/agreements/${agreement.id}/payments`, { idempotencyKey: randomUUID(), kind: "settled", amount: "4000.00", installment: "deposit", payerType: "homeowner", occurredOn: centralDay(), tender: "Check 2201" });
  return agreement.id;
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  a = await company("A", 1, [], { address: "200 Example St, Sioux Falls, SD 57104", phone: "605-555-0100" });
  m = await company("M", 3, ["--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45"], { address: "200 Example St, Missoula, MT 59801", phone: "406-555-0100" });
  jobA = await approvedJob(a, { street: "Walk Ave", city: "Sioux Falls", lat: 43.55, lng: -96.74, phone: "605-555-0172" });
  await signedWithDeposit(a, jobA);
  // Track B is sample 2's sample job (107 Sample Ct, Missoula), added through the Owner's own Add route, as Settings does.
  // One Add makes twelve lots with their papers and phase photos (sample 2f): past the request context's 15 s default under parallel load.
  const res = await m.api.fetch("/api/sample-job", { method: "POST", timeout: 120_000 });
  const added = { status: res.status(), body: await res.json() };
  expect([200, 201], JSON.stringify(added.body)).toContain(added.status);
  jobM = added.body.projectId as string;
  jobNoM = `P-${added.body.jobNumber as number}`;
});

test.afterAll(async () => {
  await a?.api.dispose();
  await m?.api.dispose();
  await db?.end();
});

async function signedIn(browser: Browser, who: Login, n: number, timezoneId: string) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: client(n), timezoneId });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

/** Collects page errors and console errors (map tiles are refused on purpose). */
function watch(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The Settings page reads the booking contact, which answers 409 booking_contact_missing while none is set (a designed answer, not this walk's step).
  // Apply on a change order with no signed copy answers 409 acknowledge_required with the warnings (the walk presses Acknowledge and apply next; 2026-12-16).
  const designed = (r: Response) => r.status() === 409 && /^\/api\/tools\/booking-contact$|^\/api\/quote-versions\/[^/]+\/accept$/.test(new URL(r.url()).pathname);
  page.on("response", async (r) => { if (r.status() >= 400 && r.url().includes("/api/") && !designed(r)) errors.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname} ${(await r.text().catch(() => "")).slice(0, 300)}`); });
  page.on("console", (msg) => {
    if (msg.type() === "error" && !/openfreemap|ERR_FAILED|ERR_BLOCKED|status of 409 \(Conflict\)/.test(msg.text())) errors.push(`console: ${msg.text()}`);
  });
  return errors;
}

const sheetOf = (page: Page) => page.locator("[role=dialog]").last();
/** Presses a sheet's button and waits for the sheet to close; on a refusal the message is the sheet's own text. */
async function submit(page: Page, button: string) {
  const sheet = sheetOf(page);
  await sheet.getByRole("button", { name: button, exact: true }).click();
  await expect(sheet, (await sheet.innerText().catch(() => "")).replace(/\s+/g, " ").slice(0, 600)).toBeHidden({ timeout: 20_000 });
}
const main = (page: Page) => page.locator("#sv-main");
/** Every link on the screen has an address (the office's design links are turned into app addresses), and the breadcrumb names the job and its address. */
async function screenChecks(page: Page, address: string, jobNo = "P-1001") {
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText(`${jobNo} ${address}`);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Pipeline" })).toHaveAttribute("href", "/pipeline");
  expect(await page.locator("a:not([href])").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.trim()))).toEqual([]);
}

test("Track A: the Owner walks the back half of a signed job with its deposit paid, from materials to closing", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, a.owner, 30, "America/Chicago");
  const errors = watch(page);
  const sheet = () => sheetOf(page);
  const address = (await call(a, "GET", `/api/projects/${jobA}/measurements`)).body.property.addressLine as string;
  try {
    await test.step("materials: the draft pick list, every quantity unknown, and no order while QTY-3 is unset", async () => {
      await page.goto(`/projects/${jobA}/materials`);
      await screenChecks(page, address);
      await expect(main(page)).toContainText("Draft pick list. The hold is released; the order is not placed yet.");
      // Unknown is not zero: no quantity is invented, and Place order says why it is off (docs/plan/open-items.md, "Unknown quantities on an executed job").
      await expect(main(page)).toContainText("waste factor unset for Shingles (QTY-3)");
      await expect(main(page)).toContainText("No line has a known quantity yet, so nothing can be ordered.");
      await expect(page.locator("#pg-place-b")).toBeDisabled();
    });

    await test.step("permit: required, pulled, with its number", async () => {
      await page.goto(`/projects/${jobA}/production`);
      await screenChecks(page, address);
      await expect(main(page)).toContainText("By the address, a permit is required: Yes.");
      await page.getByRole("button", { name: "Record permit…", exact: true }).click();
      await sheet().getByRole("button", { name: "Pulled", exact: true }).click();
      await sheet().getByLabel("Authority").fill("City of Sioux Falls");
      await sheet().getByLabel("Number", { exact: true }).fill("BLD-WALK-001");
      await sheet().getByLabel("Applied on").fill(centralDay(-2));
      await sheet().getByLabel("Issued on").fill(centralDay(-1));
      await submit(page, "Record");
      await expect(main(page)).toContainText("BLD-WALK-001");
    });

    await test.step("schedule: the install day, tentative", async () => {
      await page.getByRole("button", { name: "Add entry…", exact: true }).click();
      await sheet().getByRole("button", { name: "Install", exact: true }).click();
      await sheet().getByLabel("Day", { exact: true }).fill(centralDay(3));
      await submit(page, "Add entry");
      await expect(main(page)).not.toContainText("no install entry yet");
    });

    await test.step("production: the decking change order, prepared, priced and approved by the Owner, then applied after the Owner acknowledges that no signed form is on file", async () => {
      await page.getByRole("button", { name: "Prepare a change order…", exact: true }).click();
      await sheet().getByRole("button", { name: "Scope", exact: true }).click();
      await sheet().getByLabel("Reason").fill("Soft decking found at tear-off over the back slope");
      await sheet().getByRole("button", { name: "Yes", exact: true }).click();
      await sheet().getByLabel("Line 1: what changes").fill("Replace decking (7/16 OSB)");
      await sheet().getByLabel("Quantity").fill("6 sheets");
      await submit(page, "Submit the request");
      const co = main(page).getByText("Replace decking (7/16 OSB)").first().locator("xpath=ancestor::*[.//button][1]");
      await co.getByRole("button", { name: "Set the customer price…", exact: true }).click();
      await sheet().locator("#pg-f-p0").fill("540.00");
      await submit(page, "Set the price");
      await expect(co).toContainText("Old contract $12,400.00 · This change +$540.00 · New contract $12,940.00");
      await co.getByRole("button", { name: "Approve…", exact: true }).click();
      await sheet().getByLabel("Price valid until").fill(centralDay(30));
      await submit(page, "Approve");
      await expect(co).toContainText("Approved");
      // Apply is on (Carson, 2026-12-16; D113.10 lifted): with no signed form on file the card says so, and a press shows the server's sentence; Acknowledge and apply then applies it.
      await expect(co).not.toContainText("Practice copy");
      await expect(co).toContainText("No signed form is on file for this change order. You can still apply it");
      await co.getByRole("button", { name: "Apply change order…", exact: true }).click();
      await sheet().getByRole("button", { name: "Apply", exact: true }).click();
      await expect(sheet()).toContainText("No signed copy of change order v");
      await submit(page, "Acknowledge and apply");
      await expect(main(page)).toContainText(/Contract in force v\d+ · \$12,940\.00/);
    });

    await test.step("photos: one per production stage, from the Overview's Photos tab", async () => {
      await page.goto(`/projects/${jobA}?tab=photos`);
      await screenChecks(page, address);
      const png = await page.screenshot({ clip: { x: 0, y: 0, width: 64, height: 64 } });
      for (const stage of ["Before work", "Decking and repairs", "Underlayment and flashing", "Finished roof and cleanup"]) {
        await main(page).getByRole("button", { name: new RegExp(`^${stage} · \\d+$`) }).click();
        await page.locator("#pg-ph-in").setInputFiles({ name: `${stage}.png`, mimeType: "image/png", buffer: png });
        await expect(main(page).getByRole("button", { name: new RegExp(`^${stage} · 1$`) })).toBeVisible({ timeout: 30_000 });
      }
    });

    await test.step("final inspection: a new permit record, completed, its inspection passed", async () => {
      await page.goto(`/projects/${jobA}/production`);
      await page.getByRole("button", { name: "Record permit…", exact: true }).click();
      await sheet().getByRole("button", { name: "Completed", exact: true }).click();
      await sheet().getByLabel("Authority").fill("City of Sioux Falls");
      await sheet().getByLabel("Number", { exact: true }).fill("BLD-WALK-001");
      await sheet().getByLabel("Applied on").fill(centralDay(-2));
      await sheet().getByLabel("Issued on").fill(centralDay(-1));
      await sheet().getByLabel("Finaled on").fill(centralDay());
      await sheet().getByLabel("Requested on").fill(centralDay(-1));
      await sheet().getByLabel("Inspection day").fill(centralDay());
      await sheet().getByRole("button", { name: "Passed", exact: true }).click();
      await submit(page, "Record");
    });

    await test.step("closeout: the walkthrough, physical completion and the completion certificate", async () => {
      await page.goto(`/projects/${jobA}/closeout`);
      await screenChecks(page, address);
      await expect(main(page)).not.toContainText("Permit: final inspection not passed");
      await page.getByRole("button", { name: "Record the walkthrough…", exact: true }).click();
      await sheet().getByRole("button", { name: "Customer", exact: true }).click();
      await sheet().getByLabel("When").fill(centralDay());
      await sheet().getByLabel("What the customer said").fill("Happy with the new roof and the cleanup.");
      await submit(page, "Save");
      await page.locator("button", { hasText: "Record physical completion…" }).click();
      await expect(sheet()).toContainText("4 of 4 stages have uploaded photos");
      await submit(page, "Record");
      await page.locator("button", { hasText: "Generate…" }).first().click();
      await expect(sheet()).toContainText("Certificate of completion");
      await expect(sheet()).toContainText("Completion is not payment.");
      await submit(page, "Store this copy");
    });

    await test.step("warranty: the labor years from Settings, the product and color, the stored warranty", async () => {
      await page.locator("a", { hasText: "Set it in Settings" }).click();
      await expect(page).toHaveURL(/\/settings\/documents/);
      await page.getByRole("button", { name: "Accept 5 years", exact: true }).click();
      await expect(main(page)).toContainText("5 years");
      await page.goto(`/projects/${jobA}/closeout`);
      for (const [field, value] of [["Product", "Synthetic architectural shingle"], ["Color", "Synthetic weathered wood"]] as const) {
        await main(page).locator("button", { hasText: "Enter it…" }).first().click();
        await sheet().getByLabel(field, { exact: true }).fill(value);
        await submit(page, "Save");
        await expect(main(page)).toContainText(value);
      }
      await page.locator("button", { hasText: "Generate…" }).first().click();
      await expect(sheet()).toContainText("Workmanship warranty");
      await expect(sheet()).toContainText("5 years");
      await submit(page, "Store this copy");
      await page.locator("button", { hasText: "Record paperwork completion…" }).click();
      await submit(page, "Record");
    });

    await test.step("payments: the progress and final invoices (the final one carries the applied change order), each paid, and the balance at zero", async () => {
      await page.goto(`/projects/${jobA}/payments`);
      await screenChecks(page, address);
      for (const [inst, amt, check] of [["Progress", "4,000.00", "Check 2202"], ["Final", "4,940.00", "Check 2203"]] as const) {
        await page.getByRole("button", { name: "Create invoice…", exact: true }).click();
        await sheet().getByRole("button", { name: `${inst} · $${amt}`, exact: true }).click();
        await submit(page, "Create invoice");
        await page.getByRole("button", { name: "Record payment…", exact: true }).first().click();
        await sheet().getByRole("button", { name: "Settled, money received", exact: true }).click();
        await sheet().getByRole("button", { name: inst, exact: true }).click();
        await sheet().getByLabel("Amount").fill(amt.replace(",", ""));
        await sheet().getByRole("button", { name: "Homeowner", exact: true }).click();
        await sheet().getByLabel("Date").fill(centralDay());
        await sheet().getByLabel("Tender, as entered").fill(check);
        await submit(page, "Record");
      }
      const summary = (await call(a, "GET", `/api/projects/${jobA}/closeout`)).body.money;
      expect(summary).toMatchObject({ contract: "12940.00", collected: "12940.00", outstanding: "0.00" });
    });

    await test.step("the review request is drafted for the person who follows up, and never handed over or sent", async () => {
      await page.goto(`/projects/${jobA}/closeout`);
      await page.getByRole("button", { name: "Draft the request…", exact: true }).click();
      await expect(sheet()).toContainText("Walk Example · phone ending 0172");
      await expect(sheet()).toContainText("Hand over puts the message on Walk5 A Owner’s phone. Walk5 A Owner sends it");
      await sheet().getByRole("button", { name: "Cancel", exact: true }).click();
      await expect(main(page)).toContainText("Not handed over yet.");
    });

    await test.step("closing: nothing holds the job back, and the Owner closes it", async () => {
      await expect(main(page)).toContainText("Ready to close");
      await page.locator("button", { hasText: "Close the job" }).first().click();
      await submit(page, (await sheet().getByRole("button").last().innerText()).trim());
      await expect(main(page)).toContainText("The job is in Paid.");
    });

    await test.step("history: the job's own record of each step", async () => {
      await page.goto(`/projects/${jobA}?tab=history`);
      for (const kind of ["Permit", "Schedule entry", "Change order", "Payment", "Closeout check"]) await expect(main(page)).toContainText(kind);
    });

    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("Track B: the Missoula sample job's back-half tabs say why they are held, with no South Dakota rule", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, m.owner, 40, "America/Denver");
  const errors = watch(page);
  const address = (await call(m, "GET", `/api/projects/${jobM}/measurements`)).body.property.addressLine as string;
  try {
    // The sample job: labelled SAMPLE on every tab, with the reason nothing is sent (sample 2).
    for (const tab of ["", "/materials", "/production", "/closeout", "/payments"]) {
      await page.goto(`/projects/${jobM}${tab}`);
      await expect(page.getByTestId("sample-label").first(), `tab ${tab || "overview"}`).toBeVisible();
      await expect(page.getByTestId("sample-no-send").first()).toHaveText("Sample job: nothing for a sample job leaves the app.");
    }
    await page.goto(`/projects/${jobM}/agreement`);
    await screenChecks(page, address, jobNoM);
    // Legal 1: the rule set warns with Acknowledge instead of holding the agreement.
    await expect(main(page)).toContainText("Montana rules not set: cancellation dates aren't tracked for this job.");
    await page.goto(`/projects/${jobM}/materials`);
    await screenChecks(page, address, jobNoM);
    await expect(main(page)).toContainText("No pick list yet.");
    await page.goto(`/projects/${jobM}/production`);
    await screenChecks(page, address, jobNoM);
    // The sample job's permit record (Areas 6b: a Missoula job starts at Permit required: Yes).
    await expect(main(page)).toContainText("Permit required: Yes");
    // With no agreement the order hold has no record behind it: no epoch day (PR 299).
    await expect(main(page)).toContainText("an order hold is still running");
    await expect(main(page)).not.toContainText("1969");
    // Left for a design re-pin (docs/tasks/sample5-walk.md): the Record permit sheet's fixed text still names "City of Sioux Falls permit search".
    await page.goto(`/projects/${jobM}/closeout`);
    await screenChecks(page, address, jobNoM);
    await expect(main(page)).toContainText("Paid status is unknown: there is no executed agreement");
    await page.goto(`/projects/${jobM}/payments`);
    await screenChecks(page, address, jobNoM);
    await expect(main(page)).toContainText("Payments are recorded once the agreement is executed.");
    expect(await call(m, "POST", `/api/projects/${jobM}/material-orders`, {}).then((r) => r.status)).toBeGreaterThanOrEqual(400);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
