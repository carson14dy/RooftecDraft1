import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A34c: /projects/:id/payments on a seeded executed job. As the Owner the page draws the first-use schedule, then the schedule saved, a payment
// recorded (read back from the server as a settled ledger event with its receipt), a progress invoice, a credit memo and an approved hand-over, with
// nothing of the design's sample data and no send control, pay link or card field. The General contractor reads the line and no amount; Sales, not the
// seller on this job, read the word and no amount; once the job is theirs they read the schedule's amounts and the contract and no ledger, as the Project manager
// does on any job. Synthetic data only.
// Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a34c-payments");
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
let crew: Login;
let ownerApi: APIRequestContext;
let ownerUserId = "";
let db: pg.Pool;
let projectId = "";
let agreementId = "";
const TYPED_PRICE = "41.37";
const REF = "R-A35A-1";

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
async function approvedProject(offset = 0) {
  const n = (stamp % 1000) * 10 + 300 + offset;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: "2026-12-20",
    contact: { name: "Payments Example", phone: "605-555-0372", consentText: true, email: `materials.${n}@example.test`, consentEmail: true },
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

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a34c-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A34c Roofing", "--email", owner.email, "--name", "A34c Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  const invite = async (role: "general_contractor" | "estimator" | "project_manager" | "crew"): Promise<{ login: Login; membershipId: string }> => {
    const login = { email: `a34c-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A34c ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return { login, membershipId: invited.member.id as string };
  };
  gc = (await invite("general_contractor")).login;
  sales = (await invite("estimator")).login;
  pm = (await invite("project_manager")).login;
  crew = (await invite("crew")).login;
  await anon.dispose();
  ({ projectId, agreementId } = await executedAgreement());
});


test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

test("the Owner enters the schedule, records a payment, makes an invoice and a credit memo and hands a paper over, on the page's own bodies", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/payments`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Pallet Ave");
    await expect(page.getByRole("heading", { name: "Installment schedule" })).toBeVisible();
    await expect(page.getByText("No schedule entered yet, so every installment amount is unknown.")).toBeVisible();
    // No design sample, no pay link, no send control.
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    const sample = designSample();
    expect(sample.names.filter((n) => text.includes(n))).toEqual([]);
    expect(sample.money.filter((m) => m !== "$0" && text.includes(m))).toEqual([]);
    // The schedule: three amounts that add up to the contract.
    const contract = (await call("GET", `/api/projects/${projectId}/payments`)).body.summary.contract as string;
    const cents = BigInt(contract.replace(".", ""));
    const a = cents / 3n;
    const b = cents / 3n;
    const c = cents - a - b;
    const fmt = (n: bigint) => `${n / 100n}.${String(n % 100n).padStart(2, "0")}`;
    await page.getByRole("button", { name: "Enter the installment schedule…" }).click();
    for (const [i, v] of [fmt(a), fmt(b), fmt(c)].entries()) {
      await page.locator(`#pg-f-a${i}`).fill(v);
      await page.locator(`#pg-f-u${i}`).fill(["Signed agreement", "Material delivery", "Completion"][i]!);
    }
    await page.getByRole("button", { name: "Save schedule" }).click();
    await expect(page.getByText("Schedule 1")).toBeVisible();
    const sched = (await call("GET", `/api/projects/${projectId}/payments`)).body.schedule;
    expect(sched.known).toBe(true);
    // Record a payment from the frame's button.
    await page.getByRole("button", { name: "Record payment…" }).first().click();
    await page.getByRole("button", { name: "Settled, money received" }).click();
    await page.getByRole("button", { name: "Deposit", exact: true }).click();
    await page.locator("#pg-f-amt").fill(fmt(a));
    await page.getByRole("button", { name: "Homeowner", exact: true }).click();
    await page.locator("#pg-f-tender").fill("check");
    await page.locator("#pg-f-ref").fill("4502");
    await page.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByRole("list", { name: "Ledger rows" })).toContainText("Settled");
    const read = (await call("GET", `/api/projects/${projectId}/payments`)).body;
    expect(read.events).toHaveLength(1);
    expect(read.events[0]).toMatchObject({ kind: "settled", installment: "deposit", amount: fmt(a), tender: "check", reference: "4502" });
    expect(read.documents.some((d: { kind: string }) => d.kind === "receipt")).toBe(true);
    // An invoice for Progress, then a credit memo on it.
    await page.getByRole("button", { name: "Create invoice…" }).first().click();
    await page.getByRole("button", { name: /^Progress/ }).click();
    await page.getByRole("button", { name: "Create invoice", exact: true }).click();
    await expect(page.getByRole("list", { name: "Documents" })).toContainText("Progress invoice");
    await page.getByRole("button", { name: "Credit memo on the progress invoice" }).click();
    await page.locator("#pg-f-amt").fill("10.00");
    await page.locator("#pg-f-why").fill("Synthetic credit");
    await page.getByRole("button", { name: "Create credit memo" }).click();
    await expect(page.getByRole("list", { name: "Documents" })).toContainText("Credit memo");
    // Hand the invoice over in person: a draft, approved, then marked handed.
    await page.getByRole("button", { name: "Hand over in person…" }).click();
    const sheet = page.locator("#pg-67");
    await sheet.getByRole("button", { name: "Progress invoice" }).first().click();
    await sheet.locator("button.kit-opt, [role=checkbox]").last().click();
    await sheet.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByRole("list", { name: "Hand-overs" })).toContainText("Draft");
    const hand = page.getByRole("list", { name: "Hand-overs" }).locator("li", { hasText: "Progress invoice" });
    await hand.getByRole("button", { name: "Approve the hand-over" }).click();
    await hand.getByRole("button", { name: "Mark the hand-over handed" }).click();
    await expect(hand).toContainText("Handed");
    // No pay link, no card field (the send controls follow the server's `send` entry: the next step reads them).
    const after = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    for (const s of ["Pay now", "pay link", "Card number"]) expect(after, s).not.toContain(s);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner refunds part of the settled deposit from its ledger row, and the server holds a refund that follows it", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 8);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const before = (await call("GET", `/api/projects/${projectId}/payments`)).body;
    const first = before.events.find((e: { kind: string; installment: string }) => e.kind === "settled" && e.installment === "deposit") as { id: string; amount: string };
    await page.goto(`/projects/${projectId}/payments`);
    const row = page.getByRole("list", { name: "Ledger rows" }).locator("li", { hasText: "Settled" }).first();
    await row.getByRole("button", { name: /^Refund part or all of the deposit payment/ }).click();
    await expect(page.locator("#pg-64")).toBeVisible();
    // Typed above what is settled: held on the page, nothing sent.
    await page.locator("#pg-f-amt").fill("999999.00");
    await page.locator("#pg-f-tender").fill("check");
    await page.getByRole("button", { name: "Record refund" }).click();
    await expect(page.locator("#pg-64")).toContainText("A refund cannot be more than");
    expect(((await call("GET", `/api/projects/${projectId}/payments`)).body.events as unknown[]).length).toBe(before.events.length);
    await page.locator("#pg-f-amt").fill("1.00");
    await page.getByRole("button", { name: "Record refund" }).click();
    await expect(page.locator("#pg-64")).toHaveCount(0);
    const after = (await call("GET", `/api/projects/${projectId}/payments`)).body;
    expect(after.events).toHaveLength(before.events.length + 1);
    expect(after.events.at(-1)).toMatchObject({ kind: "refund", relatesTo: first.id, amount: "1.00", tender: "check" });
    expect(after.summary.refunded).toBe("1.00");
    await expect(page.getByRole("list", { name: "Ledger rows" })).toContainText("Refund");
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner adds a work day from the lien card, and the server's lien read has it", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 9);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const before = (await call("GET", `/api/projects/${projectId}/payments`)).body;
    const day = centralDay(0);
    await page.goto(`/projects/${projectId}/payments`);
    await page.getByRole("button", { name: "Add a work day…" }).click();
    await expect(page.getByRole("dialog", { name: "Add a work day" })).toBeVisible();
    // The sheet comes from the shell's block that also holds the design's sample text (loaded on demand): with it open, nothing of the sample is on the page or in the sheet.
    const sample = designSample();
    const open = (await page.locator("body").innerText()).replace(/\s+/g, " ");
    const sheetText = (await page.getByRole("dialog", { name: "Add a work day" }).innerText()).replace(/\s+/g, " ");
    expect(sample.names.filter((n) => open.includes(n))).toEqual([]);
    expect(sample.money.filter((m) => m !== "$0" && sheetText.includes(m))).toEqual([]);
    // A day the page can read is the only one sent; a future day is held on the page.
    await page.locator("#kit-f-day").fill(centralDay(2));
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("A work day cannot be in the future.");
    expect(((await call("GET", `/api/projects/${projectId}/payments`)).body.lien.workDays as unknown[]).length).toBe(before.lien.workDays.length);
    await page.locator("#kit-f-day").fill(day);
    await page.locator("#kit-f-note").fill("Tear-off, synthetic");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const after = (await call("GET", `/api/projects/${projectId}/payments`)).body;
    expect(after.lien.workDays).toHaveLength(before.lien.workDays.length + 1);
    expect(after.lien.workDays.at(-1)).toMatchObject({ day, note: "Tear-off, synthetic", correctsId: null, superseded: false });
    expect(after.lien.lastWorkDay).toEqual({ known: true, value: day });
    await expect(page.getByRole("list", { name: "Work days" })).toContainText("Tear-off, synthetic");
    // Nothing of the proposed day is drawn.
    for (const s of ["Accept", "Return…", "A proposed day does not move"]) await expect(page.getByText(s, { exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("at 390 px the Owner reads the schedule, ledger, documents and hand-overs, and the page does not scroll sideways", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 16, { width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/payments`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Pallet Ave");
    await expect(page.getByRole("heading", { name: "Installment schedule" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Ledger rows" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Documents" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Hand-overs" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Record payment…" }).first()).toBeVisible();
    const w = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
      // The elements that reach past the window (named in the failure message).
      past: [...document.querySelectorAll("#sv-main *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5 && el.getBoundingClientRect().width > 0).slice(0, 6).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 40)} right=${Math.round(el.getBoundingClientRect().right)} "${(el.textContent ?? "").trim().slice(0, 30)}"`),
    }));
    expect(w.scroll, `scrollWidth ${w.scroll} is wider than the ${w.inner} px window: ${w.past.join(" | ")}`).toBeLessThanOrEqual(w.inner);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner drafts a payment reminder for the progress invoice: the server holds a draft hand-over and nothing is sent", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 17);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const reminders = async () => ((await call("GET", `/api/projects/${projectId}/deliveries`)).body.deliveries as Array<{ purpose: string; status: string; channel: string; sentAt: string | null; paymentDocumentId: string | null }>).filter((d) => d.purpose === "payment_reminder");
    const before = (await reminders()).length;
    await page.goto(`/projects/${projectId}/payments`);
    const list = page.getByRole("list", { name: "Hand-overs" });
    await list.getByRole("button", { name: "Draft the progress payment reminder" }).click();
    const sheet = page.locator("#pg-67");
    await expect(sheet).toBeVisible();
    await sheet.locator("button.kit-opt, [role=checkbox]").last().click();
    await sheet.getByRole("button", { name: "Save draft" }).click();
    await expect(sheet).toHaveCount(0);
    const after = await reminders();
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)).toMatchObject({ purpose: "payment_reminder", status: "draft", channel: "in_person", sentAt: null });
    await expect(list.locator("li").filter({ hasText: "Draft saved by" }).filter({ hasText: "Payment reminder" })).toHaveCount(1);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner sends the progress invoice by email: a hand-over is recorded, the page shows the mailto: link to click, nothing is sent; with consent withdrawn the controls are gone", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 10);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const agreementPage = await ok("GET", `/api/projects/${projectId}/agreement`, undefined, 200);
    const contact = agreementPage.contacts[0] as { contactId: string };
    // The contact's email consent is on the contact (the seed); the e-records consent for email is recorded here, through the API, like the text one.
    await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId, channel: "email", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
    const read = (await call("GET", `/api/projects/${projectId}/payments`)).body;
    const invoice = read.documents.find((d: { kind: string; installment: string }) => d.kind === "invoice" && d.installment === "progress");
    expect(invoice.send.email.recipients.length).toBeGreaterThan(0);
    await page.goto(`/projects/${projectId}/payments`);
    const docs = page.getByRole("list", { name: "Documents" });
    await expect(docs.getByRole("button", { name: "Send the progress invoice by email" })).toBeVisible();
    await docs.getByRole("button", { name: "Send the progress invoice by email" }).click();
    // The day the link stops is the person's to enter (the server has no default): a day before today is refused in the server's words, and nothing is queued.
    await page.locator("#pg-send-day").fill(centralDay(-1));
    await page.getByRole("button", { name: "Make the link" }).click();
    await expect(page.getByTestId("send-ask")).toContainText("the link expiry day is before today");
    expect(((await call("GET", `/api/projects/${projectId}/deliveries`)).body.deliveries as Array<{ paymentDocumentId: string | null; channel: string }>).filter((d) => d.paymentDocumentId === invoice.id && d.channel === "email_carson_mailbox")).toHaveLength(0);
    await page.locator("#pg-send-day").fill(centralDay(14));
    await page.getByRole("button", { name: "Make the link" }).click();
    // The page shows a link for the person to click; it opens nothing by itself.
    const link = page.getByTestId("send-link");
    await expect(link).toBeVisible();
    expect(page.url()).toContain("/payments");
    const href = (await link.getAttribute("href")) ?? "";
    expect(href).toMatch(/^mailto:[^?]+\?subject=/);
    expect(decodeURIComponent(href)).toContain("http");
    await expect(link).toContainText("Open in Mail");
    // The server recorded a hand-over: handed, never sent.
    const deliveries = (await call("GET", `/api/projects/${projectId}/deliveries`)).body.deliveries as Array<{ purpose: string; channel: string; paymentDocumentId: string | null; status: string; sentAt: string | null }>;
    const mine = deliveries.filter((d) => d.paymentDocumentId === invoice.id && d.channel === "email_carson_mailbox");
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ purpose: "invoice", status: "handed", sentAt: null });
    // Sending the same paper by email again: the form lists the contact as already handed, with an unticked "Hand again", and sends nothing by default.
    await docs.getByRole("button", { name: "Send the progress invoice by email" }).click();
    const again = page.getByTestId("send-ask");
    await expect(again).toContainText("Already handed to Payments Example");
    await expect(again.getByRole("checkbox", { name: "Hand again" })).not.toBeChecked();
    await page.locator("#pg-send-day").fill(centralDay(14));
    await page.getByRole("button", { name: "Make the link" }).click();
    await expect(again).toContainText("Everyone offered was already handed this paper by email. Tick Hand again to send again.");
    const afterAgain = (await call("GET", `/api/projects/${projectId}/deliveries`)).body.deliveries as Array<{ paymentDocumentId: string | null; channel: string }>;
    expect(afterAgain.filter((d) => d.paymentDocumentId === invoice.id && d.channel === "email_carson_mailbox")).toHaveLength(1);
    // The page is read again (a reload): the protection is the deliveries read, not the page's memory.
    await page.reload();
    await docs.getByRole("button", { name: "Send the progress invoice by email" }).click();
    await expect(page.getByTestId("send-ask")).toContainText("Already handed to Payments Example");
    await page.getByRole("button", { name: "Cancel" }).click();
    // The handed email hand-over has its follow-ups on the page (they were on the old page): the row says Handed, and "Mark sent now" records it sent by the server's clock.
    await expect(page.getByRole("list", { name: "Hand-overs" })).toContainText(/Handed over by .+, /);
    const follow = page.getByRole("group", { name: /^Progress invoice · Payments Example$/ });
    for (const name of ["Mark sent now", "Mark failed", "Revoke the link"]) await expect(follow.getByText(name, { exact: true }).first()).toBeVisible();
    await follow.getByRole("button", { name: "Mark sent now" }).click();
    // Sent: the outcome controls are gone (the link is still live, so only "Revoke the link" stays).
    await expect(follow.getByRole("button", { name: "Mark sent now" })).toHaveCount(0);
    const sentRows = ((await call("GET", `/api/projects/${projectId}/deliveries`)).body.deliveries as Array<{ paymentDocumentId: string | null; channel: string; status: string; sentAt: string | null }>).filter((d) => d.paymentDocumentId === invoice.id && d.channel === "email_carson_mailbox");
    expect(sentRows).toHaveLength(1);
    expect(sentRows[0]!.status).toBe("sent");
    expect(sentRows[0]!.sentAt).not.toBeNull();
    // Consent withdrawn (test database only: the contact's two consents): the server offers no send, and the page draws no control.
    await inTestDb("update contact_point set consent_text = false, consent_email = false where contact_id = $1", [contact.contactId]);
    expect(((await call("GET", `/api/projects/${projectId}/payments`)).body.documents as Array<{ send?: unknown }>).some((d) => d.send)).toBe(false);
    await page.goto(`/projects/${projectId}/payments`);
    await expect(page.getByRole("list", { name: "Documents" })).toContainText("Progress invoice");
    await expect(page.getByRole("button", { name: /^Send the .* by (email|text)$/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the General contractor reads the line and no amount; Sales read the word", async ({ browser }) => {
  const g = await signedIn(browser, gc, 4);
  try {
    await g.page.goto(`/projects/${projectId}/payments`);
    await expect(g.page.getByRole("heading", { name: "Payments are Owner only." })).toBeVisible();
    const text = await g.page.locator("#sv-main").innerText();
    expect(text).not.toMatch(/\$\d/);
    expect(text).not.toContain("Payments recorded");
  } finally {
    await g.ctx.close();
  }
  const s = await signedIn(browser, sales, 5);
  try {
    await s.page.goto(`/projects/${projectId}/payments`);
    await expect(s.page.getByRole("heading", { name: "Payments are Owner only." })).toBeVisible();
    await expect(s.page.locator("#sv-main")).not.toContainText("Payments recorded");
    // Not the seller on this job: the word and no amount.
    const text = await s.page.locator("#sv-main").innerText();
    expect(text).not.toMatch(/\$\d/);
    expect(text).not.toContain("your job");
  } finally {
    await s.ctx.close();
  }
});

/** No ledger and no way to record a payment on the page. */
async function noLedger(page: Awaited<ReturnType<typeof signedIn>>["page"]) {
  const main = page.locator("#sv-main");
  await expect(main).not.toContainText("Payments recorded");
  await expect(main).not.toContainText("Collected");
  await expect(page.getByRole("button", { name: /Record payment/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Create invoice/ })).toHaveCount(0);
}

test("Sales on their own job read the schedule's amounts and the contract, and no ledger", async ({ browser }) => {
  const s = await signedIn(browser, sales, 6);
  try {
    // The job becomes theirs: they are its seller (test database only).
    const me = (await (await s.ctx.request.get("/api/me")).json()).userId as string;
    await inTestDb("update project set sold_by = $2 where id = $1", [projectId, me]);
    await s.page.goto(`/projects/${projectId}/payments`);
    await expect(s.page.getByRole("heading", { name: "Payments are Owner only." })).toBeVisible();
    const main = s.page.locator("#sv-main");
    await expect(main).toContainText("Payment schedule");
    // The schedule card carries the contract, so the design's "· your job" line (drawn only without a schedule) is absent: the contract draws once.
    await expect(main).not.toContainText("your job");
    const contract = (await call("GET", `/api/projects/${projectId}/payments`)).body.summary.contract as string;
    const sched = (await call("GET", `/api/projects/${projectId}/payments`)).body.schedule.installments as Array<{ amount: string }>;
    const usd = (v: string) => "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 });
    const text = (await main.innerText()).replace(/\s+/g, " ");
    expect(text.split(`Contract ${usd(contract)}`).length - 1, "the contract draws once").toBe(1);
    for (const x of sched) expect(text, x.amount).toContain(usd(x.amount));
    await noLedger(s.page);
  } finally {
    await s.ctx.close();
  }
});

// The seeded job has no cleared payment under a seller (the job became Sales' only just now), so the server's own read is empty: the card shows its first-use state
// from that real read, not a sample. A line with an amount needs the commission rates (not set in this database), which the unit tests cover.
test("the Commission card: the seller and the Owner read the job's commission, empty, and the Project manager and the General contractor never see it", async ({ browser }) => {
  const s = await signedIn(browser, sales, 9);
  try {
    expect((await s.ctx.request.get(`/api/projects/${projectId}/commission`)).status()).toBe(200);
    await s.page.goto(`/projects/${projectId}/payments`);
    const card = s.page.locator('section[data-s="commission"]');
    await expect(card).toContainText("Your commission on this job");
    await expect(card).toContainText("No payment has cleared yet.");
    await expect(card.getByRole("button")).toHaveCount(0);
    await expect(s.page.locator("#sv-main")).not.toContainText("Profit on the approved estimate");
  } finally {
    await s.ctx.close();
  }
  const o = await signedIn(browser, owner, 10);
  try {
    const read = (await call("GET", `/api/projects/${projectId}/commission`)).body.commission;
    expect(read.lines).toEqual([]);
    await o.page.goto(`/projects/${projectId}/payments`);
    // No line, so no amount is unknown: the Owner's card is drawn with no "profit unknown" text and no Approve reason.
    await expect(o.page.locator("#sv-main")).toBeVisible();
    await expect(o.page.locator('section[data-s="commission"]')).toContainText("No payment has cleared yet.");
    await expect(o.page.locator("#sv-main")).not.toContainText("The amount is unknown.");
    await expect(o.page.locator("#sv-main")).not.toContainText("Profit on the approved estimate");
  } finally {
    await o.ctx.close();
  }
  for (const [who, n] of [[pm, 11], [gc, 12]] as const) {
    const m = await signedIn(browser, who, n);
    try {
      await m.page.goto(`/projects/${projectId}/payments`);
      await expect(m.page.getByRole("heading", { name: "Payments are Owner only." })).toBeVisible();
      await expect(m.page.locator('section[data-s="commission"]')).toHaveCount(0);
    } finally {
      await m.ctx.close();
    }
  }
});

test("the Project manager reads the schedule's amounts on any job, and no ledger", async ({ browser }) => {
  const m = await signedIn(browser, pm, 7);
  try {
    await m.page.goto(`/projects/${projectId}/payments`);
    await expect(m.page.getByRole("heading", { name: "Payments are Owner only." })).toBeVisible();
    const main = m.page.locator("#sv-main");
    await expect(main).toContainText("Payment schedule");
    const sched = (await call("GET", `/api/projects/${projectId}/payments`)).body.schedule.installments as Array<{ amount: string }>;
    const usd = (v: string) => "$" + Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 });
    const text = (await main.innerText()).replace(/\s+/g, " ");
    for (const x of sched) expect(text, x.amount).toContain(usd(x.amount));
    expect(text).not.toContain("your job");
    await noLedger(m.page);
  } finally {
    await m.ctx.close();
  }
});

