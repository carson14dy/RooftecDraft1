import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// Sample 2 and 2b: the Owner adds the Missoula sample job (Sample Court, twelve homes) from /account/practice-job, sees its steps in words, opens the job's tabs and the Index, finds the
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

  // Add: the twelve homes are shown in words, each with its stage and its steps; the job number is a link to the main job.
  await page.getByRole("button", { name: "Add sample job" }).click();
  await expect(page.getByTestId("sample-note")).toHaveText(/^The sample job (was added|was already there)\./, { timeout: 200_000 });
  await expect(page.getByTestId("sample-lots").locator("> li")).toHaveCount(12);
  await expect(page.getByTestId("sample-lot-1")).toContainText("Lot 1, 101 Sample Ct, Missoula, MT 59808: New lead.");
  await expect(page.getByTestId("sample-lot-4")).toContainText("Measured");
  await expect(page.getByTestId("sample-lot-3")).toContainText("Inspected with storm damage");
  await expect(page.getByTestId("sample-lot-6")).toContainText("Quoted");
  await expect(page.getByTestId("sample-lot-9")).toContainText("Signed: held back");
  // The Owner has no peddler licence on file, and the sample never enters one: lot 11's knock is held, in words.
  await expect(page.getByTestId("sample-lot-11")).toContainText("no peddler licence is on file");
  // Every home has its customer and wants-and-needs sheets, as job files.
  await expect(page.getByTestId("sample-lot-3")).toContainText("The customer and household sheet (a job file): added.");
  // The main job (lot 7): the house's measurements and photos were added.
  const main = page.getByTestId("sample-lot-7");
  await expect(main).toContainText("107 Sample Ct");
  await expect(main).toContainText("The job: added.");
  await expect(main).toContainText("The customer and household sheet (a job file): added.");
  await expect(main).toContainText("Measurements: added.");
  await expect(main).toContainText(/Photos: added \d+\./);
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

  // The Index lists it with SAMPLE, on Sample Court.
  await page.goto("/index");
  await expect(page.getByTestId("sample-label").first()).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Sample Ct").first()).toBeVisible();
  await expect(page.getByTestId("include-sample")).toBeVisible();

  // Remove, with a confirm: the job is gone.
  await page.goto("/account/practice-job");
  await page.getByRole("button", { name: "Remove sample job" }).click();
  await expect(page.getByTestId("sample-confirm")).toBeVisible();
  await page.getByRole("button", { name: "Yes, remove it" }).click();
  await expect(page.getByTestId("sample-note")).toContainText("The sample job was removed.");
  await expect(page.getByTestId("sample-note")).toContainText("up to an hour");
  await expect(page.getByTestId("sample-status")).toHaveText("There is no sample job yet.");
  expect((await context.request.get(`/api/projects/${id}`)).status()).toBe(404);

  await context.close();
  await api.dispose();
});
