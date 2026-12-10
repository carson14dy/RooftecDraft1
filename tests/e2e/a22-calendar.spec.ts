import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import pg from "pg";

// A22: the Calendar tab of Tools, on the live app. /tools opens Calendar. The browser runs in America/Denver while the company is in
// America/Chicago: today and every time are the company's. The Owner sees a seeded event and a legal-date chip on the right day,
// confirms one appointment and cancels another with a reason, accepts one booking request and declines another with a reason, and
// copies the booking contact (refused with the engine's reason until Settings sets it). The General contractor sees the read-only
// booking line, no Event types card and no confirm or cancel on an office event. Pinned sample lines never reach the page.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.22.${n}.${RUN}` });

test.setTimeout(180_000);
test.use({ timezoneId: "America/Denver" });

const COMPANY = `E2E A22 Office ${Date.now()}`;
const stamp = Date.now();
const owner = { email: `a22-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
const gc = { email: `a22-gc-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-gc` };

/** The clock reading of an instant in the company's zone, as the page words it ("9:30 am"). */
const chicagoClock = (iso: string) =>
  new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit", hourCycle: "h12" }).format(new Date(iso)).replace(/\s/g, " ").toLowerCase();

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

test("the Owner works the Calendar: a chip and an event on the company's day, confirm, cancel, accept, decline and the booking contact", async ({ context, page, baseURL }) => {
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "A22 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  await setPassword(baseURL!, out.trim().split("\n").at(-1)!, owner.password, 1);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(context, baseURL!, owner);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const api: APIRequestContext = context.request;
  const main = page.locator("main");

  // First use: a company with nothing on its Calendar says so; an empty week is not first use (hasAny).
  await page.goto("/tools");
  await expect(page).toHaveURL(/\/tools$/);
  await expect(page.getByRole("tab", { name: "Calendar" })).toHaveAttribute("aria-selected", "true");
  await expect(main.getByText("No appointments yet.")).toBeVisible();

  // The company's day comes from the engine, not from this browser's clock (the browser is in America/Denver).
  const feed = (await (await api.get("/api/tools/calendar")).json()) as { today: string; timeZone: string; can: Record<string, boolean>; hasAny: boolean };
  expect(feed.timeZone).toBe("America/Chicago");
  expect(feed.hasAny).toBe(false);
  expect(feed.can).toMatchObject({ write: true, decide: true, settings: true });
  const today = feed.today;
  const weekday = new Date(today + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });

  // A job, and seeds: two appointments today, one legal-date clock on today, two pending booking requests.
  const made = await api.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Inspect", nextActionDue: "2026-12-20",
      contact: { name: "Calendar Test Contact" }, property: { addressLine: "22 Calendar Test Ave", city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
    },
  });
  expect(made.ok(), `project ${made.status()}`).toBe(true);
  const job = ((await (await api.get("/api/projects")).json()) as { id: string; jobNumber: string }[])[0]!;
  const post = (data: Record<string, unknown>) => api.post("/api/tools/calendar/events", { data: { idempotencyKey: randomUUID(), startsOn: today, ...data } });
  expect((await post({ kind: "inspection", title: "Roof walk Pat", startTime: "09:00", endTime: "10:00", state: "tentative" })).status()).toBe(201);
  expect((await post({ kind: "office", title: "Supplier call", startTime: "13:00", endTime: "14:00", state: "confirmed" })).status()).toBe(201);

  const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  const bookingAt = (days: number, hhmmZ: string) => new Date(Date.parse(today + "T" + hhmmZ + ":00Z") + days * 86_400_000).toISOString();
  const first = bookingAt(3, "15:30");
  const second = bookingAt(4, "17:00");
  try {
    const companyId = (await db.query("select id from company where name = $1", [COMPANY])).rows[0].id as string;
    const userId = (await db.query("select id from auth_user where email = $1", [owner.email])).rows[0].id as string;
    await db.query("begin");
    await db.query("set local session_replication_role = replica");
    const agreementId = randomUUID();
    const sha = "a".repeat(64);
    await db.query(
      `insert into agreement (id, company_id, project_id, option_id, version_id, version_number, quote_document_sha256, rules_pack_version, rules_pack_sha256, rules_pack_counsel, time_zone, paper_of_record,
         contract_sha256, notice_sha256, idempotency_key, request_sha256, approved_by, created_xact)
       values ($1, $2, $3, $4, $5, 1, $6, 'synthetic-1', $6, 'pending counsel', 'America/Chicago', 'rooftec_pdf', $6, $6, $7, $6, $8, 1)`,
      [agreementId, companyId, job.id, randomUUID(), randomUUID(), sha, "synthetic-" + stamp, userId],
    );
    await db.query(
      `insert into deadline_clock (company_id, agreement_id, kind, trigger, starts_at, start_local_day, due_at, due_local_day, rule, rules_pack_version, rules_pack_sha256, created_by, created_xact)
       values ($1, $2, 'sd_signing', 'executed_at', now(), $3::date, now(), $3::date, '{}'::jsonb, 'synthetic-1', $4, $5, 1)`,
      [companyId, agreementId, today, sha, userId],
    );
    for (const [type, start, address] of [["inspection", first, "301 Booking Ln"], ["estimate_review", second, "302 Booking Ln"]] as const) {
      await db.query(
        "insert into booking_request (company_id, event_type, requested_start, requested_end, address_line, notes) values ($1, $2, $3::timestamptz, $3::timestamptz + interval '1 hour', $4, 'Synthetic request')",
        [companyId, type, start, address],
      );
    }
    await db.query("commit");
  } finally {
    await db.end();
  }

  // The week: the chip and the events sit in today's column, which the company's day names, whatever this browser's clock says.
  await page.reload();
  const col = main.locator(".pg-col.is-today");
  await expect(col).toHaveCount(1);
  await expect(col).toHaveAttribute("aria-label", new RegExp("^" + weekday));
  await expect(col.getByRole("link", { name: new RegExp("SD signing window ends · " + job.jobNumber) })).toHaveAttribute("href", `/projects/${job.id}`);
  const walk = col.getByRole("button", { name: /Roof walk Pat/ });
  const call = col.getByRole("button", { name: /Supplier call/ });
  await expect(walk).toContainText("9:00 am");
  await expect(walk).toHaveAttribute("aria-label", /Tentative/);
  await expect(call).toContainText("1:00 pm");
  await expect(main.locator(".pg-count")).toContainText("Times are Central");

  // The pinned sample lines never reach the page (they are hidden by their place in the markup).
  const page0 = await bodyText(page);
  for (const s of ["public booking page", "Central time · 15 min buffer", "Saturday, November 14", "10:12 am", "1408 E Aspen Ridge Pl"]) expect(page0, s).not.toContain(s);
  await expect(page.locator('[data-s="types"] > .sv-hdr > .sv-sub')).toBeHidden();
  await expect(page.locator('[data-s="availability"] > .sv-hdr > .sv-sub')).toBeHidden();
  // Seen, not only read: none of what is undrawn by position is visible on /tools/cal.
  await expect(page.getByText("public booking page", { exact: true })).toBeHidden();
  await expect(page.getByText("Central time · 15 min buffer", { exact: true })).toBeHidden();
  await expect(page.getByText("Times are Central.", { exact: true })).toBeHidden();
  await expect(page.locator(".pg-head > p")).toBeHidden();
  await expect(page.locator("#pg-newappt")).toBeHidden();
  await expect(page.getByRole("button", { name: "New appointment" })).toBeHidden();

  // The rail's Calendar popup (P-10) shows the same events from the same feed, each row linking to the Tools Calendar, with the
  // company's day, the legal date as an all-day row and no amount.
  await page.locator("#rt-tab-cal").click();
  const rail = page.locator('[data-sh-pop="P-10"]');
  await expect(rail).toBeVisible();
  await expect(rail.locator(".rt-sh").first()).toContainText("Today · " + weekday);
  const railWalk = rail.locator("a.rt-row", { hasText: "Roof walk Pat" });
  await expect(railWalk).toContainText("9:00 am");
  await expect(railWalk).toHaveAttribute("href", "/tools/cal");
  await expect(rail.locator("a.rt-row", { hasText: "Supplier call" })).toContainText("1:00 pm");
  const railChip = rail.locator("a.rt-row", { hasText: "SD signing window ends · " + job.jobNumber });
  await expect(railChip).toContainText("All day");
  await expect(railChip).toHaveAttribute("href", "/tools/cal");
  expect(await rail.innerText()).not.toMatch(/\$|Nothing scheduled|Roof inspection · 45 min|Aspen Ridge/);
  await page.keyboard.press("Escape");
  await expect(rail).toBeHidden();

  // Confirm: the tentative appointment becomes confirmed. The popover says the day, the time and the company's zone.
  await walk.click();
  const pop = page.locator("#pg-ev");
  await expect(pop).toBeVisible();
  await expect(pop).toContainText("9:00 am to 10:00 am Central");
  expect(await bodyText(page)).not.toContain("Times are Central.");
  await expect(pop.getByRole("button", { name: "Mark arrived" })).toHaveCount(0);
  await expect(pop.getByRole("button", { name: /Reschedule/ })).toHaveCount(0);
  await expect(pop.getByRole("button", { name: /Reschedule/ })).toBeHidden();
  await expect(pop.getByText("Times are Central.", { exact: true })).toBeHidden();
  await pop.getByRole("button", { name: "Confirm" }).click();
  await expect(col.getByRole("button", { name: /Roof walk Pat/ })).toHaveAttribute("aria-label", /Confirmed/);
  await expect(pop).toBeHidden();

  // Cancel needs a reason; the dialog refuses an empty one, and then the appointment shows as cancelled.
  await call.click();
  await expect(pop.getByRole("button", { name: "Confirm" })).toHaveCount(0); // already confirmed
  await pop.getByRole("button", { name: /^Cancel…/ }).click();
  const dlg = page.locator("#kit-k-K6");
  await expect(dlg).toBeVisible();
  await dlg.getByRole("button", { name: "Cancel appointment" }).click();
  await expect(dlg).toContainText("Enter a reason.");
  await dlg.getByRole("textbox").fill("Supplier moved the call");
  await dlg.getByRole("button", { name: "Cancel appointment" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator(".sh-toasts")).toContainText("Appointment cancelled.");
  await expect(col.getByRole("button", { name: /Supplier call/ })).toHaveAttribute("aria-label", /Cancelled/);
  const events = ((await (await api.get("/api/tools/calendar")).json()) as { events: { title: string; state: string; cancelReason: string | null }[] }).events;
  expect(events.find((e) => e.title === "Supplier call")).toMatchObject({ state: "cancelled", cancelReason: "Supplier moved the call" });
  // The week shows the result: the cancelled event's popover says "Cancelled: <reason>" and offers no confirm, cancel or reschedule.
  await col.getByRole("button", { name: /Supplier call/ }).click();
  await expect(pop).toBeVisible();
  await expect(pop).toContainText("Cancelled: Supplier moved the call");
  await expect(pop.getByRole("button", { name: "Confirm" })).toHaveCount(0);
  await expect(pop.getByRole("button", { name: /^Cancel…/ })).toHaveCount(0);
  await expect(pop.getByRole("button", { name: /Reschedule/ })).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(pop).toBeHidden();

  // Bookings: Pending lists the two requests at the company's clock (not this browser's); Reschedule is not drawn.
  await main.getByRole("button", { name: /^Pending/ }).click();
  const bookings = main.locator('[data-s="bookings"]');
  await expect(bookings).toContainText(chicagoClock(first));
  await expect(bookings.getByRole("button", { name: "Reschedule" })).toBeHidden();
  await expect(bookings.locator(".pg-acts > .sv-btn:nth-child(3)")).toBeHidden();
  await expect(bookings.getByRole("button", { name: "Accept" })).toBeVisible();
  await expect(bookings).toContainText("matches no job");
  await bookings.getByRole("button", { name: "Accept" }).click();
  await expect(page.locator(".sh-toasts")).toContainText("Booking request accepted.");
  await expect(page.locator(".sh-toasts button", { hasText: "Undo" })).toHaveCount(0);
  // The refetch after the accept has landed: Pending counts one request, and the first one's line is gone (the next is at the front).
  // Declining before this would target the request just accepted (the engine answers 409 and the dialog stays open).
  await expect(main.getByRole("button", { name: /^Pending/ })).toHaveText(/^Pending · 1$/);
  await expect(bookings.getByText("301 Booking Ln")).toHaveCount(0);
  await expect(bookings.getByText("302 Booking Ln")).toBeVisible();
  await bookings.getByRole("button", { name: "Decline" }).click();
  await expect(dlg).toBeVisible();
  await dlg.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(dlg).toContainText("Enter a reason.");
  await dlg.getByRole("textbox").fill("Outside our area");
  await dlg.getByRole("button", { name: "Decline", exact: true }).click();
  await expect(dlg).toBeHidden();
  await expect(bookings.getByText("No booking requests waiting.")).toBeVisible();
  await expect(main.getByRole("button", { name: /^Pending/ })).toHaveText("Pending"); // no count once none are waiting
  const rows = ((await (await api.get("/api/tools/bookings")).json()) as { bookings: { state: string; declineReason: string | null; addressLine: string }[] }).bookings;
  expect(rows.find((b) => b.addressLine === "301 Booking Ln")).toMatchObject({ state: "accepted" });
  expect(rows.find((b) => b.addressLine === "302 Booking Ln")).toMatchObject({ state: "declined", declineReason: "Outside our area" });

  // Copy booking contact: refused with the engine's reason until Settings sets it, and nothing is copied.
  await page.evaluate(() => navigator.clipboard.writeText("untouched"));
  const copy = main.locator(".pg-link .kit-act");
  await copy.click();
  await expect(copy).toContainText("No booking contact is set");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("untouched");

  // Settings: the Owner sets the booking contact in the company sheet.
  await page.goto("/settings");
  await expect(main.getByText("Booking contact", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit the company identity…" }).click();
  await page.locator("#kit-f-bkemail").fill("book@example.test");
  await page.locator("#kit-f-bkphone").fill("(605) 555-0142");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".sh-toasts")).toContainText("Company identity saved");
  await expect(main).toContainText("book@example.test · (605) 555-0142");

  // And the copy works: the clipboard holds the contact and the button says Copied.
  await page.goto("/tools");
  await main.locator(".pg-link .kit-act").click();
  await expect(main.locator(".pg-link .kit-act")).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("book@example.test · (605) 555-0142");

  // The Event types switch is the Owner's: turning Estimate review off is kept.
  const sw = main.locator('[data-s="types"] .pg-sw').nth(1);
  await expect(sw).toHaveAttribute("aria-checked", "true");
  await sw.click();
  await expect(sw).toHaveAttribute("aria-checked", "false");
  await expect(main.locator('[data-s="types"]')).toContainText("Off the booking page");

  // Español: what is left undrawn is found by place, so it stays undrawn.
  expect((await api.put("/api/me/language", { data: { language: "es" }, headers: { origin: baseURL! } })).ok()).toBe(true);
  await page.goto("/tools/cal");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await main.locator('[data-s="bookings"] .rt-seg button').nth(1).click();
  await expect(page.locator('[data-s="bookings"] > .pg-acts > .sv-btn:nth-child(3)')).toBeHidden();
  await expect(page.locator('[data-s="types"] > .sv-hdr > .sv-sub')).toBeHidden();
  expect((await api.put("/api/me/language", { data: { language: "en" }, headers: { origin: baseURL! } })).ok()).toBe(true);

  // The other tools stay; one not live goes to the old address; /tools/cal is the Calendar.
  await page.goto("/tools/notes");
  await expect(page.getByRole("tab", { name: "Notes" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".pg-head > p")).toBeHidden();
  await page.goto("/tools/inbox");
  await expect(page).toHaveURL(/\/planned\/calendar$/);
});

test("a General contractor reads the Calendar: the read-only booking line, no Event types and no confirm or cancel on an office event", async ({ browser, baseURL }) => {
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY + " GC", "--email", owner.email.replace("owner", "owner2"), "--name", "A22 Owner Two"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const owner2 = { email: owner.email.replace("owner", "owner2"), password: owner.password };
  await setPassword(baseURL!, out.trim().split("\n").at(-1)!, owner2.password, 2);
  const ownerCtx = await browser.newContext({ baseURL: baseURL!, timezoneId: "America/Denver" });
  const gcCtx = await browser.newContext({ baseURL: baseURL!, timezoneId: "America/Denver", viewport: { width: 1440, height: 1000 } });
  try {
    await signIn(ownerCtx, baseURL!, owner2);
    const api = ownerCtx.request;
    const invite = await (await api.post("/api/members", { data: { email: gc.email, name: "A22 GC", role: "general_contractor" }, headers: { origin: baseURL! } })).json();
    await setPassword(baseURL!, invite.setPasswordToken, gc.password, 3);
    const today = ((await (await api.get("/api/tools/calendar")).json()) as { today: string }).today;
    expect((await api.post("/api/tools/calendar/events", { data: { idempotencyKey: randomUUID(), kind: "office", title: "Office stand-up", startsOn: today, startTime: "08:00", endTime: "08:30", state: "tentative" } })).status()).toBe(201);

    await signIn(gcCtx, baseURL!, gc);
    const page = await gcCtx.newPage();
    const main = page.locator("main");
    await page.goto("/tools");
    await expect(page.getByRole("tab", { name: "Calendar" })).toHaveAttribute("aria-selected", "true");
    const standUp = main.getByRole("button", { name: /Office stand-up/ });
    await expect(standUp).toBeVisible();
    await standUp.click();
    const pop = page.locator("#pg-ev");
    await expect(pop).toBeVisible();
    await expect(pop.getByRole("button", { name: "Confirm" })).toHaveCount(0);
    await expect(pop.getByRole("button", { name: /^Cancel…/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(main.getByRole("heading", { name: "Event types" })).toHaveCount(0);
    await main.getByRole("button", { name: /^Pending/ }).click();
    await expect(main.getByText("The office and sales answer booking requests.")).toBeVisible();
    await expect(main.getByRole("button", { name: "Accept" })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Decline" })).toHaveCount(0);
  } finally {
    await ownerCtx.close();
    await gcCtx.close();
  }
});
