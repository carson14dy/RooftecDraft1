import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// Debug lane 2026-12-12: the 404 page in Español, for an address no screen has and for a tool the build does not draw; a signed-out
// visitor reads English. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("debug-error-words");

test("the 404 page reads in the member's language", async ({ browser, baseURL }) => {
  const login = { email: `err-words-${Date.now()}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Error Words Roofing", "--email", login.email, "--name", "Words Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();

  const signedOut = await browser.newContext({ baseURL, extraHTTPHeaders: client(3) });
  const visitor = await signedOut.newPage();
  expect((await visitor.goto("/nope"))?.status()).toBe(404);
  await expect(visitor.locator("h1")).toHaveText("404 Not found");
  await visitor.waitForTimeout(500);
  await expect(visitor.locator("h1")).toHaveText("404 Not found");
  // 2026-12-14: a sentence and a way home, on the new base styles (not the old ones).
  await expect(visitor.getByText("There is no page at this address.")).toBeVisible();
  await expect(visitor.getByRole("link", { name: "Back to the Dashboard" })).toHaveAttribute("href", "/");
  await signedOut.close();

  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(2), viewport: { width: 1440, height: 900 } });
  expect((await ctx.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL! } })).ok()).toBe(true);
  expect((await ctx.request.put("/api/me/language", { data: { language: "es" }, headers: { origin: baseURL! } })).ok()).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  for (const path of ["/nope", "/tools/zzz"]) {
    expect((await page.goto(path))?.status(), path).toBe(404);
    await expect(page.locator("h1").filter({ hasText: "404" }), path).toHaveText("404 No encontrado");
  }
  await ctx.close();
});
