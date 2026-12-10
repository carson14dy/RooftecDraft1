import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// T14 on screen (P04; C.3, C.4, CG11, plan section 9 and the session head's separate Payments page), on the real built
// server with the real constants: MNY-7 (installments), CLK-9 (lien days), NUM-1 (numbering) are unset and MNY-8 is
// off. An agreement is executed through the API (synthetic valid-until day in the test database only, as in
// t13-review-agreement.spec.ts). The Owner opens Payments from the Agreement page's button row (the Quote and
// Measurements rows carry it too); the cap notice names MNY-7 and every installment reads unknown, never $0.00. The
// Owner enters a schedule (cap not checked), records a settled deposit (a receipt PDF), a pending progress payment and
// a mortgage-company hold (not counted as collected, CG11), writes the progress invoice whose PDF prints only entered
// figures, and is refused (focused banner) when another device settles the pending payment first. The Agreement page's
// summary line then reads the server's collected and outstanding figures, and money deliveries stay off its log. An
// Estimator gets a notice and no request; Crew are sent to /crew and refused by every money route, and the Crew job JSON
// carries no *_cents key. At 1440 and 390 x 844 nothing scrolls sideways and every control is 48 x 48 or larger. With
// T13_SHOTS_DIR set, each state is saved as a screenshot. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.96.${n}.${RUN}` });
const SHOTS = process.env.T13_SHOTS_DIR ?? "";
const INTERNAL = /(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d|Simulated|simulated|capability|cost|margin/;

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let estimatorUserId = "";
let estimator: Login;
let crew: Login;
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
async function approvedProject() {
  const n = (stamp % 1000) * 10 + 700;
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
  owner = { email: `payments-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Payments Roofing", "--email", owner.email, "--name", "Payments Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const invite = async (role: "estimator" | "crew"): Promise<Login> => {
    const login = { email: `payments-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `Payments ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    if (role === "estimator") estimatorUserId = invited.member.user_id as string;
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return login;
  };
  estimator = await invite("estimator");
  crew = await invite("crew");
  await anon.dispose();
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  ({ projectId, agreementId } = await executedAgreement());
  await ok("POST", `/api/projects/${projectId}/sold-by`, { userId: estimatorUserId }, 200); // A15: the Estimator sold this job (an agreement reads only on one)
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

/** At 1440 and 390 x 844: no sideways scroll and no control under 48 x 48; with T13_SHOTS_DIR, a full-page screenshot of each. */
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

const paymentsPath = (id: string) => `/projects/${id}/payments`;
const figure = (page: Page, key: string) => page.getByTestId(`money-${key}`).locator("dd");

/** Opens a fold by its summary text; a fold left open after a success stays open (a click would close it). */
async function openFold(page: Page, text: string) {
  const fold = page.locator("details", { has: page.locator("summary", { hasText: text }) }).first();
  if (!(await fold.evaluate((d) => (d as HTMLDetailsElement).open))) await fold.locator("summary").first().click();
}

async function recordPayment(page: Page, f: { kind: string; installment: string; amount: string; tender?: string; reference?: string; contact?: boolean }) {
  await openFold(page, "Record a payment");
  const form = page.getByRole("form", { name: "Record a payment" });
  await form.getByLabel("What happened").selectOption(f.kind);
  await form.getByLabel("Installment").selectOption(f.installment);
  await form.getByLabel("Amount ($)").fill(f.amount);
  if (f.contact) await form.getByLabel("Payer contact (optional)").selectOption({ label: "Payments Example" });
  if (f.tender) await form.getByLabel("Tender (optional)").fill(f.tender);
  if (f.reference) await form.getByLabel("Reference (optional)").fill(f.reference);
  await form.getByRole("button", { name: "Record it" }).click();
}

test("Owner: the Payments page from the Agreement page through a schedule, payments, an invoice and a refusal, at 1440 and 390", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    // The Agreement page: a one-line summary (the server's figures) and the Payments button.
    const before = await ok("GET", `/api/projects/${projectId}/payments`, undefined, 200);
    await page.goto(`/projects/${projectId}/agreement`);
    await expect(page.getByTestId("agreement-state")).toHaveText("Executed");
    expect(before.summary.collected).toBe("0.00");
    await expect(page.getByTestId("payments-summary")).toHaveText(`Payments: nothing collected yet, ${dollarsText(before.summary.outstanding)} outstanding`);
    // A30: the Measure tab is the new frame, whose Payments tab is the frame's own (tests/e2e/a30-measure.spec.ts), not this page's link.
    for (const path of ["quote"]) {
      await page.goto(`/projects/${projectId}/${path}`);
      // A31a: the Quote page is on the new frame, which has no `payments-link` button; its Payments tab (nav "Job tabs") is the link to the same page.
      if (path === "quote") await expect(page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Payments" })).toHaveAttribute("href", paymentsPath(projectId)); // old: getByTestId("payments-link")
      else await expect(page.getByTestId("payments-link")).toHaveAttribute("href", paymentsPath(projectId));
    }
    await page.goto(`/projects/${projectId}/agreement`);
    await page.getByTestId("payments-link").click();
    await expect(page).toHaveURL(new RegExp(`${paymentsPath(projectId)}$`));

    // MNY-7 unset: the cap notice, every installment unknown (never $0.00), payout not applicable.
    await expect(page.getByTestId("cap-notice")).toHaveText("Deposit cap not checked: installment amounts, milestones and due dates are not set (MNY-7)");
    for (const k of ["deposit", "progress", "final"]) {
      await expect(page.getByTestId(`installment-${k}`)).toContainText("unknown");
      await expect(page.getByTestId(`installment-${k}`).locator("td").first()).not.toContainText("$");
    }
    await expect(figure(page, "contract")).toHaveText("$9,250.00");
    await expect(figure(page, "collected")).toHaveText("$0.00");
    await expect(figure(page, "payout")).toContainText("not applicable - manual ledger");
    await expect(page.getByTestId("lien-deadline")).toContainText("unknown");
    await expect(page.getByTestId("lien-deadline")).toContainText("no work day or material delivery recorded");
    await look(page, "t14-01-payments-unset");

    // The schedule, entered by Owner/Admin: the live sum line, inputmode=decimal, cap not checked.
    await page.locator("summary", { hasText: "Enter the schedule" }).click();
    const sched = page.getByRole("form", { name: "Enter the installment schedule" });
    await expect(sched.getByLabel("Deposit amount ($)")).toHaveAttribute("inputmode", "decimal");
    await sched.getByLabel("Deposit amount ($)").fill("925.00");
    await sched.getByLabel("Progress amount ($)").fill("2,775.00");
    await sched.getByLabel("Final amount ($)").fill("5549.99");
    await expect(page.getByTestId("schedule-sum")).toHaveText("Sum $9,249.99 of the $9,250.00 contract - must equal the contract");
    await sched.getByLabel("Final amount ($)").fill("5550.00");
    await expect(page.getByTestId("schedule-sum")).toHaveText("Sum $9,250.00 of the $9,250.00 contract");
    await sched.getByLabel("Deposit due upon").fill("Signing");
    await sched.getByLabel("Progress due upon").fill("Tear-off complete");
    await sched.getByLabel("Final due upon").fill("Completion");
    await look(page, "t14-02-schedule-form");
    await sched.getByRole("button", { name: "Save the schedule" }).click();
    await expect(page.getByTestId("cap-check")).toContainText("Deposit cap not checked (MNY-7 not set)");
    await expect(page.getByTestId("installment-deposit")).toContainText("$925.00");
    await expect(page.getByTestId("installment-progress")).toContainText("$2,775.00");
    await expect(page.getByTestId("installment-final")).toContainText("$5,550.00");
    await expect(page.getByTestId("installment-progress")).toContainText("Lien waiver: to be attached - pending counsel");

    // T14 review F17: another device replaces the schedule first. This screen still shows schedule 1, so its own
    // replacement carries schedule 1 as the one it saw and is refused (409 schedule_moved, focused banner) instead of
    // superseding the other Owner's schedule in silence; the reload then shows schedule 2.
    await expect(page.getByTestId("cap-check")).toContainText("Schedule 1");
    await ok("POST", `/api/agreements/${agreementId}/payment-schedules`, {
      idempotencyKey: randomUUID(),
      deposit: "925.00",
      progress: "2775.00",
      final: "5550.00",
      dueUpon: { deposit: "Signing", progress: "Tear-off complete", final: "Completion" },
      dueOn: {},
    });
    await openFold(page, "Replace the schedule");
    const replace = page.getByRole("form", { name: "Enter the installment schedule" });
    await replace.getByLabel("Deposit amount ($)").fill("1000.00");
    await replace.getByLabel("Progress amount ($)").fill("2700.00");
    await replace.getByLabel("Final amount ($)").fill("5550.00");
    await replace.getByLabel("Deposit due upon").fill("Signing");
    await replace.getByLabel("Progress due upon").fill("Tear-off complete");
    await replace.getByLabel("Final due upon").fill("Completion");
    await replace.getByRole("button", { name: "Save the schedule" }).click();
    await expect(page.getByTestId("refused")).toBeVisible();
    await expect(page.getByTestId("refused")).toBeFocused();
    await expect(page.getByTestId("refused")).toContainText("The schedule changed since this page was loaded.");
    await expect(page.getByTestId("cap-check")).toContainText("Schedule 2 (replaces an earlier schedule)");
    await expect(page.getByTestId("installment-deposit")).toContainText("$925.00");
    expect(((await ok("GET", `/api/projects/${projectId}/payments`, undefined, 200)).schedule as { number: number }).number).toBe(2);

    // A settled deposit: the receipt PDF, collected $925.00.
    await recordPayment(page, { kind: "settled", installment: "deposit", amount: "925", tender: "check", reference: "chk 7781", contact: true });
    const settled = page.locator('[data-testid="event"][data-kind="settled"]');
    await expect(settled).toHaveCount(1);
    await expect(settled.getByTestId("mode-badge")).toHaveText("Manual");
    await expect(figure(page, "collected")).toHaveText("$925.00");
    await expect(page.getByTestId("installment-deposit")).toContainText("paid in full");

    // A pending progress payment and a mortgage-company hold: neither is collected (CG11), each stands alone.
    await recordPayment(page, { kind: "pending", installment: "progress", amount: "2775.00" });
    await expect(page.locator('[data-testid="event"][data-kind="pending"]')).toHaveCount(1);
    await recordPayment(page, { kind: "held_by_mortgagee", installment: "final", amount: "500.00" });
    await expect(page.locator('[data-testid="event"][data-kind="held_by_mortgagee"]')).toHaveCount(1);
    await expect(figure(page, "pending")).toHaveText("$2,775.00");
    await expect(figure(page, "heldByMortgagee")).toContainText("$500.00");
    await expect(figure(page, "heldByMortgagee")).toContainText("not paid");
    await expect(figure(page, "collected")).toHaveText("$925.00");

    // The progress invoice: due $2,775.00 on a $9,250.00 contract with $925.00 paid; its PDF prints only entered figures.
    await openFold(page, "Create an invoice");
    const inv = page.getByRole("form", { name: "Create an invoice" });
    await inv.getByLabel("Installment").selectOption("progress");
    await inv.getByRole("button", { name: "Create the invoice" }).click();
    const invoiceRow = page.locator('[data-testid="document"][data-kind="invoice"]');
    await expect(invoiceRow).toContainText("Due now $2,775.00");
    await expect(invoiceRow).toContainText("Paid to date $925.00");
    await expect(invoiceRow).toContainText("NUM-1");
    const invoicePdf = await ctx.request.get((await invoiceRow.getByRole("link", { name: "Open PDF" }).getAttribute("href"))!);
    expect(invoicePdf.status()).toBe(200);
    expect(invoicePdf.headers()["content-type"]).toContain("application/pdf");
    const invoiceText = pdfText(await invoicePdf.body());
    for (const t of ["$9,250.00", "$925.00", "$2,775.00"]) expect(invoiceText, t).toContain(t);
    expect(invoiceText).not.toMatch(INTERNAL);
    expect(invoiceText).not.toContain("$500.00");
    expect(invoiceText).not.toContain("7781");
    const receiptPdf = await ctx.request.get((await settled.getByRole("link", { name: "Receipt PDF" }).getAttribute("href"))!);
    expect(receiptPdf.status()).toBe(200);
    const receiptText = pdfText(await receiptPdf.body());
    expect(receiptText).toContain("$925.00");
    expect(receiptText).not.toMatch(INTERNAL);
    expect(receiptText, "the reference never prints").not.toContain("7781");

    // Another device settles the pending payment first: this screen's Settled is refused, and the banner is focused.
    const pendingRow = page.locator('[data-testid="event"][data-kind="pending"]');
    await pendingRow.locator("summary", { hasText: "Settled" }).click();
    const settle = pendingRow.getByRole("form", { name: "Settled: Pending of $2,775.00" });
    await expect(settle.getByLabel("Amount ($)")).toHaveValue("2775.00");
    const events = (await ok("GET", `/api/projects/${projectId}/payments`, undefined, 200)).events as { id: string; kind: string }[];
    const pendingId = events.find((e) => e.kind === "pending")!.id;
    await ok("POST", `/api/agreements/${agreementId}/payments`, { idempotencyKey: randomUUID(), kind: "settled", amount: "2775.00", relatesTo: pendingId, payerType: "homeowner", occurredOn: centralDay() });
    await settle.getByRole("button", { name: "Record settled" }).click();
    await expect(page.getByTestId("refused")).toBeVisible();
    await expect(page.getByTestId("refused")).toBeFocused();
    await expect(figure(page, "collected")).toHaveText("$3,700.00");
    await expect(page.locator('[data-testid="event"][data-kind="settled"]')).toHaveCount(2);
    await expect(pendingRow.locator("summary", { hasText: "Settled" })).toHaveCount(0);

    // A work day: the lien deadline stays unknown (CLK-9 unset), never a number of days.
    await openFold(page, "Log a work day");
    await page.getByRole("form", { name: "Log a work day" }).getByRole("button", { name: "Log the day" }).click();
    await expect(page.getByTestId("work-day")).toHaveCount(1);
    await expect(page.getByTestId("last-work-day")).toContainText(centralDay());
    await expect(page.getByTestId("lien-deadline")).toContainText("unknown");
    await expect(page.getByTestId("lien-deadline")).toContainText("CLK-9");
    await look(page, "t14-03-payments-recorded");

    await openFold(page, "Record a payment");
    await look(page, "t14-04-record-form");

    // Back on the Agreement page: the summary is the server's, and money deliveries stay off its log.
    const after = await ok("GET", `/api/projects/${projectId}/payments`, undefined, 200);
    expect(after.summary.collected).toBe("3700.00");
    await page.goto(`/projects/${projectId}/agreement`);
    await expect(page.getByTestId("payments-summary")).toHaveText(`Payments: $3,700.00 collected, ${dollarsText(after.summary.outstanding)} outstanding`);
    for (const purpose of ["receipt", "invoice", "payment_reminder"]) await expect(page.locator(`[data-testid="delivery"][data-purpose="${purpose}"]`)).toHaveCount(0);
    await look(page, "t14-05-agreement-summary");
  } finally {
    await ctx.close();
  }
});

test("an Estimator gets a notice and no request; Crew are sent to /crew and refused by every money route", async ({ browser }) => {
  const est = await signedIn(browser, estimator, 4);
  try {
    const requests: string[] = [];
    est.page.on("request", (r) => {
      if (r.url().includes("/payments")) requests.push(`${r.method()} ${r.url()}`);
    });
    await est.page.goto(paymentsPath(projectId));
    await expect(est.page.getByTestId("payments-denied")).toHaveText("Payments are Owner/Admin only.");
    await est.page.waitForTimeout(500);
    expect(requests.filter((r) => r.includes("/api/"))).toEqual([]);
    await look(est.page, "t14-06-payments-estimator");
    await est.page.goto(`/projects/${projectId}/agreement`);
    await expect(est.page.getByTestId("agreement-state")).toHaveText("Executed");
    await expect(est.page.getByTestId("payments-summary")).toHaveCount(0);
    await expect(est.page.getByTestId("payments-link")).toHaveCount(0);
    await est.page.goto(`/projects/${projectId}/quote`);
    // A31a: old `agreement-link` is the Agreement tab of nav "Job tabs". old: `payments-link` count 0 for the Estimator on the Quote page. The new frame draws every tab for every
    // role (A28's rule), so the Payments tab is there and the page it opens says "Owner/Admin only" (asserted above); the refusal below is the money check.
    await expect(est.page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Agreement" })).toBeVisible();
    expect((await est.ctx.request.get(`/api/projects/${projectId}/payments`)).status()).toBe(403);
    const post = await est.ctx.request.post(`/api/agreements/${agreementId}/payments`, {
      data: { idempotencyKey: randomUUID(), kind: "settled", amount: "1.00", installment: "final", payerType: "homeowner", occurredOn: centralDay() },
      headers: { origin: baseURL },
    });
    expect(post.status()).toBe(403);
    const agreementBody = await (await est.ctx.request.get(`/api/projects/${projectId}/agreement`)).json();
    expect(agreementBody.can.payment).toBe(false);
    expect(agreementBody.payments).toBeNull();
    const deliveries = (await (await est.ctx.request.get(`/api/projects/${projectId}/deliveries`)).json()).deliveries as { purpose: string }[];
    expect(deliveries.filter((d) => ["receipt", "invoice", "payment_reminder"].includes(d.purpose))).toEqual([]);
  } finally {
    await est.ctx.close();
  }

  const c = await signedIn(browser, crew, 5);
  try {
    await c.page.goto(paymentsPath(projectId));
    await expect(c.page).toHaveURL(/\/crew$/);
    const docs = (await ok("GET", `/api/projects/${projectId}/payments`, undefined, 200)).documents as { id: string }[];
    expect(docs.length).toBeGreaterThan(0);
    for (const path of [`/api/projects/${projectId}/payments`, `/api/payment-documents/${docs[0]!.id}/pdf`]) expect((await c.ctx.request.get(path)).status(), path).toBe(403);
    for (const path of [`/api/agreements/${agreementId}/payments`, `/api/agreements/${agreementId}/invoices`, `/api/agreements/${agreementId}/payment-schedules`]) {
      expect((await c.ctx.request.post(path, { data: { idempotencyKey: randomUUID() }, headers: { origin: baseURL } })).status(), path).toBe(403);
    }
    const jobs = await c.ctx.request.get("/api/crew/jobs");
    expect(jobs.status()).toBe(200);
    expect(await jobs.text()).not.toMatch(/_cents"/);
  } finally {
    await c.ctx.close();
  }
});
