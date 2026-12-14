import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type APIRequestContext, type Browser, expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// A32 on screen: a job's stored quote opens on its own page, /documents/:id (the bare Document board, app/pages/document/). The Owner sees the paper's own lines
// (read back from the stored file), the Stored chip, the fingerprint and Back to the job; the General contractor, on the job assigned to him, opens the same id and gets the
// design's refusal panel with no paper, title or fingerprint; an id that is not on file says so. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 120_000 });
test.use({ actionTimeout: 8000 });

const client = clientFor("a32-document");
interface Login { email: string; password: string }

const stamp = Date.now();
let owner: Login;
let gc: Login;
let ownerApi: APIRequestContext;
let projectId = "";
let documentId = "";

async function ok(method: "GET" | "POST", path: string, data?: unknown, expected = 201) {
  const res = await ownerApi.fetch(path, { method, data });
  const body = await res.json();
  expect(res.status(), `${method} ${path}: ${JSON.stringify(body)}`).toBe(expected);
  return body;
}

test.beforeAll(async ({ baseURL }) => {
  owner = { email: `a32-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  gc = { email: `a32-gc-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A32 Roofing", "--email", owner.email, "--name", "A32 Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const invite = await ownerApi.post("/api/members", { data: { email: gc.email, name: "A32 Jaran", role: "general_contractor" } });
  expect(invite.status()).toBe(201);
  const invited = await invite.json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: invited.setPasswordToken, newPassword: gc.password } })).ok()).toBe(true);
  await anon.dispose();

  // A job with a measured roof, a typed final price, approved: its stored quote document.
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(), workType: "replacement", leadSource: "referral", nextAction: "Quote", nextActionDue: "2026-12-20",
    property: { addressLine: `${(stamp % 1000) * 10} Document Ave`, city: "Sioux Falls", lat: 43.53, lng: -96.73, locationSource: "manual_pin" },
  });
  projectId = created.project.id as string;
  const m = await ok("GET", `/api/projects/${projectId}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  for (const [name, pitch, sqft] of [["A main", "6.00", "1500"], ["B front", "5.00", "1000"]] as const) {
    const s = (await ok("POST", `/api/structures/${house}/sections`, { name, pitch, pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
    await ok("POST", `/api/projects/${projectId}/measurements`, { kind: "roof_area", sectionId: s, value: sqft, method: "sloped_area_on_roof", source: "synthetic tape" });
  }
  const made = await ok("POST", `/api/projects/${projectId}/quote-versions`, {
    idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "12500.00" }, extras: [], workNotIncluded: [], laborOverrides: [], steepAddOns: [],
  });
  const version = await ok("GET", `/api/quote-versions/${made.version.id}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${made.version.id}/approve`, { revision: version.version.revision, snapshotSha256: version.hashes.snapshotSha256 }, 200);
  await ok("POST", `/api/projects/${projectId}/gc-assignment`, { membershipId: invited.member.id });
  const list = await ok("GET", `/api/projects/${projectId}/documents`, undefined, 200);
  documentId = (list.documents as Array<{ id: string; kind: string }>).find((d) => d.kind === "quote")!.id;
});

test.afterAll(async () => {
  await ownerApi?.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number) {
  const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, extraHTTPHeaders: client(n) });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(who.email);
  await page.getByLabel("Password", { exact: true }).fill(who.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).not.toHaveURL(/sign-in/);
  return { ctx, page };
}

test("the Owner opens a stored quote: the paper's own lines, the Stored chip, the fingerprint, and Back to the job", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  await page.goto(`/documents/${documentId}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  const paper = page.locator("article.kit-paper").first();
  await expect(paper).toContainText("$12,500.00");
  await expect(page.locator(".pg-chip")).toHaveText("Stored");
  const fp = page.getByRole("button", { name: /^Copy the full fingerprint, [0-9a-f]{64}$/ });
  await expect(fp).toBeVisible();
  await expect(fp).toContainText(/[0-9a-f]{4}…[0-9a-f]{4}/);
  // The customer link is not drawn here; Left off this document opens the design's list; Send is drawn and goes to the job tab that sends the kind.
  await expect(page.getByText("See what the customer sees")).toHaveCount(0);
  await page.getByRole("button", { name: "Left off this document" }).click();
  await expect(page.getByRole("dialog", { name: "Left off this document" })).toContainText("Cost and overhead");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Left off this document" })).toHaveCount(0);
  // The fixture document is a quote: Send by email goes to the job's Quote tab, where the delivery engine's send sheet is.
  await page.getByRole("button", { name: "Send by email" }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}/quote`));
  await page.goBack();
  // Back leads to the job.
  await page.getByRole("link", { name: /^Back to the Overview of / }).click();
  await expect(page).toHaveURL(new RegExp(`/projects/${projectId}`));
  await ctx.close();
});

test("the General contractor opening the same id gets the refusal panel: no paper, no title, no fingerprint", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 4);
  await page.goto(`/documents/${documentId}`);
  await expect(page.getByRole("heading", { name: "This document is for the office and sales." })).toBeVisible();
  await expect(page.locator("article.kit-paper")).toHaveCount(0);
  await expect(page.getByText(/Fingerprint/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Open Pipeline" })).toHaveAttribute("href", "/pipeline");
  await ctx.close();
});

test("an id that is not on file says so", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  await page.goto(`/documents/${randomUUID()}`);
  await expect(page.getByRole("heading", { name: "This document is not on file." })).toBeVisible();
  await expect(page.locator("article.kit-paper")).toHaveCount(0);
  await ctx.close();
});

test("a signed-out visitor is sent to sign in and back", async ({ page }) => {
  await page.goto(`/documents/${documentId}`);
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fdocuments%2F/);
});
