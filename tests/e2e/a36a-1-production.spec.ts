import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A36a-1: /projects/:id/production on a seeded executed job. As the Owner the page draws the job's own readiness, schedule, work order and work days with no design sample, the sign-off is
// held until every line is known, then signs; the install date moves with a reason (P-76) and a work order is published (PG-80). As the General contractor of a one-GC company he moves a
// date, publishes a work order and proposes a work day (PG-WD); the Owner then sees the proposal. With two General contractors the one not assigned to the job gets no write control and the
// work days card reads "not read". The Project manager and Sales write nothing. The Owner follows the link to Payments (A36a-1c) and accepts the proposed day there, and returns a second one with a reason.
// Synthetic data only. Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a36a-1-production");
const stamp = Date.now();

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let gc: Login;
let sales: Login;
let ownerApi: APIRequestContext;
let ownerUserId = "";
let db: pg.Pool;
let projectId = "";
let agreementId = "";
let companyId = "";

async function call(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}
async function ok(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}
const centralDay = (days = 0): string => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(Date.now() + days * 86_400_000)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};

/** What the design's registry samples: every customer name and job number, and every dollar figure its text holds. */
function designSample(): { names: string[]; money: string[] } {
  const text = readFileSync(new URL("../../fixtures/canvas/registry.ts", import.meta.url), "utf8");
  const at = text.indexOf("const CUSTOMERS = [");
  const block = text.slice(at, text.indexOf("];", at));
  const names = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobIds = (text.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  return { names: [...new Set(["Lindgren", "Kestrel", "Larkspur", ...names, ...jobIds])], money: [...new Set(text.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? [])] };
}

/** A Project with one synthetic owner contact, a measured roof and an approved typed price. */
async function approvedProject() {
  const n = (stamp % 1000) * 10 + 300;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: "2026-12-20",
    contact: { name: "Materials Example", phone: "605-555-0372", consentText: true, email: `materials.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Pallet Ave`, city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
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

/** An executed agreement (signed paper, oral notice, synthetic valid-until day), then both windows put in the past and the hold released by the Owner's override. */
async function executedAgreement(): Promise<{ projectId: string; agreementId: string }> {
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
  const ran = await ok("POST", `/api/agreements/${agreement.id}/execute`, { idempotencyKey: randomUUID(), revision: noticed.agreement.revision, executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }] }, 200);
  void ran;
  // Both cancellation windows are in the past: the whole signing is moved 30 days back (test database only), then the Owner releases the hold by override.
  const shift = "make_interval(days => 30)";
  await inTestDb(`update agreement set approved_at = approved_at - ${shift}, executed_at = executed_at - ${shift}, oral_notice_at = oral_notice_at - ${shift}, oral_notice_recorded_at = oral_notice_recorded_at - ${shift} where id = $1`, [agreement.id]);
  await inTestDb(`update agreement_signature set signed_at_stated = signed_at_stated - ${shift}, notice_acknowledged_at = notice_acknowledged_at - ${shift}, recorded_at = recorded_at - ${shift} where agreement_id = $1`, [agreement.id]);
  await inTestDb("update deadline_clock set starts_at = starts_at - make_interval(days => 30), due_at = due_at - make_interval(days => 30), start_local_day = start_local_day - 30, due_local_day = due_local_day - 30 where agreement_id = $1", [agreement.id]);
  const page = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  await ok("POST", `/api/agreements/${agreement.id}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended; mail grace is not set" } }, 200);
  return { projectId: id, agreementId: agreement.id };
}


async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

let pm: Login;
let crew: Login;
let anon: APIRequestContext;
let crewMemberId = "";
let crewUserId = "";
let gcMembershipId = "";

const invite = async (role: "general_contractor" | "estimator" | "project_manager" | "crew", tag: string = role): Promise<{ login: Login; membershipId: string; userId: string }> => {
  const login = { email: `a36a1-${tag}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
  const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A36a1 ${tag}`, role } });
  expect(res.status()).toBe(201);
  const invited = await res.json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
  return { login, membershipId: invited.member.id as string, userId: invited.member.user_id ?? invited.member.userId };
};

const readinessOf = async () => (await call("GET", `/api/projects/${projectId}/readiness`)).body;
const START = () => centralDay(14);
const MOVED = () => centralDay(21);

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a36a1-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A36a1 Roofing", "--email", owner.email, "--name", "A36a1 Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  companyId = company.id as string;
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  const g = await invite("general_contractor", "gc");
  gc = g.login;
  gcMembershipId = g.membershipId;
  sales = (await invite("estimator")).login;
  pm = (await invite("project_manager")).login;
  const c = await invite("crew");
  crew = c.login;
  crewUserId = c.userId;
  ({ projectId, agreementId } = await executedAgreement());
  await ok("POST", `/api/projects/${projectId}/gc-assignment`, { membershipId: gcMembershipId }, 201);
  void companyId;

  // Agreement lines: the deposit is paid; the permit is "no permit needed"; the hold is released (executedAgreement).
  await ok("POST", `/api/agreements/${agreementId}/payment-schedules`, { idempotencyKey: randomUUID(), deposit: "3000.00", progress: "3000.00", final: "3250.00", dueUpon: { deposit: "At signing", progress: "At material delivery", final: "At completion" } });
  await ok("POST", `/api/agreements/${agreementId}/payments`, { idempotencyKey: randomUUID(), kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: centralDay(), tender: "Check 1042" });
  await ok("POST", `/api/projects/${projectId}/permits`, { idempotencyKey: randomUUID(), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });

  // Materials: the recorded constants leave the waste factor unset, so every line's quantity is unknown. Each gets a synthetic quantity in the test database only, then is bought and delivered.
  const order = (await ok("GET", `/api/projects/${projectId}/materials`, undefined, 200)).orders[0] as { id: string };
  await inTestDb("update material_order_line set ordered_units = 12, quantity_unknown_reason = null where order_id = $1 and ordered_units is null", [order.id]);
  const lines = (await ok("GET", `/api/projects/${projectId}/materials`, undefined, 200)).orders[0].lines as Array<{ id: string; ordered: string | null }>;
  for (const l of lines) {
    if (l.ordered === null || BigInt(l.ordered) <= 0n) continue;
    for (const kind of ["purchase", "delivered"]) await ok("POST", `/api/material-order-lines/${l.id}/events`, { idempotencyKey: randomUUID(), kind, units: l.ordered, occurredOn: centralDay() });
  }

  // Crew: a crew record linked to the Crew login, with an insurance certificate, assigned to the job and to the install entry (tentative).
  const rec = await ok("POST", "/api/crew-members", { idempotencyKey: randomUUID(), displayName: "Synthetic Crew One", trades: ["shingle"], userId: crewUserId, form1099: false });
  crewMemberId = rec.crewMember.id as string;
  const bytes = Buffer.from(`%PDF-1.4\n% synthetic ins ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
  const up = await ownerApi.fetch(`/api/crew-members/${crewMemberId}/documents`, { method: "POST", data: bytes, headers: { "content-type": "application/pdf", "x-rooftec-idempotency-key": randomUUID(), "x-rooftec-kind": "insurance_certificate", "x-rooftec-expires-on": "2099-12-31" } });
  expect(up.status(), `insurance ${await up.text()}`).toBe(201);
  await ok("POST", `/api/projects/${projectId}/crew`, { userId: crewUserId });
  await ok("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: randomUUID(), kind: "install", expectedHeadEntryId: null, startsOn: START(), endsOn: centralDay(15), status: "tentative", crewMemberId });
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await anon?.dispose();
  await db?.end();
});

const SAMPLE_SENTENCES = ["As of 10:12", "Carson changed this", "Sat Nov 21", "Mon Dec 14", "Lee Novak", "(605) 555-0132", "3310 S Juniper", "Carson generates", "Jaran"];
const WRITES = ["Publish work order…", "Reschedule…", "Propose a work day…", "Withdraw the proposal"];

test("the Owner's Production page draws the job's own readiness, schedule and work days with no design sample, and holds the sign-off while lines are not ready", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/production`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Pallet Ave");
    await expect(page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Production", exact: true })).toHaveAttribute("aria-current", "page");
    const main = page.locator("#sv-main");
    await expect(main).toContainText("Install dates:");
    await expect(main).toContainText("Install crew: Synthetic Crew One");
    await expect(main).toContainText("No work order published yet.");
    // The pre-start line is the server's own for the Owner: the amount.
    await expect(main).toContainText("deposit paid · $3,000.00 of $3,000.00");
    // Not ready, but every open line is one the server warns about (no work order, a tentative date, no site review): the sign button is drawn
    // and enabled with the server's count. Pressing Sign off shows the warnings, nothing is signed until Acknowledge, and then it is (Gates 3).
    const sign = page.locator("#pg-sign-b");
    await expect(sign).toBeVisible();
    await expect(sign).toBeEnabled();
    await expect(page.locator("#pg-sign-why")).toContainText("not ready");
    const rd0 = await readinessOf();
    expect(rd0.allowed.ok).toBe(false);
    expect(rd0.allowed.blockers.map((x: { code: string }) => x.code).sort()).toEqual(["schedule_tentative", "site_review_missing", "work_order_missing"]);
    await sign.click();
    await page.getByRole("dialog").filter({ hasText: "Sign off: ready to start" }).getByRole("button", { name: "Sign off", exact: true }).click();
    await expect(page.getByText("Readiness signed off.", { exact: true })).toHaveCount(0);
    expect((await readinessOf()).signoffs).toHaveLength(0);
    // Each warning has its own Acknowledge; the request goes again with all that were pressed, and the last press lets it through.
    const warned = page.getByRole("dialog", { name: "Acknowledge" });
    for (let i = 0; i < 4; i++) await warned.getByRole("button", { name: "Acknowledge", exact: true }).first().click();
    await expect.poll(async () => (await readinessOf()).signoffs.length).toBe(1);
    const text = (await main.innerText()).replace(/\s+/g, " ");
    const sample = designSample();
    expect(sample.names.filter((n) => text.includes(n))).toEqual([]);
    expect(sample.money.filter((m) => m !== "$0" && !["$3,000.00"].includes(m) && text.includes(m))).toEqual([]);
    for (const s of SAMPLE_SENTENCES) expect(text, s).not.toContain(s);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner moves the install date with a reason and publishes a work order", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(`/projects/${projectId}/production`);
    await page.getByRole("button", { name: "Reschedule…" }).click();
    const move = page.getByRole("dialog").filter({ hasText: "Reschedule the install" });
    await move.locator("#kit-f-date").fill(MOVED());
    // A reason is required.
    await move.getByRole("button", { name: "Move the date" }).click();
    // Gates 3: no reason is the server's warning with an Acknowledge, not the sheet's refusal; nothing moved.
    await expect(page.getByText("A move of the dates or crew, a cancellation, or the return of a cancelled entry names its reason, and none is given.")).toBeVisible();
    await expect(page.getByRole("dialog", { name: "Acknowledge" }).getByRole("button", { name: "Acknowledge", exact: true })).toBeVisible();
    expect((await readinessOf()).schedule.install).toMatchObject({ startsOn: START(), status: "tentative" });
    await move.getByRole("button", { name: "Weather" }).click();
    await move.getByRole("button", { name: "Move the date" }).click();
    await expect(page.getByText("Install moved. A move clears the confirmation, the site review and the schedule line.", { exact: true })).toBeVisible();
    expect((await readinessOf()).schedule.install).toMatchObject({ startsOn: MOVED(), status: "tentative", rescheduleReason: "weather" });
    await expect(page.locator("#sv-main")).toContainText("Moved because of the weather");

    await page.getByRole("button", { name: "Publish work order…" }).click();
    const wo = page.getByRole("dialog").filter({ hasText: "Publish work order" });
    await wo.locator("#pg-f-notes").fill("Tarp the porch before tear-off.");
    await wo.getByRole("button", { name: "Publish work order v1" }).click();
    await expect(page.getByText("Work order published. The crew member answers again.", { exact: true })).toBeVisible();
    const list = (await call("GET", `/api/projects/${projectId}/work-orders`)).body;
    expect(list.workOrders).toHaveLength(1);
    await expect(page.locator("#sv-main")).toContainText("Work order v1");
    await expect(page.locator("#sv-main")).toContainText("has not answered work order v1 yet");
  } finally {
    await ctx.close();
  }
});

test("once every line is known the Owner signs readiness", async ({ browser }) => {
  // The crew member answers the work order, the install date is confirmed with how, and the site review is recorded (the routes the Materials, Closeout and crew screens use).
  const crewApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(8) } });
  try {
    expect((await crewApi.post("/api/auth/sign-in/email", { data: crew })).ok()).toBe(true);
    const wos = (await call("GET", `/api/projects/${projectId}/work-orders`)).body;
    const acc = await crewApi.post(`/api/work-orders/${wos.headId}/decisions`, { data: { idempotencyKey: randomUUID(), decision: "accepted", typedName: "Synthetic Crew One" } });
    expect(acc.status(), await acc.text()).toBe(201);
  } finally {
    await crewApi.dispose();
  }
  const head = (await readinessOf()).schedule.install as { id: string; startsOn: string; endsOn: string };
  const confirmed = await ok("POST", `/api/projects/${projectId}/schedule-entries`, { idempotencyKey: randomUUID(), kind: "install", expectedHeadEntryId: head.id, startsOn: head.startsOn, endsOn: head.endsOn, status: "confirmed", confirmationNote: "Customer confirmed by phone", crewMemberId });
  await ok("POST", `/api/projects/${projectId}/site-reviews`, { idempotencyKey: randomUUID(), scheduleEntryId: confirmed.entry.id, weatherOk: true, siteOk: true });
  const rd = await readinessOf();
  expect(rd.facts.filter((f: { status: string }) => f.status !== "ready").map((f: { line: string; code: string }) => `${f.line}:${f.code}`), JSON.stringify(rd.allowed)).toEqual([]);

  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    await page.goto(`/projects/${projectId}/production`);
    const sign = page.locator("#pg-sign-b");
    await expect(sign).toBeEnabled();
    await expect(page.locator("#sv-main")).toContainText("All 8 lines are Ready");
    await sign.click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Sign off: ready to start" });
    await sheet.getByRole("button", { name: "Sign off", exact: true }).click();
    await expect(page.getByText("Readiness signed off.", { exact: true })).toBeVisible();
    // the first test signed off with acknowledged lines; this is the second
    expect((await readinessOf()).signoffs).toHaveLength(2);
    await expect(page.locator("#sv-main")).toContainText("Ready to start. Signed by");
    await expect(page.locator("#pg-sign-b")).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("the General contractor (one in the company) moves a date with a reason, publishes a work order and proposes a work day", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 6);
  try {
    await page.goto(`/projects/${projectId}/production`);
    await page.getByRole("button", { name: "Reschedule…" }).click();
    const move = page.getByRole("dialog").filter({ hasText: "Reschedule the install" });
    await move.locator("#kit-f-date").fill(centralDay(28));
    await move.getByRole("button", { name: "Customer" }).click();
    await move.getByRole("button", { name: "Move the date" }).click();
    await expect(page.getByText("Install moved. A move clears the confirmation, the site review and the schedule line.", { exact: true })).toBeVisible();
    expect((await readinessOf()).schedule.install).toMatchObject({ startsOn: centralDay(28), status: "tentative", rescheduleReason: "customer" });

    await page.getByRole("button", { name: "Publish work order…" }).click();
    const wo = page.getByRole("dialog").filter({ hasText: "Publish work order" });
    await wo.getByRole("button", { name: "Publish work order v2" }).click();
    await expect(page.getByText("Work order published. The crew member answers again.", { exact: true })).toBeVisible();
    expect((await call("GET", `/api/projects/${projectId}/work-orders`)).body.workOrders).toHaveLength(2);

    await page.getByRole("button", { name: "Propose a work day…" }).click();
    const wd = page.getByRole("dialog").filter({ hasText: "Propose a work day" });
    await wd.locator("#pg-f-day").fill(centralDay());
    await wd.locator("#pg-f-note").fill("Weather pushed the tear-off.");
    await wd.getByRole("button", { name: "Propose", exact: true }).click();
    await expect(page.getByText("Work day proposed. It counts once the Owner accepts it.", { exact: true })).toBeVisible();
    await expect(page.locator("#sv-main")).toContainText("Counts once the Owner accepts it.");
    await expect(page.getByRole("button", { name: "Withdraw the proposal" })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("the Owner sees the General contractor's proposed work day, follows the link to Payments and accepts it; the proposal goes and the lien deadline counts the day", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 7);
  try {
    await page.goto(`/projects/${projectId}/production`);
    const main = page.locator("#sv-main");
    await expect(main).toContainText("Counts once the Owner accepts it.");
    await expect(main).toContainText("Weather pushed the tear-off.");
    // The page offers the Owner no accept control of its own, and the General contractor's propose control is not his.
    await expect(page.getByRole("button", { name: "Propose a work day…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Accept/ })).toHaveCount(0);
    await expect(main).not.toContainText("Accepting a proposed day is not on these pages yet.");
    // The sign-off asks again: the date moved and the work order is new.
    await expect(main).toContainText("Changed since sign-off");
    await page.getByRole("link", { name: "Accept or return on Payments" }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/payments$`));
    const lien = page.locator('[data-s="lien"]');
    await expect(lien).toContainText("Proposed by the General contractor on");
    await expect(lien).toContainText("Weather pushed the tear-off.");
    await expect(lien).toContainText("A proposed day does not move the lien deadline until the Owner or an Admin accepts it.");
    expect((await call("GET", `/api/projects/${projectId}/payments`)).body.lien.workDays).toHaveLength(0);
    await lien.getByRole("button", { name: "Accept", exact: true }).click();
    await expect(page.getByText("Work day accepted.", { exact: true })).toBeVisible();
    await expect(lien).not.toContainText("Proposed by the General contractor on");
    await expect(lien.getByRole("button", { name: "Accept", exact: true })).toHaveCount(0);
    await expect(lien).toContainText("Weather pushed the tear-off.");
    // The lien rule's own setting is unset in this company, so the deadline itself stays "unknown"; the accepted day is the last day of work.
    const after = (await call("GET", `/api/projects/${projectId}/payments`)).body.lien;
    expect(after.workDays).toHaveLength(1);
    expect(after.workDays[0].day).toBe(centralDay());
    expect(after.lastWorkDay.known).toBe(true);
    const list = (await call("GET", `/api/projects/${projectId}/work-day-proposals`)).body.proposals as Array<{ status: string }>;
    expect(list.map((x) => x.status)).toEqual(["accepted"]);
  } finally {
    await ctx.close();
  }
});

