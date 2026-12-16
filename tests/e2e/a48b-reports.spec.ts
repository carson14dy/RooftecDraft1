import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, type Page, expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A48b: /reports on the live app, on a seeded job: an executed agreement (its signing windows running), a payment schedule and an invoice nobody has paid.
// The Owner opens /reports; the paperwork dates, the receivables, the unpaid invoices by age (counts), the margin
// (unknown, with its reason) and the two timers draw from the server's answers, with none of the design's sample. With the revenue switch off there is no
// receivables total row and the CPA export says totals are off; with it on, the total row draws and the CSV downloads. Sales, the Project manager and the
// General contractor with no Reports level see the permission panel; a member with a stored Reports Read sees the Sales board (the dates, every other
// section "Owner only."); Crew are sent to their phone. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.use({ actionTimeout: 15_000 });

const client = clientFor("a48b-reports");
const stamp = Date.now();

interface Login { email: string; password: string }
let baseURL = "";
let owner: Login;
const who: Record<"sales" | "pm" | "gc" | "crew" | "salesRead", Login> = {} as never;
let ownerApi: APIRequestContext;
let ownerUserId = "";
const memberId: Record<string, string> = {};
let db: pg.Pool;
let projectId = "";
let agreementId = "";
let jobNumber = "";
const DEPOSIT = "3000.00";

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

/** A Project with one synthetic owner contact, a measured roof and an approved typed price. */
async function approvedProject() {
  const n = (stamp % 1000) * 10 + 480;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Agreement", nextActionDue: "2026-12-20",
    contact: { name: "Reports Example", phone: "605-555-0481", consentText: true, email: `reports.${n}@example.test`, consentEmail: true },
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

/** A plain lead (no quote) with a source, optionally retired with a reason: the W8 counts' seeds. */
async function plainLead(n: number, leadSource: string, retire?: string) {
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource, nextAction: "Call", nextActionDue: "2026-12-20",
    contact: { name: "Counts Example", phone: "605-555-0482", consentText: true, email: `counts.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Counts Ave`, city: "Sioux Falls", lat: 43.56, lng: -96.75, locationSource: "manual_pin" },
  });
  const id = created.project.id as string;
  if (retire) await ok("POST", `/api/projects/${id}/retire`, { reason: retire, revision: created.project.revision }, 200);
  return id;
}

