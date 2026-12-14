import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";

import { clientFor } from "./addresses";

// T9 (FX13, A11/S45): Owner/Admin is told when backups are missing, and downloads the records export with the
// photo originals; the zip opens without Rooftec. The notice is on Settings > Data and backups; the export button is on Reports > Exports
// (the old sidebar's note and button went with the old office shell, 2026-12-14). Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("t9-export")(1); // its own sign-in rate-limit bucket (see tests/e2e/addresses.ts)
let email = "";
const password = `E2e-${randomUUID().slice(0, 8)}-pass`;

test.beforeAll(async ({ playwright, baseURL }) => {
  email = `export-owner-${Date.now()}@rooftec.test`;
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Export Roofing", "--email", email, "--name", "Export Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const token = out.trim().split("\n").at(-1)!;
  const anon = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client } });
  expect((await anon.post("/api/auth/reset-password", { data: { token, newPassword: password } })).ok()).toBe(true);
  await anon.dispose();
});

test("the Owner sees the backup notice on Settings and downloads the records with the photo originals from Reports", async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: client, acceptDownloads: true });
  try {
    const page = await ctx.newPage();
    await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    // A26: the Owner/Admin signs in to the Dashboard at /; the backup notice is on Settings, in Data and backups (A49).
    await expect(page).toHaveURL(/:\d+\/$/);
    await page.goto("/settings/st-backup");
    // No backup has run on this test server: the Owner is told, and that photos stay on the phones.
    await expect(page.getByTestId("settings-backup-note")).toContainText("No backup has run on this server yet");
    await expect(page.getByTestId("settings-backup-note")).toContainText("Photos stay on the crew phones");

    // A Project with one synthetic photo.
    const origin = new URL(page.url()).origin;
    const created = await page.request.post("/api/projects", {
      headers: { origin },
      data: { idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Inspect", nextActionDue: "2026-11-20", property: { lat: 43.57, lng: -96.71 } },
    });
    const projectId = (await created.json()).project.id as string;
    const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20_000, 3)]);
    const photoId = randomUUID();
    const sha = createHash("sha256").update(bytes).digest("hex");
    expect((await page.request.post("/api/photos", { headers: { origin }, data: { id: photoId, projectId, stage: "before_work", capturedAt: new Date().toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: sha } })).status()).toBe(201);
    const up = await page.request.put(`/api/photos/${photoId}/content`, { headers: { origin, "content-type": "application/octet-stream", "content-range": `bytes 0-${bytes.length - 1}/${bytes.length}` }, data: bytes });
    expect((await up.json()).state).toBe("synced");

    // The records export is on Reports > Exports (A48b); its first part holds the photo original.
    await page.goto("/reports#exports");
    await expect(page.getByRole("heading", { name: "Exports", level: 2 })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export records and photos…" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^rooftec-export-e2e-export-roofing-\d{4}-\d{2}-\d{2}\.zip$/);
    const files = unzipSync(new Uint8Array(readFileSync((await download.path())!)));
    const manifest = JSON.parse(strFromU8(files["manifest.json"]!));
    const path = `photos/${projectId}/before_work/${photoId}.jpg`;
    expect(Buffer.from(files[path]!).equals(bytes)).toBe(true);
    expect(manifest.files).toContainEqual({ path, photoId, bytes: bytes.length, sha256: sha });
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["records-summary.pdf", "csv/photo.csv", "SHA256SUMS", "README.txt"]));
  } finally {
    await ctx.close();
  }
});

// A48b: the same export from the Reports page's Exports section ("Export records and photos…"): one part downloads at once, as the zip that opens without Rooftec.
test("the Owner runs the records export from Reports", async ({ browser }) => {
  const ctx = await browser.newContext({ extraHTTPHeaders: clientFor("t9-export")(2),acceptDownloads: true });
  try {
    const page = await ctx.newPage();
    await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    expect((await ctx.request.post("/api/auth/sign-in/email", { data: { email, password }, headers: { origin: new URL(test.info().project.use.baseURL ?? "http://127.0.0.1:3100").origin } })).ok()).toBe(true);
    await page.goto("/reports#exports");
    await expect(page.getByRole("heading", { name: "Exports", level: 2 })).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export records and photos…" }).click()]);
    expect(download.suggestedFilename()).toMatch(/^rooftec-export-e2e-export-roofing-\d{4}-\d{2}-\d{2}\.zip$/);
    const files = unzipSync(new Uint8Array(readFileSync((await download.path())!)));
    expect(Object.keys(files)).toEqual(expect.arrayContaining(["manifest.json", "records-summary.pdf", "SHA256SUMS", "README.txt"]));
  } finally {
    await ctx.close();
  }
});
