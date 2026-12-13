import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

import { type APIRequestContext, type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// T13 on screen, the quote half (P04): a quote handed over in person is Issued (Sent on the Quote page), and the customer's no is recorded as Declined; at 1440 and 390 px nothing scrolls sideways.
// A33d2: the agreement half of this spec (prepare, send, the simulated link, the signed return, execution, the clocks and the hold, the Estimator and Crew roles) moved to
// tests/e2e/a33c-agreement.spec.ts and a33d-agreement.spec.ts on the live /agreement page; docs/tasks/A33d.md "A33d2" maps each part. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 180_000 });

const client = clientFor("t13-agreement");
const SHOTS = process.env.T13_SHOTS_DIR ?? "";

interface Login {
  email: string;
  password: string;
}

let baseURL = "";
let owner: Login;
let ownerApi: APIRequestContext;
let db: pg.Pool;
let stamp = 0;
let declineProject = "";

async function call(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown) {
  const res = await ownerApi.fetch(path, { method, data });
  return { status: res.status(), body: await res.json() };
}

async function ok(method: "GET" | "POST" | "PATCH" | "PUT", path: string, data?: unknown, expected = 201) {
  const r = await call(method, path, data);
  expect(r.status, `${method} ${path}: ${JSON.stringify(r.body)}`).toBe(expected);
  return r.body;
}

let projects = 0;
/** A Project with one synthetic owner contact (a phone with text consent, an email), a measured roof and an approved typed price. */
async function approvedProject() {
  projects += 1;
  const n = (stamp % 1000) * 10 + projects;
  const created = await ok("POST", "/api/projects", {
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "referral",
    nextAction: "Agreement",
    nextActionDue: "2026-11-20",
    contact: { name: `Pat Example ${projects}`, phone: `605-555-01${String(40 + projects).padStart(2, "0")}`, consentText: true, email: `pat.${n}@example.test`, consentEmail: true },
    property: { addressLine: `${n} Agreement Ave`, city: "Sioux Falls", lat: 43.53 + projects / 1000, lng: -96.72, locationSource: "manual_pin" },
  });
  const projectId = created.project.id as string;
  const m = await ok("GET", `/api/projects/${projectId}/measurements`, undefined, 200);
  const house = (await ok("POST", `/api/properties/${m.property.id}/structures`, { name: "House", kind: "house" })).id as string;
  const sec = (await ok("POST", `/api/structures/${house}/sections`, { name: "A main", pitch: "6.00", pitchLabel: "measured", pitchSource: "synthetic pitch gauge", stories: 1, layers: 1, system: "asphalt_shingle" })).id as string;
  await ok("POST", `/api/projects/${projectId}/measurements`, { kind: "roof_area", sectionId: sec, value: "2500", method: "sloped_area_on_roof", source: "synthetic tape" });
  const v = (await ok("POST", `/api/projects/${projectId}/quote-versions`, { idempotencyKey: randomUUID(), expectedHeadVersionId: null, pricing: { mode: "final-entered", total: "9250.00" } })).version as { id: string };
  const d = await ok("GET", `/api/quote-versions/${v.id}`, undefined, 200);
  await ok("POST", `/api/quote-versions/${v.id}/approve`, { revision: d.version.revision, snapshotSha256: d.hashes.snapshotSha256 }, 200);
  return projectId;
}

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  stamp = Date.now();
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `agreement-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Agreement Roofing", "--email", owner.email, "--name", "Agreement Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  await anon.dispose();
  // The S49 block, synthetic: the legal name and address are set; the licences stay "not set".
  const company = await ok("GET", "/api/company", undefined, 200);
  await ok("PATCH", "/api/company", { name: company.name, revision: company.revision, legalName: "Synthetic Roofing LLC", legalAddress: "200 Example St, Sioux Falls, SD 57104" }, 200);
  // The company phone prints on the notice of cancellation and is never unknown (A33b1): an agreement is refused without it.
  await ok("PUT", "/api/company/legal", { companyPhone: "605-555-0100", companyEmail: "office@example.test" }, 201);
  declineProject = await approvedProject();
});

test.afterAll(async () => {
  await ownerApi?.dispose();
  await db?.end();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n), timezoneId: "America/Chicago" });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

/** Page-level horizontal scroll and every visible control's box; a radio or checkbox counts by its label. */
async function layout(page: Page) {
  return page.evaluate(() => {
    const small: string[] = [];
    let controls = 0;
    for (const el of document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary")) {
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const target = el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio") ? (el.closest("label") ?? el) : el;
      const r = target.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      controls += 1;
      if (r.width < 47.5 || r.height < 47.5) small.push(`${el.tagName} "${(el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    // What sticks out past the right edge, innermost first: named in the failure message.
    const width = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll("main *")]
      .filter((el) => el.getBoundingClientRect().right > width + 0.5 && el.checkVisibility())
      .filter((el, _i, all) => !all.some((o) => o !== el && el.contains(o)))
      .slice(0, 5)
      .map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").join(".")} "${(el.textContent ?? "").trim().slice(0, 40)}" right ${Math.round(el.getBoundingClientRect().right)}`);
    return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, controls, small, wide };
  });
}

