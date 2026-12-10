import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";

// A50b: the shell's own language switch (the profile menu) changes the office frame at once, with no reload. The frame
// reads the viewer's language from the office layout's loader, so the switch must reach that loader again.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.98.${n}.${RUN}` });

test("the profile menu's language switch changes the frame without a reload, and back", async ({ browser, baseURL }) => {
  const stamp = Date.now();
  const login = { email: `a50b-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A50b Roofing", "--email", login.email, "--name", "A50b Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(2), viewport: { width: 1440, height: 900 } });
  expect((await ctx.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL! } })).ok()).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  await page.goto("/");
  const side = page.locator("nav#sv-side"); // found by id: its own label reads "Principal" in Español
  await expect(side.getByRole("link", { name: "Dashboard" })).toBeVisible();
  // A mark on the window: a reload or a new document would lose it.
  await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));

  const pick = async (name: "English" | "Español") => {
    await page.locator("#sv-pf-b").click();
    await page.getByRole("menuitemradio", { name }).click();
  };
  await pick("Español");
  await expect(side.getByRole("link", { name: "Panel" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await pick("English");
  await expect(side.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
  await ctx.close();
});
