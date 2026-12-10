import { createHash, randomBytes, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// Design draft 1 (Cream), review fixes R1 on the project tabs, Quote, Agreement and Payments pages (F6, F10, F20,
// F30, F29, F19, F28, F12, F3). Synthetic data only. Needs DATABASE_URL. With DESIGN_SHOTS_DIR set, screenshots are saved.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 300_000 });
test.use({ actionTimeout: 15_000 });

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.91.${n}.${RUN}` });
const SHOTS = process.env.DESIGN_SHOTS_DIR ?? "";
const COMPANY = "E2E Cream Review R1";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 700 },
];

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let estimator: Login;
let estimatorUserId = "";
let ownerApi: APIRequestContext;
let ownerUserId = "";
let db: pg.Pool;
let stamp = 0;
let preparedProject = "";
let executedProject = "";
let executedAgreementId = "";
let quoteProject = "";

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
    contact: { name: "Review Example", phone: "605-555-0371", consentText: true, email: `review.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Review Ave`, city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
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
async function executedAgreement(offset = 0, prepareOnly = false): Promise<{ projectId: string; agreementId: string }> {
  const id = await approvedProject(offset);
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
  if (prepareOnly) return { projectId: id, agreementId: agreement.id };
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
  owner = { email: `cream-r1-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "Cream R1 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  ownerUserId = (await ok("GET", "/api/me", undefined, 200)).userId as string;
  const login = { email: `cream-r1-est-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  const res = await ownerApi.post("/api/members", { data: { email: login.email, name: "Cream estimator", role: "estimator" } });
  expect(res.status()).toBe(201);
  const invited = await res.json();
  estimatorUserId = invited.member.user_id as string;
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
  estimator = login;
  await anon.dispose();
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  ({ projectId: preparedProject } = await executedAgreement(1, true));
  ({ projectId: executedProject, agreementId: executedAgreementId } = await executedAgreement(2));
  quoteProject = executedProject;
  // A15: Sales read a quote and an agreement only on a job they sold (the Owner entered this one).
  await ok("POST", `/api/projects/${quoteProject}/sold-by`, { userId: estimatorUserId }, 200);
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = VIEWPORTS[0]!) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

const vp = (i: number) => VIEWPORTS[i]!;
const crumbHrefs = (page: Page) => page.getByRole("navigation", { name: "Breadcrumb" }).locator("a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));

test("F6: an ungranted Estimator has no Overview tab and no dead crumbs; the owner has both", async ({ browser }) => {
  const est = await signedIn(browser, estimator, 3);
  const own = await signedIn(browser, owner, 4);
  try {
    // The Quote page moved to the A31a frame (nav "Job tabs", A28's rule: every tab is drawn for every role, a page decides its own access), so for "quote"
    // the old "Project sections" nav is the new "Job tabs" nav, and the ungranted Estimator's missing Overview tab and crumb links (old frame only) no longer apply.
    const quoteJob = `/projects/${quoteProject}`;
    await est.page.goto(`${quoteJob}/quote`);
    await expect(est.page.getByRole("navigation", { name: "Job tabs" })).toBeVisible(); // old: "Project sections"
    // old-layout-only: "no Overview tab" and "no dead crumbs" for an ungranted Estimator. The new frame draws the Overview link for every role; the Estimator's own crumb is a live link.
    await expect(est.page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Overview" })).toHaveCount(1);
    await expect(est.page.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();
    await own.page.goto(`${quoteJob}/quote`);
    await expect(own.page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Overview" })).toHaveCount(1);
    // old: crumb links held "/pipeline" and the job. New: "Pipeline" is the crumb's text and the job is its one link.
    expect(await crumbHrefs(own.page)).toContain(quoteJob);
    await expect(own.page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Pipeline");
    for (const path of ["agreement"]) {
      await est.page.goto(`/projects/${quoteProject}/${path}`);
      await expect(est.page.getByRole("navigation", { name: "Project sections" })).toBeVisible();
      await expect(est.page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Overview" })).toHaveCount(0);
      await expect(est.page.getByRole("navigation", { name: "Breadcrumb" })).toBeVisible();
      expect(await crumbHrefs(est.page), path).toEqual([]);
      await own.page.goto(`/projects/${quoteProject}/${path}`);
      await expect(own.page.getByRole("navigation", { name: "Project sections" }).getByRole("link", { name: "Overview" })).toHaveCount(1);
      const hrefs = await crumbHrefs(own.page);
      expect(hrefs).toContain("/pipeline");
      expect(hrefs).toContain(`/projects/${quoteProject}`);
    }
  } finally {
    await est.ctx.close();
    await own.ctx.close();
  }
});

for (const w of [1, 2]) {
  test(`F10: each project tab scrolls fully into its row when focused at ${vp(w).width} px`, async ({ browser }) => {
    const own = await signedIn(browser, owner, 5, vp(w));
    try {
      await own.page.goto(`/projects/${quoteProject}/payments`);
      const nav = own.page.getByRole("navigation", { name: "Project sections" });
      await expect(nav.getByRole("link")).toHaveCount(5);
      for (let i = 0; i < 5; i++) {
        await nav.getByRole("link").nth(i).focus();
        await own.page.waitForTimeout(250);
        const r = await own.page.evaluate((i) => {
          const n = document.querySelector("nav.project-tabs")!;
          const t = n.querySelectorAll("a")[i]!.getBoundingClientRect();
          const b = n.getBoundingClientRect();
          return { left: t.left - b.left, right: b.right - t.right, label: n.querySelectorAll("a")[i]!.textContent };
        }, i);
        expect(r.left, `${r.label} left`).toBeGreaterThanOrEqual(-0.5);
        expect(r.right, `${r.label} right`).toBeGreaterThanOrEqual(-0.5);
      }
    } finally {
      await own.ctx.close();
    }
  });
}

test("F20: Quote lines name the internal fold only when the viewer has it", async ({ browser }) => {
  const est = await signedIn(browser, estimator, 6);
  const own = await signedIn(browser, owner, 7);
  try {
    // A31a: the Quote page is the new page. old: quote-lines "Customer amounts only." / "Internal figures stay in the fold below." and version-internal belong to the old layout.
    // New: Sales (no cost.read) sees the customer's amount and no cost or setting code; the Owner sees the page too.
    await est.page.goto(`/projects/${quoteProject}/quote`);
    await expect(est.page.locator("main")).toContainText("$9,250.00"); // old: quote-lines visible
    await expect(est.page.locator("main")).not.toContainText(/Labor entered by hand|Steep add-on|margin floor/); // old: version-internal count 0 (the page's own setting chips, "LAB-2" and the like, are drawn for Sales and say "unknown")
    await own.page.goto(`/projects/${quoteProject}/quote`);
    await expect(own.page.locator("main")).toContainText("$9,250.00");
  } finally {
    await est.ctx.close();
    await own.ctx.close();
  }
});

test("F30: title rows keep only the page's own actions; the tab links carry the hooks", async ({ browser }) => {
  const est = await signedIn(browser, estimator, 8);
  const own = await signedIn(browser, owner, 9);
  const labels = ["Overview", "Measurements", "Quote", "Agreement", "Payments"];
  try {
    for (const path of ["agreement", "payments"]) {
      await own.page.goto(`/projects/${quoteProject}/${path}`);
      await expect(own.page.locator("nav.project-tabs")).toBeVisible();
      const dup = await own.page.locator(".page-head a, header.page-head a, .page-head .actions a").evaluateAll(
        (els, labels) => els.filter((e) => labels.includes((e.textContent ?? "").trim())).map((e) => e.textContent),
        labels,
      );
      expect(dup, `${path} title row`).toEqual([]);
      await expect(own.page.locator("nav.project-tabs").getByTestId("agreement-link")).toHaveAttribute("href", `/projects/${quoteProject}/agreement`);
      await expect(own.page.locator("nav.project-tabs").getByTestId("payments-link")).toHaveAttribute("href", `/projects/${quoteProject}/payments`);
      await expect(own.page.getByTestId("agreement-link")).toHaveCount(1);
      await expect(own.page.getByTestId("payments-link")).toHaveCount(1);
    }
    // A31a: the Quote page is on the new frame. old: `.page-head` duplicates, `nav.project-tabs` hooks `agreement-link` and `payments-link`. New: the tabs are nav "Job tabs"
    // links; the title row has no tab-named link beside them.
    await own.page.goto(`/projects/${quoteProject}/quote`);
    const jobTabs = own.page.getByRole("navigation", { name: "Job tabs" });
    await expect(jobTabs.getByRole("link", { name: "Agreement" })).toHaveAttribute("href", `/projects/${quoteProject}/agreement`);
    await expect(jobTabs.getByRole("link", { name: "Payments" })).toHaveAttribute("href", `/projects/${quoteProject}/payments`);
    await expect(own.page.locator("main h1").locator("..").getByRole("link", { name: /^(Overview|Measure|Quote|Agreement|Payments)$/ })).toHaveCount(0);
    await est.page.goto(`/projects/${quoteProject}/quote`);
    await expect(est.page.getByRole("navigation", { name: "Job tabs" }).getByRole("link", { name: "Agreement" })).toHaveCount(1);
    // old-layout-only: `payments-link` count 0 for the Estimator. The new frame draws every tab for every role (A28); the Payments page refuses the Estimator itself.
  } finally {
    await est.ctx.close();
    await own.ctx.close();
  }
});

test("F29: the three pages load behind a state panel, not a bare paragraph", async ({ browser }) => {
  const own = await signedIn(browser, owner, 10);
  try {
    for (const [path, api] of [["quote", "quote"], ["agreement", "agreement"], ["payments", "payments"]] as const) {
      if (path === "quote") {
        // A31a: the new page says "Loading the job…" in a status line while its reads wait. old: main .state-panel[data-state=loading] "Loading the quote." and main p.loading.
        const quoteRead = new RegExp(`/api/projects/[^/]+/quote$`);
        await own.page.route(quoteRead, async (route) => {
          await new Promise((r) => setTimeout(r, 1500));
          await route.continue();
        });
        await own.page.goto(`/projects/${quoteProject}/quote`);
        await expect(own.page.locator("main").getByRole("status").filter({ hasText: "Loading the job…" })).toBeVisible();
        await expect(own.page.locator("main").getByRole("status").filter({ hasText: "Loading the job…" })).toHaveCount(0, { timeout: 15_000 });
        await own.page.unroute(quoteRead);
        continue;
      }
      await own.page.route(new RegExp(`/api/projects/[^/]+/${api}$`), async (route) => {
        await new Promise((r) => setTimeout(r, 1500));
        await route.continue();
      });
      await own.page.goto(`/projects/${quoteProject}/${path}`);
      await expect(own.page.locator("main .state-panel[data-state=loading]"), path).toBeVisible();
      
      await expect(own.page.locator("main .state-panel[data-state=loading]")).toContainText(/Loading the (quote|agreement|payments)\./);
      await expect(own.page.locator("main p.loading"), path).toHaveCount(0);
      await expect(own.page.locator("main .state-panel[data-state=loading]")).toHaveCount(0, { timeout: 15_000 });
      await own.page.unroute(new RegExp(`/api/projects/[^/]+/${api}$`));
    }
  } finally {
    await own.ctx.close();
  }
});

test("F19 and F28: Payments has the closeout rule line, the record fold in the ledger header and a neutral chip", async ({ browser }) => {
  const own = await signedIn(browser, owner, 11);
  try {
    await own.page.goto(`/projects/${executedProject}/payments`);
    const rule = own.page.getByTestId("closeout-note");
    await expect(rule).toContainText("Balance and closeout are separate");
    await expect(rule).toHaveClass(/info/);
    const events = own.page.getByTestId("events");
    await expect(events.locator("header").first().getByText("Record a payment")).toBeVisible();
    await expect(events.locator("form[aria-label='Record a payment']")).toHaveCount(1);
    expect(await events.locator("header").first().locator("summary").count()).toBe(1);
    await events.locator("header").first().locator("summary").click();
    await expect(events.getByLabel("Amount ($)")).toBeVisible();
    await expect(own.page.getByTestId("owner-only-chip")).toHaveClass(/pill/);
    await expect(own.page.getByTestId("owner-only-chip")).not.toHaveClass(/accent/);
    for (const w of [0, 1, 2]) {
      await own.page.setViewportSize(vp(w));
      const sw = await own.page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      expect(sw[0], `payments at ${vp(w).width}`).toBeLessThanOrEqual(sw[1]!);
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        await own.page.screenshot({ path: join(SHOTS, `r1-payments-${vp(w).width}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
      }
    }
  } finally {
    await own.ctx.close();
  }
});

