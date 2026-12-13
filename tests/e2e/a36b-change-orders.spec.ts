import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A36b PR 3: the Change orders card of /projects/:id/production on a seeded executed agreement. As the General contractor he submits a change request (scope, a quantity with its unit, a
// cost) and sees no amount, before or after it is priced. As the Owner the request reads "unknown", is priced line by line, approved on the Approve sheet (the changed-price list, and a
// typed valid-until date when the company's price-hold days are not set) and a second one is returned with a reason. The General contractor takes back his own open request; the Owner
// returns a priced version. The Project manager and Sales read the scope and are offered no control. A change order is a practice copy: no send button. Synthetic data only.
// Needs DATABASE_URL and BETTER_AUTH_SECRET (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a36b-change-orders");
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
let approvedVersionId = "";
let db: pg.Pool;
let projectId = "";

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
  return login;
};

const requestsOf = async () => (await call("GET", `/api/projects/${projectId}/change-requests`)).body.changeRequests as Array<{ id: string; status: string; price: unknown; reason: string; lines: unknown[]; kind: string }>;
const submitAsGc = async (reason: string) => {
  const r = await callAs(gcApi, "POST", `/api/projects/${projectId}/change-requests`, { idempotencyKey: randomUUID(), kind: "scope", reason, midInstall: false, lines: [{ text: "Replace decking", quantity: 3, unit: "sheets", costCents: "9000" }] });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.changeRequest as { id: string };
};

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
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await gcApi?.dispose();
  await anon?.dispose();
  await db?.end();
});

const card = (page: import("@playwright/test").Page) => page.locator('[data-s="changes"]');

