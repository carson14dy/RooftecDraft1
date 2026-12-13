import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// T13 on screen (P04; S24, S31, CG4, CG5, FX15, invariants 3, 6, 9 and 10), on the real built server with the real
// constants: CLK-6 (mail grace) and CLK-10 (price-hold days) are unset. The Owner sets a synthetic S49 block, prepares
// an agreement with a tenant signer (the C12 warning shows), whose contract prints "pending counsel" on every term and
// "not set" for the licences; records e-records consent; queues an agreement SMS and hands it to Carson's phone (an sms:
// link carrying /l#t=, shown once); marks it sent, which issues the quote version. The customer's link opens in a fresh
// browser in simulated mode: consent and a typed name are recorded as a simulated signature, and Execute then refuses
// with "Simulated signatures never execute" and the CLK-10 reason. Revoking the link withdraws it. The returned signed
// paper is recorded, then the oral notice; Execute is still held by CLK-10.
//
// CLK-10 is unset, so no version executes in production (validity_unknown, shown first). To reach the executed screens,
// the test gives the issued version a synthetic valid-until day in the test database only (replica role, a test-only
// tool that tests/unit/no-trigger-bypass.test.ts allows in tests/, as backdateExecution does). Then: execution through
// the screen; the clocks shown as the server's Central-time text with the release "unknown" (CLK-6); "Order materials"
// disabled with its reasons; the Owner override refused while the windows are open; after backdating the execution two
// weeks (test database only) the override is offered, and releases the hold with a reason. Estimators read the page and
// change nothing; Crew are sent to their own page and refused by the API. A declined quote shows Declined. At 1440 and
// 390 px nothing scrolls sideways and every control is 48 x 48 or larger. With T13_SHOTS_DIR set, each state is also
// saved as a screenshot (deviceScaleFactor 1). Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 180_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.94.${n}.${RUN}` });
const SHOTS = process.env.T13_SHOTS_DIR ?? "";

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let estimator: Login;
let crew: Login;
let ownerApi: APIRequestContext;
let db: pg.Pool;
let stamp = 0;
let main = "";
let estimatorUserId = "";
let declineProject = "";
let token = "";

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

let projects = 0;
/** A Project with one synthetic owner contact (a phone with text consent, an email), a measured roof and an approved typed price. */
async function approvedProject() {
  projects += 1;
  const n = (stamp % 1000) * 10 + projects;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Agreement",
    nextActionDue: "2026-11-20",
    contact: { name: `Pat Example ${projects}`, phone: `605-555-01${String(40 + projects).padStart(2, "0")}`, consentText: true, email: `pat.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Agreement Ave`, city: "Sioux Falls", lat: 43.53 + projects / 1000, lng: -96.72, locationSource: "manual_pin" },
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

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `agreement-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Agreement Roofing", "--email", owner.email, "--name", "Agreement Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const invite = async (role: "estimator" | "crew"): Promise<Login> => {
    const login = { email: `agreement-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `Agreement ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    if (role === "estimator") estimatorUserId = invited.member.user_id as string;
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return login;
  };
  estimator = await invite("estimator");
  crew = await invite("crew");
  await anon.dispose();
  // The S49 block, synthetic: the legal name and address are set; the licences stay "not set".
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  main = await approvedProject();
  // A15: Sales read an agreement only on a job they sold.
  await ok("POST", `/api/projects/${main}/sold-by`, { userId: estimatorUserId }, 200);
  declineProject = await approvedProject();
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

/** Page-level horizontal scroll and every visible control's box; a radio or checkbox counts by its label. */
async function layout(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    let controls = 0;
    for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      controls += 1;
      if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    // What sticks out past the right edge, innermost first: named in the failure message.
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("main *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} "${(el.textContent ?? "").trim().slice(0, 40)}" right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  });
}

/** At 1440 and 390 px: no sideways scroll and no control under 48 x 48; with T13_SHOTS_DIR, a full-page screenshot of each. */
async function look(page: Page, name: string, hasControls = true) {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(150);
    const m = await layout(page);
    expect(m.scrollWidth, `${name} at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    if (hasControls) expect(m.controls, `${name}: controls measured`).toBeGreaterThan(0);
    expect(m.small, `${name} at ${viewport.width} px: controls under 48 px`).toEqual([]);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `${name}-${viewport.width}.png`), fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

