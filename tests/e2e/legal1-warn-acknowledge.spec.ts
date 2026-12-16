import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// Legal 1 (docs/spec/acknowledge.md; Carson, 2026-12-16: "I want an acknowledge button but nevers stops you. Only warns with acknowledge"): a legal rule warns, the person presses Acknowledge, and the action goes through.
//   (a) A Missoula job (its rule set is not set): the Agreement tab warns and shows the federal reminder; Acknowledge, then Prepare; the job is signed and executed (the API stands in for the signing steps); the tab reads
//       "Federal rule only: ..." and the state window "not set"; a deposit is recorded; the Owner's override on the screen asks to acknowledge the open window, and after Acknowledge the hold is released and orders open.
//   (b) A South Dakota job the same way: the override before the windows end asks to acknowledge `windows_open`, then releases the hold. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 300_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("legal1-warn-acknowledge");
const stamp = Date.now();

interface Login {
  email: string;
  password: string;
}
interface World {
  login: Login;
  api: APIRequestContext;
  userId: string;
  zone: string;
  city: string;
  point: { lat: number; lng: number };
  /** The browser's client number (a distinct address). */
  browserN: number;
}
let baseURL = "";
let db: pg.Pool;
let mt: World;
let sd: World;

const PDF = () => Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
const dayIn = (zone: string): string => new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());

