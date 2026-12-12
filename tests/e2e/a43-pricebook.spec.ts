import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type Browser } from "@playwright/test";

// A43b: the Pricebook screen on the live app. The Owner sets a custom rate and restores the default; a supplier price restored reads "unknown" (never $0.00, with its confirmation);
// an import preview saves nothing and Confirm saves; Sales sees no cost. Synthetic data only. Needs DATABASE_URL.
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
  // One product the price import changes: its price is from before the import file's day.
  const boot = await api.post("/api/pricebook/products", { data: { key: randomUUID(), recipeLine: "pipe_boots", packageUnit: "each", name: "E2E pipe boot" } });
  expect(boot.status(), await boot.text()).toBe(201);
  const bootId = ((await boot.json()) as { id: string }).id;
  expect((await api.post(`/api/pricebook/products/${bootId}/prices`, { data: { key: randomUUID(), price: "5.00", source: "receipt", observedAt: "2026-11-20T00:00:00Z" } })).status()).toBe(201);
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

// A synthetic price file: one price that changes, a pitch step (refused: an import never moves it) and a row for a line with no product.
const FILE = [
  "line,supplier,product,unit,price,price_basis,coverage,observed_on,source,source_product_id",
  "pipe_boots,West store,E2E pipe boot,each,5.75,shelf price before rebate and tax,,2026-12-01,,SYN-1",
  "LAB-2,West store,Pitch step,each,6.00,x,,2026-12-01,,",
  "vents,West store,E2E vent,each,,shelf price before rebate and tax,,,,SYN-3",
].join("\n");

test("the Owner previews a price file (nothing is saved), confirms it (the price is saved), and the same file is already imported", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 6);
  const main = page.locator("main");
  await page.goto("/pricebook");
  const prow = main.locator("tr").filter({ hasText: "E2E pipe boot" });
  await expect(prow).toContainText("$5.00 each");
  const choose = async () => {
    await main.getByRole("button", { name: "Import prices…" }).click();
    const dlg = page.getByRole("dialog", { name: "Import prices" });
    await expect(dlg).toContainText("No file chosen.");
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), dlg.getByRole("button", { name: "Choose a file…" }).click()]);
    await chooser.setFiles({ name: "synthetic-prices.csv", mimeType: "text/csv", buffer: Buffer.from(FILE) });
    await expect(dlg).toContainText("synthetic-prices.csv");
    await dlg.getByRole("button", { name: "Read the file" }).click();
    return dlg;
  };

  // The preview names what would change and what is refused, and saves nothing: closing the sheet leaves the price as it was.
  let dlg = await choose();
  await expect(dlg).toContainText("Matched and changed · 1");
  await expect(dlg).toContainText("E2E pipe boot · West store");
  await expect(dlg).toContainText("$5.00 → $5.75 each");
  await expect(dlg).toContainText("Could not be read · 2");
  await expect(dlg).toContainText("never changed by an import");
  await expect(dlg).not.toContainText("$0.00");
  await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  await expect(prow).toContainText("$5.00 each");
  await page.reload();
  await expect(main.locator("tr").filter({ hasText: "E2E pipe boot" })).toContainText("$5.00 each");

  // Confirm saves it once, closes the sheet and the Products tab reads the new price.
  dlg = await choose();
  await dlg.getByRole("button", { name: "Import 1 prices", exact: true }).dblclick();
  await expect(dlg).toHaveCount(0);
  await expect(main.locator("tr").filter({ hasText: "E2E pipe boot" })).toContainText("$5.75 each");
  await expect(main.locator("tr").filter({ hasText: "E2E pipe boot" })).not.toContainText("$5.00");

  // The same file again: already imported, and there is nothing to confirm.
  dlg = await choose();
  await expect(dlg).toContainText("already imported");
  await expect(dlg.getByRole("button", { name: "Nothing to import", exact: true })).toBeDisabled();
  await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
  const hist = await ctx.request.get("/api/pricebook");
  const imports = JSON.stringify(await hist.json()).match(/synthetic-prices\.csv/g) ?? [];
  expect(imports.length).toBe(1);
  await ctx.close();
});

test("the Owner sets the emergency tarp's standing price and sees it; the Recipe tab lists the recipe", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 7);
  const main = page.locator("main");
  await page.goto("/pricebook#tab=recipe");
  await expect(main.getByRole("heading", { name: "Recipe", exact: true })).toBeVisible();
  const recipe = main.locator("table").filter({ hasText: "Recipe line" });
  await expect(recipe.locator("tbody tr")).toHaveCount(9);
  await expect(recipe.locator("tr").filter({ hasText: "Starter" })).toContainText("E2E starter strip");
  await expect(recipe).not.toContainText("$0.00");

  await page.goto("/pricebook#tab=hidden");
  await expect(main.getByRole("heading", { name: "Hidden conditions and standing prices" })).toBeVisible();
  await main.getByRole("button", { name: "Set the standing price…" }).click();
  const dlg = page.getByRole("dialog", { name: /^Set the standing price/ });
  await expect(dlg).toBeVisible();
  // Nothing typed: refused with the reason, nothing posted.
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dlg).toContainText("Enter the amount in dollars, like 450.00.");
  await expect(dlg).toContainText("Say what the price covers.");
  await dlg.locator("#pg-f-amount").fill("450.00");
  await dlg.locator("#pg-f-covers").fill("Up to 400 sq ft, synthetic");
  await dlg.getByRole("button", { name: "Save", exact: true }).dblclick();
  await expect(dlg).toHaveCount(0);
  await expect(main).toContainText("$450.00");
  await expect(main).toContainText("Covers: Up to 400 sq ft, synthetic");
  await expect(main.getByRole("button", { name: "Change the standing price…" })).toBeVisible();
  // One press, one row.
  const got = await ctx.request.get("/api/pricebook/standing-prices");
  expect(got.status()).toBe(200);
  expect(((await got.json()) as { history: unknown[] }).history.length).toBe(1);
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
  // The standing price is the Owner's: Sales is told so, sees no way to set one, and the route refuses.
  await page.goto("/pricebook#tab=hidden");
  await expect(main.getByRole("heading", { name: "Hidden conditions and standing prices" })).toBeVisible();
  await expect(main).toContainText("Owner only.");
  await expect(main.getByRole("button", { name: /standing price/ })).toHaveCount(0);
  await expect(main).not.toContainText(/\$\d/);
  expect((await ctx.request.get("/api/pricebook/standing-prices")).status()).toBe(403);
  await ctx.close();
});

