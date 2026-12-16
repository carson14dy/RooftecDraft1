import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A36b PR 4: the Hidden condition card, the signed form and the apply on /projects/:id/production, on a seeded executed agreement. As the General contractor on a job assigned to him he records
// what the crew found (soft decking, sheets, where, and the photos he chooses) and starts a change request from the banner; he reads "Scope change: …" and no amount. The Owner reads who recorded it and that the
// hidden-condition prices are unknown (PRC-10), prices the request, approves it and uploads the signed form; Apply is on (Carson, 2026-12-16, D113.10 lifted): without a signed form it shows the server's warning, with one it applies, and the contract total
// moves. The Project manager and Sales read the banner and are offered no start. Synthetic data only. Needs DATABASE_URL and BETTER_AUTH_SECRET (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a36b-hidden-apply");
const stamp = Date.now();

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let gc: Login;
let pm: Login;
let sales: Login;
let ownerApi: APIRequestContext;
let gcApi: APIRequestContext;
let anon: APIRequestContext;
let ownerUserId = "";
let gcMembershipId = "";
let sectionId = "";
let db: pg.Pool;
let projectId = "";
const photoIds: string[] = [];

async function callAs(api: APIRequestContext, method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await api.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}
const call = (method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) => callAs(ownerApi, method, path, data);
async function ok(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}
const centralDay = (days = 0): string => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(Date.now() + days * 86_400_000)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};

