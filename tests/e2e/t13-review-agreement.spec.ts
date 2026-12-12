import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// T13 review F15 (a 409 from a form low on the Agreement page is brought into view and focused on a phone) and F47
// (a blocked "Order materials" and a blocked "Release with an Owner override" send nothing, even when forced). Real
// built server; synthetic data; helpers copied from t13-agreement.spec.ts. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 180_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.95.${n}.${RUN}` });

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let ownerApi: APIRequestContext;
let ownerUserId = "";
let db: pg.Pool;
let stamp = 0;
let projects = 0;

async function call(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}

async function ok(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

/** "YYYY-MM-DDTHH:MM[:SS]" in Central time (CLK-1), `offsetMs` from now: what a person types into a datetime-local field. */
function central(offsetMs = 0): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(new Date(Date.now() + offsetMs))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}${p.second === "00" ? "" : `:${p.second}`}`;
}
const centralDay = (days: number) => central(days * 86_400_000).slice(0, 10);

/** A Project with one synthetic owner contact (a phone with text consent, an email), a measured roof and an approved typed price. */
async function approvedProject() {
  projects += 1;
  const n = (stamp % 1000) * 10 + projects + 500;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Agreement",
    nextActionDue: "2026-11-20",
    contact: { name: `Review Example ${projects}`, phone: `605-555-02${String(40 + projects).padStart(2, "0")}`, consentText: true, email: `review.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Review Ave`, city: "Sioux Falls", lat: 43.54 + projects / 1000, lng: -96.73, locationSource: "manual_pin" },
  });
  const projectId = created.project.id as string;
  const m = await ok("GET", `/api/projects/${projectId}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sec = (await ok("POST", `/api/structures/${house}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  await ok("POST", `/api/projects/${projectId}/measurements`, { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" });
  const v = (await ok("POST", `/api/projects/${projectId}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } })).version as { id: string };
  const d = await ok("GET", `/api/quote-versions/${v.id}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${v.id}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
  return projectId;
}

interface Ready {
  projectId: string;
  agreement: { id: string; versionId: string; revision: number; hashes: { contract: string; notice: string } };
  projectContactId: string;
}

/** Through the API: an approved agreement to the project's one contact, e-records consent, the SMS sent, the signed paper recorded. No oral notice. */
async function signedAgreement(): Promise<Ready> {
  const projectId = await approvedProject();
  const page0 = await ok("GET", `/api/projects/${projectId}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string; contactId: string; points: { id: string; kind: string }[] };
  const versionId = page0.eligibleVersions[0].id as string;
  const prepared = await ok("POST", `/api/quote-versions/${versionId}/agreements`, {
    idempotencyKey: randomUUID(),
    signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }],
    paperOfRecord: "rooftec_pdf",
    ownerCheck: { source: "county_record", on: "2026-11-02" },
  });
  const agreement = prepared.agreement as Ready["agreement"];
  await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
  const phone = contact.points.find((p) => p.kind === "phone")!;
  const queued = await ok("POST", "/api/deliveries", {
    idempotencyKey: randomUUID(),
    mode: "manual",
    purpose: "agreement",
    versionId,
    agreementId: agreement.id,
    recipients: [{ projectContactId: contact.projectContactId, channel: "sms_carson_phone", contactPointId: phone.id }],
    linkExpiresOn: centralDay(7),
  });
  const d = queued.deliveries[0] as { id: string };
  const handed = await ok("POST", `/api/deliveries/${d.id}/handoff`, {}, 200);
  await ok("POST", `/api/deliveries/${d.id}/outcome`, { outcome: "sent", sentAt: new Date().toISOString(), revision: handed.delivery.revision }, 200);
  const bytes = Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
  const up = await ownerApi.fetch(`/api/agreements/${agreement.id}/returns?purpose=signature`, {
    method: "POST",
    data: bytes,
    headers: { "content-type": "application/pdf", "x-rooftec-sha256": createHash("sha256").update(bytes).digest("hex") },
  });
  expect([200, 201], `upload ${up.status()}`).toContain(up.status());
  const now = new Date().toISOString();
  const sig = await ok("POST", `/api/agreements/${agreement.id}/signatures`, {
    idempotencyKey: randomUUID(),
    projectContactId: contact.projectContactId,
    method: "pdf_returned",
    returnedFileId: (await up.json()).file.id,
    signedAtStated: now,
    noticeAcknowledgedAt: now,
    contractSha256: agreement.hashes.contract,
    noticeSha256: agreement.hashes.notice,
  });
  return { projectId, agreement: { ...agreement, revision: sig.agreement.revision }, projectContactId: contact.projectContactId };
}

