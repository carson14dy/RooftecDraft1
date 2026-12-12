import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type Browser } from "@playwright/test";

// A43b: the Pricebook screen on the live app. The Owner sets a custom rate and restores the default; a supplier price restored reads "unknown" (never $0.00, with its confirmation);
// Sales sees no cost. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.setTimeout(120_000);

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.43.${n}.${RUN}` });
const stamp = Date.now();
type Login = { email: string; password: string };
const owner: Login = { email: `a43-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
const sales: Login = { email: `a43-sales-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };

test.beforeAll(async ({ baseURL }) => {
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A43 Roofing", "--email", owner.email, "--name", "A43 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const invite = await api.post("/api/members", { data: { email: `a43-sales-${stamp}@rooftec.test`, name: "A43 Gabe", role: "estimator" } });
  expect(invite.status()).toBe(201);
  expect((await anon.post("/api/auth/reset-password", { data: { token: (await invite.json()).setPasswordToken, newPassword: sales.password } })).ok()).toBe(true);
  // One product with a price: the supplier price the test restores.
  const made = await api.post("/api/pricebook/products", { data: { key: randomUUID(), recipeLine: "starter", packageUnit: "bundle", name: "E2E starter strip" } });
  expect(made.status(), await made.text()).toBe(201);
  const id = ((await made.json()) as { id: string }).id;
  expect((await api.post(`/api/pricebook/products/${id}/prices`, { data: { key: randomUUID(), price: "43.91", source: "receipt" } })).status()).toBe(201);
  await api.dispose();
  await anon.dispose();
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
  await page.setViewportSize({ width: 1440, height: 900 });
  return { ctx, page };
}

test("the Owner sets a custom rate and restores the default; a restored supplier price reads unknown, never $0.00", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const main = page.locator("main");

  // Rates: set PRC-1 to a custom price; its row says Custom and the default; Restore the default puts it back.
  await page.goto("/pricebook#tab=rates");
  await expect(main.getByRole("heading", { name: "Rates", exact: true })).toBeVisible();
  const change = main.getByRole("button", { name: /^Change .*, PRC-1$/ });
  await change.click();
  const dlg = page.getByRole("dialog", { name: /^Change a rate/ });
  await expect(dlg).toBeVisible();
  await dlg.locator("#pg-f-value").fill("391.50");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  const row = main.locator("tr").filter({ hasText: "PRC-1" });
  await expect(row).toContainText("$391.50 per square");
  await expect(row).toContainText("Custom");
  await expect(row.getByRole("button", { name: /^Restore the default for / })).toBeVisible();
  await row.getByRole("button", { name: /^Restore the default for / }).click();
  await expect(row.getByRole("button", { name: /^Restore the default for / })).toHaveCount(0);
  await expect(row).not.toContainText("$391.50");

  // Products: the starter strip has its price; the history sheet's "Restore the default" asks first, then the row reads unknown.
  await page.goto("/pricebook");
  const prow = main.locator("tr").filter({ hasText: "E2E starter strip" });
  await expect(prow).toContainText("$43.91 per bundle");
  await prow.getByRole("button", { name: /^Price history, Starter/ }).click();
  const hist = page.getByRole("dialog", { name: /^Price history/ });
  await expect(hist).toBeVisible();
  await hist.getByRole("button", { name: "Restore the default", exact: true }).click();
  const ask = page.getByRole("dialog", { name: /^Restore the default/ });
  await expect(ask).toContainText("never $0.00");
  await ask.getByRole("button", { name: "Restore the default", exact: true }).click();
  await expect(ask).toHaveCount(0);
  await hist.getByRole("button", { name: "Close", exact: true }).click();
  await expect(prow).toContainText("unknown: price not entered");
  await expect(prow).toContainText("No price: unknown");
  await expect(main).not.toContainText("$0.00");
  await ctx.close();
});

test("the Owner adds a product, enters a price, flags it stale and re-enters; a wrong unit is refused", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 5);
  const main = page.locator("main");
  await page.goto("/pricebook");
  await expect(main.getByRole("heading", { name: "Products and prices" })).toBeVisible();
  // Add product: the unit follows the recipe line; a different unit is refused with the reason, then the right one saves.
  await main.getByRole("button", { name: "+ Add product" }).click();
  const add = page.getByRole("dialog", { name: "Add product" });
  await add.getByRole("button", { name: "Underlayment", exact: true }).click();
  await add.locator("#pg-f-name").fill("Synthetic underlayment (test)");
  await add.locator("#pg-f-unit").fill("bundle");
  await add.getByRole("button", { name: "Save", exact: true }).click();
  await expect(add).toContainText("Underlayment is sold by the roll.");
  await add.locator("#pg-f-unit").fill("roll");
  await add.locator("#pg-f-cov").fill("1000");
  await add.locator("#pg-f-covFrom").fill("synthetic test label");
  await add.getByRole("button", { name: "Save", exact: true }).click();
  await expect(add).toHaveCount(0);
  const row = main.locator("tr").filter({ hasText: "Synthetic underlayment (test)" });
  await expect(row).toContainText("No price: unknown");
  await expect(row).toContainText("unknown: price not entered");
  // Enter a price: MAT-7 is unset, so a fresh price is never called current.
  const enter = async (label: RegExp) => {
    await row.getByRole("button", { name: label }).click();
    const dlg = page.getByRole("dialog", { name: /^(Enter price|Re-enter price now)/ });
    await dlg.locator("#pg-f-price").fill("99.00");
    await dlg.getByRole("button", { name: "Receipt", exact: true }).click();
    await dlg.getByRole("button", { name: "Save", exact: true }).click();
    await expect(dlg).toHaveCount(0);
  };
  await enter(/^Enter price/);
  await expect(row).toContainText("$99.00 per roll");
  await expect(row).toContainText("Freshness unknown (MAT-7)");
  // Mark stale, with a reason; a newer price clears it.
  await row.getByRole("button", { name: /^Price history, Underlayment/ }).click();
  const hist = page.getByRole("dialog", { name: /^Price history/ });
  await hist.getByRole("button", { name: "Mark stale…" }).click();
  const ask = page.getByRole("dialog", { name: /^Mark stale/ });
  await ask.getByRole("button", { name: "Mark stale", exact: true }).click();
  await expect(ask).toContainText("Enter the reason.");
  await ask.locator("#pg-ask-text").fill("synthetic check of the stale flag");
  await ask.getByRole("button", { name: "Mark stale", exact: true }).click();
  await expect(ask).toHaveCount(0);
  await expect(hist).toContainText("Marked stale: synthetic check of the stale flag");
  await hist.getByRole("button", { name: "Close", exact: true }).click();
  await expect(row).toContainText("Stale");
  await enter(/^Re-enter price now/);
  await expect(row).toContainText("Freshness unknown (MAT-7)");
  // Edit the product: the name changes, the unit and coverage stay fixed once a price exists.
  await row.getByRole("button", { name: /^Price history, Underlayment/ }).click();
  await page.getByRole("dialog", { name: /^Price history/ }).getByRole("button", { name: "Edit product…" }).click();
  const edit = page.getByRole("dialog", { name: /^Edit product/ });
  await expect(edit).toContainText("Coverage and unit are fixed once a price exists");
  await edit.locator("#pg-f-name").fill("Synthetic underlayment (edited)");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(edit).toHaveCount(0);
  await expect(main.locator("tr").filter({ hasText: "Synthetic underlayment (edited)" })).toContainText("$99.00 per roll");
  await ctx.close();
});

test("Sales sees no cost on the Pricebook", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, sales, 4);
  const main = page.locator("main");
  await page.goto("/pricebook");
  await expect(main.getByRole("heading", { name: "Products and prices" })).toBeVisible();
  await expect(main).toContainText("E2E starter strip");
  await expect(main).toContainText("Prices are internal costs: you see each product’s state, not its price.");
  await expect(main.getByRole("columnheader", { name: "Last good price" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /^Enter price/ })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /Import prices|Add product/ })).toHaveCount(0);
  await expect(main).not.toContainText(/\$\d/);
  await page.goto("/pricebook#tab=rates");
  await expect(main.getByRole("heading", { name: "Rates", exact: true })).toBeVisible();
  await expect(main).not.toContainText(/\$\d/);
  await ctx.close();
});
