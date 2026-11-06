import { expect, test } from "@playwright/test";

// T2: the scaffold serves a page and its health check through one process.
test("home page renders", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Rooftec");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Rooftec");
});

test("health check answers", async ({ request }) => {
  const response = await request.get("/healthz");
  expect(response.ok()).toBe(true);
  const body = await response.json();
  expect(body.status).toBe("ok");
  // with a database (CI's e2e job) or without one
  expect(["ok", "not configured"]).toContain(body.db);
});
