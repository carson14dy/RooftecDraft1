import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// A29: a job at the lead step opens the Lead page (/projects/:id redirects to /lead); Text is offered only with the customer's consent; the General contractor
// reads the page with no action control; New lead (P-15) is create-or-open and warns of a duplicate while the address is typed; "Lead from" is changed by the
// Owner or an Admin with a reason, and Sales have no control for it. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

test.use({ actionTimeout: 8000 });

const client = clientFor("a29-lead");
const stamp = Date.now();
type Login = { email: string; password: string };
let owner: Login = { email: "", password: "" };
const gc: Login = { email: `a29-gc-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
const sales: Login = { email: `a29-sales-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
let consented = { id: "", address: "" };
let unconsented = { id: "", address: "" };
let sold = { id: "", address: "" }; // a lead Sales created: the one job that has a seller, so "Lead from" is drawn

test.beforeAll(async ({ baseURL }) => {
  owner = { email: `a29-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A29 Roofing", "--email", owner.email, "--name", "A29 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  for (const [who, name, login, role] of [["a29-gc", "A29 Jaran", gc, "general_contractor"], ["a29-sales", "A29 Gabe", sales, "estimator"]] as const) {
    const invite = await api.post("/api/members", { data: { email: `${who}-${stamp}@rooftec.test`, name, role } });
    expect(invite.status()).toBe(201);
    expect((await anon.post("/api/auth/reset-password", { data: { token: (await invite.json()).setPasswordToken, newPassword: login.password } })).ok()).toBe(true);
  }
  const make = async (i: number, contact: Record<string, unknown>, as = api) => {
    const address = `${900 + i} Lead Test Ave`;
    const res = await as.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Call the customer",
        nextActionDue: "2026-12-20",
        contact,
        property: { addressLine: address, city: "Sioux Falls", lat: 43.57 + i / 1000, lng: -96.72, locationSource: "manual_pin" },
      },
    });
    expect(res.ok(), `project ${res.status()}`).toBe(true);
    return { id: ((await res.json()) as { project: { id: string } }).project.id, address };
  };
  consented = await make(1, { name: "Ines Halvorsen", phone: "605-555-0141", consentCall: true, consentText: true });
  unconsented = await make(2, { name: "Pell Quarnberg", phone: "605-555-0142", consentCall: true });
  const seller = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(9) } });
  expect((await seller.post("/api/auth/sign-in/email", { data: sales })).ok()).toBe(true);
  sold = await make(3, { name: "Wren Ostrander" }, seller);
  await seller.dispose();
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
  return { ctx, page };
}

const projectCount = async (page: Page) => ((await (await page.request.get("/api/projects")).json()) as unknown[]).length;

/** Opens New lead (P-15) from the New menu or its key, and fills what Create needs except the address. */
async function openSheet(page: Page) {
  const access = page.waitForResponse((r) => r.url().includes("/api/me/access"));
  await page.goto("/pipeline");
  await access;
  await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
  await page.waitForTimeout(300); // the layout draws the answer
  await page.keyboard.press("n");
  const dialog = page.getByRole("dialog", { name: "New lead" });
  await expect(dialog).toBeVisible();
  return dialog;
}
async function pickAddress(dialog: ReturnType<Page["locator"]>, address: string) {
  await dialog.locator("#kit-f-addr").fill(address);
  await dialog.getByRole("list", { name: "Address matches" }).getByRole("button").last().click();
}

test("a lead-step job opens the Lead page, and Text is offered only with the customer's consent", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 3);
  try {
    await page.goto(`/projects/${consented.id}`);
    await expect(page).toHaveURL(new RegExp(`/projects/${consented.id}/lead$`));
    await expect(page.getByRole("button", { name: "Text", exact: true }).first()).toBeEnabled();

    await page.goto(`/projects/${unconsented.id}`);
    await expect(page).toHaveURL(new RegExp(`/projects/${unconsented.id}/lead$`));
    await expect(page.getByRole("button", { name: "Text", exact: true }).first()).toBeDisabled();
    await expect(page.getByText("Text is off: no consent on file, or the customer opted out").first()).toBeVisible();

    // The Overview stays reachable by its own tab.
    await page.goto(`/projects/${consented.id}?tab=summary`);
    await expect(page).not.toHaveURL(/\/lead$/);
  } finally {
    await ctx.close();
  }
});

test("the General contractor reads the Lead page with no action control", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, gc, 4);
  try {
    await page.goto(`/projects/${consented.id}/lead`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(consented.address);
    await expect(page.getByText(/^Read only\./)).toBeVisible();
    for (const name of ["Log a call", "Call now", "Change lead from", "Text", "Book a visit"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("Sales work a lead they sold and read one that is not theirs (Carson, 2026-12-10)", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, sales, 23);
  try {
    await page.goto(`/projects/${sold.id}/lead`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(sold.address);
    await expect(page.getByText(/^Read only\./)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Log call", exact: true }).first()).toBeEnabled();
    await expect(page.getByRole("button", { name: "Book visit", exact: true }).first()).toBeEnabled();
    await page.goto(`/projects/${consented.id}/lead`);
    await expect(page.getByText(/^Read only\. This job is not yours\./)).toBeVisible();
    for (const name of ["Log call", "Book visit"]) await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  } finally {
    await ctx.close();
  }
});

test("Lead from: the Owner changes it with a reason, Sales see no control", async ({ browser }) => {
  const own = await signedIn(browser, owner, 5);
  try {
    await own.page.goto(`/projects/${sold.id}/lead`);
    await own.page.getByRole("button", { name: "Change lead from" }).click();
    const dialog = own.page.getByRole("dialog", { name: "Lead from" });
    await dialog.locator('button[aria-pressed="false"]').first().click();
    await dialog.getByRole("button", { name: /^Save|^Change|^Lead/ }).last().click();
    await expect(dialog.getByText("Enter the reason.")).toBeVisible();
    await dialog.locator("#pg-f-note").fill("Customer named a neighbour who sent them");
    await dialog.getByRole("button", { name: /^Save|^Change|^Lead/ }).last().click();
    await expect(dialog).toHaveCount(0);
    await expect(own.page.getByRole("status").filter({ hasText: /^Lead changed to/ })).toBeVisible();
  } finally {
    await own.ctx.close();
  }
  const s = await signedIn(browser, sales, 6);
  try {
    await s.page.goto(`/projects/${sold.id}/lead`);
    await expect(s.page.getByRole("heading", { level: 1 })).toContainText(sold.address);
    await expect(s.page.getByRole("button", { name: "Change lead from" })).toHaveCount(0);
  } finally {
    await s.ctx.close();
  }
});

test("a refused save on the language and Lead from sheets says why: the sheet stays open with its typing (debug-lead-sheet-refusals)", async ({ browser }) => {
  const own = await signedIn(browser, owner, 7);
  try {
    const { page } = own;
    await page.goto(`/projects/${sold.id}/lead`);
    const refuse = (status: number, error: string, message: string) => page.route(/\/api\/projects\/[^/]+\/(sales-language|lead-type)$/, (r) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error, message }) }));
    // Sales language: a 401 ("Sign in first.") then a 409 that is not a stale revision.
    await page.getByRole("button", { name: "Change the sales language" }).click();
    const lang = page.getByRole("dialog", { name: "Sales language" });
    await lang.getByRole("button", { name: "Spanish" }).click();
    await lang.locator("#pg-f-note").fill("Asked in Spanish");
    await refuse(401, "unauthorized", "Sign in first.");
    await lang.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".sh-toasts")).toContainText("Sign in first.");
    await expect(lang).toBeVisible();
    await expect(lang.locator("#pg-f-note")).toHaveValue("Asked in Spanish");
    await page.unroute(/\/api\/projects\/[^/]+\/(sales-language|lead-type)$/);
    await refuse(409, "conflict", "This job is closed.");
    await lang.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.locator(".sh-toasts")).toContainText("This job is closed.");
    await expect(lang).toBeVisible();
    await page.keyboard.press("Escape");
    // Lead from: a 403.
    await page.unroute(/\/api\/projects\/[^/]+\/(sales-language|lead-type)$/);
    await refuse(403, "forbidden", "You cannot change this.");
    await page.getByRole("button", { name: "Change lead from" }).click();
    const lf = page.getByRole("dialog", { name: "Lead from" });
    await lf.getByRole("button", { name: /^Found by/ }).click();
    await lf.locator("#pg-f-note").fill("A neighbour sent them");
    await lf.getByRole("button", { name: /^Save|^Change|^Lead/ }).last().click();
    await expect(page.locator(".sh-toasts")).toContainText("You cannot change this.");
    await expect(lf).toBeVisible();
    await expect(lf.locator("#pg-f-note")).toHaveValue("A neighbour sent them");
  } finally {
    await own.ctx.close();
  }
});

test("New lead (P-15): the duplicate warning shows while typing, a double Create makes one job, the same address opens the open job", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 7);
  try {
    const dialog = await openSheet(page);
    // A property with an open job: the warning appears while the address is typed.
    await dialog.locator("#kit-f-addr").fill(consented.address);
    await expect(dialog.getByText(/Possible duplicate/)).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();

    // A new address: Create waits for the required fields, and a double Create makes one job.
    const before = await projectCount(page);
    const again = await openSheet(page);
    const address = `${950 + (stamp % 40)} New Sheet Ave`;
    await pickAddress(again, address);
    await again.locator("#kit-f-source").selectOption("referral");
    await again.locator("#kit-f-next").fill("Call the customer");
    await again.locator("#kit-f-due").fill("tomorrow");
    await again.getByRole("button", { name: "Create lead" }).dblclick();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}\/lead$/);
    const madeId = page.url().match(/projects\/([0-9a-f-]{36})/)![1]!;
    expect(await projectCount(page)).toBe(before + 1);

    // The same address again opens the open job and makes no new one.
    const third = await openSheet(page);
    await pickAddress(third, address);
    await third.locator("#kit-f-source").selectOption("referral");
    await third.locator("#kit-f-next").fill("Call the customer");
    await third.locator("#kit-f-due").fill("tomorrow");
    await expect(third.getByText(/Possible duplicate/)).toBeVisible();
    await third.getByRole("button", { name: "Create lead" }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${madeId}/lead$`));
    expect(await projectCount(page)).toBe(before + 1);
  } finally {
    await ctx.close();
  }
});

