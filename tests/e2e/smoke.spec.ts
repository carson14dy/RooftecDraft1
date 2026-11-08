import { expect, test } from "@playwright/test";

// T2: the scaffold serves a page and its health check through one process.
// Changed in design draft 1: / now sends a visitor to sign-in (approved decision 6), so the page that renders is sign-in.
test("home page renders", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page).toHaveTitle("Sign in · Rooftec");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
});

test("health check answers", async ({ request }) => {
  const response = await request.get("/healthz");
  expect(response.ok()).toBe(true);
  const body = await response.json();
  expect(body.status).toBe("ok");
  // with a database (CI's e2e job) or without one
  expect(["ok", "not configured"]).toContain(body.db);
});
