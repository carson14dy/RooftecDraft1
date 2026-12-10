import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, request as apiRequest, test } from "@playwright/test";
import pg from "pg";

// A25a: signed in as the Owner, `/` is the Dashboard. The pipeline strip, Projects and Opportunity leads show the seeded jobs and inquiry; the
// other cards show their first-use state; nothing of the design's sample data (names, job numbers, dollar figures) reaches the page.
// Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = 1 + Math.floor(Math.random() * 250);
const client = (n: number) => ({ "x-forwarded-for": `10.97.${n}.${RUN}` });
const stamp = Date.now();
const CUSTOMERS = ["Wren Ostrander", "Ines Halvorsen", "Pell Quarnberg"];

let owner = { email: "", password: "" };
let db: pg.Pool;

/** What the design's registry samples: every customer name and job number, and every dollar figure its text holds. */
function designSample(): { names: string[]; money: string[] } {
  const text = readFileSync(new URL("../../fixtures/canvas/registry.ts", import.meta.url), "utf8");
  const at = text.indexOf("const CUSTOMERS = [");
  const block = text.slice(at, text.indexOf("];", at));
  const names = [...block.matchAll(/name: '([^']+)'/g)].map((m) => m[1]!).filter((n) => n !== "DeYoung Contracting");
  const jobs = (text.match(/P-10\d\d/g) ?? []).filter((id) => id !== "P-1001");
  return { names: [...new Set(["Lindgren", "Larkspur", ...names, ...jobs])], money: [...new Set(text.match(/\$\d[\d,]*(?:\.\d\d)?/g) ?? [])] };
}

test.beforeAll(async ({ baseURL }) => {
  db = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2 });
  owner = { email: `a25a-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E A25a Roofing", "--email", owner.email, "--name", "A25a Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  await anon.dispose();
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(2) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  for (const [i, name] of CUSTOMERS.entries()) {
    const res = await api.post("/api/projects", {
      data: {
        idempotencyKey: randomUUID(),
        workType: "replacement",
        leadSource: "referral",
        nextAction: "Inspect",
        nextActionDue: "2026-12-20",
        contact: { name },
        property: { addressLine: `${700 + i} Dash Test Ave`, city: "Sioux Falls", lat: 43.55 + i / 1000, lng: -96.74, locationSource: "manual_pin" },
      },
    });
    expect(res.ok(), `project ${res.status()}`).toBe(true);
  }
  const company = (await (await api.get("/api/company")).json()) as { id: string };
  await db.query("insert into inquiry (company_id, address_line, city, source_kind) values ($1, '9 Storm Test Way', 'Sioux Falls', 'storm_opportunity')", [company.id]);
  await api.dispose();
});

test.afterAll(async () => {
  await db?.end();
});

test("the Owner's / is the Dashboard: three cards on real data, the rest in first use, no design sample", async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(3) });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(owner.email);
    await page.getByLabel("Password", { exact: true }).fill(owner.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/pipeline$/);

    await page.goto("/");
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");

    // Projects: the three seeded jobs, newest first, each with its customer and address, and no figure ("unknown", never a zero).
    const projects = page.locator("section", { has: page.getByRole("heading", { name: "Projects" }) }).first();
    for (const name of CUSTOMERS) await expect(projects).toContainText(name);
    await expect(projects).toContainText("Your last 3");
    await expect(projects).toContainText("702 Dash Test Ave");
    await expect(projects).toContainText("unknown");
    await expect(projects.getByText("Today").first()).toBeVisible();

    // Opportunity leads: the one open inquiry, and the three jobs in Leads.
    await expect(page.getByText(/1\s*open\s*·\s*3\s*in Leads/)).toBeVisible();

    // The pipeline strip: the Leads group holds the inquiry and the three jobs; the others hold none.
    await expect(page.getByRole("link", { name: /Opportunity Leads, Leads and Inspection: 4 jobs now \(Opportunity Leads 1, Leads 3, Inspection 0\)/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Agreement: 0 jobs now/ })).toBeVisible();
    // The strip's Pipeline link has the app's address, not the design file's.
    const pipeHref = (await page.locator("#sv-main a", { hasText: "Pipeline" }).first().getAttribute("href")) ?? "";
    expect(pipeHref).not.toContain(".dc.html");
    expect(pipeHref).toMatch(/^\/pipeline/);

    // The other cards are in first use, and the revenue totals stay off.
    await expect(page.getByText("Nothing scheduled.", { exact: true }).first()).toBeVisible(); // A25b: the schedule reads the real (empty) Calendar feed
    await expect(page.getByText("Nothing waits on your approval.")).toBeVisible();
    await expect(page.getByText("No legal clock is running.")).toBeVisible();
    await expect(page.getByText("Company totals")).toHaveCount(0);

    // Nothing of the design's sample data is on the page.
    const text = (await page.locator("#sv-main").innerText()).replace(/\s+/g, " ");
    const sample = designSample();
    for (const w of sample.names) expect(text, w).not.toContain(w);
    for (const m of sample.money) expect(text, m).not.toContain(m);
    expect(text).not.toMatch(/NaN|undefined/);
    expect(errors).toEqual([]);
  } finally {
    await ctx.close();
  }
});

test("a General contractor stays on the Dashboard: the strip and Projects answer (Projects in first use), Opportunity leads is left off, nothing says refused", async ({ browser, baseURL }) => {
  const gc = { email: `a25a-gc-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-gc` };
  const api = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL!, ...client(4) } });
  expect((await api.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  const invite = await (await api.post("/api/members", { data: { email: gc.email, name: "A25a GC", role: "general_contractor" } })).json();
  expect((await api.post("/api/auth/reset-password", { data: { token: invite.setPasswordToken, newPassword: gc.password } })).ok()).toBe(true);
  await api.dispose();
  const ctx = await browser.newContext({ baseURL, extraHTTPHeaders: client(5) });
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(gc.email);
    await page.getByLabel("Password", { exact: true }).fill(gc.password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/pipeline$/);
    await page.goto("/");
    await expect(page).toHaveURL(/:\d+\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
    const projects = page.locator("section", { has: page.getByRole("heading", { name: "Projects" }) }).first();
    // Projects lists the jobs the person wrote to: the General contractor has written none, so it is the first-use state, not a refusal.
    await expect(projects).toContainText("No projects yet.");
    await expect(page.getByText(/cannot be shown right now/)).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Agreement: 0 jobs now/ })).toBeVisible();
  } finally {
    await ctx.close();
  }
});
