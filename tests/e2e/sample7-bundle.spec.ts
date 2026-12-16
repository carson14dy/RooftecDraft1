import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, request as apiRequest, test } from "@playwright/test";
import { unzipSync } from "fflate";

import { clientFor } from "./addresses";

// Sample 7: the Owner sees "Download project bundle" in Settings and downloads the zip (bundle.json, format rooftec-bundle/1); a Crew member does not see it.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("sample7-bundle");
test.setTimeout(120_000);

test("the Owner downloads the project bundle; Crew does not see the control", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const stamp = `${Date.now()}`;
  const login = { email: `sample7-owner-${stamp}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Sample7 Office", "--email", login.email, "--name", "Sample7 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const token = out.trim().split("\n").at(-1)!;
  const api = await apiRequest.newContext({ baseURL: base });
  expect((await api.post("/api/auth/reset-password", { data: { token, newPassword: login.password }, headers: { origin: base, ...client(1) } })).ok()).toBe(true);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: base, ...client(2) } })).ok()).toBe(true);
  const page = await context.newPage();

  // Invite a Crew member while the Owner is signed in.
  const crew = { email: `sample7-crew-${stamp}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-crew` };
  const invited = await context.request.post("/api/members", { data: { email: crew.email, name: "Sample7 Crew", role: "crew" }, headers: { origin: base } });
  expect(invited.status()).toBe(201);
  const crewToken = (await invited.json()).setPasswordToken;
  expect((await api.post("/api/auth/reset-password", { data: { token: crewToken, newPassword: crew.password }, headers: { origin: base, ...client(3) } })).ok()).toBe(true);

  // One real (not sample) job, made through the API as the Owner.
  const made = await context.request.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Inspect",
      nextActionDue: "2026-12-20",
      contact: { name: "Bundle Test Contact" },
      property: { addressLine: "7 Bundle Test Ave", city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
    },
    headers: { origin: base },
  });
  expect(made.status(), await made.text()).toBe(201);
  const job = (await made.json()).project as { id: string; job_number: number };

  const bundle = async () => {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId("project-bundle-download").click()]);
    expect(download.suggestedFilename()).toMatch(/\.zip$/);
    return unzipSync(new Uint8Array(readFileSync(await download.path())));
  };
  const manifestOf = (files: Record<string, Uint8Array>) => JSON.parse(new TextDecoder().decode(files["bundle.json"]));

  // The control is below the board; the default choice is the sample jobs, so this real job is not in it.
  await page.goto("/settings");
  await expect(page.getByTestId("settings-project-bundle")).toBeVisible();
  await expect(page.getByTestId("project-bundle-scope")).toHaveValue("sample");
  const sampleFiles = await bundle();
  expect(manifestOf(sampleFiles)).toMatchObject({ format: "rooftec-bundle/1", choice: { scope: "sample" }, projects: [] });

  // "All jobs" holds the job: bundle.json names it and its project.json is in the zip.
  await page.getByTestId("project-bundle-scope").selectOption("all");
  const files = await bundle();
  const manifest = manifestOf(files);
  expect(manifest.format).toBe("rooftec-bundle/1");
  expect(manifest.choice).toEqual({ scope: "all" });
  expect(manifest.projects).toHaveLength(1);
  expect(manifest.projects[0]).toMatchObject({ projectId: job.id, jobNumber: `P-${job.job_number}`, path: `projects/P-${job.job_number}` });
  expect(Object.keys(files)).toContain(`projects/P-${job.job_number}/project.json`);
  expect(JSON.parse(new TextDecoder().decode(files[`projects/P-${job.job_number}/project.json`]))).toMatchObject({ format: "rooftec-project/1", projectId: job.id });

  // Crew does not see it.
  const crewContext = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  expect((await crewContext.request.post("/api/auth/sign-in/email", { data: crew, headers: { origin: base, ...client(4) } })).ok()).toBe(true);
  const crewPage = await crewContext.newPage();
  await crewPage.goto("/settings");
  await expect(crewPage.getByTestId("settings-project-bundle")).toHaveCount(0);

  await crewContext.close();
  await context.close();
  await api.dispose();
});
