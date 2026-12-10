import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { expect, request as apiRequest, test } from "@playwright/test";

// A21: Tools, Notes and Tasks, on the live app. The Owner adds a note, edits its title and body, reloads and sees it (the body as plain
// text); the formatting buttons that cannot persist are not drawn; a task added with "tomorrow #P-n" sits under "Coming up" with a job
// chip that leads to the job; done, Undo, and it is open again; Activity (/tools/inbox) is live since A23. (A22: /tools opens
// the Calendar, so this test goes to /tools/notes; the Calendar is tests/e2e/a22-calendar.spec.ts.)
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.21.${n}.${RUN}` });

test.setTimeout(120_000);

test("the Owner keeps a note and a task on the Tools page", async ({ context, page, baseURL }) => {
  const stamp = Date.now();
  const login = { email: `a21-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A21 Office", "--email", login.email, "--name", "A21 Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL: baseURL!, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: login.password } })).ok()).toBe(true);
  await anon.dispose();

  await page.setViewportSize({ width: 1440, height: 900 });
  expect((await context.request.post("/api/auth/sign-in/email", { data: login, headers: { origin: baseURL! } })).ok()).toBe(true);
  const made = await context.request.post("/api/projects", {
    data: {
      idempotencyKey: randomUUID(),
      workType: "replacement",
      leadSource: "referral",
      nextAction: "Inspect",
      nextActionDue: "2026-12-20",
      contact: { name: "Tools Test Contact" },
      property: { addressLine: "21 Tools Test Ave", city: "Sioux Falls", lat: 43.55, lng: -96.74, locationSource: "manual_pin" },
    },
  });
  expect(made.ok(), `project ${made.status()}`).toBe(true);
  const jobs = (await (await context.request.get("/api/projects")).json()) as { id: string; jobNumber: string }[];
  const job = jobs.find((j) => j.id)!;
  const main = page.locator("main");

  // /tools/notes opens Notes; the first note is made, titled and written.
  await page.goto("/tools/notes");
  await expect(page.getByRole("tab", { name: "Notes" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".pg-head > p")).toBeHidden(); // the sample date line under the title is not drawn
  await main.getByRole("button", { name: "New note" }).first().click();
  const title = page.getByRole("textbox", { name: "Note title" });
  await expect(title).toBeVisible();
  await title.fill("Ridge vent plan");
  const body = page.locator("#pg-note-body");
  await body.click();
  await page.keyboard.type("Check <b>ridge</b> vents");
  await page.keyboard.press("Enter");
  await page.keyboard.type("second line");
  await expect(page.locator(".pg-saved")).toHaveText("Saved", { timeout: 10_000 });

  // The formatting that cannot persist is not offered; the Job button stays.
  for (const label of ["Bold", "Italic", "Strikethrough", "Heading", "Mention a teammate"]) await expect(page.getByRole("button", { name: label, exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Link a job" })).toBeVisible();

  // Reload: the note is there, the body is text and not markup.
  await page.reload();
  await expect(page.getByRole("button", { name: /Ridge vent plan/ })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Note title" })).toHaveValue("Ridge vent plan");
  await expect(body).toContainText("Check <b>ridge</b> vents");
  await expect(body).toContainText("second line");
  await expect(body.locator("b")).toHaveCount(0);

  // The Job button puts the plain #P-n token in the body.
  await page.getByRole("button", { name: "Link a job" }).click();
  await page.getByRole("menuitem", { name: new RegExp(job.jobNumber) }).click();
  await expect(body).toContainText("#" + job.jobNumber);
  await expect(page.locator(".pg-saved")).toHaveText("Saved", { timeout: 10_000 });

  // Tasks: the quick add reads the job token and the due word.
  await page.getByRole("tab", { name: "Tasks" }).click();
  await expect(page).toHaveURL(/\/tools\/tasks$/);
  await expect(page.getByRole("group", { name: "Whose tasks" })).toBeHidden();
  await page.getByRole("textbox", { name: "New task" }).fill(`Call Pat tomorrow #${job.jobNumber}`);
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const tasks = page.getByRole("region", { name: "Tasks" });
  await expect(tasks.getByText("Coming up")).toBeVisible();
  const row = tasks.locator("li", { hasText: "Call Pat" });
  await expect(row).toContainText("Tomorrow");
  const chip = row.locator(".rt-job");
  await expect(chip).toContainText(job.jobNumber);
  await expect(chip).toHaveAttribute("data-href", `/projects/${job.id}`);

  // A due word that is not a day stays the user's words, as an error.
  await page.getByRole("textbox", { name: "New task" }).fill("Order shingles");
  await page.getByLabel("Due").fill("sometime soon");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator("#pg-task-err")).toContainText("sometime soon");
  await page.getByLabel("Due").fill("");
  await page.getByRole("textbox", { name: "New task" }).fill("");

  // Done shows the toast with Undo; Undo opens it again.
  await row.getByRole("checkbox").click();
  await expect(row.getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(tasks.locator("li", { hasText: "Call Pat" }).getByRole("checkbox")).toHaveAttribute("aria-checked", "false");

  // The rail's Notes and Tasks popups show the same rows; a task added there is on the Tasks page.
  const pop = page.locator("#rt-pop");
  await page.click("#rt-tab-notes");
  await expect(pop).toHaveAttribute("data-sh-pop", "P-11");
  await expect(pop.getByRole("link", { name: /Ridge vent plan/ })).toHaveAttribute("href", /\/tools\/notes\?note=.+/);
  await expect(pop.getByRole("button", { name: "Mention a teammate" })).toBeHidden(); // single user (live.css)
  await page.click("#rt-tab-tasks");
  await expect(pop).toHaveAttribute("data-sh-pop", "P-12");
  await expect(pop.getByRole("group", { name: "Whose tasks" })).toBeHidden(); // single user (live.css)
  await expect(pop.locator("li", { hasText: "Call Pat" })).toContainText("Tomorrow");
  await pop.getByRole("textbox", { name: "New task" }).fill("Rail task");
  await pop.getByRole("button", { name: "Add", exact: true }).click();
  await expect(pop.locator("li", { hasText: "Rail task" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(tasks.locator("li", { hasText: "Rail task" })).toBeVisible();

  // Pinned design lines never reach the page.
  const text = await page.evaluate(() => document.documentElement.textContent ?? "");
  for (const s of ["As of 10:12 am"]) expect(text).not.toContain(s);
  // The new-task hint is the live one (A21 re-pin: the design's "Call Pat tomorrow #P-1039" is the sample's only).
  await expect(page.getByRole("textbox", { name: "New task" })).toHaveAttribute("placeholder", "Add a task… try “Call the supplier tomorrow”");
  expect(await page.evaluate(() => document.documentElement.outerHTML)).not.toContain("P-1039");

  // In Español the word walk rewrites every aria-label: what is left undrawn is found by place, so it stays undrawn.
  expect((await context.request.put("/api/me/language", { data: { language: "es" }, headers: { origin: baseURL! } })).ok()).toBe(true);
  await page.goto("/tools/notes");
  await expect(page.locator("html")).toHaveAttribute("lang", "es");
  await expect(page.locator(".pg-bar > .pg-fb:visible")).toHaveCount(1); // only the job button stays
  await expect(page.locator("#pg-note-body")).toBeVisible();
  await page.goto("/tools/tasks");
  await expect(page.locator(".pg-bar2 .rt-seg:visible")).toHaveCount(1); // the Layout switch; "Whose tasks" stays undrawn
  await page.click("#rt-tab-notes");
  await expect(pop).toHaveAttribute("data-sh-pop", "P-11");
  await expect(pop.locator(".rt-edbar > button:visible")).toHaveCount(4); // the mention button stays undrawn
  await page.click("#rt-tab-tasks");
  await expect(pop).toHaveAttribute("data-sh-pop", "P-12");
  await expect(pop.locator(".rt-seg:visible")).toHaveCount(0);
  await expect(pop.locator("li", { hasText: "Rail task" })).toBeVisible(); // a title typed in English is left as typed
  await page.keyboard.press("Escape");
  expect((await context.request.put("/api/me/language", { data: { language: "en" }, headers: { origin: baseURL! } })).ok()).toBe(true);

  // A23: Activity is live, so /tools/inbox stays; any other name is the 404.
  await page.goto("/tools/inbox");
  await expect(page).toHaveURL(/\/tools\/inbox$/);
  await expect(page.getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
  expect((await context.request.get("/tools/nonsense", { maxRedirects: 0 })).status()).toBe(404);
});