/** An executed agreement (signed paper, oral notice): its signing windows are running. */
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
  await ok("POST", `/api/agreements/${agreement.id}/execute`, { idempotencyKey: randomUUID(), revision: noticed.agreement.revision, executedCopyTo: [{ projectContactId: contact.projectContactId, channel: "in_person" }] }, 200);
  return { projectId: id, agreementId: agreement.id };
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a48b-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A48b Roofing", "--email", owner.email, "--name", "A48b Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  const invite = async (key: keyof typeof who, role: "general_contractor" | "estimator" | "project_manager" | "crew"): Promise<string> => {
    const login = { email: `a48b-${key}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${key}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A48b ${key}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    who[key] = login;
    memberId[key] = invited.member.id as string;
    return memberId[key]!;
  };
  await invite("sales", "estimator");
  await invite("pm", "project_manager");
  await invite("gc", "general_contractor");
  await invite("crew", "crew");
  // A second Sales person with a stored Reports Read: the Sales board.
  const readId = await invite("salesRead", "estimator");
  await ok("POST", "/api/permissions/members", { membershipId: readId, area: "reports", level: "read" });
  await anon.dispose();

  ({ projectId, agreementId } = await executedAgreement());
  // The W8 counts' seeds: a lead from a canvass, a yard sign lead retired as "No response" (the executed job above came from a referral; it has an
  // approved and accepted quote).
  const seedN = (stamp % 1000) * 10 + 7;
  await plainLead(seedN, "canvass");
  await plainLead(seedN + 1, "yard_sign", "no_response");
  jobNumber = `P-${(await db.query<{ job_number: number }>("select job_number from project where id = $1", [projectId])).rows[0]!.job_number}`;
  // A payment schedule of three, and the deposit invoiced: 3,000.00 is unpaid.
  await ok("POST", `/api/agreements/${agreementId}/payment-schedules`, { idempotencyKey: randomUUID(), deposit: DEPOSIT, progress: "3000.00", final: "3250.00", dueUpon: { deposit: "At signing", progress: "At material delivery", final: "At completion" } });
  await ok("POST", `/api/agreements/${agreementId}/invoices`, { idempotencyKey: randomUUID(), installment: "deposit" });
  // The first contact on the job was stored two hours after the inquiry (the timers read stored events only).
  await inTestDb("update project set inquiry_received_at = now() - interval '2 days', first_contact_at = now() - interval '2 days' + interval '9 minutes' where id = $1", [projectId]);
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

async function signedIn(browser: Browser, login: Login, n: number) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: client(n), timezoneId: "America/Chicago", acceptDownloads: true });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const main = (page: Page) => page.locator("main");
const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Report sections" }).getByRole("link", { name, exact: true });

/** The design's sample strings for this board: none may reach the live page. */
const SAMPLE = ["Carson DeYoung", "Saturday, November 14", "As of 10:12 am", "P-1039", "P-1036", "P-1032", "P-1041", "Lindgren", "skylight flashing kits", "Nightly count", "Since Oct 20", "$23,400", "incomplete: a cost is unknown", "Quote v1 re-issued as v2", "Baseline entered by Carson", "Nov 14, 10:12 am"];
async function noSample(page: Page) {
  const text = await page.evaluate(() => (document.querySelector("main") as HTMLElement).innerText);
  for (const s of SAMPLE) expect(text, s).not.toContain(s);
}

test("the Owner opens Reports and reads the seeded job's dates, receivables, ages, margin and timers; totals off", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  try {
    // The pinned shell has no Reports item in its sidebar, and the Dashboard's own links to Reports stay off (pgReportsOn, app/pages/dashboard/bag.ts):
    // the page is reached by its address until a task turns one of them on. The shell's own link resolves to it (tests/unit/shell-links.test.ts).
    await page.goto("/reports");
    await expect(page).toHaveURL(/\/reports$/);
    await expect(page).toHaveTitle("Reports and exports · Rooftec");
    await expect(page.getByRole("heading", { name: "Reports and exports" })).toBeVisible();

    // Paperwork dates: the executed agreement's two signing windows, with the job and its source. No design header line, no sample row.
    const dates = main(page).locator('[data-s="dates"]');
    await expect(dates.locator("tbody tr", { hasText: "SD signing window ends" })).toContainText(jobNumber);
    await expect(dates.locator("tbody tr", { hasText: "FTC cancellation window ends" })).toContainText(jobNumber);
    await expect(dates.locator("tbody tr", { hasText: "SD signing window ends" }).getByRole("link", { name: "Agreement" })).toHaveAttribute("href", `/projects/${projectId}/agreement`);
    await expect(main(page).locator(".pg-hd .pg-hdt > p")).toBeHidden();
    await noSample(page);

    // Receivables: the job's unpaid deposit and the company total row. Gates 3 (Carson, 2026-12-16: "Nothing for the owner should be blocked"):
    // the Owner always sees company totals; the switch governs the other roles.
    await tab(page, "Receivables by job").click();
    await expect(page).toHaveURL(/#receivables$/);
    const rec = main(page).locator('[data-s="receivables"]');
    const row = rec.locator("> .pg-tw tbody tr", { hasText: jobNumber });
    await expect(row).toContainText("$3,000.00");
    await expect(row.getByRole("link", { name: jobNumber })).toHaveAttribute("href", `/projects/${projectId}/payments`);
    await expect(rec.locator("> .pg-tw tfoot")).toHaveCount(1);
    await expect(rec).not.toContainText("Company totals are off for your role.");
    // The columns with no source are not drawn; only the job and Outstanding are.
    await expect(rec.locator("> .pg-tw thead th:visible")).toHaveText(["Job", "Outstanding"]);
    // Unpaid invoices by age: counts, one total row of counts, no dollars.
    const ages = rec.locator('[data-s="aging"]');
    await expect(ages.locator("tfoot")).toContainText("1 invoice");
    await expect(ages.locator("tfoot")).not.toContainText("$");
    await noSample(page);

    // Margin: unknown with its reason, never $0.
    await tab(page, "Margin by job").click();
    const mar = main(page).locator('[data-s="margin"]');
    const mrow = mar.locator("tbody tr", { hasText: jobNumber });
    await expect(mrow).toContainText("Margin unknown:");
    await expect(mrow).toContainText("$9,250.00");
    await expect(mar.locator("tfoot")).toHaveCount(0);
    await expect(mar).not.toContainText("$0.00");
    await noSample(page);

    // Speed and quality: the two timers, from stored events.
    await tab(page, "Speed and quality").click();
    const q = main(page).locator('[data-s="quality"]');
    await expect(q.locator("tr", { hasText: "Median inquiry to first contact" })).toContainText(/\d+(\.\d)? min \(1 lead\)/);
    await expect(q.locator("tr", { hasText: "Arrival on site to approved document" })).toContainText("unknown: no events yet");
    // Sections to PDF (A48a part 3): the engine's median over the seeded quote, against the 5 minute pass mark (the sections were entered seconds before the approval).
    const sectionsRow = q.locator("tr", { hasText: "Median sections entered to approved document" });
    await expect(sectionsRow).toContainText(/\d+(\.\d)? min \(1 quote\): Met/);
    await expect(sectionsRow).toContainText("5 min or less");
    const timers = (await ok("GET", "/api/timers/by-job", undefined, 200)) as { medians: { sectionsToApproval: { recorded: boolean; minutes?: number; jobs?: number } } };
    expect(timers.medians.sectionsToApproval).toMatchObject({ recorded: true, jobs: 1 });
    // Draft against measured: the seeded roof has a measured area and no draft, so it is not logged (never a 0), and no accuracy is claimed.
    const draftRow = q.locator("tr", { hasText: "Draft against measured" }).first();
    await expect(draftRow).toContainText("0 of 1 logged");
    await expect(draftRow).toContainText("no accuracy is claimed");
    await expect(q.locator("> .pg-sub2:nth-child(9) tbody tr")).toHaveCount(1);
    await expect(q.locator("> .pg-sub2:nth-child(9) tbody tr")).toContainText("2500.00 sq ft");
    const roofCells = q.locator("> .pg-sub2:nth-child(9) tbody tr td");
    await expect(roofCells.nth(0).locator(".kit-val")).toHaveText("unknown"); // the draft cell: not set, never 0
    await expect(roofCells.nth(1)).toHaveText("2500.00 sq ft");
    await expect(roofCells.nth(2)).toHaveText("unknown"); // measured known, draft not: not "not measured", never 0
    // The three W8 count parts, the fix log and draft against measured draw (coverage stays off, by place).
    await expect(q.locator(".pg-sub2:visible")).toHaveCount(5);
    await expect(q.locator("> .pg-sub2:nth-child(7) ul.pg-log > li")).toHaveCount(0);
    await expect(q.locator(".pg-qbar > p")).toContainText("Baseline not entered.");
    const srcPart = q.locator('[data-s="sources"]');
    await expect(srcPart.locator("tbody tr", { hasText: "Referral" })).toContainText("1");
    await expect(srcPart.locator("tbody tr", { hasText: "Canvass" }).locator("td")).toHaveText("1");
    await expect(srcPart.locator("tbody tr", { hasText: "Yard sign" }).locator("td")).toHaveText("1");
    await expect(srcPart.locator("tbody tr", { hasText: "Phone call" }).locator("td")).toHaveText("0");
    await expect(srcPart.locator("tfoot td")).toHaveText("3");
    await expect(srcPart.getByRole("link", { name: "Referral, 1 lead. Open the jobs from this source" })).toHaveAttribute("href", "/index#tab=jobs&source=referral");
    await expect(srcPart.getByRole("link", { name: "Other" })).toHaveCount(0);
    await expect(srcPart.locator("p:visible")).toHaveCount(0);
    expect(await q.innerText()).not.toContain("12 Opportunity Leads");
    // Quotes accepted of approved: the seeded job's quote, the server's own share words.
    const quotes = (await ok("GET", "/api/counts/quotes", undefined, 200)) as { all: { name: string; approved: number; accepted: number; share: string }; byPerson: { name: string }[] };
    expect(quotes.all).toMatchObject({ name: "All approved quotes", approved: 1, accepted: 1, share: "100%" });
    const accPart = q.locator('[data-s="accepted"]');
    await expect(accPart.locator("tfoot")).toContainText("All approved quotes");
    await expect(accPart.locator("tfoot td")).toHaveText(["1", "1", "100%"]);
    await expect(accPart.locator("tbody .pg-ghl")).toHaveText(["By person", "By lead source"]);
    await expect(accPart.locator("tbody").nth(1).locator("tr:not(.pg-gh)")).toHaveCount(1);
    await expect(accPart.locator("tbody").nth(1)).toContainText("Referral");
    for (const p of quotes.byPerson) await expect(accPart.locator("tbody").first(), p.name).toContainText(p.name);
    // Retired by reason: one "No response", the reasons in the server's order (never "Completed").
    const retPart = q.locator('[data-s="retired"]');
    await expect(retPart.locator("tbody tr", { hasText: "No response" }).locator("td")).toHaveText("1");
    await expect(retPart.locator("tbody tr", { hasText: "Duplicate" }).locator("td")).toHaveText("0");
    await expect(retPart.locator("tbody tr", { hasText: "Completed" })).toHaveCount(0);
    await expect(retPart.locator("tfoot td")).toHaveText("1");
    await q.locator("tr", { hasText: "Median inquiry to first contact" }).getByRole("button", { name: /Open how it is counted/ }).click();
    await expect(page.locator('[data-sh-pop="PG-FIG"]')).toContainText("Median inquiry to first contact");
    await page.keyboard.press("Escape");
    await noSample(page);

    // Exports: the Owner's CPA export never says totals are off (gates 3); the download itself is the next test's.
    await tab(page, "Exports").click();
    await expect(main(page).locator('[data-s="exports"] .pg-exl > li:visible')).toHaveCount(2);
    await expect(main(page).getByRole("alert").filter({ hasText: "Company totals are off for your role." })).toHaveCount(0);
    await noSample(page);
    // Door counts have no source: no Canvass tab, and the address #canvass lands on the dates.
    await expect(tab(page, "Canvass")).toHaveCount(0);
    expect(problems).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("with the revenue switch on, the receivables total row draws and the CPA CSV downloads", async ({ browser }) => {
  await ok("POST", "/api/company/revenue-switch", { role: "owner_admin", on: true, confirmed: true }, 200);
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto("/reports#receivables");
    const rec = main(page).locator('[data-s="receivables"]');
    await expect(rec.locator("> .pg-tw tfoot")).toHaveCount(1);
    await expect(rec.locator("> .pg-tw tfoot")).toContainText("All jobs");
    // The total is the server's company sum (this company's one receivable); unknown stays unknown, never $0.
    await expect(rec.locator("> .pg-tw tfoot")).toContainText(/\$[\d,]+\.\d\d|unknown/);
    await expect(rec).not.toContainText("Company totals are off for your role.");
    // The W8 counts are counts, not company money: the same with the switch on.
    await tab(page, "Speed and quality").click();
    await expect(main(page).locator('[data-s="sources"] tfoot td')).toHaveText("3");
    await expect(main(page).locator('[data-s="accepted"] tfoot td')).toHaveText(["1", "1", "100%"]);
    await expect(main(page).locator('[data-s="retired"] tfoot td')).toHaveText("1");
    await tab(page, "Receivables by job").click();
    await expect(rec.locator("> .pg-tw tfoot td:visible")).toHaveCount(1);
    await noSample(page);

    // The CPA export: From and To, fetched, downloaded as the server names it.
    await tab(page, "Exports").click();
    const ledger = main(page).locator("section", { hasText: "Lists as CSV" });
    await ledger.locator("#pg-own-from").fill(centralDay(-30));
    await ledger.locator("#pg-own-to").fill(centralDay(1));
    const [csv] = await Promise.all([page.waitForEvent("download"), ledger.getByRole("button", { name: "Export CSV", exact: true }).first().click()]);
    expect(csv.suggestedFilename()).toBe(`cpa-export-${centralDay(-30)}-to-${centralDay(1)}.csv`);
    const text = readFileSync((await csv.path())!, "utf8");
    expect(text.split("\r\n")[0]).toContain("job");
    await expect(ledger.getByRole("alert")).toContainText("The CPA export was downloaded.");
    // owner6 (Carson, 2026-12-15): the Accrual basis downloads the accrual CSV under its own name, with the basis in every row.
    await ledger.locator("#pg-own-basis").selectOption("accrual");
    const [accrual] = await Promise.all([page.waitForEvent("download"), ledger.getByRole("button", { name: "Export CSV", exact: true }).first().click()]);
    expect(accrual.suggestedFilename()).toBe(`cpa-export-accrual-${centralDay(-30)}-to-${centralDay(1)}.csv`);
    const accrualLines = readFileSync((await accrual.path())!, "utf8").split("\r\n").filter(Boolean);
    expect(accrualLines[0]).toContain("revenue_cents");
    expect(accrualLines[0]!.endsWith(",basis")).toBe(true);
    for (const line of accrualLines.slice(1)) expect(line.endsWith(",accrual")).toBe(true);
    await ledger.locator("#pg-own-basis").selectOption("cash");
    // From after To is said and nothing is fetched.
    await ledger.locator("#pg-own-from").fill(centralDay(2));
    await ledger.getByRole("button", { name: "Export CSV", exact: true }).first().click();
    await expect(ledger.getByRole("alert")).toContainText("From is on or before To.");
    // A list as CSV.
    const [list] = await Promise.all([page.waitForEvent("download"), ledger.getByRole("button", { name: "Export the Jobs list as CSV" }).click()]);
    expect(list.suggestedFilename()).toBe("index-jobs.csv");
    expect(readFileSync((await list.path())!, "utf8")).toContain(jobNumber);
  } finally {
    await ctx.close();
    await ok("POST", "/api/company/revenue-switch", { role: "owner_admin", on: false }, 200);
  }
});

test("the Owner logs a paperwork fix against the job's agreement, enters a baseline and records a review result, and sees each on the board", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 20);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  try {
    const docs = (await ok("GET", `/api/projects/${projectId}/documents`, undefined, 200)).documents as { id: string; kind: string }[];
    const agreementDoc = docs.find((d) => d.kind === "agreement")!;
    expect(agreementDoc, JSON.stringify(docs)).toBeTruthy();
    await page.goto("/reports#quality");
    const q = main(page).locator('[data-s="quality"]');
    await expect(q.locator(".pg-qbar > p")).toContainText("Baseline not entered.");

    // ---- the fix log: the sheet checks its choices, the server's 400 is shown on its field, then the line is saved and drawn
    await q.getByRole("button", { name: "Log a paperwork fix…" }).click();
    const fix = page.locator('[data-sh-pop="PG-FIX"]');
    await expect(fix.locator("#pg-f-job > option")).not.toHaveCount(1);
    await fix.getByRole("button", { name: "Save" }).click();
    await expect(fix.getByRole("alert")).toContainText("Nothing was saved. Choose the job.");
    await expect(fix.locator("#pg-f-doc")).toBeDisabled();
    await fix.locator("#pg-f-job").selectOption(projectId);
    await expect(fix.locator("#pg-f-doc")).toBeEnabled();
    await expect(fix.locator("#pg-f-doc > option", { hasText: /Agreement/ })).toHaveCount(1);
    await fix.locator("#pg-f-doc").selectOption(agreementDoc.id);
    await fix.locator("#pg-f-what").fill("Agreement re-issued to correct the deposit line");
    await fix.locator("#pg-f-min").fill("0");
    await fix.getByRole("button", { name: "Save" }).click();
    await expect(fix.locator("#pg-e-min")).toContainText("minutes is a whole number, 1 to 999.");
    await expect(fix.locator("#pg-f-min")).toHaveAttribute("aria-invalid", "true");
    await expect(fix.getByRole("button", { name: "Save" })).toBeEnabled();
    await expect((await ok("GET", "/api/pilot/fixes", undefined, 200)).count).toBe(0);
    await fix.locator("#pg-f-min").fill("12");
    await fix.getByRole("button", { name: "Save" }).click();
    await expect(fix).toHaveCount(0);
    const log = q.locator("> .pg-sub2:nth-child(7) ul.pg-log > li");
    await expect(log).toHaveCount(1);
    await expect(log).toContainText(jobNumber);
    await expect(log).toContainText("Agreement re-issued to correct the deposit line");
    await expect(log.locator(".pg-tag")).toContainText("12 min");
    await expect(log.getByRole("link", { name: jobNumber })).toHaveAttribute("href", `/projects/${projectId}`);
    const fixes = await ok("GET", "/api/pilot/fixes", undefined, 200);
    expect(fixes.count).toBe(1);
    expect(fixes.lines[0]).toMatchObject({ jobId: projectId, what: "Agreement re-issued to correct the deposit line", minutes: 12, document: { kind: "agreement", id: agreementDoc.id } });

    // ---- the baseline: a missing number is the server's message on its field; then the line reads the five numbers
    await q.getByRole("button", { name: "Enter baseline…" }).click();
    const base = page.locator('[data-sh-pop="PG-BASE"]');
    for (const [id, v] of [["fixes", "2"], ["arriveMinutes", "240"], ["roofMinutes", "300"], ["officeMinutes", "90"]] as const) await base.locator(`#pg-f-${id}`).fill(v);
    await base.getByRole("button", { name: "Save" }).click();
    await expect(base.locator("#pg-e-photosDocuments")).toContainText("photosDocuments is a whole number, 0 to 9999.");
    await base.locator("#pg-f-photosDocuments").fill("40");
    await base.getByRole("button", { name: "Save" }).click();
    await expect(base).toHaveCount(0);
    await expect(q.locator(".pg-qbar > p")).toContainText("Baseline entered by A48b Owner");
    await expect(q.locator(".pg-qbar > p")).toContainText("2 fixes, 240 min arrival to approved quote, 300 min on the roof, 90 office min, 40 photos and documents per job.");
    await expect(q.getByRole("button", { name: "Enter a new baseline…" })).toBeVisible();
    expect((await ok("GET", "/api/pilot/baseline", undefined, 200)).current).toMatchObject({ fixes: 2, arriveMinutes: 240, roofMinutes: 300, officeMinutes: 90, photosDocuments: 40 });

    // ---- a review result: the day is not after today; the figure's row then reads the result
    const wipeRow = q.locator('tr[data-fig="wipe"]');
    await expect(wipeRow).toContainText("unknown: no events yet");
    await q.getByRole("button", { name: "Record a review result…" }).click();
    const rev = page.locator('[data-sh-pop="PG-REV"]');
    await rev.getByRole("button", { name: "Save" }).click();
    await expect(rev.getByRole("alert")).toContainText("Nothing was saved. Choose the figure.");
    await expect(rev.locator(".sv-err", { hasText: "Choose Passed or Did not pass." })).toBeVisible();
    await rev.locator("#pg-f-fig").selectOption("wipe");
    await rev.getByRole("button", { name: "Did not pass" }).click();
    await expect(rev.getByRole("button", { name: "Did not pass" })).toHaveAttribute("aria-pressed", "true");
    await expect(rev.locator("#pg-f-date")).toHaveValue(centralDay());
    await rev.locator("#pg-f-date").fill(centralDay(2));
    await rev.locator("#pg-f-who").fill("Pat Checker");
    await rev.locator("#pg-f-note").fill("two photos missing after the wipe");
    await rev.getByRole("button", { name: "Save" }).click();
    await expect(rev.locator("#pg-e-date")).toContainText("checkedOn is not after today.");
    await rev.locator("#pg-f-date").fill(centralDay());
    await rev.getByRole("button", { name: "Save" }).click();
    await expect(rev).toHaveCount(0);
    await expect(wipeRow).toContainText("Did not pass, checked by Pat Checker");
    await expect(wipeRow).toContainText("Not met");
    await expect(wipeRow).toContainText("1 result recorded");
    await wipeRow.getByRole("button", { name: /Open how it is counted/ }).click();
    await expect(page.locator('[data-sh-pop="PG-FIG"]')).toContainText("Did not pass, checked by Pat Checker");
    await expect(page.locator('[data-sh-pop="PG-FIG"]')).toContainText("two photos missing after the wipe");
    await page.keyboard.press("Escape");
    await expect(q.locator('tr[data-fig="restore"]')).toContainText("unknown: no events yet");
    await noSample(page);
    expect(problems).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("a pilot part whose read failed says so in its own part, hides its list and button, and the others still draw", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 21);
  try {
    await page.route("**/api/pilot/fixes", (r) => r.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
    await page.route("**/api/pilot/reviews", (r) => r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "forbidden", message: "no" }) }));
    await page.goto("/reports#quality");
    const q = main(page).locator('[data-s="quality"]');
    await expect(q.locator(".pg-qbar > p")).toContainText("Baseline entered by A48b Owner");
    await expect(main(page).getByRole("alert").filter({ hasText: "Paperwork fix log cannot be shown right now. That is not the same as none." })).toBeVisible();
    await expect(main(page).getByRole("alert").filter({ hasText: "Only the Owner or an Admin reads Review results." })).toBeVisible();
    await expect(q.locator("> .pg-sub2:nth-child(7) ul.pg-log")).toBeHidden();
    await expect(q.getByRole("button", { name: "Log a paperwork fix…" })).toBeHidden();
    await expect(q.getByRole("button", { name: "Record a review result…" })).toBeHidden();
    await expect(q.getByRole("button", { name: "Enter a new baseline…" })).toBeVisible();
    await expect(q.locator("tr[data-fig=wipe]")).toHaveCount(0);
    await noSample(page);
  } finally {
    await ctx.close();
  }
});

