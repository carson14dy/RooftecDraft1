import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { type APIRequestContext, type Browser, type BrowserContext, type Page, expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// PWA landing: the installed app opens the manifest's start_url. The office layout lands each role at "/" (Crew on /crew, the Owner on the Dashboard).
// An older home-screen icon that still opens /crew sends a non-Crew member home when the app runs standalone, but a deliberate visit in a browser tab
// stays put. A crew phone offline still reaches /crew from the start URL (the service worker redirects). Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.describe.configure({ mode: "serial", timeout: 90_000 });

// A phone, on Chromium: iPhone Safari's user agent, a phone-sized touch screen.
test.use({
  viewport: { width: 390, height: 844 },
  isMobile: true,
  hasTouch: true,
  deviceScaleFactor: 1,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
});

const client = clientFor("pwa-launch");
const stamp = Date.now();
const password = `E2e-${randomUUID().slice(0, 8)}-pass`;
const emails = { owner: `pwa-owner-${stamp}@rooftec.test`, crew: `pwa-crew-${stamp}@rooftec.test` };
const START_URL = (JSON.parse(readFileSync("public/manifest.webmanifest", "utf8")) as { start_url: string }).start_url;
const SHELL = "rooftec-shell-v3";
const HOME_MARKER = "/__rooftec-home";

let ownerApi: APIRequestContext;

test.beforeAll(async ({ baseURL }) => {
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E PWA Launch Roofing", "--email", emails.owner, "--name", "PWA Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: { email: emails.owner, password } })).ok()).toBe(true);
  const invite = await ownerApi.post("/api/members", { data: { email: emails.crew, name: "PWA Crew", role: "crew" } });
  expect(invite.status(), await invite.text()).toBe(201);
  const body = (await invite.json()) as { setPasswordToken: string };
  expect((await anon.post("/api/auth/reset-password", { data: { token: body.setPasswordToken, newPassword: password } })).ok()).toBe(true);
  await anon.dispose();
});

test.afterAll(async () => {
  await ownerApi?.dispose();
});

/** Makes the page report an installed app: display-mode standalone and navigator.standalone (iOS), before any page script runs. */
async function emulateStandalone(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => {
      const m = real(q);
      if (!/display-mode\s*:\s*standalone/.test(q)) return m;
      return new Proxy(m, { get: (t, k) => (k === "matches" ? true : typeof (t as never)[k] === "function" ? (t as never as Record<string | symbol, (...a: unknown[]) => unknown>)[k]!.bind(t) : (t as never)[k]) });
    };
    Object.defineProperty(navigator, "standalone", { value: true, configurable: true });
  });
}

/** A fresh phone context (standalone or a browser tab), signed in as the member through the form. */
async function phone(browser: Browser, baseURL: string | undefined, who: keyof typeof emails, n: number, standalone: boolean) {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(n) });
  if (standalone) await emulateStandalone(ctx);
  const page = await ctx.newPage();
  await page.goto("/sign-in");
  await page.getByLabel("Email").fill(emails[who]);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/sign-in"));
  return { ctx, page };
}

const onDashboard = async (page: Page) => {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
  await expect(page.getByText("Photos on this phone")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/");
};
const onCrewPage = async (page: Page) => {
  await expect(page.getByRole("heading", { name: "Photos on this phone" })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/crew");
};

test("the manifest starts the app at the home page", () => {
  expect(START_URL).toBe("/");
});

test("Owner, standalone, opening the start URL lands on the Dashboard", async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL, "owner", 3, true);
  expect(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches)).toBe(true);
  await page.goto(START_URL);
  await onDashboard(page);
  await ctx.close();
});

test("Crew, standalone, opening the start URL lands on the crew page", async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL, "crew", 4, true);
  await page.goto(START_URL);
  await page.waitForURL((u) => u.pathname === "/crew");
  await onCrewPage(page);
  await ctx.close();
});

