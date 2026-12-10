import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type APIRequestContext, type Browser } from "@playwright/test";

// A50b B3a: where the live Settings page lagged the design now that the engines exist. A Provisional line shows its recorded value and says
// Provisional, not Set. (The Booking contact on Company is main's, from A22's calendar screen: tests/e2e/a22-calendar.spec.ts.)
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.51.${n}.${RUN}` });
test.setTimeout(120_000);

async function signedIn(browser: Browser, baseURL: string, owner: APIRequestContext | null, role: "owner" | "estimator", n: number) {
  const stamp = `${Date.now()}-${n}`;
  const login = { email: `a50b-${role}-${stamp}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  let token: string;
  if (role === "owner") {
    const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A50b Office", "--email", login.email, "--name", "A50b Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
    token = out.trim().split("\n").at(-1)!;
  } else {
    const made = await owner!.post("/api/members", { data: { email: login.email, name: `A50b ${role}`, role } });
    expect(made.ok(), await made.text()).toBe(true);
    token = (await made.json()).setPasswordToken;
  }
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(n) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL, ...client(n) } })).ok()).toBe(true);
  return { context, page: await context.newPage() };
}

test("a Provisional line shows its value and says Provisional, not Set", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const { context, page } = await signedIn(browser, base, null, "owner", 1);
  const main = page.locator("main");

  // Rates: CLK-3 is Provisional on the signed list. Its recorded words show as its value (no chip), and its status says Provisional, not Set.
  await page.goto("/settings/rates");
  const clk3 = main.locator('tr[data-set="CLK3"]');
  await expect(clk3).toContainText("72 elapsed hours");
  await expect(clk3.getByRole("cell", { name: "Provisional", exact: true })).toBeVisible();
  await expect(clk3.getByRole("button", { name: /^provisional ·/ })).toHaveCount(0);

  await context.close();
});