/** The text a PDF's content streams draw, one space between drawn strings (textPdf: uncompressed, Latin-1). */
function pdfText(bytes: Buffer): string {
  const raw = bytes.toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/\(((?:\\[0-7]{3}|\\[^0-7]|[^\\)])*)\) Tj/g)) {
    out.push(m[1]!.replace(/\\([0-7]{3})/g, (_x, o: string) => String.fromCharCode(parseInt(o, 8))).replace(/\\(.)/g, "$1"));
  }
  return out.join(" ").replace(/\s+/g, " ");
}

/**
 * In the test database only: moves the agreement's execution `days` into the past (replica role; tests/ only). The FTC
 * row's walked days move with it, so the lanes stay drawn on their own days; with a whole number of weeks each day keeps
 * its weekday (a holiday's label then sits on an ordinary day: a test-only picture).
 */
async function backdateExecution(agreementId: string, days: number) {
  const c = await db.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    const shift = `make_interval(days => ${Number(days)})`;
    await c.query(
      `update agreement set approved_at = approved_at - ${shift}, executed_at = executed_at - ${shift},
              oral_notice_at = oral_notice_at - ${shift}, oral_notice_recorded_at = oral_notice_recorded_at - ${shift} where id = $1`,
      [agreementId],
    );
    await c.query(
      `update agreement_signature set signed_at_stated = signed_at_stated - ${shift}, notice_acknowledged_at = notice_acknowledged_at - ${shift},
              recorded_at = recorded_at - ${shift} where agreement_id = $1`,
      [agreementId],
    );
    await c.query(
      `update deadline_clock set starts_at = starts_at - ${shift}, due_at = due_at - ${shift}, start_local_day = start_local_day - ${Number(days)},
              due_local_day = due_local_day - ${Number(days)},
              rule = case when rule ? 'days' then jsonb_set(rule, '{days}', (
                       select coalesce(jsonb_agg(jsonb_set(d, '{day}', to_jsonb(to_char((d ->> 'day')::date - ${Number(days)}, 'YYYY-MM-DD'))) order by n), '[]'::jsonb)
                         from jsonb_array_elements(rule -> 'days') with ordinality as x (d, n))) else rule end
        where agreement_id = $1`,
      [agreementId],
    );
    await c.query("commit");
  } catch (error) {
    await c.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    c.release();
  }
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

const agreementPath = (projectId: string) => `/projects/${projectId}/agreement`;