test("the General contractor submits a change request with scope, a quantity with its unit and a cost, and sees no amount", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 10);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/production`);
    const changes = card(page);
    await expect(changes).toContainText("No change request or change order on this job yet.");
    // Practice copy: the design's own text and the two lines counsel has not answered.
    await expect(changes).toContainText("Practice copy. This is not a change order and binds no one.");
    await expect(changes).toContainText("Right to cancel a change order signed at the home: unknown, set by counsel.");
    await page.getByRole("button", { name: "Prepare a change order…" }).click();
    const dlg = page.getByRole("dialog").filter({ hasText: "Prepare a change order" });
    // The sheet holds scope, quantities and costs, and offers no price field.
    await expect(dlg.getByText("Amount", { exact: true })).toHaveCount(0);
    await expect(dlg.getByRole("button", { name: "Scope", exact: true })).toBeVisible();
    await expect(dlg.getByRole("button", { name: "Hidden condition" })).toHaveCount(0);
    await dlg.getByRole("button", { name: "Send for pricing and approval" }).click();
    await expect(dlg).toContainText("Choose the kind.");
    await expect(dlg).toContainText("Say why the job changes.");
    await expect(dlg).toContainText("Enter at least one change line.");
    await dlg.getByRole("button", { name: "Scope", exact: true }).click();
    await dlg.locator("#pg-f-reason").fill("The customer wants a skylight flashed.");
    await dlg.getByRole("button", { name: "No", exact: true }).click();
    await dlg.locator("#pg-f-l0t").fill("Flash the skylight");
    // A bare number has no unit, and the server needs the unit with the quantity.
    await dlg.locator("#pg-f-l0q").fill("42");
    await dlg.getByRole("button", { name: "Send for pricing and approval" }).click();
    await expect(dlg).toContainText("Line 1: enter the quantity with its unit, like 42 ft.");
    await dlg.locator("#pg-f-l0q").fill("42 ft");
    await dlg.locator("#pg-f-l0c").fill("120.00");
    await dlg.getByRole("button", { name: "Add a line" }).click();
    await dlg.locator("#pg-f-l1t").fill("Extra underlayment");
    await dlg.getByRole("button", { name: "Send for pricing and approval" }).click();
    await expect(page.getByText("Change request sent for pricing and approval.", { exact: true })).toBeVisible();

    const list = await requestsOf();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ status: "open", price: "unknown", kind: "scope" });
    expect(list[0]!.lines).toEqual([{ text: "Flash the skylight", quantity: 42, unit: "ft", costCents: "12000" }, { text: "Extra underlayment", quantity: null, unit: null, costCents: null }]);
    await expect(changes).toContainText("Change request · Scope");
    await expect(changes).toContainText("Scope change. No amounts are shown here.");
    await expect(changes).toContainText("Flash the skylight · estimated quantity 42 ft");
    await expect(changes).toContainText("Extra underlayment · quantity unknown");
    // No amount on the card, and no control but taking his own request back.
    expect(await changes.innerText()).not.toContain("$");
    await expect(page.getByRole("button", { name: "Set the customer price…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Withdraw request…" })).toBeVisible();
    // The amounts are the Owner's: the General contractor's own read of them is refused.
    expect((await callAs(gcApi, "GET", `/api/projects/${projectId}/change-orders`)).status).toBe(403);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner reads the request as unknown, prices it, sees the changed-price list and approves it", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 11);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/production`);
    const changes = card(page);
    await expect(changes).toContainText("Contract in force v1 · $9,250.00");
    await expect(changes).toContainText("Customer price: unknown. It is set before the change order is approved.");
    await expect(changes).toContainText("Flash the skylight · estimated quantity 42 ft · estimated cost $120.00 · price unknown");
    await expect(changes).toContainText("Extra underlayment · quantity unknown · estimated cost not entered · price unknown");
    expect(await changes.innerText()).not.toContain("$0.00");
    // The Owner prices it, line by line, as a signed amount; a missing one is refused.
    await page.getByRole("button", { name: "Set the customer price…" }).click();
    const price = page.getByRole("dialog").filter({ hasText: "Set the customer price" });
    await price.locator("#pg-f-p0").fill("900.00");
    await price.getByRole("button", { name: "Set the price" }).click();
    await expect(price).toContainText("Line 2: enter the customer price, like 450.00 or -180.00.");
    await price.locator("#pg-f-p1").fill("300.00");
    await price.getByRole("button", { name: "Set the price" }).click();
    await expect(page.getByText("Customer price set. Approve it next.", { exact: true })).toBeVisible();
    await expect(changes).toContainText("Old contract $9,250.00 · This change +$1,200.00 · New contract $10,450.00");
    await expect(changes).toContainText("Priced, waiting for approval");
    await expect(changes).toContainText("Flash the skylight · estimated quantity 42 ft · estimated cost $120.00 · +$900.00");
    const reqs = await requestsOf();
    expect(reqs[0]).toMatchObject({ status: "priced" });
    const versionId = (reqs[0]!.price as { versionId: string }).versionId;

    // The Approve sheet: what the server lists as changed from the default, or the sentence when nothing is.
    const listed = (await call("GET", `/api/quote-versions/${versionId}/changed-prices`)).body as { changedPrices: Array<{ id: string; what: string }>; everyPriceIsADefault: boolean };
    const detail = (await call("GET", `/api/quote-versions/${versionId}`)).body;
    const holdUnset = detail.version.validUntil.known === false && detail.version.validUntil.reason === "unset (CLK-10)";
    await changes.getByRole("button", { name: "Approve…" }).click();
    const ap = page.getByRole("dialog").filter({ hasText: "Approve change order" });
    await expect(ap).toContainText("This change");
    await expect(ap).toContainText("+$1,200.00");
    await expect(ap).toContainText("$10,450.00");
    // A typed final price is a changed price (PRC-11: it is not calculated from the rates), so the list is not empty here; the sentence for an empty list is the unit test's.
    expect(listed.everyPriceIsADefault).toBe(false);
    expect(listed.changedPrices.map((c) => c.id)).toEqual(["PRC-11"]);
    await expect(ap).toContainText("Typed final price (PRC-11): no default (calculated from the rates), used $10,450.00, changed from the default by A36b Owner,");
    await expect(ap).not.toContainText("Every price on this version is a default.");
    // Español: the card rows and the changed-price row are whole sentences, so none keeps an English word (the server's own reason for "no default" is its text, as it sends it).
    const setLanguage = async (language: "es" | "en") => expect((await ctx.request.put("/api/me/language", { data: { language }, headers: { origin: baseURL } })).ok()).toBe(true);
    await setLanguage("es");
    await page.goto(`/projects/${projectId}/production`);
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(changes).toContainText("Flash the skylight · cantidad estimada 42 pies · costo estimado $120.00 · +$900.00");
    await expect(changes).toContainText("Extra underlayment · cantidad desconocida · costo estimado sin dato · +$300.00");
    await changes.getByRole("button", { name: "Aprobar…" }).click();
    const apEs = page.getByRole("dialog").filter({ hasText: "Precios cambiados del predeterminado" });
    await expect(apEs).toContainText("Precio final escrito (PRC-11): sin predeterminado (calculated from the rates), usado $10,450.00, cambiado respecto al predeterminado por A36b Owner,");
    expect(await apEs.innerText()).not.toMatch(/\b(quantity|cost|used|changed from)\b/);
    expect(await changes.innerText()).not.toMatch(/\b(quantity|cost)\b/);
    await setLanguage("en");
    await page.goto(`/projects/${projectId}/production`);
    await changes.getByRole("button", { name: "Approve…" }).click();
    // The seeded company's price-hold days (CLK-10) are not set on the frozen settings, so the date is required.
    expect(holdUnset).toBe(true);
    await expect(ap).toContainText("Required, because the price-hold days are not set (CLK-10).");
    await ap.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(ap).toContainText("Enter the date this price is valid until.");
    await ap.locator("#kit-f-until").fill(centralDay(30));
    await ap.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(page.getByText("Change order approved.", { exact: true })).toBeVisible();
    const after = (await call("GET", `/api/quote-versions/${versionId}`)).body;
    expect(after.version.state).toBe("approved");
    expect(after.version.validUntil).toEqual({ known: true, value: centralDay(30) });
    approvedVersionId = versionId;
    await expect(changes).toContainText("Approved");
    // A practice copy: nothing is sent, and no send control is drawn.
    await expect(changes).toContainText("Not sent to the customer: Send by email and Send by text are not offered on a practice copy.");
    await expect(page.getByRole("button", { name: /Send by/ })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Approve…" })).toHaveCount(0);
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    expect(designSample().filter((n) => text.includes(n))).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the General contractor's card after pricing and approval reads the scope and the state, and no amount", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 12);
  try {
    await page.goto(`/projects/${projectId}/production`);
    const changes = card(page);
    await expect(changes).toContainText("Change request · Scope");
    await expect(changes).toContainText("Approved");
    await expect(changes).toContainText("Scope change. No amounts are shown here.");
    expect(await changes.innerText()).not.toContain("$");
    expect(JSON.stringify((await callAs(gcApi, "GET", `/api/projects/${projectId}/change-requests`)).body)).not.toMatch(/\b(1200|10450|120000|1045000)\b/);
  } finally {
    await ctx.close();
  }
});