test("a save the server fails keeps the sheet open and says so, the retry sends the same idempotency key and an edit sends a new one; nothing is stored", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 23);
  try {
    const keys: string[] = [];
    const before = ((await ok("GET", "/api/pilot/reviews", undefined, 200)).history as unknown[]).length;
    // Every write is answered 500 here (the GETs go on to the server): nothing is stored, so the other tests' counts stand.
    await page.route("**/api/pilot/reviews", async (r) => {
      if (r.request().method() !== "POST") return r.fallback();
      keys.push((r.request().postDataJSON() as { idempotencyKey: string }).idempotencyKey);
      await r.fulfill({ status: 500, contentType: "application/json", body: "{}" });
    });
    await page.goto("/reports#quality");
    const q = main(page).locator('[data-s="quality"]');
    await q.getByRole("button", { name: "Record a review result…" }).click();
    const rev = page.locator('[data-sh-pop="PG-REV"]');
    await rev.locator("#pg-f-fig").selectOption("restore");
    await rev.getByRole("button", { name: "Passed" }).click();
    await rev.locator("#pg-f-who").fill("Pat Checker");
    await rev.getByRole("button", { name: "Save" }).click();
    await expect(rev.getByRole("alert")).toContainText("Nothing was saved. Try again.");
    await expect(rev).toBeVisible();
    await expect(rev.getByRole("button", { name: "Save" })).toBeEnabled();
    await expect(page.locator(".sh-toast")).toHaveCount(0);
    expect(keys).toHaveLength(1);
    // the same body again: the same key
    await rev.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => keys.length).toBe(2);
    await expect(rev.getByRole("alert")).toContainText("Nothing was saved. Try again.");
    expect(keys[1]).toBe(keys[0]);
    // an edited field: a new key
    await rev.locator("#pg-f-who").fill("Pat Checker Jr");
    await rev.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => keys.length).toBe(3);
    expect(keys[2]).not.toBe(keys[0]);
    await expect(rev.getByRole("alert")).toContainText("Nothing was saved. Try again.");
    await expect(rev).toBeVisible();
    await expect(page.locator(".sh-toast")).toHaveCount(0);
    expect(((await ok("GET", "/api/pilot/reviews", undefined, 200)).history as unknown[]).length).toBe(before);
  } finally {
    await ctx.close();
  }
});

