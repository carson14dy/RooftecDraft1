import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import pg from "pg";

import { clientFor } from "./addresses";

// A50a (T3): the panes Data and backups, Data sources, Getting ready, Lists, Notifications, Storm and map data, Words and Your profile on the
// live Settings page. The Owner reads each, in English and in Español; Sales and the Project manager see none of the Owner's panes; the design's
// sample backup figures never reach any pane; and the board's fixed parts with no source (the port gate's, tools/port/port.mjs GATED_PARTS)
// are absent from the DOM in both languages. Synthetic data only.
// Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("a50-settings");

test.setTimeout(150_000);

// What the design's Data block draws as its own sample, and the lines the page never draws.
const SAMPLE = ["3:17 am", "2.1 GB of 8 GB", "Last backup 3:17 am today", "2.1 GB of 8 GB photos"];
// The board's fixed parts that the port gate leaves out of the live page (English; the Español of each comes from the words file below).
const NOTICES_OFF = [
  "Alerts on this device",
  "A change applies to everyone with that role.",
  "The General contractor is offered",
  "A license that is not entered never reads as valid.",
  "In use now:",
  "Storm alert for past customers",
  "The alert goes to the bell of the Owner and an Admin",
  "Default person for new leads",
  "Counsel questions",
  "CPA questions",
  "A retired value leaves the pick lists",
  "Hail, wind and pins",
];
// The word-file keys of those parts, so the Español text is checked too (a key's `{1}` ends the string checked).
const GATED_KEYS = [
  "popups.alerts-on-this-device",
  "settings.the-general-contractor-is-offered-job-delivery-upload",
  "settings.this-device",
  "settings.alerts-say-only-that-something-is-waiting-on",
  "settings.a-license-that-is-not-entered-never-reads",
  "settings.storm-alert-for-past-customers",
  "settings.alert-distance-from-a-hail-report-in-km",
  "settings.in-use-now-x",
  "settings.the-alert-goes-to-the-bell-of-the",
  "settings.default-person-for-new-leads",
  "settings.counsel-questions",
  "settings.cpa-questions",
  "settings.a-retired-value-leaves-the-pick-lists-records",
  "settings.hail-wind-and-pins",
];
const PANE_NAV = ["Company", "Roles and visibility", "Rates and settings", "Paperwork rules", "Documents and numbering", "Payments", "Data sources", "Getting ready", "Lists", "Notifications", "Storm and map data", "Areas", "Words", "Your profile", "Data and backups"];
const PANE_ADDRESSES = ["company", "roles", "rates", "paperwork", "documents", "payments", "sources", "ready", "lists", "notices", "storm", "areas", "words", "profile", "st-backup"];
const ADDRESSES = ["company", "roles", "rates", "paperwork", "documents", "payments", "st-backup", "data", "sources", "website", "ready", "lists", "notices", "storm", "areas", "words", "profile", "access", "nonsense"];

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

const domText = (page: Page) => page.evaluate(() => document.documentElement.textContent ?? "");
const nav = (page: Page) => page.getByRole("navigation", { name: "Settings panes" }).getByRole("button");