async function call(w: World, method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await w.api.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}
async function ok(w: World, method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(w, method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

/** A company with its Owner, signed in through the API: the Missoula one has an area whose rules are not set, the other has no area (South Dakota's rules). */
async function boot(tag: string, areaArgs: string[], n: number, zone: string, city: string, point: { lat: number; lng: number }, state: string): Promise<World> {
  const login = { email: `legal1-${tag}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", `E2E Legal1 ${tag}`, "--email", login.email, "--name", `Legal1 ${tag} Owner`, ...areaArgs], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(n) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(n + 1) } });
  expect((await api.post("/api/auth/sign-in/email", { data: login })).ok()).toBe(true);
  const w: World = { login, api, userId: "", zone, city, point, browserN: n + 2 };
  w.userId = (await ok(w, "GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok(w, "GET", "/api/company", undefined, 200);
  await ok(w, "PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: `200 Example St, ${city}, ${state}` }, 200);
  await ok(w, "PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  return w;
}

/** A Project with one synthetic owner contact, a measured roof and an approved typed price. */
async function approvedProject(w: World, offset: number): Promise<string> {
  const n = (stamp % 1000) * 10 + 900 + offset;
  const created = await ok(w, "POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: "2026-12-20",
    contact: { name: "Ack Example", phone: "605-555-0492", consentText: true, email: `ack.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Warning Ave`, city: w.city, lat: w.point.lat, lng: w.point.lng, locationSource: "manual_pin" },
  });
  const id = created.project.id as string;
  const m = await ok(w, "GET", `/api/projects/${id}/measurements`, undefined, 200);
  const house = (await ok(w, "POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sec = (await ok(w, "POST", `/api/structures/${house}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  await ok(w, "POST", `/api/projects/${id}/measurements`, { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" });
  const v = (await ok(w, "POST", `/api/projects/${id}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } })).version as { id: string };
  const d = await ok(w, "GET", `/api/quote-versions/${v.id}`, undefined, 200);
  await ok(w, "POST", `/api/quote-versions/${v.id}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
  return id;
}

/** In the test database only: the triggers set aside for one transaction. */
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

/** The prepared agreement signed and executed through the routes the old screen used (handed over in person, signed paper, acknowledgment, oral notice, Execute). A warning not yet acknowledged is answered 409 and acknowledged here. */
async function signAndExecute(w: World, id: string): Promise<string> {
  const read = await ok(w, "GET", `/api/projects/${id}/agreement`, undefined, 200);
  const ag = read.agreement as { id: string; versionId: string; hashes: { contract: string; notice: string } };
  const contact = read.contacts[0] as { projectContactId: string };
  const queued = await ok(w, "POST", "/api/deliveries", { idempotencyKey: randomUUID(), mode: "manual", purpose: "agreement", versionId: ag.versionId, agreementId: ag.id, recipients: [{ projectContactId: contact.projectContactId, channel: "in_person" }] });
  await ok(w, "POST", `/api/deliveries/${queued.deliveries[0].id}/handoff`, {}, 200);
  const bytes = PDF();
  const up = await w.api.fetch(`/api/agreements/${ag.id}/returns?purpose=signature`, { method: "POST", headers: { "content-type": "application/pdf", "x-rooftec-sha256": createHash("sha256").update(bytes).digest("hex") }, data: bytes });
  expect(up.status(), await up.text()).toBe(201);
  const at = new Date().toISOString();
  await ok(w, "POST", `/api/agreements/${ag.id}/signatures`, { idempotencyKey: randomUUID(), projectContactId: contact.projectContactId, method: "paper_in_person", returnedFileId: (await up.json()).file.id, signedAtStated: at, noticeAcknowledgedAt: at, contractSha256: ag.hashes.contract, noticeSha256: ag.hashes.notice });
  const rev = (await ok(w, "GET", `/api/projects/${id}/agreement`, undefined, 200)).agreement.revision as number;
  await ok(w, "POST", `/api/agreements/${ag.id}/oral-notice`, { givenAt: new Date().toISOString(), givenBy: w.userId, revision: rev }, 200);
  // The price-hold days are unset (CLK-10) in a fresh company: the test database sets them.
  await inTestDb("update estimate_version set hold_days = 30, valid_until = (now() at time zone 'America/Chicago')::date + 30 where id = $1", [ag.versionId]);
  const rev2 = (await ok(w, "GET", `/api/projects/${id}/agreement`, undefined, 200)).agreement.revision as number;
  const body = { idempotencyKey: randomUUID(), revision: rev2, executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }] };
  const first = await call(w, "POST", `/api/agreements/${ag.id}/execute`, body);
  if (first.status === 409 && first.body.error === "acknowledge_required") {
    const prints = (first.body.warnings as Array<{ fingerprint: string }>).map((x) => x.fingerprint);
    await ok(w, "POST", `/api/agreements/${ag.id}/execute`, { ...body, acknowledge: prints }, 200);
  } else expect(first.status, JSON.stringify(first.body)).toBe(200);
  return ag.id;
}

async function signedIn(browser: Browser, w: World) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: client(w.browserN), timezoneId: w.zone });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: w.login, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  mt = await boot("mt", ["--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45"], 1, "America/Denver", "Missoula", { lat: 46.872, lng: -113.994 }, "MT");
  sd = await boot("sd", [], 5, "America/Chicago", "Sioux Falls", { lat: 43.55, lng: -96.74 }, "SD");
});

test.afterAll(async () => {
  await mt?.api.dispose();
  await sd?.api.dispose();
  await db?.end();
});

/** The Owner's override on the screen: the reason, then the warnings that ask to be acknowledged, then the release. */
async function overrideOnScreen(page: import("@playwright/test").Page, w: World, id: string) {
  await page.goto(`/projects/${id}/agreement`);
  await expect(page.getByRole("button", { name: "Order materials" })).toBeDisabled();
  await page.getByRole("button", { name: "Owner override…" }).click();
  const dialog = page.getByRole("dialog", { name: /Owner override of the hold/ });
  await dialog.locator("#pg-f-why").fill("Synthetic: the customer confirmed no cancellation");
  await dialog.getByRole("button", { name: "Release with an Owner override" }).click();
  // The server asks to acknowledge the open window first: nothing is written, the sheet closes and the warning shows with its button.
  const warning = page.locator('[data-warning="legal.hold.windows_open"]');
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("The cancellation windows have not both ended, or one is not set.");
  expect((await ok(w, "GET", `/api/projects/${id}/order-gate`, undefined, 200)).allowed).toBe(false);
  await warning.getByRole("button", { name: "Acknowledge" }).click();
  await expect(page.getByText("Hold released by an Owner override; work commenced recorded.").first()).toBeVisible();
  expect((await ok(w, "GET", `/api/projects/${id}/order-gate`, undefined, 200)).allowed).toBe(true);
  const read = (await ok(w, "GET", `/api/projects/${id}/agreement`, undefined, 200)).agreement;
  expect(read.hold).toMatchObject({ status: "released", released: { kind: "owner_override" } });
  // The acknowledgment is on record, with who pressed it (the read keeps it, acknowledged, after the hold is released).
  const { rows } = await db.query<{ acknowledged_by: string }>("select acknowledged_by from warning_ack where project_id = $1 and warning_key = 'legal.hold.windows_open'", [id]);
  expect(rows.map((r) => r.acknowledged_by)).toEqual([w.userId]);
  expect((await ok(w, "GET", `/api/projects/${id}/agreement`, undefined, 200)).warnings).toEqual(expect.arrayContaining([expect.objectContaining({ key: "legal.hold.windows_open", acknowledged: expect.objectContaining({ by: expect.any(String) }) })]));
}

test("(a) a Missoula job: the warning and the federal reminder, Acknowledge, Prepare, sign, execute, a deposit, the override, orders open", async ({ browser }) => {
  const id = await approvedProject(mt, 0);
  const { ctx, page } = await signedIn(browser, mt);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto(`/projects/${id}/agreement`);
    const warning = page.locator('[data-warning="legal.rule_set_unknown"]');
    await expect(warning).toContainText("Montana rules not set: cancellation dates aren't tracked for this job.");
    await expect(page.getByText("Federal rule (FTC Cooling-Off Rule, 16 CFR 429): the customer may cancel until midnight of the third business day after signing.")).toBeVisible();
    await expect(page.getByText("State right to cancel", { exact: true })).toBeVisible();
    // Prepare is offered, never withheld. The warning is acknowledged first; the press goes with the Prepare request.
    await warning.getByRole("button", { name: "Acknowledge" }).click();
    // A press no request has recorded yet says so; it is not "acknowledged by" anyone until Prepare carries it.
    await expect(warning).toContainText("Acknowledged: recorded when you go ahead.");
    await expect(warning).not.toContainText("Acknowledged by");
    await page.getByRole("button", { name: "Prepare the agreement…" }).click();
    const dialog = page.getByRole("dialog", { name: /Prepare the agreement/ });
    await dialog.getByRole("button", { name: "Prepare", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Signers" })).toBeVisible();
    const prepared = await ok(mt, "GET", `/api/projects/${id}/agreement`, undefined, 200);
    expect(prepared.agreement).toMatchObject({ state: "approved", ruleSet: "unknown" });
    expect(prepared.warnings).toMatchObject([{ key: "legal.rule_set_unknown", acknowledged: { by: expect.any(String) } }]);
    await expect(page.locator('[data-warning="legal.rule_set_unknown"]')).toContainText(/Acknowledged by Legal1 mt Owner, /);

    const agreementId = await signAndExecute(mt, id);
    await page.reload();
    await expect(page.getByText(/Federal rule only: the customer may cancel until .+\./)).toBeVisible();
    await expect(page.getByText("State right to cancel", { exact: true })).toBeVisible();
    await expect(page.getByText("not set", { exact: true }).first()).toBeVisible();
    await expect(page.locator('[data-warning="legal.rule_set_unknown"]')).toContainText("Montana rules not set");
    const view = (await ok(mt, "GET", `/api/projects/${id}/agreement`, undefined, 200)).agreement;
    expect(view).toMatchObject({ ruleSet: "unknown", federal: { rule: "federal rule only" }, hold: { status: "held", canOverride: true } });

    // A recorded deposit. A payment's day is read in the AGREEMENT's zone, which is the company's (CLK-1: Chicago here), not the Missoula area's: between 06:00 and 07:00 UTC in winter the two dates differ.
    await ok(mt, "POST", `/api/agreements/${agreementId}/payment-schedules`, {
      idempotencyKey: randomUUID(), deposit: "3000.00", progress: "3000.00", final: "3250.00", dueUpon: { deposit: "At signing", progress: "At material delivery", final: "At completion" },
    });
    await ok(mt, "POST", `/api/agreements/${agreementId}/payments`, { idempotencyKey: randomUUID(), kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: dayIn("America/Chicago"), tender: "Check 1042" });
    const paid = (await ok(mt, "GET", `/api/projects/${id}/payments`, undefined, 200)).events as Array<{ kind: string; installment: string }>;
    expect(paid.some((e) => e.kind === "settled" && e.installment === "deposit")).toBe(true);

    // On to production: the override, with its acknowledgment, releases the hold and orders open.
    await overrideOnScreen(page, mt, id);
    await page.goto(`/projects/${id}/production`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Warning Ave");
    await expect(page).toHaveURL(/\/production$/);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("(b) a South Dakota job: the override before the windows end asks to acknowledge the open window, then releases the hold", async ({ browser }) => {
  const id = await approvedProject(sd, 1);
  const page0 = await ok(sd, "GET", `/api/projects/${id}/agreement`, undefined, 200);
  expect(page0.ruleSet).toMatchObject({ known: true, key: "SD" });
  expect(page0.warnings).toEqual([]);
  await ok(sd, "POST", `/api/quote-versions/${page0.eligibleVersions[0].id}/agreements`, {
    idempotencyKey: randomUUID(), signers: [{ projectContactId: (page0.contacts[0] as { projectContactId: string }).projectContactId, relationship: "owner" }], paperOfRecord: "rooftec_pdf", ownerCheck: null,
  });
  await signAndExecute(sd, id);
  const view = (await ok(sd, "GET", `/api/projects/${id}/agreement`, undefined, 200)).agreement;
  expect(view).toMatchObject({ ruleSet: "SD", federal: null, hold: { status: "held", canOverride: true } });
  const { ctx, page } = await signedIn(browser, sd);
  try {
    await page.goto(`/projects/${id}/agreement`);
    // South Dakota's own wording is unchanged.
    await expect(page.getByText(/Cancellation windows open: SD until/)).toBeVisible();
    await expect(page.getByText("SD right to cancel", { exact: true })).toBeVisible();
    await expect(page.getByText(/Federal rule only/)).toHaveCount(0);
    await overrideOnScreen(page, sd, id);
  } finally {
    await ctx.close();
  }
});