test("a save that finishes after its sheet was closed and another opened says it saved and leaves the new sheet as it is", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 24);
  try {
    let release: () => void = () => undefined;
    const held = new Promise<void>((done) => (release = done));
    let asked = 0;
    await page.route("**/api/pilot/reviews", async (r) => {
      if (r.request().method() !== "POST") return r.fallback();
      asked++;
      await held;
      // The write is answered as saved without being stored: the page only reads the status.
      await r.fulfill({ status: 201, contentType: "application/json", body: "{}" });
    });
    await page.goto("/reports#quality");
    const q = main(page).locator('[data-s="quality"]');
    await q.getByRole("button", { name: "Record a review result…" }).click();
    const rev = page.locator('[data-sh-pop="PG-REV"]');
    await rev.locator("#pg-f-fig").selectOption("restore");
    await rev.getByRole("button", { name: "Passed" }).click();
    await rev.locator("#pg-f-who").fill("Pat Checker");
    await rev.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => asked).toBe(1);
    await page.keyboard.press("Escape");
    await expect(rev).toHaveCount(0);
    await q.getByRole("button", { name: /Enter (a new )?baseline…/ }).click();
    const base = page.locator('[data-sh-pop="PG-BASE"]');
    await base.locator("#pg-f-fixes").fill("7");
    release();
    await expect(page.locator(".sh-toast")).toContainText("Review result recorded.");
    await expect(base).toBeVisible();
    await expect(base.locator("#pg-f-fixes")).toHaveValue("7");
    await expect(base.getByRole("button", { name: "Save" })).toBeEnabled();
  } finally {
    await ctx.close();
  }
});

