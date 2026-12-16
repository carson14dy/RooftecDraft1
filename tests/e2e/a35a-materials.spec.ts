import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A35a P3: /projects/:id/materials on a seeded executed job, with the hold released. As the Owner the page draws the frame, the Order card and the
// Pick list on the job's own orders, and nothing of the design's sample data. As the General contractor on his assigned job, Place order with a typed
// price paid records the purchase (the price is read back from the server) and saves the delivery day. As Sales no price shows. Synthetic data only.
// Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a35a-materials");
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

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a35a-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A35a Roofing", "--email", owner.email, "--name", "A35a Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  const invite = async (role: "general_contractor" | "estimator"): Promise<{ login: Login; membershipId: string }> => {
    const login = { email: `a35a-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A35a ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return { login, membershipId: invited.member.id as string };
  };
  const g = await invite("general_contractor");
  gc = g.login;
  sales = (await invite("estimator")).login;
  await anon.dispose();
  ({ projectId, agreementId } = await executedAgreement());
  // The recorded constants leave the waste factor (QTY-3) unset, so every quantity on the draft pick list reads unknown: one line gets a synthetic
  // quantity in the test database only (the triggers set aside for the one statement), so a purchase has a line to name. The rest stay unknown.
  const draft = (await ok("GET", `/api/projects/${projectId}/materials`, undefined, 200)).orders[0] as { id: string; lines: Array<{ id: string; label: string }> };
  await inTestDb("update material_order_line set ordered_units = 12, quantity_unknown_reason = null where id = $1", [draft.lines.find((l) => l.label === "Shingles")!.id]);
  await ok("POST", `/api/projects/${projectId}/gc-assignment`, { membershipId: g.membershipId }, 201);
  await ok("POST", "/api/suppliers", { idempotencyKey: randomUUID(), name: "Test Supply Yard", kind: "local" });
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

test("the Owner's /projects/:id/materials draws the frame, the Order card and the Pick list on the job's own orders, with no design sample", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/materials`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Pallet Ave");
    await expect(page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Materials", exact: true })).toHaveAttribute("aria-current", "page");
    // The Order card: a draft on an executed agreement whose hold is released, and the Place order button ready.
    await expect(page.locator(".kit-pill", { hasText: "Draft" }).first()).toBeVisible();
    await expect(page.locator("#pg-place-b")).toBeEnabled();
    // The Pick list: the engine's lines, each with its own unit and a quantity or "unknown", and a tab strip.
    await expect(page.getByRole("tab", { name: "Pick list" })).toHaveAttribute("aria-selected", "true");
    const lines = (await call("GET", `/api/projects/${projectId}/materials`)).body.orders[0].lines as Array<{ label: string }>;
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) await expect(page.locator("#sv-main")).toContainText(l.label);
    // No design sample: no customer or job number of the registry, no figure of it, and none of the sample's own sentences.
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    const sample = designSample();
    expect(sample.names.filter((n) => text.includes(n))).toEqual([]);
    expect(sample.money.filter((m) => text.includes(m))).toEqual([]);
    for (const s of ["Carson or Jaran", "West store", "Wed Nov 18", "Architectural shingle", "As of 10:12"]) expect(text, s).not.toContain(s);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the General contractor's Place order with a typed price paid records the purchase and the delivery day", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 4);
  try {
    const before = (await call("GET", `/api/projects/${projectId}/materials`)).body.orders[0];
    const known = (before.lines as Array<{ id: string; label: string; ordered: string | null }>).filter((l) => l.ordered !== null);
    expect(known.length, "the seed sets one line a known quantity (beforeAll); Place order needs it").toBeGreaterThan(0);
    await page.goto(`/projects/${projectId}/materials`);
    await page.locator("#pg-place-b").click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Place order" });
    await sheet.locator("#pg-f-sup").getByRole("button", { name: /Test Supply Yard/ }).click();
    await sheet.locator("#pg-f-mode").getByRole("button", { name: "Delivery" }).click();
    const day = centralDay(7);
    await sheet.locator("#pg-f-date").fill(day);
    await sheet.locator("#pg-f-ref").fill(REF);
    await sheet.locator(`#pg-f-pp-${known[0]!.id}`).fill(TYPED_PRICE);
    await sheet.getByRole("button", { name: "Record the purchase" }).click();
    await expect(page.getByText("Purchase recorded.", { exact: true })).toBeVisible();
    // The server holds what was typed: the purchase event with its price paid and reference, on the chosen supplier and mode.
    const after = (await call("GET", `/api/projects/${projectId}/materials`)).body.orders[0];
    const bought = (after.lines as Array<{ id: string; events: Array<{ kind: string; pricePaid?: { known: boolean; cents?: string }; purchaseRef?: string }> }>).find((l) => l.id === known[0]!.id)!;
    const purchase = bought.events.find((e) => e.kind === "purchase")!;
    expect(purchase.pricePaid).toEqual({ known: true, cents: "4137" });
    expect(purchase.purchaseRef).toBe(REF);
    expect(after.effectiveFulfilment).toBe("delivery");
    expect(after.effectiveSupplierId).toBeTruthy();
    // The delivery day went through the schedule route, tentative, on the typed day.
    const ready = await call("GET", `/api/projects/${projectId}/readiness`);
    expect(ready.body.schedule.delivery).toMatchObject({ startsOn: day, endsOn: day, status: "tentative" });
    // The page shows it: purchased, with the delivery line and its Confirm control for this role.
    await expect(page.locator(".kit-pill", { hasText: "Purchased" }).first()).toBeVisible();
    await expect(page.getByText("tentative").first()).toBeVisible();

    // Confirm delivery: who confirmed it and how is required; the day becomes confirmed with that note.
    await page.getByRole("button", { name: "Confirm delivery…" }).click();
    const conf = page.getByRole("dialog").filter({ hasText: "Confirm delivery" });
    await conf.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(conf.getByText("Say who confirmed it and how.")).toBeVisible();
    await conf.locator("#pg-f-note").fill("Called the yard, confirmed by phone");
    await conf.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(page.getByText("Delivery confirmed.", { exact: true })).toBeVisible();
    const confirmed = (await call("GET", `/api/projects/${projectId}/readiness`)).body.schedule.delivery;
    expect(confirmed).toMatchObject({ startsOn: day, status: "confirmed", confirmationNote: "Called the yard, confirmed by phone" });

    // Move delivery (the job is assigned to him): a new day and a reason; the move is tentative again.
    const moved = centralDay(9);
    await page.getByRole("button", { name: "Move delivery…" }).click();
    const move = page.getByRole("dialog").filter({ hasText: "Reschedule the delivery" });
    await move.locator("#kit-f-date").fill(moved);
    await move.getByRole("button", { name: "Weather" }).click();
    await move.getByRole("button", { name: "Move the date" }).click();
    await expect(page.getByText("Delivery moved. A move clears the confirmation.")).toBeVisible();
    expect((await call("GET", `/api/projects/${projectId}/readiness`)).body.schedule.delivery).toMatchObject({ startsOn: moved, status: "tentative", rescheduleReason: "weather" });

    // Record delivery from the frame: the line starts at what is open, and the event lands today with no receipt claim.
    await page.getByRole("button", { name: "Record delivery", exact: true }).click();
    const rec = page.getByRole("dialog").filter({ hasText: "Record delivery" });
    await rec.getByRole("button", { name: "Record delivery", exact: true }).click();
    await expect(page.getByText("Delivery recorded.", { exact: true })).toBeVisible();
    const got = (await call("GET", `/api/projects/${projectId}/materials`)).body.orders[0].lines.find((l: { id: string }) => l.id === known[0]!.id);
    expect(got.events.filter((e: { kind: string }) => e.kind === "delivered").map((e: { units: string }) => e.units)).toEqual(["12"]);
  } finally {
    await ctx.close();
  }
});

