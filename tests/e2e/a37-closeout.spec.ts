import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A37: /projects/:id/closeout on a seeded executed job. As the Owner the page draws the frame, the trio and the close gate on the job's own closeout, blocks "Close the job" with the
// permit and labor-years reasons, shows the seller's commission line (W52), then (the reasons recorded) stores the certificate, records paperwork and closes the job. As the General
// contractor on his assigned job it records physical completion and a callback, reads the close reasons, and has no close button and no W52 line. As the Project manager and Sales
// the page reads and writes nothing. Synthetic data only. Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a37-closeout");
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
let gcMembershipId = "";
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

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a37-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A37 Roofing", "--email", owner.email, "--name", "A37 Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  companyId = company.id as string;
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  const invite = async (role: "general_contractor" | "estimator" | "project_manager"): Promise<{ login: Login; membershipId: string }> => {
    const login = { email: `a37-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A37 ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return { login, membershipId: invited.member.id as string };
  };
  const g = await invite("general_contractor");
  gc = g.login;
  gcMembershipId = g.membershipId;
  sales = (await invite("estimator")).login;
  pm = (await invite("project_manager")).login;
  await anon.dispose();
  ({ projectId, agreementId } = await executedAgreement());
  await ok("POST", `/api/projects/${projectId}/gc-assignment`, { membershipId: gcMembershipId }, 201);
  // The job has a seller (the Owner sold it), so the W52 line shows to the Owner.
  await ok("POST", `/api/projects/${projectId}/sold-by`, { userId: ownerUserId }, 200);
  // The four stage photos are synced (the test database only: the triggers set aside for the statements).
  for (const stage of ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"]) {
    const id = randomUUID();
    const c = await db.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      const ev = await c.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [companyId, id]);
      await c.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
         values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
        [id, companyId, projectId, stage, ownerUserId, createHash("sha256").update(id).digest("hex"), `blob/${id}`, ev.rows[0]!.id],
      );
      await c.query("commit");
    } catch (error) {
      await c.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
  }
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

const closeoutOf = async () => (await call("GET", `/api/projects/${projectId}/closeout`)).body;
const W52 = "Closing trues up the seller’s commission from the job’s actual costs.";
const SAMPLE_SENTENCES = ["As of 10:12", "Carson changed this", "Sat Nov 21", "Mon Dec 14", "Lee Novak", "(605) 555-0132", "3310 S Juniper", "Carson generates", "Carson, Allen and Sales"];

test("the Owner's Closeout page draws the job's own closeout, blocks Close the job with the permit and labor-years reasons, and shows the W52 line on a sold job", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/closeout`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Pallet Ave");
    await expect(page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Closeout", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.locator("#pg-nr-h")).toHaveText("Not ready to close");
    const main = page.locator("#sv-main");
    await expect(main).toContainText("Permit: final inspection not passed");
    await expect(main).toContainText("Warranty: labor years not set");
    await expect(main).toContainText("Balance outstanding: $9,250.00");
    await expect(page.locator("#pg-close-b")).toBeDisabled();
    await expect(main).toContainText(W52);
    // The documents are not stored yet; the Owner may generate once physical completion is recorded.
    await expect(main).toContainText("Not generated yet");
    // No design sample: no customer or job number of the registry, no figure of it, and none of the sample's own sentences.
    const text = (await main.innerText()).replace(/\s+/g, " ");
    const sample = designSample();
    expect(sample.names.filter((n) => text.includes(n))).toEqual([]);
    // "$0" is this job's own collected amount (nothing paid yet), not a design figure.
    expect(sample.money.filter((m) => m !== "$0" && text.includes(m))).toEqual([]);
    for (const s of SAMPLE_SENTENCES) expect(text, s).not.toContain(s);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the General contractor reads the reasons, records physical completion and a callback, and has no close button and no W52 line", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 4);
  try {
    await page.goto(`/projects/${projectId}/closeout`);
    const main = page.locator("#sv-main");
    await expect(page.locator("#pg-nr-h")).toHaveText("Not ready to close");
    await expect(main).toContainText("Warranty: labor years not set");
    await expect(main).toContainText("Balance: Not paid");
    await expect(page.locator("#pg-close-b")).toHaveCount(0);
    await expect(main).not.toContainText(W52);
    await expect(main).not.toContainText("$9,250");
    // Physical completion: the four stages have photos and no punch item is open.
    await page.getByRole("button", { name: "Record physical completion…" }).click();
    const sheet = page.locator('[data-sh-pop="PG-91"]');
    await expect(sheet).toContainText("The day the work was finished");
    await sheet.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Physical work complete. Paid status is tracked separately.", { exact: true })).toBeVisible();
    const after = await closeoutOf();
    expect(after.records.physical).not.toBeNull();
    expect(after.records.physical.completedOn).toBe(centralDay());
    await expect(page.getByRole("button", { name: "Record physical completion…" })).toHaveCount(0);
    // A callback: opened on the same property, linked to this job. The line about waiting for an assignment shows only where the company has two or more
    // General contractors; this company has one (gcMayWriteJob's count rule, review round 1).
    await expect(main).not.toContainText("With two or more General contractors");
    await page.locator("#pg-cb-b").click();
    const kit = page.locator("#kit-s-P-94");
    await kit.locator("#kit-f-what").fill("Water mark under the chimney flashing");
    await kit.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByText("Callback opened, linked to this job.", { exact: true })).toBeVisible();
    await expect(main).toContainText("Water mark under the chimney flashing");
    expect((await closeoutOf()).callbacks).toHaveLength(1);
    // The paperwork and the close are the Owner's: no button for him.
    await expect(page.getByRole("button", { name: "Record paperwork completion…" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

for (const [who, n] of [["Project manager", 5], ["Sales", 6]] as const) {
  test(`the ${who} reads the closeout and no control writes`, async ({ browser }) => {
    const { ctx, page } = await signedIn(browser, who === "Sales" ? sales : pm, n);
    try {
      await page.goto(`/projects/${projectId}/closeout`);
      const main = page.locator("#sv-main");
      await expect(page.locator("#pg-nr-h")).toHaveText("Not ready to close");
      await expect(main).toContainText("Permit: final inspection not passed");
      await expect(main).not.toContainText(W52);
      await expect(main).not.toContainText("$9,250");
      await expect(page.locator("#pg-close-b")).toHaveCount(0);
      for (const name of ["Record physical completion…", "Record paperwork completion…", "Generate…", "Mark done…", "Resolve…"]) await expect(page.getByRole("button", { name }), name).toHaveCount(0);
      // No link to the certificate or the warranty, and the note says who makes them.
      await expect(main).toContainText("The Owner or an Admin generates and sends the certificate and the warranty.");
      await expect(page.locator('a[href*="/api/closeout-documents/"]')).toHaveCount(0);
      // The server refuses what the page does not offer.
      const res = await ctx.request.post(`/api/projects/${projectId}/completion`, { data: { idempotencyKey: randomUUID(), kind: "closed" }, headers: { origin: baseURL } });
      expect(res.status()).toBe(403);
    } finally {
      await ctx.close();
    }
  });
}

test("the Owner records the permit, the years and the payments, stores the certificate, records paperwork and closes the job", async ({ browser }) => {
  // The permit, the labor years and the payments go through the routes the Production, Settings and Payments screens use; the warranty and the certificate are made on the page.
  await ok("POST", `/api/projects/${projectId}/permits`, { idempotencyKey: randomUUID(), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
  const co = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: co.name, revision: co.revision, laborWarrantyYears: 5 }, 200);
  await ok("POST", `/api/agreements/${agreementId}/payment-schedules`, { idempotencyKey: randomUUID(), deposit: "3000.00", progress: "3000.00", final: "3250.00", dueUpon: { deposit: "At signing", progress: "At material delivery", final: "At completion" } });
  for (const [installment, amount] of [["deposit", "3000.00"], ["progress", "3000.00"], ["final", "3250.00"]]) {
    await ok("POST", `/api/agreements/${agreementId}/payments`, { idempotencyKey: randomUUID(), kind: "settled", amount, installment, payerType: "homeowner", occurredOn: centralDay(), tender: "Check 1042" });
  }
  const { ctx, page } = await signedIn(browser, owner, 7);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${projectId}/closeout`);
    const main = page.locator("#sv-main");
    // The reasons the Owner recorded are gone; what is left is the work: the certificate, the warranty and the paperwork (physical is recorded).
    await expect(main).not.toContainText("Permit: final inspection not passed");
    await expect(main).not.toContainText("Warranty: labor years not set");
    await expect(main).toContainText("Completion certificate not generated");
    await expect(page.locator("#pg-close-b")).toBeDisabled();
    // The warranty: its facts are typed in the pack (the Product and the Color), then the record takes the labor years; the document is stored.
    await page.getByRole("button", { name: "Change the product" }).click();
    const reg = page.locator('[data-sh-pop="PG-REG"], [aria-labelledby="pg-rg-h"]').first();
    await reg.locator("#pg-f-num").fill("Synthetic architectural shingle");
    await reg.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Product saved", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Change the color" }).click();
    await page.locator('[aria-labelledby="pg-rg-h"]').locator("#pg-f-num").fill("Synthetic charcoal");
    await page.locator('[aria-labelledby="pg-rg-h"]').getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Color saved", { exact: true })).toBeVisible();
    // The certificate, made on the page: the Owner's signature note shows on the sheet.
    await page.getByRole("button", { name: "Generate…" }).first().click();
    const doc = page.locator('[aria-labelledby="pg-92-h"]');
    await expect(doc).toContainText("Only the Owner or an Admin signs the certificate for the company.");
    await doc.getByRole("button", { name: "Store this copy" }).click();
    await expect(page.getByText("Completion certificate stored", { exact: true })).toBeVisible();
    const afterCert = await closeoutOf();
    expect(afterCert.documents.map((d: { kind: string }) => d.kind)).toEqual(["completion_certificate"]);
    // The warranty document, made on the page too.
    await page.getByRole("button", { name: "Generate…" }).first().click();
    await page.locator('[aria-labelledby="pg-92-h"]').getByRole("button", { name: "Store this copy" }).click();
    await expect(page.getByText("Warranty stored", { exact: true })).toBeVisible();
    // The Owner opens both; the certificate's link is the stored PDF.
    await expect(page.locator('a[href*="/api/closeout-documents/"]')).toHaveCount(2);
    // Send the certificate by email (the Payments tab's send, for the stored certificate): the e-records consent for email is recorded through the API, then the page asks for the link's last day,
    // queues, approves and hands off. It shows a mailto: link to click; nothing is sent by the app. "Mark sent now" records it sent.
    const contact = (await ok("GET", `/api/projects/${projectId}/agreement`, undefined, 200)).contacts[0] as { contactId: string };
    await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId, channel: "email", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
    await page.reload();
    await page.getByRole("button", { name: "Send the completion certificate by email" }).click();
    await page.locator("#pg-csend-day").fill(centralDay(-1));
    await page.getByRole("button", { name: "Make the link" }).click();
    await expect(page.getByTestId("send-ask")).toContainText("the link expiry day is before today");
    await page.locator("#pg-csend-day").fill(centralDay(14));
    await page.getByRole("button", { name: "Make the link" }).click();
    const sendLink = page.getByTestId("send-link");
    await expect(sendLink).toBeVisible();
    expect(page.url()).toContain("/closeout");
    expect((await sendLink.getAttribute("href")) ?? "").toMatch(/^mailto:[^?]+\?subject=/);
    const handed = ((await call("GET", `/api/projects/${projectId}/deliveries`)).body.deliveries as Array<{ purpose: string; closeoutDocumentId: string | null; status: string; sentAt: string | null }>).filter((d) => d.purpose === "completion_certificate");
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatchObject({ status: "handed", sentAt: null });
    expect(handed[0]!.closeoutDocumentId).not.toBeNull();
    await expect(main).toContainText("Awaiting your confirmation");
    await page.getByRole("button", { name: "Mark sent now" }).click();
    await expect(main).toContainText(/Sent to Materials Example by /);
    expect(((await call("GET", `/api/projects/${projectId}/deliveries`)).body.deliveries as Array<{ purpose: string; status: string }>).filter((d) => d.purpose === "completion_certificate")[0]!.status).toBe("sent");
    // Paperwork, then the close.
    await page.getByRole("button", { name: "Record paperwork completion…" }).click();
    await page.locator('[aria-labelledby="pg-91-h"]').getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Paperwork complete. Paid status is tracked separately.", { exact: true })).toBeVisible();
    await expect(page.locator("#pg-nr-h")).toHaveText("Ready to close");
    await expect(main).toContainText(W52);
    await expect(page.locator("#pg-close-b")).toBeEnabled();
    await page.locator("#pg-close-b").click();
    const sheet = page.locator('[aria-labelledby="pg-cl-h"]');
    await expect(sheet).toContainText("Closing moves this job to Paid and adds a follow-up task 30 days out.");
    await sheet.getByRole("button", { name: "Close the job", exact: true }).click();
    await expect(page.getByText(/Job closed and moved to Paid\./)).toBeVisible();
    await expect(page.locator("#pg-nr-h")).toHaveText("Closed");
    await expect(main).not.toContainText(W52);
    const done = await closeoutOf();
    expect(done.records.closed).not.toBeNull();
    // Closing wrote the follow-up task, 30 days out.
    const tasks = await db.query("select title from tool_task where project_id = $1", [projectId]);
    expect(tasks.rows.length).toBe(1);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
