import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

// A50a (T3): the panes Data and backups, Data sources, Notifications, Words and Your profile on the live Settings page. The Owner reads each,
// Sales and the Project manager see none of Data and backups, Data sources or Words, and the design's sample backup figures never reach any
// pane. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.50.${n}.${RUN}` });

test.setTimeout(150_000);

// What the design's Data block draws as its own sample, and the lines the page never draws.
const SAMPLE = ["3:17 am", "2.1 GB of 8 GB", "Last backup 3:17 am today", "2.1 GB of 8 GB photos"];
// Every notice kind of server/notifications.ts's registry (tests/unit/settings-notice-labels.test.ts holds the page's words to it).
const KEYS = ["quote_waiting_approval", "change_order_waiting", "quote_decision", "change_order_decision", "support_message", "backup", "disk_space"];
const ADDRESSES = ["company", "roles", "rates", "paperwork", "documents", "payments", "st-backup", "data", "sources", "website", "ready", "lists", "notices", "storm", "words", "profile", "access", "nonsense"];

async function signedIn(browser: Browser, baseURL: string, owner: APIRequestContext | null, role: "owner" | "estimator" | "project_manager", n: number) {
  const stamp = `${Date.now()}-${n}`;
  const login = { email: `a50-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  let token: string;
  if (role === "owner") {
    const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A50 Office", "--email", login.email, "--name", "A50 Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
    token = out.trim().split("\n").at(-1)!;
  } else {
    const made = await owner!.post("/api/members", { data: { email: login.email, name: `A50 ${role}`, role } });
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

/** No notice kind's key is drawn as a word: not as a cell's text and not in a switch's label ("backup" is also a word of other lines, so it is read whole). */
const noKeys = (html: string, who: string) => {
  for (const k of KEYS) {
    expect(html, `${who}: ${k}`).not.toContain(k.includes("_") ? k : `>${k}<`);
    expect(html, `${who}: ${k} label`).not.toContain(`aria-label="${k} for you"`);
  }
};
const domText = (page: Page) => page.evaluate(() => document.documentElement.textContent ?? "");
const nav = (page: Page) => page.getByRole("navigation", { name: "Settings panes" }).getByRole("button");

test("the Owner reads Data and backups, Data sources, Notifications, Words and Your profile; Sales and the Project manager see none of the Owner's panes", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const { context, page } = await signedIn(browser, base, null, "owner", 1);
  const main = page.locator("main");

  // The nav: A49's six, the four panes of A50a, then the app's own Data and backups section. Getting ready, Lists and Storm stay off.
  await page.goto("/settings");
  await expect(nav(page)).toHaveText(["Company", "Roles and visibility", "Rates and settings", "Paperwork rules", "Documents and numbering", "Payments", "Data sources", "Notifications", "Words", "Your profile", "Data and backups"]);

  // Data and backups: the app's own section with the disk and the restore checks. No backup has run here, so each reads unknown, never a figure.
  await page.goto("/settings/st-backup");
  await expect(main.getByRole("heading", { name: "Data and backups", exact: true })).toBeVisible();
  await expect(page.getByTestId("settings-backup-disk")).toHaveText("Backup disk space: unknown");
  await expect(page.getByTestId("settings-restore-line")).toHaveText("No restore check has been recorded yet.");
  await expect(page.getByTestId("settings-restore-checks").locator("li")).toHaveCount(0);

  // Data sources: both stores, a press starts a refresh and the route's own refusal is shown (no City address is set here); an upload shows its result.
  await page.goto("/settings/sources");
  await expect(main.getByRole("heading", { name: "Data sources", exact: true })).toBeVisible();
  await expect(main.getByText("Permits · No copy stored yet")).toBeVisible();
  await expect(main.getByText("Parcels · No copy stored yet")).toBeVisible();
  if (!process.env.CITY_PERMITS_LAYER_URL) {
    await main.getByRole("button", { name: "Refresh City permits" }).click();
    await expect(main.getByRole("alert").filter({ hasText: "layer address is not set" })).toBeVisible();
  }
  const pick = main.locator("#pg-src-file");
  await pick.setInputFiles({ name: "export.csv", mimeType: "text/csv", buffer: Buffer.from("Permit Number,Description\nSYN-0001,Synthetic tear off and re-roof\n") });
  await expect(main.getByRole("status").filter({ hasText: "0 descriptions added · 1 not matched" })).toBeVisible();
  await pick.setInputFiles({ name: "bad.csv", mimeType: "text/csv", buffer: Buffer.from("Address,Notes\nsynthetic,none\n") });
  await expect(main.getByRole("alert").filter({ hasText: "This file has no Permit Number column." })).toBeVisible();
  await pick.setInputFiles({ name: "export.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("not a csv") });
  await expect(main.getByRole("alert").filter({ hasText: "read as a .csv file" })).toBeVisible();
  await page.reload();
  await expect(main.getByText(/last export uploaded: \d{4}-\d{2}-\d{2}/)).toBeVisible();

  // Notifications: a line for every kind the Owner receives, in words and never as a key; a switch is saved and read back.
  await page.goto("/settings/notices");
  await expect(main.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
  const table = main.locator("table.pg-nx");
  for (const label of ["Quote versions waiting for approval", "Change orders waiting on the Owner", "The Owner’s approvals and returns on your quotes", "Approvals and returns on your change orders", "Messages to support", "Backups that failed or are late", "The backup disk is getting full"]) {
    await expect(table.getByRole("rowheader", { name: label, exact: true })).toBeVisible();
  }
  const html = await main.innerHTML();
  noKeys(html, "owner");
  // The design's two parts this app cannot stand behind are not drawn: a switch for device alerts and the "everyone with that role" line.
  await expect(main.getByRole("switch", { name: "Alerts on this device" })).toBeHidden();
  await expect(main.getByText("A change applies to everyone with that role.")).toBeHidden();
  const choice = main.getByRole("switch", { name: "Messages to support for you" });
  await expect(choice).toHaveAttribute("aria-checked", "true");
  await choice.click();
  await expect(choice).toHaveAttribute("aria-checked", "false");
  await page.reload();
  await expect(main.getByRole("switch", { name: "Messages to support for you" })).toHaveAttribute("aria-checked", "false");
  await main.getByRole("switch", { name: "Messages to support for you" }).click();
  await expect(main.getByRole("switch", { name: "Messages to support for you" })).toHaveAttribute("aria-checked", "true");

  // Words: edit with a note (a refusal first), history, restore an earlier text, and back to the built-in word.
  await page.goto("/settings/words");
  await expect(main.getByRole("heading", { name: "Words", exact: true })).toBeVisible();
  await main.locator("#pg-wq").fill("Dashboard");
  const row = main.locator('li[data-w="registry.dashboard"]');
  await expect(row).toBeVisible();
  const edit = page.getByRole("dialog", { name: "Edit a word" });
  const editWord = async (text: string, note = "") => {
    await row.getByRole("button", { name: /^Edit / }).click();
    await expect(edit).toBeVisible();
    await edit.locator("#pg-f-en").fill(text);
    await edit.locator("#pg-f-note").fill(note);
    await edit.getByRole("button", { name: "Save", exact: true }).click();
  };
  await editWord("");
  await expect(edit.getByRole("alert")).toContainText("A word cannot be empty.");
  await edit.locator("#pg-f-en").fill("Dashboard (E2E one)");
  await edit.locator("#pg-f-note").fill("first e2e change");
  await edit.getByRole("button", { name: "Save", exact: true }).click();
  await expect(edit).toHaveCount(0);
  await expect(row).toContainText("Dashboard (E2E one)");
  await expect(row.getByText("Changed", { exact: true })).toBeVisible();
  await editWord("Dashboard (E2E two)", "second e2e change");
  await expect(edit).toHaveCount(0);
  await expect(row).toContainText("Dashboard (E2E two)");
  await row.getByRole("button", { name: /^History of / }).click();
  const history = page.getByRole("dialog", { name: /^History · / });
  await expect(history).toBeVisible();
  await expect(history).toContainText("English: Dashboard (E2E two)");
  await expect(history).toContainText("English: Dashboard (E2E one)");
  await history.getByRole("button", { name: "Restore" }).nth(1).click();
  await expect(history.getByText("Now: English: Dashboard (E2E one)", { exact: false })).toBeVisible();
  await history.getByRole("button", { name: "Close", exact: true }).click();
  await expect(row).toContainText("Dashboard (E2E one)");
  await row.getByRole("button", { name: /^Back to the built-in word/ }).click();
  await expect(row.getByText("Changed", { exact: true })).toHaveCount(0);
  // Paperwork wording has no Edit here; the server refuses a change that comes anyway.
  await main.locator("#pg-wq").fill("paper");
  await expect(main.getByText("Changed in Documents and numbering, as a new version.").first()).toBeVisible();
  await expect(main.locator("li[data-w]", { hasText: "Changed in Documents and numbering" }).getByRole("button")).toHaveCount(0);
  const files = (await (await context.request.get("/words/en.json")).json()) as Record<string, string>;
  const refused = await context.request.post("/api/words", { data: { idempotencyKey: randomUUID(), key: Object.keys(files).find((k) => k.startsWith("paper."))!, language: "en", text: "x" } });
  expect(refused.status()).toBe(403);

  // Your profile: the name, the role and the language, and nothing else (the name, phone and password have no route yet).
  await page.goto("/settings/profile");
  await expect(main.getByText("A50 Owner")).toBeVisible();
  await expect(main.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  await main.getByRole("button", { name: "Español" }).click();
  await expect(main.getByRole("button", { name: "Español" })).toHaveAttribute("aria-pressed", "true");
  // The page reads in Español (after a reload: the frame's own switch reads the viewer again on the next load), and the Words pane keeps each English word English.
  await page.reload();
  await expect(main.locator("nav.pg-nav").getByText("Fuentes de datos")).toBeVisible();
  await page.goto("/settings/words");
  await main.locator("#pg-wq").fill("Dashboard");
  await expect(main.locator('li[data-w="registry.dashboard"]')).toContainText("Dashboard");
  expect((await context.request.put("/api/me/language", { data: { language: "en" } })).ok()).toBe(true);

  // The design's sample backup figures never reach the DOM, on any address, with a sheet open or not.
  for (const where of ADDRESSES) {
    await page.goto("/settings/" + where);
    await expect(main.getByRole("heading").first()).toBeVisible();
    const text = await domText(page);
    for (const s of SAMPLE) expect(text, `${where}: ${s}`).not.toContain(s);
  }
  await page.goto("/settings#st-backup");
  await expect(page.getByTestId("settings-backup")).toBeVisible();
  for (const s of SAMPLE) expect(await domText(page), `#st-backup: ${s}`).not.toContain(s);

  // Sales and the Project manager: Company, Notifications and Your profile only. The Owner/Admin routes are never asked for.
  const ownerApi = context.request;
  for (const [i, role] of (["estimator", "project_manager"] as const).entries()) {
    const other = await signedIn(browser, base, ownerApi, role, 2 + i);
    const asked: string[] = [];
    other.page.on("request", (r) => asked.push(new URL(r.url()).pathname));
    const om = other.page.locator("main");
    await other.page.goto("/settings");
    await expect(nav(other.page)).toHaveText(["Company", "Notifications", "Your profile"]);
    for (const where of ["sources", "words", "data", "st-backup"]) {
      await other.page.goto("/settings/" + where);
      await expect(om.getByRole("heading", { name: "Company", exact: true })).toBeVisible();
      await expect(other.page.getByTestId("settings-backup")).toHaveCount(0);
      const text = await domText(other.page);
      for (const s of SAMPLE) expect(text, `${role} ${where}: ${s}`).not.toContain(s);
    }
    await other.page.goto("/settings/notices");
    await expect(om.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
    await expect(om.locator("table.pg-nx").getByRole("rowheader").first()).toBeVisible();
    noKeys(await om.innerHTML(), role);
    await expect(om.getByRole("switch", { name: "Messages to support for you" })).toHaveCount(0);
    await other.page.goto("/settings/profile");
    await expect(om.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
    expect(asked.filter((p) => /^\/api\/(city|system\/backups|words\/history)/.test(p)), role).toEqual([]);
    await other.context.close();
  }
  await context.close();
});
