import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";

import { NOTICE_LABELS } from "../../app/shell/notice-labels";
import { clientAddress } from "./addresses";

// A50b (B2): the notices the frame draws in Settings ("Notifications for me") are the person's own choices that are on, read from
// GET /api/notifications/choices, and the search filter offers only the places the server has a source for. As the Owner, in English
// and in Español: none of the lines the design's own per-seat list held without a server kind is drawn, and there is no Messages place.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

test.setTimeout(120_000);

// The seven lines with no notice kind behind them (English; Español comes from the word file by its English text).
const UNSOURCED = [
  "Leads waiting on a first call",
  "Visits and inspections to confirm",
  "Site reviews before an install",
  "Open punch items on your jobs",
  "Change orders you sent for pricing",
  "Jobs to assign",
  "Readiness sign-offs",
];

async function signIn(browser: Browser, baseURL: string, owner: APIRequestContext | null, role: "owner" | "project_manager", n: number) {
  const stamp = `${Date.now()}-${n}`;
  const login = { email: `a50b-${role}-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  let token: string;
  if (role === "owner") {
    const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A50b Office", "--email", login.email, "--name", "A50b Owner"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
    token = out.trim().split("\n").at(-1)!;
  } else {
    const made = await owner!.post("/api/members", { data: { email: login.email, name: "A50b Manager", role } });
    expect(made.ok(), await made.text()).toBe(true);
    token = (await made.json()).setPasswordToken;
  }
  const headers = { origin: baseURL, "x-forwarded-for": clientAddress("a50b-notices", n) };
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: headers });
  expect((await anon.post("/api/auth/reset-password", { data: { token, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers })).ok()).toBe(true);
  return { context, page: await context.newPage() };
}

test("the notices in Settings are the choices that are on, and search offers no Messages, in English and Español", async ({ browser, baseURL }) => {
  const o = await signIn(browser, baseURL!, null, "owner", 1);
  const pm = await signIn(browser, baseURL!, o.context.request, "project_manager", 2);
  const words = {
    en: (await (await o.context.request.get("/words/en.json")).json()) as Record<string, string>,
    es: (await (await o.context.request.get("/words/es.json")).json()) as Record<string, string>,
  };
  const said = (lang: "en" | "es", en: string) => {
    const key = Object.entries(words.en).find(([, t]) => t === en)?.[0];
    expect(key, en).toBeTruthy();
    return words[lang][key!]!;
  };
  const on = async (c: BrowserContext) => ((await (await c.request.get("/api/notifications/choices")).json()) as { choices: { kind: string; on: boolean }[] }).choices.filter((k) => k.on);

  // The frame reads the person's choices for the popup's rows. The Owner's popup draws none, so the Owner's frame makes no read
  // (on a page other than Settings, whose profile pane reads them itself); the Project manager's frame does, which shows the watch works.
  const frameReads = async (page: Page) => {
    const reads: string[] = [];
    page.on("request", (r) => void (r.url().includes("/api/notifications/choices") && reads.push(r.url())));
    await page.goto("/");
    await expect(page.locator("#sv-pf-b")).toBeVisible();
    await page.waitForLoadState("networkidle");
    return reads;
  };
  expect((await frameReads(pm.page)).length).toBeGreaterThan(0);
  expect(await frameReads(o.page)).toEqual([]);

  for (const who of [{ ...o, seat: "owner" }, { ...pm, seat: "pm" }]) {
    const { context, page } = who;
    const chosen = await on(context);
    for (const lang of ["en", "es"] as const) {
      expect((await context.request.put("/api/me/language", { data: { language: lang } })).ok()).toBe(true);
      await page.goto("/settings");
      await page.locator("#sv-pf-b").click();
      await page.locator('#sv-pf-menu [role="menuitem"][aria-haspopup="dialog"]').first().click();
      const dialog = page.locator("#sh-p08");
      await expect(dialog).toBeVisible();
      // The Owner's Settings dialog holds the revenue switches and no notices section; the Project manager's draws one row for each choice that is on.
      if (who.seat === "pm") {
        expect(chosen.length).toBeGreaterThan(0);
        await expect(dialog.locator("ul.sh-acc > li")).toHaveCount(chosen.length);
        // Every sourced row, each in the person's language (the kind's English words come from the registry's label).
        const rows = (await dialog.locator("ul.sh-acc > li").allTextContents()).map((t) => t.trim());
        expect(rows).toEqual(chosen.map((k) => said(lang, NOTICE_LABELS[k.kind]!)));
      }
      const text = (await dialog.textContent()) ?? "";
      for (const line of UNSOURCED) expect(text, `${who.seat} ${lang}: ${line}`).not.toContain(said(lang, line));
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      // Search in: five places, no Messages.
      await page.locator("#sv-filt-b").click();
      const items = page.locator("#sv-filt-menu [role=menuitemcheckbox]");
      await expect(items).toHaveCount(5);
      const names = (await items.allTextContents()).map((n) => n.trim());
      expect(names).toEqual(["Jobs", "Customers", "Addresses", "Notes", "Documents"].map((n) => said(lang, n)));
      expect(names).not.toContain(said(lang, "Messages"));
      await page.keyboard.press("Escape");
    }
    await context.close();
  }
});