// A34d2 ticket 2: re-pointed from t14-payments.spec.ts (the Estimator and Crew test) and t14-review-f31.spec.ts (the project with no agreement).
test("Sales send no ledger request and the server refuses them; Crew are sent to /crew and refused by every money route", async ({ browser }) => {
  const est = await signedIn(browser, sales, 13);
  try {
    const requests: string[] = [];
    est.page.on("request", (r) => {
      if (r.url().includes("/api/") && r.url().includes("/payments")) requests.push(`${r.method()} ${r.url()}`);
    });
    await est.page.goto(`/projects/${projectId}/payments`);
    await expect(est.page.getByRole("heading", { name: "Payments are Owner only." })).toBeVisible();
    await est.page.waitForTimeout(500);
    expect(requests).toEqual([]);
    expect((await est.ctx.request.get(`/api/projects/${projectId}/payments`)).status()).toBe(403);
    const post = await est.ctx.request.post(`/api/agreements/${agreementId}/payments`, {
      data: { idempotencyKey: randomUUID(), kind: "settled", amount: "1.00", installment: "final", payerType: "homeowner", occurredOn: centralDay() },
      headers: { origin: baseURL },
    });
    expect(post.status()).toBe(403);
    const agreementBody = await (await est.ctx.request.get(`/api/projects/${projectId}/agreement`)).json();
    expect(agreementBody.can.payment).toBe(false);
    expect(agreementBody.payments).toBeNull();
  } finally {
    await est.ctx.close();
  }
  const c = await signedIn(browser, crew, 14);
  try {
    await c.page.goto(`/projects/${projectId}/payments`);
    await expect(c.page).toHaveURL(/\/crew$/);
    const docs = (await ok("GET", `/api/projects/${projectId}/payments`, undefined, 200)).documents as { id: string }[];
    expect(docs.length).toBeGreaterThan(0);
    for (const path of [`/api/projects/${projectId}/payments`, `/api/payment-documents/${docs[0]!.id}/pdf`]) expect((await c.ctx.request.get(path)).status(), path).toBe(403);
    for (const path of [`/api/agreements/${agreementId}/payments`, `/api/agreements/${agreementId}/invoices`, `/api/agreements/${agreementId}/payment-schedules`]) {
      expect((await c.ctx.request.post(path, { data: { idempotencyKey: randomUUID() }, headers: { origin: baseURL } })).status(), path).toBe(403);
    }
  } finally {
    await c.ctx.close();
  }
});