test("the Owner reads Data and backups, Data sources, Words and Your profile; Sales and the Project manager see none of the Owner's panes", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const { context, page } = await signedIn(browser, base, null, "owner", 1);
  const main = page.locator("main");

  // The nav: A49's six, the panes of A50a, then the app's own Data and backups section.
  await page.goto("/settings");
  await expect(nav(page)).toHaveText(PANE_NAV);

  // Data and backups: the app's own section with the disk and the restore checks. No backup has run here, so each reads unknown, never a figure.
  await page.goto("/settings/st-backup");
  await expect(main.getByRole("heading", { name: "Data and backups", exact: true })).toBeVisible();
  await expect(page.getByTestId("settings-backup-disk")).toHaveText("Backup disk space: unknown");
  await expect(page.getByTestId("settings-restore-line")).toHaveText("No restore check has been recorded yet.");
  await expect(page.getByTestId("settings-restore-checks").locator("li")).toHaveCount(0);
  // With a finished run and two restore drills on record (synthetic rows, removed again) the section shows the real figure and the results.
  const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
  const ids = { run: "", checks: [] as string[] };
  try {
    ids.run = (await db.query("insert into backup_run (status, finished_at, free_disk_bytes, disk_total_bytes) values ('ok', now(), 25000000000, 100000000000) returning id")).rows[0].id;
    for (const [at, result, detail] of [["2026-12-04T04:00:00Z", "passed", "restored, reconciled with the backup's snapshot, photos verified"], ["2026-12-05T04:00:00Z", "failed", "photo originals did not verify"]] as const) {
      ids.checks.push((await db.query("insert into restore_check (checked_at, result, detail) values ($1, $2, $3) returning id", [at, result, detail])).rows[0].id);
    }
    await page.reload();
    await expect(page.getByTestId("settings-backup-disk")).toHaveText("75% of the backup disk is used · 25.0 GB free of 100.0 GB");
    await expect(page.getByTestId("settings-restore-line")).toHaveCount(0);
    // 04:00 UTC is the evening before in the company's zone (America/Chicago), so each check reads as the company's own day (A50a review).
    await expect(page.getByTestId("settings-restore-checks").locator("li")).toHaveText(["2026-12-04 · failed · photo originals did not verify", "2026-12-03 · passed · restored, reconciled with the backup's snapshot, photos verified"]);
  } finally {
    if (ids.checks.length) await db.query("delete from restore_check where id = any($1)", [ids.checks]);
    if (ids.run) await db.query("delete from backup_run where id = $1", [ids.run]);
    await db.end();
  }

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

  // Notifications: the viewer's own choices, one column; the device-alerts switch and the role line are not drawn.
  await page.goto("/settings/notices");
  await expect(main.getByRole("heading", { name: "Notifications", exact: true })).toBeVisible();
  await expect(main.getByRole("switch").first()).toBeVisible();
  for (const s of NOTICES_OFF) expect(await domText(page), `notices: ${s}`).not.toContain(s);

  // Getting ready, Lists and Storm and map data: each draws, with no peddler row, no retire reasons and no alert settings; Lists' writes are live for the Owner (owner-finish lead sources, 2026-12-14).
  await page.goto("/settings/ready");
  await expect(main.getByRole("heading", { name: "Getting ready", exact: true })).toBeVisible();
  await expect(main.getByText("City contractor license", { exact: true })).toBeVisible();
  expect(await domText(page)).not.toMatch(/peddler/i);
  await expect(main.getByRole("button", { name: "Not required" })).toHaveCount(0);
  await page.goto("/settings/lists");
  await expect(main.getByRole("heading", { name: "Lists", exact: true })).toBeVisible();
  // The lead sources: the built-in list (packages/domain LEAD_SOURCES) with the Owner's changes, none retired in this world; task lists are each person's own and are not drawn.
  await expect(main.getByRole("heading", { name: /^Lead sources/ })).toBeVisible();
  await expect(main.getByText("Phone call", { exact: true })).toBeVisible();
  await expect(main.getByText("Retired", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("heading", { name: /^Task lists/ })).toHaveCount(0);
  const writes = main.getByRole("button", { name: /^(Add a value|Rename|Retire|Restore)/ });
  expect(await writes.count()).toBeGreaterThan(1);
  // The Owner adds, renames and retires ("Other" alone cannot be retired, so its Retire may be off).
  await expect(main.getByRole("button", { name: /^Rename Phone call/ })).toBeEnabled();
  expect(await writes.evaluateAll((els) => els.filter((e) => !(e as HTMLButtonElement).disabled).length)).toBeGreaterThan(1);
  await page.goto("/settings/storm");
  await expect(main.getByRole("heading", { name: "Storm and map data", exact: true })).toBeVisible();
  await expect(main.locator("#pg-alert")).toHaveCount(0);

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
  // Search by a paperwork row's own wording (the list shows the first 25 matches sorted by key, so a bare "paper" can be crowded out
  // by app.* rows that mention paperwork, as the Reports board's pilot-record words do).
  const files = (await (await context.request.get("/words/en.json")).json()) as Record<string, string>;
  const paperKey = Object.keys(files).sort().find((k) => k.startsWith("paper.") && files[k]!.trim().length >= 12)!;
  await main.locator("#pg-wq").fill(files[paperKey]!.trim().slice(0, 40));
  await expect(main.getByText("Changed in Documents and numbering, as a new version.").first()).toBeVisible();
  await expect(main.locator("li[data-w]", { hasText: "Changed in Documents and numbering" }).getByRole("button")).toHaveCount(0);
  const refused = await context.request.post("/api/words", { data: { idempotencyKey: randomUUID(), key: paperKey, language: "en", text: "x" } });
  expect(refused.status()).toBe(403);

  // Your profile: the name, the role and the language, and nothing else (the name, phone and password have no route yet).
  await page.goto("/settings/profile");
  await expect(main.getByText("A50 Owner")).toBeVisible();
  await expect(main.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
  await main.getByRole("button", { name: "Español" }).click();
  await expect(main.getByRole("button", { name: "Español" })).toHaveAttribute("aria-pressed", "true");
  // The page reads in Español at once, with no reload (the pick reads the viewer again), and the Words pane keeps each English word English.
  await expect(main.locator("nav.pg-nav").getByText("Fuentes de datos")).toBeVisible();
  // In Español the Words pane's own words read in Español, and each side-by-side text stays as stored (English stays English).
  const esFile = (await (await context.request.get("/words/es.json")).json()) as Record<string, string>;
  await page.goto("/settings/words");
  await main.locator("#pg-wq").fill("Dashboard");
  const esRow = main.locator('li[data-w="registry.dashboard"]');
  await expect(esRow).toBeVisible();
  await expect(main.locator(".pg-wh")).toContainText("Dónde se usa");
  await expect(esRow.locator("button", { hasText: "Editar…" })).toBeVisible();
  await expect(esRow.locator("span[data-sh-nw]")).toHaveText(["Dashboard", esFile["registry.dashboard"]!]);
  expect((await context.request.put("/api/me/language", { data: { language: "en" } })).ok()).toBe(true);

  // The design's sample backup figures never reach the DOM, on any address, with a sheet open or not.
  for (const where of ADDRESSES) {
    await page.goto("/settings/" + where);
    await expect(main.getByRole("heading").first()).toBeVisible();
    const text = await domText(page);
    for (const s of [...SAMPLE, ...NOTICES_OFF]) expect(text, `${where}: ${s}`).not.toContain(s);
  }
  await page.goto("/settings#st-backup");
  await expect(page.getByTestId("settings-backup")).toBeVisible();
  for (const s of SAMPLE) expect(await domText(page), `#st-backup: ${s}`).not.toContain(s);

  // Sales and the Project manager: Company and Your profile only. The Owner/Admin routes are never asked for.
  const ownerApi = context.request;
  for (const [i, role] of (["estimator", "project_manager"] as const).entries()) {
    const other = await signedIn(browser, base, ownerApi, role, 2 + i);
    const asked: string[] = [];
    other.page.on("request", (r) => asked.push(new URL(r.url()).pathname));
    const om = other.page.locator("main");
    await other.page.goto("/settings");
    await expect(nav(other.page)).toHaveText(["Company", "Your profile"]);
    for (const where of ["sources", "words", "data", "st-backup", "notices"]) {
      await other.page.goto("/settings/" + where);
      await expect(om.getByRole("heading", { name: "Company", exact: true })).toBeVisible();
      await expect(other.page.getByTestId("settings-backup")).toHaveCount(0);
      const text = await domText(other.page);
      for (const s of [...SAMPLE, ...NOTICES_OFF]) expect(text, `${role} ${where}: ${s}`).not.toContain(s);
    }
    // The panes they do see: Company (above) and Your profile.
    await other.page.goto("/settings/profile");
    await expect(om.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
    await expect(om.getByText("These are the notices you get.", { exact: true })).toBeVisible();
    const profileText = await domText(other.page);
    for (const s of [...SAMPLE, ...NOTICES_OFF]) expect(profileText, `${role} profile: ${s}`).not.toContain(s);
    expect(asked.filter((p) => /^\/api\/(city|system\/backups|words\/history|sources|tools\/lists|storms\/sources)/.test(p)), role).toEqual([]);
    await other.context.close();
  }
  await context.close();
});

test("every pane renders for the Owner in English and Español, and the gated parts and the design's samples are absent from the live DOM in both", async ({ browser, baseURL }) => {
  const { context, page } = await signedIn(browser, baseURL!, null, "owner", 4);
  const main = page.locator("main");
  const words = {
    en: (await (await context.request.get("/words/en.json")).json()) as Record<string, string>,
    es: (await (await context.request.get("/words/es.json")).json()) as Record<string, string>,
  };
  for (const lang of ["en", "es"] as const) {
    expect((await context.request.put("/api/me/language", { data: { language: lang } })).ok()).toBe(true);
    const gated = [...NOTICES_OFF, ...GATED_KEYS.map((k) => words[lang][k]!.split("{1}")[0]!)];
    for (const k of GATED_KEYS) expect(words[lang][k], `${lang} ${k}`).toBeTruthy();
    await page.goto("/settings");
    await expect(nav(page)).toHaveCount(PANE_NAV.length);
    if (lang === "en") await expect(nav(page)).toHaveText(PANE_NAV);
    for (const where of PANE_ADDRESSES) {
      await page.goto("/settings/" + where);
      await expect(main.getByRole("heading").first(), `${lang} ${where}`).toBeVisible();
      await expect(page.locator("nav.pg-nav [aria-current=page]"), `${lang} ${where}`).toHaveCount(1);
      // The page is read in the language asked for before an absence is checked, so an unread page cannot pass.
      if (lang === "es") await expect(main.locator("nav.pg-nav").getByText("Fuentes de datos"), `es ${where}`).toBeVisible();
      const text = await domText(page);
      for (const s of [...SAMPLE, ...gated, "Peddler", "peddler"]) expect(text, `${lang} ${where}: ${s}`).not.toContain(s);
    }
  }
  await context.close();
});

test("Lists: the Owner adds, renames and retires lead sources, and New lead offers the added and renamed ones and not the retired one", async ({ browser, baseURL }) => {
  const { context, page } = await signedIn(browser, baseURL!, null, "owner", 5);
  const main = page.locator("main");
  const tag = randomUUID().slice(0, 6);
  const added = `Home show ${tag}`;
  const renamed = `Word of mouth ${tag}`;
  try {
    await page.goto("/settings/lists");
    await expect(main.getByRole("heading", { name: /^Lead sources/ })).toBeVisible();
    const sheet = page.getByRole("dialog", { name: /^Add a value|^Rename a value/ });

    // Add: the pane's control opens the sheet; the new value is drawn live.
    await main.getByRole("button", { name: "Add a value…" }).click();
    await expect(sheet).toBeVisible();
    await sheet.locator("#pg-f-name").fill(added);
    await sheet.getByRole("button", { name: "Add", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(main.getByText(added, { exact: true })).toBeVisible();

    // Rename a built-in source.
    await main.getByRole("button", { name: "Rename Phone call", exact: true }).click();
    await expect(sheet).toBeVisible();
    await sheet.locator("#pg-f-name").fill(renamed);
    await sheet.getByRole("button", { name: "Rename", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(main.getByText(renamed, { exact: true })).toBeVisible();
    await expect(main.getByText("Phone call", { exact: true })).toHaveCount(0);

    // Retire another: it reads as retired in the pane, with Restore in place of Rename and Retire.
    await main.getByRole("button", { name: "Retire Referral", exact: true }).click();
    const retired = main.locator("li").filter({ has: page.getByText("Retired", { exact: true }) });
    await expect(retired).toHaveCount(1);
    await expect(retired).toContainText("Referral");
    await expect(retired.getByRole("button", { name: "Restore Referral", exact: true })).toBeVisible();

    // The change holds after a reload.
    await page.reload();
    await expect(main.getByText(added, { exact: true })).toBeVisible();
    await expect(main.getByText(renamed, { exact: true })).toBeVisible();
    await expect(main.locator("li").filter({ has: page.getByText("Retired", { exact: true }) })).toContainText("Referral");

    // New lead: its source picker offers the added and the renamed source, and not the retired one.
    const access = page.waitForResponse((r) => r.url().includes("/api/me/access"));
    await page.goto("/pipeline");
    await access;
    await expect(page.getByRole("heading", { level: 1, name: "Pipeline" })).toBeVisible();
    await page.waitForTimeout(300); // the layout draws the answer
    await page.keyboard.press("n");
    const dialog = page.getByRole("dialog", { name: "New lead" });
    await expect(dialog).toBeVisible();
    const picker = dialog.locator("#kit-f-source");
    await expect(picker.locator("option", { hasText: added })).toHaveCount(1);
    await expect(picker.locator("option", { hasText: renamed })).toHaveCount(1);
    await expect(picker.locator("option", { hasText: "Phone call" })).toHaveCount(0);
    await expect(picker.locator("option", { hasText: "Referral" })).toHaveCount(0);
    await expect(picker.locator("option", { hasText: "Website" })).toHaveCount(1);
  } finally {
    await context.close();
  }
});