async function recordOral(r: Ready, revision: number) {
  return ok("POST", `/api/agreements/${r.agreement.id}/oral-notice`, { givenAt: new Date(Date.now() - 1000).toISOString(), givenBy: ownerUserId, revision }, 200);
}

/** In the test database only: synthetic price-hold days and valid-until day on a version, which CLK-10 (unset) never gives. */
async function syntheticValidUntil(versionId: string) {
  const c = await db.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query("update estimate_version set hold_days = 30, valid_until = (now() at time zone 'America/Chicago')::date + 30 where id = $1", [versionId]);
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
  stamp = Date.now();
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `review-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Review Roofing", "--email", owner.email, "--name", "Review Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

async function ownerPage(browser: Browser, n: number, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: owner, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const agreementPath = (projectId: string) => `/projects/${projectId}/agreement`;

test("F15: a refusal from the oral-notice form is brought into view and focused at 390 x 844", async ({ browser }) => {
  const r = await signedAgreement();
  const { ctx, page } = await ownerPage(browser, 3, { width: 390, height: 844 });
  try {
    await page.goto(agreementPath(r.projectId));
    const oral = page.getByRole("form", { name: "Record the oral notice" });
    await oral.scrollIntoViewIfNeeded();
    await oral.getByLabel("Given at (Central time)").fill(central(-500));
    // The other device records the oral notice first.
    await recordOral(r, r.agreement.revision);
    await oral.getByRole("button", { name: "Record the oral notice" }).click();
    const banner = page.getByTestId("refused");
    await expect(banner).toContainText("already recorded");
    await expect
      .poll(async () => {
        const box = await banner.boundingBox();
        return box !== null && box.y >= 0 && box.y + box.height <= 844;
      })
      .toBe(true);
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("refused");
    // The pill names the company's zone, not a hard-coded one.
    await expect(page.locator(".pill-row .pill").first()).toHaveText("Times are local time (America/Chicago)");
  } finally {
    await ctx.close();
  }
});

test("F47: forced clicks on a blocked Order materials and a blocked override send nothing", async ({ browser }) => {
  // Approved, not executed: Order materials is blocked.
  const a = await signedAgreement();
  const first = await ownerPage(browser, 4, { width: 1440, height: 900 });
  try {
    const posts: string[] = [];
    first.page.on("request", (req) => {
      if (req.method() === "POST") posts.push(req.url());
    });
    await first.page.goto(agreementPath(a.projectId));
    const order = first.page.getByTestId("order-materials");
    await expect(order).toHaveAttribute("aria-disabled", "true");
    await order.click({ force: true });
    await order.focus();
    await first.page.keyboard.press("Enter");
    await first.page.waitForTimeout(1000);
    expect(posts).toEqual([]);
  } finally {
    await first.ctx.close();
  }

  // Executed with both windows open: Order materials and the override are blocked.
  const b = await signedAgreement();
  const noticed = await recordOral(b, b.agreement.revision);
  await syntheticValidUntil(b.agreement.versionId);
  await ok("POST", `/api/agreements/${b.agreement.id}/execute`, {
    idempotencyKey: randomUUID(),
    revision: noticed.agreement.revision,
    executedCopyTo: [{ projectContactId: b.projectContactId, channel: "in_person" }],
  }, 200);
  const second = await ownerPage(browser, 5, { width: 1440, height: 900 });
  try {
    const posts: string[] = [];
    second.page.on("request", (req) => {
      if (req.method() === "POST") posts.push(req.url());
    });
    await second.page.goto(agreementPath(b.projectId));
    await expect(second.page.getByTestId("agreement-state")).toHaveText("Executed");
    await expect(second.page.getByTestId("order-materials")).toHaveAttribute("aria-disabled", "true");
    await second.page.locator("summary", { hasText: "Owner override" }).click();
    await expect(second.page.getByTestId("override-submit")).toHaveAttribute("aria-disabled", "true");
    await second.page.getByTestId("order-materials").click({ force: true });
    await second.page.getByTestId("override-submit").click({ force: true });
    await second.page.waitForTimeout(1000);
    expect(posts.filter((u) => u.includes("/release-hold"))).toEqual([]);
    expect(posts).toEqual([]);
  } finally {
    await second.ctx.close();
  }
});