test("New lead opens on the page the person is on (/maps?new=lead) with the building's point placed, and drops the question but keeps the hash", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 9);
  try {
    const building = randomUUID();
    await page.goto(`/maps?new=lead&building=${building}&lat=43.57&lng=-96.72#building=${building}`);
    const dialog = page.getByRole("dialog", { name: "New lead" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Pin set on the map");
    await page.waitForURL((u) => u.pathname === "/maps" && u.search === "" && u.hash === `#building=${building}`);
  } finally {
    await ctx.close();
  }
});

/** The New menu's items for one person, read after the layout has the server's access answer. */
async function newMenuItems(page: Page) {
  const access = page.waitForResponse((r) => r.url().includes("/api/me/access"));
  await page.goto("/pipeline");
  await access;
  await page.waitForTimeout(300);
  await page.getByRole("button", { name: "New", exact: true }).click();
  const menu = page.getByRole("menu", { name: "New" });
  await expect(menu).toBeVisible();
  return (await menu.getByRole("menuitem").allTextContents()).map((s) => s.trim());
}

test("the New menu offers Log a contact from the server's answer: the Owner and Sales yes (Carson, 2026-12-10), the General contractor no", async ({ browser }) => {
  for (const [who, n, yes] of [[owner, 20, true], [sales, 21, true], [gc, 22, false]] as const) {
    const { ctx, page } = await signedIn(browser, who, n);
    try {
      const items = await newMenuItems(page);
      expect(items.some((s) => s.startsWith("Log a contact")), `${who.email}: ${items.join(" | ")}`).toBe(yes);
    } finally {
      await ctx.close();
    }
  }
});