/** What the design's registry samples: every customer name and job number. */
function designSample(): string[] {
  const text = readFileSync(new URL("../../fixtures/canvas/registry.ts", import.meta.url), "utf8");
  const at = text.indexOf("const CUSTOMERS = [");
  const block = text.slice(at, text.indexOf("];", at));
  const names = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobIds = (text.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  return [...new Set(["Lindgren", "Kestrel", "Larkspur", ...names, ...jobIds])];
}

/** A Project with one synthetic owner contact, a measured roof and an approved typed price (9,250.00). */
async function approvedProject() {
  const n = (stamp % 1000) * 10 + 300;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: "2026-12-20",
    contact: { name: "Changes Example", phone: "605-555-0372", consentText: true, email: `changes.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Skylight Ave`, city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
  });
  const id = created.project.id as string;
  const m = await ok("GET", `/api/projects/${id}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sec = (await ok("POST", `/api/structures/${house}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  sectionId = sec;
  await ok("POST", `/api/projects/${id}/measurements`, { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" });
  const v = (await ok("POST", `/api/projects/${id}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } })).version as { id: string };
  const d = await ok("GET", `/api/quote-versions/${v.id}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${v.id}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
  return id;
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

/** An executed agreement (signed paper, oral notice), both windows put in the past and the hold released by the Owner's override. */
async function executedAgreement(): Promise<string> {
  const id = await approvedProject();
  const page0 = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string; contactId: string; points: { id: string; kind: string }[] };
  const versionId = page0.eligibleVersions[0].id as string;
  const prepared = await ok("POST", `/api/quote-versions/${versionId}/agreements`, { idempotencyKey: randomUUID(), signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf", ownerCheck: { source: "county_record", on: "2026-11-02" } });
  const agreement = prepared.agreement as { id: string; versionId: string; hashes: { contract: string; notice: string } };
  await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: id, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
  const phone = contact.points.find((p) => p.kind === "phone")!;
  const queued = await ok("POST", "/api/deliveries", { idempotencyKey: randomUUID(), mode: "manual", purpose: "agreement", versionId, agreementId: agreement.id, recipients: [{ projectContactId: contact.projectContactId, channel: "sms_carson_phone", contactPointId: phone.id }], linkExpiresOn: centralDay(7) });
  const d = queued.deliveries[0] as { id: string };
  const handed = await ok("POST", `/api/deliveries/${d.id}/handoff`, {}, 200);
  await ok("POST", `/api/deliveries/${d.id}/outcome`, { outcome: "sent", sentAt: new Date().toISOString(), revision: handed.delivery.revision }, 200);
  const bytes = Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
  const up = await ownerApi.fetch(`/api/agreements/${agreement.id}/returns?purpose=signature`, { method: "POST", data: bytes, headers: { "content-type": "application/pdf", "x-rooftec-sha256": createHash("sha256").update(bytes).digest("hex") } });
  expect([200, 201], `upload ${up.status()}`).toContain(up.status());
  const now = new Date().toISOString();
  const sig = await ok("POST", `/api/agreements/${agreement.id}/signatures`, { idempotencyKey: randomUUID(), projectContactId: contact.projectContactId, method: "pdf_returned", returnedFileId: (await up.json()).file.id, signedAtStated: now, noticeAcknowledgedAt: now, contractSha256: agreement.hashes.contract, noticeSha256: agreement.hashes.notice });
  const noticed = await ok("POST", `/api/agreements/${agreement.id}/oral-notice`, { givenAt: new Date(Date.now() - 1000).toISOString(), givenBy: ownerUserId, revision: sig.agreement.revision }, 200);
  await inTestDb("update estimate_version set hold_days = 30, valid_until = (now() at time zone 'America/Chicago')::date + 30 where id = $1", [agreement.versionId]);
  await ok("POST", `/api/agreements/${agreement.id}/execute`, { idempotencyKey: randomUUID(), revision: noticed.agreement.revision, executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }] }, 200);
  const shift = "make_interval(days => 30)";
  await inTestDb(`update agreement set approved_at = approved_at - ${shift}, executed_at = executed_at - ${shift}, oral_notice_at = oral_notice_at - ${shift}, oral_notice_recorded_at = oral_notice_recorded_at - ${shift} where id = $1`, [agreement.id]);
  await inTestDb(`update agreement_signature set signed_at_stated = signed_at_stated - ${shift}, notice_acknowledged_at = notice_acknowledged_at - ${shift}, recorded_at = recorded_at - ${shift} where agreement_id = $1`, [agreement.id]);
  await inTestDb("update deadline_clock set starts_at = starts_at - make_interval(days => 30), due_at = due_at - make_interval(days => 30), start_local_day = start_local_day - 30, due_local_day = due_local_day - 30 where agreement_id = $1", [agreement.id]);
  const page = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  await ok("POST", `/api/agreements/${agreement.id}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } }, 200);
  return id;
}

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const invite = async (role: "general_contractor" | "estimator" | "project_manager", tag: string): Promise<Login> => {
  const login = { email: `a36b-${tag}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
  const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A36b ${tag}`, role } });
  expect(res.status()).toBe(201);
  const invited = await res.json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
  if (role === "general_contractor") gcMembershipId = invited.member.id as string;
  return login;
};

const requestsOf = async () => (await call("GET", `/api/projects/${projectId}/change-requests`)).body.changeRequests as Array<{ id: string; status: string; price: unknown; reason: string; lines: unknown[]; kind: string; hiddenConditionId: string | null }>;
test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a36b-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A36b Roofing", "--email", owner.email, "--name", "A36b Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  gc = await invite("general_contractor", "gc");
  sales = await invite("estimator", "sales");
  pm = await invite("project_manager", "pm");
  gcApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(3) } });
  expect((await gcApi.post("/api/auth/sign-in/email", { data: gc })).ok()).toBe(true);
  projectId = await executedAgreement();
  await ok("POST", `/api/projects/${projectId}/gc-assignment`, { membershipId: gcMembershipId }, 201);
  // Two synced photos of the job (an inspection one and a decking one): the page does not take photos (the crew phone does), and a hidden condition is recorded with the ones the person chooses.
  for (const stage of ["inspection", "decking_repairs"] as const) {
    const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2_000, stage === "inspection" ? 7 : 8)]);
    const photoId = randomUUID();
    await ok("POST", "/api/photos", { id: photoId, projectId, stage, capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") });
    const up = await ownerApi.put(`/api/photos/${photoId}/content`, { headers: { "content-type": "application/octet-stream", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, data: bytes });
    expect((await up.json()).state).toBe("synced");
    photoIds.push(photoId);
  }
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await gcApi?.dispose();
  await anon?.dispose();
  await db?.end();
});

const card = (page: import("@playwright/test").Page) => page.locator('[data-s="changes"]');
const setLanguage = async (ctx: import("@playwright/test").BrowserContext, language: "es" | "en") =>
  expect((await ctx.request.put("/api/me/language", { data: { language }, headers: { origin: baseURL } })).ok()).toBe(true);
const inspection = async () => (await callAs(gcApi, "GET", `/api/projects/${projectId}/inspection`)).body.hiddenCondition as { current: { known: boolean; value?: { id: string; what: string; sheets: number | null; photos: unknown[] } } };
let versionId = "";

test("the General contractor records what the crew found, reads 'Scope change', and starts a change request from the banner", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 10);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/production`);
    const changes = card(page);
    await expect(changes).toContainText("No change request or change order on this job yet.");
    await expect(changes).toContainText("No changes to this job have been applied. The impact shows here once a change order is applied.");
    await expect(page.getByRole("button", { name: "Hidden condition", exact: true })).toHaveCount(0);
    // Español: the General contractor's note in the Change orders card is whole sentences in his language, with none of the English ones left.
    await setLanguage(ctx, "es");
    await page.goto(`/projects/${projectId}/production`);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(changes).toContainText("Todavía no hay solicitud ni orden de cambio en este trabajo.");
    await expect(changes).toContainText("Usted anota el alcance, las cantidades y los costos. El Propietario fija el precio al cliente, la aprueba y la aplica.");
    expect(await changes.innerText()).not.toMatch(/No change request|You enter the scope|change order on this job/);
    await setLanguage(ctx, "en");
    await page.goto(`/projects/${projectId}/production`);
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(changes).toContainText("You enter the scope, quantities and costs. The Owner sets the customer price, approves and applies it.");
    await page.getByRole("button", { name: "Add what the crew found…" }).click();
    const dlg = page.getByRole("dialog").filter({ hasText: "Add what the crew found" });
    await dlg.getByRole("button", { name: "Record" }).click();
    await expect(dlg).toContainText("Choose what was found.");
    await expect(dlg).toContainText("Enter how many sheets, as a whole number like 2.");
    await expect(dlg).toContainText("Choose where.");
    await dlg.getByRole("button", { name: "Soft decking" }).click();
    await dlg.locator("#pg-f-n").fill("3");
    await dlg.getByRole("button", { name: "A main" }).click();
    // The photos are his to choose: the job's two uploaded ones are listed, none is chosen, and a save without a choice says so and sends nothing.
    const boxes = dlg.getByRole("checkbox");
    await expect(boxes).toHaveCount(2);
    await expect(dlg.getByRole("checkbox", { name: /^Decking and repairs photo, taken / })).not.toBeChecked();
    await expect(dlg.getByRole("checkbox", { name: /^Inspection photo, taken / })).not.toBeChecked();
    await dlg.getByRole("button", { name: "Record" }).click();
    // Carson, 2026-12-16: "Nothing for the owner should be blocked". No photo is a warning now: nothing is recorded until Record is pressed again.
    await expect(dlg).toContainText("A hidden condition is normally reported with at least one photo of it, and this one has none.");
    await expect(page.getByText("What the crew found is recorded.", { exact: true })).toHaveCount(0);
    expect((await inspection()).current.known).toBe(false);
    await dlg.getByRole("checkbox", { name: /^Inspection photo, taken / }).check();
    await expect(dlg.getByRole("checkbox", { name: /^Inspection photo, taken / })).toBeChecked();
    await expect(dlg.getByRole("checkbox", { name: /^Decking and repairs photo, taken / })).not.toBeChecked();
    await dlg.getByRole("button", { name: "Record" }).click();
    await expect(page.getByText("What the crew found is recorded.", { exact: true })).toBeVisible();
    const now = await inspection();
    expect(now.current).toMatchObject({ known: true, value: { what: "soft_decking", sheets: 3 } });
    // Two photos of the job are uploaded and he chose one: one is linked, and it is the one he chose.
    expect(now.current.value!.photos).toHaveLength(1);
    expect((now.current.value!.photos as Array<{ photoId: string }>)[0]!.photoId).toBe(photoIds[0]);
    // The banner: scope only, no price, no setting chip, and the control to start the change order.
    await expect(changes).toContainText("Scope change: 3 sheets of soft decking, A main.");
    await expect(changes).not.toContainText("PRC-10");
    expect(await changes.innerText()).not.toContain("$");
    await expect(page.getByRole("button", { name: "Add what the crew found…" })).toHaveCount(0);
    await changes.getByRole("button", { name: "Start the change order" }).click();
    const co = page.getByRole("dialog").filter({ hasText: "Prepare a change order" });
    await expect(co.getByRole("button", { name: "Hidden condition", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(co.locator("#pg-f-reason")).toHaveValue(/reported finding 3 sheets of soft decking, A main\./);
    await expect(co.locator("#pg-f-l0t")).toHaveValue("Replace what was found: 3 sheets of soft decking, A main");
    await expect(co.locator("#pg-f-l0q")).toHaveValue("3 sheets");
    await co.getByRole("button", { name: "No", exact: true }).click();
    await co.getByRole("button", { name: "Send for pricing and approval" }).click();
    await expect(page.getByText("Change request sent for pricing and approval.", { exact: true })).toBeVisible();
    const list = await requestsOf();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "hidden_condition", status: "open", price: "unknown", hiddenConditionId: now.current.value!.id });
    await expect(changes).toContainText("A change request was started from this.");
    await expect(changes.getByRole("button", { name: "Start the change order" })).toHaveCount(0);
    expect(await changes.innerText()).not.toContain("$");
    // He cannot record a second one over the first, and has no way to price, approve, upload or apply.
    for (const name of ["Set the customer price…", "Approve…", "Upload the signed form…", "Apply change order…"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner reads who recorded it and that the price is unknown (PRC-10), then prices, approves and uploads the signed form; Apply warns without it, then applies the change order", async ({ browser }) => {
  const reqs = await requestsOf();
  const { ctx, page } = await signedIn(browser, owner, 11);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/production`);
    const changes = card(page);
    await expect(changes).toContainText("A36b gc recorded 3 sheets of soft decking, A main with 1 photo. Hidden-condition prices are unknown (PRC-10), so this needs a change order.");
    await expect(changes.getByRole("button", { name: /Hidden-condition prices and cap, PRC-10, unknown/ }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Post deck sheets at the contract price…" })).toBeDisabled();
    await expect(changes).toContainText("Change request · Hidden condition");
    // Price it. The change order is a practice copy: no send control.
    await page.getByRole("button", { name: "Set the customer price…" }).click();
    const price = page.getByRole("dialog").filter({ hasText: "Set the customer price" });
    await price.locator("#pg-f-p0").fill("450.00");
    await price.getByRole("button", { name: "Set the price" }).click();
    await expect(page.getByText("Customer price set. Approve it next.", { exact: true })).toBeVisible();
    versionId = ((await requestsOf()).find((r) => r.id === reqs[0]!.id)!.price as { versionId: string }).versionId;
    await expect(changes).toContainText("Old contract $9,250.00 · This change +$450.00 · New contract $9,700.00");
    await expect(changes).toContainText("Change order v");
    // No upload or apply until it is approved.
    await expect(page.getByRole("button", { name: "Upload the signed form…" })).toHaveCount(0);
    await changes.getByRole("button", { name: "Approve…" }).click();
    const ap = page.getByRole("dialog").filter({ hasText: "Approve change order" });
    await ap.locator("#kit-f-until").fill(centralDay(30));
    await ap.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("Change order approved.", { exact: true })).toBeVisible();
    const article = changes.locator(`article:has(#pg-co-h-${versionId})`);
    await expect(article).toContainText("Approved");
    await expect(page.getByRole("button", { name: /Send by/ })).toHaveCount(0);
    // Apply is on (Carson, 2026-12-16; D113.10 lifted). With no signed form on file the card says so and still offers it; a press shows the server's sentences and nothing is applied until they are acknowledged.
    const NOSIGNED = "No signed form is on file for this change order. You can still apply it: you will be asked to acknowledge that none was on file.";
    await expect(article.getByRole("button", { name: "Apply change order…" })).toBeEnabled();
    await expect(article).toContainText(NOSIGNED);
    await expect(article).not.toContainText("Practice copy");
    await expect(article).not.toContainText("Upload the signed form first.");
    await article.getByRole("button", { name: "Apply change order…" }).click();
    const warn = page.getByRole("dialog").filter({ hasText: "Apply change order v" });
    await expect(warn.getByRole("button", { name: "Apply", exact: true })).toBeEnabled();
    await warn.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(warn).toContainText("Rule: a change order is accepted on the customer's returned signed copy. No signed copy of change order v");
    await expect(warn.getByRole("button", { name: "Acknowledge and apply" })).toBeEnabled();
    expect(((await call("GET", `/api/quote-versions/${versionId}`)).body).version.state).not.toBe("accepted");
    await warn.getByRole("button", { name: "Close apply the change order" }).click();
    await expect(warn).toHaveCount(0);
    // The upload: a file and the way it came back are both required.
    await article.getByRole("button", { name: "Upload the signed form…" }).click();
    const up = page.getByRole("dialog").filter({ hasText: "Upload the signed form" });
    await up.getByRole("button", { name: "Record" }).click();
    await expect(up).toContainText("Choose the signed form.");
    await expect(up).toContainText("Choose how it came back.");
    await up.locator("#pg-f-file").setInputFiles({ name: "signed-change-order.pdf", mimeType: "application/pdf", buffer: Buffer.from(`%PDF-1.4\n% synthetic signed change order ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1") });
    await expect(up).toContainText("signed-change-order.pdf");
    await up.getByRole("button", { name: "Signed PDF returned" }).click();
    await up.getByRole("button", { name: "Record" }).click();
    await expect(page.getByText(/^Signed form recorded for change order v\d+\.$/)).toBeVisible();
    const files = ((await call("GET", `/api/projects/${projectId}/change-orders`)).body.changes as Array<{ versionId: string; number: number; returnFiles: unknown[] }>).find((v) => v.versionId === versionId)!;
    expect(files.returnFiles).toHaveLength(1);
    await expect(article).toContainText("Signed form recorded");
    await expect(article).toContainText("Signed PDF returned");
    // With the signed form on file the card's no-form line is gone and Apply is on.
    await expect(article.getByRole("button", { name: "Apply change order…" })).toBeEnabled();
    await expect(article).not.toContainText(NOSIGNED);
    await expect(article).not.toContainText("Practice copy");
    // Apply: with a signed form on file there is nothing to acknowledge, so one press applies it.
    await article.getByRole("button", { name: "Apply change order…" }).click();
    const go = page.getByRole("dialog").filter({ hasText: "Apply change order v" });
    await go.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByText(/^Change order v\d+ applied\.$/)).toBeVisible();
    // The version is accepted, the contract total moved to the new contract, and the change is applied.
    const after = (await call("GET", `/api/quote-versions/${versionId}`)).body;
    expect(after.version.state).toBe("accepted");
    const orders = (await call("GET", `/api/projects/${projectId}/change-orders`)).body as { contractTotal: string; changes: Array<{ state: string }> };
    expect(orders.changes.filter((v) => v.state === "accepted")).toHaveLength(1);
    expect(Number(orders.contractTotal)).toBe(970_000);
    await expect(changes).toContainText(/Contract in force v\d+ · \$9,700\.00/);
    await expect(changes).not.toContainText("No changes to this job have been applied.");
    await expect(page.locator(".pg-tiles")).not.toHaveCount(0);
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    expect(text).not.toMatch(/ridge vent|roof vents|42 ft/);
    expect(designSample().filter((n) => text.includes(n))).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner reads the hidden-condition banner in Español: the recorded, photo-count and PRC-10 sentences are Spanish, with no English from those rows", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 15);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await setLanguage(ctx, "es");
    await page.goto(`/projects/${projectId}/production`);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    const changes = card(page);
    await expect(changes).toContainText("A36b gc registró 3 láminas de tablero blando, A main con 1 foto.");
    await expect(changes).toContainText("Los precios de condiciones ocultas se desconocen (PRC-10), así que esto necesita una orden de cambio.");
    const text = await changes.innerText();
    expect(text).not.toMatch(/\brecorded\b|\bphotos?\b|Hidden-condition prices are unknown|so this needs a change order|\bsheets? of\b|soft decking/i);
    expect(errors).toEqual([]);
  } finally {
    await setLanguage(ctx, "en");
    await ctx.close();
  }
});

test("the General contractor reads the applied change and its tiles, and no amount", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 12);
  try {
    await page.goto(`/projects/${projectId}/production`);
    await expect(card(page)).not.toContainText("No changes to this job have been applied.");
    await expect(page.locator(".pg-tiles")).not.toHaveCount(0);
    await expect(card(page)).toContainText("Scope change. No amounts are shown here.");
    expect(await card(page).innerText()).not.toContain("$");
  } finally {
    await ctx.close();
  }
});

test("the Project manager and Sales read the hidden condition and are offered no start and no price", async ({ browser }) => {
  for (const [who, n] of [[pm, 13], [sales, 14]] as const) {
    const { ctx, page } = await signedIn(browser, who, n);
    try {
      await page.goto(`/projects/${projectId}/production`);
      await expect(page.getByText("A36b gc recorded 3 sheets of soft decking, A main with 1 photo. Hidden-condition prices are unknown (PRC-10), so this needs a change order.").first()).toBeVisible();
      for (const name of ["Start the change order", "Add what the crew found…", "Upload the signed form…", "Apply change order…"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
      expect(await card(page).innerText()).not.toContain("$");
    } finally {
      await ctx.close();
    }
  }
});