test("Sales sees no price on the Materials page", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, sales, 5);
  try {
    const asked = page.waitForResponse((r) => r.url().includes(`/api/projects/${projectId}/materials`));
    await page.goto(`/projects/${projectId}/materials`);
    // Sales read this job's orders (200) with no price in the answer: the page draws the pick list and no figure, and no control that records.
    expect((await asked).status()).toBe(200);
    await expect(page.locator("#sv-main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    expect(text).not.toMatch(/\$\s?\d/);
    expect(text).not.toContain(TYPED_PRICE);
    expect(text).toContain("Shingles");
    expect(text).not.toContain("Permission needed");
    await expect(page.locator("#pg-place-b")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^(Confirm delivery|Move delivery|Record delivery|Change supplier|Add a supplier)/ })).toHaveCount(0);
    await expect(page.locator("#pg-line-h, .kit-pill").first()).toBeVisible();
  } finally {
    await ctx.close();
  }
});

// ---------- A35b: the Order and deliveries receipt photo, Returns and Costs ----------

const PDF = Buffer.from("%PDF-1.4\n% synthetic A35b slip\n%%EOF\n", "latin1");
const execOrder = async () => (await call("GET", `/api/projects/${projectId}/materials`)).body.orders[0];

test("A35b: the General contractor records an invoice on the Costs tab and sees no receipt-photo control, no Returns control and no margin line", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 6);
  try {
    await page.goto(`/projects/${projectId}/materials?tab=costs`);
    await expect(page.getByRole("tab", { name: "Costs" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "Add supplier invoice…" })).toBeEnabled();
    await expect(page.locator("#sv-main")).not.toContainText("Realized margin");
    await page.getByRole("button", { name: "Add supplier invoice…" }).click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Add supplier invoice" });
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet.getByText("Enter the amount.")).toBeVisible();
    await sheet.locator("#pg-f-amount").fill("4,000.00");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Supplier invoice recorded: \$4,000\.00/)).toBeVisible();
    const order = await execOrder();
    expect(order.supplierCosts).toMatchObject([{ kind: "supplier_invoice", amount: "400000" }]);
    await expect(page.locator(".pg-state", { hasText: "Invoiced" })).toContainText("$4,000.00");
    await expect(page.locator(".pg-state", { hasText: "Paid" })).toContainText("No supplier payment yet");
    // A credit above what is left is refused on the page before any request.
    await page.getByRole("button", { name: "Add supplier credit…" }).click();
    const cr = page.getByRole("dialog").filter({ hasText: "Add supplier credit" });
    await cr.locator("#pg-f-amount").fill("4000.01");
    await cr.getByRole("button", { name: "Save", exact: true }).click();
    await expect(cr.getByText(/more than what is left on its invoice: \$4,000\.00/)).toBeVisible();
    await cr.getByRole("button", { name: "Cancel" }).click();
    // The Returns tab and the Order and deliveries tab hold no control that files a photo for him.
    await page.goto(`/projects/${projectId}/materials?tab=returns`);
    await expect(page.getByRole("tab", { name: "Returns" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "Record a return…" })).toHaveCount(0);
    await page.goto(`/projects/${projectId}/materials?tab=deliveries`);
    await expect(page.getByRole("tab", { name: "Order and deliveries" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByRole("button", { name: "Photograph the receipt…" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("A35b: the Owner files a receipt photo, types receipt totals, credits and pays an invoice, and records a return with its photo; the four states read from the server", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 7);
  try {
    // Order and deliveries: the receipt photo is a job document of kind receipt, listed on the page.
    await page.goto(`/projects/${projectId}/materials?tab=deliveries`);
    await page.locator("#pg-rc-file").setInputFiles({ name: "store-receipt.pdf", mimeType: "application/pdf", buffer: PDF });
    await expect(page.locator(".pg-rcs")).toContainText("store-receipt.pdf");
    const docs = (await call("GET", `/api/projects/${projectId}/job-documents`)).body.documents as Array<{ kind: string; fileName: string }>;
    expect(docs.filter((d) => d.kind === "receipt").map((d) => d.fileName)).toContain("store-receipt.pdf");

    // Costs: receipt totals (the total must be the subtotal plus the tax).
    await page.goto(`/projects/${projectId}/materials?tab=costs`);
    await expect(page.locator(".pg-line", { hasText: "Realized margin" })).toContainText("MNY-4");
    await page.getByRole("button", { name: "Type receipt totals…" }).click();
    const rc = page.getByRole("dialog").filter({ hasText: "Receipt totals" });
    await rc.locator("#pg-f-sub").fill("1,250.00");
    await rc.locator("#pg-f-tax").fill("87.50");
    await rc.locator("#pg-f-total").fill("1,337.49");
    await rc.getByRole("button", { name: "Save", exact: true }).click();
    await expect(rc.getByText("The total is not the subtotal plus tax.")).toBeVisible();
    await rc.locator("#pg-f-total").fill("1,337.50");
    await rc.locator("#pg-f-rebate").fill("50.00");
    await rc.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Receipt totals saved: $1,337.50")).toBeVisible();
    const order = await execOrder();
    expect(order.receipts.at(-1)).toMatchObject({ subtotal: "125000", tax: "8750", total: "133750", rebate: "5000" });
    await expect(page.locator(".pg-state", { hasText: "Committed" })).toContainText("$1,337.50");
    await expect(page.locator(".pg-state", { hasText: "Committed" })).toContainText("subtotal $1,250.00, tax $87.50, rebate expected $50.00");

    // A payment, then a credit against the invoice the General contractor recorded.
    await page.getByRole("button", { name: "Record supplier payment…" }).click();
    const pay = page.getByRole("dialog").filter({ hasText: "Record supplier payment" });
    await pay.locator("#pg-f-amount").fill("1,500.00");
    await pay.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Supplier payment recorded: \$1,500\.00/)).toBeVisible();
    await page.getByRole("button", { name: "Add supplier credit…" }).click();
    const cr = page.getByRole("dialog").filter({ hasText: "Add supplier credit" });
    await cr.locator("#pg-f-amount").fill("200.00");
    await cr.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Supplier credit recorded: \$200\.00/)).toBeVisible();
    await expect(page.locator(".pg-state", { hasText: "Invoiced" })).toContainText("$3,800.00");
    await expect(page.locator(".pg-state", { hasText: "Paid" })).toContainText("$1,500.00");
    const costs = (await execOrder()).supplierCosts as Array<{ id: string; kind: string; amount: string; invoiceId: string | null }>;
    expect(costs.map((c) => c.kind).sort()).toEqual(["supplier_credit", "supplier_invoice", "supplier_payment"]);
    expect(costs.find((c) => c.kind === "supplier_credit")!.invoiceId).toBe(costs.find((c) => c.kind === "supplier_invoice")!.id);

    // Returns: with no photo the page warns (Gates 3) and the Acknowledge is the way on; with a photo the returned event names the return_photo document.
    await page.goto(`/projects/${projectId}/materials?tab=returns`);
    await page.getByRole("button", { name: "Record a return…" }).click();
    const ret = page.getByRole("dialog").filter({ hasText: "Record a return" });
    await ret.locator("#pg-f-units").fill("2");
    await ret.getByRole("button", { name: "Record the return" }).click();
    await expect(ret.getByText(/This return on Shingles has no document attached\./)).toBeVisible();
    await expect(ret.getByRole("button", { name: "Acknowledge" })).toBeVisible();
    const chooser = page.waitForEvent("filechooser");
    await ret.locator("#pg-f-photo").click();
    await (await chooser).setFiles({ name: "slip.pdf", mimeType: "application/pdf", buffer: PDF });
    await ret.getByRole("button", { name: "Record the return" }).click();
    await expect(page.getByText(/2 returned on Shingles\./)).toBeVisible();
    const line = (await execOrder()).lines.find((l: { label: string }) => l.label === "Shingles");
    const returned = line.events.filter((e: { kind: string }) => e.kind === "returned");
    expect(returned).toMatchObject([{ units: "2", jobDocumentId: expect.any(String) }]);
    await expect(page.locator(".pg-hist")).toContainText("2 units returned");
  } finally {
    await ctx.close();
  }
});

test("A35b: Sales has no Costs tab, no money and no recording control on the three tabs", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, sales, 8);
  try {
    for (const tab of ["deliveries", "returns", "costs"]) {
      await page.goto(`/projects/${projectId}/materials?tab=${tab}`);
      await expect(page.locator("#sv-main")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect(page.getByRole("tab", { name: "Costs" })).toHaveCount(0);
      const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
      expect(text, tab).not.toMatch(/\$\s?\d/);
      await expect(page.getByRole("button", { name: /^(Record a return|Type receipt totals|Add supplier|Record supplier|Photograph the receipt|Record delivery)/ })).toHaveCount(0);
    }
  } finally {
    await ctx.close();
  }
});