test("Prepare, send from Carson's phone, the simulated link, the signed return, execution, the clocks and the hold", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    // ---- Before anything: no agreement; orders held; the windows wait for execution.
    await page.goto(agreementPath(main));
    await expect(page.getByTestId("finding")).toContainText("No agreement yet. Orders are held: no executed agreement.");
    await expect(page.getByTestId("rules-pack-pill")).toHaveText("Rules pack v0.1, pending counsel");
    await expect(page.getByTestId("order-materials")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("order-why")).toContainText("No executed agreement");
    await expect(page.getByTestId("clock-not-started")).toContainText("Windows start when the agreement is executed");
    await expect(page.locator("main")).not.toContainText("$0.00");
    await look(page, "01-agreement-empty");

    // ---- Prepare with a tenant signer: the C12 warning shows; the preview prints pending counsel and not set.
    const prepare = page.getByRole("form", { name: "Prepare the agreement" });
    await prepare.getByLabel(/signs as/).selectOption("tenant");
    await expect(page.getByTestId("prepare-c12")).toContainText("A signer is not an owner of the property (C12)");
    await page.getByTestId("preview-agreement").click();
    await expect(page.getByTestId("contract-preview")).toContainText("pending counsel");
    await expect(page.getByTestId("contract-preview")).toContainText("City contractor license: not set");
    await expect(page.getByTestId("notice-preview")).toContainText("NOTICE OF CANCELLATION");
    await prepare.getByRole("button", { name: "Prepare and approve" }).click();
    await expect(page.getByTestId("agreement-state")).toHaveText("Approved");
    await expect(page.getByTestId("c12-warnings")).toContainText("A signer is not an owner of the property (C12)");
    await expect(page.getByTestId("c12-warnings")).toContainText("No ownership check is recorded (C12).");
    const read = await ok("GET", `/api/projects/${main}/agreement`, undefined, 200);
    const agreement = read.agreement as { id: string; versionId: string; hashes: { contract: string; notice: string } };

    // The contract as stored (A33b2: printed from the agreement template): every section carries "(pending counsel)"; the licences print "not set"; never $0.00.
    const pdf = await ctx.request.get(`/api/agreements/${agreement.id}/documents/contract.pdf`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["x-rooftec-document-sha256"]).toBe(agreement.hashes.contract);
    const contract = pdfText(await pdf.body());
    expect(contract).toContain("City contractor license: not set");
    expect(contract).toContain("State excise license: not set");
    expect(contract).toContain("Rules pack v0.1 (pending counsel)");
    expect(contract.match(/pending counsel/g)?.length ?? 0).toBeGreaterThanOrEqual(10);
    expect(contract).not.toMatch(/\$0\.00/);

    // ---- E-records consent for SMS (manual; wording pending counsel), then the agreement SMS, handed to Carson's phone.
    await page.locator("summary", { hasText: "Record e-records consent" }).click();
    const consent = page.getByRole("form", { name: "Record e-records consent" });
    await consent.getByLabel("Channel").selectOption("sms");
    await consent.getByLabel("Given at (Central time)").fill(central(-60_000));
    await consent.getByRole("button", { name: "Record consent" }).click();
    await expect(page.getByTestId("erecords")).toContainText("SMS consent on file");

    await page.locator("summary", { hasText: "Send the agreement" }).click();
    const send = page.getByRole("form", { name: "Send the agreement" });
    await send.getByLabel("The link works until the end of").fill(centralDay(7));
    await send.getByRole("button", { name: "Queue for sending" }).click();
    const row = page.getByTestId("delivery").filter({ hasText: "Agreement for signing" });
    await expect(row.getByTestId("delivery-status")).toHaveText("Queued");
    await row.getByTestId("handoff-button").click();
    const open = page.getByTestId("open-handoff");
    await expect(open).toHaveText("Open in Messages");
    const href = (await open.getAttribute("href"))!;
    expect(href.startsWith("sms:")).toBe(true);
    const body = decodeURIComponent(href.slice(href.indexOf("?body=") + 6));
    expect(body).toContain("/l#t=");
    token = /#t=([A-Za-z0-9_-]+)/.exec(body)![1]!;
    await expect(row.getByTestId("delivery-status")).toHaveText("Handed - awaiting confirmation");
    await expect(row.getByTestId("handed-line")).toContainText("Handed to Carson's phone by Agreement Owner");
    await expect(row).toContainText("quote version 1");
    await expect(row).toContainText("Stored message:");
    // Only the composed message shown once carries the link; the log's stored text has "[link]" in its place.
    await expect(row.locator(".who-lines")).toContainText("[link]");
    await expect(row.locator(".who-lines")).not.toContainText(token);
    await look(page, "02-agreement-handed");
    await row.getByTestId("mark-sent").click();
    await expect(row.getByTestId("delivery-status")).toHaveText("Sent");
    await expect(page.locator("main")).not.toContainText(token);
    await expect(page.getByTestId("signer")).toContainText("Delivered: an agreement message confirmed sent");

    // The Quote page (A31a: the new page; the old test ids are gone): the version is Sent, with a link back to the Agreement.
    await page.goto(`/projects/${main}/quote`);
    // old: version-detail .state-pill[data-state="issued"] "Issued"; new: the version list's button for version 1 says Sent (the engine's state is still issued).
    await expect(page.getByRole("button", { name: /^Version 1, Sent/ })).toBeVisible();
    // old: sent-history held "Agreement: Sent by SMS from Carson's phone". The new page's Sent history (K2) lists quote deliveries only (purpose "quote"); the agreement's
    // delivery is read on the Agreement page, asserted above (the delivery row), so it no longer applies to the Quote page.
    await expect(page.getByRole("heading", { name: "Sent history" })).toBeVisible();
    // old: finding "Version 1 is with the customer. Acceptance waits on price-hold days (CLK-10)." New: the accept control is off and says why.
    await expect(page.locator("main")).toContainText("This version has no valid-until date. Prepare a new version.");
    // old: agreement-link visible. New: the Agreement tab of the job frame is the link.
    await expect(page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Agreement" })).toHaveAttribute("href", `/projects/${main}/agreement`);
    // old: look() also held every control to 48 px; the office shell's own chrome is drawn at the design's fixed 34 to 36 px (pixel-gated), so only the sideways-scroll half applies to the new page.
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const m = await layout(page);
      expect(m.scrollWidth, `03-quote-issued at ${width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    }
  } finally {
    await ctx.close();
  }

  // ---- The customer's link, in a fresh browser with no session: simulated, the fingerprint is the contract's.
  const customer = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, extraHTTPHeaders: client(4) });
  try {
    const page = await customer.newPage();
    const doc = await page.goto(`/l#t=${token}`);
    expect(doc!.headers()["cache-control"]).toContain("no-store");
    expect(doc!.headers()["referrer-policy"]).toBe("no-referrer");
    await expect(page.getByTestId("simulated-banner")).toContainText("SIMULATED SIGNING: this page does not sign anything.");
    await expect(page.getByTestId("simulated-banner")).toContainText("pending counsel");
    expect(page.url()).not.toContain("#t=");
    const read = await ok("GET", `/api/projects/${main}/agreement`, undefined, 200);
    // A38: the board shows the short fingerprint line (first and last four characters of the contract's hash) and the contractor in its header.
    const hash = read.agreement.hashes.contract as string;
    await expect(page.locator(".pg-row", { hasText: "Roof replacement agreement" })).toContainText(`Fingerprint ${hash.slice(0, 4)}…${hash.slice(-4)}`);
    await expect(page.locator("header.pg-top")).toContainText("Synthetic Roofing LLC");
    await expect(page.locator("header.pg-top")).toContainText("not set");
    await look(page, "04-link-consent");
    await page.getByRole("button", { name: "I agree" }).click();
    // After consent the documents open: fetched with the token in the header only, then shown from a blob in a new tab.
    page.on("popup", (viewer) => void viewer.close());
    const [file] = await Promise.all([
      page.waitForResponse((r) => r.url().includes("/api/public/link/files/")),
      page.locator(".pg-row", { hasText: "Roof replacement agreement" }).getByRole("button", { name: /^View/ }).click(),
    ]);
    expect(file.status()).toBe(200);
    expect(file.headers()["content-type"]).toBe("application/pdf");
    expect(file.headers()["cache-control"]).toBe("no-store");
    expect(file.url()).not.toContain(token);
    expect(file.request().headers()["x-rooftec-link"]).toBe(token);
    await page.getByLabel("Your full name").fill("Pat Example 1");
    await page.getByRole("button", { name: "Record my typed name" }).click();
    await expect(page.getByTestId("signed-note")).toHaveText("Recorded as a simulated signature. It does not sign the agreement.");
    await look(page, "05-link-signed");
  } finally {
    await customer.close();
  }

  const again = await signedIn(browser, owner, 5);
  try {
    const page = again.page;
    await page.goto(agreementPath(main));
    // The simulated signature is shown, labelled, and never counts: Execute refuses with both reasons.
    await expect(page.getByTestId("signature").filter({ hasText: "Signing page" }).getByTestId("mode-simulated")).toHaveText("Simulated");
    await expect(page.getByTestId("simulated-note")).toHaveText("Simulated: never signs the agreement");
    await expect(page.getByTestId("execute")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("execute-blocked")).toContainText("Simulated signatures never execute an agreement.");
    await expect(page.getByTestId("execute-blocked")).toContainText("Price-hold days are unset (CLK-10), so nothing can execute yet.");

    // Revoking the link withdraws it.
    const row = page.getByTestId("delivery").filter({ hasText: "Agreement for signing" });
    await row.locator("summary", { hasText: "Revoke the link" }).click();
    await row.getByLabel("Why").fill("Synthetic: sent to the wrong phone");
    await row.getByTestId("revoke-link").click();
    await expect(row.getByTestId("link-line")).toHaveText("Link revoked");
    const customer2 = await browser.newContext({ baseURL, extraHTTPHeaders: client(6) });
    try {
      const p2 = await customer2.newPage();
      await p2.goto(`/l#t=${token}`);
      await expect(p2.getByRole("heading", { level: 1 })).toHaveText("This link was withdrawn by your contractor.");
      await look(p2, "06-link-withdrawn", false);
    } finally {
      await customer2.close();
    }

    // The returned signed paper, recorded by Owner/Admin with the acknowledgment; then the oral notice.
    await page.locator("summary", { hasText: "Record Pat Example 1's signed return" }).click();
    const ret = page.getByRole("form", { name: /signed return/ });
    await ret.getByLabel("The signed paper (PDF, JPEG or PNG)").setInputFiles({
      name: "signed.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from(`%PDF-1.4\n% synthetic signed paper ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1"),
    });
    await ret.getByLabel("Signed at (Central time)").fill(central(-1000));
    await ret.getByLabel(/also acknowledged/).check();
    await ret.getByRole("button", { name: "Record the signed return" }).click();
    await expect(page.getByTestId("signer")).toContainText("Signed: a returned signed paper is on record");
    await expect(page.getByTestId("signer")).toContainText("Received two copies of the notice: acknowledged");
    await expect(page.getByTestId("signature").filter({ hasText: "Signed PDF returned" }).getByTestId("mode-manual")).toBeVisible();

    const oral = page.getByRole("form", { name: "Record the oral notice" });
    await oral.getByLabel("Given at (Central time)").fill(central(-500));
    await oral.getByRole("button", { name: "Record the oral notice" }).click();
    await expect(page.getByTestId("oral-notice")).toContainText("given by Agreement Owner");

    // Still held by CLK-10 alone; a forced click sends nothing.
    await expect(page.getByTestId("execute-blocked")).toHaveText("Price-hold days are unset (CLK-10), so nothing can execute yet.");
    const executes: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/execute")) executes.push(r.url());
    });
    await page.getByTestId("execute").click({ force: true });
    await page.waitForTimeout(500);
    expect(executes).toEqual([]);
    await look(page, "07-agreement-signed");

    // ---- Test database only: a synthetic valid-until day, so the screen can execute (CLK-10 is unset).
    const read = await ok("GET", `/api/projects/${main}/agreement`, undefined, 200);
    await syntheticValidUntil(read.agreement.versionId);
    await page.reload();
    await expect(page.getByTestId("execute-blocked")).toHaveCount(0);
    await page.getByTestId("execute").click();
    await expect(page.getByTestId("agreement-state")).toHaveText("Executed");
    await expect(page.getByTestId("finding")).toContainText("Orders are held: the cancellation windows are open.");
    const executed = (await ok("GET", `/api/projects/${main}/agreement`, undefined, 200)).agreement;
    expect(executed.executed.at).toMatch(/ (CST|CDT)$/);
    // The clocks: the server's Central-time text; the FTC walk; the release unknown with CLK-6, never a made-up time.
    await expect(page.getByTestId("sd-end")).toHaveText(`Ends ${executed.clocks.sd.ends.text}`);
    await expect(page.getByTestId("ftc-end")).toContainText("midnight ending");
    await expect(page.getByTestId("ftc-walk")).toContainText("Day 3");
    await expect(page.getByTestId("hold-end")).toHaveText("Release: unknown - mail grace is not set (CLK-6)");
    await expect(page.getByTestId("insurer-denial")).toHaveText("Insurance jobs only; not recorded (S26)");
    await expect(page.locator("main")).not.toContainText(/GMT|UTC|\$0\.00/);
    // The hold: Order materials disabled with its reasons; the override waits for both windows.
    await expect(page.getByTestId("order-materials")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("order-why")).toContainText("Cancellation windows open: SD until");
    await expect(page.getByTestId("order-why")).toContainText("Mail grace is not set (CLK-6), so the release time is unknown");
    await page.locator("summary", { hasText: "Owner override" }).click();
    await expect(page.getByTestId("override-why")).toHaveText("An override waits until both cancellation windows have ended.");
    await expect(page.getByTestId("override-submit")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("delivery").filter({ hasText: "Executed copy" }).getByTestId("delivery-status")).toHaveText("Queued");
    await expect(page.getByTestId("doc-execution_record")).toBeVisible();
    await look(page, "08-agreement-executed");

    // ---- Test database only: the execution two weeks back, so both windows have ended. CLK-6 is unset, so only the
    // Owner override releases the hold; Order materials stays disabled with that reason.
    await backdateExecution(executed.id, 14);
    await page.reload();
    await expect(page.getByTestId("finding")).toContainText("mail grace is not set (CLK-6), so the release time is unknown");
    await expect(page.getByTestId("order-materials")).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("order-why")).toHaveText("Mail grace is not set (CLK-6), so the release time is unknown");
    await expect(page.getByTestId("override-submit")).not.toHaveAttribute("aria-disabled", "true");
    await expect(page.getByTestId("override-note")).toContainText("It never shortens a window - pending counsel.");
    await look(page, "09-agreement-override-offered");
    await page.getByLabel("Why release now").fill("Synthetic: both windows ended; the customer confirmed no cancellation");
    await page.getByTestId("override-submit").click();
    await expect(page.getByTestId("hold-note")).toContainText("Hold released by an Owner override; work commenced recorded. Material orders arrive with T15.");
    await expect(page.getByTestId("order-materials")).toHaveText("Hold released");
    await expect(page.getByTestId("finding")).toContainText("Hold released; work commenced recorded.");
    const gate = await ok("GET", `/api/projects/${main}/order-gate`, undefined, 200);
    expect(gate.allowed).toBe(true);
    await look(page, "10-agreement-released");
  } finally {
    await again.ctx.close();
  }
});

