import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";

// A49: Settings, part 1, on the live app. The Owner opens /settings, reads the Company pane ("Not set" licence numbers),
// changes one custom price on Rates and settings, sees it and its history, restores it, reads Payments as "Off", and sees
// the backup notice on Data and backups. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.49.${n}.${RUN}` });

test.setTimeout(90_000);

test("the Owner reads Company, changes and restores a custom price, and sees Payments Off and the backup notice", async ({ context, page, baseURL }) => {
  const stamp = Date.now();
  const login = { email: `a49-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A49 Office", "--email", login.email, "--name", "A49 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL: baseURL!, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();

  const ctx = context;
  await page.setViewportSize({ width: 1440, height: 900 });
  {
    expect((await ctx.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL! } })).ok()).toBe(true);
    const main = page.locator("main");

    // Company: licence numbers read "Not set".
    await page.goto("/settings");
    await expect(main.getByRole("heading", { name: "Company", exact: true })).toBeVisible();
    await expect(main.getByText("City contractor license number")).toBeVisible();
    await expect(main.getByText("Not set", { exact: true }).first()).toBeVisible();
    await expect(main.getByText("Real agreements stay practice copies until both numbers are entered.")).toBeVisible();

    // Edit the company identity (P-60): a licence number saves through PATCH /company and reads back; clearing it reads "Not set" again.
    const licence = main.locator("dl.pg-dl > div").filter({ hasText: "City contractor license number" }).locator("dd");
    await expect(licence).toHaveText("Not set");
    const edit = page.getByRole("dialog", { name: "Company identity" });
    await main.getByRole("button", { name: "Edit the company identity…" }).click();
    await expect(edit).toBeVisible();
    await edit.locator("#kit-f-lic1").fill("SF-CL-4471");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await expect(edit).toHaveCount(0);
    await expect(licence).toHaveText("SF-CL-4471");
    await expect(main.locator("dl.pg-dl > div").filter({ hasText: "State excise license number" }).locator("dd")).toHaveText("Not set");
    await main.getByRole("button", { name: "Edit the company identity…" }).click();
    await expect(edit.locator("#kit-f-lic1")).toHaveValue("SF-CL-4471");
    await edit.locator("#kit-f-lic1").fill("");
    await edit.getByRole("button", { name: "Save", exact: true }).click();
    await expect(edit).toHaveCount(0);
    await expect(licence).toHaveText("Not set");

    // Rates and settings: set a custom price, see it, restore it, see the history.
    await page.goto("/settings/rates");
    const row = main.locator("#pg-row-PRC1");
    await expect(row).toBeVisible({ timeout: 15_000 });
    await row.getByRole("button").first().click();
    const sheet = page.getByRole("dialog", { name: /Custom price: / });
    await expect(sheet).toBeVisible();
    await expect(sheet.locator("#pg-f-eff")).toHaveAttribute("readonly", "");
    await sheet.locator("#pg-f-value").fill("401.00");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(sheet).toHaveCount(0);
    await expect(row).toContainText("$401.00 per square");
    const custom = main.locator('[data-custom="PRC-1"]');
    await expect(custom).toContainText("to 401.00");
    await custom.getByRole("button", { name: "Restore the signed value" }).click();
    await expect(row).not.toContainText("$401.00 per square");
    await expect(custom).toContainText("signed default (restored)");
    await expect(custom.getByRole("button")).toHaveCount(0);

    // Payments reads Off; Data and backups shows the backup notice.
    await page.goto("/settings/payments");
    await expect(main.getByText("Off", { exact: true }).first()).toBeVisible();
    await page.goto("/settings/st-backup");
    await expect(page.getByTestId("settings-backup-note")).toBeVisible();
    await page.goto("/settings#st-backup");
    await expect(page.getByTestId("settings-backup-note")).toBeVisible();

    // The nav shows A49's six panes, A50a's four (Data sources, Notifications, Words, Your profile) and Data and backups; Getting ready, Lists and
    // Storm and map data stay off until their port gate (tests/e2e/a50-settings.spec.ts reads the four panes).
    const SIX = ["Company", "Roles and visibility", "Rates and settings", "Paperwork rules", "Documents and numbering", "Payments"];
    await page.goto("/settings");
    await expect(page.getByRole("navigation", { name: "Settings panes" }).getByRole("button")).toHaveText([...SIX, "Data sources", "Notifications", "Words", "Your profile", "Data and backups"]);

    // Every line pinned in tests/unit/design-leftovers.test.ts, and the design's two sample backup lines, never reach the DOM (hidden or not):
    // not on any of the six panes, the backup section (its three addresses), P-60 or an address of a pane that is still off. A50a draws the
    // Notifications and Your profile panes, so the three Notifications lines are read in tests/e2e/a50-settings.spec.ts instead.
    const never = [
      "Expires within 30 days. A bell item is raised.",
      "A license that expires within 30 days raises a bell item.",
      "Carson DeYoung edited it at 10:09 am",
      "A backup runs every night. If none finishes within 26 hours you are told here and in the bell.",
      "A license that is not entered never reads as valid. One that expires within 30 days raises a bell item.",
      "The alert goes to the bell of the Owner and an Admin, and of the Project manager while he holds Maps. No homeowner is messaged.",
      "Last backup 3:17 am today",
      "2.1 GB of 8 GB photos",
    ];
    const domText = () => page.evaluate(() => document.documentElement.textContent ?? "");
    for (const where of ["company", "roles", "rates", "paperwork", "documents", "payments", "st-backup", "data", "sources", "website", "ready", "lists", "notices", "storm", "words", "profile", "access", "nonsense"]) {
      await page.goto("/settings/" + where);
      await expect(main.getByRole("heading").first()).toBeVisible();
      const text = await domText();
      for (const s of never) expect(text, `${where}: ${s}`).not.toContain(s);
      // The addresses of a pane that is still off open Company (they are not redirected, and draw no pane of their own).
      if (!["company", "roles", "rates", "paperwork", "documents", "payments", "st-backup", "data", "sources", "notices", "words", "profile"].includes(where)) {
        await expect(main.getByRole("heading", { name: "Company", exact: true })).toBeVisible();
        await expect(main.getByText("City contractor license number")).toBeVisible();
      }
    }
    await page.goto("/settings#st-backup");
    await expect(page.getByTestId("settings-backup")).toBeVisible();
    await expect(main.getByRole("heading", { name: "Data and backups", exact: true })).toBeVisible();
    await expect(page.getByTestId("settings-export")).toBeVisible();
    await expect(page.getByTestId("settings-backup-copies")).toContainText("Offsite copy");
    const atBackup = await domText();
    for (const s of never) expect(atBackup, `#st-backup: ${s}`).not.toContain(s);
    // The nav's Data and backups entry opens the same section.
    await page.goto("/settings/rates");
    await page.getByRole("navigation", { name: "Settings panes" }).getByRole("button", { name: "Data and backups" }).click();
    await expect(page.getByTestId("settings-backup")).toBeVisible();
    await expect(page).toHaveURL(/\/settings\/st-backup$/);
    await page.goto("/settings/company");
    await main.getByRole("button", { name: "Edit the company identity…" }).click();
    await expect(edit).toBeVisible();
    const withSheet = await page.evaluate(() => document.documentElement.textContent ?? "");
    for (const s of never) expect(withSheet, `P-60: ${s}`).not.toContain(s);
  }
});
