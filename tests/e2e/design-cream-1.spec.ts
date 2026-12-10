import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import { type Browser, expect, type Page, request as apiRequest, test } from "@playwright/test";

// Design draft 1 (Cream), stage 1: sign-in, set-password and the home redirect, now the generated SignIn board (A24). At 1440 x 900
// and 390 x 844: no sideways scroll; the refusals, the invite and used-link views, access ended; the landing by role.
// Synthetic data only.
test.skip(!process.env.DATABASE_URL, "needs DATABASE_URL: CI's e2e job starts PostgreSQL with PostGIS");

const RUN = randomBytes(1)[0]! % 200;
const client = (n: number) => ({ "x-forwarded-for": `10.81.${n}.${RUN}` });
const COMPANY = "E2E Cream Auth";
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

interface Login {
  email: string;
  password: string;
}
let baseURL = "";
let owner: Login;
let crew: Login;
let ownerApi: Awaited<ReturnType<typeof apiRequest.newContext>>;

test.beforeAll(async ({ baseURL: base }) => {
  baseURL = base!;
  const stamp = Date.now();
  owner = { email: `cream-auth-owner-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-pass` };
  const out = execFileSync("node", ["server/cli.js", "bootstrap", "--company", COMPANY, "--email", owner.email, "--name", "Cream Auth Owner"], {
    env: { ...process.env, NODE_ENV: "production" },
    encoding: "utf8",
  });
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(1) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: out.trim().split("\n").at(-1)!, newPassword: owner.password } })).ok()).toBe(true);
  ownerApi = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(2) } });
  expect((await ownerApi.post("/api/auth/sign-in/email", { data: owner })).ok()).toBe(true);
  crew = { email: `cream-auth-crew-${stamp}@rooftec.test`, password: `E2e-${randomUUID().slice(0, 8)}-crew` };
  const invite = await (await ownerApi.post("/api/members", { data: { email: crew.email, name: "Cream Auth Crew", role: "crew" } })).json();
  expect((await anon.post("/api/auth/reset-password", { data: { token: invite.setPasswordToken, newPassword: crew.password } })).ok()).toBe(true);
  await anon.dispose();
});

test.afterAll(async () => {
  await ownerApi?.dispose();
});

/** A fresh invite: its one-time token, for a set-password page. */
async function freshToken(): Promise<string> {
  const res = await ownerApi.post("/api/members", { data: { email: `cream-auth-${randomUUID().slice(0, 8)}@rooftec.test`, name: "Cream Auth Invitee", role: "estimator" } });
  expect(res.ok()).toBe(true);
  return (await res.json()).setPasswordToken as string;
}

async function visitor(browser: Browser, n: number, viewport = VIEWPORTS[0]!) {
  const ctx = await browser.newContext({ baseURL, viewport, deviceScaleFactor: 1, extraHTTPHeaders: client(n) });
  return { ctx, page: await ctx.newPage() };
}

async function signedIn(browser: Browser, who: Login, n: number) {
  const ctx = await browser.newContext({ baseURL, viewport: VIEWPORTS[0], extraHTTPHeaders: client(n) });
  const res = await ctx.request.post("/api/auth/sign-in/email", { data: who, headers: { origin: baseURL } });
  expect(res.ok(), `sign-in ${res.status()}`).toBe(true);
  const page = await ctx.newPage();
  await page.route("https://tiles.openfreemap.org/**", (r) => r.abort());
  return { ctx, page };
}

/** Sideways scroll: the page is never wider than the window. */
async function scrollWidth(page: Page) {
  return page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
}