test("Owner, standalone, opening /crew as an old icon would is sent home to the Dashboard", async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL, "owner", 5, true);
  await page.goto("/crew");
  await page.waitForURL((u) => u.pathname === "/");
  await onDashboard(page);
  await ctx.close();
});

test("Owner, in a browser tab, opening /crew is sent to the Dashboard (the crew phone is parked)", async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL, "owner", 6, false);
  expect(await page.evaluate(() => matchMedia("(display-mode: standalone)").matches)).toBe(false);
  await page.goto("/crew");
  await page.waitForURL((u) => u.pathname === "/");
  await onDashboard(page);
  await ctx.close();
});

test("Crew phone with no signal opens the start URL on the crew page", async ({ browser, baseURL }) => {
  const { ctx, page } = await phone(browser, baseURL, "crew", 7, true);
  await page.goto("/crew");
  await onCrewPage(page);
  // The service worker controls the page and the crew page has left its marker (and /crew) in the shell cache.
  await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true));
  if (!(await page.evaluate(() => !!navigator.serviceWorker.controller))) await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 15_000 }).toBe(true);
  await expect
    .poll(
      () =>
        page.evaluate(
          async ([shell, marker]) => {
            const cache = await caches.open(shell!);
            const home = await cache.match(marker!);
            const crew = await cache.match("/crew");
            return !!home && (await home.text()) === "crew" && !!crew;
          },
          [SHELL, HOME_MARKER],
        ),
      { timeout: 15_000 },
    )
    .toBe(true);

  await ctx.setOffline(true);
  await page.goto(START_URL);
  await page.waitForURL((u) => u.pathname === "/crew");
  await onCrewPage(page);
  await ctx.setOffline(false);
  await ctx.close();
});

// Owner 7 (Carson, 2026-12-15): no cream screen on the Owner's launch. The server moves the Owner off /crew before any HTML.
test("Owner's /crew document is a server redirect", async ({ browser, baseURL }) => {
  // The session moves to a context with no page, so the office layout's photos-waiting sync cannot clear the cookie set below.
  const signed = await phone(browser, baseURL, "owner", 8, false);
  const storageState = await signed.ctx.storageState();
  await signed.ctx.close();
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(12), storageState });
  const r = await ctx.request.get("/crew", { maxRedirects: 0 });
  expect(r.status()).toBe(302);
  expect(new URL(r.headers()["location"]!, baseURL).pathname).toBe("/");
  const job = randomUUID();
  const j = await ctx.request.get(`/crew?job=${job}`, { maxRedirects: 0 });
  expect(j.status()).toBe(302);
  expect(new URL(j.headers()["location"]!, baseURL).pathname).toBe(`/projects/${job}/production`);
  // Photos waiting on the phone keep the crew page open.
  await ctx.addCookies([{ name: "rooftec_photos_waiting", value: "1", url: baseURL! }]);
  expect((await ctx.request.get("/crew", { maxRedirects: 0 })).status()).toBe(200);
  await ctx.close();
});

test("Owner, JavaScript off: the start URL and /crew draw the Dashboard first", async ({ browser, baseURL }) => {
  const signed = await phone(browser, baseURL, "owner", 9, false);
  const storageState = await signed.ctx.storageState();
  await signed.ctx.close();
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(10), javaScriptEnabled: false, storageState });
  const page = await ctx.newPage();
  const crewDocs: number[] = [];
  page.on("response", (res) => {
    if (res.request().resourceType() === "document" && new URL(res.url()).pathname === "/crew") crewDocs.push(res.status());
  });
  for (const url of [START_URL, "/crew"]) {
    await page.goto(url);
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
    await expect(page.getByText("Opening today")).toHaveCount(0);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).not.toBe("rgb(255, 244, 226)");
  }
  expect(crewDocs).not.toContain(200);
  await ctx.close();
});

test("Crew still gets the crew page at /crew", async ({ browser, baseURL }) => {
  const { ctx } = await phone(browser, baseURL, "crew", 11, false);
  expect((await ctx.request.get("/crew", { maxRedirects: 0 })).status()).toBe(200);
  await ctx.close();
});