for (const w of [0, 1, 2]) {
  test(`F12: executed agreement lanes read at 13 px or more with no sideways scroll at ${vp(w).width} px`, async ({ browser }) => {
    const own = await signedIn(browser, owner, 12, vp(w));
    try {
      await own.page.goto(`/projects/${executedProject}/agreement`);
      await expect(own.page.getByTestId("agreement-state")).toHaveText("Executed");
      const r = await own.page.evaluate(() => {
        const small: string[] = [];
        const lanes = [...document.querySelectorAll(".lane")];
        for (const lane of lanes) {
          const walker = document.createTreeWalker(lane, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            const el = n.parentElement!;
            if (!(n.textContent ?? "").trim() || !el.checkVisibility()) continue;
            const size = parseFloat(getComputedStyle(el).fontSize);
            if (size < 13) small.push(`${(n.textContent ?? "").trim()} ${size}px`);
          }
        }
        const over = lanes.filter((l) => l.scrollWidth > l.clientWidth + 0.5).length;
        return { lanes: lanes.length, small, over, doc: [document.documentElement.scrollWidth, document.documentElement.clientWidth] };
      });
      expect(r.lanes).toBeGreaterThan(0);
      expect(r.small).toEqual([]);
      expect(r.over).toBe(0);
      expect(r.doc[0]).toBeLessThanOrEqual(r.doc[1]!);
      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        await own.page.screenshot({ path: join(SHOTS, `r1-agreement-${vp(w).width}.png`), fullPage: process.env.DESIGN_SHOTS_FULL !== "0" });
      }
    } finally {
      await own.ctx.close();
    }
  });
}

test("F3: prepared and executed agreements, every fold open, have no sideways scroll at 320 px", async ({ browser }) => {
  const own = await signedIn(browser, owner, 13, vp(2));
  try {
    for (const id of [preparedProject, executedProject]) {
      await own.page.goto(`/projects/${id}/agreement`);
      await expect(own.page.getByTestId("agreement-state")).toBeVisible();
      await own.page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      await own.page.waitForTimeout(300);
      const sw = await own.page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
      const wide = await own.page.evaluate(() =>
        [...document.querySelectorAll("main *")]
          .filter((e) => e.getBoundingClientRect().right > document.documentElement.clientWidth + 0.5 && e.checkVisibility())
          .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
          .slice(0, 6)
          .map((e) => `${e.tagName.toLowerCase()}.${String(e.className)} right ${Math.round(e.getBoundingClientRect().right)}`),
      );
      expect(sw[0], `agreement ${id}: ${wide.join(" | ")}`).toBeLessThanOrEqual(sw[1]!);
    }
  } finally {
    await own.ctx.close();
  }
});
