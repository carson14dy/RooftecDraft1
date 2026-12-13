import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A33d1: the executed job's cards on /projects/:id/agreement. A job executed through the API shows its clocks and the Order hold live (the Owner override waits while a window runs, and the server
// refuses it); the Owner records a cancellation on the page (and one whose postmark cannot be read); the General contractor reads the clocks with no amount and no button; the Owner sends an agreement and
// hands it over from the delivery log. Nothing of the design's sample shows. Windows are not back-dated here: "both windows ended" is read in tests/unit/a33d-agreement-bag.test.ts. Synthetic data only.
// Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 300_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a33d-agreement");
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
let jobA = "";
let jobB = "";
let jobC = "";
let jobD = "";
let crew: Login;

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

/** The agreement of a project, prepared through the API. */
async function prepareByApi(id: string): Promise<string> {
  const page0 = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string };
  const prepared = await ok("POST", `/api/quote-versions/${page0.eligibleVersions[0].id}/agreements`, { idempotencyKey: randomUUID(), signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf", ownerCheck: null });
  return prepared.agreement.id as string;
}


const PDF = () => Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");

/** A job executed through the routes the old screen used: handed over in person and confirmed, the signed paper and acknowledgment, the oral notice, then Execute (in the test database the price-hold days are set, CLK-10 being unset). */
async function executedProject(offset: number, copyBy: "in_person" | "sms" = "in_person"): Promise<string> {
  const id = await approvedProject(offset);
  await prepareByApi(id);
  const read = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  const ag = read.agreement as { id: string; versionId: string; hashes: { contract: string; notice: string } };
  const contact = read.contacts[0] as { projectContactId: string };
  const queued = await ok("POST", "/api/deliveries", { idempotencyKey: randomUUID(), mode: "manual", purpose: "agreement", versionId: ag.versionId, agreementId: ag.id, recipients: [{ projectContactId: contact.projectContactId, channel: "in_person" }] });
  await ok("POST", `/api/deliveries/${queued.deliveries[0].id}/handoff`, {}, 200);
  const bytes = PDF();
  const up = await ownerApi.fetch(`/api/agreements/${ag.id}/returns?purpose=signature`, { method: "POST", headers: { "content-type": "application/pdf", "x-rooftec-sha256": createHash("sha256").update(bytes).digest("hex") }, data: bytes });
  expect(up.status(), await up.text()).toBe(201);
  const fileId = (await up.json()).file.id as string;
  const at = new Date().toISOString();
  await ok("POST", `/api/agreements/${ag.id}/signatures`, { idempotencyKey: randomUUID(), projectContactId: contact.projectContactId, method: "paper_in_person", returnedFileId: fileId, signedAtStated: at, noticeAcknowledgedAt: at, contractSha256: ag.hashes.contract, noticeSha256: ag.hashes.notice });
  const rev = (await ok("GET", `/api/projects/${id}/agreement`, undefined, 200)).agreement.revision as number;
  await ok("POST", `/api/agreements/${ag.id}/oral-notice`, { givenAt: new Date().toISOString(), givenBy: ownerUserId, revision: rev }, 200);
  await inTestDb("update estimate_version set hold_days = 30, valid_until = (now() at time zone 'America/Chicago')::date + 30 where id = $1", [ag.versionId]);
  const rev2 = (await ok("GET", `/api/projects/${id}/agreement`, undefined, 200)).agreement.revision as number;
  if (copyBy === "sms") {
    // The executed copy goes by text: the e-records consent comes first, and the link works to a day the Owner names.
    const c2 = read.contacts[0] as { contactId: string; points: Array<{ id: string; kind: string }> };
    await ok("POST", `/api/contacts/${c2.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: id, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
    await ok("POST", `/api/agreements/${ag.id}/execute`, { idempotencyKey: randomUUID(), revision: rev2, linkExpiresOn: centralDay(7), executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "sms_carson_phone", contactPointId: c2.points.find((x) => x.kind === "phone")!.id }] }, 200);
    return id;
  }
  await ok("POST", `/api/agreements/${ag.id}/execute`, { idempotencyKey: randomUUID(), revision: rev2, executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }] }, 200);
  return id;
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a33d-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A33d Roofing", "--email", owner.email, "--name", "A33d Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  const invite = async (role: "general_contractor" | "estimator" | "crew"): Promise<Login> => {
    const login = { email: `a33d-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A33d ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return login;
  };
  gc = await invite("general_contractor");
  sales = await invite("estimator");
  crew = await invite("crew");
  await anon.dispose();
  jobA = await executedProject(0);
  jobB = await executedProject(1);
  jobC = await executedProject(2);
  jobD = await approvedProject(3);
  await prepareByApi(jobD);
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

test("an executed job draws its clocks and the Order hold live; the Owner override waits while a window runs, and the server refuses it", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${jobA}/agreement`);
    await expect(page.getByRole("heading", { name: "Order hold", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Cancellation windows and order hold" })).toBeVisible();
    const read = (await ok("GET", `/api/projects/${jobA}/agreement`, undefined, 200)).agreement;
    expect(read.hold).toMatchObject({ status: "held", canOverride: false });
    // The server's own walked days and window ends, and the reasons orders are held.
    await expect(page.getByText(`ends ${read.clocks.sd.ends.text}`, { exact: false })).toBeVisible();
    await expect(page.getByText(/Business day 1, /).first()).toBeVisible();
    await expect(page.getByText(/Cancellation windows open: SD until/)).toBeVisible();
    await expect(page.getByText("Mail grace is not set (CLK-6), so the release time is unknown")).toBeVisible();
    // The override is not offered while a window runs: its control is absent, and the walked days say when it opens. Order materials is held.
    await expect(page.getByRole("button", { name: "Owner override…" })).toHaveCount(0);
    await expect(page.getByText(/Opens after both windows end, midnight ending/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Order materials" })).toBeDisabled();
    // A forced click on the held Order materials sends nothing (was t13-review F47).
    const posts: string[] = [];
    page.on("request", (r) => { if (r.method() === "POST") posts.push(r.url()); });
    await page.getByRole("button", { name: "Order materials" }).click({ force: true });
    await page.waitForTimeout(500);
    expect(posts).toEqual([]);
    expect((await call("POST", `/api/agreements/${read.id}/release-hold`, { revision: read.revision, override: { reason: "Rain is coming." } })).status).toBe(409);
    // The executed job's own sentences, and nothing of the design's sample.
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    expect(designSample().filter((n) => text.includes(n))).toEqual([]);
    expect(text).not.toMatch(/Gabe|2 of 2 signed|Both cancellation windows have ended|quote v3/);
    expect(text).toContain("No cancellation recorded. Record one when the customer sends it.");
    // The delivery log lists the executed copy that was queued at execution.
    await expect(page.getByText("Executed copy to Agreement Example")).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("the Owner records a cancellation: orders are blocked for good, the refund line is provisional, the storm target is not set", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(`/projects/${jobB}/agreement`);
    await page.getByRole("button", { name: "Record a cancellation…" }).click();
    const dialog = page.getByRole("dialog", { name: /Record a cancellation/ });
    await expect(dialog.locator("h2")).toContainText((await ok("GET", `/api/projects/${jobB}`, undefined, 200)).jobNumber);
    await dialog.locator("#pg-f-sent").fill(centralNow());
    await dialog.locator("#pg-f-arrived").fill(centralNow());
    await dialog.locator("#pg-f-how").getByRole("button", { name: "Mail", exact: true }).click();
    await dialog.getByRole("button", { name: "Record cancellation" }).click();
    await expect(page.getByText("Cancelled by the customer", { exact: true }).first()).toBeVisible();
    const read = (await ok("GET", `/api/projects/${jobB}/agreement`, undefined, 200)).agreement;
    expect(read).toMatchObject({ state: "cancelled", cancellation: { method: "mail", postmark: "readable" } });
    await expect(page.getByText(/Refund due by .* · Provisional: counsel to confirm/)).toBeVisible();
    await expect(page.getByText("Storm damage refund target: not set (no signed constant)")).toBeVisible();
    await expect(page.getByText("Orders blocked for good")).toBeVisible();
    await expect(page.getByText("Nothing was collected, so no refund is owed.")).toBeVisible();
    await expect(page.getByText("Blocked for good").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Record a cancellation…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Owner override…" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Move to Lost & Dead…" })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("a mailed cancellation whose postmark cannot be read is recorded with no sent time, and honoured as on time", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    await page.goto(`/projects/${jobC}/agreement`);
    await page.getByRole("button", { name: "Record a cancellation…" }).click();
    const dialog = page.getByRole("dialog", { name: /Record a cancellation/ });
    await dialog.locator("#pg-f-arrived").fill(centralNow());
    await dialog.locator("#pg-f-how").getByRole("button", { name: "Mail, postmark unreadable" }).click();
    await dialog.getByRole("button", { name: "Record cancellation" }).click();
    await expect(page.getByText("unreadable, honoured as on time", { exact: true })).toBeVisible();
    const read = (await ok("GET", `/api/projects/${jobC}/agreement`, undefined, 200)).agreement;
    expect(read.cancellation).toMatchObject({ postmark: "unreadable", customerSentAt: null, method: "mail" });
    await expect(page.getByText("not known: the postmark cannot be read")).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("the General contractor reads the clocks and the hold with no amount and no button; Sales read them and change nothing", async ({ browser }) => {
  const g = await signedIn(browser, gc, 6);
  try {
    await g.page.goto(`/projects/${jobA}/agreement`);
    await expect(g.page.getByRole("heading", { name: "Order hold", exact: true })).toBeVisible();
    await expect(g.page.getByRole("heading", { name: "Cancellation windows and order hold" })).toBeVisible();
    const text = await g.page.locator("#sv-main").innerText();
    expect(text).not.toMatch(/\$\d/);
    expect(text).not.toContain("Contract amount");
    expect(text).not.toContain("Customer’s cancellation");
    for (const name of [/Order materials/, /Owner override/, /Record a cancellation/, /Send…/, /Void/, /Prepare the agreement/, /Record /]) await expect(g.page.getByRole("button", { name })).toHaveCount(0);
  } finally {
    await g.ctx.close();
  }
  const s = await signedIn(browser, sales, 7);
  try {
    const me = await (await s.ctx.request.get("/api/me")).json();
    await inTestDb("update project set sold_by = $2 where id = $1", [jobA, me.userId]);
    await s.page.goto(`/projects/${jobA}/agreement`);
    await expect(s.page.getByRole("heading", { name: "Order hold", exact: true })).toBeVisible();
    await expect(s.page.getByText("The Owner or an Admin orders materials once the hold is released.").first()).toBeVisible();
    for (const name of [/Order materials/, /Owner override/, /Record a cancellation/, /Send…/]) await expect(s.page.getByRole("button", { name })).toHaveCount(0);
    await expect(s.page.getByText("The Owner records a cancellation.")).toBeVisible();
  } finally {
    await s.ctx.close();
  }
});

test("the Owner sends the agreement and hands it over from the delivery log; the status follows the server", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 8);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${jobD}/agreement`);
    await expect(page.getByRole("heading", { name: "Sending and delivery log" })).toBeVisible();
    await expect(page.getByText("Nothing sent yet.")).toBeVisible();
    await page.getByRole("button", { name: "Send…" }).click();
    const form = page.getByTestId("send-form");
    await form.getByRole("combobox", { name: "Agreement Example" }).selectOption({ label: "Paper, in person" });
    await form.getByRole("button", { name: "Queue for sending" }).click();
    const row = page.getByText("Agreement for signing to Agreement Example");
    await expect(row).toBeVisible();
    await expect(page.getByText("Queued", { exact: true }).first()).toBeVisible();
    // Handed over in person: the server records it sent, with no link.
    await page.getByRole("button", { name: "Record the hand-over in person" }).click();
    await expect(page.getByText("Sent", { exact: true }).first()).toBeVisible();
    const del = (await ok("GET", `/api/projects/${jobD}/deliveries`, undefined, 200)).deliveries as Array<{ purpose: string; status: string; channel: string }>;
    expect(del.filter((d) => d.purpose === "agreement")).toEqual([expect.objectContaining({ status: "sent", channel: "in_person" })]);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

/** In the test database only (the triggers set aside, as inTestDb does): the execution moved back, so both windows have ended (the t13 spec's backdateExecution, kept short). */
async function backdateExecution(agreementId: string, days: number) {
  const shift = `make_interval(days => ${Number(days)})`;
  await inTestDb(
    `update agreement set approved_at = approved_at - ${shift}, executed_at = executed_at - ${shift}, oral_notice_at = oral_notice_at - ${shift}, oral_notice_recorded_at = oral_notice_recorded_at - ${shift} where id = $1`,
    [agreementId],
  );
  await inTestDb(`update agreement_signature set signed_at_stated = signed_at_stated - ${shift}, notice_acknowledged_at = notice_acknowledged_at - ${shift}, recorded_at = recorded_at - ${shift} where agreement_id = $1`, [agreementId]);
  await inTestDb(
    `update deadline_clock set starts_at = starts_at - ${shift}, due_at = due_at - ${shift}, start_local_day = start_local_day - ${Number(days)}, due_local_day = due_local_day - ${Number(days)},
            rule = case when rule ? 'days' then jsonb_set(rule, '{days}', (select coalesce(jsonb_agg(jsonb_set(d, '{day}', to_jsonb(to_char((d ->> 'day')::date - ${Number(days)}, 'YYYY-MM-DD'))) order by n), '[]'::jsonb) from jsonb_array_elements(rule -> 'days') with ordinality as x (d, n))) else rule end
      where agreement_id = $1`,
    [agreementId],
  );
}

// A33d2: the one end-to-end rule the old t13 spec held and no other spec does: after both windows ended (the mail grace being unset), only the Owner override releases the hold, with a reason, and orders open.
test("after both windows have ended the Owner override is offered, releases the hold with a reason, and the order gate opens", async ({ browser }) => {
  const job = await executedProject(5);
  const read0 = (await ok("GET", `/api/projects/${job}/agreement`, undefined, 200)).agreement;
  await backdateExecution(read0.id, 14);
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    await page.goto(`/projects/${job}/agreement`);
    await expect(page.getByRole("button", { name: "Order materials" })).toBeDisabled();
    await expect(page.getByText("Mail grace is not set (CLK-6), so the release time is unknown").first()).toBeVisible();
    await page.getByRole("button", { name: "Owner override…" }).click();
    const dialog = page.getByRole("dialog", { name: /Owner override of the hold/ });
    await dialog.getByRole("button", { name: "Release with an Owner override" }).click();
    await expect(dialog.getByText("Enter why the hold is released now.")).toBeVisible();
    await dialog.locator("#pg-f-why").fill("Synthetic: both windows ended; the customer confirmed no cancellation");
    await dialog.getByRole("button", { name: "Release with an Owner override" }).click();
    await expect(page.getByText("Hold released by an Owner override; work commenced recorded.").first()).toBeVisible();
    expect((await ok("GET", `/api/projects/${job}/order-gate`, undefined, 200)).allowed).toBe(true);
    expect((await ok("GET", `/api/projects/${job}/agreement`, undefined, 200)).agreement.hold.status).toBe("released");
  } finally {
    await ctx.close();
  }
});

// A33d2 (was t13-agreement, "Crew are sent away and refused"): the Crew role has no Agreement page; the address sends them to their own page and the API refuses.
test("Crew are sent to their own page from the agreement address, and the API refuses them", async ({ browser }) => {
  const c = await signedIn(browser, crew, 10);
  try {
    await c.page.goto(`/projects/${jobA}/agreement`);
    await expect(c.page).toHaveURL(/\/crew$/);
    expect((await c.ctx.request.get(`/api/projects/${jobA}/agreement`)).status()).toBe(403);
    expect((await c.ctx.request.get(`/api/projects/${jobA}/deliveries`)).status()).toBe(403);
  } finally {
    await c.ctx.close();
  }
});

// A33d2 (was t13-agreement, "Revoking the link withdraws it"): the Owner withdraws a customer link from the delivery log, and the customer's own page then says it was withdrawn.
test("the Owner revokes a customer link from the delivery log, and the link page shows it withdrawn", async ({ browser }) => {
  const job = await approvedProject(6);
  await prepareByApi(job);
  const read = await ok("GET", `/api/projects/${job}/agreement`, undefined, 200);
  const ag = read.agreement as { id: string; versionId: string };
  const contact = read.contacts[0] as { projectContactId: string; contactId: string; points: Array<{ id: string; kind: string }> };
  await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: job, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
  const queued = await ok("POST", "/api/deliveries", { idempotencyKey: randomUUID(), mode: "manual", purpose: "agreement", versionId: ag.versionId, agreementId: ag.id, linkExpiresOn: centralDay(7), recipients: [{ projectContactId: contact.projectContactId, channel: "sms_carson_phone", contactPointId: contact.points.find((x) => x.kind === "phone")!.id }] });
  const handed = await ok("POST", `/api/deliveries/${queued.deliveries[0].id}/handoff`, {}, 200);
  const token = /#t=([A-Za-z0-9_-]+)/.exec((handed.message ?? handed.uri ?? "") as string)?.[1];
  expect(token, JSON.stringify(handed)).toBeTruthy();
  await ok("POST", `/api/deliveries/${queued.deliveries[0].id}/outcome`, { outcome: "sent", sentAt: new Date().toISOString(), revision: handed.delivery.revision }, 200);

  const { ctx, page } = await signedIn(browser, owner, 11);
  const customer = await browser.newContext({ baseURL, extraHTTPHeaders: client(12) });
  try {
    // Before the revoke the link opens.
    const before = await customer.newPage();
    await before.goto(`/l#t=${token}`);
    await expect(before.getByRole("heading", { level: 1 })).not.toHaveText("This link was withdrawn by your contractor.");
    await expect(before.getByRole("button", { name: "I agree" })).toBeVisible();
    await page.goto(`/projects/${job}/agreement`);
    await expect(page.getByText(/Link works until the end of/)).toBeVisible();
    await page.getByRole("button", { name: "Revoke link…" }).click();
    const dialog = page.getByRole("dialog", { name: /Withdraw the link/ });
    await dialog.getByRole("button", { name: "Withdraw the link", exact: true }).click();
    await expect(dialog.locator("#kit-e-text")).toHaveText("Enter a reason.");
    await dialog.getByLabel("Why the link is withdrawn").fill("Synthetic: sent to the wrong phone");
    await dialog.getByRole("button", { name: "Withdraw the link", exact: true }).click();
    await expect(page.getByText("Link revoked", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Revoke link…" })).toHaveCount(0);
    // The customer's page, opened fresh with no session: withdrawn.
    const after = await customer.newPage();
    await after.goto(`/l#t=${token}`);
    await expect(after.getByRole("heading", { level: 1 })).toHaveText("This link was withdrawn by your contractor.");
  } finally {
    await customer.close();
    await ctx.close();
  }
});

// A33d2 (every control of the page driven once, so a wiring slip such as the dropped delivery target cannot hide): each test below clicks a control and reads the server and the page after it.

/** A prepared agreement, delivered by text (queued by the API); the e-records consent is on file. Returns the job and the delivery. */
async function queuedText(offset: number, purpose: "agreement" | "reminder" = "agreement"): Promise<{ job: string; delivery: string }> {
  const job = await approvedProject(offset);
  await prepareByApi(job);
  const read = await ok("GET", `/api/projects/${job}/agreement`, undefined, 200);
  const ag = read.agreement as { id: string; versionId: string };
  const contact = read.contacts[0] as { projectContactId: string; contactId: string; points: Array<{ id: string; kind: string }> };
  await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: job, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
  const queued = await ok("POST", "/api/deliveries", { idempotencyKey: randomUUID(), mode: "manual", purpose, versionId: ag.versionId, agreementId: ag.id, linkExpiresOn: centralDay(7), recipients: [{ projectContactId: contact.projectContactId, channel: "sms_carson_phone", contactPointId: contact.points.find((x) => x.kind === "phone")!.id }] });
  return { job, delivery: queued.deliveries[0].id as string };
}
const deliveryOf = async (job: string, id: string) => ((await ok("GET", `/api/projects/${job}/deliveries`, undefined, 200)).deliveries as Array<{ id: string; status: string; purpose: string; failedReason: string | null; created: { name: string | null } | null }>).find((d) => d.id === id)!;

test("the Owner approves a draft reminder from the log: it is queued, and the hand-over is then offered", async ({ browser }) => {
  const { job, delivery } = await queuedText(10, "reminder");
  expect((await deliveryOf(job, delivery)).status).toBe("draft");
  const { ctx, page } = await signedIn(browser, owner, 12);
  try {
    await page.goto(`/projects/${job}/agreement`);
    await expect(page.getByText("Reminder to Agreement Example")).toBeVisible();
    await page.getByRole("button", { name: "Approve the reminder" }).click();
    await expect.poll(async () => (await deliveryOf(job, delivery)).status).toBe("queued");
    await expect(page.getByText("Queued", { exact: true }).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Approve the reminder" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Prepare the text for Carson's phone" })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("'When was it sent?': the Owner hands a text over, records an earlier send time, and the row reads Sent", async ({ browser }) => {
  const { job, delivery } = await queuedText(11);
  const { ctx, page } = await signedIn(browser, owner, 13);
  try {
    await page.goto(`/projects/${job}/agreement`);
    await page.getByRole("button", { name: "Prepare the text for Carson's phone" }).click();
    await expect.poll(async () => (await deliveryOf(job, delivery)).status).toBe("handed");
    // A typed time must fall after the hand-off, and the person types minutes: the next minute starts first.
    await page.waitForTimeout(61_000 - (Date.now() % 60_000));
    await page.getByRole("button", { name: "It was sent earlier" }).click();
    const dialog = page.getByRole("dialog", { name: /When was it sent/ });
    await dialog.getByRole("button", { name: "Record", exact: true }).click();
    await expect(dialog.locator("#kit-e-text")).not.toHaveText("");
    await dialog.locator("#kit-f-text").fill(centralNow());
    await dialog.getByRole("button", { name: "Record", exact: true }).click();
    await expect(page.getByText("Marked sent.").first()).toBeVisible();
    await expect.poll(async () => (await deliveryOf(job, delivery)).status).toBe("sent");
    await expect(page.getByText("Sent", { exact: true }).first()).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("Mark failed and Queue another copy: an executed copy sent by text is handed over, marked failed with a reason, and another is queued", async ({ browser }) => {
  const job = await executedProject(12, "sms");
  const before = (await ok("GET", `/api/projects/${job}/deliveries`, undefined, 200)).deliveries as Array<{ id: string; purpose: string; status: string }>;
  const copy = before.find((d) => d.purpose === "executed_copy")!;
  expect(copy.status).toBe("queued");
  const { ctx, page } = await signedIn(browser, owner, 14);
  try {
    await page.goto(`/projects/${job}/agreement`);
    await page.getByRole("button", { name: "Prepare the text for Carson's phone" }).click();
    await expect.poll(async () => (await deliveryOf(job, copy.id)).status).toBe("handed");
    await page.getByRole("button", { name: "Mark failed", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: /Mark failed/ });
    await dialog.getByRole("button", { name: "Mark failed", exact: true }).click();
    await expect(dialog.locator("#kit-e-text")).toHaveText("Say what happened.");
    await dialog.locator("#kit-f-text").fill("Synthetic: the phone was off");
    await dialog.getByRole("button", { name: "Mark failed", exact: true }).click();
    await expect(page.getByText("Marked failed.").first()).toBeVisible();
    expect(await deliveryOf(job, copy.id)).toMatchObject({ status: "failed", failedReason: "Synthetic: the phone was off" });
    await expect(page.getByText("Failed: Synthetic: the phone was off")).toBeVisible();
    // Queue another copy (in person): a new executed-copy row is queued for the same signer.
    await page.getByRole("button", { name: "Queue another copy" }).click();
    await expect(page.getByText("Another executed copy queued.").first()).toBeVisible();
    const after = (await ok("GET", `/api/projects/${job}/deliveries`, undefined, 200)).deliveries as Array<{ id: string; purpose: string; status: string; channel: string }>;
    expect(after.filter((d) => d.purpose === "executed_copy")).toHaveLength(2);
    expect(after.find((d) => d.purpose === "executed_copy" && d.id !== copy.id)).toMatchObject({ status: "queued", channel: "in_person" });
    await expect(page.getByRole("button", { name: "Queue another copy" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("the cancellation sheet stores the file the Owner chooses with the record", async ({ browser }) => {
  const job = await executedProject(13);
  const { ctx, page } = await signedIn(browser, owner, 15);
  try {
    await page.goto(`/projects/${job}/agreement`);
    await page.getByRole("button", { name: "Record a cancellation…" }).click();
    const dialog = page.getByRole("dialog", { name: /Record a cancellation/ });
    await dialog.locator("#pg-f-sent").fill(centralNow());
    await dialog.locator("#pg-f-arrived").fill(centralNow());
    await dialog.locator("#pg-f-how").getByRole("button", { name: "Hand delivery" }).click();
    await dialog.locator("#pg-f-file").setInputFiles({ name: "cancellation.pdf", mimeType: "application/pdf", buffer: PDF() });
    await expect(dialog.getByText(/cancellation\.pdf/)).toBeVisible();
    await dialog.getByRole("button", { name: "Record cancellation" }).click();
    await expect(page.getByText("Cancelled by the customer", { exact: true }).first()).toBeVisible();
    const read = (await ok("GET", `/api/projects/${job}/agreement`, undefined, 200)).agreement as { id: string; state: string };
    expect(read.state).toBe("cancelled");
    const { rows } = await db.query("select a.cancellation_file_id, f.purpose from agreement a left join agreement_return_file f on f.id = a.cancellation_file_id where a.id = $1", [read.id]);
    expect(rows[0]).toMatchObject({ purpose: "cancellation" });
    expect(rows[0].cancellation_file_id).toBeTruthy();
  } finally {
    await ctx.close();
  }
});

test("after a cancellation the Owner moves the job to Lost & Dead from the page, and the job is retired", async ({ browser }) => {
  const job = await executedProject(15);
  const ag = (await ok("GET", `/api/projects/${job}/agreement`, undefined, 200)).agreement as { id: string; revision: number };
  const at = new Date(Date.now() - 60_000).toISOString();
  await ok("POST", `/api/agreements/${ag.id}/cancellation`, { customerSentAt: at, receivedAt: at, method: "hand_delivery", revision: ag.revision }, 200);
  const { ctx, page } = await signedIn(browser, owner, 16);
  try {
    await page.goto(`/projects/${job}/agreement`);
    await page.getByRole("button", { name: "Move to Lost & Dead…" }).click();
    const dialog = page.getByRole("dialog", { name: /Retire the job/ });
    await dialog.getByRole("button", { name: "Retire", exact: true }).click();
    await expect(dialog.getByText("Choose a reason.")).toBeVisible();
    await dialog.locator("[data-kit-reason]").first().click();
    await dialog.getByRole("button", { name: "Retire", exact: true }).click();
    await expect(page.getByText("The job was moved to Lost & Dead.").first()).toBeVisible();
    expect((await ok("GET", `/api/projects/${job}`, undefined, 200)).status).toBe("retired");
    await expect(page.getByRole("button", { name: "Move to Lost & Dead…" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("Sales hand over an approved agreement on their own job: they queue it for the Owner, who then sees it waiting", async ({ browser }) => {
  const job = await approvedProject(14);
  await prepareByApi(job);
  const s = await signedIn(browser, sales, 17);
  try {
    const me = await (await s.ctx.request.get("/api/me")).json();
    await inTestDb("update project set sold_by = $2 where id = $1", [job, me.userId]);
    await s.page.goto(`/projects/${job}/agreement`);
    await s.page.getByRole("button", { name: "Send…" }).click();
    const form = s.page.getByTestId("send-form");
    // The agreement only: no reminder to choose, and the words say who approves it.
    await expect(form.getByLabel("What")).toHaveCount(0);
    await expect(form.getByText("The Owner or an Admin approves this and hands it over.")).toBeVisible();
    await form.getByRole("combobox", { name: "Agreement Example" }).selectOption({ label: "Paper, in person" });
    await form.getByRole("button", { name: "Queue for sending" }).click();
    await expect(s.page.getByText("Agreement for signing to Agreement Example")).toBeVisible();
    await expect(s.page.getByText("Queued", { exact: true }).first()).toBeVisible();
    // Sales approve, hand off and record nothing: the row has no control for them.
    for (const name of [/hand-over in person/, /Approve/, /Mark/, /sent earlier/, /Revoke/]) await expect(s.page.getByRole("button", { name })).toHaveCount(0);
    const rows = (await ok("GET", `/api/projects/${job}/deliveries`, undefined, 200)).deliveries as Array<{ purpose: string; status: string; created: { name: string | null } | null }>;
    expect(rows.filter((d) => d.purpose === "agreement")).toEqual([expect.objectContaining({ status: "queued", created: expect.objectContaining({ name: "A33d estimator" }) })]);
  } finally {
    await s.ctx.close();
  }
  const o = await signedIn(browser, owner, 18);
  try {
    await o.page.goto(`/projects/${job}/agreement`);
    await expect(o.page.getByText("Agreement for signing to Agreement Example")).toBeVisible();
    await expect(o.page.getByText("Queued for sending by A33d estimator")).toBeVisible();
    await expect(o.page.getByRole("button", { name: "Record the hand-over in person" })).toBeVisible();
  } finally {
    await o.ctx.close();
  }
});
