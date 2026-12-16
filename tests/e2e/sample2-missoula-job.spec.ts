import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// Sample 2: the Owner adds the Missoula sample job from /account/practice-job, sees its steps in words, opens the job's tabs and the Index, finds the
// SAMPLE label, and removes it. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("sample2-missoula-job");
test.setTimeout(240_000);

test("the Owner adds the sample job, sees it labelled everywhere, and removes it", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const stamp = `${Date.now()}`;
  const login = { email: `sample2-owner-${stamp}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync(
    "node",
    ["server/cli.js", "bootstrap", "--company", "E2E Sample2 Office", "--email", login.email, "--name", "Sample2 Owner", "--area", "Missoula, MT", "--area-state", "MT", "--area-time-zone", "America/Denver", "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45"],
    { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" },
  );
  const token = out.trim().split("\n").at(-1)!;
  const api = await apiRequest.newContext({ baseURL: base });
  expect((await api.post("/api/auth/reset-password", { data: { token, newPassword: login.password }, headers: { origin: base, ...client(1) } })).ok()).toBe(true);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: base, ...client(2) } })).ok()).toBe(true);
  const page = await context.newPage();

  // Settings links to the page; the page says there is no sample job yet.
  await page.goto("/settings");
  await expect(page.getByTestId("settings-sample-job")).toContainText("Sample job");
  await page.getByTestId("settings-sample-job").getByRole("link").click();
  await expect(page).toHaveURL(/\/account\/practice-job$/);
  await expect(page.getByTestId("sample-status")).toHaveText("There is no sample job yet.");

  // Add: each step is shown in words, and the job number is a link to the job.
  await page.getByRole("button", { name: "Add sample job" }).click();
  await expect(page.getByTestId("sample-note")).toHaveText(/^The sample job (was added|was already there)\.$/, { timeout: 120_000 });
  await expect(page.getByTestId("sample-steps")).toContainText("The job: added.");
  await expect(page.getByTestId("sample-steps")).toContainText("A second household contact: held back");
  // The house's measurements and photos were added (not "waiting for the sample house files").
  await expect(page.getByTestId("sample-steps")).toContainText("Measurements: added.");
  await expect(page.getByTestId("sample-steps")).toContainText(/Photos: added \d+\./);
  const link = page.getByTestId("sample-job-link");
  await expect(link).toBeVisible();
  expect(Number((await link.innerText()).replace(/\D/g, ""))).toBeGreaterThanOrEqual(90001);
  const href = (await link.getAttribute("href"))!;
  const id = href.split("/").at(-1)!;

  // Every tab carries the SAMPLE label and the reason nothing is sent.
  for (const tab of ["", "/quote", "/agreement", "/payments", "/closeout"]) {
    await page.goto(`/projects/${id}${tab}`);
    await expect(page.getByTestId("sample-label").first(), `tab ${tab || "overview"}`).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("sample-no-send").first()).toHaveText("Sample job: nothing for a sample job leaves the app.");
  }

  // The Index lists it with SAMPLE.
  await page.goto("/index");
  await expect(page.getByTestId("sample-label").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("include-sample")).toBeVisible();

  // Remove, with a confirm: the job is gone.
  await page.goto("/account/practice-job");
  await page.getByRole("button", { name: "Remove sample job" }).click();
  await expect(page.getByTestId("sample-confirm")).toBeVisible();
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(page.getByTestId("sample-note")).toHaveText("The sample job was removed.");
  await expect(page.getByTestId("sample-status")).toHaveText("There is no sample job yet.");
  expect((await context.request.get(`/api/projects/${id}`)).status()).toBe(404);

  await context.close();
  await api.dispose();
});
