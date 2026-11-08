import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";

import { type APIRequestContext, type Browser, expect, type Locator, type Page, request as apiRequest, type Request, type Response, test } from "@playwright/test";
import pg from "pg";


// T14 review F31: one Owner pass over every ledger state the first spec leaves to unit tests (refund, failed, settled from
// pending, released and settled from released, reversal), the credit memo (ok and refused), the invoice hand-over, the
// payment-reminder suppression, a work day and its correction, the cancelled agreement and the no-agreement panel. Selectors
// are data-testids and form labels; copy that other review orders change (cancelled tiles, schedule validation, lien cell,
// waiting-row time) is not asserted. Waiting rows with Resume are not driven here: a row waits only after the in-process
// resumer is stopped or failed, which the server reaches only through its test seams (t14-restart.test.ts), never the API.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ timeout: 300_000 }); // not serial: the no-agreement test must still run when the first one reports a defect
test.use({ actionTimeout: 15_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.97.${n}.${RUN}` });
const INTERNAL = /(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d|Simulated|simulated|capability|cost|margin/;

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
let projectId = "";
let agreementId = "";
async function call(method: "GET" | "POST" | "PATCH", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}

async function ok(method: "GET" | "POST" | "PATCH", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

/** "YYYY-MM-DD" in Central time (CLK-1), `days` from today. */
function centralDay(days = 0): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(new Date(Date.now() + days * 86_400_000))
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}`;
}

/** The server's dollar text as the screens print it: "9250.00" -> "$9,250.00". Text only, never a float. */
function dollarsText(d: string): string {
  const [whole, cents] = d.split(".");
  return `$${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents}`;
}

/** A Project with one synthetic owner contact, a measured roof and an approved typed price of $9,250.00. */
async function approvedProject(offset = 0) {
  const n = (stamp % 1000) * 10 + 700 + offset;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Agreement",
    nextActionDue: "2026-11-20",
    contact: { name: "Payments Example", phone: "605-555-0371", consentText: true, email: `payments.${n}@example.test`, consentEmail: true },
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

/** Through the API: an executed agreement on a new Project (signed paper, oral notice, synthetic valid-until day). */
async function executedAgreement(): Promise<{ projectId: string; agreementId: string }> {
  const id = await approvedProject();
  const page0 = await ok("GET", `/api/projects/${id}/agreement`, undefined, 200);
  const contact = page0.contacts[0] as { projectContactId: string; contactId: string; points: { id: string; kind: string }[] };
  const versionId = page0.eligibleVersions[0].id as string;
  const prepared = await ok("POST", `/api/quote-versions/${versionId}/agreements`, {
    idempotencyKey: randomUUID(),
    signers: [{ projectContactId: contact.projectContactId, relationship: "owner" }],
    paperOfRecord: "rooftec_pdf",
    ownerCheck: { source: "county_record", on: "2026-11-02" },
  });
  const agreement = prepared.agreement as { id: string; versionId: string; hashes: { contract: string; notice: string } };
  await ok("POST", `/api/contacts/${contact.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: id, channel: "sms", consentedAt: new Date(Date.now() - 60_000).toISOString(), method: "in_writing" });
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
  const noticed = await ok("POST", `/api/agreements/${agreement.id}/oral-notice`, { givenAt: new Date(Date.now() - 1000).toISOString(), givenBy: ownerUserId, revision: sig.agreement.revision }, 200);
  await syntheticValidUntil(agreement.versionId);
  await ok("POST", `/api/agreements/${agreement.id}/execute`, {
    idempotencyKey: randomUUID(),
    revision: noticed.agreement.revision,
    executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }],
  }, 200);
  return { projectId: id, agreementId: agreement.id };
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `f31-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E F31 Roofing", "--email", owner.email, "--name", "F31 Owner"], {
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
  ({ projectId, agreementId } = await executedAgreement());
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
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("main *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} "${(el.textContent ?? "").trim().slice(0, 40)}" right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  });
}

/** At 1440 and 390 x 844: no sideways scroll and no control under 48 x 48. */
async function look(page: Page, name: string) {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(150);
    const m = await layout(page);
    expect(m.scrollWidth, `${name} at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    expect(m.controls, `${name}: controls measured`).toBeGreaterThan(0);
    expect(m.small, `${name} at ${viewport.width} px: controls under 48 px`).toEqual([]);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

const paymentsPath = (id: string) => `/projects/${id}/payments`;
const figure = (page: Page, key: string) => page.getByTestId(`money-${key}`).locator("dd");
const events = (page: Page, kind: string) => page.locator(`[data-testid="event"][data-kind="${kind}"]`);
const docs = (page: Page, kind: string) => page.locator(`[data-testid="document"][data-kind="${kind}"]`);
const deliveries = (page: Page, purpose: string) => page.locator(`[data-testid="money-deliveries"] [data-testid="delivery"][data-purpose="${purpose}"]`);

/** Opens a fold inside `scope` by its summary text; a fold left open after a success stays open (a click would close it). */
async function openFold(scope: Page | Locator, text: string) {
  const fold = scope.locator(`details:has(> summary:has-text("${text}"))`).first();
  if (!(await fold.evaluate((d) => (d as HTMLDetailsElement).open))) await fold.locator("summary").first().click();
  return fold;
}

/** Runs `act` and counts the POST requests the page sent meanwhile: each click must send exactly one. */
let lastStatuses: string[] = [];
async function posts(page: Page, act: () => Promise<void>, expected = 1): Promise<string[]> {
  const sent: string[] = [];
  const on = (r: Request) => {
    if (r.method() === "POST" && r.url().includes("/api/")) sent.push(new URL(r.url()).pathname);
  };
  const statuses: string[] = [];
  const answered = async (r: Response) => {
    if (r.request().method() === "POST" && r.url().includes("/api/")) statuses.push(`${r.status()} ${await r.text().catch(() => "")}`);
  };
  page.on("request", on);
  page.on("response", answered);
  try {
    await act();
    await page.waitForTimeout(400);
  } finally {
    page.off("request", on);
    page.off("response", answered);
  }
  expect(sent, `POSTs sent: ${sent.join(", ")}`).toHaveLength(expected);
  lastStatuses = statuses;
  return sent;
}

async function recordPayment(page: Page, f: { kind: string; installment: string; amount: string; tender?: string; contact?: boolean }) {
  const fold = await openFold(page, "Record a payment");
  const form = fold.getByRole("form", { name: "Record a payment" });
  await form.getByLabel("What happened").selectOption(f.kind);
  await form.getByLabel("Installment").selectOption(f.installment);
  await form.getByLabel("Amount ($)").fill(f.amount);
  if (f.contact) await form.getByLabel("Payer contact (optional)").selectOption({ label: "Payments Example" });
  if (f.tender) await form.getByLabel("Tender (optional)").fill(f.tender);
  await posts(page, () => form.getByRole("button", { name: "Record it" }).click());
}

/** A row's own button (Settled, Failed, Released, Refund, Reverse): opens its fold, optionally sets the amount, submits once. */
async function rowAction(row: Locator, page: Page, label: string, submit: string, amount?: string) {
  const fold = await openFold(row, label);
  const form = fold.locator("form");
  if (amount !== undefined) await form.getByLabel("Amount ($)").fill(amount);
  const sent = await posts(page, () => form.getByRole("button", { name: submit }).click());
  expect(sent[0]).toMatch(/\/api\/agreements\/[^/]+\/payments$/);
}

test("Owner: refund, failed, settled, released, reversal, credit memo, hand-over, reminder, work day, then cancelled; at 1440 and 390", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(paymentsPath(projectId));
    await expect(page.getByTestId("schedule")).toBeVisible();

    // The schedule through the form: 925.00 / 2775.00 / 5550.00 on a $9,250.00 contract.
    await page.locator("summary", { hasText: "Enter the schedule" }).click();
    const sched = page.getByRole("form", { name: "Enter the installment schedule" });
    await sched.getByLabel("Deposit amount ($)").fill("925.00");
    await sched.getByLabel("Progress amount ($)").fill("2775.00");
    await sched.getByLabel("Final amount ($)").fill("5550.00");
    await sched.getByLabel("Deposit due upon").fill("Signing");
    await sched.getByLabel("Progress due upon").fill("Tear-off complete");
    await sched.getByLabel("Final due upon").fill("Completion");
    await posts(page, () => sched.getByRole("button", { name: "Save the schedule" }).click());
    await expect(page.getByTestId("installment-final")).toContainText("$5,550.00");

    // Amounts never wrap in the Installments table.
    for (const k of ["deposit", "progress", "final"]) {
      expect(await page.locator(`[data-testid="installment-${k}"] td.amount`).evaluate((el) => getComputedStyle(el).whiteSpace), k).toBe("nowrap");
    }

    // A settled deposit, then Refund $100.00 of it.
    await recordPayment(page, { kind: "settled", installment: "deposit", amount: "925", tender: "check", contact: true });
    await expect(events(page, "settled")).toHaveCount(1);
    await expect(figure(page, "collected")).toHaveText("$925.00");
    const deposit = events(page, "settled").filter({ hasText: /Deposit\. Paid by/ });
    await rowAction(deposit, page, "Refund", "Record the refund", "100.00");
    await expect(events(page, "refund")).toHaveCount(1);
    await expect(figure(page, "refunded")).toHaveText("$100.00");
    await expect(figure(page, "collected")).toHaveText("$825.00");
    await expect(page.getByTestId("installment-deposit")).toContainText("not paid in full");

    // A pending progress payment, then Failed: it ends, nothing is left to press on that row.
    await recordPayment(page, { kind: "pending", installment: "progress", amount: "2775.00" });
    await expect(events(page, "pending")).toHaveCount(1);
    await expect(figure(page, "pending")).toHaveText("$2,775.00");
    await rowAction(events(page, "pending").first(), page, "Failed", "Record failed");
    await expect(events(page, "failed")).toHaveCount(1);
    await expect(figure(page, "failed")).toHaveText("$2,775.00");
    await expect(figure(page, "pending")).toHaveText("$0.00");
    await expect(events(page, "pending").first().locator("summary")).toHaveCount(0);
    await expect(events(page, "pending").first().getByRole("button")).toHaveCount(0);

    // A second pending progress payment; the progress invoice and its credit memos come while it is pending.
    await recordPayment(page, { kind: "pending", installment: "progress", amount: "2775.00" });
    await expect(events(page, "pending")).toHaveCount(2);
    const invFold = await openFold(page, "Create an invoice");
    const inv = invFold.getByRole("form", { name: "Create an invoice" });
    await inv.getByLabel("Installment").selectOption("progress");
    await posts(page, () => inv.getByRole("button", { name: "Create the invoice" }).click());
    await expect(docs(page, "invoice")).toHaveCount(1);
    const invoice = docs(page, "invoice").first();
    await expect(invoice).toContainText(/Due now \$[0-9,]+\.[0-9]{2}/);

    // Credit memo $75.00: 201, the Credited line shows.
    const memoFold = await openFold(invoice, "Credit memo");
    const memo = memoFold.locator("form");
    await memo.getByLabel("Amount ($)").fill("75.00");
    await memo.getByLabel("Reason").fill("Synthetic goodwill credit");
    const sentMemo = await posts(page, () => memo.getByRole("button", { name: "Issue the credit memo" }).click());
    expect(sentMemo[0]).toMatch(/\/api\/payment-documents\/[^/]+\/credit-memos$/);
    await expect(docs(page, "credit_memo")).toHaveCount(1);
    await expect(docs(page, "credit_memo")).toContainText("Credit $75.00");
    await expect(invoice).toContainText("Credited $75.00");

    // An over-large memo: the server answers 409 and the banner shows, focused; no memo is added.
    const memo2 = (await openFold(invoice, "Credit memo")).locator("form");
    await memo2.getByLabel("Amount ($)").fill("99999.00");
    await memo2.getByLabel("Reason").fill("Synthetic over-large credit");
    const answers: number[] = [];
    page.on("response", (r) => {
      if (r.url().includes("/credit-memos")) answers.push(r.status());
    });
    await posts(page, () => memo2.getByRole("button", { name: "Issue the credit memo" }).click());
    expect(answers).toEqual([409]);
    await expect(page.getByTestId("refused")).toBeVisible();
    await expect(page.getByTestId("refused")).toBeFocused();
    await expect(page.getByTestId("refused")).not.toContainText(/undefined|NaN/);
    await expect(docs(page, "credit_memo")).toHaveCount(1);

    // The invoice hand-over (while its installment is unpaid; for a paid one the server suppresses it): draft -> approve -> record in person -> a sent line in the log.
    const handFold = await openFold(invoice, "Hand over in person");
    const hand = handFold.locator("form");
    await hand.getByLabel("Payments Example").check();
    const queued = await posts(page, () => hand.getByRole("button", { name: "Add to the delivery log" }).click());
    expect(queued[0]).toBe("/api/deliveries");
    const invDelivery = deliveries(page, "invoice").first();
    await expect(invDelivery).toHaveAttribute("data-status", "draft");
    await posts(page, () => invDelivery.getByRole("button", { name: /^Approve/ }).click());
    await expect(invDelivery).toHaveAttribute("data-status", "queued");
    await posts(page, () => invDelivery.getByTestId("handoff-button").click());
    // An in-person hand-over is the outcome itself: the log goes straight to sent.
    await expect(invDelivery).toHaveAttribute("data-status", "sent");
    await expect(invDelivery.getByTestId("sent-line")).toContainText("Sent");

    // The second pending payment settles: a Receipt PDF row appears in the documents.
    await expect(docs(page, "receipt")).toHaveCount(1); // the deposit's
    const pendingRow = events(page, "pending").filter({ has: page.locator("summary:has-text('Settled')") });
    await expect(pendingRow).toHaveCount(1);
    await rowAction(pendingRow, page, "Settled", "Record settled");
    await expect(events(page, "settled")).toHaveCount(2);
    await expect(docs(page, "receipt")).toHaveCount(2);
    await expect(page.getByTestId("installment-progress")).toContainText("paid in full");
    await expect(figure(page, "pending")).toHaveText("$0.00");

    // A final held by the mortgage company, Released, then Settled from the released row (Held back to $0.00).
    await recordPayment(page, { kind: "held_by_mortgagee", installment: "final", amount: "500.00" });
    await expect(figure(page, "heldByMortgagee")).toContainText("$500.00");
    const held = events(page, "held_by_mortgagee").first();
    await rowAction(held, page, "Released", "Record released");
    await expect(events(page, "released_by_mortgagee")).toHaveCount(1);
    await expect(figure(page, "heldByMortgagee")).toContainText("$0.00");
    await expect(held.getByRole("button")).toHaveCount(0);
    const released = events(page, "released_by_mortgagee").first();
    await rowAction(released, page, "Settled", "Record settled");
    await expect(events(page, "settled")).toHaveCount(3);
    await expect(released.getByRole("button")).toHaveCount(0);
    await expect(figure(page, "heldByMortgagee")).toContainText("$0.00");
    await expect(figure(page, "collected")).toHaveText(dollarsText("4100.00"));

    // Reverse the deposit's settled row: the remaining $825.00 is reversed, and that row has no buttons left.
    // The Reverse form takes the whole remaining amount, which a refund just changed: the form must show it without a reload.
    const reverseAmount = (await openFold(deposit, "Reverse")).getByLabel("Amount ($)");
    await expect(reverseAmount, "Reverse shows the remaining $825.00 after the refund, without a reload").toHaveValue("825.00");
    await rowAction(deposit, page, "Reverse", "Record the reversal");
    expect(lastStatuses.join("|")).toMatch(/^201/);
    await expect(events(page, "reversal")).toHaveCount(1);
    await expect(figure(page, "reversed")).toHaveText("$825.00");
    await expect(figure(page, "collected")).toHaveText("$3,275.00");
    await expect(deposit.getByRole("button")).toHaveCount(0);
    await expect(deposit.locator("summary")).toHaveCount(0);

    // A payment reminder for the paid progress installment is suppressed: it never goes out.
    const remFold = await openFold(invoice, "Hand over in person");
    const rem = remFold.locator("form");
    await rem.getByLabel("What").selectOption("payment_reminder");
    await rem.getByLabel("Payments Example").check();
    await posts(page, () => rem.getByRole("button", { name: "Add to the delivery log" }).click());
    const reminder = deliveries(page, "payment_reminder").first();
    await expect(reminder).toHaveAttribute("data-status", "draft");
    await posts(page, () => reminder.getByRole("button", { name: /^Approve/ }).click());
    await posts(page, () => reminder.getByTestId("handoff-button").click());
    await expect(reminder).not.toHaveAttribute("data-status", "sent");
    await expect(reminder.getByTestId("sent-line")).toHaveCount(0);
    const dels = (await ok("GET", `/api/projects/${projectId}/deliveries`, undefined, 200)).deliveries as { purpose: string; status: string; reason?: string }[];
    const rd = dels.find((d) => d.purpose === "payment_reminder")!;
    expect(rd.status).not.toBe("sent");
    expect(JSON.stringify(rd)).toContain("already_paid");
    await expect(page.locator('[data-testid="money-deliveries"]')).toContainText(/already paid|already_paid/i);

    // A work day, then its correction (a new row; the first stays as recorded, marked corrected). The job was executed today, so today is the only day in range.
    const logFold = await openFold(page, "Log a work day");
    await posts(page, () => logFold.getByRole("form", { name: "Log a work day" }).getByRole("button", { name: "Log the day" }).click());
    await expect(page.getByTestId("work-day")).toHaveCount(1);
    const first = page.getByTestId("work-day").first();
    const fix = (await openFold(first, "Correct")).locator("form");
    await fix.getByLabel("Correct day").fill(centralDay());
    await posts(page, () => fix.getByRole("button", { name: "Save the correction" }).click());
    await expect(page.getByTestId("work-day")).toHaveCount(2);
    await expect(page.locator('[data-testid="work-day"][data-superseded="true"]')).toHaveCount(1);
    await expect(page.getByTestId("last-work-day")).toContainText(centralDay());

    // Nothing printed or shown is broken, and nothing on the whole page reads undefined or NaN.
    const body = await page.locator("main").innerText();
    expect(body).not.toMatch(/undefined|NaN|\[object/);
    const creditPdf = await ctx.request.get((await docs(page, "credit_memo").first().getByRole("link", { name: "Open PDF" }).getAttribute("href"))!);
    expect(creditPdf.status()).toBe(200);
    expect(pdfText(await creditPdf.body())).not.toMatch(INTERNAL);

    // Every fold open at 1440 and at 390: no sideways scroll, no control under 48 px.
    for (const f of await page.locator("details:not([open]) > summary").all()) await f.click().catch(() => undefined);
    await look(page, "f31-payments-open");

    // Cancel the agreement (the API route the Agreement page's form posts to), then only the stable parts are asserted.
    const a = await ok("GET", `/api/projects/${projectId}/agreement`, undefined, 200);
    await ok(
      "POST",
      `/api/agreements/${agreementId}/cancellation`,
      { customerSentAt: new Date(Date.now() - 600_000).toISOString(), receivedAt: new Date(Date.now() - 300_000).toISOString(), method: "hand_delivery", revision: a.agreement.revision },
      200,
    );
    await page.goto(paymentsPath(projectId));
    await expect(page.getByTestId("refund-panel")).toBeVisible();
    await expect(page.getByRole("form", { name: "Record a payment" })).toHaveCount(0);
    await expect(page.locator("summary", { hasText: "Record a payment" })).toHaveCount(0);
    await expect(page.locator("summary", { hasText: "Enter the schedule" })).toHaveCount(0);
    await look(page, "f31-payments-cancelled");
  } finally {
    await ctx.close();
  }
});

test("a project with no agreement shows the no-agreement panel and no money forms", async ({ browser }) => {
  const id = await approvedProject(5);
  const { ctx, page } = await signedIn(browser, owner, 6);
  try {
    await page.goto(paymentsPath(id));
    await expect(page.getByTestId("no-agreement")).toBeVisible();
    await expect(page.getByTestId("schedule")).toHaveCount(0);
    await expect(page.getByRole("form", { name: "Record a payment" })).toHaveCount(0);
    await look(page, "f31-payments-no-agreement");
  } finally {
    await ctx.close();
  }
});

/** The text a PDF's content streams draw (uncompressed, Latin-1). */
function pdfText(bytes: Buffer): string {
  const raw = bytes.toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/\(((?:\\[0-7]{3}|\\[^0-7]|[^\\)])*)\) Tj/g)) out.push(m[1]!.replace(/\\(.)/g, "$1"));
  return out.join(" ").replace(/\s+/g, " ");
}