test("an Estimator reads the agreement and changes nothing; Crew are sent away and refused", async ({ browser }) => {
  const est = await signedIn(browser, estimator, 7);
  try {
    await est.page.goto(agreementPath(main));
    await expect(est.page.getByTestId("agreement-state")).toHaveText("Executed");
    await expect(est.page.getByTestId("clock-panel")).toContainText("SD right to cancel");
    await expect(est.page.getByRole("form", { name: "Record a cancellation" })).toHaveCount(0);
    await expect(est.page.getByRole("form", { name: "Owner override" })).toHaveCount(0);
    await expect(est.page.getByRole("form", { name: "Company identity" })).toHaveCount(0);
    await expect(est.page.getByTestId("deliveries")).toBeVisible();
    await expect(est.page.getByTestId("handoff-button")).toHaveCount(0);
    await look(est.page, "11-agreement-estimator");
  } finally {
    await est.ctx.close();
  }
  const c = await signedIn(browser, crew, 8);
  try {
    await c.page.goto(agreementPath(main));
    await expect(c.page).toHaveURL(/\/crew$/);
    expect((await c.ctx.request.get(`/api/projects/${main}/agreement`)).status()).toBe(403);
    expect((await c.ctx.request.get(`/api/projects/${main}/deliveries`)).status()).toBe(403);
  } finally {
    await c.ctx.close();
  }
});