test("in Español the pilot parts read in Spanish and typed text stays as typed", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 22);
  try {
    expect((await ctx.request.put("/api/me/language", { data: { language: "es" }, headers: { origin: baseURL } })).ok()).toBe(true);
    await page.goto("/reports#quality");
    const q = main(page).locator('[data-s="quality"]');
    await expect(q.locator(".pg-qbar > p")).toContainText("Línea base ingresada por A48b Owner");
    await expect(q.getByRole("button", { name: "Registrar una corrección de papeleo…" })).toBeVisible();
    await expect(q.locator("> .pg-sub2:nth-child(7) h3")).toHaveText("Registro de correcciones de papeleo");
    await expect(q.locator("> .pg-sub2:nth-child(7) ul.pg-log > li > span").first()).toContainText("Agreement re-issued to correct the deposit line");
    await expect(q.locator('tr[data-fig="wipe"]')).toContainText("No aprobado, revisó Pat Checker");
    await expect(q.locator('tr[data-fig="restore"]')).toContainText("desconocido: aún no hay eventos");
    // a sheet's missing-choice line reads whole in Español, never half in English
    await q.getByRole("button", { name: "Registrar un resultado de revisión…" }).click();
    const rev = page.locator('[data-sh-pop="PG-REV"]');
    await rev.getByRole("button", { name: "Guardar" }).click();
    await expect(rev.getByRole("alert")).toHaveText("No se guardó nada. Elija la cifra.");
    await page.keyboard.press("Escape");
    expect((await ctx.request.put("/api/me/language", { data: { language: "en" }, headers: { origin: baseURL } })).ok()).toBe(true);
  } finally {
    await ctx.close();
  }
});