test("/projects/new is not a page any more: it reads as a job that is not found", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 23);
  try {
    await page.goto("/projects/new");
    await expect(page.getByText("Job not found").first()).toBeVisible();
    await expect(page.getByText("This job does not exist, or it belongs to another company.")).toBeVisible();
  } finally {
    await ctx.close();
  }
});

test("the Owner can cancel a visit that arrived and mark a cancelled visit arrived: each answers a warning with an Acknowledge, then goes through (Carson, 2026-12-16)", async ({ browser }) => {
  const { ctx, page } = await signedIn(browser, owner, 24);
  try {
    const visit = async (id: string) => ((await (await page.request.post(`/api/projects/${id}/appointments`, { data: { startsAt: "2026-12-21T15:00:00Z" } })).json()) as { id: string; revision: number });
    // An arrived visit: Cancel visit is drawn for the Owner; the server's warning is shown and Acknowledge sends it again.
    const a = await visit(consented.id);
    expect((await page.request.post(`/api/appointments/${a.id}/arrived`, { data: {} })).status()).toBe(201);
    await page.goto(`/projects/${consented.id}/lead`);
    await page.getByRole("button", { name: "Cancel visit", exact: true }).click();
    await page.locator("#pg-visit-reason").fill("weather");
    await page.locator("#pg-visit-go").click();
    const warning = page.locator('[data-warning="appointment.change_after_arrival"]');
    await expect(warning).toBeVisible();
    await warning.getByRole("button", { name: "Acknowledge" }).click();
    await expect(page.getByText("Visit cancelled.")).toBeVisible();
    // A visit cancelled before anyone arrived: Mark arrived is drawn for the Owner; the server's warning is shown and Acknowledge books it again.
    const b = await visit(unconsented.id);
    expect((await page.request.post(`/api/appointments/${b.id}/cancel`, { data: { reason: "weather", revision: b.revision } })).status()).toBe(200);
    await page.goto(`/projects/${unconsented.id}/lead`);
    const sent = page.waitForResponse((r) => r.url().includes("/arrived"));
    await page.getByRole("button", { name: "Mark arrived", exact: true }).click();
    const got = await sent;
    expect([got.status(), (await got.json()).error]).toEqual([409, "acknowledge_required"]);
    const again = page.locator('[data-warning="appointment.arrive_after_cancel"]');
    await expect(again).toBeVisible();
    await again.getByRole("button", { name: "Acknowledge" }).click();
    await expect(page.getByText("Arrival recorded.")).toBeVisible();
  } finally {
    await ctx.close();
  }
});
