import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, request as apiRequest, test, type APIRequestContext } from "@playwright/test";

// A47: the Index, on the live app. The Owner opens /index and finds the seeded jobs, switches tabs, downloads the CSV of a tab, deletes a retired job with
// a reason, finds it under Deleted with the server's restorable-until date, and restores it; a failed read says "cannot be shown", never "none". The
// General contractor reads the tabs with no Deleted tab, no export and no action. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.47.${n}.${RUN}` });

test.setTimeout(150_000);

interface Made {
  id: string;
  jobNumber: string;
  revision: number;
}

async function makeJob(api: APIRequestContext, name: string, address: string): Promise<Made> {
  const made = await api.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Inspect",
      nextActionDue: "2026-12-20",
      contact: { name },
      property: { addressLine: address, city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
    },
  });
  expect(made.ok(), `project ${made.status()}`).toBe(true);
  const p = ((await made.json()) as { project: { id: string; jobNumber: string; revision: number } }).project;
  return { id: p.id, jobNumber: p.jobNumber, revision: p.revision };
}

test("the Owner finds the jobs, switches tabs, downloads a CSV, deletes and restores; the General contractor has no Deleted tab and no action", async ({ browser, context, page, baseURL }) => {
  const stamp = Date.now();
  const login = { email: `a47-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A47 Office", "--email", login.email, "--name", "A47 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL: baseURL!, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL! } })).ok()).toBe(true);
  const open = await makeJob(context.request, `Ione Quill ${stamp}`, "47 Index Test Ave");
  const gone = await makeJob(context.request, `Jory Quill ${stamp}`, "48 Index Test Ave");
  const retired = await context.request.post(`/api/projects/${gone.id}/retire`, { data: { reason: "not_interested", revision: gone.revision } });
  expect(retired.ok(), `retire ${retired.status()}`).toBe(true);

  const main = page.locator("main");
  const tab = (name: string) => page.getByRole("navigation", { name: "Index tabs" }).getByRole("link", { name: new RegExp("^" + name) });

  // /index shows the open job, its customer and its link; the retired job is not in Jobs.
  await page.goto("/index");
  await expect(page).toHaveTitle("Index · Rooftec");
  await expect(main.getByRole("heading", { name: "Index", level: 1 })).toBeVisible();
  const jobRow = main.locator("table tbody tr", { hasText: open.jobNumber });
  await expect(jobRow).toBeVisible();
  await expect(jobRow).toContainText(`Ione Quill ${stamp}`);
  await expect(jobRow.getByRole("link", { name: open.jobNumber })).toHaveAttribute("href", `/projects/${open.id}`);
  await expect(main.locator("table tbody tr", { hasText: gone.jobNumber })).toHaveCount(0);
  // The design's own sample lines never reach the page.
  const text = await page.evaluate(() => document.documentElement.textContent ?? "");
  for (const s of ["Terry Olsen", "As of 10:12 am", "P-1039"]) expect(text).not.toContain(s);

  // The search filters the loaded rows.
  await page.locator("#pg-q").fill(`Ione Quill ${stamp}`);
  await expect(main.locator("#pg-count")).toContainText("1 of ");
  await expect(main.locator("table tbody tr", { hasText: open.jobNumber })).toBeVisible();
  await page.getByRole("button", { name: "Clear the search" }).click();

  // The tabs switch, and every tab the Owner has is there.
  for (const name of ["Jobs", "Customers", "Properties", "Documents", "Photos", "Warranties", "Archive", "Deleted"]) await expect(tab(name)).toBeVisible();
  await tab("Customers").click();
  await expect(main.locator("section.pg-sec")).toHaveAttribute("data-s", "customers");
  await expect(main.locator("table tbody tr", { hasText: `Ione Quill ${stamp}` })).toBeVisible();
  await tab("Archive").click();
  const archived = main.locator("table tbody tr", { hasText: gone.jobNumber });
  await expect(archived).toBeVisible();
  await expect(archived).toContainText("Not interested");

  // This list as CSV: the server's file for the open tab.
  await page.getByRole("button", { name: "Export…" }).click();
  const dlg = page.locator('[data-sh-pop="PG-EXP"]');
  await expect(dlg.getByRole("button", { name: /This list as CSV/ })).toHaveAttribute("aria-pressed", "true");
  const [download] = await Promise.all([page.waitForEvent("download"), dlg.getByRole("button", { name: "Export", exact: true }).click()]);
  expect(download.suggestedFilename()).toBe("index-archive.csv");
  const csv = readFileSync((await download.path())!, "utf8");
  expect(csv).toContain(gone.jobNumber);
  expect(csv.split("\r\n")[0]).toContain("P-number");
  await expect(dlg).toContainText("Rows in the file: 1");
  await dlg.getByRole("button", { name: "Close", exact: true }).click();

  // Delete the retired job with a reason; it leaves the Archive and shows under Deleted with the server's date.
  await archived.getByRole("button", { name: `Delete ${gone.jobNumber}`, exact: true }).click();
  const reason = page.locator('[data-sh-pop="K6"]');
  await expect(reason.getByRole("heading", { name: `Delete the job ${gone.jobNumber}` })).toBeVisible();
  await reason.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(reason.locator(".sv-err")).toContainText("Enter a reason.");
  await reason.locator("#kit-f-text").fill("Entered twice by mistake");
  await reason.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(".sh-toasts")).toContainText(`${gone.jobNumber} deleted.`);
  await expect(main.locator("table tbody tr", { hasText: gone.jobNumber })).toHaveCount(0);
  await tab("Deleted").click();
  const deleted = main.locator("table tbody tr", { hasText: gone.jobNumber });
  await expect(deleted).toBeVisible();
  await expect(deleted).toContainText("A47 Owner");
  const list = (await (await page.request.get("/api/index/deleted")).json()) as { rows: Array<{ jobNumber: string; restorableUntil: string }> };
  const until = list.rows.find((r) => r.jobNumber === gone.jobNumber)?.restorableUntil;
  expect(until).toBeTruthy();
  // "Restorable until" is the server's date (the delete time plus the window), drawn in the company's zone.
  const untilText = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" }).format(new Date(until!));
  await expect(deleted).toContainText(untilText);
  await expect(main.locator("p.kit-p.kit-muted").first()).toContainText("Deleted jobs stay in this list for 90 days.");

  // After a fresh page load the deleted job is still restorable: the page takes its id from the Deleted row, not from the open-job list.
  await page.reload();
  await tab("Deleted").click();
  await expect(deleted).toBeVisible();

  // Restore it: back in the Archive.
  await deleted.getByRole("button", { name: `Restore ${gone.jobNumber}`, exact: true }).click();
  await expect(reason.getByRole("heading", { name: `Restore the job ${gone.jobNumber}` })).toBeVisible();
  await reason.getByRole("button", { name: "Restore", exact: true }).click();
  await expect(page.locator(".sh-toasts")).toContainText(`${gone.jobNumber} restored to the Archive.`);
  await expect(main.locator("table tbody tr", { hasText: gone.jobNumber })).toHaveCount(0);
  await tab("Archive").click();
  await expect(main.locator("table tbody tr", { hasText: gone.jobNumber })).toBeVisible();

  // The duplicates rail: Compare and merge opens the compare sheet with both records; Cancel merges nothing, and Merge merges the pair.
  const twinA = await makeJob(context.request, `Twin Quill ${stamp}`, "49 Index Test Ave");
  await makeJob(context.request, `Twin Quill ${stamp}`, "50 Index Test Ave");
  await tab("Jobs").click();
  await page.reload();
  const rail = page.locator("aside.pg-rail");
  const customersBefore = ((await (await page.request.get("/api/index/customers")).json()) as { rows: unknown[] }).rows.length;
  await rail.getByRole("button", { name: "Compare and merge…" }).click();
  const sheet = page.locator('[data-sh-pop="P-126"]');
  await expect(sheet.getByRole("heading", { name: "Merge two records" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: /Twin Quill/ })).toHaveCount(2);
  await expect(sheet).toContainText(twinA.jobNumber);
  await expect(sheet).toContainText("50 Index Test Ave");
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toHaveCount(0);
  expect(((await (await page.request.get("/api/index/customers")).json()) as { rows: unknown[] }).rows.length).toBe(customersBefore);
  await rail.getByRole("button", { name: "Compare and merge…" }).click();
  await sheet.getByRole("button", { name: "Merge", exact: true }).click();
  await expect(page.locator(".sh-toasts")).toContainText("merged into Twin Quill");
  await expect(sheet).toHaveCount(0);
  await expect(rail).toContainText("Merged.");
  expect(((await (await page.request.get("/api/index/customers")).json()) as { rows: unknown[] }).rows.length).toBe(customersBefore - 1);

  // A failed read is said, never drawn as none.
  await page.route("**/api/index/jobs", (r) => r.abort());
  await page.goto("/index");
  await expect(main.getByRole("alert").filter({ hasText: "Jobs cannot be shown right now. That is not the same as none." })).toBeVisible();
  await expect(main.getByText("Nothing on file yet.")).toHaveCount(0);
  await page.unroute("**/api/index/jobs");

  // The General contractor reads the Index with no Deleted tab, no export and no action.
  const ownerApi = await apiRequest.newContext({ baseURL: baseURL!, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: login })).ok()).toBe(true);
  const gc = { email: `a47-gc-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-gcx` };
  const invite = await ownerApi.post("/api/members", { data: { email: gc.email, name: "A47 Contractor", role: "general_contractor" } });
  expect(invite.status()).toBe(201);
  expect((await anon.post("/api/auth/reset-password", { data: { token: (await invite.json()).setPasswordToken, newPassword: gc.password } })).ok()).toBe(true);
  const ctx = await browser.newContext({ baseURL: baseURL!, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: client(3) });
  expect((await ctx.request.post("/api/auth/sign-in/email", { data: gc, headers: { origin: baseURL! } })).ok()).toBe(true);
  const gp = await ctx.newPage();
  await gp.goto("/index");
  const gtab = (name: string) => gp.getByRole("navigation", { name: "Index tabs" }).getByRole("link", { name: new RegExp("^" + name) });
  await expect(gtab("Jobs")).toBeVisible();
  for (const name of ["Customers", "Properties", "Documents", "Photos", "Warranties", "Archive"]) await expect(gtab(name)).toBeVisible();
  await expect(gtab("Deleted")).toHaveCount(0);
  await expect(gp.getByRole("button", { name: "Export…" })).toHaveCount(0);
  await expect(gp.locator("aside.pg-rail")).toHaveCount(0);
  // He has no amount column; and a customer name only on jobs he is assigned to (none yet).
  await expect(gp.getByRole("columnheader", { name: "Contract" })).toHaveCount(0);
  await expect(gp.locator("main table tbody tr", { hasText: `Ione Quill ${stamp}` })).toHaveCount(0);
  await gtab("Archive").click();
  await expect(gp.locator("main table tbody tr", { hasText: gone.jobNumber })).toBeVisible();
  await expect(gp.getByRole("button", { name: /^(Delete|Restore) / })).toHaveCount(0);
  // The Deleted address falls back to Jobs for him.
  await gp.goto("/index#tab=deleted");
  await expect(gp.locator("main section.pg-sec")).toHaveAttribute("data-s", "jobs");
  await ctx.close();
  await ownerApi.dispose();
  await anon.dispose();
});
