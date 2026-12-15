import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// owner6: a customer's cancellation sent after both windows ended, on a storm job (answers unanswered, so the storm notice is required), is kept as a late request, not a cancellation. On the real
// Agreement page the Owner answers the insurer question ("No denial in those 72 hours"), records the cancellation through the page's own sheet, sees the request with the agreement still executed,
// holds to the contract, then releases the customer with the costs kept; the agreement is then cancelled. Seeding, sign-in and the backdating follow tests/e2e/a33d-agreement.spec.ts. Synthetic data only.
// Needs DATABASE_URL (CI's e2e job starts PostgreSQL with PostGIS).
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 300_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("owner6-late-cancellation");
const stamp = Date.now();

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let ownerApi: APIRequestContext;
let ownerUserId = "";
let db: pg.Pool;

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

/** The agreement of a project, prepared through the API with no storm or insurance answer (unknown counts as yes for the storm notice). */
async function prepareByApi(id: string): Promise<string> {
  const page0 = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string };
  const prepared = await ok("POST", `/api/quote-versions/${page0.eligibleVersions[0].id}/agreements`, { idempotencyKey: randomUUID(), signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf", ownerCheck: null });
  return prepared.agreement.id as string;
}

const PDF = () => Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");

/** A job executed through the API: handed over in person, signed paper and acknowledgment, the oral notice, then Execute. */
async function executedProject(offset: number): Promise<string> {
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
  await ok("POST", `/api/agreements/${ag.id}/execute`, { idempotencyKey: randomUUID(), revision: rev2, executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }] }, 200);
  return id;
}

/** In the test database only (the triggers set aside): the execution moved back, so both windows have ended (a33d's backdateExecution). */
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

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `owner6-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Owner6 Roofing", "--email", owner.email, "--name", "Owner6 Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  await anon.dispose();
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

test("a cancellation sent after both windows on a storm job is a late request; the Owner holds, then releases with the costs kept", async ({ browser }) => {
  const job = await executedProject(0);
  const read0 = (await ok("GET", `/api/projects/${job}/agreement`, undefined, 200)).agreement as { id: string; state: string; notices: { kinds: string[] } };
  expect(read0.notices.kinds).toContain("storm_notice");
  await backdateExecution(read0.id, 14);

  const { ctx, page } = await signedIn(browser, owner, 3);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${job}/agreement`);

    // The insurer question shows on the real read (executed, storm notice required, both windows ended); the Owner answers "no denial".
    const question = page.getByTestId("insurer-denial");
    await expect(question).toBeVisible();
    await expect(question).toContainText("did the insurer deny the claim");
    await question.getByRole("radio", { name: /No denial in those 72 hours/ }).check();
    await expect(question.getByRole("radio", { name: /No denial in those 72 hours/ })).toBeChecked();

    // The page's own cancellation sheet, with a sent time after both windows.
    await page.getByRole("button", { name: "Record a cancellation…" }).click();
    const dialog = page.getByRole("dialog", { name: /Record a cancellation/ });
    await dialog.locator("#pg-f-sent").fill(centralNow());
    await dialog.locator("#pg-f-arrived").fill(centralNow());
    await dialog.locator("#pg-f-how").getByRole("button", { name: "Hand delivery" }).click();
    await dialog.getByRole("button", { name: "Record cancellation" }).click();

    // Kept as a late request: the agreement stays executed.
    const panel = page.getByRole("region", { name: "Late cancellation request" });
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Waiting for the Owner’s decision")).toBeVisible();
    await expect(panel.getByText(/no insurer denial reached the customer in the 72 hours before/)).toBeVisible();
    await expect(page.getByText("Cancelled by the customer", { exact: true })).toHaveCount(0);
    const afterRecord = (await ok("GET", `/api/projects/${job}/agreement`, undefined, 200)).agreement;
    expect(afterRecord.state).toBe("executed");
    expect(afterRecord.cancellationRequests).toHaveLength(1);
    expect(afterRecord.cancellationRequests[0]).toMatchObject({ insurerDenial: "none_within_72_hours", why: "sent_after_both_windows_no_insurer_denial", decisions: [] });

    // Hold to the contract: the request stays, the agreement stays executed.
    const group = panel.getByRole("group", { name: /Late cancellation request sent/ });
    await group.getByRole("button", { name: "Hold to the contract" }).click();
    await expect(group.getByText(/^Held to the contract/)).toBeVisible();
    await expect(group.getByRole("button", { name: "Hold to the contract" })).toHaveCount(0);
    expect((await ok("GET", `/api/projects/${job}/agreement`, undefined, 200)).agreement.state).toBe("executed");

    // Release the customer with the costs kept.
    await group.getByRole("button", { name: "Release the customer…" }).click();
    await group.getByLabel("Documented costs kept, in dollars (optional)").fill("1250.00");
    await group.getByLabel("Note (optional)").fill("Synthetic: materials were already delivered");
    await group.getByRole("button", { name: "Record the release" }).click();
    await expect(page.getByText("Cancelled by the customer", { exact: true }).first()).toBeVisible();
    // The request and both decisions stay on the page after the release, read only, with the costs kept.
    const after = page.getByRole("region", { name: "Late cancellation request" });
    await expect(after).toContainText("Held to the contract");
    await expect(after).toContainText("Released: documented costs kept $1,250.00");
    await expect(after.getByRole("button", { name: "Release the customer…" })).toHaveCount(0);

    // The panel ends with the executed agreement, so the release line is read from the record: costs kept 125000 cents ($1,250.00).
    const done = (await ok("GET", `/api/projects/${job}/agreement`, undefined, 200)).agreement;
    expect(done.state).toBe("cancelled");
    expect(done.cancellationRequests[0].decisions.map((d: { decision: string }) => d.decision)).toEqual(["hold", "release"]);
    expect(done.cancellationRequests[0].decisions[1]).toMatchObject({ decision: "release", costsKeptCents: "125000", note: "Synthetic: materials were already delivered" });
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});