test("a fragment that is not valid percent-encoding does not break the page; a press after a refusal is a new request with its own key", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 6);
  const main = page.locator("main");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/pricebook#tab=%");
  await expect(main.getByRole("heading", { name: "Products and prices" })).toBeVisible();
  await page.evaluate(() => {
    window.location.hash = "#tab=%E0%A4%A";
  });
  await page.evaluate(() => {
    window.location.hash = "#tab=rates";
  });
  await expect(main.getByRole("heading", { name: "Rates", exact: true })).toBeVisible();
  expect(errors).toEqual([]);

  // The first press of Save is refused by the server (a 4xx answer); the second press is its own request: another key, and it is saved.
  const keys: string[] = [];
  await page.route("**/api/rates/PRC-2", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    keys.push((route.request().postDataJSON() as { key: string }).key);
    if (keys.length === 1) return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "refused", message: "Synthetic refusal." }) });
    return route.continue();
  });
  await main.getByRole("button", { name: /^Change .*, PRC-2$/ }).click();
  const dlg = page.getByRole("dialog", { name: /^Change a rate/ });
  await dlg.locator("#pg-f-value").fill("401.25");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dlg).toContainText("Synthetic refusal.");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dlg).toHaveCount(0);
  expect(keys).toHaveLength(2);
  expect(keys[0]).not.toBe(keys[1]);
  const row = main.locator("tr").filter({ hasText: "PRC-2" });
  await expect(row).toContainText("$401.25 per square");
  await row.getByRole("button", { name: /^Restore the default for / }).click();
  await expect(row.getByRole("button", { name: /^Restore the default for / })).toHaveCount(0);

  // A lost connection (status 0) and a gateway error (5xx, which may follow a commit) keep the key: the same press again is the same request.
  const kept: string[] = [];
  await page.unroute("**/api/rates/PRC-2");
  await page.route("**/api/rates/PRC-2", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    kept.push((route.request().postDataJSON() as { key: string }).key);
    if (kept.length === 1) return route.abort("failed");
    if (kept.length === 2) return route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: "bad_gateway", message: "Synthetic gateway error." }) });
    return route.continue();
  });
  await main.getByRole("button", { name: /^Change .*, PRC-2$/ }).click();
  const dlg2 = page.getByRole("dialog", { name: /^Change a rate/ });
  await dlg2.locator("#pg-f-value").fill("402.50");
  await dlg2.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dlg2).toContainText("no connection");
  await dlg2.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dlg2).toContainText("Synthetic gateway error.");
  await dlg2.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dlg2).toHaveCount(0);
  expect(kept).toHaveLength(3);
  expect(new Set(kept).size).toBe(1);
  await expect(row).toContainText("$402.50 per square");

  // A lost reply on a keyed route: the price reaches the server (it is committed), its reply is dropped; pressing Save again repeats the request with the same key,
  // and the server answers as the first call did: one price event in the product's history and the saved message.
  await page.goto("/pricebook");
  const prow = main.locator("tr").filter({ hasText: "E2E pipe boot" });
  const sent: string[] = [];
  await page.route("**/api/pricebook/products/*/prices", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    sent.push((route.request().postDataJSON() as { key: string }).key);
    if (sent.length === 1) {
      await route.fetch();
      return route.abort("failed");
    }
    return route.continue();
  });
  await prow.getByRole("button", { name: /^(Enter price|Re-enter price now)/ }).click();
  const pdlg = page.getByRole("dialog", { name: /^(Enter price|Re-enter price now)/ });
  await pdlg.locator("#pg-f-price").fill("77.77");
  await pdlg.getByRole("button", { name: "Receipt", exact: true }).click();
  await pdlg.getByRole("button", { name: "Save", exact: true }).click();
  await expect(pdlg).toContainText("no connection");
  await pdlg.getByRole("button", { name: "Save", exact: true }).click();
  await expect(pdlg).toHaveCount(0);
  expect(sent).toHaveLength(2);
  expect(sent[0]).toBe(sent[1]);
  await expect(prow).toContainText("$77.77");
  const book = await ctx.request.get("/api/pricebook");
  const products = ((await book.json()) as { lines: Array<{ products: Array<{ name: string; history: Array<{ price: string | null }> }> }> }).lines.flatMap((l) => l.products);
  expect(products.find((p) => p.name === "E2E pipe boot")!.history.filter((e) => e.price === "77.77")).toHaveLength(1);
  await ctx.close();
});
