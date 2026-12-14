import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type Page } from "@playwright/test";

import { clientFor } from "./addresses";

// Debug lane: two tabs share one cookie. Tab A is the Owner; tab B signs in as the Project manager. When tab A regains
// focus it must reload and show the Project manager, not keep the Owner's name over saves made as someone else.
// Covers a new office page (/pipeline, app/routes/_office.tsx) and an old screen (/planned/aerial, app/components/Shell.tsx).
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.setTimeout(120_000);

const client = clientFor("debug-session-switch");
const stamp = Date.now();
type Login = { email: string; password: string };
const owner: Login = { email: `ssw-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
const pm: Login = { email: `ssw-pm-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
const OWNER_NAME = "Switch Owner";
const PM_NAME = "Switch Manager";

test.beforeAll(async ({ baseURL }) => {
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Switch Roofing", "--email", owner.email, "--name", OWNER_NAME], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const invite = await api.post("/api/members", { data: { email: pm.email, name: PM_NAME, role: "project_manager" } });
  expect(invite.status()).toBe(201);
  expect((await anon.post("/api/auth/reset-password", { data: { token: (await invite.json()).setPasswordToken, newPassword: pm.password } })).ok()).toBe(true);
  await api.dispose();
  await anon.dispose();
});

const meName = (page: Page) => page.evaluate(async () => ((await (await fetch("/api/me", { cache: "no-store" })).json()) as { name: string }).name);

for (const path of ["/pipeline", "/planned/aerial"]) {
  test(`${path}: a tab left open as the Owner reloads as the Project manager when another tab signs in`, async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL, extraHTTPHeaders: client(path === "/planned/aerial" ? 4 : 3) });
    const a = await ctx.newPage();
    await a.route("https://tiles.openfreemap.org/**", (r) => r.abort());
    await a.goto("/sign-in");
    await a.getByLabel("Email").fill(owner.email);
    await a.getByLabel("Password", { exact: true }).fill(owner.password);
    await a.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(a).not.toHaveURL(/sign-in/);
    await a.goto(path);
    await expect(a.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
    // The old shell's account button names the viewer's role; the Owner's label must be gone once the page reloads as the Project manager.
    if (path === "/planned/aerial") await expect(a.getByLabel("Account, Owner/Admin")).toBeVisible();
    // The new office header's profile button names the viewer; it is the page's own render, not the cookie.
    if (path === "/pipeline") await expect(a.getByRole("button", { name: new RegExp(`^${OWNER_NAME},.*profile menu`) })).toBeVisible();
    expect(await meName(a)).toBe(OWNER_NAME);

    // Tab B, same cookie jar: the Project manager signs in.
    const b = await ctx.newPage();
    await b.goto("/sign-in");
    const signIn = await b.request.post("/api/auth/sign-in/email", { data: pm, headers: { origin: new URL(b.url()).origin } });
    expect(signIn.ok(), await signIn.text()).toBe(true);

    // Tab A regains focus; it should reload.
    const reloaded = a.waitForEvent("load", { timeout: 15_000 });
    await a.bringToFront();
    await a.evaluate(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await reloaded;
    await expect.poll(() => meName(a)).toBe(PM_NAME);
    if (path === "/pipeline") {
      await expect(a.getByRole("button", { name: new RegExp(`^${PM_NAME},.*profile menu`) })).toBeVisible();
      await expect(a.getByRole("button", { name: new RegExp(`^${OWNER_NAME},`) })).toHaveCount(0);
    }
    if (path === "/planned/aerial") {
      await expect(a.getByLabel("Account, Owner/Admin")).toHaveCount(0);
      await expect(a.getByLabel(/^Account, /)).toBeVisible();
    }
    await ctx.close();
  });
}
