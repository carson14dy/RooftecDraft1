import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";

import { type Browser, expect, request as apiRequest, test } from "@playwright/test";

import { clientFor } from "./addresses";

// Design draft 1 (Cream), the lead's review fixes. Only F11 stays (the old Planned addresses of the Team Hub and the project hub lead to live
// pages). The rest checked the old Cream office shell (F1 and F6 the Estimator's sidebar Pipeline item and "+ Project", F2 and F24 the phone
// sheet's focus, F15 the header's account chip, F4 the old input hints) and left with it, 2026-12-14. Synthetic data only. Needs DATABASE_URL.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const client = clientFor("design-cream-review-lead");

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `lead-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", "E2E Cream Lead", "--email", owner.email, "--name", "Lead Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  const ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  await anon.dispose();
  await ownerApi.dispose();
});

async function signedIn(browser: Browser, who: Login, n: number, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

test("F11: the old Planned addresses of the Team Hub and the project hub lead to live pages", async ({ browser }) => {
  const own = await signedIn(browser, owner, 5);
  try {
    // 2026-12-14: the Team Hub's old Planned address goes to the live Team Hub (there is no Planned page left to mark Settings current).
    await own.page.goto("/planned/team");
    await expect(own.page).toHaveURL(/\/team(\/customers)?$/);
    // A51 step 1: the project hub's Planned pages are live job tabs now; with no job named, their old addresses go to the Pipeline.
    for (const path of ["/planned/inspection", "/planned/materials", "/planned/production", "/planned/closeout"]) {
      await own.page.goto(path);
      await expect(own.page, path).toHaveURL(/\/pipeline$/);
    }
  } finally {
    await own.ctx.close();
  }
});
