import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { expect, request as apiRequest, test, type APIRequestContext, type Browser } from "@playwright/test";

import { clientFor } from "./addresses";

// A60a T3: Settings, Areas (the Owner/Admin's pane): the list with the default marked, add, edit, set the default and delete, the
// refusal the API gives for the default area, and the words in Español. Sales and Crew never see the pane. Synthetic data only.
// Needs DATABASE_URL. The sign-ins carry this spec's own client address (tests/e2e/addresses.ts).
const client = clientFor("a60a-areas");
const ROLE_N = { owner: 1, estimator: 2, crew: 3 } as const;
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");
test.setTimeout(120_000);

const MISSOULA = { name: "Missoula, MT", state: "MT", timeZone: "America/Denver", centre: { lon: -113.994, lat: 46.872 }, zoom: 11.5, bbox: [-114.75, 45.95, -113.65, 48.45] };
const SIOUX_FALLS = { name: "Sioux Falls, SD", state: "SD", timeZone: "America/Chicago", centre: { lon: -96.7311, lat: 43.5446 }, zoom: 11, bbox: [-97.0, 43.3, -96.4, 43.8] };

async function signedIn(browser: Browser, baseURL: string, owner: APIRequestContext | null, role: "owner" | "estimator" | "crew") {
  const login = { email: `a60a-${role}-${Date.now()}` + "@" + "rooftec.test", password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  let token: string;
  if (role === "owner") {
    // The company starts with Missoula as its default area, as the migration's backfill leaves it.
    const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A60a Office", "--email", login.email, "--name", "A60a Owner",
      "--area", MISSOULA.name, "--area-state", MISSOULA.state, "--area-time-zone", MISSOULA.timeZone, "--area-centre", "-113.994,46.872", "--area-zoom", "11.5", "--area-box", "-114.75,45.95,-113.65,48.45"], { env: { ...process.env, NODE_ENV: "production" }, encoding: "utf8" });
    token = out.trim().split("\n").at(-1)!;
  } else {
    const made = await owner!.post("/api/members", { data: { email: login.email, name: `A60a ${role}`, role } });
    expect(made.ok(), await made.text()).toBe(true);
    token = (await made.json()).setPasswordToken;
  }
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(ROLE_N[role]) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();
  const context = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 } });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL, ...client(ROLE_N[role]) } })).ok()).toBe(true);
  return { context, page: await context.newPage() };
}