test("a project with no executed agreement draws the line and no money form or figure", async ({ browser }) => {
  const bare = await approvedProject(5);
  const o = await signedIn(browser, owner, 15);
  try {
    await o.page.goto(`/projects/${bare}/payments`);
    const main = o.page.locator("#sv-main");
    await expect(main).toContainText("Nothing is owed and nothing can be recorded on");
    await expect(main).not.toContainText("Payments recorded");
    await expect(main).not.toContainText("Collected");
    expect(await main.innerText()).not.toMatch(/\$\d/);
    await expect(o.page.getByRole("button", { name: /Record payment|Create invoice/ })).toHaveCount(0);
  } finally {
    await o.ctx.close();
  }
});

test("the Owner reverses the settled deposit from its ledger row, and the server holds a reversal of what was still settled", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 18);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const before = (await call("GET", `/api/projects/${projectId}/payments`)).body;
    const first = before.events.find((e: { kind: string; installment: string }) => e.kind === "settled" && e.installment === "deposit") as { id: string; amount: string };
    const refunded = (before.events as Array<{ kind: string; relatesTo: string | null; amount: string }>).filter((e) => e.kind === "refund" && e.relatesTo === first.id).reduce((n, e) => n + BigInt(e.amount.replace(".", "")), 0n);
    const left = BigInt(first.amount.replace(".", "")) - refunded;
    await page.goto(`/projects/${projectId}/payments`);
    const row = page.getByRole("list", { name: "Ledger rows" }).locator("li", { hasText: "Settled" }).first();
    await row.getByRole("button", { name: /^Reverse the deposit payment/ }).click();
    await expect(page.locator("#pg-64")).toBeVisible();
    await page.getByRole("button", { name: "Record reversal" }).click();
    await expect(page.locator("#pg-64")).toHaveCount(0);
    const after = (await call("GET", `/api/projects/${projectId}/payments`)).body;
    expect(after.events).toHaveLength(before.events.length + 1);
    expect(after.events.at(-1)).toMatchObject({ kind: "reversal", relatesTo: first.id, amount: `${left / 100n}.${String(left % 100n).padStart(2, "0")}` });
    await expect(page.getByRole("list", { name: "Ledger rows" })).toContainText("Reversal");
    // A reversed entry offers no second follow-up.
    await expect(page.getByRole("list", { name: "Ledger rows" }).locator("li", { hasText: "Settled" }).first().getByRole("button", { name: /^Reverse the deposit payment/ })).toHaveCount(0);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("a credit memo past what is due warns on the page; Acknowledge sends the same request again and the credit memo is written (gates 2)", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 19);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const memos = async () => ((await call("GET", `/api/projects/${projectId}/payments`)).body.documents as Array<{ kind: string }>).filter((d) => d.kind === "credit_memo").length;
    const before = await memos();
    await page.goto(`/projects/${projectId}/payments`);
    await page.getByRole("button", { name: "Credit memo on the progress invoice" }).click();
    // Past the invoice's amount due: the server answers with a warning, the sheet closes, nothing is written.
    // The progress invoice asked for a third of the contract (the deposit was paid before it); a credit a dollar above that passes the amount due and not the installments invoiced.
    const contract = BigInt(((await call("GET", `/api/projects/${projectId}/payments`)).body.summary.contract as string).replace(".", ""));
    const over = contract / 3n + 100n;
    await page.locator("#pg-f-amt").fill(`${over / 100n}.${String(over % 100n).padStart(2, "0")}`);
    await page.locator("#pg-f-why").fill("Synthetic credit past what is due");
    await page.getByRole("button", { name: "Create credit memo" }).click();
    const warning = page.locator("[data-warning='payment.credit_exceeds_due']");
    await expect(warning).toContainText("Credits would pass");
    await expect(page.locator("#pg-66")).toHaveCount(0);
    expect(await memos()).toBe(before);
    // Acknowledge: the same request goes again with the fingerprint, and the credit memo is made.
    await warning.getByRole("button", { name: "Acknowledge" }).click();
    await expect.poll(memos).toBe(before + 1);
    await expect(page.locator("[data-warning='payment.credit_exceeds_due']")).toHaveCount(0);
    const history = (await call("GET", `/api/projects/${projectId}/history`)).body.history as Array<{ record: string }>;
    expect(history.some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