/** The revenue-switch role each office login is counted under (Crew have no switch). */
const SWITCH_ROLE = { sales: "estimator", pm: "project_manager", gc: "general_contractor", salesRead: "estimator" } as const;
/** Runs the body with the company totals switch off, then on for the one role, and restores it off after. */
async function withSwitch(role: string | null, body: (on: boolean) => Promise<void>) {
  for (const on of [false, true]) {
    if (on && role) await ok("POST", "/api/company/revenue-switch", { role, on: true, confirmed: true }, 200);
    try {
      await body(on);
    } finally {
      if (on && role) await ok("POST", "/api/company/revenue-switch", { role, on: false }, 200);
    }
  }
}
const COUNTS = ["/api/counts/sources", "/api/counts/quotes", "/api/counts/retired"];
const PILOT = ["/api/pilot/fixes", "/api/pilot/baseline", "/api/pilot/reviews"];
const CPA = "/api/reports/cpa-export.csv?from=2026-01-01&to=2026-12-31";

test("Sales, the Project manager and the General contractor with no Reports level see the permission panel, with the revenue switch off and on; Crew are sent to their phone", async ({ browser }) => {
  for (const [i, key] of (["sales", "pm", "gc"] as const).entries()) {
    await withSwitch(SWITCH_ROLE[key], async (on) => {
      const { ctx, page } = await signedIn(browser, who[key], 10 + i);
      const label = `${key}, switch ${on ? "on" : "off"}`;
      try {
        await page.goto("/reports");
        await expect(page.getByRole("heading", { name: "Reports are for the Owner." })).toBeVisible();
        await expect(page.locator(".kit-perm")).toContainText("Your own work is on the Dashboard.");
        await expect(page.locator('[data-s]')).toHaveCount(0);
        await expect(page.locator("tfoot")).toHaveCount(0);
        expect((await page.request.get("/api/receivables/by-job")).status(), label).toBe(403);
        expect((await page.request.get("/api/receivables/unpaid-by-age")).status(), label).toBe(403);
        expect((await page.request.get("/api/margin/by-job")).status(), label).toBe(403);
        expect((await page.request.get(CPA)).status(), label).toBe(403);
        for (const r of COUNTS) expect((await page.request.get(r)).status(), `${label} ${r}`).toBe(403);
        for (const r of PILOT) expect((await page.request.get(r)).status(), `${label} ${r}`).toBe(403);
      } finally {
        await ctx.close();
      }
    });
  }
  await withSwitch(null, async (on) => {
    const { ctx, page } = await signedIn(browser, who.crew, 14);
    try {
      await page.goto("/reports");
      await expect(page).toHaveURL(/\/crew/);
      expect((await page.request.get("/api/receivables/by-job")).status(), `crew, switch ${on}`).toBe(403);
      expect((await page.request.get(CPA)).status(), `crew, switch ${on}`).toBe(403);
    } finally {
      await ctx.close();
    }
  });
});