// A24: sign in, set a password and access ended are the generated SignIn board (app/ui/generated/SignIn.tsx), on the
// production routes. The Cream-look tests of the retired screens (48 px targets, contrast, the old rule words) are gone;
// every behaviour test stays.
test("sign-in shows the board at 1440 and 390 px, the show toggle, and the refusal for a wrong password", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await visitor(browser, 3, viewport);
    try {
      await page.goto("/sign-in");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
      const w = await scrollWidth(page);
      expect(w.scroll, `${viewport.width} px scrolls sideways`).toBeLessThanOrEqual(w.client);
      await expect(page.getByRole("img", { name: "Rooftec" })).toBeVisible();
      // No sign-up anywhere; the invite line is a link to the invite view.
      await expect(page.getByRole("link", { name: /sign.?up|create account|register/i })).toHaveCount(0);
      await expect(page.getByRole("button", { name: /sign.?up|create account|register/i })).toHaveCount(0);

      // Show / Hide: one Password input, its type switches and back.
      const field = page.getByLabel("Password", { exact: true });
      await expect(field).toHaveCount(1);
      await field.fill("not-a-real-password");
      await page.getByRole("button", { name: "Show password" }).click();
      await expect(field).toHaveAttribute("type", "text");
      await page.getByRole("button", { name: "Hide password" }).click();
      await expect(field).toHaveAttribute("type", "password");

      // Nothing typed: the board asks for both; then a wrong password: the sentence, word for word.
      await page.getByLabel("Email").fill("");
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("alert")).toHaveText("Enter your email and password.");
      await page.getByLabel("Email").fill(owner.email);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("alert")).toHaveText("That email and password do not match a member.");
      await expect(page).toHaveURL(/\/sign-in$/);
    } finally {
      await ctx.close();
    }
  }
});

