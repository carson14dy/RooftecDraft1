import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";

// A23: the Activity and Website tabs of Tools, on the live app. The Owner sees a seeded payment row with its amount and a pending photo
// under Needs attention; Sales (who sold the job) see "Payment recorded" without any "$"; the General contractor's filter chips have no
// Money, Approvals or Paperwork, and nobody is offered Audit. Website shows "No website is connected." and names no site. What the live
// page does not draw is asserted hidden. The old Calendar and Planner pages land on /tools/cal and /tools/tasks. Synthetic data only.
// Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.23.${n}.${RUN}` });

test.setTimeout(180_000);
test.use({ timezoneId: "America/Denver" }); // the company is in America/Chicago: nothing may read the browser's clock

const COMPANY = `E2E A23 Office ${Date.now()}`;
const stamp = Date.now();
const pass = (t: string) => `E2e-${randomUUID().slice(0, 8)}-${t}`;
const owner = { email: `a23-owner-${stamp}@rooftec.test`, password: pass("own") };
const sales = { email: `a23-sales-${stamp}@rooftec.test`, password: pass("sal") };
const gc = { email: `a23-gc-${stamp}@rooftec.test`, password: pass("gc") };

const AMOUNT = 7_654_321; // "$76,543.21": an amount no other text on the page can hold by accident

let signIns = 10;
async function signIn(context: BrowserContext, baseURL: string, who: { email: string; password: string }): Promise<void> {
  expect((await context.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL, ...client(signIns++) } })).ok()).toBe(true);
}
async function setPassword(baseURL: string, token: string, password: string, n: number): Promise<void> {
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(n) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token, newPassword: password } })).ok()).toBe(true);
  await anon.dispose();
}
const bodyText = (page: Page) => page.evaluate(() => document.body.innerText);
const chips = (page: Page) => page.getByRole("group", { name: "Show" }).getByRole("button");

