import { randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A33c2: /projects/:id/agreement on a seeded job. The Owner prepares the agreement with the storm and insurance answers (the preview first), records a signed return, the notice acknowledgment,
// e-records consent and the oral notice, and executes it; each is read back from the server. A second job is prepared by the API: the Owner voids it and edits the company identity, Sales on their own job
// attach a signed copy, and the General contractor reads the page with no amount and no button. At 390 px the page does not scroll sideways. Nothing of the design's sample shows. Synthetic data only.
// Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 300_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a33c-agreement");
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
let ownerUserId = "";
let db: pg.Pool;
let firstId = "";
let secondId = "";
let secondAgreementId = "";

async function call(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}
async function ok(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}
/** The Central day and minute now, as a person types it: "2026-12-13 14:05". */
const centralNow = (): string => {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
const centralDay = (days = 0): string => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date(Date.now() + days * 86_400_000));

/** What the design's registry samples: every customer name and job number. */
function designSample(): string[] {
  const text = readFileSync(new URL("../../fixtures/canvas/registry.ts", import.meta.url), "utf8");
  const at = text.indexOf("const CUSTOMERS = [");
  const block = text.slice(at, text.indexOf("];", at));
  const names = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobIds = (text.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  return [...new Set(["Lindgren", "Kestrel", "Larkspur", ...names, ...jobIds])];
}

/** A Project with one synthetic owner contact, a measured roof and an approved typed price. */
async function approvedProject(offset = 0) {
  const n = (stamp % 1000) * 10 + 500 + offset;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: "2026-12-20",
    contact: { name: "Agreement Example", phone: "605-555-0392", consentText: true, email: `agreement.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Ledger Ave`, city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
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

/** The agreement of a project, prepared through the API (the second job; the first is prepared on the page). */
async function prepareByApi(id: string): Promise<string> {
  const page0 = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string };
  const prepared = await ok("POST", `/api/quote-versions/${page0.eligibleVersions[0].id}/agreements`, { idempotencyKey: randomUUID(), signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf", ownerCheck: null });
  return prepared.agreement.id as string;
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a33c-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A33c Roofing", "--email", owner.email, "--name", "A33c Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  const invite = async (role: "general_contractor" | "estimator" | "project_manager"): Promise<Login> => {
    const login = { email: `a33c-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A33c ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return login;
  };
  gc = await invite("general_contractor");
  sales = await invite("estimator");
  pm = await invite("project_manager");
  await anon.dispose();
  firstId = await approvedProject(0);
  secondId = await approvedProject(1);
  secondAgreementId = await prepareByApi(secondId);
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

const PDF = () => Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");

test("the Owner prepares with the answers, records the signed return, the acknowledgment, the consent and the oral notice, and executes", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    const job = (await ok("GET", `/api/projects/${firstId}`, undefined, 200)).jobNumber as string;
    await page.goto(`/projects/${firstId}/agreement`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ledger Ave");
    await expect(page.getByText("No agreement yet. Orders are held: no executed agreement.")).toBeVisible();
    // Nothing of the design's sample shows, and no link to the practice signing page.
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    expect(designSample().filter((n) => text.includes(n))).toEqual([]);
    expect(await page.locator('a[href*="/l#"]').count()).toBe(0);
    // Prepare: the sheet names this job, the answers start on Unknown, the preview says what prints and writes nothing.
    await page.getByRole("button", { name: "Prepare the agreement…" }).click();
    const dialog = page.getByRole("dialog", { name: /Prepare the agreement/ });
    await expect(dialog.locator("h2")).toContainText(job);
    await expect(dialog.locator("#pg-f-storm").getByRole("button", { name: "Unknown" })).toHaveAttribute("aria-pressed", "true");
    await dialog.locator("#pg-f-storm").getByRole("button", { name: "Yes", exact: true }).click();
    await dialog.getByRole("link", { name: "Preview" }).click();
    await expect(dialog.getByText(/Preview: the contract prints \d+ lines/)).toBeVisible();
    expect((await ok("GET", `/api/projects/${firstId}/agreement`, undefined, 200)).agreement).toBeNull();
    await dialog.getByRole("button", { name: "Prepare", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Signers" })).toBeVisible();
    const read = await ok("GET", `/api/projects/${firstId}/agreement`, undefined, 200);
    expect(read.agreement).toMatchObject({ state: "approved", stormAnswer: "yes", insuranceAnswer: "unknown" });
    await expect(page.getByText("Needed: storm answer yes, insurance answer unknown")).toBeVisible();
    const ag = read.agreement as { id: string; versionId: string };
    const contact = read.contacts[0] as { projectContactId: string; contactId: string; points: { id: string; kind: string }[] };
    // The agreement is delivered (a confirmed send comes before a signed return), by the API; a minute later the person types the time.
    await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: firstId, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
    const phone = contact.points.find((p) => p.kind === "phone")!;
    const queued = await ok("POST", "/api/deliveries", { idempotencyKey: randomUUID(), mode: "manual", purpose: "agreement", versionId: ag.versionId, agreementId: ag.id, recipients: [{ projectContactId: contact.projectContactId, channel: "sms_carson_phone", contactPointId: phone.id }], linkExpiresOn: centralDay(7) });
    const d = queued.deliveries[0] as { id: string };
    const handed = await ok("POST", `/api/deliveries/${d.id}/handoff`, {}, 200);
    await ok("POST", `/api/deliveries/${d.id}/outcome`, { outcome: "sent", sentAt: new Date().toISOString(), revision: handed.delivery.revision }, 200);
    await page.waitForTimeout(61_000 - (Date.now() % 60_000));
    await page.reload();
    // The signed return, with its file.
    await page.getByRole("button", { name: "Record Agreement's signed return" }).click();
    const ret = page.getByRole("dialog", { name: /Record a signed return/ });
    await ret.locator("#pg-f-file").setInputFiles({ name: "signed.pdf", mimeType: "application/pdf", buffer: PDF() });
    await ret.locator("#pg-f-when").fill(centralNow());
    await ret.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("1 of 1 signers signed")).toBeVisible();
    const afterSig = await ok("GET", `/api/projects/${firstId}/agreement`, undefined, 200);
    expect(afterSig.agreement.signatures).toHaveLength(1);
    expect(afterSig.agreement.signatures[0]).toMatchObject({ method: "pdf_returned", mode: "manual", counts: true });
    // The notice acknowledgment.
    await page.getByRole("button", { name: "Record Agreement's acknowledgment of the notice" }).click();
    const ack = page.getByRole("dialog", { name: /Record the notice acknowledgment/ });
    await ack.locator("#pg-f-when").fill(centralNow());
    await ack.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Received two copies of the notice: acknowledged")).toBeVisible();
    // E-records consent for email.
    await page.getByRole("button", { name: "Record e-records consent" }).click();
    const cons = page.getByRole("dialog", { name: /Record e-records consent/ });
    await cons.locator("#pg-f-who").getByRole("button", { name: "Agreement Example" }).click();
    await cons.locator("#pg-f-when").fill(centralNow());
    await cons.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText(/E-records consent: \w+day, \w+ \d+/).first()).toBeVisible();
    // The oral notice, by a named member.
    await page.getByRole("button", { name: "Record the oral notice" }).click();
    const oral = page.getByRole("dialog", { name: /Record the oral notice/ });
    await oral.locator("#pg-f-by").getByRole("button", { name: "A33c Owner" }).click();
    await oral.locator("#pg-f-when").fill(centralNow());
    await oral.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText(/Oral notice of the right to cancel: given by A33c Owner/)).toBeVisible();
    expect((await ok("GET", `/api/projects/${firstId}/agreement`, undefined, 200)).agreement.oralNotice).toMatchObject({ by: ownerUserId });
    // The price-hold days are the Owner's setting (CLK-10, unset in this database): the test sets them, as the other specs do, then execution is open.
    await inTestDb("update estimate_version set hold_days = 30, valid_until = (now() at time zone 'America/Chicago')::date + 30 where id = $1", [ag.versionId]);
    await page.reload();
    await page.getByRole("button", { name: "Countersign and execute…" }).click();
    const exec = page.getByRole("dialog", { name: /Countersign and execute/ });
    await exec.getByRole("button", { name: "Execute", exact: true }).click();
    await expect(page.getByText("Executed, locked").first()).toBeVisible();
    const done = await ok("GET", `/api/projects/${firstId}/agreement`, undefined, 200);
    expect(done.agreement).toMatchObject({ state: "executed" });
    expect(done.agreement.executed).toMatchObject({ by: ownerUserId });
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner edits the company identity and voids a prepared agreement", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(`/projects/${secondId}/agreement`);
    await expect(page.getByRole("heading", { name: "Signers" })).toBeVisible();
    // The company identity: a license number is saved by PATCH /company.
    await page.getByRole("button", { name: "Edit the company identity" }).click();
    await page.locator("#kit-f-lic1").fill("CL-A33C-1");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect.poll(async () => (await call("GET", "/api/company")).body.city_license_no).toBe("CL-A33C-1");
    await expect(page.getByText("CL-A33C-1")).toBeVisible();
    // The void.
    await page.getByRole("button", { name: "Void…" }).click();
    await page.locator("#kit-f-text").fill("Wrong signer on the paper.");
    await page.getByRole("button", { name: "Void", exact: true }).click();
    await expect(page.getByText(/Voided by A33c Owner/).first()).toBeVisible();
    expect((await ok("GET", `/api/projects/${secondId}/agreement`, undefined, 200)).agreement).toMatchObject({ state: "voided", voided: { reason: "Wrong signer on the paper." } });
    await expect(page.getByRole("button", { name: "Prepare the agreement…" })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("the page says it is loading while the job head is read, and a failed company read offers Retry that reads only the company", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    // The job head is held back: the loading line shows with the frame (the agreement read alone no longer decides it).
    let release = (): void => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(new RegExp(`/api/projects/${firstId}$`), async (route) => {
      await held;
      await route.continue();
    });
    // The company read fails once with a 500; the Retry reads it again.
    let companyReads = 0;
    await page.route("**/api/company", async (route) => {
      companyReads += 1;
      if (companyReads === 1) await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
      else await route.continue();
    });
    await page.goto(`/projects/${firstId}/agreement`);
    await expect(page.getByRole("status").filter({ hasText: "Loading the agreement…" })).toBeVisible();
    release();
    await expect(page.getByRole("heading", { name: "Signers" })).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Loading the agreement…" })).toHaveCount(0);
    const alert = page.getByRole("alert").filter({ hasText: "The company record could not be read" });
    await expect(alert).toBeVisible();
    // Save is held while the read is down.
    await page.getByRole("button", { name: "Edit the company identity" }).click();
    await expect(page.getByText("The company record could not be read, so Save is held.")).toBeVisible();
    await page.getByRole("button", { name: "Close the company identity" }).click();
    await alert.getByRole("button", { name: "Retry" }).click();
    await expect(alert).toHaveCount(0);
    await expect.poll(() => companyReads).toBe(2);
    await page.getByRole("button", { name: "Edit the company identity" }).click();
    await expect(page.getByText("The company record could not be read, so Save is held.")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
  } finally {
    await ctx.close();
  }
});

test("the General contractor reads the agreement with no amount and no button", async ({ browser }) => {
  const g = await signedIn(browser, gc, 5);
  try {
    // The first job's agreement is executed and carries a contract amount the server does not send to him.
    const api = await g.ctx.request.get(`/api/projects/${firstId}/agreement`);
    expect(api.status()).toBe(200);
    // The amount itself, not "9250" (a stored fingerprint is hex and can hold those digits).
    const body = JSON.stringify(await api.json());
    expect(body).not.toContain("9250.00");
    expect(body).not.toContain('"total"');
    const errors: string[] = [];
    g.page.on("pageerror", (e) => errors.push(e.message));
    await g.page.goto(`/projects/${firstId}/agreement`);
    await expect(g.page.getByRole("heading", { name: "Signers" }), errors.join(" | ")).toBeVisible();
    const main = g.page.locator("#sv-main");
    const text = await main.innerText();
    expect(text).not.toMatch(/\$\d/);
    expect(text).not.toContain("Contract amount");
    for (const name of [/Prepare the agreement/, /Record /, /Countersign/, /Void/, /Attach a signed copy/, /Edit the company identity/]) await expect(g.page.getByRole("button", { name })).toHaveCount(0);
    await expect(g.page.getByRole("link", { name: /Contract/ })).toHaveCount(0);
  } finally {
    await g.ctx.close();
  }
});

test("Sales on their own job attach a signed copy; on a job that is not theirs and as the Project manager there is no attach; neither records anything", async ({ browser }) => {
  const s = await signedIn(browser, sales, 6);
  try {
    const me = await (await s.ctx.request.get("/api/me")).json();
    // The second job's agreement is voided: a new one is prepared on the first-use card, so Sales read who prepares it; a third job holds an approved one.
    const thirdId = await approvedProject(2);
    await prepareByApi(thirdId);
    await inTestDb("update project set sold_by = $2 where id = $1", [thirdId, me.userId]);
    await s.page.goto(`/projects/${thirdId}/agreement`);
    await expect(s.page.getByRole("heading", { name: "Signers" })).toBeVisible();
    await expect(s.page.getByRole("button", { name: /Prepare the agreement/ })).toHaveCount(0);
    await expect(s.page.getByRole("button", { name: /Record .*signed return/ })).toHaveCount(0);
    await expect(s.page.getByRole("button", { name: "Countersign and execute…" })).toHaveCount(0);
    const attach = s.page.getByRole("button", { name: /Attach a signed copy of/ });
    await expect(attach).toBeVisible();
    const chooser = s.page.waitForEvent("filechooser");
    await attach.click();
    await (await chooser).setFiles({ name: "signed.pdf", mimeType: "application/pdf", buffer: PDF() });
    await expect(s.page.getByText("Signed copy attached. The Owner records it.")).toBeVisible();
    expect((await call("GET", `/api/projects/${thirdId}/agreement`)).body.agreement.signatures).toHaveLength(0);
    // The copy is stored with the agreement (the returns route), for the Owner to record.
    const { rows: stored } = await db.query("select count(*)::int as n from agreement_return_file where agreement_id = $1 and purpose = 'signature'", [(await call("GET", `/api/projects/${thirdId}/agreement`)).body.agreement.id]);
    expect(stored[0].n).toBe(1);
    // Not the seller on this job: no attach at all.
    await inTestDb("update project set sold_by = $2 where id = $1", [thirdId, ownerUserId]);
    const other = await s.ctx.request.get(`/api/projects/${thirdId}/agreement`);
    if (other.status() === 200) {
      await s.page.reload();
      await expect(s.page.getByRole("button", { name: /Attach a signed copy of/ })).toHaveCount(0);
    }
  } finally {
    await s.ctx.close();
  }
  const p = await signedIn(browser, pm, 7);
  try {
    await p.page.goto(`/projects/${firstId}/agreement`);
    await expect(p.page.getByRole("heading", { name: "Signers" })).toBeVisible();
    for (const name of [/Prepare the agreement/, /Record /, /Countersign/, /Void/, /Attach a signed copy/]) await expect(p.page.getByRole("button", { name })).toHaveCount(0);
    await expect(p.page.getByText("Executed, locked").first()).toBeVisible();
  } finally {
    await p.ctx.close();
  }
});

test("at 390 px the Owner reads the agreement and the page does not scroll sideways", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 8, { width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${firstId}/agreement`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Ledger Ave");
    await expect(page.getByRole("heading", { name: "Signers" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Agreement record" })).toBeVisible();
    const w = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
      past: [...document.querySelectorAll("#sv-main *")].filter((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5 && el.getBoundingClientRect().width > 0).slice(0, 6).map((el) => `${el.tagName.toLowerCase()}.${String((el as HTMLElement).className).slice(0, 30)}`),
    }));
    expect(w.scroll, `scrollWidth ${w.scroll} is wider than the ${w.inner} px window: ${w.past.join(" | ")}`).toBeLessThanOrEqual(w.inner);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