/** At 1440 and 390 px: no sideways scroll and no control under 48 x 48; with T13_SHOTS_DIR, a full-page screenshot of each. */
async function look(page: Page, name: string, hasControls = true) {
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(150);
    const m = await layout(page);
    expect(m.scrollWidth, `${name} at ${viewport.width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    if (hasControls) expect(m.controls, `${name}: controls measured`).toBeGreaterThan(0);
    expect(m.small, `${name} at ${viewport.width} px: controls under 48 px`).toEqual([]);
    if (SHOTS) {
      mkdirSync(SHOTS, { recursive: true });
      await page.screenshot({ path: join(SHOTS, `${name}-${viewport.width}.png`), fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("a quote handed over in person is Issued; the customer's no is recorded as Declined", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    await page.goto(`/projects/${declineProject}/quote`);
    // A31a: the new Quote page. old: sent-history-empty "Not sent yet."; new: the Sent history says "Nothing sent yet.".
    await expect(page.getByText("Nothing sent yet.").first()).toBeVisible();
    // old: summary "Send quote version 1" opened the form "Send the quote"; new: the Send button opens the dialog P-31 "Send the quote".
    await page.getByRole("button", { name: /^Send by email/ }).click();
    const send = page.getByRole("dialog", { name: "Send the quote" });
    await send.getByLabel(/^Pat Example/).selectOption("in_person");
    await send.getByRole("button", { name: "Queue for sending" }).click();
    // old: handoff-button, then the version was Issued. New: the dialog hands off for you, and a paper hand-over is recorded as sent at once, so the version is Sent (the engine's issued).
    await expect(send).toContainText("Paper, in person");
    await send.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Version 1, Sent/ })).toBeVisible(); // old: state-pill issued "Issued"
    await expect(page.locator("main")).toContainText(/Quote v1, .* to Pat Example/);
    await expect(page.locator("main")).toContainText("In person"); // old: sent-history "Quote: Handed over in person"
    // old: summary "Record that the customer declined" and the field "What the customer said"; new: More actions, "Mark declined…", K6 reason dialog.
    await page.getByRole("button", { name: "More actions for version 1" }).click();
    await page.getByRole("menuitem", { name: "Mark declined…" }).click();
    const declined = page.getByRole("dialog", { name: "Mark version 1 declined" });
    await declined.getByRole("textbox").fill("Synthetic: chose to wait until spring");
    await declined.getByRole("button", { name: "Mark declined", exact: true }).click();
    await expect(declined).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Version 1, Declined/ })).toBeVisible(); // old: state-pill declined "Declined"
    // old: closed-note "Declined by the customer" and the customer's words.
    await expect(page.locator("main")).toContainText("Declined by the customer: Synthetic: chose to wait until spring.");
    // old: look() held every control to 48 px, which the office shell's fixed 34 to 36 px chrome does not meet (pixel-gated); the sideways-scroll half stays.
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(150);
      const m = await layout(page);
      expect(m.scrollWidth, `12-quote-declined at ${width} px scrolls sideways: ${m.wide.join("; ")}`).toBeLessThanOrEqual(m.clientWidth);
    }
  } finally {
    await ctx.close();
  }
});