test("the Owner lists, adds, edits, defaults and deletes areas; Sales and Crew never see the pane; Español reads the pane", async ({ browser, baseURL }) => {
  const base = baseURL!;
  const { context, page } = await signedIn(browser, base, null, "owner");
  const main = page.locator("main");
  const nav = page.getByRole("navigation", { name: "Settings panes" }).getByRole("button");
  // The company's second area, as the brief's backfill leaves a company that also works in Sioux Falls.
  const sf = await context.request.post("/api/areas", { data: SIOUX_FALLS });
  expect(sf.status(), await sf.text()).toBe(201);

  await page.goto("/settings/storm");
  await expect(nav.filter({ hasText: /^Areas$/ })).toBeVisible();
  await nav.filter({ hasText: /^Areas$/ }).click();
  await expect(page).toHaveURL(/\/settings\/areas$/);
  await expect(main.getByRole("heading", { name: "Areas", exact: true })).toBeVisible();
  const list = page.getByTestId("settings-areas-list");
  await expect(list.locator("li")).toHaveCount(2);
  const missoula = list.locator('li[data-area="Missoula, MT"]');
  const sioux = list.locator('li[data-area="Sioux Falls, SD"]');
  await expect(missoula.getByTestId("area-default")).toHaveText("Default");
  await expect(sioux.getByTestId("area-default")).toHaveCount(0);
  await expect(missoula).toContainText("America/Denver");
  // The rule set is unknown for both (invariant 6): the word, never blank.
  await expect(missoula).toContainText("Rule set: unknown");
  // Delete is offered for every area while the company has another one; the server warns first (Carson, 2026-12-16).
  await expect(missoula.getByRole("button", { name: "Delete Missoula, MT" })).toBeVisible();
  await expect(sioux.getByRole("button", { name: "Delete Sioux Falls, SD" })).toBeVisible();

  // Add Helena.
  await main.getByRole("button", { name: "Add an area" }).click();
  const form = page.getByTestId("settings-areas-form");
  const fill = async (label: string, value: string) => form.getByLabel(label, { exact: true }).fill(value);
  await fill("Name", "Helena, MT");
  await fill("State", "MT");
  await fill("Time zone", "America/Denver");
  await fill("Longitude", "-112.039");
  await fill("Latitude", "46.5891");
  await fill("Zoom", "12");
  await fill("West", "-112.3");
  await fill("South", "46.4");
  await fill("East", "-111.8");
  await fill("North", "46.8");
  // A refusal from the API shows its own message and keeps the form.
  await fill("Time zone", "Not/AZone");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByTestId("settings-areas-error")).toContainText("IANA time zone");
  await fill("Time zone", "America/Denver");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  const helena = list.locator('li[data-area="Helena, MT"]');
  await expect(helena).toBeVisible();
  await expect(form).toHaveCount(0);
  await expect(list.locator("li")).toHaveCount(3);

  // Edit Helena: the zoom.
  await helena.getByRole("button", { name: "Edit Helena, MT" }).click();
  await expect(form.getByLabel("Zoom", { exact: true })).toHaveValue("12");
  await fill("Zoom", "13");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(helena).toContainText("Zoom: 13");

  // Set Helena as the default: the mark moves from Missoula.
  await helena.getByRole("button", { name: "Set Helena, MT as default" }).click();
  await expect(helena.getByTestId("area-default")).toHaveText("Default");
  await expect(missoula.getByTestId("area-default")).toHaveCount(0);
  await expect(helena.getByRole("button", { name: "Delete Helena, MT" })).toBeVisible();

  // The API warns before deleting the default (409 acknowledge_required, area.delete_default) and deletes nothing.
  const areas = (await (await context.request.get("/api/areas")).json()).areas as { id: string; name: string }[];
  const refused = await context.request.delete(`/api/areas/${areas.find((a) => a.name === "Helena, MT")!.id}`);
  expect(refused.status()).toBe(409);
  const asked = await refused.json();
  expect(asked.error).toBe("acknowledge_required");
  expect(asked.warnings.map((x: { key: string }) => x.key)).toContain("area.delete_default");

  // Delete Sioux Falls (no rows, not the default).
  await sioux.getByRole("button", { name: "Delete Sioux Falls, SD" }).click();
  await expect(sioux).toHaveCount(0);
  await expect(list.locator("li")).toHaveCount(2);

  // Español: the nav entry, the title and the pane's own words.
  expect((await context.request.put("/api/me/language", { data: { language: "es" } })).ok()).toBe(true);
  await page.goto("/settings/areas");
  await expect(main.getByRole("heading", { name: "Áreas", exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Agregar un área" })).toBeVisible();
  await expect(page.getByTestId("settings-areas-list").locator("li").first()).toContainText("Predeterminada");
  expect((await context.request.put("/api/me/language", { data: { language: "en" } })).ok()).toBe(true);

  // Sales: no Areas entry, and the address opens its first pane (Company). Crew has the phone's screen, with no Settings at all.
  for (const role of ["estimator", "crew"] as const) {
    const other = await signedIn(browser, base, context.request, role);
    await other.page.goto("/settings/areas");
    if (role === "estimator") {
      await expect(other.page.getByRole("heading", { name: "Company", exact: true })).toBeVisible();
      await expect(other.page.getByRole("navigation", { name: "Settings panes" }).getByRole("button").filter({ hasText: "Areas" })).toHaveCount(0);
    } else {
      // Crew has the phone's own screen, not Settings: the address draws no pane and no Areas entry at all.
      await expect(other.page.getByRole("heading", { name: "Your jobs", level: 1 })).toBeVisible();
      await expect(other.page.getByRole("button", { name: "Areas", exact: true })).toHaveCount(0);
    }
    await expect(other.page.getByTestId("settings-areas")).toHaveCount(0);
    expect((await other.context.request.post("/api/areas", { data: SIOUX_FALLS })).status()).toBe(403);
    await other.context.close();
  }
  await context.close();
});
