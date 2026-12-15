import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// owner9: five wrong passwords for one email pause sign-in (LCK-1), and the sign-in page says so in plain words. The Owner sees the locks
// on /account/sign-in-locks and clears them. The email below has no account, so no shared account is locked, and each try comes from its
// own address in this spec's block, so Better Auth's three-tries-in-ten-seconds limit never answers instead. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("owner9-sign-in-lockout");
const LOCKED = "Too many tries. Sign-in is paused for a few minutes. Try again later.";
test.setTimeout(120_000);

test("five wrong tries lock sign-in; the Owner sees the lock and clears it", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const stamp = `${Date.now()}`;
  const nobody = `owner9-nobody-${stamp}` + "@" + "rooftec.test";

  // Four wrong tries by the API: a plain wrong answer each time, 401, and no lock yet.
  const api = await apiRequest.newContext({ baseURL: base });
  for (let i = 1; i <= 4; i++) {
    const r = await api.post("/api/auth/sign-in/email", { data: { email: nobody, password: "wrong-password-1" }, headers: { origin: base, ...client(i) } }); // secret-scan: allow (synthetic wrong password)
    expect(r.status(), `try ${i}`).toBe(401);
  }
  // The fifth is made through the browser, under its own address: the page shows the lock sentence.
  const anon = await browser.newContext({ baseURL: base, extraHTTPHeaders: client(5) });
  const page = await anon.newPage();
  await page.goto("/sign-in");
  await page.getByRole("textbox", { name: /email/i }).fill(nobody);
  await page.locator('input[type="password"]').first().fill("wrong-password-1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText("That email and password do not match a member.")).toBeVisible();
  // The locked answer itself, from another address: 429 SIGN_IN_LOCKED with a wait in seconds, same for an unknown email.
  const sixth = await api.post("/api/auth/sign-in/email", { data: { email: nobody, password: "wrong-password-1" }, headers: { origin: base, ...client(6) } }); // secret-scan: allow (synthetic wrong password)
  expect(sixth.status()).toBe(429);
  const body = await sixth.json();
  expect(body).toMatchObject({ code: "SIGN_IN_LOCKED", message: LOCKED });
  expect(body.retryAfterSeconds).toBeGreaterThan(0);
  expect(sixth.headers()["retry-after"]).toBeTruthy();
  // And the page, on the next press, says it in the same words.
  await page.waitForTimeout(6500);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByText(LOCKED)).toBeVisible();
  await anon.close();

  // The Owner: sign in, open the page, see the lock, clear it.
  const login = { email: `owner9-owner-${stamp}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Owner9 Office", "--email", login.email, "--name", "Owner9 Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
  const token = out.trim().split("\n").at(-1)!;
  expect((await api.post("/api/auth/reset-password", { data: { token, newPassword: login.password }, headers: { origin: base, ...client(7) } })).ok()).toBe(true);
  const context = await browser.newContext({ baseURL: base, viewport: { width: 1440, height: 900 } });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: base, ...client(8) } })).ok()).toBe(true);
  const owner = await context.newPage();
  await owner.goto("/settings");
  await expect(owner.getByTestId("settings-sign-in-locks")).toContainText("Sign-in locks");
  await owner.getByTestId("settings-sign-in-locks").getByRole("link").click();
  await expect(owner).toHaveURL(/\/account\/sign-in-locks$/);
  await expect(owner.getByTestId("locks-own")).toHaveText("Your own email is not locked.");
  await expect(owner.getByTestId("locks-others")).toHaveText(/^[1-9]\d* other emails? (is|are) locked now\.$/);
  await owner.getByRole("button", { name: "Clear sign-in locks" }).click();
  await expect(owner.getByTestId("locks-note")).toContainText(/^Cleared \d+ emails? and \d+ addresses?\./);
  // Cleared: the unknown email may try again, and gets a plain 401, not the lock.
  const again = await api.post("/api/auth/sign-in/email", { data: { email: nobody, password: "wrong-password-1" }, headers: { origin: base, ...client(9) } }); // secret-scan: allow (synthetic wrong password)
  expect(again.status()).toBe(401);
  await context.close();
  await api.dispose();
});