test("the invite line opens the invite view; a link without a token says the link is used up", async ({ browser }) => {
  const { ctx, page } = await visitor(browser, 4);
  try {
    await page.goto("/sign-in");
    await page.getByRole("link", { name: "Use the link from your invite" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set a password");
    await page.getByRole("link", { name: "Back to sign in" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");

    // /set-password with no token: Save can only say the link is spent
    await page.goto("/set-password");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set a password");
    await page.getByLabel("New password").fill("longenough1");
    await page.getByLabel("Repeat password").fill("longenough1");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("This link is used up or expired. Ask Carson for a new invite.");
  } finally {
    await ctx.close();
  }
});

test("set-password at 1440 and 390 px: short and mismatched, met, saved, then the same link is used up", async ({ browser }) => {
  for (const viewport of VIEWPORTS) {
    const { ctx, page } = await visitor(browser, 5, viewport);
    try {
      const token = await freshToken();
      await page.goto(`/set-password?token=${token}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Set a password");
      const w = await scrollWidth(page);
      expect(w.scroll, `${viewport.width} px scrolls sideways`).toBeLessThanOrEqual(w.client);

      // 7 characters and a mismatch: the checklist says not met, in words; Save is refused with the sentence
      const rules = page.locator("#pg-checks");
      await expect(rules).toHaveAttribute("aria-live", "polite");
      await page.getByLabel("New password").fill("abc1234");
      await page.getByLabel("Repeat password").fill("abc123");
      await expect(rules.getByRole("listitem").filter({ hasText: "8 or more characters" })).toContainText("Not met");
      await expect(rules.getByRole("listitem").filter({ hasText: "Both match" })).toContainText("Not met");
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByRole("alert")).toHaveText("Use 8 or more characters.");

      // 8 characters and the same twice: both met
      const good = `Pw-${randomUUID().slice(0, 8)}`;
      await page.getByLabel("New password").fill(good);
      await expect(rules.getByRole("listitem").filter({ hasText: "8 or more characters" })).toContainText("Met");
      await expect(rules.getByRole("listitem").filter({ hasText: "Both match" })).toContainText("Not met");
      await page.getByLabel("Repeat password").fill(good);
      await expect(rules.getByRole("listitem").filter({ hasText: "Both match" })).not.toContainText("Not met");

      // saved, and the page moves to sign in
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.locator(".pg-ok")).toContainText("Password saved");
      await expect(page).toHaveURL(/\/sign-in$/);

      // the same link again: used up
      await page.goto(`/set-password?token=${token}`);
      await page.getByLabel("New password").fill(good);
      await page.getByLabel("Repeat password").fill(good);
      await page.getByRole("button", { name: "Save", exact: true }).click();
      await expect(page.getByRole("alert")).toHaveText("This link is used up or expired. Ask Carson for a new invite.");
      await page.getByRole("link", { name: "Back to sign in" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in");
    } finally {
      await ctx.close();
    }
  }
});

test("the two passwords differ: the sentence shows and nothing is saved", async ({ browser }) => {
  const { ctx, page } = await visitor(browser, 6);
  try {
    await page.goto(`/set-password?token=${await freshToken()}`);
    await page.getByLabel("New password").fill("longenough1");
    await page.getByLabel("Repeat password").fill("longenough2");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("The two passwords differ. Type the same password twice.");
    await expect(page).toHaveURL(/\/set-password/);
  } finally {
    await ctx.close();
  }
});

test("a revoked member who types the right password is shown Access ended; a wrong password says nothing about it", async ({ browser }) => {
  const email = `cream-auth-gone-${randomUUID().slice(0, 8)}@rooftec.test`;
  const password = `E2e-${randomUUID().slice(0, 8)}-gone`;
  const invite = await (await ownerApi.post("/api/members", { data: { email, name: "Cream Auth Gone", role: "estimator" } })).json();
  const anon = await apiRequest.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL, ...client(10) } });
  expect((await anon.post("/api/auth/reset-password", { data: { token: invite.setPasswordToken, newPassword: password } })).ok()).toBe(true);
  await anon.dispose();
  expect((await ownerApi.delete(`/api/members/${invite.member.id}`)).ok()).toBe(true);
  const { ctx, page } = await visitor(browser, 11);
  try {
    await page.goto("/sign-in");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("not-the-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText("That email and password do not match a member.");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Access ended");
    await expect(page.getByRole("link", { name: "Sign in again" })).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
    // an address cannot open the view for someone who did not earn it
    const fresh = await ctx.newPage();
    await fresh.goto("/sign-in#state=ended");
    await expect(fresh.getByRole("heading", { level: 1 })).toHaveText("Sign in");
  } finally {
    await ctx.close();
  }
});

test("/ sends a visitor to sign-in, shows the owner the Dashboard and sends Crew to /crew; the form sends the owner to /pipeline", async ({ browser }) => {
  const v = await visitor(browser, 12);
  try {
    await v.page.goto("/");
    await expect(v.page).toHaveURL(/\/sign-in$/);
    // sign in through the form
    await v.page.getByLabel("Email").fill(owner.email);
    await v.page.getByLabel("Password", { exact: true }).fill(owner.password);
    await v.page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(v.page).toHaveURL(/\/pipeline$/);
  } finally {
    await v.ctx.close();
  }
  const o = await signedIn(browser, owner, 7);
  try {
    // A25a: the Dashboard is the office layout's page at /, so the owner stays there.
    await o.page.goto("/");
    await expect(o.page).toHaveURL(/:\d+\/$/);
    await expect(o.page.getByRole("heading", { level: 1 })).toHaveText("Dashboard");
  } finally {
    await o.ctx.close();
  }
  const c = await signedIn(browser, crew, 8);
  try {
    await c.page.goto("/");
    await expect(c.page).toHaveURL(/\/crew$/);
  } finally {
    await c.ctx.close();
  }
  // a ?next target is kept as it was
  const n = await visitor(browser, 9);
  try {
    await n.page.goto("/sign-in?next=/map");
    await n.page.getByLabel("Email").fill(owner.email);
    await n.page.getByLabel("Password", { exact: true }).fill(owner.password);
    await n.page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(n.page).toHaveURL(/\/map$/);
  } finally {
    await n.ctx.close();
  }
});