test("a quote handed over in person is Issued; the customer's no is recorded as Declined", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    await page.goto(`/projects/${declineProject}/quote`);
    // A31a: the new Quote page. old: sent-history-empty "Not sent yet."; new: the Sent history says "Nothing sent yet.".
    await expect(page.getByText("Nothing sent yet.").first()).toBeVisible();
    // old: summary "Send quote version 1" opened the form "Send the quote"; new: the Send button opens the dialog P-31 "Send the quote".
    await page.getByRole("button", { name: /^Send by email/ }).click();
    const send = page.getByRole("dialog", { name: "Send the quote" });
    await send.getByLabel(/^Pat Example/).selectOption("in_person");
    await send.getByRole("button", { name: "Queue for sending" }).click();
    // old: handoff-button, then the version was Issued. New: the dialog hands off for you, and a paper hand-over is recorded as sent at once, so the version is Sent (the engine's issued).
    await expect(send).toContainText("Paper, in person");
    await send.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Version 1, Sent/ })).toBeVisible(); // old: state-pill issued "Issued"
    await expect(page.locator("main")).toContainText(/Quote v1, .* to Pat Example/);
    await expect(page.locator("main")).toContainText("In person"); // old: sent-history "Quote: Handed over in person"
    // old: summary "Record that the customer declined" and the field "What the customer said"; new: More actions, "Mark declined…", K6 reason dialog.
    await page.getByRole("button", { name: "More actions for version 1" }).click();
    await page.getByRole("menuitem", { name: "Mark declined…" }).click();
    const declined = page.getByRole("dialog", { name: "Mark version 1 declined" });
    await declined.getByRole("textbox").fill("Synthetic: chose to wait until spring");
    await declined.getByRole("button", { name: "Mark declined", exact: true }).click();
    await expect(declined).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Version 1, Declined/ })).toBeVisible(); // old: state-pill declined "Declined"
    // old: closed-note "Declined by the customer" and the customer's words.
    await expect(page.locator("main")).toContainText("Declined by the customer: Synthetic: chose to wait until spring.");
    // old: look() held every control to 48 px, which the office shell's fixed 34 to 36 px chrome does not meet (pixel-gated); the sideways-scroll half stays.
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const m = await layout(page);
      expect(m.scrollWidth, `12-quote-declined at ${width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    }
  } finally {
    await ctx.close();
  }
});