test("a member with a stored Reports Read sees the Sales board, with the revenue switch off and on, as Sales, the Project manager and the General contractor: the dates, and Owner only on every other section", async ({ browser }) => {
  // The Project manager and the General contractor get the same stored Read the Sales person has (set here, taken away after).
  const granted: { key: "salesRead" | "pm" | "gc"; n: number }[] = [{ key: "salesRead", n: 15 }, { key: "pm", n: 17 }, { key: "gc", n: 18 }];
  try {
    for (const g of granted) if (g.key !== "salesRead") await ok("POST", "/api/permissions/members", { membershipId: memberId[g.key], area: "reports", level: "read" });
    for (const { key, n } of granted) {
      await withSwitch(SWITCH_ROLE[key], async (on) => {
        const { ctx, page } = await signedIn(browser, who[key], n);
        const label = `${key}, switch ${on ? "on" : "off"}`;
        try {
          const asked: string[] = [];
          page.on("request", (r) => { if (r.url().includes("/api/counts/") || r.url().includes("/api/pilot/")) asked.push(r.url()); });
          await page.goto("/reports");
          const dates = main(page).locator('[data-s="dates"]');
          await expect(dates.locator("tbody tr", { hasText: "SD signing window ends" }), label).toContainText(jobNumber);
          // No amount anywhere on the Sales board, and no totals row.
          await expect(main(page), label).not.toContainText("$");
          await expect(main(page).locator("tfoot"), label).toHaveCount(0);
          for (const name of ["Receivables by job", "Margin by job", "Exports", "Speed and quality"]) {
            await tab(page, name).click();
            await expect(main(page).getByRole("heading", { name: "Owner only." }), `${label}, ${name}`).toBeVisible();
            await expect(main(page).locator("table"), `${label}, ${name}`).toHaveCount(0);
          }
          await expect(main(page)).not.toContainText("Median inquiry to first contact");
          // The three W8 count parts: "Owner only." with no request made for them, and the routes refuse this person.
          await expect(main(page).locator('[data-s="sources"], [data-s="accepted"], [data-s="retired"]'), label).toHaveCount(0);
          expect(asked, label).toEqual([]);
          for (const r of COUNTS) expect((await page.request.get(r)).status(), `${label} ${r}`).toBe(403);
          // The pilot records (fix log, baseline, review results) likewise: "Owner only." with no request, and the routes refuse this person.
          await expect(main(page).locator(".pg-qbar, tr[data-fig], [data-s=\"quality\"] .pg-sub2"), label).toHaveCount(0);
          for (const r of PILOT) expect((await page.request.get(r)).status(), `${label} ${r}`).toBe(403);
          await noSample(page);
          // The reads behind the Owner's sections refuse this person, the CPA export too.
          expect((await page.request.get("/api/receivables/by-job")).status(), label).toBe(403);
          expect((await page.request.get("/api/receivables/unpaid-by-age")).status(), label).toBe(403);
          expect((await page.request.get("/api/margin/by-job")).status(), label).toBe(403);
          expect((await page.request.get(CPA)).status(), label).toBe(403);
        } finally {
          await ctx.close();
        }
      });
    }
  } finally {
    // Back to no stored level for the two who were given one here: a later test must not see a Read.
    for (const g of granted) if (g.key !== "salesRead") await ok("POST", "/api/permissions/members", { membershipId: memberId[g.key], area: "reports", level: "removed" });
  }
});

