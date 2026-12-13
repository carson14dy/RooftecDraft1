import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type APIRequestContext, type Browser } from "@playwright/test";

// A43b T2: the Pricebook's Suppliers tab on the live app. The Owner adds a supplier through the P-75 sheet, edits it, a stale edit shows the alert, a double press makes one row,
// and no control answers "not built yet". Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.setTimeout(120_000);

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.44.${n}.${RUN}` });
const stamp = Date.now();
type Login = { email: string; password: string };
const owner: Login = { email: `a43b-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
let api: APIRequestContext;

test.beforeAll(async ({ baseURL }) => {
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A43b Roofing", "--email", owner.email, "--name", "A43b Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
});
test.afterAll(async () => {
  await api?.dispose();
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
const suppliers = async () => ((await (await api.get("/api/suppliers")).json()) as { suppliers: Array<{ id: string; name: string; kind: string; phone: string | null; note: string | null; revision: number }> }).suppliers;

test("the Owner adds a supplier, edits it, meets a stale edit, double-presses Save once, and sees no 'not built yet'", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  const main = page.locator("main");
  await page.goto("/pricebook#tab=suppliers");
  await expect(main.getByRole("heading", { name: "Suppliers", exact: true })).toBeVisible();
  await expect(page.getByText("not built yet")).toHaveCount(0);

  // Add: one press makes one row, and a double press of Save makes one row too.
  await main.getByRole("button", { name: "Add a supplier…" }).click();
  const add = page.getByRole("dialog", { name: "Add a supplier" });
  await expect(add).toBeVisible();
  await add.locator("#kit-f-sname").fill("Synthetic yard one");
  await add.getByRole("button", { name: "Local supplier", exact: true }).click();
  await add.locator("#kit-f-phone").fill("605-555-0100");
  await add.locator("#kit-f-note").fill("Synthetic note");
  await add.getByRole("button", { name: "Save", exact: true }).dblclick();
  await expect(add).toHaveCount(0);
  await expect(main.locator("li").filter({ hasText: "Synthetic yard one" })).toContainText("Local supplier");
  await expect(main.locator("li").filter({ hasText: "Synthetic yard one" })).toContainText("605-555-0100 · Synthetic note");
  expect((await suppliers()).filter((s) => s.name === "Synthetic yard one")).toHaveLength(1);

  // A name another supplier has is refused (Project Materials' rule), and nothing is saved.
  await main.getByRole("button", { name: "Add a supplier…" }).click();
  const dup = page.getByRole("dialog", { name: "Add a supplier" });
  await dup.locator("#kit-f-sname").fill("synthetic YARD one");
  await dup.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dup).toContainText("A supplier with this name exists.");
  await dup.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dup).toHaveCount(0);
  expect((await suppliers()).filter((s) => /synthetic yard one/i.test(s.name))).toHaveLength(1);

  // Edit: the sheet is filled with what the row says, and Save changes it.
  await main.getByRole("button", { name: "Edit Synthetic yard one" }).click();
  const edit = page.getByRole("dialog", { name: "Edit supplier" });
  await expect(edit.locator("#kit-f-sname")).toHaveValue("Synthetic yard one");
  await expect(edit.locator("#kit-f-phone")).toHaveValue("605-555-0100");
  await expect(edit.locator("#kit-f-note")).toHaveValue("Synthetic note");
  await expect(edit.getByRole("button", { name: "Local supplier", exact: true })).toHaveAttribute("aria-pressed", "true");
  await edit.locator("#kit-f-note").fill("Synthetic note, edited");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(edit).toHaveCount(0);
  await expect(main.locator("li").filter({ hasText: "Synthetic yard one" })).toContainText("Synthetic note, edited");
  const saved = (await suppliers()).find((s) => s.name === "Synthetic yard one")!;
  expect(saved.note).toBe("Synthetic note, edited");

  // A stale edit: someone else saves it first (a second PATCH through the API), then this sheet saves its older text. The alert says so; nothing is overwritten.
  await main.getByRole("button", { name: "Edit Synthetic yard one" }).click();
  const stale = page.getByRole("dialog", { name: "Edit supplier" });
  await stale.locator("#kit-f-note").fill("My older text");
  const other = await api.patch(`/api/suppliers/${saved.id}`, { data: { revision: saved.revision, note: "Changed by someone else" } });
  expect(other.status()).toBe(200);
  await stale.getByRole("button", { name: "Save", exact: true }).click();
  const alert = page.getByRole("alert").filter({ hasText: "This changed since you opened it." });
  await expect(alert).toBeVisible();
  expect((await suppliers()).find((s) => s.id === saved.id)!.note).toBe("Changed by someone else");
  // Reload latest brings in the other person's text.
  await page.getByRole("button", { name: "Reload latest", exact: true }).click();
  await expect(alert).toHaveCount(0);
  await expect(stale.locator("#kit-f-note")).toHaveValue("Changed by someone else");
  await stale.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(stale).toHaveCount(0);
  await expect(page.getByText("not built yet")).toHaveCount(0);
  await ctx.close();
});