test("the Owner returns a second proposed day with a reason: the dialog holds without one, the day does not count, and the General contractor's proposal line says why", async ({ browser }) => {
  const g = await signedIn(browser, gc, 13);
  try {
    const sent = await g.ctx.request.post(`/api/projects/${projectId}/work-day-proposals`, { data: { idempotencyKey: randomUUID(), day: centralDay(-1), note: "Second day, rain." }, headers: { origin: baseURL } });
    expect(sent.status(), await sent.text()).toBe(201);
  } finally {
    await g.ctx.close();
  }
  const { ctx, page } = await signedIn(browser, owner, 14);
  try {
    await page.goto(`/projects/${projectId}/payments`);
    const lien = page.locator('[data-s="lien"]');
    await expect(lien).toContainText("Second day, rain.");
    await lien.getByRole("button", { name: "Return…" }).click();
    const dlg = page.getByRole("dialog").filter({ hasText: "Return the proposed day" });
    await expect(dlg).toContainText("Why it goes back to the General contractor");
    await dlg.getByRole("button", { name: "Return", exact: true }).click();
    await expect(dlg).toContainText("Enter the reason.");
    expect((await call("GET", `/api/projects/${projectId}/work-day-proposals`)).body.proposals[0].status).toBe("open");
    await dlg.locator("#kit-f-text").fill("That was a rain day, not a work day.");
    await dlg.getByRole("button", { name: "Return", exact: true }).click();
    await expect(page.getByText("Work day returned.", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog").filter({ hasText: "Return the proposed day" })).toHaveCount(0);
    await expect(lien).not.toContainText("Second day, rain.");
    const body = (await call("GET", `/api/projects/${projectId}/work-day-proposals`)).body.proposals as Array<{ status: string; reason: string | null }>;
    expect(body[0]).toMatchObject({ status: "returned", reason: "That was a rain day, not a work day." });
    expect((await call("GET", `/api/projects/${projectId}/payments`)).body.lien.workDays).toHaveLength(1);
    await page.goto(`/projects/${projectId}/production`);
    await expect(page.locator("#sv-main")).toContainText("The Owner returned the proposed day");
    await expect(page.locator("#sv-main")).toContainText("That was a rain day, not a work day.");
  } finally {
    await ctx.close();
  }
});

test("with two General contractors the one not assigned to the job gets no write control and the work days card reads not read", async ({ browser }) => {
  const g2 = await invite("general_contractor", "gc2");
  const { ctx, page } = await signedIn(browser, g2.login, 9);
  try {
    await page.goto(`/projects/${projectId}/production`);
    const main = page.locator("#sv-main");
    await expect(main).toContainText("Install dates:");
    await expect(main).toContainText("Not read for your role: the work days.");
    for (const name of WRITES) await expect(page.getByRole("button", { name }), name).toHaveCount(0);
    await expect(page.locator("#pg-sign-b")).toHaveCount(0);
    // The server refuses what the page does not offer.
    const res = await ctx.request.post(`/api/projects/${projectId}/work-orders`, { data: { idempotencyKey: randomUUID(), expectedHeadWorkOrderId: null, notes: [] }, headers: { origin: baseURL } });
    expect(res.status()).toBe(403);
  } finally {
    await ctx.close();
  }
  // The assigned one keeps his controls.
  const mine = await signedIn(browser, gc, 10);
  try {
    await mine.page.goto(`/projects/${projectId}/production`);
    await expect(mine.page.getByRole("button", { name: "Publish work order…" })).toBeVisible();
    await expect(mine.page.getByRole("button", { name: "Reschedule…" })).toBeVisible();
  } finally {
    await mine.ctx.close();
  }
});

for (const [who, n] of [["Project manager", 11], ["Sales", 12]] as const) {
  test(`the ${who} reads the production page and no schedule, work order or work day control writes`, async ({ browser }) => {
    const { ctx, page } = await signedIn(browser, who === "Sales" ? sales : pm, n);
    try {
      await page.goto(`/projects/${projectId}/production`);
      const main = page.locator("#sv-main");
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Pallet Ave");
      for (const name of WRITES) await expect(page.getByRole("button", { name }), name).toHaveCount(0);
      await expect(main).not.toContainText("$3,000");
      if (who === "Project manager") {
        // The Project manager may sign: the bag offers the sign button where a sign-off is needed (a change since the last one).
        await expect(main).toContainText("Changed since sign-off");
        await expect(page.locator("#pg-sign-b")).toHaveCount(1);
      } else {
        await expect(page.locator("#pg-sign-b")).toHaveCount(0);
      }
      // The server refuses the writes the page does not offer.
      const res = await ctx.request.post(`/api/projects/${projectId}/work-day-proposals`, { data: { idempotencyKey: randomUUID(), day: centralDay() }, headers: { origin: baseURL } });
      expect(res.status()).toBe(403);
    } finally {
      await ctx.close();
    }
  });
}
