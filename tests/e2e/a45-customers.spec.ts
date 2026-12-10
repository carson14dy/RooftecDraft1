import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type APIRequestContext } from "@playwright/test";

// A45: Customers and the customer panel, on the live app. The Owner opens /team/customers, finds a customer made through the API, opens the
// panel (the job links to /projects/<id>), records a text stop, sees it and clears it; merges two customers and presses Undo; a header search
// result opens the panel; /team lands on /team/customers; a Spanish member's hidden parts stay hidden; Sales see only their own jobs' customers.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.45.${n}.${RUN}` });

test.setTimeout(150_000);

async function makeJob(api: APIRequestContext, name: string, address: string): Promise<string> {
  const made = await api.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Inspect",
      nextActionDue: "2026-12-20",
      contact: { name },
      property: { addressLine: address, city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
    },
  });
  expect(made.ok(), `project ${made.status()}`).toBe(true);
  return ((await made.json()) as { project: { id: string } }).project.id;
}

test("the Owner finds a customer, stops contact, merges and undoes; Sales see their own", async ({ browser, context, page, baseURL }) => {
  const stamp = Date.now();
  const login = { email: `a45-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A45 Office", "--email", login.email, "--name", "A45 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL: baseURL!, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);

  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL! } })).ok()).toBe(true);
  const ada = `Ada Quill ${stamp}`;
  const bram = `Bram Quill ${stamp}`;
  const adaJob = await makeJob(context.request, ada, "45 Customer Test Ave");
  await makeJob(context.request, bram, "46 Customer Test Ave");
  const main = page.locator("main");

  // /team lands on Customers; the list names both customers.
  await page.goto("/team");
  await expect(page).toHaveURL(/\/team\/customers$/);
  await expect(page).toHaveTitle("Customers · Rooftec");
  const rowOf = (name: string) => main.locator(".th-row", { hasText: name });
  await expect(rowOf(ada)).toBeVisible();
  await expect(rowOf(bram)).toBeVisible();
  await expect(main.getByText("No conversations yet.")).toBeHidden();

  // The row opens the panel over the page: the name, the job linked to /projects/<id>.
  await rowOf(ada).click();
  await expect(page).toHaveURL(new RegExp(`/team/customers\\?customer=`));
  const panel = main.locator(".cp-thread");
  await expect(panel.getByRole("heading", { name: ada })).toBeVisible();
  // /team?customer=<id> keeps its query on the way to Customers.
  const adaId = new URL(page.url()).searchParams.get("customer")!;
  await page.goto(`/team?customer=${adaId}`);
  await expect(page).toHaveURL(new RegExp(`/team/customers\\?customer=${adaId}$`));
  await expect(panel.getByRole("heading", { name: ada })).toBeVisible();
  await expect(panel).toContainText("Customer · 1 job");
  await expect(panel.locator("a.th-job")).toHaveAttribute("href", `/projects/${adaJob}`);
  // What has no live meaning is not drawn: no composer, no call buttons, no message log.
  await expect(panel.locator(".th-comp")).toBeHidden();
  await expect(panel.locator(".th-icons .th-ib:visible")).toHaveCount(1); // only Show details stays; the call and video buttons are not drawn

  // A text stop: recorded, shown beside the consent on file (nothing asked yet: unknown, never "no"), then cleared.
  const dnc = page.locator(".cp-dncb");
  await expect(dnc).toHaveText("Do not contact");
  await dnc.click();
  await expect(dnc).toHaveText("Do not contact is on");
  const prefs = page.locator(".cp-prefs");
  await expect(prefs.locator("li", { hasText: "May text" })).toContainText("Stopped");
  await expect(prefs.locator("li", { hasText: "May text" })).toContainText("Stop recorded");
  await dnc.click();
  await expect(dnc).toHaveText("Do not contact");
  await expect(prefs.locator("li", { hasText: "May text" })).not.toContainText("Stopped");

  // The close link goes back to the list.
  await page.getByRole("link", { name: "Close the customer panel" }).click();
  await expect(page).toHaveURL(/\/team\/customers$/);

  // Merge: Bram into Ada through the picker; the toast names both and Undo brings Bram back.
  await rowOf(ada).click();
  await expect(panel.getByRole("heading", { name: ada })).toBeVisible();
  await page.getByRole("button", { name: /Merge with another customer/ }).click();
  const pick = page.locator('[data-sh-pop="CP-PICK"]');
  await pick.getByRole("checkbox", { name: new RegExp(bram) }).click();
  await pick.getByRole("button", { name: "Attach" }).click();
  await expect(page.locator(".sh-toasts")).toContainText(`${bram} merged into ${ada}.`);
  await expect(page.locator(".cd-note")).toContainText("1 other contact record is merged into this customer.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator(".cd-note")).toBeHidden();
  await page.getByRole("button", { name: "Switch customer", exact: false }).first().click();
  await expect(page.locator('[data-sh-pop="PG-SWITCH"]').getByRole("button", { name: new RegExp(bram) })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.goto("/team/customers");
  await expect(rowOf(bram)).toBeVisible();
  await expect(rowOf(ada)).toBeVisible();

  // The header search's customers group opens the panel.
  await page.locator("#sv-search-in").fill(`Bram Quill ${stamp}`);
  const hit = page.locator("#sh-sr").getByRole("option", { name: new RegExp(bram) });
  await expect(hit).toBeVisible();
  await hit.click();
  await expect(page).toHaveURL(/\/team\/customers\?customer=/);
  await expect(page.locator(".cp-thread").getByRole("heading", { name: bram })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  // Pinned design lines never reach the page.
  const text = await page.evaluate(() => document.documentElement.textContent ?? "");
  for (const s of ["As of 10:12 am", "Allen"]) expect(text).not.toContain(s);

  // In Español the word walk rewrites every label: what is left undrawn is found by place, so it stays undrawn.
  expect((await context.request.put("/api/me/language", { data: { language: "es" }, headers: { origin: baseURL! } })).ok()).toBe(true);
  await page.goto("/team/customers");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(rowOf(ada)).toBeVisible();
  await expect(main.locator(".th-head > .th-acts > .th-bi:visible")).toHaveCount(0);
  await expect(main.locator(".th-tabsw > .th-hint")).toBeHidden();
  await expect(main.locator(".cp-thread .th-comp")).toBeHidden();
  await expect(main.locator(".cp-thread .th-icons .th-ib:visible")).toHaveCount(1);
  await expect(main.locator(".cp-dncb")).toHaveText("No contactar");
  // A word the code made reads in Español (no phone on file), and a name or address typed in English is left as typed.
  await expect(main.locator(".cp-det .th-dl dd").first()).toHaveText("no registrado");
  await expect(main.locator(".cp-det .th-dl dd", { hasText: "Customer Test Ave" }).first()).toContainText("Customer Test Ave");
  // A name typed in English is left as typed.
  await expect(main.locator(".th-tth").first()).toContainText(/Quill/);
  expect((await context.request.put("/api/me/language", { data: { language: "en" }, headers: { origin: baseURL! } })).ok()).toBe(true);

  // Sales (an estimator) see only the customers on their own jobs.
  const ownerApi = await apiRequest.newContext({ baseURL: baseURL!, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: login })).ok()).toBe(true);
  const sales = { email: `a45-sales-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-est` };
  const invite = await ownerApi.post("/api/members", { data: { email: sales.email, name: "A45 Sales", role: "estimator" } });
  expect(invite.status()).toBe(201);
  expect((await anon.post("/api/auth/reset-password", { data: { token: (await invite.json()).setPasswordToken, newPassword: sales.password } })).ok()).toBe(true);
  const ctx = await browser.newContext({ baseURL: baseURL!, viewport: { width: 1440, height: 900 }, extraHTTPHeaders: client(3) });
  expect((await ctx.request.post("/api/auth/sign-in/email", { data: sales, headers: { origin: baseURL! } })).ok()).toBe(true);
  const own = `Cass Quill ${stamp}`;
  await makeJob(ctx.request, own, "47 Customer Test Ave");
  const sp = await ctx.newPage();
  await sp.goto("/team/customers");
  const srow = (n: string) => sp.locator("main .th-row", { hasText: n });
  await expect(srow(own)).toBeVisible();
  await expect(srow(ada)).toHaveCount(0);
  await expect(srow(bram)).toHaveCount(0);
  // Sales may record a stop but not merge or clear.
  await srow(own).click();
  await expect(sp.locator(".cp-thread").getByRole("heading", { name: own })).toBeVisible();
  await expect(sp.getByRole("button", { name: /Merge with another customer/ })).toBeHidden();
  await ctx.close();
  await ownerApi.dispose();
  await anon.dispose();
});