test("Activity and Website on the live app: amounts by role, the filters each role may use, a needs row, the first-use Website and the retired planned pages", async ({ browser, baseURL }) => {
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "A23 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  await setPassword(baseURL!, out.trim().split("\n").at(-1)!, owner.password, 1);
  const ownerCtx = await browser.newContext({ baseURL: baseURL!, timezoneId: "America/Denver", viewport: { width: 1440, height: 1000 } });
  const salesCtx = await browser.newContext({ baseURL: baseURL!, timezoneId: "America/Denver", viewport: { width: 1440, height: 1000 } });
  const gcCtx = await browser.newContext({ baseURL: baseURL!, timezoneId: "America/Denver", viewport: { width: 1440, height: 1000 } });
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await signIn(ownerCtx, baseURL!, owner);
    const api = ownerCtx.request;
    const invite = async (who: typeof sales, role: string, n: number) => {
      const r = await api.post("/api/members", { data: { email: who.email, name: `A23 ${role}`, role }, headers: { origin: baseURL! } });
      expect(r.ok(), `invite ${role} ${r.status()}`).toBe(true);
      await setPassword(baseURL!, (await r.json()).setPasswordToken, who.password, n);
    };
    await invite(sales, "estimator", 2);
    await invite(gc, "general_contractor", 3);

    // A job the Sales member sold, a payment event on it, and a photo still waiting to upload (the Owner's).
    const made = await api.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Inspect", nextActionDue: "2026-12-20",
        contact: { name: "Activity Test Contact" }, property: { addressLine: "23 Activity Test Ave", city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
      },
    });
    expect(made.ok(), `project ${made.status()}`).toBe(true);
    const job = ((await (await api.get("/api/projects")).json()) as { id: string; jobNumber: string }[])[0]!;
    const companyId = (await db.query("select id from company where name = $1", [COMPANY])).rows[0].id as string;
    const ownerId = (await db.query("select id from auth_user where email = $1", [owner.email])).rows[0].id as string;
    const salesId = (await db.query("select id from auth_user where email = $1", [sales.email])).rows[0].id as string;
    await db.query("begin");
    await db.query("set local session_replication_role = replica");
    await db.query("update project set sold_by = $2, accountable_user_id = $2 where id = $1", [job.id, salesId]);
    await db.query(
      "insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after) values ($1, $2, 'insert', 'payment_event', $3, null, $4)",
      [companyId, ownerId, randomUUID(), { project_id: job.id, kind: "settled", amount_cents: AMOUNT }],
    );
    await db.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256)
       values (gen_random_uuid(), $1, $2, 'before_work', $3, now(), 'image/jpeg', 100, repeat('a', 64))`,
      [companyId, job.id, ownerId],
    );
    await db.query("commit");

    // ---- the Owner: the payment row names its amount and job; the picked row opens its detail; Needs attention lists the photo
    const page = await ownerCtx.newPage();
    const main = page.locator("main");
    await page.goto("/tools/inbox");
    await expect(page.getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
    const row = main.getByRole("button", { name: new RegExp("^Payment recorded · \\$76,543\\.21 · " + job.jobNumber) });
    await expect(row).toBeVisible();
    expect(await chips(page).allInnerTexts()).toEqual(expect.arrayContaining(["All", "Customers", "Team", "Approvals", "Paperwork", "Money", "Needs attention"]));
    expect(await chips(page).allInnerTexts()).not.toContain("Audit"); // Audit is not offered to anyone (no words fit the engine's ids)
    await row.click();
    const detail = page.locator(".pg-detail");
    await expect(detail.getByRole("link", { name: "View job" })).toHaveAttribute("href", `/projects/${job.id}`);
    // Hidden by position, never drawn: the detail card's helper lines (here the "Choose a row" card is replaced by the row, so look at Needs too).
    await chips(page).filter({ hasText: "Needs attention" }).click();
    const need = main.locator(".pg-need .pg-nrow2").first();
    await expect(need).toContainText("Photo waiting to upload · " + job.jobNumber);
    await expect(need.getByRole("link", { name: "Open" })).toHaveAttribute("href", `/projects/${job.id}`);
    // Retry has no engine: the button is hidden. Its "Retry needs a connection." line is only drawn offline.
    await expect(need.locator(".pg-acts > button")).toBeHidden();
    await expect(need.getByRole("button", { name: "Retry" })).toBeHidden();
    await expect(page.locator(".pg-detail > .kit-panel > p")).toBeHidden();
    await expect(page.getByText("Replies, approvals and clock details open from the row.", { exact: true })).toBeHidden();
    await expect(page.getByText(/daily price check and backup notices/)).toBeHidden();
    const t0 = await bodyText(page);
    for (const s of ["As of 10:12 am", "Choose a row to see it here.", "Mark resolved", "Hand off the reply", "Review and approve", "Clock detail"]) expect(t0, s).not.toContain(s);

    // ---- Website: the first-use card, no site named, no figure, chart, funnel or revenue line
    await page.getByRole("tab", { name: "Website" }).click();
    await expect(page).toHaveURL(/\/tools\/stats$/);
    await expect(main.getByText("No website is connected.")).toBeVisible();
    const t1 = await bodyText(page);
    for (const s of ["visitors now", "Pageviews", "Quote funnel", "Revenue from the website", "Top pages", "How people came", "Inquiries", "As of 10:12 am", "$"]) expect(t1, s).not.toContain(s);
    await expect(page.getByRole("button", { name: /Switch website/ })).toHaveCount(0);

    // ---- Sales (who sold the job): the payment row is there, and no "$" anywhere
    await signIn(salesCtx, baseURL!, sales);
    const sp = await salesCtx.newPage();
    await sp.goto("/tools/inbox");
    await expect(sp.locator("main").getByRole("button", { name: new RegExp("^Payment recorded · " + job.jobNumber) })).toBeVisible();
    expect(await bodyText(sp)).not.toContain("$");
    expect(await chips(sp).allInnerTexts()).not.toContain("Audit");

    // ---- the General contractor: no Money, Approvals or Paperwork chip, and no Audit
    await signIn(gcCtx, baseURL!, gc);
    const gp = await gcCtx.newPage();
    await gp.goto("/tools/inbox");
    await expect(gp.getByRole("group", { name: "Show" }).getByRole("button", { name: "All" })).toBeVisible();
    const names = await chips(gp).allInnerTexts();
    expect(names).toContain("All");
    for (const n of ["Money", "Approvals", "Paperwork", "Audit"]) expect(names, n).not.toContain(n);

    // ---- the rail: the Calendar tab's badge counts one pending booking request, and the Activity popup draws the seeded row
    await db.query(
      "insert into booking_request (company_id, event_type, requested_start, requested_end, address_line, notes) values ($1, 'inspection', now() + interval '3 days', now() + interval '3 days 1 hour', '230 Rail Badge Ln', 'Synthetic request')",
      [companyId],
    );
    await page.goto("/");
    await expect(page.locator("#rt-tab-cal")).toHaveAttribute("aria-label", "Calendar: 1 booking request");
    await expect(page.locator("#rt-tab-cal")).toContainText("1");
    // Declining it on /tools/cal clears the badge without a reload.
    await page.goto("/tools/cal");
    await expect(page.locator("#rt-tab-cal")).toHaveAttribute("aria-label", "Calendar: 1 booking request");
    await page.locator("main").getByRole("button", { name: /^Pending/ }).click();
    await page.locator("main").locator('[data-s="bookings"]').getByRole("button", { name: "Decline" }).click();
    const reasonDlg = page.locator("#kit-k-K6");
    await reasonDlg.getByRole("textbox").fill("Outside our area");
    await reasonDlg.getByRole("button", { name: "Decline", exact: true }).click();
    await expect(reasonDlg).toBeHidden();
    await expect(page.locator("#rt-tab-cal")).not.toHaveAttribute("aria-label", /booking request/);
    await expect(page.locator("#rt-tab-cal")).not.toContainText("1");
    await page.goto("/");
    await page.locator("#rt-tab-inbox").click();
    const act = page.locator('[data-sh-pop="P-13"]');
    await expect(act).toContainText("Payment recorded · $76,543.21 · " + job.jobNumber);
    await expect(act.getByRole("link", { name: "View job" }).first()).toHaveAttribute("href", `/projects/${job.id}`);
    await expect(act.getByRole("button", { name: /^Done/ })).toBeHidden();
    await expect(act).not.toContainText("Nothing new.");

    // ---- paging under a filter that is not All: "Show older activity" asks with the filter the page asked for (the engine's answer echoes the
    // rows' kind, "cust", which it refuses), and while a filter read is pending the older rows are not paged (it would discard that read).
    const pager = await ownerCtx.newPage();
    const asked: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const reply = (kind: string, ids: string[], nextBefore: string | null) => ({
      filter: kind, nextBefore, today: "2026-12-10", timeZone: "America/Chicago", can: { money: true, audit: true, filters: ["all", "customers", "approvals"] },
      rows: ids.map((id) => ({ id, kind, code: "app.activity-delivery-sent", params: { job: `P-${id}` }, jobNumber: `P-${id}`, projectId: null, at: "2026-12-10T15:00:00.000000Z", actorName: null })),
    });
    await pager.route("**/api/tools/activity?**", async (route) => {
      const u = new URL(route.request().url());
      const f = u.searchParams.get("filter")!;
      const older = u.searchParams.get("before");
      asked.push(f + (older ? "<" + older : ""));
      if (!["all", "customers", "approvals"].includes(f)) return route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid", message: "filter is refused" }) });
      if (f === "customers" && !older) await gate;
      const body = f === "customers" ? (older ? reply("cust", ["7001"], null) : reply("cust", ["7003", "7002"], "7002")) : older ? reply("all", ["9000"], null) : reply("all", ["9001"], "9001");
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    });
    await pager.goto("/tools/inbox");
    const pmain = pager.locator("main");
    await expect(pmain.getByRole("button", { name: /^Documents sent · P-9001/ })).toBeVisible();
    // Customers' read is held: All's rows are still drawn, and "Show older activity" does nothing until the new read lands.
    await chips(pager).filter({ hasText: "Customers" }).click();
    await expect.poll(() => asked).toContain("customers");
    await pmain.getByRole("button", { name: "Show older activity" }).click();
    await pager.waitForTimeout(300);
    expect(asked.filter((a) => a.includes("<"))).toEqual([]);
    release();
    await expect(pmain.getByRole("button", { name: /^Documents sent · P-7003/ })).toBeVisible();
    await expect(pmain.getByRole("button", { name: /^Documents sent · P-9001/ })).toHaveCount(0);
    // The next page of Customers is asked with "customers", not the echo "cust".
    await pmain.getByRole("button", { name: "Show older activity" }).click();
    await expect(pmain.getByRole("button", { name: /^Documents sent · P-7001/ })).toBeVisible();
    expect(asked).toContain("customers<7002");
    expect(asked.some((a) => a.startsWith("cust<") || a === "cust")).toBe(false);
    await pager.close();

    // ---- the retired planned pages land on Tools
    await page.goto("/planned/calendar");
    await expect(page).toHaveURL(/\/tools\/cal$/);
    await expect(page.getByRole("tab", { name: "Calendar" })).toHaveAttribute("aria-selected", "true");
    await page.goto("/planned/planner");
    await expect(page).toHaveURL(/\/tools\/tasks$/);
    await expect(page.getByRole("tab", { name: "Tasks" })).toHaveAttribute("aria-selected", "true");
  } finally {
    await db.end();
    await ownerCtx.close();
    await salesCtx.close();
    await gcCtx.close();
  }
});
