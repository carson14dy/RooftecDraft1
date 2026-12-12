import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// A31a on screen: the quote's version life on the new Quote page (/projects/:id/quote, the office layout, the generated Survey2-Quote page on real data).
// As the Owner: prepare (cash, then a typed final price), approve with the changed-price list shown and a typed valid-until, compare, the customer preview and
// its stored PDF, return and void through the reason dialog (K6), decline on another version, accept last. As the General contractor: versions and states, no
// price, total, preview or action. Crew is sent to the crew page. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.94.${n}.${RUN}` });

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let crew: Login;
let gc: Login;
let sales: Login;
let pm: Login;
let salesApi: APIRequestContext;
let ownerApi: APIRequestContext;
let stamp = 0;
let projects = 0;
const jobs: Record<string, string> = {};
let validUntil = "";

async function ok(method: "GET" | "POST", path: string, data?: unknown, expected = 201) {
  const res = await ownerApi.fetch(path, { method, data });
  const body = await res.json();
  expect(res.status(), `${method} ${path}: ${JSON.stringify(body)}`).toBe(expected);
  return body;
}

/** A job with FX07's roof: A 1500 sq ft at 6/12 and B 1000 sq ft at 5/12 (25.00 squares), so its direct-rate cash total is known ($9,250.00). */
async function job(opts: { creator?: APIRequestContext; contact?: boolean } = {}): Promise<string> {
  projects += 1;
  const body = {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Quote", nextActionDue: "2026-11-20",
    ...(opts.contact ? { contact: { name: `Pat Example ${projects}`, phone: `605-555-02${String(40 + projects).padStart(2, "0")}`, consentText: true } } : {}),
    property: { addressLine: `${(stamp % 1000) * 10 + projects} Screen Ave`, city: "Sioux Falls", lat: 43.52 + projects / 1000, lng: -96.73, locationSource: "manual_pin" },
  };
  let created: { project: { id: string } };
  if (opts.creator) {
    const res = await opts.creator.fetch("/api/projects", { method: "POST", data: body });
    created = await res.json();
    expect(res.status(), JSON.stringify(created)).toBe(201);
  } else created = await ok("POST", "/api/projects", body);
  const projectId = created.project.id as string;
  const m = await ok("GET", `/api/projects/${projectId}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  for (const [name, pitch, sqft] of [["A main", "6.00", "1500"], ["B front", "5.00", "1000"]] as const) {
    const s = (await ok("POST", `/api/structures/${house}/sections`, { name, pitch, pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
    await ok("POST", `/api/projects/${projectId}/measurements`, { kind: "roof_area", sectionId: s, value: sqft, method: "sloped_area_on_roof", source: "synthetic tape" });
  }
  return projectId;
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  owner = { email: `a31a-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A31a Roofing", "--email", owner.email, "--name", "A31a Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  let gcMembership = "";
  const invite = async (role: "crew" | "general_contractor" | "estimator" | "project_manager"): Promise<Login> => {
    const login = { email: `a31a-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-${role}` };
    const res = await ownerApi.post("/api/members", { data: { email: login.email, name: `A31a ${role}`, role } });
    expect(res.status()).toBe(201);
    const invited = await res.json();
    if (role === "general_contractor") gcMembership = invited.member.id as string;
    expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
    return login;
  };
  crew = await invite("crew");
  gc = await invite("general_contractor");
  sales = await invite("estimator");
  pm = await invite("project_manager");
  salesApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(8) } });
  expect((await salesApi.post("/api/auth/sign-in/email", { data: sales })).ok()).toBe(true);
  await anon.dispose();
  const day = new Date(Date.now() + 30 * 86_400_000);
  validUntil = day.toISOString().slice(0, 10);
  for (const name of ["main", "ret", "void", "decline", "gc", "tp", "pm"]) jobs[name] = await job();
  jobs.sent = await job({ contact: true });
  jobs.sales = await job({ creator: salesApi });
  await ok("POST", `/api/projects/${jobs.main}/gc-assignment`, { membershipId: gcMembership });
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await salesApi?.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number) {
  const ctx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const quotePath = (id: string) => `/projects/${id}/quote`;
const dialog = (page: Page, name: RegExp | string) => page.getByRole("dialog", { name });

/** Prepare a direct-rate cash version through the sheet; the confirm button carries the sheet's own label. */
async function prepare(page: Page, n: number) {
  await page.getByRole("button", { name: `Prepare version ${n}…` }).click();
  const sheet = dialog(page, `Prepare version ${n}`);
  await sheet.getByRole("button", { name: `Prepare version ${n}`, exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("heading", { name: `Quote, version ${n}` })).toBeVisible();
}

async function approve(page: Page, n: number) {
  await page.getByRole("button", { name: `Approve version ${n}…` }).click();
  const sheet = dialog(page, /Approve quote v\d+/);
  await sheet.locator("#kit-f-until").fill(validUntil);
  await sheet.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText(/^Approved by /).first()).toBeVisible();
}

test("the Owner prepares, compares, approves with the changed-price list and a typed valid-until, and reads the customer preview and the stored PDF", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(quotePath(jobs.main!));
    await expect(page.getByRole("button", { name: "Prepare version 1…" })).toBeVisible();
    await prepare(page, 1);
    // The draft waits for approval; the preview shows the version's lines and never a $0.00.
    await expect(page.getByRole("button", { name: "Approve version 1…" })).toBeEnabled();
    await expect(page.locator("main")).toContainText("$9,250.00");
    await expect(page.locator("main")).not.toContainText("$0.00");
    // A second version, a typed final price, makes version 1 superseded.
    await page.getByRole("button", { name: "Prepare version 2…" }).click();
    const sheet = dialog(page, "Prepare version 2");
    await sheet.getByRole("button", { name: "Typed final price" }).click();
    await sheet.getByLabel("Typed final price ($)").fill("12,500.00");
    await sheet.getByRole("button", { name: "Prepare version 2", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Quote, version 2" })).toBeVisible();
    await expect(page.locator("main")).toContainText("$12,500.00");
    // Compare version 1 and version 2.
    await page.getByRole("button", { name: "Compare v1 and v2…" }).click();
    const cmp = dialog(page, "Compare version 1 and version 2");
    await expect(cmp).toContainText("$9,250.00");
    await expect(cmp).toContainText("$12,500.00");
    await page.keyboard.press("Escape");
    await expect(cmp).toHaveCount(0);

    // Approve: a malformed date is refused on the sheet, the changed-price list names the typed price, and the typed date is kept as the valid-until day.
    await page.getByRole("button", { name: "Approve version 2…" }).click();
    const ap = dialog(page, /Approve quote v2/);
    await expect(ap).toContainText("PRC-11");
    await ap.locator("#kit-f-until").fill("not a date");
    await ap.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(ap).toContainText("Enter the date like Nov 30, 2026.");
    await ap.locator("#kit-f-until").fill(validUntil);
    await ap.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(ap).toHaveCount(0);
    await expect(page.getByText(/^Approved by A31a Owner/).first()).toBeVisible();
    await expect(page.locator("main")).toContainText("Price valid until");

    // The customer preview is the stored document: its fingerprint, and the PDF opens as application/pdf.
    await expect(page.locator("main")).toContainText(/Stored copy\. Fingerprint [0-9a-f]{4}…[0-9a-f]{4} is bound to version 2\./);
    await expect(page.locator("main")).toContainText("Total: $12,500.00");
    const href = await page.locator('a[href$="/document.pdf"]').first().getAttribute("href");
    const pdf = await page.request.get(href!);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect((await pdf.body()).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    // Version 1 is in the list as superseded.
    await expect(page.getByRole("button", { name: /^Version 1, Superseded/ })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("return and void go through the reason dialog (K6), which wants a reason first", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 4);
  try {
    await page.goto(quotePath(jobs.ret!));
    await prepare(page, 1);
    await page.getByRole("button", { name: /^Return to / }).click();
    const k6 = dialog(page, "Return version 1");
    await k6.getByRole("button", { name: "Return", exact: true }).click();
    await expect(k6.getByRole("alert")).toContainText("Enter the reason.");
    await k6.getByRole("textbox").fill("Synthetic: re-measure the rear slope");
    await k6.getByRole("button", { name: "Return", exact: true }).click();
    await expect(k6).toHaveCount(0);
    await expect(page.locator("main")).toContainText("Returned: Synthetic: re-measure the rear slope");

    await page.goto(quotePath(jobs.void!));
    await prepare(page, 1);
    await approve(page, 1);
    await page.getByRole("button", { name: "More actions for version 1" }).click();
    await page.getByRole("menuitem", { name: "Void version 1…" }).click();
    const v = dialog(page, "Void version 1");
    await v.getByRole("textbox").fill("Synthetic: wrong customer");
    await v.getByRole("button", { name: "Void", exact: true }).click();
    await expect(v).toHaveCount(0);
    await expect(page.locator("main")).toContainText("Voided: Synthetic: wrong customer. It can no longer be sent or accepted.");
  } finally {
    await ctx.close();
  }
});

test("decline on another version, then accept the main job's approved version last", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  try {
    await page.goto(quotePath(jobs.decline!));
    await prepare(page, 1);
    await approve(page, 1);
    // The hand-over sheet (P-31) opens for an approved version, and the signed-copy sheet (K7) wants its file and how it came back before it sends anything.
    await page.getByRole("button", { name: /^Send by email/ }).click();
    const send = dialog(page, "Send the quote");
    await expect(send).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(send).toHaveCount(0);
    await page.getByRole("button", { name: "Attach a signed copy…" }).click();
    const k7 = dialog(page, "Attach a signed copy");
    await k7.getByRole("button", { name: "Attach", exact: true }).click();
    await expect(k7).toContainText("Choose the signed file.");
    await expect(k7).toContainText("Choose how it came back.");
    await k7.locator("#kit-f-file").setInputFiles({ name: "signed.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n") });
    await k7.getByLabel("How it came back").selectOption("paper_in_person");
    await k7.getByRole("button", { name: "Attach", exact: true }).click();
    await expect(k7).toHaveCount(0);
    await expect(page.locator("main")).toContainText(/Signed copy from A31a Owner · paper in person/);
    await page.getByRole("button", { name: "More actions for version 1" }).click();
    await page.getByRole("menuitem", { name: "Mark declined…" }).click();
    const d = dialog(page, "Mark version 1 declined");
    await d.getByRole("textbox").fill("Synthetic: went with another roofer");
    await d.getByRole("button", { name: "Mark declined", exact: true }).click();
    await expect(d).toHaveCount(0);
    await expect(page.locator("main")).toContainText("Declined by the customer: Synthetic: went with another roofer.");

    await page.goto(quotePath(jobs.main!));
    await page.getByRole("button", { name: "Record acceptance…" }).click();
    const acc = dialog(page, /Record acceptance of version 2/);
    // No way chosen: the sheet says so and sends nothing.
    await acc.getByRole("button", { name: "Record acceptance", exact: true }).click();
    await expect(acc.getByRole("alert")).toBeVisible();
    await acc.getByRole("button", { name: "Signed paper" }).click();
    await acc.getByRole("button", { name: "Record acceptance", exact: true }).click();
    await expect(acc).toHaveCount(0);
    await expect(page.getByText("Accepted, locked").first()).toBeVisible();
    await expect(page.locator("main")).toContainText(/Version 2 was accepted\. It never changes\./);
    // An accepted job takes no new version.
    await expect(page.getByRole("button", { name: /^Prepare version/ })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("the typed-price sheet approves with a typed valid-until day (CLK-10 unset: the day is required)", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    await page.goto(quotePath(jobs.tp!));
    // Version 1 carries a typed work-not-included line; the typed-price version after it must keep it, not print "None listed."
    await page.getByRole("button", { name: "Prepare version 1…" }).click();
    const first = dialog(page, "Prepare version 1");
    await first.locator("#pg-f-ni").fill("Gutters and downspouts");
    await first.getByRole("button", { name: "Prepare version 1", exact: true }).click();
    await expect(first).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Quote, version 1" })).toBeVisible();
    await page.getByRole("button", { name: /^Or set a final price yourself/ }).click();
    await page.locator("#pg-f-price").fill("11,000.00");
    // No day typed and the price-hold days unset: the fold says the day is required, and nothing is sent.
    await page.getByRole("button", { name: "Approve with this price…" }).click();
    await expect(page.getByText("Enter the date this price is valid until.")).toBeVisible();
    await page.locator("#pg-f-until").fill("not a date");
    await page.getByRole("button", { name: "Approve with this price…" }).click();
    await expect(page.getByText("Enter the date like Nov 30, 2026.")).toBeVisible();
    await page.locator("#pg-f-until").fill(validUntil);
    await page.getByRole("button", { name: "Approve with this price…" }).click();
    const sheet = dialog(page, "Approve a typed price?");
    await expect(sheet).toContainText("$11,000.00");
    await sheet.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText(/^Approved by A31a Owner/).first()).toBeVisible();
    // The typed day went with the approval as the version's valid-until day.
    const q = await ok("GET", `/api/projects/${jobs.tp}/quote`, undefined, 200);
    const approved = (q.versions as Array<{ state: string; validUntil: { known: boolean; value?: string } }>).find((v) => v.state === "approved");
    expect(approved?.validUntil).toEqual({ known: true, value: validUntil });
    const typedVersion = (q.versions as Array<{ id: string; state: string }>).find((v) => v.state === "approved")!;
    const d = await ok("GET", `/api/quote-versions/${typedVersion.id}`, undefined, 200);
    expect(d.view.pricing.mode).toBe("final-entered");
    expect(d.view.workNotIncluded.typed).toEqual(["Gutters and downspouts"]);
    expect(JSON.stringify(d.customerPreview.lines)).toContain("Gutters and downspouts");
  } finally {
    await ctx.close();
  }
});

test("Sent history: a text hand-over waits for the outcome, and \"It was sent earlier\" asks when", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 10);
  try {
    await page.goto(quotePath(jobs.sent!));
    await prepare(page, 1);
    await approve(page, 1);
    // The contact's text consent is on the contact; the e-records consent is recorded here, so the text hand-over is not held back.
    const read = await ok("GET", `/api/projects/${jobs.sent}/agreement`, undefined, 200);
    const pat = (read.contacts as Array<{ contactId: string }>)[0]!;
    await ok("POST", `/api/contacts/${pat.contactId}/erecords-consent`, { idempotencyKey: randomUUID(), projectId: jobs.sent, channel: "sms", consentedAt: new Date(Date.now() - 120_000).toISOString(), method: "verbal" });
    await page.getByRole("button", { name: /^Send by email/ }).click();
    const send = dialog(page, "Send the quote");
    await send.getByLabel(/^Pat Example/).selectOption("sms_carson_phone");
    await send.locator("#kit-f-until").fill(validUntil);
    await send.getByRole("button", { name: "Queue for sending" }).click();
    await expect(send).toContainText("Nothing is sent by the app.");
    await send.getByRole("button", { name: "Close", exact: true }).click();
    // The hand-over is not a send: the version stays Approved until it is marked sent, and the row offers the three outcomes.
    await expect(page.getByRole("button", { name: /^Version 1, Approved/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark sent now" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark failed" })).toBeVisible();
    await page.getByRole("button", { name: "It was sent earlier" }).click();
    const earlier = dialog(page, "When was it sent?");
    await earlier.getByRole("button", { name: "Mark sent", exact: true }).click();
    await expect(earlier.getByRole("alert")).toBeVisible();
    await page.waitForTimeout(2500); // the time must fall between the handoff and now
    // Chromium stores a datetime-local value whose seconds are 00 as HH:MM, so Playwright's fill would read back a different
    // string and fail with "Malformed value" about one run in sixty. Drop a trailing ":00" to match what the input keeps.
    const when = new Date(Date.now() - 1000).toLocaleString("sv-SE", { timeZone: "America/Chicago" }).replace(" ", "T").replace(/:00$/, "");
    await earlier.locator("#kit-f-sent-at").fill(when);
    await earlier.getByRole("button", { name: "Mark sent", exact: true }).click();
    await expect(earlier).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Version 1, Sent/ })).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("Sales withdraws the version they prepared, with a reason", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, sales, 11);
  try {
    await page.goto(quotePath(jobs.sales!));
    await prepare(page, 1);
    await page.getByRole("button", { name: "Withdraw request" }).click();
    const k6 = dialog(page, "Withdraw version 1");
    await k6.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(k6.getByRole("alert")).toContainText("Enter the reason.");
    await k6.getByRole("textbox").fill("Synthetic: measured the wrong slope");
    await k6.getByRole("button", { name: "Withdraw", exact: true }).click();
    await expect(k6).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Version 1, Withdrawn/ })).toBeVisible();
    await expect(page.locator("main")).toContainText("Withdrawn by the preparer: Synthetic: measured the wrong slope");
    await expect(page.getByRole("button", { name: "Withdraw request" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("the General contractor sees no price, total, preview or action", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 6);
  try {
    await page.goto(quotePath(jobs.main!));
    const main = page.locator("main");
    // He reads the versions and their states (the body says amountsWithheld for his role, which is not the other-rep panel) and each section's quantities.
    await expect(page.getByRole("button", { name: /^Version 2, Accepted, locked/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Version 1, Superseded/ })).toBeVisible();
    await expect(main).not.toContainText("This quote is on another person");
    await expect(main).toContainText("A main");
    await expect(main).toContainText("15.00");
    await expect(main).toContainText("In scope");
    // The page draws no Compare control for him (the design's own rule), and the comparison the server would give him holds no amount.
    await expect(page.getByRole("button", { name: /^Compare/ })).toHaveCount(0);
    const cmp = await page.evaluate(async (id) => {
      const q = await (await fetch(`/api/projects/${id}/quote`)).json();
      const [a, b] = q.versions.map((v: { id: string }) => v.id);
      const res = await fetch(`/api/quote-versions/${a}/compare/${b}`);
      return { status: res.status, text: await res.text() };
    }, jobs.main);
    expect(cmp.status).toBe(200);
    expect(cmp.text).not.toMatch(/amountA|amountB|cents|\$\s?\d/i);
    await expect(main).not.toContainText(/\$\s?\d/);
    await expect(main).not.toContainText("Fingerprint");
    await expect(main.locator('a[href$="/document.pdf"]')).toHaveCount(0);
    for (const name of [/^Approve/, /^Prepare version/, /^Record acceptance/, /^Return to/, /^Send/, /Attach a signed copy/, /Or set a final price/]) await expect(page.getByRole("button", { name })).toHaveCount(0);
    // The raw body the page read holds no dollar figure either.
    const body = await page.evaluate(async (id) => (await fetch(`/api/projects/${id}/quote`)).text(), jobs.main);
    expect(body).not.toMatch(/"total"/);
  } finally {
    await ctx.close();
  }
});

test("Crew is sent to the crew page", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, crew, 7);
  try {
    await page.goto(quotePath(jobs.main!));
    await expect(page).toHaveURL(/\/crew$/);
  } finally {
    await ctx.close();
  }
});

test("a Project manager approving a version on the new page reads the margin-floor warning beside Approve", async ({ browser }) => {
  const prepared = await signedIn(browser, owner, 21);
  try {
    await prepared.page.goto(quotePath(jobs.pm!));
    await prepare(prepared.page, 1);
  } finally {
    await prepared.ctx.close();
  }
  const { ctx, page } = await signedIn(browser, pm, 22);
  try {
    await page.goto(quotePath(jobs.pm!));
    // PRC-7 is unset here: the page names the margin floor as not checked and nonblocking, beside the Approve button, whatever the Project manager reads of costs (c-asphalt.md:51).
    const warn = page.locator("li.pg-warn");
    await expect(warn).toContainText("margin floor not checked");
    await expect(warn).toContainText("It never blocks.");
    await page.getByRole("button", { name: "Approve version 1…" }).click();
    const sheet = dialog(page, /Approve quote v\d+/);
    await sheet.locator("#kit-f-until").fill(validUntil);
    await sheet.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByText(/^Approved by A31a project_manager/).first()).toBeVisible();
  } finally {
    await ctx.close();
  }
});
