import { expect, test } from "@playwright/test";

// T2: the scaffold serves a page and its health check through one process.
test("home page renders", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Rooftec");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rooftec");
});

test("health check answers without a database", async ({ request }) => {
  const response = await request.get("/healthz");
  expect(response.ok()).toBe(true);
  expect(await response.json()).toEqual({ status: "ok", db: "not configured", postgis: null });
});