test("the Owner returns a request with a reason, the General contractor takes his own back, and the Owner returns a priced version", async ({ browser }) => {
  const second = await submitAsGc("Synthetic: the second request.");
  const third = await submitAsGc("Synthetic: the third request.");
  const owner1 = await signedIn(browser, owner, 13);
  try {
    await owner1.page.goto(`/projects/${projectId}/production`);
    const changes = card(owner1.page);
    const head = (id: string) => changes.locator(`article:has(#pg-co-h-${id})`);
    // Return the second: the reason is required.
    await head(second.id).getByRole("button", { name: /^Return it to/ }).click();
    const ret = owner1.page.getByRole("dialog").filter({ hasText: "Return the change request" });
    await ret.getByRole("button", { name: "Return", exact: true }).click();
    await expect(ret).toContainText("Enter the reason.");
    await ret.locator("#pg-f-reason").fill("Add the quantity of sheets.");
    await ret.getByRole("button", { name: "Return", exact: true }).click();
    await expect(owner1.page.getByText("Request returned.", { exact: true })).toBeVisible();
    await expect(head(second.id)).toContainText("Returned to A36b gc: Add the quantity of sheets.");
    expect((await requestsOf()).find((r) => r.id === second.id)).toMatchObject({ status: "returned" });
    await expect(head(second.id).getByRole("button", { name: /^Return it to/ })).toHaveCount(0);
  } finally {
    await owner1.ctx.close();
  }
  const gcSide = await signedIn(browser, gc, 14);
  try {
    await gcSide.page.goto(`/projects/${projectId}/production`);
    const mine = card(gcSide.page).locator(`article:has(#pg-co-h-${third.id})`);
    await mine.getByRole("button", { name: "Withdraw request…" }).click();
    await expect(gcSide.page.getByText("Request withdrawn.", { exact: true })).toBeVisible();
    expect((await requestsOf()).find((r) => r.id === third.id)).toMatchObject({ status: "withdrawn" });
    await expect(mine).toContainText("Withdrawn");
    await expect(mine.getByRole("button", { name: "Withdraw request…" })).toHaveCount(0);
  } finally {
    await gcSide.ctx.close();
  }
  // A fourth request is priced and its version returned on the Owner's page.
  const fourth = await submitAsGc("Synthetic: the fourth request.");
  const owner2 = await signedIn(browser, owner, 15);
  try {
    await owner2.page.goto(`/projects/${projectId}/production`);
    const changes = card(owner2.page);
    await changes.locator(`article:has(#pg-co-h-${fourth.id})`).getByRole("button", { name: "Set the customer price…" }).click();
    const price = owner2.page.getByRole("dialog").filter({ hasText: "Set the customer price" });
    await price.locator("#pg-f-p0").fill("-180.00");
    await price.getByRole("button", { name: "Set the price" }).click();
    await expect(owner2.page.getByText("Customer price set. Approve it next.", { exact: true })).toBeVisible();
    const priced = (await requestsOf()).find((r) => r.id === fourth.id)!;
    const versionId = (priced.price as { versionId: string }).versionId;
    await changes.locator(`article:has(#pg-co-h-${versionId})`).getByRole("button", { name: /^Return change order v\d+…$/ }).click();
    const ret = owner2.page.getByRole("dialog").filter({ hasText: "back" });
    await ret.locator("#pg-f-reason").fill("Credit is too large.");
    await ret.getByRole("button", { name: "Return", exact: true }).click();
    await expect(owner2.page.getByText("Change order returned.", { exact: true })).toBeVisible();
    expect((await call("GET", `/api/quote-versions/${versionId}`)).body.version.state).toBe("returned");
    await expect(changes.locator(`article:has(#pg-co-h-${versionId})`)).toContainText("Returned");
    // The first change order was approved, but each prepare supersedes the one before it: it can no longer be approved, and no send line is drawn on it.
    expect((await call("GET", `/api/quote-versions/${approvedVersionId}`)).body.version.superseded).toBe(true);
    const old = changes.locator(`article:has(#pg-co-h-${approvedVersionId})`);
    await expect(old).toContainText("Superseded by change order v");
    await expect(old).not.toContainText("Not sent to the customer");
    await expect(old.getByRole("button")).toHaveCount(0);
  } finally {
    await owner2.ctx.close();
  }
});

test("the Project manager and Sales read the scope and are offered no control and no amount", async ({ browser }) => {
  for (const [who, n] of [[pm, 16], [sales, 17]] as const) {
    const { ctx, page } = await signedIn(browser, who, n);
    try {
      await page.goto(`/projects/${projectId}/production`);
      const changes = card(page);
      await expect(changes).toContainText("Change request · Scope");
      await expect(changes).toContainText("Scope change. No amounts are shown here.");
      await expect(changes).toContainText("The General contractor, the Owner or an Admin starts a change order. You read it here.");
      await expect(page.getByRole("button", { name: "Prepare a change order…" })).toHaveCount(0);
      for (const name of ["Set the customer price…", "Approve…", "Withdraw request…"]) await expect(page.getByRole("button", { name })).toHaveCount(0);
      await expect(changes.getByRole("button", { name: /^Return/ })).toHaveCount(0);
      expect(await changes.innerText()).not.toContain("$");
    } finally {
      await ctx.close();
    }
  }
});
