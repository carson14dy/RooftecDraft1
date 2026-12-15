import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// A28: signed in as the Owner, /projects/:id is the project frame and the Overview on the job's own data. The frame names the job and its step, the
// Overview shows its first-use states, History lists the job's rows, a model file attaches, and Retire job… asks for a reason (a stale retire names who
// changed the job). Nothing of the design's sample data (names, job numbers, dates, dollar figures) reaches the page. Synthetic data only.
// Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("a28-project");
const stamp = Date.now();
let owner = { email: "", password: "" };
const jobs: Array<{ id: string; address: string }> = [];

/** A valid 1x1 PNG, made here: no real model file or picture is ever committed. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

/** What the design's registry samples: every customer name and job number, and every dollar figure its text holds. */
function designSample(): { names: string[]; money: string[] } {
  const text = readFileSync(new URL("../../fixtures/canvas/registry.ts", import.meta.url), "utf8");
  const at = text.indexOf("const CUSTOMERS = [");
  const block = text.slice(at, text.indexOf("];", at));
  const names = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobIds = (text.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  return { names: [...new Set(["Lindgren", "Kestrel", "Larkspur", ...names, ...jobIds])], money: [...new Set(text.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? [])] };
}

test.beforeAll(async ({ baseURL }) => {
  owner = { email: `a28-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A28 Roofing", "--email", owner.email, "--name", "A28 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  for (const [i, name] of ["Wren Ostrander", "Ines Halvorsen", "Pell Quarnberg"].entries()) {
    const address = `${800 + i} Frame Test Ave`;
    const res = await api.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Inspect the roof",
        nextActionDue: "2026-12-20",
        contact: { name },
        property: { addressLine: address, city: "Sioux Falls", lat: 43.56 + i / 1000, lng: -96.73, locationSource: "manual_pin" },
      },
    });
    expect(res.ok(), `project ${res.status()}`).toBe(true);
    jobs.push({ id: ((await res.json()) as { project: { id: string } }).project.id, address });
  }
  await api.dispose();
});

async function signIn(page: import("@playwright/test").Page, n: number) {
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByLabel("Password", { exact: true }).fill(owner.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/:\d+\/$/);
  void n;
}

test("the Owner's /projects/:id is the frame and the Overview on the job's data, with its History and a model file, and no design sample", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(3) });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // Every tab's text is kept, so the design's sample data is swept from each, not only the last one on screen.
  const seen: string[] = [];
  const sweep = async () => void seen.push((await page.locator("#sv-main").innerText()).replace(/\s+/g, " "));
  try {
    await signIn(page, 3);
    const job = jobs[0]!;
    await page.goto(`/projects/${job.id}?tab=summary`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(job.address);

    // The frame: the crumb names the job, the eight tabs, the track with its step now, the accountable strip with the due day.
    await expect(page.locator(".kit-crumb")).toContainText(job.address);
    await expect(page.getByRole("navigation", { name: "Job tabs" }).getByRole("link")).toHaveCount(8);
    await expect(page.getByRole("link", { name: "Quote", exact: true })).toHaveAttribute("href", `/projects/${job.id}/quote`);
    await expect(page.getByRole("list", { name: /^Steps, now / }).getByRole("listitem")).toHaveCount(12);
    await expect(page.locator(".kit-acc")).toContainText("Inspect the roof");
    await expect(page.locator(".kit-acc")).toContainText("Due Dec 20, 2026");

    // The Overview: where the job stands (words only), the rail, the clocks, the house card in first use, the job file, the first-use activity.
    await expect(page.getByRole("heading", { name: "Where the job stands" })).toBeVisible();
    await expect(page.getByText("Balance unknown: no payment schedule on this job yet.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Before the next step" })).toBeVisible();
    await expect(page.getByText("No agreement yet, so no clock is running.")).toBeVisible();
    await expect(page.getByText("No model yet. A model appears here when one is attached to the job.")).toBeVisible();
    await expect(page.getByText("Funding: unknown")).toBeVisible();
    await expect(page.getByText("No document on this job yet.")).toBeVisible();

    // The House card's model: attach a generated PNG, and the model shows from the job's file route.
    await page.locator("#pg-f-model").setInputFiles({ name: "house-model.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByText("Model file attached.")).toBeVisible();
    await expect(page.getByRole("img", { name: `Model of the house at ${job.address}` })).toBeVisible();
    await expect(page.getByText("No model yet.")).toHaveCount(0);

    // The job file: Add file posts to the job's documents, and the row appears with its kind and who added it.
    await page.getByRole("button", { name: "Add file", exact: true }).click();
    const sheet = page.getByRole("dialog").filter({ hasText: "Add a file to" });
    await expect(sheet.locator("#pg-file-kind option")).toHaveText(["Permit", "Insurance", "Supplier", "Other"]);
    await sheet.getByRole("button", { name: "Add file", exact: true }).click();
    await expect(sheet.getByText("Choose a file first.")).toBeVisible();
    await sheet.locator("#pg-file-in").setInputFiles({ name: "permit.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n") });
    await sheet.getByRole("button", { name: "Add file", exact: true }).click();
    await expect(page.getByText("The file permit.pdf was added.")).toBeVisible();
    await expect(sheet).toHaveCount(0);
    await expect(page.locator("#sv-main")).toContainText("Permit · added by A28 Owner");
    await sweep();

    // The Photos tab: none yet. Sample 5 (2026-12-15): the Owner adds photos here (the designed Add photos control, the crew phone's capture and
    // uploader), so the control is drawn and no read-only line stands in for it. The upload itself is walked in tests/e2e/sample-walk-back.spec.ts.
    await page.getByRole("link", { name: "Photos", exact: true }).first().click();
    await expect(page).toHaveURL(/\?tab=photos$/);
    await expect(page.getByText("0 photos on", { exact: false })).toBeVisible();
    await expect(page.locator("#pg-ph-in")).toHaveCount(1);
    await expect(page.getByText("This page does not upload photos yet.", { exact: false })).toHaveCount(0);
    await sweep();

    // The History tab lists the job's rows (the Owner sees every one), and Export is offered.
    await page.getByRole("link", { name: "History", exact: true }).first().click();
    await expect(page).toHaveURL(/\?tab=history$/);
    await expect(page.getByText(/^Every recorded action on P-\d+/)).toBeVisible();
    await expect(page.locator("table tbody tr").first()).toBeVisible();
    expect(await page.locator("table tbody tr").count()).toBeGreaterThan(1);
    await expect(page.locator("table tbody")).toContainText("Job");
    await expect(page.locator("table tbody")).toContainText("A28 Owner");
    await sweep();
    // Export (Owner or Admin): the job's records come down as a zip.
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    expect((await download).suggestedFilename()).toMatch(/^rooftec-job-.*\.zip$/);
    await expect(page.getByText("The export was saved.")).toBeVisible();

    // Nothing of the design's sample data is on the page.
    expect(seen).toHaveLength(3);
    const text = seen.join(" ");
    const sample = designSample();
    for (const w of sample.names) expect(text, w).not.toContain(w);
    for (const m of sample.money) expect(text, m).not.toContain(m);
    // ... nor its dates and clock times (the drawn sample is Nov 14, with its windows on Nov 16 to 18 and its photo on Oct 24).
    expect(text).not.toMatch(/\b(Nov|Oct) (1[0-9]|2[0-9])\b|Mon 2:10|Tue 11:59|10:12|12:05 am/);
    expect(text).not.toMatch(/NaN|undefined|\[object/);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("Retire job… asks for a reason, focuses the first one when none is chosen, and retires the job", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(4) });
  const page = await ctx.newPage();
  try {
    await signIn(page, 4);
    const job = jobs[1]!;
    await page.goto(`/projects/${job.id}?tab=summary`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(job.address);
    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Retire job…" }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("The job leaves the open list.");
    // Item 85: Retire with no reason shows "Choose a reason." and focus goes to the first reason.
    await dialog.getByRole("button", { name: "Retire", exact: true }).click();
    await expect(dialog.getByText("Choose a reason.")).toBeVisible();
    await expect(dialog.locator("[data-kit-reason]").first()).toBeFocused();
    await dialog.getByRole("button", { name: "Duplicate" }).click();
    await dialog.getByRole("button", { name: "Retire", exact: true }).click();
    await expect(page.getByText("The job was retired.")).toBeVisible();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("list", { name: /^Steps, now Lost & Dead/ })).toBeVisible();
    // A retired job offers no Retire job… again.
    await page.getByRole("button", { name: "More" }).click();
    await expect(page.getByRole("menuitem", { name: "Retire job…" })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("a retire with an old revision gets the stale-edit alert naming who changed the job, and Reload latest puts focus on the first reason", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(5) });
  const page = await ctx.newPage();
  const other = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(6) } });
  try {
    await signIn(page, 5);
    const job = jobs[2]!;
    await page.goto(`/projects/${job.id}?tab=summary`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(job.address);
    // Someone else (the same Owner in another session) retires the job after the page has read it.
    expect((await other.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
    const now = (await (await other.get(`/api/projects/${job.id}`)).json()) as { revision: number };
    expect((await other.post(`/api/projects/${job.id}/retire`, { data: { reason: "duplicate", revision: now.revision } })).ok()).toBe(true);

    await page.getByRole("button", { name: "More" }).click();
    await page.getByRole("menuitem", { name: "Retire job…" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Not interested" }).click();
    await dialog.getByRole("button", { name: "Retire", exact: true }).click();
    const alert = dialog.getByRole("alert");
    await expect(alert).toContainText("This changed since you opened it.");
    await expect(alert).toContainText("A28 Owner edited it at");
    // Item 84: Reload latest takes focus to the sheet's first field, not the page body.
    await alert.getByRole("button", { name: "Reload latest" }).click();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    await expect(dialog.locator("[data-kit-reason]").first()).toBeFocused();
    await expect(dialog.locator('[data-kit-reason][aria-pressed="true"]')).toHaveCount(0);
  } finally {
    await other.dispose();
    await ctx.close();
  }
});