test("a count part whose read failed or was refused says so in its own part and draws no table; the others still draw", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 19);
  try {
    await page.route("**/api/counts/quotes", (r) => r.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
    await page.route("**/api/counts/retired", (r) => r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "forbidden", message: "no" }) }));
    await page.goto("/reports#quality");
    const q = main(page).locator('[data-s="quality"]');
    await expect(q.locator('[data-s="sources"] tfoot td')).toHaveText("3");
    await expect(main(page).getByRole("alert").filter({ hasText: "Quotes accepted of quotes approved cannot be shown right now. That is not the same as none." })).toBeVisible();
    await expect(main(page).getByRole("alert").filter({ hasText: "Only the Owner or an Admin reads Retired jobs by reason." })).toBeVisible();
    await expect(q.locator('[data-s="accepted"] table')).toBeHidden();
    await expect(q.locator('[data-s="retired"] table')).toBeHidden();
    await expect(main(page).getByRole("alert").filter({ hasText: "Leads by source" })).toHaveCount(0);
    await noSample(page);
  } finally {
    await ctx.close();
  }
});

test("in Español the labels read in Spanish, the undrawn parts stay undrawn and a job number is left as it is", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 16);
  try {
    expect((await ctx.request.put("/api/me/language", { data: { language: "es" }, headers: { origin: baseURL } })).ok()).toBe(true);
    await page.goto("/reports#receivables");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    const rec = main(page).locator('[data-s="receivables"]');
    await expect(rec.locator("> .pg-tw tbody tr", { hasText: jobNumber })).toContainText("$3,000.00");
    await expect(rec.locator("> .pg-tw thead th:visible")).toHaveCount(2);
    await expect(rec.locator('[data-s="aging"] tfoot')).toContainText("1 factura");
    await expect(main(page).locator(".pg-hd .pg-hdt > p")).toBeHidden();
    await expect(tab(page, "Cuentas por cobrar por trabajo")).toBeVisible();
    // The W8 count parts: the words read in Spanish, a person's name stays as typed.
    await tab(page, "Rapidez y calidad").click();
    const q = main(page).locator('[data-s="quality"]');
    await expect(q.locator('[data-s="sources"] tbody tr', { hasText: "Recomendación" }).locator("td")).toHaveText("1");
    await expect(q.locator('[data-s="retired"] tbody tr', { hasText: "Sin respuesta" }).locator("td")).toHaveText("1");
    await expect(q.locator('[data-s="accepted"] tbody .pg-ghl')).toHaveText(["Por persona", "Por fuente de prospectos"]);
    await expect(q.locator('[data-s="accepted"] tfoot th')).toHaveText("Todas las cotizaciones aprobadas");
    await expect(q.locator('[data-s="accepted"] tbody').first()).toContainText("A48b sales");
    expect((await ctx.request.put("/api/me/language", { data: { language: "en" }, headers: { origin: baseURL } })).ok()).toBe(true);
  } finally {
    await ctx.close();
  }
});
